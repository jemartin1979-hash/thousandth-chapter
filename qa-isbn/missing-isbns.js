'use strict';
const checksum13=x=>[...x].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10===0;
function isbn13(value){
 const s=String(value??'').replace(/[\s-]/g,'').toUpperCase();
 if(/^97[89]\d{10}$/.test(s)&&checksum13(s))return s;
 if(/^\d{9}[\dX]$/.test(s)&&[...s].reduce((a,c,i)=>a+(c==='X'?10:Number(c))*(10-i),0)%11===0){
  const p='978'+s.slice(0,9);return p+((10-[...p].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10)%10);
 }
 return '';
}

function codes(message){
 const s=String(message||'').slice(0,3000);
 if(!/isbn|add book search|not found|can.?t find|couldn.?t find|missing|barcode|scan|no results/i.test(s))return [];
 return [...new Set((s.match(/(?<!\d)(?:97[89][ -]?)?(?:\d[ -]?){9}[\dXx](?!\d)/g)||[]).map(isbn13).filter(Boolean))].slice(0,8);
}
async function queue(db,data,fail){
 const reports=db.collection('feedbackSubmissions');
 const valid=x=>typeof x==='string'&&/^[\da-f]{64}$/.test(x);
 if(data.id){
  const {id,isbn,status}=data;
  if(!valid(id)||!isbn||isbn13(isbn)!==isbn||!['open','resolved','dismissed'].includes(status))return fail('invalid-argument','Invalid report.');
  const ref=reports.doc(id);
  return db.runTransaction(async tx=>{
   const doc=(await tx.get(ref)).data();
   if(!doc||!codes(doc.message).includes(isbn))return fail('not-found','Report unavailable.');
   tx.update(ref,{['isbnReview.'+isbn]:status});
   return {id,isbn,status};
  });
 }
 let q=reports.orderBy('createdAt','desc');
 if(data.cursor){
  if(!valid(data.cursor))return fail('invalid-argument','Invalid cursor.');
  const cursor=await reports.doc(data.cursor).get();
  if(!cursor.exists)return fail('not-found','Refresh reports.');
  q=q.startAfter(cursor);
 }
 const docs=(await q.limit(20).get()).docs;
 const rows=docs.flatMap(d=>{
  const r=d.data();
  return codes(r.message).map(isbn=>({id:d.id,isbn,at:r.createdAt.toMillis(),
   status:r.isbnReview?.[isbn]||'open'}));
 });
 return {rows,cursor:docs.length===20?docs.at(-1).id:null};
}
module.exports={codes,queue};
