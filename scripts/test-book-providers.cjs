'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {providerAdmin}=require('../functions-push/provider-admin');
const {adminGateway}=require('../functions-push/admin-gateway');
const {requireOwner}=require('../functions-push/beta-owner');
const p=require('../functions/provider-policy');
const fail=code=>{throw Error(code)};
const files=dir=>fs.readFileSync(path.resolve(__dirname,'../'+dir),'utf8');
assert.equal(files('functions/provider-policy.js'),files('functions-push/provider-policy.js'));
const beta=files('functions-push/beta.js');
assert(beta.indexOf('await requireOwner(')>0&&beta.indexOf('await requireOwner(')<beta.indexOf('providerAdmin('));
assert(files('functions/index.js').includes("providerPolicy:require('./provider-policy').reader(db)"));
(async()=>{
 const data=new Map();let reads=0,now=0;
 const db={doc:k=>({k,get:async()=>{reads++;return {exists:data.has(k),data:()=>data.get(k)}}}),
 runTransaction:fn=>fn({get:r=>r.get(),create:(r,v)=>{assert(!data.has(r.k));data.set(r.k,v)},set:(r,v)=>data.set(r.k,v)})};
 const call=(action,v={})=>providerAdmin({db,fail,timestamp:()=>123},'owner',action,v);
 for(const action of ['getBookProviders','setBookProviders','providerImpact','providerHistory','reviewLibraryFields','removeLibraryField']){
  assert.throws(()=>adminGateway({data:{action}},'betaAdministration',fail,{publicFeature:true}),/permission-denied/);
  await assert.rejects(requireOwner({auth:{uid:'reader'},data:{action}},{db,fail}),/permission-denied/);
 }
 const fixture={select(){return this},limit(n){assert.equal(n,201);return this},get:async()=>({docs:[{ref:{path:"users/private/books/1"},data:()=>({cover:"https://covers.openlibrary.org/b/id/123.jpg",referenceSource:"Google Books"})}]})};
 db.collection=db.collectionGroup=()=>fixture;
 const report=await call("providerImpact");assert.equal(report.users,1);assert.equal(report.library.google,1);assert.equal(report.library.open,1);assert(!JSON.stringify(report).includes("private"));
 const read=p.reader(db,()=>now);
 await Promise.all(Array.from({length:100},()=>read()));assert.equal(reads,1);
 const original=await call('getBookProviders');
 assert(!original.flags.google&&!original.flags.googleArt);
 const draft={revision:0,flags:{...original.flags,external:false}};
 for(const v of [{...draft,extra:true},{...draft,flags:{...draft.flags,google:1}},{...draft,flags:{...draft.flags,x:true}},{revision:0,flags:{}},{}])
  await assert.rejects(call('setBookProviders',v),/invalid-argument/);
 assert.equal(data.size,0);
 let next=await call('setBookProviders',draft);
 assert.equal(next.revision,1);assert.equal(data.size,2);
 assert.equal(data.get(p.path+'/history/1').actor,'owner');
 await assert.rejects(call('setBookProviders',draft),/aborted/);
 await call('setBookProviders',next);assert.equal(data.size,2);
 now=10000;const off=await read();
 assert.deepEqual(Object.keys(off).sort(),['flags','revision']);
 for(const [k,v] of Object.entries(off.flags))assert.equal(v,k==='catalog');
 for(const key of ['open','openArt','publisherArt'])assert.equal(original.flags[key],false);
 const restored={...original.flags,open:true,openArt:true,publisherArt:true};
 const enabled=await call('setBookProviders',{revision:1,flags:restored});
 assert.deepEqual((await call('getBookProviders')).flags,enabled.flags);
 assert.equal(p.decode({exists:true,data:()=>({revision:1,flags:restored})}).flags.open,false);
 const only=flag=>p.effective({...original,flags:{...restored,[flag]:false}}).flags;
 assert(only('google').open&&!only('google').google&&!only('google').googleArt);
 assert(!only('covers').openArt&&only('covers').open&&!only('covers').otherArt);
 assert(!only('imports').google&&!only('imports').open&&!only('imports').crossref);
 data.set(p.path,{revision:2,flags:{}});now+=10000;await assert.rejects(read(),/Invalid/);
 console.log("PASS provider gateway, non-owner, validation, atomic audit shape, stale edits, projections, cache and malformed policy");
})().catch(e=>{console.error(e);process.exitCode=1});
