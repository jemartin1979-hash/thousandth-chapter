const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),{SourceTextModule}=require("node:vm");
const modules=new Map();
function moduleAt(file){
 if(!modules.has(file))modules.set(file,new SourceTextModule(fs.readFileSync(file,"utf8"),{identifier:file}));
 return modules.get(file);
}
(async()=>{
 const m=moduleAt(path.join(__dirname,"missingCoverRecovery.js"));
 await m.link((name,parent)=>moduleAt(path.resolve(path.dirname(parent.identifier),name+".js")));await m.evaluate();
 const {coverNeedsReview,recoverableCover,reviewBatch,validProposal,approvedCoverChange}=m.namespace;
 const flags={openLibraryCoverDisplay:true,openArt:false,googleArt:false,publisherArt:false,otherArt:false};
 const b={id:"b",isbn:"0306406152",title:"Example",author:"Writer",format:"Paperback",cover:"",notes:"Original notes",coverZoom:2};
 const url="https://covers.openlibrary.org/b/isbn/9780306406157-L.jpg?default=false",choice={url,width:500,height:750};
 assert(coverNeedsReview(b,flags));assert(recoverableCover(b,flags));assert(validProposal(b,choice));
 for(const cover of ["data:image/jpeg;base64,personal","file:///personal.jpg","https://example.com/my-photo.jpg",url]){
  assert(!coverNeedsReview({...b,cover},flags));assert(!recoverableCover({...b,cover},flags));
 }
 const previous={...b,cover:"https://books.google.com/books/content?id=old"};
 assert(coverNeedsReview(previous,flags));assert(!coverNeedsReview(previous,null));assert(!coverNeedsReview(previous,{...flags,googleArt:true}));
 assert(!coverNeedsReview({...b,demo:true},flags));
 for(const patch of [{sourceId:"linked"},{catalogCoverApproved:true},{noISBN:true},{isbn:"bad"},{id:""}])assert(!recoverableCover({...b,...patch},flags));
 const rows=Array.from({length:13},(_,i)=>({...b,id:String(i)}));
 assert.deepEqual(reviewBatch(rows,flags,new Set(["0","2"])).map(r=>r.id),["1","3","4","5","6","7","8","9"]);
 for(const invalid of [{...choice,width:1},{...choice,url:url.replace("9780306406157","9780439023481")},{...choice,url:url.replace("-L","-M")},{...choice,url:url.replace("covers.openlibrary.org","fake.example")},{...choice,url:url+"#x"}])assert(!validProposal(b,invalid));
 const alternate={url:"https://covers.openlibrary.org/b/id/123-L.jpg?default=false",width:600,height:900};
 assert(validProposal(b,alternate));
 const saved=approvedCoverChange(b,b,choice,flags);
 assert.deepEqual(saved,{...b,cover:url,coverZoom:1,coverX:50,coverY:50});assert.equal(b.cover,"");
 for(const patch of [{cover:"data:image/jpeg;base64,new"},{isbn:"9780439023481"},{title:"Changed"},{author:"Other"},{format:"Hardcover"},{edition:"Revised"},{publisher:"Changed"},{published:"2026"},{catalogCoverApproved:true},{sourceId:"shared"}]){
  const changed={...b,...patch};assert.equal(approvedCoverChange(changed,b,choice,flags),changed);
 }
 assert.equal(approvedCoverChange(b,b,choice,{...flags,openLibraryCoverDisplay:false}),b);
 const withNotes={...b,notes:"New notes"};assert.equal(approvedCoverChange(withNotes,b,alternate,flags).notes,"New notes");
 assert.equal(approvedCoverChange(previous,previous,choice,{...flags,googleArt:true}),previous);
 console.log("PASS missing-cover review eligibility, held-source detection, bounded batches, quality, explicit per-book change, stale metadata and personal cover protection");
})().catch(e=>{console.error(e);process.exitCode=1});
