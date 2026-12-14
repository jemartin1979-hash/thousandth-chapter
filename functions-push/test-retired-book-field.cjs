'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {priorityOnlyChange,clearPriority}=require('./retired-book-field');
const {migrate}=require('../scripts/retire-book-priority.cjs');
const sentinel=Symbol('delete'),deleteField=()=>sentinel;
const book={title:'An old copy',rating:4,notes:'High priority',readings:[{note:'Next up'}]};
function snapshot(path,row,update){
 const value=row&&structuredClone(row);
 return {ref:{path,update},exists:!!row,data:()=>value};
}
const path='users/a/books/b';
test('an old client cannot restore the field or cause duplicate alerts',async()=>{
 const writes=[];
 const event=(old,next)=>({data:{before:snapshot(path,old),after:snapshot(path,next,patch=>writes.push(patch))}});
 const stale={...book,priority:'High'};
 assert.equal(await priorityOnlyChange(event(book,stale),deleteField),true);
 assert.equal(await priorityOnlyChange(event(stale,book),deleteField),true);
 assert.equal(await priorityOnlyChange(event(stale,{...book,title:'Edited'}),deleteField),false);
 assert.equal(await priorityOnlyChange(event(book,{...stale,notes:'Updated'}),deleteField),false);
 assert.equal(await priorityOnlyChange(event(undefined,stale),deleteField),false);
 assert.equal(await priorityOnlyChange(event(stale,undefined),deleteField),false);
 assert.equal(await priorityOnlyChange(event(book,book),deleteField),false);
 assert.deepEqual(writes,Array(3).fill({priority:sentinel}));
});
test('cleanup is restricted to book fields, respects concurrent edits and never recreates deleted books',async()=>{
 const row={...book,priority:null};
 for(const other of ['users/a/notBooks/b','mail/x/books/b','users/a/sub/b/books/c']){
  assert.equal(await clearPriority(snapshot(other,row,()=>assert.fail()),deleteField),false);
 }
 const ref=snapshot(path,row,patch=>{assert.deepEqual(patch,{priority:sentinel});delete row.priority});
 row.title='New title';
 assert.equal(await clearPriority(ref,deleteField),true);
 assert.deepEqual(row,{...book,title:'New title'});
 assert.equal(await clearPriority(snapshot(path,{priority:'Low'},()=>{throw Object.assign(Error(),{code:5})}),deleteField),false);
});
test('one-time paginated cleanup retries failures, includes inactive accounts and skips unrelated collections',async()=>{
 const docs=new Map(Array.from({length:212},(_,i)=>['users/u'+i+'/books/b',{...book,priority:i?'High':''}]));
 docs.set('digest/owner/books/id',{priority:'untouched'});
 docs.set('users/z/books/plain',book);
 let failed=false,done=false,pages=0;
 const db={
  doc(key){assert.equal(key,'appConfig/removedBookPriorityV1');return {
   get:()=>({get:k=>{assert.equal(k,'complete');return done}}),set:v=>{done=v.complete}
  }},
  collectionGroup(k){
   assert.equal(k,'books');
   let count,offset=0;
   const entries=[...docs];
   return {
    select(field){assert.equal(field,'priority');return this},orderBy(field){assert.equal(field,'id');return this},
    limit(size){count=size;return this},startAfter(cursor){offset=entries.findIndex(([p])=>p===cursor.ref.path)+1;return this},
    get(){
     pages++;
     return {docs:entries.slice(offset,offset+count).map(([key,data])=>snapshot(key,data,patch=>{
      if(!failed&&key==='users/u204/books/b'){failed=true;throw Error('interrupted')}
      assert.deepEqual(patch,{priority:sentinel});delete data.priority;
     }))};
    }
   };
  }
 };
 await assert.rejects(migrate(db,'id',deleteField),/interrupted/);assert.equal(done,false);
 await migrate(db,'id',deleteField);
 assert.equal(done,true);assert.equal(pages,4);
 for(const [key,value] of docs)assert.deepEqual(value,key.startsWith('users/')?book:{priority:'untouched'});
 assert.deepEqual(await migrate(db,'id',deleteField),{skipped:true});assert.equal(pages,4);
});
