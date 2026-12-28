const assert=require('node:assert/strict'),{queue,codes}=require('./missing-isbns');
const isbn='9780008508517',id='a'.repeat(64);
assert.deepEqual(codes('Add Book Search · 0008508518 · ISBN 978-0-00-850851-7'),[isbn]);
assert.deepEqual(codes('scan 9780008508518'),[]);
assert.deepEqual(codes('phone 0008508518'),[]);
const row={id,data:()=>({message:'missing ISBN '+isbn,createdAt:{toMillis:()=>1},email:'private'})};
const db={collection:n=>{assert.equal(n,'feedbackSubmissions');return db},doc:()=>row,orderBy:()=>db,limit:n=>{assert.equal(n,20);return db},get:async()=>({docs:[row]}),runTransaction:fn=>fn({get:async()=>row,update:(r,x)=>assert.deepEqual(x,{['isbnReview.'+isbn]:'resolved'})})};
(async()=>{
 const fail=()=>{throw Error('invalid')};
 assert.deepEqual((await queue(db,{},fail)).rows,[{id,isbn,at:1,status:'open'}]);
 await queue(db,{id,isbn,status:'resolved'},fail);
 await assert.rejects(queue(db,{id,isbn:'9780306406157',status:'resolved'},fail));
 await assert.rejects(queue(db,{id,isbn,status:'bad'},fail));
 console.log('PASS queue');
})();