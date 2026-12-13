const fs=require('fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('app.js','utf8');
const slice=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)+1));
const context={console,Date,normalizedEmail:s=>String(s||'').trim().toLowerCase(),document:{createElement:()=>({})}};
vm.createContext(context);
vm.runInContext(slice('function cleanISBN','async function lookup')+slice('function grDate','function grOwned')+slice('function grIdentity','function grPlan')+slice('function parseImportTable','function externalImportDialog')+slice('function canShareBack','function connectedLibrariesPanel')+slice('async function tuneCamera','function scanPermissionHelp'),context);
const run=s=>vm.runInContext(s,context);
const o={source:'storygraph',scope:'all',owned:false,ratings:true,reviews:true,history:true};
context.o=o;
context.csv='Title,Authors,ISBN/UID,Format,Read Status,Star Rating,Review,Dates Read\r\n"Book, One",A Writer,9781492110224,paperback,read,4.25,"Good, fun",2025/01/01';context.parsed=run('parseImportTable(csv)');
let plan=run('externalImportPlan(parsed,[],o)');
assert.equal(plan.changes.length,1);const b=plan.changes[0].next;
assert.equal(b.title,'Book, One');assert.equal(b.isbn,'9781492110224');assert.equal(b.status,'Finished');assert.equal(b.owned,false);assert.equal(b.rating,4.25);assert.equal(b.notes,'Good, fun');assert.equal(b.readings[0].finished,'2025-01-01');
context.existing=[b];assert.equal(run('externalImportPlan(parsed,existing,o)').changes.length,0);
context.existing=[{...b,id:'other',notes:'keep existing'}];assert.equal(run('externalImportPlan(parsed,existing,o)').changes.length,0);
context.lt=run('parseImportTable("Title\\tPrimary Author\\tISBN\\tFormat\\nBook Two\\tB Writer\\t9781492110224\\tHardcover","\\t")');assert.equal(run('externalImportPlan(lt,[],{...o,source:"librarything",owned:true})').changes[0].next.owned,true);
assert.throws(()=>run('externalImportPlan(lt,[],o)'),/StoryGraph/);context.csv2='Title,"Author (last, first)",ISBN,Format,Read Status,Last Date Read,Star Rating\nNew Book,"Writer, A",9781492110224,paperback,read,2025/01/01,4';assert.equal(run('externalImportPlan(parseImportTable(csv2),[],o)').changes[0].next.author,'Writer, A');
assert.throws(()=>run('parseImportTable("Title,Author\\nToo,many,fields")'),/inconsistent/);
assert.equal(run('canShareBack({direction:"incoming",status:"accepted",ownerEmail:"A@b.com"},[])'),true);
assert.equal(run('canShareBack({direction:"incoming",status:"accepted",ownerEmail:"A@b.com"},[{direction:"outgoing",status:"pending",recipientEmail:"a@b.com"}])'),false);
assert.match(run('statusBadge("Connected").className'),/status-positive/);assert.match(run('statusBadge("Disconnected").className'),/status-negative/);
assert(src.includes('scan-guide'));assert(src.includes('scan-success'));
// Exercise the actual capture callback, including rejection feedback, the
// active-scanner guard and the single-capture latch, instead of matching syntax.
const capture=slice(' const found=s=>{','\n try{\n  if(!navigator.mediaDevices');
assert(capture.includes('target.finish(isbn)'));
const rejected=[],acceptedCodes=[],signals=[];
Object.assign(context,{active:true,invalid:c=>rejected.push(c),scanFeedback:ok=>signals.push(ok),
 target:{finish:c=>acceptedCodes.push(c)},guide:{classList:{add(){},remove(){}}},msg:{},
 setTimeout:f=>f(),clearTimeout(){}});
run("let accepted=false,clearInvalid; const live=()=>active;"+capture);
run("found('');found('9780141439519');found('012345678905');active=false;found('9780141439518')");
assert.deepEqual(rejected,['9780141439519','012345678905']);
assert.deepEqual(acceptedCodes,[]);
run("active=true;found('9780141439518');found('9780141439518');found('012345678905')");
assert.deepEqual(acceptedCodes,['9780141439518']);
assert.deepEqual(signals,[true]);
assert.equal(rejected.length,2);
assert(!src.includes('id="connectRefresh"'));assert(src.includes('Sharing & Invitations'));
(async()=>{const calls=[];context.track={getCapabilities:()=>({focusMode:['continuous','single-shot']}),applyConstraints:async c=>calls.push(c)};await run('tuneCamera(track)');assert.equal(calls[0].advanced[0].focusMode,'continuous');context.track={getCapabilities:()=>({}),applyConstraints:async()=>{throw Error('unsupported')}};await run('tuneCamera(track)');console.log('PASS: import parsing, ownership, duplicate safety, reciprocal sharing, status badges and supported autofocus')})().catch(e=>{console.error(e);process.exit(1)});
