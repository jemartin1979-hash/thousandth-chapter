const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('app.js','utf8');
const moduleText=src.slice(src.indexOf('// Year In Books: private'),src.indexOf('function goals(){'));
const chart=src.slice(src.indexOf('function genrePie('),src.indexOf('function showAllGenres('));
const remote=new Map();
let revision=0;
function client(free){
 const disk=new Map(),user={uid:'owner'};
 const c={disk,console,Date:class extends Date{constructor(){super(c.clock)}},clock:'2026-12-31T12:00:00',TextEncoder,
  tab:'home',mobileAccess:null,store:{},db:{},cloudReady:!free,offlineCached:false,cloudBusy:false,pendingAdds:[],
  cloudUser:user,auth:{currentUser:user},navigator:{onLine:true},document:{hidden:false,querySelector:()=>null},
  goal:()=>85,uid:()=>String(++revision),freeMobile:()=>free,readOnlyArchive:()=>false,today:()=>c.clock.slice(0,10),
  completions:y=>c.entries.filter(x=>x.finished.startsWith(String(y))),genreLabels:b=>b.genres.slice(),media:b=>b.format,
  known:n=>n>0,esc:String,toast:()=>{},hasBookCover:b=>!!b.cover,equal:(a,b)=>JSON.stringify(a)===JSON.stringify(b),
  entries:[{finished:'2026-12-01',book:{id:'1',title:'First',author:'Author',pages:125,cover:'https://example.org/book',genres:['Mystery']}},
  {finished:'2026-12-02',book:{id:'2',title:'Second',pages:500,format:'audio',genres:['Novel']}}],
  deviceRecord:async(k,fn,empty=()=>null)=>{let v=structuredClone(disk.get(k)??empty());if(fn){v=fn(v);disk.set(k,structuredClone(v))}return v},
  sdk:{collection:(_,a,b,d)=>[a,b,d].join('/'),doc:(...p)=>p.join('/'),
   getDocsFromServer:async path=>({docs:[...remote].filter(([k])=>k.startsWith(path+'/')&&k.split('/').length===4).map(([ref,v])=>({ref,id:ref.split('/').pop(),data:()=>structuredClone(v)}))}),
   getDocFromServer:async ref=>({exists:()=>remote.has(ref),data:()=>structuredClone(remote.get(ref))}),
   runTransaction:async(_,fn)=>fn({get:async k=>({data:()=>remote.get(k)}),set:(k,v)=>remote.set(k,structuredClone(v)),update:(k,v)=>remote.set(k,{...remote.get(k),...v}),delete:k=>remote.delete(k)})}};
 vm.createContext(c);
 vm.runInContext(chart+moduleText+'\n yearPrompt=async (s,r)=>{globalThis.prompted=r.year};',c);
 return c;
}
(async()=>{
 for(const free of [true,false]){
  const c=client(free);
  await c.yearTick();await Promise.resolve();
  c.entries[0].book.title='Changed';c.entries[0].book.genres[0]='Changed';c.entries=[];
  c.clock='2027-01-01T12:00:00';
  await c.yearTick();
  assert.equal(c.prompted,2026);
  const snap=c.savedYear(2026);
  assert.equal(snap.state,'pending');assert.equal(snap.goal,85);
  assert.equal(snap.rows.length,2);
  await c.yearChange(2026,'locked',snap);
  const report=c.yearReport(2026,c.savedYear(2026).rows,true);
  for(const term of ['🔒','125','First','Second','Mystery','2026-12-02','https://example.org/book'])assert.ok(report.includes(term),term);
  assert.ok(!report.includes('Changed'));
  assert.equal(c.savedYear(2025),undefined);
  if(free)assert.equal(remote.size,0);
  else{
   const other=client(false);other.clock=c.clock;await other.yearTick();
   assert.equal(other.savedYear(2026).state,'locked');assert.equal(other.savedYear(2026).rows[0].book.title,'First');
   await other.yearChange(2026,'unlocked',other.savedYear(2026));
   await c.yearChange(2026,'editable',c.savedYear(2026));
   assert.equal(c.savedYear(2026).state,'locked');
   vm.runInContext('yearSession.retry=0',c);await c.yearTick(true);
  }
  if(free)await c.yearChange(2026,'unlocked',c.savedYear(2026));
  assert.equal(c.savedYear(2026).state,'unlocked');
  await c.yearChange(2026,'locked',c.savedYear(2026));assert.equal(c.savedYear(2026).rows.length,2);
  await c.yearChange(2026,'editable',c.savedYear(2026));assert.equal(c.savedYear(2026).rows.length,0);
  c.prompted=null;await c.yearTick(true);assert.equal(c.prompted,null);
  c.clock='2028-01-01T12:00:00';await c.yearTick();assert.equal(c.prompted,2027);assert.equal(c.savedYear(2026).state,'editable');
  c.cloudUser={uid:'another'};assert.equal(c.savedYear(2026),null);
  assert.equal(c.yearPages([{a:'x'.repeat(420000)},{a:'x'.repeat(420000)}]).length,2);
 }
 console.log('Year In Books archive tests passed');
})().catch(e=>{console.error(e);process.exitCode=1});
