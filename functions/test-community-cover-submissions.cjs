'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const jpeg=require('jpeg-js');
const {service,publicEdition,bibliographic}=require('./community-catalog');
const {normalizeArtwork,checkedJPEG}=require('./community-cover-submissions');
const isbn='9780306406157',book={isbn,title:'A book',author:'A writer',pages:123,format:'Hardcover'};
const prefix='data:image/jpeg;base64,';
function photo(color,width=64,height=96){
 const data=Buffer.alloc(width*height*4);for(let i=0;i<data.length;i+=4){data[i]=color;data[i+1]=(i/4)%255;data[i+2]=80;data[i+3]=255}
 return prefix+jpeg.encode({width,height,data},85).data.toString('base64');
}
test('server decodes and re-encodes submitted JPEG; strips comments and rejects invalid or oversized data',()=>{
 const src=Buffer.from(photo(50).slice(prefix.length),'base64'),secret=Buffer.from('PRIVATE PHOTO METADATA'),marker=Buffer.from([255,254,0,secret.length+2]);
 const tagged=prefix+Buffer.concat([src.subarray(0,2),marker,secret,src.subarray(2)]).toString('base64');
 const out=normalizeArtwork(tagged),bytes=checkedJPEG(out);
 assert.ok(bytes);assert.equal(bytes.includes(secret),false);assert.equal(jpeg.decode(bytes).width,64);
 for(const invalid of ['data:image/png;base64,AAAA',prefix+'AAAA',photo(20,641,64),prefix+'A'.repeat(92000)])assert.throws(()=>normalizeArtwork(invalid));
});
function fixture(allowSharedCovers=true){
 const data=new Map(),reads=[];
 for(const uid of ['owner','reader','second','delegate']){data.set('approvedUsers/'+uid,{enabled:true});data.set('users/'+uid+'/books/local',{...book,notes:'PRIVATE',signaturePhoto:'PRIVATE',cover:'PRIVATE',ownerEmail:'private@example.com'});}
 let premium=true,now=1780000000000;
 const copy=x=>x===undefined?undefined:structuredClone(x);
 const snapshot=(k,from=data)=>({id:k.split('/').at(-1),data:()=>copy(from.get(k))});
 const doc=k=>({k,get:async()=>{reads.push(k);return snapshot(k)},set:async v=>data.set(k,copy(v))});
 function query(name,filters=[],after='',max=Infinity){
  const rows=()=>[...data.keys()].filter(k=>k.startsWith(name+'/')&&filters.every(([f,op,v])=>op==='=='&&data.get(k)[f]===v)).sort().filter(k=>k.split('/').at(-1)>after).slice(0,max).map(k=>snapshot(k));
  return {doc:id=>doc(name+'/'+id),where:(...f)=>query(name,[...filters,f],after,max),orderBy:()=>query(name,filters,after,max),startAfter:id=>query(name,filters,id,max),limit:n=>query(name,filters,after,n),count:()=>({get:async()=>({data:()=>({count:rows().length})})}),get:async()=>({docs:rows()})};
 }
 const db={doc,collection:query,runTransaction:async fn=>{
  const staged=new Map(data);let written=false;
  const result=await fn({get:async ref=>{assert.equal(written,false,'transaction reads before writes');reads.push(ref.k);return snapshot(ref.k,staged)},set:(ref,v,opts)=>{written=true;staged.set(ref.k,copy(opts?.merge?{...staged.get(ref.k),...v}:v))},delete:ref=>{written=true;staged.delete(ref.k)},update:(ref,v)=>{written=true;staged.set(ref.k,copy({...staged.get(ref.k),...v}))}});
  data.clear();for(const [k,v] of staged)data.set(k,v);return result;
 }};
 const catalog=service({allowSharedCovers,db,project:()=>'thousandth-chapter-dev',ownerUid:'owner',ownerCheck:r=>{if(r.auth?.uid!=='owner')throw Error('owner only')},readAccess:async()=>({canChangeBooks:premium,premiumFeatures:premium?['fullLookup','cloudBackupAndSync']:[]}),fetcher:async()=>({ok:false}),now:()=>++now,HttpsError:class extends Error{constructor(code,message){super(message);this.code=code}}});
 const req=(uid,d,verified=true)=>({auth:{uid,token:{email_verified:verified}},data:d});
 const member=(uid,action,d={},verified=true)=>catalog.proposeOwnBook(req(uid,{action,isbn,...d},verified));
 const owner=(action,d={},uid='owner')=>catalog.review(req(uid,{action,...d}));
 const lookup=()=>catalog.lookup(req('reader',{isbn}));
 const submit=(uid,extra={})=>member(uid,'submitCatalogCover',{coverBookId:'local',title:book.title,author:book.author,confirmedCatalogUse:true,image:photo(50),...extra});
 return {data,reads,member,owner,lookup,submit,premium:v=>premium=v};
}
test('service enforces private review, exact identity, consent, explicit owner replacement, withdrawal and unchanged search read count',async()=>{
 const {data,reads,member,owner,lookup,submit,premium}=fixture();
 await assert.rejects(submit('reader',{confirmedCatalogUse:false}),{code:'invalid-argument'});
 await assert.rejects(submit('reader',{title:'Different edition'}),{code:'failed-precondition'});
 await assert.rejects(submit('reader',{coverBookId:'missing'}),{code:'failed-precondition'});
 await assert.rejects(submit('stranger'),{code:'permission-denied'});
 await assert.rejects(member('reader','catalogCoverStatus',{},false),{code:'permission-denied'});
 premium(false);await assert.rejects(submit('reader'),{code:'permission-denied'});premium(true);
 const p=await submit('reader');assert.equal(p.status,'underReview');
 assert.deepEqual(await submit('reader'),p);
 const status=await member('reader','catalogCoverStatus');assert.equal(status.image,undefined);
 assert.equal((await member('second','catalogCoverStatus')).status,'none');
 assert.deepEqual((await member('second','listMyCatalogCovers')).items,[]);
 await assert.rejects(owner('listSubmittedCovers',{stage:'pending'},'delegate'),{code:'permission-denied'});
 const list=await owner('listSubmittedCovers',{stage:'pending'}),item=list.items[0];
 assert.ok(item.image);assert.deepEqual(item.record,bibliographic(book));assert.equal(item.submitter,undefined);
 assert.equal(JSON.stringify(list).includes('PRIVATE'),false);
 assert.deepEqual((await lookup()).books,[]);
 let detail=await owner('submittedCoverDetails',{id:item.id});assert.equal(detail.canApprove,false);
 await assert.rejects(owner('approveSubmittedCover',{id:item.id,expected:detail.revision}),{code:'failed-precondition'});
 const metadata=(await owner('list')).items[0];await owner('verify',{id:metadata.id});
 reads.length=0;const pre=(await lookup()).books[0];const before=[...reads];assert.equal(pre.cover,undefined);
 detail=await owner('submittedCoverDetails',{id:item.id});assert.equal(detail.canApprove,true);
 await assert.rejects(owner('approveSubmittedCover',{id:item.id,expected:'stale'}),{code:'aborted'});
 await owner('approveSubmittedCover',{id:item.id,expected:detail.revision});
 reads.length=0;const published=(await lookup()).books[0];assert.equal(published.cover,item.image);assert.equal(published.catalogCoverApproved,true);assert.deepEqual(reads,before);
 assert.equal((await owner('listSubmittedCovers',{stage:'pending'})).items.length,0);
 const edition=data.get('ttcCatalogEditionsV1/'+isbn);
 assert.equal(publicEdition({...edition,approvedCover:undefined}).cover,undefined);
 assert.equal(publicEdition({...edition,record:{...edition.record,cover:photo(44)}}).cover,undefined);
 await submit('second',{image:photo(90)});
 const other=(await owner('listSubmittedCovers',{stage:'pending'})).items[0],review=await owner('submittedCoverDetails',{id:other.id});
 await assert.rejects(owner('approveSubmittedCover',{id:other.id,expected:review.revision}),{code:'failed-precondition'});
 await owner('approveSubmittedCover',{id:other.id,expected:review.revision,replaceExisting:true});
 assert.equal((await member('reader','catalogCoverStatus')).status,'replaced');
 assert.equal((await lookup()).books[0].cover,other.image);
 await member('reader','withdrawCatalogCover',{expected:status.revision});
 assert.equal((await lookup()).books[0].cover,other.image);
 premium(false);const own=await member('second','catalogCoverStatus');
 await member('second','withdrawCatalogCover',{expected:own.revision});
 premium(true);assert.equal((await lookup()).books[0].cover,undefined);assert.equal((await lookup()).books[0].title,book.title);
 assert.equal(data.get('users/second/books/local').cover,'PRIVATE');
 const p2=await submit('second');const next=(await owner('listSubmittedCovers',{stage:'pending'})).items[0];
 const rejected=await owner('submittedCoverDetails',{id:next.id});await owner('rejectSubmittedCover',{id:next.id,expected:rejected.revision});
 assert.equal((await member('second','catalogCoverStatus')).status,'rejected');assert.equal(data.get('ttcCatalogCoverReviewV1/'+next.id).image,undefined);
 const p3=await submit('second',{image:photo(51)});const again=(await owner('listSubmittedCovers',{stage:'pending'})).items[0],q=await owner('submittedCoverDetails',{id:again.id});await owner('approveSubmittedCover',{id:again.id,expected:q.revision});
 const active=await owner('submittedCoverDetails',{id:again.id});await owner('removeSubmittedCover',{id:again.id,expected:active.revision});
 assert.equal((await lookup()).books[0].cover,undefined);assert.equal((await member('second','catalogCoverStatus')).status,'removed');
 assert.notEqual(p2.revision,p3.revision);
});
test('submission quota bounds repeated writes and queue paging bounds reads',async()=>{
 const {data,submit,owner}=fixture();
 for(let i=0;i<10;i++)await submit('reader',{image:photo(i+20)});
 await assert.rejects(submit('reader',{image:photo(100)}),{code:'resource-exhausted'});
 const sample=[...data.entries()].find(([k])=>k.startsWith('ttcCatalogCoverReviewV1/'))[1];
 for(let i=1;i<=20;i++)data.set('ttcCatalogCoverReviewV1/'+i.toString(16).padStart(64,'0'),sample);
 const page=await owner('listSubmittedCovers',{stage:'pending'});assert.equal(page.items.length,15);assert.ok(page.next);
 const second=await owner('listSubmittedCovers',{stage:'pending',after:page.next});assert.equal(second.items.length,6);assert.equal(second.next,'');
});

test('pause rejects submissions and approvals and hides historical pixels without changing stored books',async()=>{
 const {data,owner,submit,lookup}=fixture(false);
 const before=JSON.stringify([...data]);
 await assert.rejects(submit('reader'),{code:'failed-precondition'});
 await assert.rejects(owner('approveSubmittedCover',{id:'a'.repeat(64)}),{code:'failed-precondition'});
 assert.equal(JSON.stringify([...data]),before);
 const live=fixture();await live.submit('reader');
 const item=(await live.owner('listSubmittedCovers',{stage:'pending'})).items[0];
 await live.owner('verify',{id:(await live.owner('list')).items[0].id});
 const d=await live.owner('submittedCoverDetails',{id:item.id});
 await live.owner('approveSubmittedCover',{id:item.id,expected:d.revision});
 for(const [k,v] of live.data)data.set(k,v);
 const snapshot=JSON.stringify([...data]);
 const b=(await lookup()).books[0];assert.equal(b.title,book.title);assert(!b.cover&&!b.catalogCoverApproved);
 assert.equal(JSON.stringify([...data]),snapshot);
});
