// REST equivalent of the existing beta's version-1 marker feed.
const {firebaseFetch}=require("./firebaseTransport");
// Use only an explicitly server-issued grant, never a client-invented epoch.
const {deadline}=require("./deadline");
const {count}=require("./usage");
const validTime=t=>Number.isSafeInteger(t?.seconds)&&t.seconds>0&&t.seconds<=253402300799&&Number.isInteger(t.nanoseconds)&&t.nanoseconds>=0&&t.nanoseconds<1e9;
const compare=(a,b)=>a.seconds-b.seconds||a.nanoseconds-b.nanoseconds;
const idValid=x=>typeof x==="string"&&x.length>0&&!x.includes("/")&&x!=="."&&x!=="..";
function grantCursor(uid,grant){
 if(grant?.version!==1||typeof grant.epoch!=="string"||!grant.epoch||!validTime(grant))return null;
 return {owner:uid,epoch:grant.epoch,seconds:grant.seconds,nanoseconds:grant.nanoseconds,boundary:[]};
}
function usableCache(uid,grant,cache){
 const fence=grantCursor(uid,grant),c=cache?.cursor;
 return !!(fence&&cache?.uid===uid&&c?.owner===uid&&c.epoch===fence.epoch&&validTime(c)&&compare(c,fence)<=0&&
  Array.isArray(c.boundary)&&c.boundary.every(p=>Array.isArray(p)&&p.length===2&&idValid(p[0])&&typeof p[1]==="string")&&Array.isArray(cache.documents)&&
  Number.isSafeInteger(c.count)&&c.count>=0&&cache.documents.filter(d=>d?.name?.startsWith("projects/thousandth-chapter-dev/databases/(default)/documents/users/"+uid+"/books/")).length===c.count);
}
function timestamp(c){return new Date(c.seconds*1000).toISOString().slice(0,19)+"."+String(c.nanoseconds).padStart(9,"0")+"Z"}
function parseTime(s){
 if(typeof s!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(s))throw Error("Invalid change timestamp.");
 const t={seconds:Math.floor(Date.parse(s)/1000),nanoseconds:Number((s.match(/\.(\d+)Z$/)?.[1]||"").padEnd(9,"0"))};
 if(!validTime(t))throw Error("Invalid change timestamp.");return t;
}
function markers(root,cursor,rows){
 let next={...cursor},boundary=new Map(cursor.boundary),known=new Map(boundary),ids=new Set();
 for(const r of rows){
  if(!r.document){if(r.skippedResults||r.readTime)continue;throw Error("Invalid marker response.");}
  const d=r.document,id=d.name?.slice((root+"/bookChangesV1/").length),token=d.fields?.token?.stringValue;
  if(!d.name?.startsWith(root+"/bookChangesV1/")||!idValid(id)||typeof token!=="string"||!token)throw Error("Invalid book change marker.");
  const t=parseTime(d.fields?.changedAt?.timestampValue),order=compare(t,cursor);
  if(order<0||(!order&&known.get(id)===token))continue;
  ids.add(id);
  const newer=compare(t,next);
  if(newer>0){next={...next,...t};boundary=new Map()}
  if(newer>=0)boundary.set(id,token);
 }
 return {ids:[...ids],cursor:{...next,boundary:[...boundary]}};
}
// An interrupted stream says nothing about the validity of the local cache.
function interrupted(message){return Object.assign(Error(message),{transient:true})}
async function post(user,guard,path,body,signal){
 guard();const token=await deadline(()=>user.getIdToken(),20000,signal);guard();
 return deadline(async requestSignal=>{
  const r=await firebaseFetch("https://firestore.googleapis.com/v1/"+path,{method:"POST",signal:requestSignal,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body)});
  if(!r.ok){
   const error=Error("Incremental cloud read failed ("+r.status+").");
   error.transient=[408,429,500,502,503,504].includes(r.status);
   error.accessDenied=[401,403].includes(r.status);
   throw error;
  }
  let response;
  try{response=await r.json()}catch(error){
   guard();if(error?.name==="AbortError")throw error;
   throw interrupted("Interrupted incremental cloud response.");
  }
  guard();
  if(!Array.isArray(response)||!response.length)throw interrupted("Incomplete incremental cloud response.");
  if(response.some(row=>[7,16,401,403].includes(row?.error?.code)||["PERMISSION_DENIED","UNAUTHENTICATED"].includes(row?.error?.status)))
   throw Object.assign(Error("Incremental cloud access denied."),{accessDenied:true});
  if(response.some(row=>!row||row.error))throw interrupted("Incomplete incremental cloud response.");
  return response;
 },30000,signal);
}
async function getBooks(user,guard,root,cache,signal,request=post,verifyIds=[]){
 const prefix=root+"/books/",map=new Map();
 for(const d of cache.documents){
  if(!d?.name?.startsWith(prefix))continue;
  if(!idValid(d.name.slice(prefix.length))||typeof d.updateTime!=="string"||!d.fields||map.has(d.name))throw Error("Invalid cached record.");
  map.set(d.name,d);
 }
 if(map.size!==cache.cursor.count)throw Error("Incomplete cached library.");
 count("bookFeed.markerQueries");
 const markerRows=await request(user,guard,root+":runQuery",{structuredQuery:{from:[{collectionId:"bookChangesV1"}],where:{fieldFilter:{field:{fieldPath:"changedAt"},op:"GREATER_THAN_OR_EQUAL",value:{timestampValue:timestamp(cache.cursor)}}}}},signal);
 count("bookFeed.markers",markerRows.filter(r=>r.document).length);
 const changes=markers(root,cache.cursor,markerRows);
 // A crash can leave a commit ahead of its asynchronous marker. Re-read
 // those exact IDs even if the change feed is still empty.
 if(verifyIds.length){
  if(!verifyIds.every(idValid))throw Error("Invalid pending book.");
  changes.ids=[...new Set([...changes.ids,...verifyIds])];
  count("bookFeed.pendingVerifications",verifyIds.length);
 }
 for(let i=0;i<changes.ids.length;i+=30){
  const names=changes.ids.slice(i,i+30).map(id=>prefix+id),expected=new Set(names);
  count("bookFeed.changedDocumentRequests",names.length);
  const rows=await request(user,guard,"projects/thousandth-chapter-dev/databases/(default)/documents:batchGet",{documents:names},signal);
  for(const row of rows){
   const d=row.found,name=d?.name||row.missing;
   if(!expected.delete(name)||d&&(typeof d.updateTime!=="string"||!d.fields)||(!d&&!row.missing))throw interrupted("Invalid changed-book response.");
   if(d)map.set(name,d);else map.delete(name);
  }
  if(expected.size)throw interrupted("Incomplete changed-book response.");
 }
 guard();return {documents:[...map.values()],cursor:{...changes.cursor,count:map.size},changed:changes.ids.length};
}
module.exports={grantCursor,usableCache,markers,getBooks,timestamp};
