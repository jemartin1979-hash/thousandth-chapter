'use strict';
const {randomUUID}=require('node:crypto');
// Fold overlapping writes into the current pass and one more pass. A request
// arriving during delivery cannot be erased by the worker finishing that pass.
async function liveWork(db,ref,request,process,now,combine){
 const leaseOwner=randomUUID();
 let job=await db.runTransaction(async tx=>{
  const prior=(await tx.get(ref)).data();
  if(!prior&&!request)return null;
  // An incremental worker must retain every changed ID across concurrent
  // deliveries and lease recovery. Other jobs only need the retry flag.
  const payload=prior&&request&&combine?combine(prior,request):(prior||request);
  if(prior?.dueAt>now()){
   if(request&&(combine||!prior.again))tx.set(ref,{...payload,again:true});
   return null;
  }
  const active={...payload,leaseOwner,dueAt:now()+135000,pass:prior?.pass||randomUUID()};
  tx.set(ref,active);return active;
 });
 while(job){
  try{
   const current=job;
   await process({id:current.pass,data:()=>current,ref});
  }catch(error){
   await db.runTransaction(async tx=>{
    const row=(await tx.get(ref)).data();
    if(row?.leaseOwner===leaseOwner)tx.set(ref,{...row,dueAt:now()});
   });
   throw error;
  }
  job=await db.runTransaction(async tx=>{
   const row=(await tx.get(ref)).data();
   if(row?.leaseOwner!==leaseOwner)return null;
   if(!row.again){tx.delete(ref);return null}
   const next={...row,again:false,pass:randomUUID(),dueAt:now()+135000};
   tx.set(ref,next);return next;
  });
 }
}
module.exports={liveWork};
