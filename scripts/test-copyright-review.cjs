const assert=require('node:assert/strict');
const {copyrightReview}=require('../functions-push/copyright-review');
const records=[],book={title:'Example',cover:'private-image',notes:'private-notes',description:'private-text',signaturePhoto:'private-signature',isbn:'9780306406157'};
let version=1;
const doc={get:async()=>({exists:true,id:'book',get:k=>book[k],updateTime:{seconds:version,nanoseconds:1}})};
const audit={create:v=>records.push(v)};
const db={collection:path=>{assert(['users/reader/books','ttcCopyrightEventsV1'].includes(path));return {doc:id=>id?doc:audit}},
 runTransaction:fn=>fn({get:r=>r.get(),create:(r,v)=>r.create(v),update:(r,v)=>{assert.equal(r,doc);for(const k in v){assert.equal(v[k],'DELETE');delete book[k]}version++}})};
const req={uid:'reader',caseId:'TEST-1',action:'reviewLibraryFields',bookId:'book'};
const run=(data,auth_time=Date.now()/1000)=>copyrightReview({db,fail:c=>{throw Error(c)},timestamp:()=>123,deleteField:()=>'DELETE'},{data,auth:{uid:'owner',token:{auth_time}}});
(async()=>{
 const result=await run(req);
 assert(!JSON.stringify(result).includes('private-'));
 const remove={...req,action:'removeLibraryField',field:'cover',confirm:'REMOVE TEST-1',expected:result.matches[0].revision};
 for(const patch of [{field:'notes'},{field:'title'},{field:'cover.url'},{confirm:''},{uid:'../reader'},{bookId:'..'},{isbn:'9780306406157'},{caseId:''}]){
  await assert.rejects(run({...remove,...patch}),/invalid-argument/);
 }
 await assert.rejects(run(remove,0),/permission-denied/);
 version++;await assert.rejects(run(remove),/aborted/);
 assert.equal(book.cover,'private-image');
 remove.expected=(await run(req)).matches[0].revision;
 await run(remove);await assert.rejects(run(remove),/aborted/);
 assert(!book.cover&&book.notes&&book.title&&book.description&&book.signaturePhoto);
 assert.equal(records.length,3);assert(!JSON.stringify(records).includes('private-'));
 console.log('PASS one field, case, fresh authentication, stale revision, replay, audit privacy');
})().catch(e=>{console.error(e);process.exitCode=1});
