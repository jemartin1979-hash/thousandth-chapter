const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('app.js','utf8'),ctx=vm.createContext({});vm.runInContext(src.slice(src.indexOf('const defaultHomeTiles='),src.indexOf('function homeTileCount(')),ctx);
const run=x=>JSON.parse(JSON.stringify(vm.runInContext(x,ctx)));
assert.deepEqual(run('homeTileSelection({})'),['physical','digital','read','tbr','wishlist','bookClub','signed','firstEdition','arc']);
assert.deepEqual(run('homeTileSelection({homeTiles:[]})'),[]);
assert.deepEqual(run('homeTileSelection({homeTiles:["read","read","bogus","physical"]})'),['read','physical']);
const recommended={source:'own',kind:'recommended'};
assert.deepEqual(run('homeRowSelection({})'),[{source:'own',kind:'recent'},recommended]);
assert.deepEqual(run('homeRowSelection({homeRows:[]})'),[recommended]);
assert.deepEqual(run('homeRowSelection({homeRows:[],hideRecommendations:true})'),[]);
assert.deepEqual(run('symmetricHomeRows(9,3)'),[3,3,3]);assert.deepEqual(run('symmetricHomeRows(8,3)'),[3,2,3]);
for(let n=0;n<=30;n++)for(let columns=1;columns<=3;columns++){const rows=run('symmetricHomeRows('+n+','+columns+')');assert.equal(rows.reduce((a,b)=>a+b,0),n);assert(rows.every(x=>x>=1&&x<=columns))}
assert.equal(run('rowBooks("finished",[{id:"old",readings:[{finished:"2026-01-01"}]},{id:"new",readings:[{finished:"2026-02-01"}]},{id:"none"}])[0].id'),'new');
assert.deepEqual(run('setProgress({contentsConfirmed:true,members:[{bookId:"a"},{bookId:"b"},{}]},[{id:"a",owned:true},{id:"b",owned:true,borrowed:true}])'),{held:1,total:3,complete:false});
assert.equal(run('setProgress({contentsConfirmed:false,members:[{bookId:"a"}]},[{id:"a",owned:true}]).complete'),false);
console.log('PASS: defaults, explicit empty selections, symmetric layout, reading chronology and physical-copy series counts');

// Shared Home list reuses the native-safe split dialog rather than scrolling its header.
const shared=src.slice(src.indexOf('async function openSharedHomeRow('),src.indexOf('function populateHomeShelves('));
assert.match(shared,/book-actions shared-list-heading/);
assert.match(shared,/bookDialogLayout\(\);/);
assert.match(shared,/classList\.add\('shared-list-scroll'\)/);
assert.match(shared,/onclick="closeModal\(\)"/);
assert.doesNotMatch(shared,/modal\.showModal\(\)/);
const sharedCss=fs.readFileSync('style.css','utf8');
assert.match(sharedCss,/\.book-dialog \.book-actions\.shared-list-heading\{[^}]*flex:0 0 auto/);
assert.match(sharedCss,/\.book-dialog \.book-scroll\.shared-list-scroll\{[^}]*min-height:0;overflow:auto/);
assert.match(sharedCss,/\.shared-list-status:empty\{display:none\}/);
console.log('PASS: shared list fixed header, compact scroll body and hidden empty status');
