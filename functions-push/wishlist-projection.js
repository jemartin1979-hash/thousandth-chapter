'use strict';
const {createHash,randomUUID}=require('node:crypto');
const age=7*24*60*60*1000, maxRows=1000,maxBytes=224*1024;
const versionPattern=/^[0-9a-f-]{36}$/;
const digest=(salt,kind,value)=>value?createHash('sha256').update(JSON.stringify([salt,kind,value])).digest('hex'):'';
function keyIdentity(salt,x){return {isbn:digest(salt,'isbn',x.isbn),work:digest(salt,'work',x.work)}}
function safeId(id){return typeof id==='string'&&id.length>0&&id.length<=1500&&!id.includes('/')&&id!=='.'&&id!=='..'}
function validDigest(value){return value===''||typeof value==='string'&&/^[0-9a-f]{64}$/.test(value)}
function buildProjection(version,rows,stamp,salt=randomUUID()){
 if(!versionPattern.test(version)||rows.length>maxRows)return null;
 const projection={schema:2,version,salt,createdAt:stamp,count:rows.length,rows:rows.map(w=>({id:w.id,identity:keyIdentity(salt,w.identity)}))};
 return Buffer.byteLength(JSON.stringify(projection),'utf8')<=maxBytes?projection:null;
}
function validProjection(projection,version,stamp){
 if(!projection||projection.schema!==2||projection.version!==version||
    !versionPattern.test(projection.salt)||!Number.isSafeInteger(projection.createdAt)||
    stamp<projection.createdAt||stamp-projection.createdAt>=age||!Array.isArray(projection.rows)||
    projection.count!==projection.rows.length||projection.rows.length>maxRows)return false;
 const seen=new Set();
 for(const row of projection.rows){
  if(!safeId(row?.id)||seen.has(row.id)||!validDigest(row.identity?.isbn)||!validDigest(row.identity?.work))return false;
  seen.add(row.id);
 }
 return true;
}
// An account's derived projection lives in its own server-write-only (for
// clients) change-feed subtree, below a nested collection rather than an
// ordinary change-feed document. The existing recursive account deletion
// removes it. It is never readable by a connected reader or another account.
const projectionRef=(db,uid)=>db.doc('users/'+uid+'/bookChangesV1/_server/projections/wishlistDiscoveryV2');
module.exports={buildProjection,validProjection,keyIdentity,projectionRef};
