'use strict';
const assert=require('node:assert/strict');
const {initializeApp,deleteApp}=require('firebase-admin/app');
const {getFirestore,FieldPath}=require('firebase-admin/firestore');
const {subscriptionAccessReader}=require('../functions/subscription-access');
const {expiredLibrary}=require('../functions/expired-library');
const reject=(code,message)=>{throw Object.assign(Error(message),{code})};

(async()=>{
 if(!process.env.FIRESTORE_EMULATOR_HOST)throw Error('Use the Firestore emulator.');
 const timeout=setTimeout(()=>{console.error('Archive emulator test timed out.');process.exit(1)},90000);
 const app=initializeApp({projectId:'demo-ttc-subscriptions'});
 try{
  const db=getFirestore(app),uid='retained-owner',auth={uid,token:{email_verified:true}};
  const page=expiredLibrary({db,FieldPath,readAccess:subscriptionAccessReader(db),reject});
  const grant=db.doc('subscriptionEntitlements/'+uid);
  const plan={store:'app-store',environment:'production',plan:'monthly',paidThroughMs:100,revoked:false};
  const data={endedAtMs:100,plan:'monthly',purpose:'view'};
  let batch=db.batch();
  const collection=db.collection('users/'+uid+'/books');
  batch.set(grant,plan);batch.set(db.doc('approvedUsers/'+uid),{enabled:true});
  batch.set(db.doc('users/unrelated/books/z'),{title:'Other owner'});
  console.log('Seeding synthetic account and grant');
  await batch.commit();
  batch=db.batch();
  console.log('Seeding synthetic retained books in bounded batches');
  // Reverse dates relative to document order, plus a legacy missing date.
  for(let i=0;i<135;i++){
   const id=String(i).padStart(3,'0');
   const book={id:'spoofed',title:'Copy '+id,isbn:'9780306406157',insuranceDocuments:[{title:'Private'}],
    cover:i<15?'x'.repeat(410000):'cover',price:i};
   if(i!==50)book.added=new Date((140-i)*86400000).toISOString();
   batch.set(collection.doc(id),book);
   // Keep each write small even when the data set spans multiple large covers.
   if(i<15&&i%2===1){
    await batch.commit();batch=db.batch();
   }
  }
  await batch.commit();
  console.log('Reading expired monthly selection');
  const first=await page({auth,data});
  assert.deepEqual(first.books.map(b=>b.id),['050',...Array.from({length:19},(_,i)=>String(134-i))]);
  assert.equal(first.next,null);
  await assert.rejects(page({auth,data:{...data,cursor:'003'}}),{code:'invalid-argument'});
  const all=async(data)=>{
   const rows=[];let cursor;
   do{
    const result=await page({auth,data:cursor?{...data,cursor}:data});
    assert.ok(JSON.stringify(result).length<6*1024*1024);
    rows.push(...result.books);cursor=result.next;
    assert.ok(rows.length<=135);
   }while(cursor);
   assert.deepEqual(rows.map(b=>b.id),Array.from({length:135},(_,i)=>String(i).padStart(3,'0')));
   assert.ok(rows.every(b=>!b.insuranceDocuments));
   return rows;
  };
  console.log('Reading monthly CSV pages');
  const csv=await all({...data,purpose:'csv'});
  assert.ok(csv.every(b=>!b.cover));
  console.log('Transitioning to annual expiry');
  await grant.update({plan:'annual'});
  await assert.rejects(page({auth,data}),{code:'permission-denied'});
  const annual={...data,plan:'annual'};
  console.log('Reading annual library pages');
  const full=await all(annual);
  assert.equal(full[0].cover.length,410000);
  const start=await page({auth,data:annual});
  assert.ok(start.next&&start.books.length<64,'response size is bounded even for custom covers');
  console.log('Checking renewal between pages');
  await grant.update({paidThroughMs:Date.now()+86400000});
  await assert.rejects(page({auth,data:{...annual,cursor:start.next}}),{code:'permission-denied'});
  assert.equal((await collection.get()).size,135);
  assert.equal((await collection.doc('000').get()).data().insuranceDocuments[0].title,'Private');
  console.log('PASS: expired monthly first 20, annual all, full CSV, paginated covers, renewal and untouched retained records');
 }catch(error){
  console.error('Archive emulator failure',error);throw error;
 }finally{await deleteApp(app);clearTimeout(timeout)}
})().catch(error=>{console.error(error);process.exitCode=1});
