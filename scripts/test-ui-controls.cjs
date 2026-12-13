const fs=require('fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const s=fs.readFileSync('app.js','utf8');
const more=s.slice(s.indexOf('function organizeMore(){'),s.indexOf('\nfunction ',s.indexOf('function organizeMore(){')+1));
const play=s.slice(s.indexOf('const nativeUpdateVersion='),s.indexOf('function initializeNativeDistribution()'));
function el(tag='div'){return {tagName:tag.toUpperCase(),children:[],style:{},dataset:{},attrs:{},hidden:false,scrollLeft:0,clientWidth:300,scrollWidth:1000,events:{},classList:{contains(c){return c==='card'&&this.card},toggle(){},add(){},remove(){}},append(...els){this.children.push(...els)},prepend(...els){this.children=this.children.filter(e=>!els.includes(e));this.children.unshift(...els)},setAttribute(k,v){this.attrs[k]=v},toggleAttribute(k,on){if(on)this.attrs[k]='';else delete this.attrs[k]},addEventListener(k,f){this.events[k]=f},setPointerCapture(){},focus(){},getBoundingClientRect(){return {left:0,width:this.className==='more-scroll-thumb'?300*parseFloat(this.style.width||0)/100:300,right:this.className==='more-scroll-thumb'?300*parseFloat(this.style.width||0)/100:300}},querySelector(sel){return this.queries?.[sel]||null},querySelectorAll(){return this.buttons||[]}}}
let account=el(),health=el(),feedback=el();for(const [card,heading] of [[account,'Cloud Account'],[health,'Collection Health'],[feedback,'Feedback & Support']]){card.classList.card=true;card.queries={h3:{textContent:heading}}}
const heading=el('h2'),app=el('main');app.children=[account,heading,health,feedback];const header=el('header'),status=el('p'),open=el('button'),check=el('button'),later=el('button'),now=el('button'),message=el('small');let notice=null;
header.after=n=>{notice=n;n.queries={'[data-play-now]':now,'[data-play-later]':later,'[data-play-message]':message}};
let queries={'#app':app,'header':header,'[data-play-status]':status,'[data-open-play]':open,'[data-check-play]':check};
let calls=0,resolve,reject,navigationEntries=0;
const context={ttcRememberNavigation(){navigationEntries++},console,Date,Promise,setInterval:()=>0,clearInterval(){},modal:{open:false},document:{addEventListener(){},removeEventListener(){},getElementById:()=>notice,querySelector:s=>queries[s]||null,createElement:tag=>{const x=el(tag);Object.defineProperty(x,'innerHTML',{set(v){if(v.includes('data-more='))x.buttons=[...v.matchAll(/data-more="([^"]+)"/g)].map(([_,k],i)=>({...el('button'),dataset:{more:k},offsetLeft:i*125,offsetWidth:120}));}});return x}},$:s=>queries[s],moreTab:'health',healthScroll:false,requestAnimationFrame:f=>f(),window:{addEventListener(){},removeEventListener(){}},applyTheme(){},isAndroidNative:()=>true,updateRequired:()=>false,clearRequiredUpdate(){},loadUpdatePolicy:async()=>{},queueRequiredUpdate(){},Capacitor:{Plugins:{TTCPlayUpdater:{checkUpdate(){calls++;return new Promise((r,j)=>{resolve=r;reject=j})}}}}};
vm.createContext(context);vm.runInContext(play.replace('const playDistribution=false','const playDistribution=true')+'\n'+more,context);
(async()=>{
 // Startup request before entering the account screen, ending with no update.
 let a=vm.runInContext('findPlayUpdate()',context),b=vm.runInContext('findPlayUpdate()',context);assert.equal(a,b);await Promise.resolve();assert.equal(calls,1);resolve({known:true,available:false});await a;assert.match(status.textContent,/latest/);
 vm.runInContext('organizeMore()',context);const rail=app.children[0];assert.equal(rail.className,'more-rail');const [head,nav]=rail.children;const [title,menu]=head.children;assert.equal(title,heading);assert.equal(title.textContent,'Manage > Collection Health');assert.equal(nav.hidden,true);assert.equal(nav.buttons[0].dataset.more,'account');menu.onclick();assert.equal(nav.hidden,false);nav.buttons.find(x=>x.dataset.more==='account').onclick();assert.equal(account.hidden,false);assert.equal(health.hidden,true);assert.equal(title.textContent,'Manage > Account & Updates');assert.equal(nav.hidden,true);assert.equal(app.children[0],rail);
 a=vm.runInContext('findPlayUpdate()',context);await Promise.resolve();assert.match(status.textContent,/Checking/);assert.equal(check.dataset.updateAvailable,'0');resolve({known:true,available:true,versionCode:109111});await a;assert.match(status.textContent,/update is available/);assert.equal(notice,null,'No duplicate optional update action banner');assert.equal(check.dataset.updateAvailable,'1');assert.equal(check.textContent,'Open Google Play');
 assert.equal(notice,null);assert.match(status.textContent,/update is available/);assert.equal(check.dataset.updateAvailable,'1');assert.equal(check.textContent,'Open Google Play');
 a=vm.runInContext('findPlayUpdate()',context);assert.equal(check.dataset.updateAvailable,'0');await Promise.resolve();reject(Error('offline'));await assert.rejects(a);assert.equal(check.dataset.updateAvailable,'0');
 a=vm.runInContext('findPlayUpdate()',context);await Promise.resolve();resolve({known:false,available:false});await a;assert.equal(check.dataset.updateAvailable,'0');
 assert.doesNotMatch(s,/data-open-play hidden>Open Google Play/);assert.match(s,/data-check-play>Check For Updates/);
 nav.buttons.find(x=>x.dataset.more==='feedback').onclick();assert.equal(feedback.hidden,false);assert.equal(account.hidden,true);assert.equal(title.textContent,'Manage > Feedback & Support');assert.equal(navigationEntries,2,'Manage section changes enter navigation history');
 console.log('PASS: shared update state + coalescing + banner dismissal + More heading/card order + Menu selection + tab visibility');
})().catch(e=>{console.error(e);process.exit(1)});

require('node:assert/strict').match(require('node:fs').readFileSync('style.css','utf8'), /#requiredUpdateGate button\[data-required-now\]\{display:block;width:100%;min-height:48px;border:2px solid var\(--gold\)/);

// Check explicit decisions in real markup, and exercise the actual Admin renderer.
const markupButtons=[...s.matchAll(/<button\b([^>]*)>([^<]*)<\/button>/g)];
for(const label of ['Approve Tester Email','Confirm Import','Send Connection Invitation','Create Account','Keep Device Copy','Keep Cloud Copy','Merge Copies','Use Crop']){
 const matches=markupButtons.filter(([,attrs,text])=>text===label);assert.ok(matches.length,label+' exists');
 for(const [,attrs] of matches)assert.match(attrs,/\bdata-confirm-action\b/,label+' is affirmative');
}
for(const label of ['Remove Pending Approval','Remove Photo','Remove Collection','Discard Changes','Decline Invitation','Remove Cover Photo','Yes']){
 const matches=markupButtons.filter(([,attrs,text])=>text===label);assert.ok(matches.length,label+' exists');
 for(const [,attrs] of matches){if(label==='Yes'&&attrs.includes('data-yes'))continue;assert.match(attrs,/\bdata-destructive-action\b|class="[^"]*\bdanger\b/,label+' is destructive');}
}
for(const label of ['Close','Cancel','Clear Filters','Reset Default']){
 const matches=markupButtons.filter(([,attrs,text])=>text===label);assert.ok(matches.length,label+' exists');
 for(const [,attrs] of matches)assert.doesNotMatch(attrs,/\bdata-confirm-action\b|\bdata-destructive-action\b/,label+' stays neutral');
}
const adminSection=s.slice(s.indexOf('function invitationPanel(){'),s.indexOf('function isBetaOwner('));
const adminHelpers=adminSection.slice(adminSection.indexOf(' function button('),adminSection.indexOf(' async function fetchMembers('));
function adminElement(tag='div'){return {tagName:tag,children:[],attrs:{},style:{},append(...nodes){this.children.push(...nodes)},replaceChildren(){this.children=[]},setAttribute(key,value){this.attrs[key]=value}}}
const adminRegions=Object.fromEntries(['data-requests','data-approved','data-list','data-next','data-first'].map(name=>['['+name+']',adminElement()]));
const adminContext=vm.createContext({picker:{options:[{},{}]},document:{createElement:adminElement},modeForm:{elements:{mode:{querySelector:()=>null}}},card:{querySelector:selector=>adminRegions[selector]},change(){},run(){},busy:false,mode:null,after:'',next:''});
vm.runInContext(adminHelpers,adminContext);
adminContext.draw({mode:'invite',next:'',requests:[{email:'pending@example.org'}],roster:[{email:'roster@example.org',status:'approved'}],entries:[
 {email:'verified@example.org',platforms:['web'],status:'pending',emailStatus:'sent'},
 {email:'restore@example.org',platforms:['ios'],status:'revoked',hasAccount:true,emailStatus:'sent'},
 {email:'active@example.org',platforms:['android'],status:'accepted',emailStatus:'sent'}
]});
const flatten=nodes=>nodes.flatMap(node=>[node,...flatten(node.children||[])]);
const adminButtons=flatten(Object.values(adminRegions)).filter(node=>node.tagName==='button');
for(const [label,attribute] of [['Approve','data-confirm-action'],['Approve Verified Tester','data-confirm-action'],['Restore App Access','data-confirm-action'],['Decline','data-destructive-action'],['Remove Pending Approval','data-destructive-action'],['Cancel Invitation','data-destructive-action'],['Revoke App Access','data-destructive-action']]){
 const button=adminButtons.find(node=>node.textContent===label);assert.ok(button,label+' rendered');assert.ok(Object.hasOwn(button.attrs,attribute),label+' has correct decision semantics');
}
console.log('PASS: explicit app-wide decision semantics, neutral dismissals/navigation and actual Admin approval/decline/access controls');
