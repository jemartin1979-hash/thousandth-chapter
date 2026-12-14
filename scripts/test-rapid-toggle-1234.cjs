const {test}=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const src=fs.readFileSync('app.js','utf8'),css=fs.readFileSync('style.css','utf8');
function setup(){
 const entries={};
 function element(id){
  return entries[id]=Object.assign(new EventTarget(),{
   isConnected:true,style:{setProperty(){}},dataset:{},childNodes:[],
   replaceChildren(){this.innerHTML='';this.childNodes=[]},
   getBoundingClientRect:()=>({top:788,height:108}),closest:()=>null
  });
 }
 for(const id of ['#app','#singleBookScan','#addBookStage','#lookup','#query','#lookupMode','#lookupResults','#rapidToggle','#rapidHint','#rapidPanel','#nav','.add-book-actions'])element(id);
 const runs=[];
 class Observer {observe(){}disconnect(){}}
 const ctx=vm.createContext({cloudUser:{uid:'me'},tab:'add',books:[],ResizeObserver:Observer,MutationObserver:Observer,
  scanGeneration:0,navigator:{mediaDevices:{getUserMedia(){}}},freeMobile:()=>false,freeScansFull:()=>false,
  document:Object.assign(new EventTarget(),{hidden:false,getElementById:()=>null,querySelector:()=>null}),
  window:Object.assign(new EventTarget(),{innerHeight:844}),modal:{open:false},$:id=>entries[id],
  startScan:target=>{runs.push(target);target.claim(++ctx.scanGeneration);target.container.innerHTML='<video></video>'},
  stopScan:()=>{ctx.scanGeneration++},lookup:(...args)=>{ctx.lastLookup=args},closeModal:()=>{ctx.modal.open=false}});
 const run=s=>vm.runInContext(s,ctx);
 run(src.slice(src.indexOf('let rapid={'),src.indexOf('function add(){'))+'\nmountBookScanner()');
 return {run,ctx,entries,runs,button:entries['#rapidToggle'],panel:entries['#singleBookScan']};
}
test('one fixed toggle outside the closed barcode and live video, no camera until pressed',()=>{
 const {button,panel,runs,ctx}=setup();
 assert.equal(runs.length,0);assert.match(panel.innerHTML,/isbn-placeholder/);
 assert.equal(button.textContent,'Open Scanner');
 button.onclick();assert.equal(button.textContent,'Close Scanner');
 assert.equal(runs.length,1);assert.equal(runs[0].inline,true);assert.match(panel.innerHTML,/video/);
 button.onclick();assert.equal(button.textContent,'Open Scanner');assert.match(panel.innerHTML,/isbn-placeholder/);
 runs[0].finish('9780140328721');assert.equal(ctx.lastLookup,undefined);
 button.onclick();ctx.document.hidden=true;ctx.document.dispatchEvent(new Event('visibilitychange'));
 assert.equal(button.textContent,'Open Scanner');assert.match(panel.innerHTML,/isbn-placeholder/);
 ctx.document.hidden=false;ctx.document.dispatchEvent(new Event('visibilitychange'));assert.equal(runs.length,2);
 assert.match(src,/<div id="singleBookScan"><\/div><button [^>]+id="rapidToggle"/);
 assert.doesNotMatch(src,/Scan Sample Book|Save &amp; Scan Next/);
});
test('barcode shortcut, rapid review, next, failure and recovery use one inline viewfinder',()=>{
 const {button,runs,run,ctx,entries}=setup();
 run('addBookScanner.open()');
 runs[0].finish('9780140328721');assert.equal(ctx.lastLookup[0],'9780140328721');
 assert.equal(run('rapidActive'),true);
 ctx.modal.open=true;run('nextRapidScan()');assert.equal(ctx.modal.open,false);
 assert.equal(runs.length,2);assert.ok(runs[1].inline);
 runs[1].failed();assert.equal(button.textContent,'Open Scanner');
 assert.match(entries['#rapidHint'].textContent,/Camera unavailable/);
 button.onclick();assert.equal(runs.length,3);button.onclick();
 assert.equal(run('rapidActive'),false);
});
test('all collectible badges share the First Edition gold and preserve their icons',()=>{
 const ctx=vm.createContext({esc:String,bookCompletionPercent:()=>0,lendableCopy:()=>false,media:()=> 'physical'});
 vm.runInContext(src.slice(src.indexOf('const badgeSymbols='),src.indexOf('function openBookThoughts(')),ctx);
 assert.doesNotMatch(ctx.bookCollectionPills({owned:true}),/>Physical</);
 const markup=ctx.bookCollectionPills({owned:true,format:'Paperback',signed:true,firstEdition:true,arc:true});
 assert.equal(markup.match(/collectible-pill"/g).length,3);
 assert.doesNotMatch(ctx.bookCollectionPills({signed:true,firstEdition:true,arc:true,borrowed:true}),/collectible-pill/);
 assert.equal(new Set([...markup.matchAll(/<path d="([^"]+)"/g)].map(m=>m[1])).size,5);
 assert.match(css,/--edition-gold:#ffe4a4/);
 assert.match(css,/\.pill\.collectible-pill\{background:var\(--edition-gold\)!important/);
});
