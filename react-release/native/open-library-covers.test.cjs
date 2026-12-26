const assert=require('node:assert/strict');
const {SourceTextModule}=require('node:vm');
const fs=require('node:fs'),path=require('node:path');
const modules=new Map();
async function moduleAt(file){
  if(modules.has(file))return modules.get(file);
  const m=new SourceTextModule(fs.readFileSync(file,'utf8'),{identifier:file});
  modules.set(file,m);
  await m.link((specifier,parent)=>moduleAt(path.resolve(path.dirname(parent.identifier),specifier+'.js')));
  return m;
}
const tick=()=>new Promise(r=>setImmediate(r));
(async()=>{
 const m=await moduleAt(path.join(__dirname,'openLibraryCovers.js'));await m.evaluate();
 const policy=modules.get(path.join(__dirname,"providerPolicy.js")).namespace;
 const {coverISBN,isbnCover,editionSearchCover,pendingSearchCoverRows,coverAttribution,editionCoverIDs,qualityCover,openLibraryCover,canSuggestCover,applyOpenLibraryCover,createCoverService,retainedOpenLibraryDisplay,displayCoverReference}=m.namespace;
 // A transient initial policy failure recovers on a later real interaction,
 // never by recurring polling and never by overriding a confirmed pause.
 let clock=0,reads=0,transient=true,notices=0;
 const policyFlags={finna:true,dnb:true,poland:true,wikidata:true,catalog:true,google:false,open:false,crossref:true,googleArt:false,openArt:false,publisherArt:false,otherArt:true,enrich:true,openLibraryCoverDisplay:true};
 const policyService=policy.policyCache(async()=>{reads++;if(transient)throw Error("offline");return {revision:2,flags:policyFlags}},()=>clock);
 const unsub=policyService.subscribe(()=>notices++);
 assert.equal((await policyService.read()).openLibraryCoverDisplay,undefined);
 transient=false;assert.equal(policyService.retryOnInteraction(),undefined);assert.equal(reads,1);
 clock=5001;await Promise.all([policyService.retryOnInteraction(),policyService.retryOnInteraction()]);
 assert.equal(policyService.current().openLibraryCoverDisplay,true);assert.equal(reads,2);assert.equal(notices,2);
 clock=30000;assert.equal(policyService.retryOnInteraction(),undefined);assert.equal(reads,2);unsub();
 const isbn='9780306406157',book={isbn:'0306406152',title:'Fixture',author:'Author',format:'Paperback'};
 const url=isbnCover(book),a='https://covers.openlibrary.org/b/id/11-L.jpg?default=false',b=a.replace('/11-','/12-');
 assert.equal(coverISBN(book),isbn);
 for(const wrong of [{isbn:'9780306406158'},{isbn:'prefix0306406152'},{...book,noISBN:true},{}])assert.equal(coverISBN(wrong),'');
 assert.equal(url,'https://covers.openlibrary.org/b/isbn/'+isbn+'-L.jpg?default=false');
 const old={...book,id:'saved',cover:'https://covers.openlibrary.org/b/id/11-M.jpg',coverZoom:2};
 const pristine=JSON.stringify(old);
 assert.equal(retainedOpenLibraryDisplay(old,old),a);
 assert.equal(displayCoverReference(old,{books:[old]}),a);
 assert.equal(displayCoverReference(old,{books:[]}),old.cover);
 assert.equal(displayCoverReference({...old,sourceId:'shared'},{books:[old]}),old.cover);
 assert.equal(displayCoverReference({...old,title:'different'},{books:[old]}),old.cover);
 assert.equal(displayCoverReference({...old,isbn:'9780439023481'},{books:[old]}),old.cover);
 assert.equal(displayCoverReference({...old,cover:'data:image/jpeg;base64,personal'},{books:[old]}),'data:image/jpeg;base64,personal');
 for(const [saved,expected] of [[url.replace('?default=false',''),url],['https://covers.openlibrary.org/b/isbn/0306406152-S.jpg',url],
  [a.replace('-L.jpg?default=false','-S.jpg'),a],[a.replace('?default=false',''),a]]){
  const row={...old,cover:saved};assert.equal(retainedOpenLibraryDisplay(row,row),expected);
 }
 for(const saved of ['https://covers.openlibrary.org/b/isbn/9780439023481-L.jpg','https://covers.openlibrary.org/b/id/11-M.jpg?other=1',
  'https://covers.openlibrary.org/b/id/11-M.jpg#x','http://covers.openlibrary.org/b/id/11-M.jpg','https://covers.openlibrary.org.evil.invalid/b/id/11-M.jpg',
  'https://covers.openlibrary.org/b/olid/OL12W-M.jpg','https://covers.openlibrary.org/b/id/0-M.jpg']){
  const row={...old,cover:saved};assert.equal(retainedOpenLibraryDisplay(row,row),'');
 }
 // Preserve existing exact edition/cover IDs (even if no ISBN was recorded).
 const noISBN={...old,isbn:"",noISBN:true,cover:"https://covers.openlibrary.org/b/olid/OL12M-M.jpg"};
 assert.equal(retainedOpenLibraryDisplay(noISBN,noISBN),"https://covers.openlibrary.org/b/olid/OL12M-L.jpg?default=false");
 assert.equal(retainedOpenLibraryDisplay({...noISBN,cover:old.cover},{...noISBN,cover:old.cover}),a);
 assert.equal(retainedOpenLibraryDisplay({...noISBN,cover:old.cover+"\n"},{...noISBN,cover:old.cover+"\n"}),"");
 assert.equal(retainedOpenLibraryDisplay({...noISBN,author:"Changed"},noISBN),"");
 assert.equal(retainedOpenLibraryDisplay({...noISBN,sourceId:"shared"},noISBN),"");
 // A mismatched ISBN still cannot be adopted as a retained direct cover.
 assert.equal(retainedOpenLibraryDisplay({...noISBN,cover:url},{...noISBN,cover:url}),"");
 assert.equal(JSON.stringify(old),pristine);
 assert.equal(coverAttribution({...book,cover:a}),'https://openlibrary.org/isbn/'+isbn);
 for(const bad of ['http://covers.openlibrary.org/b/id/11-L.jpg','https://covers.openlibrary.org.attacker.invalid/b/id/11-L.jpg','https://evil@covers.openlibrary.org/b/id/11-L.jpg','https://covers.openlibrary.org/a/id/11-L.jpg'])assert(!openLibraryCover(bad));
 const record={key:'/books/OL12M',isbn_10:[book.isbn],covers:[11,12,12,-1,0,'13',null]};
 assert.deepEqual(editionCoverIDs(record,isbn),[11,12]);
 assert.deepEqual(editionCoverIDs({...record,isbn_10:['9780439023481']},isbn),[]);
 assert.deepEqual(editionCoverIDs({...record,key:'/works/OL12W'},isbn),[]);
 assert.deepEqual(editionCoverIDs({...record,isbn_10:[]},isbn),[]);
 assert(qualityCover(500,800));assert(!qualityCover(1,1));assert(!qualityCover(100,200));assert(!qualityCover(10000,10000));
 let allow=true,probes=[],editionRequests=[],now=0;
 const service=createCoverService({readPolicy:async()=>({openLibraryCoverDisplay:allow}),clock:()=>now,
   probe:async u=>{probes.push(u);return u===b?{width:800,height:1200}:{width:500,height:800};},
   fetchEdition:async id=>{editionRequests.push(id);return record;}});
 assert.equal((await service.findDefault(book)).url,url);
 assert.equal((await service.findDefault({...book,isbn})).url,url);
 assert.equal(probes.length,1,'equivalent ISBNs share one image lookup');
 assert.deepEqual((await service.findChoices(book)).map(x=>x.url),[b,a]);
 assert.deepEqual(editionRequests,[isbn]);
 assert.deepEqual((await service.findChoices(book)).map(x=>x.url),[b,a]);
 assert.equal(probes.length,3);
 allow=false;
 assert.equal(await service.findDefault(book),null);assert.deepEqual(await service.findChoices(book),[]);
 assert.equal(probes.length,3,'paused provider cannot use cached results or make a request');
 assert.deepEqual(await service.enrich([book]),[book]);
 allow=true;
 const photo={...book,cover:'data:image/jpeg;base64,custom'};
 assert(!canSuggestCover(photo,{openLibraryCoverDisplay:true}));
 assert.deepEqual(await service.enrich([photo]),[photo]);
 const chosen=applyOpenLibraryCover(photo,photo,b);
 assert.equal(chosen.cover,b);assert.equal(photo.cover,'data:image/jpeg;base64,custom');
 for(const patch of [{isbn:'9780439023481'},{title:'Changed'},{author:'Changed'},{cover:'file:///new.jpg'},{noISBN:true}]){
  const changed={...photo,...patch};assert.equal(applyOpenLibraryCover(changed,photo,b),changed);
 }
 let calls=0;
 // Exact edition key works without a usable ISBN. All visible rows
 // resolve independently and reuse verified references/cached requests.
 const edition={title:"Fixture edition",editionKey:"/books/OL12345M",referenceURL:"https://openlibrary.org/books/OL12345M"};
 const editionURL="https://covers.openlibrary.org/b/olid/OL12345M-L.jpg?default=false";
 assert.equal(editionSearchCover(edition),editionURL);
 assert.equal(editionSearchCover({...edition,editionKey:"/works/OL12345W"}),"");
 assert.equal(editionSearchCover({...edition,referenceURL:"https://example.com/books/OL12345M"}),"");
 const requested=new Set(),early={title:"Late edition",isbn:"9780306406157"};
 const late={...early,...edition,title:early.title};
 assert.deepEqual(pendingSearchCoverRows([early,early,{title:"Work only"}],requested),[early]);
 assert.deepEqual(pendingSearchCoverRows([early],requested),[]);
 assert.deepEqual(pendingSearchCoverRows([late],requested),[late],"new exact edition identifier allows a new valid cover route");
 assert.deepEqual(pendingSearchCoverRows([late],requested),[]);
 assert.deepEqual(pendingSearchCoverRows([{...late,cover:editionURL}],new Set()),[]);
 console.log("PASS progressive cover lookups skip unchanged and duplicate URLs, allow new edition identifiers, and do not guess work covers");
 const updates=[],searchProbes=[];
 let searchClock=0;
 const searchService=createCoverService({readPolicy:async()=>({openLibraryCoverDisplay:true}),
   clock:()=>searchClock,probe:async uri=>{searchClock+=500;searchProbes.push(uri);return {width:500,height:800}},
   fetchEdition:async()=>{throw Error("Search must not fetch metadata for known editions")}});
 const editions=Array.from({length:10},(_,i)=>({...edition,title:"Fixture "+i,editionKey:"/books/OL"+(12345+i)+"M",referenceURL:"https://openlibrary.org/books/OL"+(12345+i)+"M"}));
 const results=await searchService.enrich(editions,undefined,undefined,(i,b)=>updates.push([i,b.cover]));
 assert.equal(results.length,10);assert.equal(updates.length,10);
 assert.equal(results[0].cover,editionURL);
 assert.equal(coverAttribution(results[0]),edition.referenceURL);
 assert.equal(searchProbes.length,10);assert.deepEqual(results.map(b=>b.title),editions.map(b=>b.title));
 await searchService.enrich(results);assert.equal(searchProbes.length,10,"verified covers must not be looked up again");
 await searchService.enrich(editions);assert.equal(searchProbes.length,10,"repeat lookups reuse bounded cache");
 // Rapid page change cancels old UI callbacks but doesn't cancel native
 // getSize transports. New page must wait for a slot, not report false misses.
 const outstanding=[],started=[];
 const queueService=createCoverService({readPolicy:async()=>({openLibraryCoverDisplay:true}),
   probe:uri=>{started.push(uri);return new Promise(resolve=>outstanding.push(()=>resolve({width:500,height:800})))},
   fetchEdition:async()=>null});
 const oldPage=new AbortController();
 const pendingPage=queueService.enrich(editions.slice(0,3),oldPage.signal);
 await tick();assert.equal(started.length,3);oldPage.abort();
 const newPage=queueService.enrich(editions.slice(3,4));
 await tick();assert.equal(started.length,3,"no unbounded parallel image requests");
 outstanding.shift()();await tick();assert.equal(started.length,4,"new page waits for an available verification slot");
 while(outstanding.length)outstanding.shift()();
 assert.equal((await newPage)[0].cover,editionSearchCover(editions[3]));
 assert.strictEqual((await pendingPage)[0],editions[0]);
 const fallbackCalls=[];
 const fallbackService=createCoverService({readPolicy:async()=>({openLibraryCoverDisplay:true}),
   probe:async uri=>{fallbackCalls.push(uri);return uri===editionURL?{width:1,height:1}:{width:500,height:800};},
   fetchEdition:async()=>{throw Error("no metadata lookup")}});
 assert.equal((await fallbackService.enrich([{...edition,isbn}]))[0].cover,url);
 assert.deepEqual(fallbackCalls,[editionURL,url]);
 const missing=createCoverService({readPolicy:async()=>({openLibraryCoverDisplay:true}),probe:async()=>{calls++;return {width:1,height:1};},fetchEdition:async()=>null,clock:()=>now});
 assert.equal(await missing.findDefault(book),null);assert.equal(await missing.findDefault(book),null);assert.equal(calls,1);
 now+=61_000;await missing.findDefault(book);assert.equal(calls,2);
 const mismatch=createCoverService({readPolicy:async()=>({openLibraryCoverDisplay:true}),probe:async u=>{assert.equal(u,url);return {width:500,height:800};},fetchEdition:async()=>({...record,isbn_10:['9780439023481']})});
 assert.deepEqual((await mismatch.findChoices(book)).map(x=>x.url),[url]);
 let release,enabled=true,sharedCalls=0;
 const shared=createCoverService({readPolicy:async()=>({openLibraryCoverDisplay:enabled}),probe:()=>{sharedCalls++;return new Promise(r=>release=r)},fetchEdition:async()=>record});
 const abort=new AbortController(),first=shared.findDefault(book,abort.signal),second=shared.findDefault(book);
 await tick();abort.abort();assert.equal(await first,null);assert.equal(sharedCalls,1);release({width:500,height:800});assert.equal((await second).url,url);
 let revokedRelease;
 const revoked=createCoverService({readPolicy:async()=>({openLibraryCoverDisplay:enabled}),probe:()=>new Promise(r=>revokedRelease=r),fetchEdition:async()=>record});
 const waiting=revoked.findDefault(book);await tick();enabled=false;revokedRelease({width:500,height:800});assert.equal(await waiting,null);
 let concurrent=0,peak=0;const finishes=[];
 const concurrentService=createCoverService({readPolicy:async()=>({openLibraryCoverDisplay:true}),probe:()=>{concurrent++;peak=Math.max(peak,concurrent);return new Promise(resolve=>finishes.push(()=>{concurrent--;resolve({width:500,height:800})}));},fetchEdition:async()=>({...record,covers:[1,2,3,4,5]})});
 const pending=concurrentService.findChoices(book);await tick();assert.equal(peak,3);
 while(finishes.length){finishes.shift()();await tick();}
 assert.equal((await pending).length,5);assert.equal(peak,3);
 let rateCalls=0;
 const rate=createCoverService({readPolicy:async()=>({openLibraryCoverDisplay:true}),probe:async()=>{rateCalls++;return {width:500,height:800}},fetchEdition:async()=>record,clock:()=>now});
 // Generate checksum-valid public-shaped ISBN fixtures; no network calls.
 const sample=Array.from({length:45},(_,i)=>{const p='97800000'+String(i).padStart(4,'0');const digit=(10-[...p].reduce((sum,c,j)=>sum+Number(c)*(j%2?3:1),0)%10)%10;return {isbn:p+digit,title:'Fixture '+i};});
 for(const row of sample)await rate.findDefault(row);
 assert.equal(rateCalls,40);
 now+=300_001;await rate.findDefault(sample[44]);assert.equal(rateCalls,41);
 let limitedCalls=0,editionCalls=0,blockClock=100000;
 const blocked=createCoverService({readPolicy:async()=>({openLibraryCoverDisplay:true}),probe:async()=>{limitedCalls++;if(limitedCalls===1)throw Object.assign(Error("Forbidden"),{status:403});return {width:500,height:800}},fetchEdition:async()=>{editionCalls++;return record},clock:()=>blockClock});
 assert.equal(await blocked.findDefault(book),null);
 assert.equal(await blocked.findDefault({...book,isbn:"9780439023481"}),null);
 assert.deepEqual(await blocked.findChoices(book),[]);assert.equal(limitedCalls,1);assert.equal(editionCalls,0);
 blockClock+=300001;assert.equal((await blocked.findDefault(book)).url,url);assert.equal(limitedCalls,2);
 let refused=0,rateProbes=0;
 const throttled=createCoverService({readPolicy:async()=>({openLibraryCoverDisplay:true}),probe:async()=>{rateProbes++;return {width:500,height:800}},fetchEdition:async()=>{refused++;if(refused===1)throw Object.assign(Error("Too Many Requests"),{status:429,retryAfter:"600"});return record},clock:()=>blockClock});
 assert.deepEqual(await throttled.findChoices(book),[]);assert.equal(rateProbes,0);
 blockClock+=300001;assert.equal(await throttled.findDefault(book),null);assert.equal(rateProbes,0);
 blockClock+=300000;assert.equal((await throttled.findChoices(book)).length,2);assert.equal(refused,2);
 const slow=createCoverService({readPolicy:async()=>({openLibraryCoverDisplay:true}),probe:()=>new Promise(()=>{}),fetchEdition:async()=>record});
 const start=Date.now();assert.equal(await slow.findDefault(book,undefined,40),null);assert(Date.now()-start<250);
 console.log('PASS Open Library exact-ISBN covers, variants, quality, source links, policy, private photo preservation, shared cancellation, revocation, bounds, rate limits and cached misses');
})().catch(e=>{console.error(e);process.exitCode=1;});

