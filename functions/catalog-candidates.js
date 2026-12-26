"use strict";
const {createHash}=require("node:crypto");
const FIELDS=["isbn","asin","title","author","format","publisher","published","pages","language","edition","genre","series","volume","narrator","durationMinutes"];
const tidy=(v,n=400)=>typeof v==="string"?v.trim().replace(/[\x00-\x1f\x7f]/g," ").replace(/\s+/g," ").slice(0,n):"";
const key=v=>tidy(v).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const hash=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
function isbn13(raw){
 const s=String(raw??"").replace(/[\s-]/g,"").toUpperCase();
 const checksum=x=>[...x].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0);
 if(/^97[89]\d{10}$/.test(s)&&checksum(s)%10===0)return s;
 if(/^\d{9}[\dX]$/.test(s)&&[...s].reduce((a,c,i)=>a+(c==="X"?10:Number(c))*(10-i),0)%11===0){
  const p="978"+s.slice(0,9);return p+((10-checksum(p)%10)%10);
 }
 return "";
}
// Separate factual discovery record: no ownership, reader account, copy ID,
// notes, ratings, prices, photos, descriptions, links or reading history.
function candidate(raw){
 if(!raw||raw.demo===true||raw.sourceId)return null;
 const isbn=raw.noISBN===true?"":isbn13(raw.isbn);
 const rawASIN=tidy(raw.asin,32).toUpperCase();
 const asin=/^[A-Z0-9]{10}$/.test(rawASIN)?rawASIN:"";
 const record={...(isbn?{isbn}:{}),...(asin?{asin}:{})};
 for(const k of FIELDS.slice(2)){
  if(k==="pages"||k==="durationMinutes"){
   const n=Number(raw[k]);if(Number.isSafeInteger(n)&&n>0&&n<=100000)record[k]=n;continue;
  }
  const str=tidy(raw[k],k==="title"||k==="author"?400:250);
  if(str&&!/(?:@|https?:\/\/|www\.|data:|(?:\d[ .()-]*){10})/i.test(str))record[k]=str;
 }
 if(!key(record.title)||!key(record.author))return null;
 const titleKey=key(record.title),authorKey=key(record.author);
 // Keep existing ISBN keys stable. Unverified non-ISBN editions use an
 // ASIN when present, otherwise a conservative bibliographic fingerprint.
 // Never pretend an absent identifier is a verified ISBN.
 const identity=isbn?[isbn,titleKey,authorKey]:asin?["asin",asin,titleKey,authorKey]:
   ["text",titleKey,authorKey,...["format","publisher","published","edition","language","narrator"].map(k=>key(record[k]))];
 return {id:hash(identity),record,titleKey,authorKey};
}
async function addCandidate(db,raw,stamp){
 const data=candidate(raw);if(!data)return false;
 const {id,...row}=data;
 try{await db.collection("ttcCatalogCandidatesV1").doc(id).create({...row,status:"unverified",createdAt:stamp});return true}
 catch(error){if(error?.code===6||error?.code==="already-exists")return false;throw error}
}
function candidateEvent({db,serverTimestamp}){
 return async event=>{
  const before=candidate(event.data?.before?.data()),after=event.data?.after?.data();
  const next=candidate(after);if(!next||before?.id===next.id)return;
  return addCandidate(db(),after,serverTimestamp());
 };
}
// New clients explicitly request paginated discovery. Legacy ISBN verification
// remains on the old verified-edition route. Never mark a proposal verified.
async function textPage({db,documentId,request,publicEdition,fail}){
 const d=request.data||{},mode=d.queryMode;
 if(!["author","title","title-author","auto"].includes(mode))fail("invalid-argument","Invalid text search.");
 const title=key(d.title),author=key(d.author),auto=key(d.query);
 const searches=mode==="auto"?[["titleKey",auto],["authorKey",auto]]:
   mode==="author"?[["authorKey",author]]:[["titleKey",title]];
 if(searches.some(([,q])=>q.length<3)||mode==="title-author"&&author.length<3)return {books:[],nextCursor:null};
 const phases=["ttcCatalogEditionsV1","ttcCatalogCandidatesV1"].flatMap(collection=>searches.map(([field,q])=>({collection,field,q})));
 const cur=d.cursor;
 let phase=cur?.phase??0,last=cur?.last??null;
 if(!Number.isInteger(phase)||phase<0||phase>=phases.length||
    last!==null&&(!Array.isArray(last)||last.length!==2||last.some(x=>typeof x!=="string"||x.length>450||!x)||last[1].includes("/")||!last[0].startsWith(phases[phase].q)))
   fail("invalid-argument","Invalid catalog page.");
 const size=20,out=[],seen=new Set();
 // Limit one page per phase. An empty/filtered page still returns its next
 // cursor, preventing unlimited reads in an interactive request.
 for(;phase<phases.length;phase++){
  const {collection,field,q}=phases[phase],remaining=size-out.length;
  let query=db.collection(collection).where(field,">=",q).where(field,"<=",q+"\uf8ff").orderBy(field).orderBy(documentId());
  if(last)query=query.startAfter(...last);
  const docs=(await query.limit(remaining+1).get()).docs;
  const page=docs.slice(0,remaining);
  for(const doc of page){
   let row;
   if(collection==="ttcCatalogEditionsV1"){
    row=publicEdition(doc.data());if(row)row={...row,catalogStatus:"verified"};
   }else if(doc.data()?.status==="unverified"){
    const record=candidate(doc.data().record)?.record;if(record)row={...record,catalogStatus:"unverified"};
   }
   if(!row||!row.title||!row.author||mode==="title-author"&&!key(row.author).includes(author))continue;
   const identity=row.isbn?"isbn:"+row.isbn:row.asin?"asin:"+row.asin:candidate(row)?.id;
   if(!identity||seen.has(identity))continue;
   seen.add(identity);out.push(row);
  }
  if(docs.length>remaining){
   const end=page.at(-1);return {books:out,nextCursor:{phase,last:[end.data()[field],end.id]}};
  }
  last=null;
  if(out.length>=size)return {books:out,nextCursor:phase+1<phases.length?{phase:phase+1,last:null}:null};
 }
 return {books:out,nextCursor:null};
}
// Owner-only bounded backfill: read bibliographic fields of existing books
// once, never repeatedly scan all connected readers or copy private fields.
async function backfill({db,documentId,serverTimestamp,cursor,fail}){
 if(cursor!=null&&(typeof cursor!=="string"||!/^users\/[^/]+\/books\/[^/]+$/.test(cursor)||cursor.length>1500))fail("invalid-argument","Invalid backfill cursor.");
 let query=db.collectionGroup("books").select(...FIELDS,"demo","noISBN","sourceId").orderBy(documentId());
 if(cursor)query=query.startAfter(db.doc(cursor));
 const result=await query.limit(101).get(),page=result.docs.slice(0,100);
 let created=0;
 for(let i=0;i<page.length;i+=10){
  const group=page.slice(i,i+10).filter(doc=>/^users\/[^/]+\/books\/[^/]+$/.test(doc.ref.path));
  const writes=await Promise.all(group.map(doc=>addCandidate(db,doc.data(),serverTimestamp())));
  created+=writes.filter(Boolean).length;
 }
 return {scanned:page.length,created,nextCursor:result.docs.length>100?page.at(-1).ref.path:null};
}
module.exports={candidate,candidateEvent,addCandidate,textPage,backfill};
