const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const s=fs.readFileSync('app.js','utf8');
const start=s.indexOf('function syncCollections(){'),end=s.indexOf('\nconst genreInput=',start);
assert.ok(start>=0&&end>start);
function field(checked=false,value=''){return {checked,value,disabled:false,events:{},addEventListener(k,fn){this.events[k]=fn}}}
const elements={owned:field(false),borrowed:field(false),wishlist:field(true),read:field(false),tbr:field(false),bookClub:field(false),lendable:field(false),format:field(false,'Hardcover'),status:field(false,'Not started')};
const nodes={};let answer=false;
const ctx=vm.createContext({form:{elements},read:elements.read,ownedBox:elements.owned,borrowed:elements.borrowed,statusBox:elements.status,tbr:elements.tbr,media:()=> 'physical',confirm:()=>answer,$:k=>nodes[k]??(nodes[k]={})});
vm.runInContext(s.slice(start,end),ctx);
elements.owned.checked=true;elements.owned.onchange();assert.equal(elements.wishlist.checked,false);
elements.wishlist.checked=true;elements.wishlist.events.change();assert.equal(elements.owned.checked,true);assert.equal(elements.wishlist.checked,false);
answer=true;elements.wishlist.checked=true;elements.wishlist.events.change();assert.equal(elements.owned.checked,false);assert.equal(elements.wishlist.checked,true);
elements.borrowed.checked=true;elements.borrowed.onchange();assert.equal(elements.wishlist.checked,true);assert.equal(elements.owned.checked,false);
elements.owned.checked=true;elements.owned.onchange();assert.equal(elements.borrowed.checked,false);assert.equal(elements.wishlist.checked,false);
elements.tbr.checked=true;elements.tbr.onchange();assert.equal(elements.owned.checked,true);assert.equal(elements.tbr.checked,true);
elements.read.checked=true;elements.read.onchange();assert.equal(elements.tbr.checked,false);assert.equal(elements.status.value,'Finished');
assert.match(s,/if\(values.owned&&values.wishlist\)/);
assert.match(s,/owned:true,borrowed:false,wishlist:false,format/);
console.log('PASS: ownership/wishlist exclusivity, confirmation cancellation, borrowing, TBR and read rules');
