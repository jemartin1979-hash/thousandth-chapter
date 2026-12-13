'use strict';
const assert=require('node:assert/strict');
const {initializeApp,deleteApp}=require('firebase-admin/app');
const {getFirestore,FieldValue,FieldPath,Timestamp}=require('firebase-admin/firestore');
const {bookChangeRecorder}=require('../functions-push/book-changes');
const {freeScanUsage}=require('../functions/free-scan-usage');
assert.match(process.env.FIRESTORE_EMULATOR_HOST||'',/^(localhost|127\.0\.0\.1):\d+$/);
const projectId='demo-ttc-subscriptions';
const apps=['writer','reader'].map(name=>initializeApp({projectId},name));
const [db,remote]=apps.map(a=>getFirestore(a));
const uid='sync-test',path='users/'+uid+'/books';
const record=bookChangeRecorder({db:()=>db,serverTimestamp:()=>FieldValue.serverTimestamp()});
const service=freeScanUsage({db,readAccess:async()=>({mobileLibrary:'premium',canUseWeb:true})});
(async()=>{
 let i=0;
 async function change(id,title){
  const ref=db.collection(path).doc(id);
  if(title)await ref.set({title});else await ref.delete();
  await record({id:'e'+(++i),params:{uid,bookId:id}});
 }
 await change('a','First');
 const {bookSync:g}=await service.access({auth:{uid},data:{bookSync:1}});
 assert.equal(g.version,1);
 const local=new Map((await remote.collection(path).get()).docs.map(d=>[d.id,d.data().title]));
 let time=new Timestamp(g.seconds,g.nanoseconds);
 const changes=remote.collection('users/'+uid+'/bookChangesV1');
 let last=[];
 async function refresh(){
  const m=await changes.where('changedAt','>=',time).get();
  const updates=m.docs.filter(d=>!last.includes(d.data().token));
  if(!updates.length)return 0;
  const ids=updates.map(d=>d.id);
  const result=await remote.collection(path).where(FieldPath.documentId(),'in',ids).get();
  for(const id of ids)local.delete(id);
  for(const d of result.docs)local.set(d.id,d.data().title);
  time=m.docs.at(-1).data().changedAt;last=m.docs.map(d=>d.data().token);
  return result.size;
 }
 await refresh();assert.equal(await refresh(),0);
 await change('b','Second');assert.equal(await refresh(),1);assert.equal(local.size,2);
 await change('a','New');assert.equal(await refresh(),1);assert.equal(local.get('a'),'New');
 await change('b',null);assert.equal(await refresh(),0);assert.deepEqual([...local],[['a','New']]);
 console.log('PASS: Firestore emulator, independent clients, server timestamp, changed books and deletions');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>Promise.all(apps.map(deleteApp)));
