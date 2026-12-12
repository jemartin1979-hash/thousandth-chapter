const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('app.js','utf8'),css=fs.readFileSync('style.css','utf8'),intel=fs.readFileSync('v122-intelligence.js','utf8'),android=fs.readFileSync('native/android/MainActivity.java','utf8');
const part=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return src.slice(i,j)};
const genres=vm.runInNewContext(part('function normalizedGenre(','function showGenre(')+'\nbookGenres');
assert.deepEqual(Array.from(genres({genreManual:true,genre:'Romance, Fantasy, Romance'})),['Romance','Fantasy']);
assert.deepEqual(Array.from(genres({genre:'Fiction, historical, Fiction, romance, contemporary, nyt:combined=2021-05-30, New York Times bestseller'})),['Historical Fiction','Contemporary Romance']);
assert.deepEqual(Array.from(genres({genres:['Adventure','Romance','New York Times bestseller']})),['Adventure','Romance']);
assert.match(src,/slice\(0,20\)/);assert.match(src,/Math\.min\(50,stamp-last\)\*25\/1000/);assert.match(src,/prefers-reduced-motion/);
assert.match(src,/function researchHealthBook\(/);assert.match(src,/Are You Sure You Want To Make This Change/);assert.match(src,/healthEvidence\(b\)/);assert.match(src,/undetermined/);
assert.doesNotMatch(src,/Use your rear camera to scan the 978 or 979 barcode/);assert.doesNotMatch(intel,/Potential duplicates are suggestions only/);
assert.match(intel,/data:image/);assert.match(src,/function attachISBNScanIcon\(/);assert.match(src,/attempt<2/);assert.match(src,/function ttcHandleBack\(/);assert.match(android,/Press Back Again To Exit/);assert.match(android,/now - lastRootBack <= 3000/);
assert.match(src,/function hasBookEdits\(/);assert.match(src,/function bindGoalDirtyState\(/);assert.match(css,/native-ios :is\(input,textarea,select\)/);
assert.equal(JSON.parse(fs.readFileSync('package.json')).version,'1.22.11');
assert.equal(JSON.parse(fs.readFileSync('update-policy.json')).latest,'1.22.11');
console.log('PASS: v1.22.11 metadata normalization, carousel, scanner, navigation, editor-state and version regression checks');

const shelfContext=vm.createContext({});vm.runInContext(part('function shelfLayoutState(','function shelfSpine('),shelfContext);const p=x=>JSON.parse(JSON.stringify(x));assert.deepEqual(p(shelfContext.shelfOrderedBooks([{id:'a',title:'A'},{id:'b',title:'B'},{id:'c',title:'C'}],{order:['c','a']})).map(b=>b.id),['c','a','b']);assert.equal(shelfContext.shelfSuggestedLocation({id:'x',series:'Story',author:'Writer'},[{id:'y',series:'Story',shelf:'Room / Shelf 1'}]),'Room / Shelf 1');assert.deepEqual(p(shelfContext.shelfLayoutState({virtualShelfLayouts:[{name:'Room / Shelf 1',capacity:12,order:['a','a','b']}]})),[{name:'Room / Shelf 1',capacity:12,ordered:false,order:['a','b']}]);assert.doesNotMatch(src,/Existing covers are never replaced\. Keep the app open during the scan\./);assert.doesNotMatch(src,/Verification, password reset and account approval emails are independent\./);assert.doesNotMatch(src,/Place the ISBN inside the red rectangle\. Move back slightly if the image is blurry\./);assert.match(src,/autocorrect','off'/);assert.match(src,/currency:'USD'/);assert.match(src,/function renderVirtualBookshelf\(/);console.log('PASS: v1.22.11 shelf ordering, capacity metadata, suggestions and compact input regression checks');
