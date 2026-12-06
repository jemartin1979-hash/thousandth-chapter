const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),{webcrypto}=require('node:crypto');
const source=fs.readFileSync('app.js','utf8');
const block=source.slice(source.indexOf('const shareToken='),source.indexOf('async function startGuest()'));
const ctx={URL,URLSearchParams,location:{search:'',href:'capacitor://localhost/'},crypto:webcrypto,Uint8Array,Date};
vm.createContext(ctx);vm.runInContext(block,ctx);
const run=(x)=>JSON.parse(JSON.stringify(vm.runInContext(x,ctx)));
ctx.sample=[
 {id:'a',title:'Inventory',owned:true,tbr:false,wishlist:false,notes:'private',price:100,rating:5,signaturePhoto:'private',cover:'data:image/jpeg;base64,xxx'},
 {id:'b',title:'TBR',owned:false,tbr:true,wishlist:false},
 {id:'c',title:'Wishlist',owned:false,tbr:false,wishlist:true},
 {id:'d',title:'Overlap',owned:true,tbr:true,wishlist:true,cover:'https://covers.openlibrary.org/b/isbn/1.jpg'},
 {id:'e',title:'None',owned:false,tbr:false,wishlist:false}
];
for(let mask=1;mask<8;mask++){
 ctx.selected=['owned','tbr','wishlist'].filter((_,i)=>mask&(1<<i));
 const rows=run('shareSnapshot(sample,selected)');
 assert.deepEqual(rows.map(b=>b.id),ctx.sample.filter(b=>ctx.selected.some(k=>b[k])).map(b=>b.id));
 for(const {data} of rows){for(const k of ['notes','price','rating','signaturePhoto'])assert(!Object.hasOwn(data,k));for(const k of ['owned','tbr','wishlist'])if(!ctx.selected.includes(k))assert(!Object.hasOwn(data,k));assert(!data.cover||data.cover.startsWith('https://covers.openlibrary.org/'))}
}
assert.deepEqual(run("shareCollections({scope:'wishlist'})"),['wishlist']);
assert.deepEqual(run("shareCollections({collections:['tbr','tbr','other']})"),['tbr']);
assert.equal(run("shareURL('abc')"),'https://thousandth-chapter-dev.web.app/?share=abc');
assert.match(run('newShareToken()'),/^[0-9a-f]{48}$/);
assert.equal(run("shareExpiration('')"),0);
assert.throws(()=>run("shareExpiration('2000-01-01')"),/today or a future/);
assert(run("shareExpiration('2099-12-31')")>Date.now());
console.log('PASS: all seven sharing combinations, overlap deduplication, unselected membership and sensitive field omission, web link and expiration');
