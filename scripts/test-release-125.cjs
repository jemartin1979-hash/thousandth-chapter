const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('app.js','utf8'),css=fs.readFileSync('style.css','utf8');
const segment=src.slice(src.indexOf('function cleanISBN('),src.indexOf('let scanIdle='));
function elem(){return {children:[],isConnected:true,textContent:'',set innerHTML(x){this.html=x;this.children=[]},get innerHTML(){return this.html},append(x){this.children.push(x)},setAttribute(k,v){this[k]=v},scrollIntoView(){}}}
const out=elem();let calls=[],failOL=false;
const ctx={TTC_GOOGLE_BOOKS_API_KEY:'fixture',lookupSequence:0,$:()=>out,known:()=>false,today:()=>'',esc:x=>String(x??''),cover:()=>'',normalizedGenre:x=>x,rapidActive:false,rapid:{review:0},rapidSummary(){},editBook(){},quickReview(){},document:{createElement:elem},URL,Promise,AbortController,clearTimeout,setTimeout,fetch:async url=>{
 const u=new URL(url);calls.push(u);
 let d;
 if(u.hostname==='www.googleapis.com'){
  const q=u.searchParams.get('q'),offset=Number(u.searchParams.get('startIndex'));
  if(q.includes('Dead Med')||q.startsWith('isbn:'))d={totalItems:0,items:[]};
  else d={totalItems:45,items:Array.from({length:Math.min(20,45-offset)},(_,i)=>({volumeInfo:{title:'Book '+(offset+i),authors:['Author']}}))};
 }else{
  if(failOL)throw Error('Unavailable');
  const offset=Number(u.searchParams.get('offset'));
  if(u.pathname==='/api/books')d={};
  else if(u.searchParams.get('q')?.includes('Dead Med'))d={numFound:0,docs:[]};
  else d={numFound:20,docs:Array.from({length:Math.max(0,20-offset)},(_,i)=>({title:'Book '+(offset+i),author_name:['Author']}))};
 }
 return {ok:true,json:async()=>d};
}};
vm.createContext(ctx);vm.runInContext(segment,ctx);
const run=s=>vm.runInContext(s,ctx);
(async()=>{
 await run("lookup('Author','auto')");
 assert.equal(run('activeBookSearch.results.length'),20);assert.equal(out.children.filter(x=>x.className==='book').length,10);
 await run('showSearchPage(activeBookSearch,2)');assert.equal(run('activeBookSearch.page'),2);
 assert(calls.some(u=>u.searchParams.get('startIndex')==='20'));assert.equal(run('activeBookSearch.results.length'),40);
 await run('showSearchPage(activeBookSearch,5)');assert.equal(out.children.filter(x=>x.className==='book').length,5);
 assert.equal(run('activeBookSearch.results.length'),45);
 const before=calls.length;await run('showSearchPage(activeBookSearch,1)');assert.equal(calls.length,before);
 await run("lookup('Dead Med','auto')");assert.equal(run('activeBookSearch.results[0].isbn'),'9798329347371');assert.equal(run('activeBookSearch.results[0].title'),'Dead Med');
 failOL=true;await run("lookup('Author','auto')");assert.equal(run('activeBookSearch.sources[1].failed'),true);
 failOL=false;await run("activeBookSearch.sources[1].failed=false;showSearchPage(activeBookSearch,1,true)");assert.equal(run('activeBookSearch.sources[1].done'),true);
 const addPage=src.slice(src.indexOf('function add(){'),src.indexOf('let scanIdle='));
 const addMarkup=addPage.slice(addPage.indexOf('innerHTML=`')+11,addPage.indexOf('`;'));
 assert.doesNotMatch(addMarkup,/amazon|goodreads/i);
 assert.match(addPage,/<option value="asin">ASIN<\/option>/);
 await run("lookup('0439554934','asin')");assert.equal(run('activeBookSearch.isbn'),'9780439554930');
 assert(src.includes('initializeIOSLayout()'));assert(css.includes('.native-ios #ios-scroll-shell{flex:1 1 auto;min-height:0;overflow:auto'));assert(css.includes('.native-ios #nav{position:static'));assert(css.includes('max-height:calc(100dvh - env(safe-area-inset-top'));
 console.log('PASS: page size, next/previous caching, upstream pagination, deduplication, final partial page, verified title fallback, failed-source retry, iOS safe-area styling');
})().catch(e=>{console.error(e);process.exitCode=1});
