const fs=require("node:fs"),assert=require("node:assert/strict"),vm=require("node:vm"),crypto=require("node:crypto");
const code=fs.readFileSync("native/sharedSearch.js","utf8").replace(/^import .*;$/gm,"").replace("export function sharedSearch","function sharedSearch");
const context=vm.createContext({Date,AbortController,setTimeout,clearTimeout,
 publicRow:(b,g)=>({title:b.title,sourceId:g.id,sharedRecordId:b.sharedRecordId,owned:b.owned}),
 bookSeed:b=>({title:b.title,author:b.author,isbn:b.isbn}),
 rankedMatches:(bs,q)=>bs.filter(b=>b.title.toLowerCase().includes(q.toLowerCase())).map(book=>({book,score:0})),
 previewRows:xs=>xs.map(x=>({...x,canOpen:true,fingerprint:x.id+":"+x.collections.join(",")})),
 readConnection:()=>{},connectionLease:()=>0,invalidateConnections:()=>{},
 bounded:async(task,signal)=>task(signal)
});
vm.runInContext(code+"\nthis.sharedSearch=sharedSearch;",context);
const hash=x=>crypto.createHash("sha256").update(x).digest("hex"),signal=new AbortController().signal;
const setup=(id="a".repeat(64))=>{
 let now=1000,head="h1",at=100,denied=false,fail=null,changes=[],removed=[],reset=false,requests=[];
 let books=Array.from({length:990},(_,i)=>({title:"Book "+i,author:"Colleen Hoover",owned:true,sharedRecordId:String(i).padStart(4,"0"),sharedSyncKey:hash(String(i).padStart(4,"0"))}));
 const grants=()=>[{id,collections:["owned"],direction:"incoming",status:"accepted",sync:{grant:hash(id),head,at}}];
 const read=async(_,r)=>{
  requests.push({...r});
  if(r.action==="list")return {connections:denied?[]:grants()};
  if(fail&&r.cursor===fail.cursor)throw Object.assign(Error("Fixture failure"),fail.code?{code:fail.code}:{});
  if(r.after!==undefined)return reset?{reset:true}:{delta:true,grant:hash(id),collections:["owned"],books:changes,removed};
  const start=r.cursor==null?0:books.findIndex(b=>b.sharedRecordId>r.cursor);
  const page=start<0?[]:books.slice(start,start+30);
  return {collections:["owned"],books:page,nextCursor:start>=0&&start+30<books.length?page.at(-1).sharedRecordId:null};
 };
 const session=context.sharedSearch({uid:id},read,()=>now);
 return {session,requests,renew:()=>{now+=91000},change:(bs,rm=[],forceReset=false)=>{head+="x";at+=10;changes=bs;removed=rm;reset=forceReset},deny:()=>{denied=true},fail:(cursor,code)=>{fail={cursor,code}},recover:()=>{fail=null},books,viewCount:()=>requests.filter(r=>r.action==="view"&&r.after===undefined).length,deltaCount:()=>requests.filter(r=>r.after!==undefined).length};
};
(async()=>{
 const t=setup(),s=t.session,data={books:[]};
 let page=await s.browse(data,signal);
 assert.equal(page.rows.length,60);assert.equal(t.viewCount(),2);assert(page.hasMore);
 await s.browse(data,signal);assert.equal(t.viewCount(),2,"ordinary navigation does not query again");
 for(let n=0;n<16&&page.hasMore;n++)page=await s.browse(data,signal,false,true);
 assert.equal(page.rows.length,990);assert.equal(t.viewCount(),33);assert(!page.hasMore);
 t.renew();page=await s.browse(data,signal,false,false,"",true);assert.equal(page.rows.length,990);assert.equal(t.viewCount(),33,"unchanged version renews permission without reloading");
 const changed={...t.books[7],title:"Updated cover/title"};t.change([changed],[t.books[8].sharedSyncKey]);t.renew();
 page=await s.browse(data,signal,false,false,"",true);assert.equal(t.deltaCount(),1);assert.equal(t.viewCount(),33);assert.equal(page.rows.length,989);
 assert(page.rows.some(b=>b.title==="Updated cover/title"));assert(!page.rows.some(b=>b.sharedRecordId==="0008"));
 t.change([],[],true);t.renew();page=await s.browse(data,signal,false,false,"",true);assert.equal(page.rows.length,60);assert.equal(t.viewCount(),35);
 t.deny();t.renew();page=await s.browse(data,signal,false,false,"",true);assert.equal(page.rows.length,0);s.clear();
 const transient=setup();transient.fail("0029");page=await transient.session.browse(data,signal);assert.equal(page.rows.length,30);assert(page.hasMore&&page.incomplete);
 transient.recover();page=await transient.session.browse(data,signal,false,true);assert.equal(page.rows.length,90);transient.session.clear();
 const unauthorized=setup();unauthorized.fail("0029","SHARED_ACCESS");page=await unauthorized.session.browse(data,signal);assert.equal(page.rows.length,0);assert(page.incomplete);unauthorized.session.clear();
 let pageReads=0,deltaRequests=0;
 for(let i=0;i<8;i++){
  const x=setup(hash("guest"+i));await x.session.browse(data,signal);
  x.change([{...x.books[0],title:"Changed"}]);x.renew();await x.session.browse(data,signal,false,false,"",true);
  pageReads+=x.viewCount();deltaRequests+=x.deltaCount();x.session.clear();
 }
 assert.deepEqual([pageReads,deltaRequests],[16,8]);
 console.log("PASS 990 books: 60 initial rows, all 990 accessible with continued paging, no full reload on unchanged grant, one delta for changed record; revoked and invalid grants hidden, transient failures retain only authorized pages. Eight recipients: 16 initial page requests, eight delta requests.");
})().catch(e=>{console.error(e);process.exitCode=1});
