'use strict';
const {path,decode,valid}=require('./provider-policy');
// Caller must have verified the gateway proof and owner identity.
async function providerAdmin({db,fail,timestamp},uid,action,data){
 const ref=db.doc(path);
 if(action==='getBookProviders'&&!Object.keys(data).length)return decode(await ref.get());
 if(!uid||action!=='setBookProviders'||Object.keys(data).length!==2||!valid(data.flags)||
    !Number.isSafeInteger(data.revision)||data.revision<0||data.revision>=Number.MAX_SAFE_INTEGER)
  fail('invalid-argument','Invalid book provider settings.');
 return db.runTransaction(async tx=>{
  const before=decode(await tx.get(ref));
  if(before.revision!==data.revision)fail('aborted','Provider settings changed. Refresh before editing.');
  if(Object.keys(before.flags).every(k=>before.flags[k]===data.flags[k]))return before;
  const next={revision:before.revision+1,flags:data.flags};
  tx.create(db.doc(path+'/history/'+next.revision),{before:before.flags,...next,actor:uid,at:timestamp()});
  tx.set(ref,next);
  return next;
 });
}
module.exports={providerAdmin};
