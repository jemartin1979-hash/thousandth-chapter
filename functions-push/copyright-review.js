'use strict';
// Only called after betaAdministration gateway proof and requireOwner.
const {createHash}=require('node:crypto');
const fields=['cover','description','signaturePhoto'];
const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const revision=(uid,s)=>createHash('sha256').update(JSON.stringify([uid,s.id,s.updateTime.seconds,s.updateTime.nanoseconds])).digest('hex');
async function copyrightReview({db,fail,timestamp,deleteField},request){
 const {action,uid,caseId,bookId,isbn,field,expected,confirm}=request.data;
 const remove=action==='removeLibraryField';
 const keys=['action','uid','caseId',...(remove?['bookId','field','expected','confirm']:[isbn!==undefined?'isbn':'bookId'])];
 if(!['reviewLibraryFields','removeLibraryField'].includes(action)||!id(uid)||
    typeof caseId!=='string'||!/^[-A-Za-z0-9_]{4,60}$/.test(caseId)||
    (!remove&&isbn!==undefined?typeof isbn!=='string'||!/^([0-9]{9}[0-9X]|[0-9]{13})$/.test(isbn):!id(bookId))||
    Object.keys(request.data).some(k=>!keys.includes(k))||
    (remove&&(!fields.includes(field)||typeof expected!=='string'||!/^[a-f0-9]{64}$/.test(expected)||confirm!=='REMOVE '+caseId)))
   fail('invalid-argument','Invalid review target.');
 const age=Date.now()/1000-request.auth.token.auth_time;
 if(!Number.isFinite(age)||age< -60||age>300||request.auth.token.firebase?.sign_in_provider==='custom')fail('permission-denied','Sign in again for copyright review.');
 const books=db.collection('users/'+uid+'/books');
 const audit=db.collection('ttcCopyrightEventsV1');
 const entry=s=>({bookId:s.id,title:String(s.get('title')||'').slice(0,140),isbn:String(s.get('isbn')||'').slice(0,20),
  fields:fields.filter(k=>typeof s.get(k)==='string'&&!!s.get(k)),revision:revision(uid,s)});
 const base={uid,caseId,actor:request.auth.uid,at:timestamp()};
 if(!remove){
  const docs=isbn?(await books.where('isbn','==',isbn).select('title','isbn',...fields).limit(6).get()).docs:[await books.doc(bookId).get()];
  const matches=docs.filter(s=>s.exists&&id(s.id)).slice(0,5).map(entry);
  await audit.doc().create({...base,action,bookIds:matches.map(m=>m.bookId)});
  return {matches,more:docs.length>5};
 }
 const ref=books.doc(bookId),event=audit.doc();
 return db.runTransaction(async tx=>{
  const s=await tx.get(ref);
  if(!s.exists||revision(uid,s)!==expected||!entry(s).fields.includes(field))fail('aborted','Book changed. Review again.');
  tx.update(ref,{[field]:deleteField()});
  tx.create(event,{...base,action,bookId,field,expected});
  return {removed:field,caseId};
 });
}
module.exports={copyrightReview};
