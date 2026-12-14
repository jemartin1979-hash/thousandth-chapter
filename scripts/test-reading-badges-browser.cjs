'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),{chromium}=require('playwright');
const html=fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link[^>]*>/g,'');
(async()=>{
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--disable-gpu']}:{});
 try{
  const page=await browser.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await page.goto('https://test.invalid/');
  for(const path of ['style.css','v122-intelligence.css'])await page.addStyleTag({path});
  await page.addScriptTag({content:fs.readFileSync('app.js','utf8').split('acknowledgeTestingNotice().then')[0]});
  await page.addScriptTag({path:'v122-intelligence.js'});
  await page.evaluate(()=>{
   document.querySelector('#testingNotice').remove();
   cloudUser={uid:'test'};auth={currentUser:cloudUser};cloudReady=true;
   webSubscriptionAccess={owner:'test',plan:'annual',paidThroughMs:null};
   const copy={owned:true,status:'Reading',author:'Writer',series:'Series',notes:'Note',readings:[]};
   books=[{...copy,id:'p',title:'Print Example',format:'Paperback',currentPage:214,pages:500},
          {...copy,id:'a',title:'Audio Example',format:'Audiobook',listeningMinutes:214,durationMinutes:500}];
  });
  for(const [width,theme] of [[320,'Lavender'],[390,'Classic'],[768,'Midnight']]){
   await page.setViewportSize({width,height:800});
   const report=await page.evaluate(theme=>{
    settings={...defaults(),theme,virtualShelfView:'list'};applyTheme(settings,false);
    const app=document.getElementById('app'),records={};
    const measure=(name,root,audio=false)=>{
     const el=root?.querySelector('.activity-badge');
     if(!el)throw Error(name+' missing badge');
     const css=getComputedStyle(el),percent=getComputedStyle(el.querySelector('small'));
     if(el.textContent!=='Reading42%'||el.getAttribute('aria-label')!=='Reading '+(audio?'audiobook':'book')+', 42%')throw Error(name+' wrong label');
     if(el.querySelector('path').getAttribute('d')!==badgeSymbols[audio?'audiobook':'currently reading'])throw Error(name+' wrong icon');
     if(el.scrollWidth>el.clientWidth+1||el.clientHeight<12)throw Error(name+' clipped badge');
     records[name]=[css.font,css.color,css.backgroundImage,css.boxShadow,css.padding,css.borderRadius,percent.font,percent.color,percent.opacity,percent.margin,el.offsetWidth,el.offsetHeight];
    };
    app.innerHTML='<section id="rows">'+books.map(b=>bookRow(b)).join('')+'</section><section id="goalReports">'+bookRow(books[0],'2026-12-10')+'</section><section class="insurance-center">'+insuranceBookRows([books[0]])+'</section><section id="org"></section><section id="shelf"></section><div id="rail"></div>';
    measure('library',$('#rows'));measure('audio',$('#rows [data-book="a"]'),true);
    measure('goals',$('#goalReports'));measure('insurance',$('.insurance-book'));
    organizationBooks(books,$('#org'));measure('collections',$('#org'));
    renderVirtualBookshelf($('#shelf'));measure('list',$('#shelf'));
    settings.virtualShelfView='covers';renderVirtualBookshelf($('#shelf'));measure('cover',$('#shelf'));
    TTCCollectionIntelligence.panel();TTCCollectionIntelligence.mount($('#collectionIntelligencePage'),$('#rail'));
    const picker=$('[data-v122-picker]');
    for(const section of ['shelves','catalog','series','valuation']){
     picker.value=section;picker.onchange();
     measure(section,$('.v122-content [data-v122-book="p"]'));
     if(section==='catalog')measure('catalog audio',$('.v122-content [data-v122-book="a"]'),true);
    }
    openBookThoughts(new Event('click'),$('#rows .thought-bubble'));
    const dialog=$('dialog.thoughts-dialog');measure('thoughts',dialog);dialog.close();
    viewBook('a');measure('details',modal,true);closeModal();
    const empty={...books[1],listeningMinutes:null};
    if(!bookCollectionPills(empty).includes('activity-badge')||bookCollectionPills(empty).includes('<small>'))throw Error('Unknown progress should have a badge without a percent');
    if(compactReadingBadge({...empty,status:'Finished'}))throw Error('Finished book still marked as active');
    return records;
   },theme);
   for(const [name,style] of Object.entries(report))assert.deepEqual(style,report.library,width+'px '+name);
   console.log('PASS',width,theme,Object.keys(report).length,'matching Reading badges');
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
