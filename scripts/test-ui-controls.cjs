const fs=require('fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const s=fs.readFileSync('app.js','utf8');
const more=s.slice(s.indexOf('function organizeMore(){'),s.indexOf('\nfunction ',s.indexOf('function organizeMore(){')+1));
const play=s.slice(s.indexOf('const nativeUpdateVersion='),s.indexOf('function initializeNativeDistribution()'));
function el(tag='div'){return {tagName:tag.toUpperCase(),children:[],style:{},dataset:{},attrs:{},hidden:false,scrollLeft:0,clientWidth:300,scrollWidth:1000,events:{},classList:{contains(c){return c==='card'&&this.card},toggle(){}},append(...els){this.children.push(...els)},prepend(...els){this.children=this.children.filter(e=>!els.includes(e));this.children.unshift(...els)},setAttribute(k,v){this.attrs[k]=v},addEventListener(k,f){this.events[k]=f},setPointerCapture(){},focus(){},getBoundingClientRect(){return {left:0,width:this.className==='more-scroll-thumb'?300*parseFloat(this.style.width||0)/100:300,right:this.className==='more-scroll-thumb'?300*parseFloat(this.style.width||0)/100:300}},querySelector(sel){return this.queries?.[sel]||null},querySelectorAll(){return this.buttons||[]}}}
let account=el(),health=el(),feedback=el();for(const [card,heading] of [[account,'Cloud Account'],[health,'Collection Health'],[feedback,'Feedback & Support']]){card.classList.card=true;card.queries={h3:{textContent:heading}}}
const heading=el('h2'),app=el('main');app.children=[account,heading,health,feedback];const header=el('header'),status=el('p'),open=el('button'),check=el('button'),later=el('button'),now=el('button'),message=el('small');let notice=null;
header.after=n=>{notice=n;n.queries={'[data-play-now]':now,'[data-play-later]':later,'[data-play-message]':message}};
let queries={'#app':app,'header':header,'[data-play-status]':status,'[data-open-play]':open,'[data-check-play]':check};
let calls=0,resolve,reject;
const context={console,Date,Promise,setInterval:()=>0,clearInterval(){},modal:{open:false},document:{addEventListener(){},removeEventListener(){},getElementById:()=>notice,querySelector:s=>queries[s]||null,createElement:tag=>{const x=el(tag);Object.defineProperty(x,'innerHTML',{set(v){if(v.includes('data-more='))x.buttons=[...v.matchAll(/data-more="([^"]+)"/g)].map(([_,k],i)=>({...el('button'),dataset:{more:k},offsetLeft:i*125,offsetWidth:120}));}});return x}},$:s=>queries[s],moreTab:'health',healthScroll:false,requestAnimationFrame:f=>f(),window:{addEventListener(){},removeEventListener(){}},applyTheme(){},isAndroidNative:()=>true,updateRequired:()=>false,clearRequiredUpdate(){},loadUpdatePolicy:async()=>{},queueRequiredUpdate(){},Capacitor:{Plugins:{TTCPlayUpdater:{checkUpdate(){calls++;return new Promise((r,j)=>{resolve=r;reject=j})}}}}};
vm.createContext(context);vm.runInContext(play.replace('const playDistribution=false','const playDistribution=true')+'\n'+more,context);
(async()=>{
 // Startup request before entering the account screen, ending with no update.
 let a=vm.runInContext('findPlayUpdate()',context),b=vm.runInContext('findPlayUpdate()',context);assert.equal(a,b);await Promise.resolve();assert.equal(calls,1);resolve({known:true,available:false});await a;assert.match(status.textContent,/latest/);
 vm.runInContext('organizeMore()',context);const rail=app.children[0];assert.equal(rail.className,'more-rail');const [head,nav]=rail.children;const [title,menu]=head.children;assert.equal(title,heading);assert.equal(nav.hidden,true);assert.equal(nav.buttons[0].dataset.more,'account');menu.onclick();assert.equal(nav.hidden,false);nav.buttons.find(x=>x.dataset.more==='account').onclick();assert.equal(account.hidden,false);assert.equal(health.hidden,true);assert.equal(nav.hidden,true);assert.equal(app.children[0],rail);
 a=vm.runInContext('findPlayUpdate()',context);await Promise.resolve();assert.match(status.textContent,/Checking/);assert.equal(open.hidden,true);resolve({known:true,available:true,versionCode:109111});await a;assert.match(status.textContent,/update is available/);assert.equal(notice.hidden,false);assert.equal(open.hidden,false);
 later.onclick();assert.equal(notice.hidden,true);assert.match(status.textContent,/update is available/);assert.equal(open.hidden,false);
 a=vm.runInContext('findPlayUpdate()',context);assert.equal(open.hidden,true);await Promise.resolve();reject(Error('offline'));await assert.rejects(a);assert.equal(open.hidden,true);
 a=vm.runInContext('findPlayUpdate()',context);await Promise.resolve();resolve({known:false,available:false});await a;assert.equal(open.hidden,true);
 assert.match(s,/data-open-play hidden>Open Google Play/);
 nav.buttons.find(x=>x.dataset.more==='feedback').onclick();assert.equal(feedback.hidden,false);assert.equal(account.hidden,true);
 console.log('PASS: shared update state + coalescing + banner dismissal + More heading/card order + Menu selection + tab visibility');
})().catch(e=>{console.error(e);process.exit(1)});

require('node:assert/strict').match(require('node:fs').readFileSync('style.css','utf8'), /#requiredUpdateGate button\[data-required-now\]\{display:block;width:100%;min-height:48px;border:2px solid var\(--gold\)/);
