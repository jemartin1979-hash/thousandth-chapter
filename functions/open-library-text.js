"use strict";
const {createHash}=require("node:crypto");
const {candidate,addCandidate}=require("./catalog-candidates");
const SIZE=20, TTL=86400000, MAX_DAY=150, CONFIG_TTL=30000;
// Warm instances reuse public factual results without another Firestore read.
// The persisted cache still protects the upstream quota across cold instances.
const local=new WeakMap();
function cacheFor(db){if(!local.has(db))local.set(db,{gate:null,gatePending:null,epoch:0,pages:new Map(),indexed:new Map(),pending:new Map()});return local.get(db)}
function remember(pages,id,row){pages.delete(id);pages.set(id,row);while(pages.size>100)pages.delete(pages.keys().next().value);}
const clean=(x,n=400)=>typeof x==="string"?x.trim().replace(/[\x00-\x1f\x7f]/g," ").replace(/\s+/g," ").slice(0,n):"";
const key=x=>clean(x).normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const configPath="appConfig/openLibraryTextSearchV1";
function paramsFor(data,fail){
 const {queryMode:mode}=data||{},q=clean(data?.query),a=clean(data?.author),t=clean(data?.title);
 const offset=data?.offset??0;
 if(!["author","title","auto","title-author"].includes(mode)||!Number.isInteger(offset)||offset<0||offset>=1000||offset%SIZE!==0)
  fail("invalid-argument","Invalid online text search.");
 const p=mode==="author"?{author:a||q}:mode==="title"?{title:t||q}:mode==="title-author"?{title:t,author:a}:{q};
 if(Object.values(p).some(v=>key(v).length<3))return null;
 return {p,offset,mode};
}
function digitalFields(e){
 const raw=Array.isArray(e.physical_format)?(e.physical_format.length===1?e.physical_format[0]:""):e.physical_format;
 const value=clean(raw,60),label=value.toLowerCase().replace(/[ _-]+/g,"");
 const format=/^(audio(book|cd|cassette|recording|download)?|audible(audio(book)?)?|mp3(cd)?|downloadableaudio|digitalaudio(book)?|soundrecording)$/.test(label)?"Audiobook":
   /^kindle(edition|ebook)?$/.test(label)?"Kindle eBook":
   /^(ebook|epub|electronicbook|electronicresource|digitalbook)$/.test(label)?"eBook":value;
 const ids=[...new Set([e.identifiers?.amazon,e.identifiers?.audible].filter(Array.isArray).flat().map(v=>clean(v,24).toUpperCase()).filter(v=>/^B[0-9A-Z]{9}$/.test(v)))];
 return {...(format?{format}:{}),...(ids.length===1?{asin:ids[0]}:{})};
}
function rowsFrom(body,isbn13,author){
 if(!Array.isArray(body?.docs))throw Error("Invalid Open Library response.");
 const rows=[];
 for(const d of body.docs.slice(0,SIZE)){
  const workKey=/^\/works\/OL\d+W$/.test(d.key)?d.key:"";
  const title=clean(d.title),names=(Array.isArray(d.author_name)?d.author_name:[]).map(x=>clean(x)).filter(Boolean);
  if(!title||!names.length||!workKey||author&&!names.some(x=>key(author).split(" ").every(w=>key(x).split(" ").includes(w))))continue;
  const raw=Array.isArray(d.editions?.docs)?d.editions.docs:[],editions=[];
  for(const e of raw.slice(0,4)){
   const editionKey=/^\/books\/OL\d+M$/.test(e.key)?e.key:"";
   if(!editionKey)continue;
   const ids=[...new Set((Array.isArray(e.isbn)?e.isbn:[]).map(isbn13).filter(Boolean))];
   editions.push({title:clean(e.title)||title,author:names.join(", "),editionKey,...digitalFields(e),
    ...(ids.length===1?{isbn:ids[0]}:{}),publisher:Array.isArray(e.publisher)&&e.publisher.length===1?clean(e.publisher[0]):"",
    published:Array.isArray(e.publish_date)&&e.publish_date.length===1?clean(e.publish_date[0]):clean(e.publish_date),
    ...(Array.isArray(e.language)&&e.language.includes("eng")?{language:"English"}:{})});
  }
  const records=editions.length?editions:[{title,author:names.join(", "),published:Number.isSafeInteger(d.first_publish_year)?String(d.first_publish_year):""}];
  for(const record of records)rows.push({...record,workKey,referenceSource:"Open Library",referenceURL:"https://openlibrary.org"+(record.editionKey||workKey),catalogStatus:"external"});
 }
 return rows;
}
// Only fresh, authorized provider results are considered; no read-before-write.
async function indexFresh(db,state,books,stamp){
 const pending=[];
 for(const book of books){
  const row=candidate(book);if(!row||state.indexed.has(row.id))continue;
  state.indexed.set(row.id,true);
  while(state.indexed.size>1000)state.indexed.delete(state.indexed.keys().next().value);
  pending.push([row.id,book]);
  if(pending.length===20)break;
 }
 // The already existing per-response cap is 20. Start this one bounded
 // batch together instead of holding user search behind four serial waves.
 // Await completion: no unreliable work after the HTTP response, no reads
 // before create, no extra quota or new indexing attempts.
 await Promise.all(pending.map(async ([id,book])=>{
  try{await addCandidate(db,book,stamp)}catch{state.indexed.delete(id);}
 }));
}
async function setEnabled({db,request,fail,now}){
 if(typeof request.data.enabled!=="boolean")fail("invalid-argument","Select enabled or disabled.");
 await db.doc(configPath).set({enabled:request.data.enabled,updatedAt:now()});
 const state=cacheFor(db);state.epoch++;state.gate=null;state.gatePending=null;state.pending.clear();
 if(!request.data.enabled)state.pages.clear();
 return {enabled:request.data.enabled};
}
function editionRows(body,work,isbn13){
 const rows=[];
 for(const e of body.entries.slice(0,SIZE)){
  if(!/^\/books\/OL\d+M$/.test(e?.key)||!e.works?.some?.(w=>w?.key===work.workKey))continue;
  const title=clean(e.title);
  if(!title||key(title)!==key(work.title))continue;
  const ids=[...new Set([e.isbn_13,e.isbn_10].filter(Array.isArray).flat().map(isbn13).filter(Boolean))];
  if(ids.length>1)continue;
  const language=e.languages?.[0]?.key?.split?.("/").pop();
  const row={title,author:work.author,workKey:work.workKey,editionKey:e.key,referenceSource:"Open Library",
    catalogStatus:"external",referenceURL:"https://openlibrary.org"+e.key,
    ...(ids.length?{isbn:ids[0]}:{}),publisher:clean(e.publishers?.[0]),published:clean(e.publish_date),
    ...digitalFields(e),edition:clean(e.edition_name,100),
    ...(Number.isInteger(e.number_of_pages)&&e.number_of_pages>0?{pages:e.number_of_pages}:{}),
    language:language==="eng"?"English":clean(language,12)};
  if(!rows.some(x=>x.editionKey===row.editionKey||row.isbn&&x.isbn===row.isbn))rows.push(row);
 }
 return rows;
}
const pageId=(params,offset)=>createHash("sha256").update(JSON.stringify([params,offset])).digest("hex");
async function lookup({db,request,fail,fetcher=fetch,now=Date.now,isbn13,enabledByDefault=false}){
 const marker={externalText:1};
 const state=cacheFor(db),elapsed=now();
 if(!state.gate||state.gate.until<=elapsed||state.gate.defaultEnabled!==enabledByDefault){
  const epoch=state.epoch;
  if(!state.gatePending||state.gatePending.defaultEnabled!==enabledByDefault){
   const job={defaultEnabled:enabledByDefault,task:null};
   job.task=Promise.resolve().then(()=>db.doc(configPath).get()).then(doc=>{
    const config=doc.data();
    if(state.epoch!==epoch)return null;
    return {enabled:config?.enabled===true||config==null&&enabledByDefault===true,defaultEnabled:enabledByDefault,until:elapsed+CONFIG_TTL};
   }).finally(()=>{if(state.gatePending===job)state.gatePending=null});
   state.gatePending=job;
  }
  const gate=await state.gatePending.task;
  if(!gate||state.epoch!==epoch)return {...marker,enabled:false,books:[],nextOffset:null};
  state.gate=gate;
 }
 if(!state.gate.enabled)return {...marker,enabled:false,books:[],nextOffset:null};
 const parsed=paramsFor(request.data,fail);
 if(!parsed)return {...marker,enabled:true,books:[],nextOffset:null};
 const {p,offset}=parsed;
 const cacheParams=Object.fromEntries(Object.entries(p).map(([k,v])=>[k,v.normalize("NFC").toLowerCase()]));
 // Only expand an exact work previously returned by the approved search.
 // No arbitrary URLs or client-provided bibliographic records are accepted.
 const workKey=request.data.editionWork;
 if(workKey!==undefined&&(parsed.mode!=="title-author"||typeof workKey!=="string"||!/^\/works\/OL\d{1,15}W$/.test(workKey)))
  fail("invalid-argument","Invalid work.");
 const id=pageId(workKey?{...cacheParams,editionWork:workKey}:cacheParams,offset),ref=db.doc("ttcOpenLibraryTextCacheV1/"+id);
 const memory=state.pages.get(id);
 if(memory&&memory.expiresAt>elapsed)return {...marker,enabled:true,books:memory.books,nextOffset:memory.nextOffset??null};
 const epoch=state.epoch;
 const existing=state.pending.get(id);
 if(existing)return existing;
 if(state.pending.size>=32)fail("resource-exhausted","Online metadata temporarily busy. Retry later.");
 const disabled=()=>({...marker,enabled:false,books:[],nextOffset:null});
 const task=(async()=>{
 const cached=(await ref.get()).data();
 if(state.epoch!==epoch)return disabled();
 if(cached&&cached.expiresAt>elapsed&&Array.isArray(cached.books)){remember(state.pages,id,cached);return {...marker,enabled:true,books:cached.books,nextOffset:cached.nextOffset??null}}
 let work;
 if(workKey){
  const parent=pageId(cacheParams,0);
  let prior=state.pages.get(parent);
  if(!prior||prior.expiresAt<=elapsed)prior=(await db.doc("ttcOpenLibraryTextCacheV1/"+parent).get()).data();
  work=prior?.expiresAt>elapsed&&prior.books?.find(b=>b.workKey===workKey&&key(b.title).replace(/^(the|a|an) /,"")===key(p.title).replace(/^(the|a|an) /,"")&&b.author);
  if(!work)fail("failed-precondition","Refresh the title search before loading editions.");
 }
 // Global one request per second and bounded daily beta traffic. Cache hits
 // bypass this budget. Never queue loops, retry rate limits, or bypass blocks.
 const limiter=db.doc("ttcOpenLibraryTextRateV1/current"),day=new Date(elapsed).toISOString().slice(0,10);
 await db.runTransaction(async tx=>{
  const prev=(await tx.get(limiter)).data()||{},count=prev.day===day?prev.count||0:0;
  if(count>=MAX_DAY||elapsed-(prev.lastAt||0)<1000)fail("resource-exhausted","Online metadata temporarily busy. Retry later.");
  tx.set(limiter,{day,count:count+1,lastAt:elapsed});
 });
 const params=new URLSearchParams({...p,limit:String(SIZE),offset:String(offset),fields:"key,title,author_name,first_publish_year,editions,editions.key,editions.title,editions.isbn,editions.publish_date,editions.publisher,editions.physical_format,editions.language"});
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);
 let body;
 try{
  const url=work?"https://openlibrary.org"+workKey+"/editions.json?limit="+SIZE+"&offset="+offset:"https://openlibrary.org/search.json?"+params;
  const response=await fetcher(url,{signal:controller.signal,redirect:"error",headers:{"User-Agent":"The Thousandth Chapter (support@thethousandthchapter.com)","Accept":"application/json"}});
  if(!response.ok)throw Error("Online source unavailable.");
  body=await response.json();
  if(!Array.isArray(work?body.entries:body.docs))throw Error("Invalid response.");
 }catch{fail("unavailable","Open Library metadata temporarily unavailable.");}finally{clearTimeout(timer);}
 const books=work?editionRows(body,work,isbn13):rowsFrom(body,isbn13,p.author);
 const total=Number(work?body.size:body.numFound??body.num_found),nextOffset=(work?body.entries:body.docs).length===SIZE&&offset+SIZE<1000&&(!Number.isFinite(total)||offset+SIZE<total)?offset+SIZE:null;
 const result={books,nextOffset,expiresAt:elapsed+TTL};
 if(state.epoch!==epoch)return disabled();
 await ref.set(result);
 if(state.epoch!==epoch)return disabled();
 remember(state.pages,id,result);
 await indexFresh(db,state,books,elapsed);
 return state.epoch===epoch?{...marker,enabled:true,books,nextOffset}:disabled();
 })();
 state.pending.set(id,task);
 try{return await task}finally{if(state.pending.get(id)===task)state.pending.delete(id)}
}
module.exports={lookup,setEnabled,rowsFrom,paramsFor};


