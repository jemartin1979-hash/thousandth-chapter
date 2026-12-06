const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('app.js','utf8'),css=fs.readFileSync('style.css','utf8');
const app={innerHTML:''};
const books=[{id:'p',title:'Physical',format:'Physical',owned:true,rating:5,signed:true,firstEdition:true},{id:'e',title:'Electronic',format:'eBook',owned:true,tbr:true},{id:'a',title:'Audio',format:'Audiobook',owned:true,bookClub:true},{id:'b',title:'Loan',format:'Physical',owned:true,borrowed:true,status:'Finished',wishlist:true}];
const ctx={books,settings:{ownershipGoal:1000,goals:{}},yearNow:2026,$:()=>app,esc:x=>String(x),bar:()=>'',cover:()=>'',dashIcon:k=>'<svg data-icon="'+k+'"></svg>',completions:()=>[],goal:()=>50};
vm.createContext(ctx);
vm.runInContext(src.slice(src.indexOf('const media='),src.indexOf('function valueCard('))+';const owned=()=>books.filter(b=>b.owned&&!b.borrowed);'+src.slice(src.indexOf('function home(){'),src.indexOf('function bookRow('))+'home()',ctx);
const html=app.innerHTML,tiles=[...html.matchAll(/<button class="dash-tile" onclick="showList\('([^']+)'\)">([\s\S]*?)<\/button>/g)];
assert.equal(tiles.length,12);
assert.deepEqual(tiles.map(x=>x[1]),['physical','digital','ebook','audio','tbr','wishlist','signed','firstEdition','arc','borrowed','bookClub','read']);
for(const [i,label,count] of [[0,'Physical Books',1],[1,'Digital Books',2],[2,'eBooks',1],[3,'Audiobooks',1]]) {
 assert(tiles[i][2].includes('<span class="dash-owned-line">Owned</span><span>'+label+'</span>'));
 assert(tiles[i][2].includes('<strong>'+count+'</strong>'));
}
assert(!html.includes('Library Valuation'));assert(!html.includes('Favorites'));
assert(html.indexOf('Journey to')<html.indexOf('Reading Challenge')&&html.indexOf('Reading Challenge')<html.indexOf('dash-tiles')&&html.indexOf('dash-tiles')<html.indexOf('Recently Added')&&html.indexOf('Recently Added')<html.indexOf('Add or scan a book'));
assert(css.includes('grid-template-columns:repeat(3,minmax(0,1fr))'));assert(!css.includes('last-child:nth-child(4n+1)'));
assert(src.includes("['favorites','Favorites']"));assert(src.includes('function valueCard()'));assert(src.includes('Library Valuation'));
console.log('PASS: 12 dashboard tiles, ownership line breaks and counts, original goal ordering, valuation and Favorites preserved outside Home');
