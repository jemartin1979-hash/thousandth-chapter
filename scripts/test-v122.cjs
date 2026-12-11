const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const js=fs.readFileSync('v122-intelligence.js','utf8');
const window={};
class MutationObserver{observe(){}}
const books=[
{id:'a',title:'The First Book',author:'A. Writer',isbn:'0306406152',edition:'First',format:'Hardcover',series:'Saga',volume:1,owned:true},
{id:'b',title:'THE first-book',author:'A Writer',isbn:'9780306406157',edition:'First',format:'Hardcover',series:'Saga',volume:2,owned:true},
{id:'c',title:'Different Book',author:'B Writer',isbn:'9781111111111',series:'Saga',volume:4,owned:true},
{id:'d',title:'Standalone',author:'C Writer',isbn:'9782222222222',owned:true}
];
const ctx={window,books,document:{readyState:'loading',addEventListener(){}},MutationObserver,cloudUser:{uid:'u1'},console};
vm.runInNewContext(js,ctx,{timeout:1000});
assert.equal(typeof window.TTCCollectionIntelligence.open,'function');
const groups=window.TTCCollectionIntelligence.duplicates(books);
assert.equal(groups.length,1,'Matching identifiers should be flagged without changing books');
assert.equal(groups[0].length,2);
assert.equal(window.TTCCollectionIntelligence.canonicalISBN('0306406152'),'9780306406157');
assert.equal(window.TTCCollectionIntelligence.canonicalISBN('9780306406157'),'9780306406157');
assert.equal(window.TTCCollectionIntelligence.canonicalISBN('9780306406158'),'','Invalid checksum must not be treated as duplicate evidence');
assert.equal(window.TTCCollectionIntelligence.duplicates([{id:'x',isbn:'9780306406158'},{id:'y',isbn:'9780306406158'}]).length,0,'Invalid ISBN should not match without title and author');
assert.equal(window.TTCCollectionIntelligence.series(books).length,1);
assert.equal(window.TTCCollectionIntelligence.series(books)[0].books.length,3);
assert.equal(books.length,4,'Scan must not mutate library');
assert.equal(window.TTCCollectionIntelligence.missingReplacementBooks([
{id:'v1',title:'Missing',owned:true,format:'Paperback',replacementValue:''},
{id:'v2',title:'Valued Zero',owned:true,format:'Hardcover',replacementValue:0},
{id:'v3',title:'Ebook',owned:true,format:'eBook',replacementValue:''}
]).length,1);
let downloaded;
ctx.downloadFile=(name,data,mime)=>{downloaded={name,data,mime}};
books.push({id:'csv',title:'=SUM(A1)',author:'Test, Author',owned:true,format:'Paperback',replacementValue:''});
window.TTCCollectionIntelligence.exportMissingReplacement();
assert.equal(downloaded.name,'replacement-estimates-to-review.csv');
assert.match(downloaded.data,/\r\n/,'CSV uses CRLF row separators');
assert.ok(downloaded.data.includes("'=SUM(A1)"),'CSV formula injection must be escaped');
books.pop();

assert.equal(window.TTCCollectionIntelligence.draftConflicts(
 {title:'Old',author:'A'}, {title:'New'},{title:'Remote',author:'B'}).join(','),'title','Only edited fields should cause sync conflicts');
assert.equal(window.TTCCollectionIntelligence.draftConflicts(
 {title:'Old',author:'A'}, {title:'New'},{title:'Old',author:'B'}).length,0,'Unrelated cloud updates must be preserved without blocking draft sync');
assert.equal(typeof window.TTCCollectionIntelligence.openOfflineDrafts,'function');
const html=fs.readFileSync('index.html','utf8');
assert.match(html,/v122-intelligence\.js/);
assert.match(html,/v122-intelligence\.css/);
const build=fs.readFileSync('scripts/build.mjs','utf8');
assert.match(build,/v122-intelligence\.js/);
console.log('PASS: v1.22 candidate intelligence classification, safety and build wiring');

assert.equal(typeof window.TTCCollectionIntelligence.panel,'function');assert.equal(typeof window.TTCCollectionIntelligence.mount,'function');assert.match(js,/data-v122-picker/);assert.doesNotMatch(js,/dlg\.showModal\(\);dlg\.querySelector\('\[data-v122-close\]'\)/);
console.log('PASS: main-window intelligence panel and selector are wired');
