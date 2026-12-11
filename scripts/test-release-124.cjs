const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('app.js','utf8'),css=fs.readFileSync('style.css','utf8');
const app={innerHTML:''};
const books=[{id:'p',title:'Physical',format:'Physical',owned:true,rating:5,signed:true,firstEdition:true},{id:'e',title:'Electronic',format:'eBook',owned:true,tbr:true},{id:'a',title:'Audio',format:'Audiobook',owned:true,bookClub:true},{id:'b',title:'Loan',format:'Physical',owned:true,borrowed:true,status:'Finished',wishlist:true}];
const ctx={document:{querySelector:()=>null,querySelectorAll:()=>[]},cloudUser:null,books,settings:{ownershipGoal:1000,goals:{}},yearNow:2026,$:()=>app,esc:x=>String(x),bar:()=>'',cover:()=>'',dashIcon:k=>'<svg data-icon="'+k+'"></svg>',completions:()=>[],goal:()=>50};
vm.createContext(ctx);
vm.runInContext(src.slice(src.indexOf('const media='),src.indexOf('function valueCard('))+';const owned=()=>books.filter(b=>b.owned&&!b.borrowed);'+src.slice(src.indexOf('const defaultHomeTiles='),src.indexOf('function bookRow('))+src.slice(src.indexOf('function libraryMatches('),src.indexOf('function library(){'))+src.slice(src.indexOf('function normalizedGenre('),src.indexOf('function showGenre('))+'home()',ctx);
const html=app.innerHTML,tiles=[...html.matchAll(/<button class="dash-tile" data-home-tile="([^"]+)">([\s\S]*?)<\/button>/g)];
assert.equal(tiles.length,9);
assert.deepEqual(tiles.map(x=>x[1]),['physical','digital','read','tbr','wishlist','bookClub','signed','firstEdition','arc']);
for(const [i,label,count] of [[0,'Physical Books',1],[1,'Digital Books',2]]) {
 assert(tiles[i][2].includes('<span class="dash-owned-line">Owned</span><span>'+label+'</span>'));
 assert(tiles[i][2].includes('<strong>'+count+'</strong>'));
}
assert(!html.includes('Library Valuation'));assert(!html.includes('Favorites'));
assert(html.indexOf('Physical Book Journey')<html.indexOf('Reading Challenge')&&html.indexOf('Reading Challenge')<html.indexOf('home-tile-grid')&&html.indexOf('home-tile-grid')<html.indexOf('Recently Added')&&html.indexOf('Recently Added')<html.indexOf('Add Book'));
assert(css.includes('grid-template-columns:repeat(3,minmax(0,1fr))'));assert(!css.includes('last-child:nth-child(4n+1)'));
assert(src.includes("['favorites','Favorites']"));assert(src.includes('function valueCard()'));assert(src.includes('Library Valuation'));
console.log('PASS: 9 dashboard tiles, ownership line breaks and counts, original goal ordering, valuation and Favorites preserved outside Home');

assert.match(tiles[8][2],/Advanced Reader Copies/);

assert.match(html,/<\/div><div class="dash-actions home-page-actions">/,'Home actions are outside the dashboard');
