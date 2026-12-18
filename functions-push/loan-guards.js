'use strict';
// One server-owned reservation index per library. Every changeset is written in
// the same transaction as the authoritative loan and lock. The client never
// receives the map or writes to it. Firestore rules consult it only on removal
// or ownership/format changes; a whole book batch shares the same document.
const safeId=x=>typeof x==='string'&&x.length>0&&x.length<=1500&&!x.includes('/')&&x!=='.'&&x!=='..'&&!/^__.*__$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const guardRef=(db,uid)=>db.doc('loanGuardsV1/'+uid);
function decodeGuard(snapshot){
 if(!snapshot.exists)return new Map();
 const value=snapshot.data(),locks=value?.locks;
 if(value?.version!==1||!locks||typeof locks!=='object'||Array.isArray(locks)||
   Object.entries(locks).some(([id,loan])=>!safeId(id)||!hex(loan)))throw Error('Invalid reservation index.');
 return new Map(Object.entries(locks));
}
function encodeGuard(locks){
 const next={version:1,locks:Object.fromEntries(locks)};
 // Keep ample room for Firestore document overhead. Fail before any partial write.
 if(locks.size>2048||Buffer.byteLength(JSON.stringify(next))>600000)throw Error('Reservation index capacity exceeded.');
 return next;
}
function writeGuard(tx,ref,locks){
 if(locks.size)tx.set(ref,encodeGuard(locks));else tx.delete(ref);
}
module.exports={guardRef,decodeGuard,encodeGuard,writeGuard,safeId,hex};
