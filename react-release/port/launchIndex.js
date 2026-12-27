// Read-only projection of the last confirmed personal snapshot. No tokens,
// shared inventory or authority. The full raw manifest is still canonical.
const {PART_SIZE}=require("./snapshotStorage");
const MAX_INDEX_CHARS=900000;
const SKIP=new Set(["insuranceDocuments","signaturePhoto","receipt","attachment","coverPhoto"]);
const keyFor=key=>key+"-launch-index-v1";
const tokenFor=manifest=>JSON.stringify(manifest);
function compactData(data){
 let used=0;
 function spend(n){used+=n;if(used>MAX_INDEX_CHARS)throw Error("Launch index too large.");}
 function copy(value,key){
  if(SKIP.has(key))return undefined;
  if(typeof value==="string"){
   if(/^data:/i.test(value)||value.length>8000)return key==="cover"?"":undefined;
   spend(JSON.stringify(value).length);return value;
  }
  if(value===null||typeof value==="boolean"||typeof value==="number"){spend(JSON.stringify(value).length);return value;}
  if(Array.isArray(value)){spend(value.length+2);return value.map(v=>copy(v,key)??null);}
  if(!value||typeof value!=="object")return undefined;
  const out={};spend(2);
  for(const [k,v] of Object.entries(value)){
   if(k==="__proto__"||k==="constructor"||k==="prototype")continue;
   const next=copy(v,k);if(next!==undefined){spend(JSON.stringify(k).length+2);out[k]=next;}
  }
  return out;
 }
 try{
  const rows=data.books.map(b=>copy(b));const settings=copy(data.settings)||{},alerts=copy(data.alerts)||{},years=copy(data.years)||{};
  return {rows,settings,alerts,years};
 }catch{return null;}
}
function validManifest(m,uid){
 return m&&m.schema===2&&m.uid===uid&&Number.isSafeInteger(m.count)&&m.count>=0&&(!m.cursor||m.cursor.owner===uid&&m.cursor.count===m.count)&&Array.isArray(m.parts)&&m.parts.length>=Math.ceil(m.count/PART_SIZE)&&m.parts.every(p=>p&&[0,1].includes(p.slot)&&typeof p.marker==="string"&&/^[a-z0-9-]+$/.test(p.marker));
}
function validRows(rows,count){
 return Array.isArray(rows)&&rows.length===count&&rows.every(b=>b&&typeof b.id==="string"&&b.id&&b.id.length<=1500&&!b.id.includes("/")&&![".",".."].includes(b.id)&&!/^__.*__$/.test(b.id))&&new Set(rows.map(b=>b.id)).size===count;
}
async function readLaunchIndex(files,key,uid,preloaded){
 try{
  const raw=await files.read(keyFor(key));
  if(!raw||typeof raw!=="string"||raw.length>MAX_INDEX_CHARS)return null;
  const index=JSON.parse(raw);
  if(index.version!==1||index.uid!==uid||!Number.isSafeInteger(index.count)||index.count<0||!validRows(index.rows,index.count))return null;
  const manifestRaw=preloaded===undefined?await files.read(key):await preloaded;
  if(!manifestRaw||typeof manifestRaw!=="string"||manifestRaw.length>150000)return null;
  const manifest=JSON.parse(manifestRaw);
  if(!validManifest(manifest,uid)||manifest.count!==index.count||tokenFor(manifest)!==index.token)return null;
  for(const field of ["settings","alerts","years"])if(!index[field]||typeof index[field]!=="object"||Array.isArray(index[field]))return null;
  return {data:{books:index.rows,settings:index.settings,alerts:index.alerts,years:index.years},manifest,token:index.token};
 }catch{return null;}
}
async function writeLaunchIndex(files,key,manifest,data,previousToken,guard=()=>{}){
 if(!manifest||!validManifest(manifest,manifest.uid)||!data||!Array.isArray(data.books))return null;
 const token=tokenFor(manifest);
 if(token===previousToken)return token;
 // Never serialize binary/photo strings, or an unbounded collection, into
 // one string. The raw part writer is unaffected and remains authoritative.
 const compact=compactData(data);
 if(!compact||!validRows(compact.rows,manifest.count))return null;
 const index={version:1,uid:manifest.uid,count:manifest.count,token,...compact};
 const raw=JSON.stringify(index);
 if(raw.length>MAX_INDEX_CHARS)return null;
 guard();await files.write(keyFor(key),raw);guard();
 return token;
}
module.exports={readLaunchIndex,writeLaunchIndex,compactData,MAX_INDEX_CHARS,keyFor};
