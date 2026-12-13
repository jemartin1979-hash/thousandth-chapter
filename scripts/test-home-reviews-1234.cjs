const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('app.js','utf8');
const part=(from,to)=>src.slice(src.indexOf(from),src.indexOf(to,src.indexOf(from)));
const code=[part('const $=s=>','let yearNow='),src.match(/^const media=.*$/m)[0],
 part('const defaultHomeTiles=', 'function homeTileCount('),
 part('function bookCompletionPercent(', 'function homeTileMarkup('),
 part('function sliderBookMarkup(', 'function homeCustomizationPanel('),
 part('function connectedBookRow(', 'function createConnectedCache('),
 part('const badgeSymbols=', 'function showList(m)')].join('\n');
function setup(){
 const book={id:'a',owned:true,format:'Audiobook',title:'Blue Castle',author:'L. M. Montgomery',notes:'<p>My thoughts</p>\n'.repeat(120),status:'Reading',listeningPercent:40};
 const books=[book,{id:'b',title:'Blue Castle',format:'eBook',status:'Reading',currentPage:72,pages:100}];
 const el={isConnected:true},shelf={innerHTML:'',replaceChildren(){this.innerHTML=''},querySelectorAll(){return []}};
 const label={},action={};el.querySelector=s=>s==='h2'?label:s==='.dash-shelf'?shelf:action;
 const text={},close={},dialog={setAttribute(){},querySelector:s=>s==='button'?close:text,
  showModal(){this.open=true},close(){this.open=false;this.onclose()},remove(){this.removed=true}};
 const ctx={books,cloudUser:null,settings:{homeRows:[{source:'own',kind:'reading'}]},document:{querySelectorAll:()=>[el],createElement:()=>dialog,body:{append(){}}},
  requestAnimationFrame(){},readingEligible:()=>true,lendableCopy:()=>false,cover:()=>'<div class="cover"></div>'};
 vm.runInNewContext(code,ctx);
 return {book,ctx,el,shelf,label,close,dialog,text};
}
test('Review stays separate, handles long text literally and restores focus',()=>{
 const {book,ctx,close,dialog,text}=setup();
 let clicks=0,focus=0;
 const trigger={closest:()=>({dataset:{book:'a'}}),isConnected:true,focus:opts=>{assert.ok(opts.preventScroll);focus++}};
 ctx.openBookThoughts({stopPropagation(){clicks++},preventDefault(){clicks++}},trigger);
 assert.equal(clicks,2);assert.ok(dialog.open);assert.equal(text.textContent,book.notes);
 assert.match(dialog.innerHTML,/Thoughts And Feelings/);assert.match(dialog.innerHTML,/>Reading<small>40%/);assert.doesNotMatch(dialog.innerHTML,/Currently Listening/);
 assert.doesNotMatch(dialog.innerHTML,/My thoughts|Book Details|textarea|<input|Edit Book|Save/);
 close.onclick();assert.equal(focus,1);assert.ok(dialog.removed);
 assert.doesNotMatch(ctx.bookRow({...book,notes:'  '}),/thought-bubble/);
});
test('Print and audio share a Reading slider with independent bars. Empty selections recover',()=>{
 const {ctx,label,shelf,el}=setup();
 ctx.populateHomeShelves();
 assert.equal(label.textContent,'Currently Reading');
 const badges=ctx.books.map(book=>ctx.bookCollectionPills(book)).join('');
 assert.match(badges,/>Reading<small>72%/);
 assert.match(badges,/>Reading<small>40%/);
 assert.doesNotMatch(badges,/Listening|Currently Reading/);
 for(const format of ['Paperback','Hardcover','eBook','Audiobook']){
  const audio=format==='Audiobook',copy={format,status:'Reading',currentPage:40,pages:100,durationMinutes:500,listeningMinutes:200};
  const badge=ctx.bookCollectionPills(copy).split('activity-badge').at(-1);
  assert.ok(badge.includes(ctx.bookBadgeIcon(audio?'audiobook':'currently reading')));
  assert.ok(badge.includes('aria-label="Reading '+(audio?'audiobook':'book')+', 40%"'));
  assert.match(badge,/>Reading<small>40%/);
  assert.doesNotMatch(ctx.bookCollectionPills({...copy,status:'Finished'}),/activity-badge/);
 }
 ctx.shareChoices=[['readingStatus','Currently Reading']];
 const shared=ctx.connectedBookRow({readingStatus:true,format:'Audiobook'});
 assert.match(shared,/>Reading<\/span>/);
 assert.ok(shared.includes(ctx.bookBadgeIcon('audiobook')+'Reading'));
 assert.match(ctx.connectedBookRow({readingStatus:true,format:'Paperback'}),/>Reading<\/span>/);
 assert.match(ctx.collectionPill('Currently Reading'),/>Reading<\/span>/);
 assert.match(ctx.collectionPill('Currently Listening'),/>Reading<\/span>/);
 assert.match(ctx.collectionPill('Listening'),/>Reading<\/span>/);
 assert.match(shelf.innerHTML,/aria-label="40% read"/);
 assert.doesNotMatch(shelf.innerHTML,/listening|listened/i);
 assert.match(ctx.connectedBookRow({sharedReading:true,format:'Audiobook'}),/>Reading<\/span>/);
 assert.doesNotMatch(ctx.connectedBookRow({sharedReading:true,format:'Audiobook',listeningPercent:45}),/45%/);
 const grant={id:'a',direction:'incoming',status:'accepted',collections:['owned']};
 const projected={sharedReading:true,readingStatus:true,format:'Audiobook'};
 assert.doesNotMatch(ctx.connectedBookRow(projected,[],grant),/activity-badge/);
 grant.collections.push('readingStatus');
 assert.match(ctx.connectedBookRow(projected,[],grant),/activity-badge/);
 assert.match(badges,/--book-percent:72%/);
 assert.match(badges,/--book-percent:40%/);
 assert.match(shelf.innerHTML,/width:40%/);assert.match(shelf.innerHTML,/width:72%/);
 assert.equal(shelf.innerHTML.match(/slider-progress/g).length,2);
 assert.ok(shelf.innerHTML.indexOf('slider-progress')<shelf.innerHTML.indexOf('class="cover"'));
 ctx.books[0].status='Finished';ctx.populateHomeShelves();
 assert.doesNotMatch(shelf.innerHTML,/width:40%/);assert.equal(el.hidden,false);
 ctx.books[1].status='Finished';ctx.populateHomeShelves();assert.equal(el.hidden,true);assert.equal(shelf.innerHTML,'');
 ctx.books[0].status='Reading';ctx.populateHomeShelves();assert.equal(el.hidden,false);assert.match(shelf.innerHTML,/40%/);
 assert.equal(ctx.settings.homeRows.length,1);
 assert.doesNotMatch(ctx.sliderBookMarkup(ctx.books[0],'cover',true),/slider-caption/);
 assert.match(ctx.sliderBookMarkup(ctx.books[0],'author',true),/>L. M. Montgomery<\/span>/);
 assert.doesNotMatch(ctx.sliderBookMarkup(ctx.books[0],'title',false),/home-book-progress/);
});
