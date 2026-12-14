'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('app.js','utf8');
// Public reference records: openlibrary.org/books/OL27736347M and
// openlibrary.org/dev/docs/api/books (Slow Reading, OL22853304M, Goodreads 6383507).
const kindle={key:'/books/OL27736347M',title:'The Fifth Season',works:[{key:'/works/OL17363125W'}],publishers:['Orbit'],
 identifiers:{amazon:['B00UFWTMUC']},physical_format:'Kindle Edition',series:['The Broken Earth: Book One'],number_of_pages:464,covers:[9158524],isbn_13:['9780356504889'],publish_date:'2015'};
const slow={key:'/books/OL22853304M',title:'Slow Reading',authors:[{name:'John Miedema'}],identifiers:{goodreads:['6383507']},publishers:['Litwin Books'],isbn_13:['9780980200447']};
const scoreData={number_of_pages_median:9999,publisher:['unrelated editions'],author_name:['wrong author'],cover_i:1};
const scenarios={noMatch:false,dropDetails:false};
let chosen,called=[];
function elem(){return {children:[],isConnected:true,textContent:'',set innerHTML(value){this.html=value;this.children=[]},get innerHTML(){return this.html},append(v){this.children.push(v)},setAttribute(){}}}
const page=elem();
const ctx={URL,AbortController,setTimeout,clearTimeout,lookupSequence:0,document:{createElement:elem},$:()=>page,
 editBook:(_id,b)=>{chosen=b||{}},quickReview:()=>{throw Error('Unexpected rapid-add')},rapidActive:false,
 cover:()=>'',esc:s=>String(s??''),normalizedGenre:()=>'',navigator:{onLine:true},rapidSummary(){},fetch:async input=>{
  const url=new URL(input);called.push(url);
  assert.equal(url.hostname,'openlibrary.org');
  let result;
  if(url.pathname==='/search.json'){
   const query=url.searchParams.get('q');
   assert.ok(query==='id_amazon:"B00UFWTMUC"'||query==='id_goodreads:"6383507"');
   const row=query.includes('amazon')?kindle:slow;
   result={numFound:1,docs:[{...scoreData,key:'/works/OL17363125W',author_name:['N. K. Jemisin'],editions:{docs:[
    {key:row.key},{key:'/books/OL111M'},{key:'/books/OL222M'},{key:'https://invalid-domain.example/test'},
   ]}}]};
  }else{
   assert.equal(url.pathname,'/api/books');assert.equal(url.searchParams.get('jscmd'),'details');
   if(scenarios.dropDetails)throw Error('Unreachable');
   const keys=url.searchParams.get('bibkeys').split(',');
   const validRow=keys.includes('OLID:OL27736347M')?kindle:slow;
   result={
    ['OLID:'+validRow.key.slice(7)]:{details:scenarios.noMatch?{...validRow,identifiers:{}}:validRow},
    'OLID:OL111M':{details:{...validRow,key:'/books/OL111M',identifiers:{amazon:['B012345678']}}},
    'OLID:OL222M':{details:{...validRow,key:'/books/OL333M'}},
   };
  }
  return {ok:true,json:async()=>result};
 }};
vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('function cleanISBN('),source.indexOf('let scanIdle=')),ctx);
const state=()=>vm.runInContext('activeBookSearch',ctx);
async function lookup(query,mode='auto'){called=[];chosen=null;await ctx.lookup(query,mode)}
(async()=>{
 for(const q of ['b00ufwtmuc','https://www.amazon.com/title/dp/B00UFWTMUC/ref=abc?tag=private','amazon.de/gp/product/B00UFWTMUC']){
  await lookup(q);assert.equal(state().results.length,1);
  const b=state().results[0];assert.equal(b.title,kindle.title);assert.equal(b.asin,'B00UFWTMUC');assert.equal(b.publisher,'Orbit');assert.equal(b.author,'N. K. Jemisin');assert.equal(b.isbn,'9780356504889');
  assert.equal(ctx.asinState(b),'verified');
  assert.equal(ctx.asinState({...b,asin:'B00UFWTMU1'}),'unverified');
  assert.equal(ctx.asinState({...b,format:'Audiobook'}),'unverified');
  assert.equal(ctx.asinState({...b,asin:'B00UFWTMU'}),'invalid');
  assert.equal(ctx.asinState({...b,asin:'B00UFWTMU-'}),'invalid');
  assert.equal(ctx.asinState({...b,asin:'',asinEdition:undefined}),'');
  assert.equal(ctx.asinState({...b,notes:'my notes'}),'verified');
  assert.equal(ctx.asinState({asin:b.asin,editionKey:b.editionKey}),'unverified');
  assert.equal(b.pages,464);assert.equal(b.cover,'https://covers.openlibrary.org/b/id/9158524-M.jpg');assert.equal(b.series,'The Broken Earth: Book One');assert.equal(b.format,'Kindle eBook');assert.equal(called.length,2);
  assert.ok(called.every(u=>!u.href.includes('private')));page.children.find(el=>el.className==='book').onclick();assert.equal(chosen.editionKey,kindle.key);
 }
 await lookup('https://www.goodreads.com/book/show/6383507-slow-reading?ref=private');
 assert.equal(state().results.length,1);assert.equal(state().results[0].title,'Slow Reading');assert.equal(state().results[0].pages,'');assert.equal(state().results[0].publisher,'Litwin Books');
 scenarios.noMatch=true;
 await lookup('B00UFWTMUC');assert.equal(state().results.length,0);page.children.find(e=>e.textContent==='Enter ASIN manually').onclick();assert.equal(chosen.asin,'B00UFWTMUC');assert.equal(chosen.format,'Kindle eBook');
 await lookup('https://goodreads.com/book/show/6383507.Slow_Reading');assert.equal(state().results.length,0);page.children.find(e=>e.textContent==='Enter Book Manually').onclick();assert.ok(chosen);
 scenarios.noMatch=false;scenarios.dropDetails=true;
 await lookup('B00UFWTMUC');assert.ok(state().sources[0].failed);assert.equal(state().results.length,0);
 scenarios.dropDetails=false;await page.children.find(e=>e.textContent==='Retry unavailable databases').onclick();await new Promise(resolve=>setImmediate(resolve));assert.equal(state().results.length,1);
 for(const q of ['https://goodreads.com.evil.example/book/show/6383507','https://someone@www.amazon.com/dp/B00UFWTMUC']){
  await lookup(q);assert.equal(called.length,0);assert.match(page.textContent,/Enter a book link/);
 }
 ctx.navigator.onLine=false;await lookup('B00UFWTMUC');assert.equal(called.length,0);assert.equal(chosen.asin,'B00UFWTMUC');assert.equal(chosen.format,'Kindle eBook');
 console.log('PASS: exact edition IDs, book links, no borrowed metadata, retry, offline and manual entry');
})().catch(e=>{console.error(e);process.exitCode=1});
