const assert=require('node:assert/strict');
const fs=require('node:fs');
const {readMaintenance,writeMaintenance,guardMaintenance,DEFAULT_MESSAGE}=require('../functions-push/maintenance');
const owner=require('../functions-push/maintenance').guardMaintenance.toString();
let current,reads=0;
const ref={get:async()=>{reads++;return {data:()=>current}}};
const db={doc:path=>{assert.equal(path,'appConfig/maintenance');return ref},runTransaction:fn=>fn({get:r=>r.get(),set:(_r,value)=>{current=value}})};
class HttpsError extends Error{constructor(code,message,details){super(message);Object.assign(this,{code,details})}}
const fail=(code,message)=>{throw new HttpsError(code,message)};
(async()=>{
 assert.deepEqual(await readMaintenance(db),{enabled:false,message:DEFAULT_MESSAGE,revision:0});
 const request={auth:{uid:'ordinary',token:{email_verified:true}}};
 await guardMaintenance(request,db,HttpsError);
 await writeMaintenance(db,{enabled:true,message:' Scheduled testing ',revision:0},fail,()=>1);
 assert.equal((await readMaintenance(db)).message,'Scheduled testing');
 await assert.rejects(guardMaintenance(request,db,HttpsError),e=>e.details.maintenance&&e.details.message==='Scheduled testing');
 const uid=fs.readFileSync('functions-push/maintenance.js','utf8').match(/uid==="([^"]+)"/)[1];
 const before=reads;await guardMaintenance({auth:{uid,token:{email_verified:true}}},db,HttpsError);assert.equal(reads,before);
 await assert.rejects(guardMaintenance({auth:{uid,token:{email_verified:false}}},db,HttpsError));
 await assert.rejects(writeMaintenance(db,{enabled:false,message:'',revision:0},fail,()=>1));
 await assert.rejects(writeMaintenance(db,{enabled:false,message:'x'.repeat(501),revision:1},fail,()=>1));
 assert.deepEqual(await writeMaintenance(db,{enabled:false,message:'',revision:1},fail,()=>2),{enabled:false,message:DEFAULT_MESSAGE,revision:2});
 await guardMaintenance(request,db,HttpsError);
 for(const p of ['functions/maintenance.js','functions-pricing/maintenance.js'])assert.equal(fs.readFileSync(p,'utf8'),fs.readFileSync('functions-push/maintenance.js','utf8'));
 console.log('Maintenance policy, revision, owner exemption and standard member gate PASS');
})().catch(e=>{console.error(e);process.exitCode=1});
