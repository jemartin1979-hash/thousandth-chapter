// Account-scoped, bounded local snapshots. The manifest is published only
// after every changed part is durably written. Legacy single-file snapshots
// remain readable. Two alternating slots per part preserve the last confirmed
// manifest if a write is interrupted; unchanged groups are not rewritten.
const PART_SIZE=8;
// Bounded parallel local reads: a 1,000-book cache no longer waits on
// about 125 serial storage round trips. Limit in-flight parts to three
// (24 documents) to protect memory on lower-memory phones.
const READ_CONCURRENCY=3;
const partKey=(key,index,slot)=>key+"-part-"+index+"-"+slot;
const validPart=p=>p&&[0,1].includes(p.slot)&&typeof p.marker==="string"&&/^[a-z0-9-]+$/.test(p.marker);
function parseManifest(raw,uid){
 if(!raw)return null;
 const m=JSON.parse(raw);
 if(m.uid!==uid)throw Error("Invalid cached library account.");
 if(m.schema!==2)return m;
 if(!Array.isArray(m.parts)||!Number.isSafeInteger(m.count)||m.count<0||m.parts.some(p=>!validPart(p)))throw Error("Invalid cached library manifest.");
 return m;
}
async function readPart(files,key,uid,manifest,i){
 const p=manifest.parts[i],raw=await files.read(partKey(key,i,p.slot));
 const value=raw&&JSON.parse(raw);
 if(!value||value.uid!==uid||value.index!==i||value.marker!==p.marker||!Array.isArray(value.documents)||!value.documents.length||value.documents.length>PART_SIZE)throw Error("Incomplete cached library part.");
 return value.documents;
}
async function readSnapshot(files,key,uid,preloaded){
 const m=parseManifest(preloaded===undefined?await files.read(key):preloaded,uid);
 if(!m)return {record:null,manifest:null};
 if(m.schema!==2)return {record:m,manifest:null};
 const documents=[];
 for(let i=0;i<m.parts.length;i+=READ_CONCURRENCY){
  const indices=Array.from({length:Math.min(READ_CONCURRENCY,m.parts.length-i)},(_,n)=>i+n);
  const parts=await Promise.all(indices.map(index=>readPart(files,key,uid,m,index)));
  // Promise.all retains manifest order, even if storage completes out of order.
  for(const part of parts)documents.push(...part);
 }
 return {record:{schema:1,uid,count:m.count,cursor:m.cursor,documents},manifest:m};
}
async function readSnapshotPreference(files,key,uid){
 const m=parseManifest(await files.read(key),uid);
 if(!m)return null;
 const name="projects/thousandth-chapter-dev/databases/(default)/documents/users/"+uid+"/preferences/library";
 if(m.schema!==2)return m.documents?.find(d=>d.name===name)||null;
 const i=m.preferencePart;
 if(!Number.isInteger(i)||i<0||i>=m.parts.length)return null;
 return (await readPart(files,key,uid,m,i)).find(d=>d.name===name)||null;
}
function sameDocs(a,b){return a.length===b.length&&a.every((d,i)=>d===b[i]||d.name===b[i].name&&d.updateTime===b[i].updateTime)}
async function writeSnapshot(files,key,record,previous,priorManifest,guard=()=>{}){
 const {uid,count,cursor,documents}=record,parts=[],prior=previous?.documents||[];
 let preferencePart=-1;
 const pref="projects/thousandth-chapter-dev/databases/(default)/documents/users/"+uid+"/preferences/library";
 for(let offset=0;offset<documents.length;offset+=PART_SIZE){
  guard();const index=offset/PART_SIZE,group=documents.slice(offset,offset+PART_SIZE),old=priorManifest?.parts[index];
  if(group.some(d=>d.name===pref))preferencePart=index;
  if(validPart(old)&&sameDocs(group,prior.slice(offset,offset+PART_SIZE))){parts.push(old);continue}
  const part={slot:old?.slot===0?1:0,marker:Date.now().toString(36)+"-"+Math.random().toString(36).slice(2)};
  // Only a fixed number of documents is serialized into any one buffer.
  await files.write(partKey(key,index,part.slot),JSON.stringify({uid,index,marker:part.marker,documents:group}));parts.push(part);
 }
 guard();const manifest={schema:2,uid,count,cursor,preferencePart,parts,...(record.snapshotBuild?{snapshotBuild:record.snapshotBuild}:{})};
 // Atomic replacement is implemented by the supplied account-local file store.
 if(JSON.stringify(manifest)!==JSON.stringify(priorManifest))await files.write(key,JSON.stringify(manifest));
 return manifest;
}
module.exports={readSnapshot,readSnapshotPreference,writeSnapshot,PART_SIZE};

