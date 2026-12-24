const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),{SourceTextModule}=require("node:vm");
const modules=new Map();
function moduleAt(file){
 if(!modules.has(file))modules.set(file,new SourceTextModule(fs.readFileSync(file,"utf8"),{identifier:file}));
 return modules.get(file);
}
(async()=>{
 const m=moduleAt(path.join(__dirname,"missingCoverRecovery.js"));
 await m.link((name,parent)=>moduleAt(path.resolve(path.dirname(parent.identifier),name+".js")));await m.evaluate();
 const {coverNeedsReview,recoverableCover,reviewBatch,validProposal,approvedCoverChange,retainedFoundCover,foundCoverApprovalPending,retainedCoverApprovalPending,coverPolicyKnown,coverAttentionRows,decodedRetainedCover,mergeCurrentCoverChoices,approveRetainedFoundCover,mergeAppliedCoverDraft}=m.namespace;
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
 assert.deepEqual(saved,{...b,cover:url,coverZoom:1,coverX:50,coverY:50,openLibraryCoverApprovedUrl:url});assert.equal(b.cover,"");
 for(const patch of [{cover:"data:image/jpeg;base64,new"},{isbn:"9780439023481"},{title:"Changed"},{author:"Other"},{format:"Hardcover"},{edition:"Revised"},{publisher:"Changed"},{published:"2026"},{catalogCoverApproved:true},{sourceId:"shared"}]){
  const changed={...b,...patch};assert.equal(approvedCoverChange(changed,b,choice,flags),changed);
 }
 assert.equal(approvedCoverChange(b,b,choice,{...flags,openLibraryCoverDisplay:false}),b);
 const withNotes={...b,notes:"New notes"};assert.equal(approvedCoverChange(withNotes,b,alternate,flags).notes,"New notes");
 assert.equal(approvedCoverChange(previous,previous,choice,{...flags,googleArt:true}),previous);
 // Regression: it is possible to decode a retained cover but find no
 // ISBN alternatives (or have no ISBN at all). The decoded cover is
 // available immediately without probing an ISBN endpoint again.
 const retained={...b,cover:"https://covers.openlibrary.org/b/id/123-M.jpg",coverZoom:2,notes:"Keep notes",coverX:60};
 const canonical="https://covers.openlibrary.org/b/id/123-L.jpg?default=false";
 const proof={original:{...retained},url:canonical,width:180,height:270};
 assert.equal(retainedFoundCover(retained,retained),canonical);
 assert(foundCoverApprovalPending(retained,flags));
 assert.deepEqual(decodedRetainedCover(retained,retained,proof),{url:canonical,width:180,height:270,current:true});
 assert.deepEqual(mergeCurrentCoverChoices(decodedRetainedCover(retained,retained,proof),[]),[{url:canonical,width:180,height:270,current:true}]);
 assert.equal(mergeCurrentCoverChoices(decodedRetainedCover(retained,retained,proof),[choice,{...choice,url:canonical}]).length,2);
 assert.equal(mergeCurrentCoverChoices(decodedRetainedCover(retained,retained,proof),[choice,{...choice,url:canonical}])[0].current,true);
 assert.equal(approveRetainedFoundCover(retained,retained,null,flags),retained);
 for(const invalid of [{...proof,width:1},{...proof,height:0},{...proof,width:100000,height:100000},{...proof,url},{...proof,original:{...retained,title:"Other"}}])
  assert.equal(approveRetainedFoundCover(retained,retained,invalid,flags),retained);
 assert.equal(approveRetainedFoundCover(retained,retained,proof,{...flags,openLibraryCoverDisplay:false}),retained);
 const approved=approveRetainedFoundCover(retained,retained,proof,flags);
 assert.deepEqual(approved,{...retained,cover:canonical,openLibraryCoverApprovedUrl:canonical});
 assert.equal(retained.cover,"https://covers.openlibrary.org/b/id/123-M.jpg");
 assert(!foundCoverApprovalPending(approved,flags));
 assert.equal(approveRetainedFoundCover(approved,approved,{...proof,original:approved},flags),approved);
 const current={...retained,notes:"Concurrent notes"};
 assert.equal(approveRetainedFoundCover(current,retained,proof,flags).notes,"Concurrent notes");
 for(const patch of [{cover:"data:image/jpeg;base64,private"},{isbn:"9780439023481"},{format:"Hardcover"},{edition:"New"},{sourceId:"shared"},{catalogCoverApproved:true}]){
  const changed={...retained,...patch};
  assert.equal(approveRetainedFoundCover(changed,retained,proof,flags),changed);
 }
 const noIsbn={...retained,isbn:"",noISBN:true};
 assert.equal(retainedFoundCover(noIsbn,noIsbn),canonical);
 assert.equal(approveRetainedFoundCover(noIsbn,noIsbn,{...proof,original:noIsbn},flags).cover,canonical);
 assert.equal(retainedFoundCover({...retained,cover:"https://covers.openlibrary.org/b/isbn/9780439023481-L.jpg?default=false"}),"");
 assert.equal(retainedFoundCover({...retained,demo:true}),"");
 // A 991-book collection previously showed 990/991 before fetching policy,
 // then hundreds in the list. One shared row set must drive both.
 const large=[{...b,id:"blank"},...Array.from({length:400},(_,i)=>({...retained,id:"ol"+i})),...Array.from({length:590},(_,i)=>({...b,id:"personal"+i,cover:"data:image/jpeg;base64,personal"}))];
 assert.equal(large.length,991);
 assert.equal(coverAttentionRows(large,[large[0]],null).length,401);
 assert.equal(coverAttentionRows(large,[large[0]],flags).length,401);
 const approvedRow=approveRetainedFoundCover(large[1],large[1],{...proof,original:large[1]},flags);
 const appliedRows=[large[0],approvedRow,...large.slice(2)];
 assert.equal(coverAttentionRows(appliedRows,[large[0]],flags).length,400);
 const held={...b,id:"held",cover:"https://books.google.com/books/content?id=old"};
 assert.equal(coverAttentionRows([...large,held],[large[0]],flags).length,402);
 assert(!coverPolicyKnown(null));assert(coverPolicyKnown(flags));assert(retainedCoverApprovalPending(retained));
 const draft={...retained,notes:"Unsaved edit"};
 assert.deepEqual(mergeAppliedCoverDraft(draft,retained,approved),{...draft,cover:canonical,openLibraryCoverApprovedUrl:canonical});
 const changedDraft={...draft,cover:"data:image/jpeg;base64,new"};
 assert.equal(mergeAppliedCoverDraft(changedDraft,retained,approved),changedDraft);
 console.log("PASS missing-cover review eligibility, retained decoded cover approval without new lookup, bounded batches, quality, explicit per-book change, stale metadata and personal cover protection");
})().catch(e=>{console.error(e);process.exitCode=1});
