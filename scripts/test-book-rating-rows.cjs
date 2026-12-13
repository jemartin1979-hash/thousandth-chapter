const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
for(const engine of [chromium,webkit]){
 const browser=await engine.launch();
 try{
 const page=await browser.newPage({viewport:{width:390,height:850},deviceScaleFactor:2});
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.route('**/*',route=>route.abort());
 await page.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><header hidden></header><main id="app"></main><dialog id="modal"></dialog><nav id="nav" hidden></nav></body></html>');
 await page.addStyleTag({path:'style.css'});
 await page.addScriptTag({content:fs.readFileSync('app.js','utf8').split('acknowledgeTestingNotice().then')[0]});
 await page.evaluate(()=>{
  settings={...defaults(),theme:'Lavender'};applyTheme(settings,false);
  books=[
   ['A Winter Tide','Iris Grey','Paperback',5],
   ['The Lantern','J. M. Rowe','Audiobook',1],
   ['The Last Letter','Mira Ellis','eBook',4],
   ['Before We Meet','Sophie Bell','Kindle eBook',3.5]
  ].map(([title,author,format,rating],i)=>({id:'fixture-'+i,title,author,format,rating,status:'Finished',owned:true,demo:true,bookClub:i===1,notes:i===1?'A test review':'',readings:[]}));
  sharedOwnershipIndicators=b=>({book:b===books[1]||b===books[0],author:true});
  document.querySelector('#app').innerHTML='<div id="goalReports"><section class="card"><h3>Completed Books</h3>'+books.map((b,i)=>bookRow(b,i<2?'2026-12-16':'2026-12-06')).join('')+'</section></div>';
 });
 assert.deepEqual(errors,[]);
 const rows=page.locator('#goalReports .book');
 assert.equal(await rows.count(),4);
 if(engine===chromium&&process.env.TTC_ROW_PREVIEW==='1'){
   const preview=await page.locator('#goalReports').screenshot({type:'png'});
   fs.writeFileSync('book-rows.png',preview);
   console.log('Sample row preview rendered from the standalone demo fixture');
 }
 for(const width of [320,360,390,768]){
  await page.setViewportSize({width,height:844});
  const metrics=await rows.evaluateAll(rows=>rows.map(row=>{
   const rect=s=>row.querySelector(s).getBoundingClientRect();
   const mid=s=>rect(s).y+rect(s).height/2;
   const badges=rect('.collection-pill-group'),date=rect('time');
   const bubble=row.querySelector('.thought-bubble')?.getBoundingClientRect();
   return {icons:row.querySelectorAll('.star-shape').length,inline:['time','.book-chevron'].every(s=>Math.abs(mid(s)-mid('.star-strip'))<1.1),
     clearance:rect('.star-strip').right<=date.left&&date.right<=rect('.book-chevron').left+1,
     width:badges.right>=rect('.book-chevron').right-1&&badges.top>=date.bottom-1&&(!bubble||bubble.right>=date.right-1&&bubble.bottom<date.top),
     fits:row.scrollWidth<=row.clientWidth+1};
  }));
  assert.ok(metrics.every(m=>m.icons===5&&m.inline&&m.clearance&&m.width&&m.fits),width+' '+JSON.stringify(metrics));
 }
 const counts=await page.evaluate(()=>[0,0.25,1,2,3,3.75,4,4.5,5].map(rating=>{
  const node=document.createElement('div');
  node.innerHTML=bookRow({...books[1],rating});
  return [node.querySelectorAll('.star-shape').length,node.querySelectorAll('time').length];
 }));
 assert.deepEqual(counts,[[0,0],...Array(8).fill([5,0])]);
 console.log(engine.name()+': five rating positions, aligned date and chevron, full-width badges and review control');
 }finally{await browser.close()}
}
})().catch(e=>{console.error(e);process.exitCode=1});
