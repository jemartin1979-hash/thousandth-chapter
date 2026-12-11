const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('app.js','utf8');
const block=source.slice(source.indexOf('function libraryMatches('),source.indexOf('function library(){'));
const ctx={normalizedGenre:b=>b.genre||'Uncategorized',media:b=>b.format||'physical'};vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('function bookGenres'),source.indexOf('function showGenre'))+block,ctx);
const match=(b,f)=>{ctx.book=b;ctx.filter=f;return vm.runInContext('libraryMatches(book,filter)',ctx)};
const own={title:'One',author:'Author A',genre:'Fantasy',owned:true,format:'physical',published:'2024-01-01',status:'Finished',rating:5,signed:true};
const shared={title:'Two',author:'Author B',genre:'Mystery',tbr:true,format:'ebook',published:'2020',sourceId:'connection',sourceName:'James Library',rating:5,status:'Finished'};
assert(match(own,{mode:'owned',genre:'Fantasy',author:'Author A',year:'2024',feature:'signed',status:'Finished'}));
assert(!match(own,{mode:'owned',genre:'Mystery'}));assert(match(shared,{mode:'tbr',format:'ebook',search:'james'}));assert(!match(shared,{mode:'owned'}));assert(!match(shared,{mode:'favorites'}));assert(!match(shared,{mode:'all',status:'Finished'}));assert(match(shared,{mode:'all',year:'2020'}));assert(!match(shared,{mode:'all',year:'2024'}));
assert(!source.includes('function publishShare'));assert(!source.includes('function startGuest'));assert(!source.includes('function sharingPanel'));assert(source.includes('b.sourceId?connectedBookRow(b,matchSources(b),connections.find(c=>c.id===b.sourceId),ownershipIndex):bookRow(b)'));
console.log('PASS: combined library filters, shared read-only rendering, private reading filters and public sharing removal');
for(const total of [0,1,25,26,50,51,63]){
 const rows=Array.from({length:total},(_,id)=>({id})),pages=Math.max(1,Math.ceil(total/25));
 for(const requested of [-2,0,1,2,3,100,NaN,Infinity]){
  const page=ctx.libraryPage(rows,requested),expected=Math.min(pages,Number.isFinite(requested)?Math.max(1,Math.floor(requested)):1);
  assert.equal(page.page,expected);assert.equal(page.pages,pages);assert.equal(page.total,total);assert.ok(page.items.length<=25);
  assert.deepEqual(Array.from(page.items,b=>b.id),rows.slice((expected-1)*25,expected*25).map(b=>b.id));
  assert.equal(page.start,total?(expected-1)*25+1:0);assert.equal(page.end,Math.min(total,expected*25));
 }
}
assert(match(own,{mode:'owned',page:3}),'Page metadata does not change filter eligibility');
console.log('PASS: 25-book page boundaries, ranges, empty results, invalid requests and shrinking-result clamping');

const currentDate=new Date();const todayLocal=[currentDate.getFullYear(),String(currentDate.getMonth()+1).padStart(2,'0'),String(currentDate.getDate()).padStart(2,'0')].join('-');
assert(match({...own,added:todayLocal},{mode:'all',dateAdded:'today'}));assert(!match({...own,added:'2000-01-01'},{mode:'all',dateAdded:'7'}));assert(match(own,{mode:'all',dateAdded:''}));
console.log('PASS: date-added filters preserve local date boundaries and all-time records');
