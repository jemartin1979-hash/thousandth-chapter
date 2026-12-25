"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const source=(file)=>new vm.SourceTextModule(fs.readFileSync(path.join(__dirname,file),"utf8"),{identifier:file});
const stub=(exports)=>new vm.SyntheticModule(Object.keys(exports),function(){for(const [key,value] of Object.entries(exports))this.setExport(key,value)});
(async()=>{
 const core=source("../port/core.js"),asin=stub(require("../port/asin.js")),rules=source("rules.js"),health=source("health.js"),model=source("model.js");
 const modules={ "../port/core":core,"../port/asin":asin,"./rules":rules,"./missingCoverRecovery":source("missingCoverRecovery.js"),"./openLibraryCovers":source("openLibraryCovers.js"),"./providerPolicy":source("providerPolicy.js"),"./reviews":stub({metadataQueue:()=>({list:[]})}),"./boxSearch":stub({matchingBoxedSets:()=>[]}),"./shelfRules":stub({shelfLayoutState:()=>[]}),"./records":stub({replacementEvidence:()=>false,recordInsuranceValuation:()=>{}})};
 const link=specifier=>{assert(Object.hasOwn(modules,specifier),specifier);return modules[specifier]};
 await health.link(link);await health.evaluate();await model.link(link);await model.evaluate();
 const {clearSignatureDetails,applyOwnership}=rules.namespace;
 const {updateBook}=model.namespace;
 const base={id:"paper",title:"Unsigned book",format:"Paperback",owned:true,author:"Author",status:"Not started"};
 const data={books:[base,{...base,id:"false",signed:false,firstEdition:false,arc:false,tbr:false,wishlist:false},{...base,id:"null",signed:null,firstEdition:null,arc:null,tbr:null,wishlist:null},{...base,id:"signed",signed:true},{...base,id:"invalid",signed:"yes"},{...base,id:"ebook",format:"Kindle eBook"},{...base,id:"unknownOwnership",owned:undefined}],settings:{}};
 const before=structuredClone(data);
 const fields=health.namespace.health(data).fields;
 const field=k=>fields.find(f=>f.k===k);
 assert.deepEqual(field("signed").missing.map(b=>b.id),["invalid"]);
 assert.equal(field("signed").total,5);
 for(const k of ["firstEdition","arc","tbr","wishlist"])assert.equal(field(k).missing.length,0,k);
 assert.deepEqual(field("owned").missing.map(b=>b.id),["unknownOwnership"]);
 for(const k of ["signatureType","signedBy","signedDate","signingEvent","signatureNotes","signaturePhoto"]){
  assert.equal(field(k).total,1,k);
  assert.deepEqual(field(k).missing.map(b=>b.id),["signed"],k);
 }
 assert.deepEqual(data,before,"health audit never modifies books");
 // The real new cover audit must coexist with signature and other health rules.
 const photo={...base,id:"personal",cover:"data:image/jpeg;base64,AA=="},held={...base,id:"held",cover:"https://books.google.com/books/content?id=old"};
 const coverData={books:[photo,held],settings:{}};
 const coverField=policy=>health.namespace.health(coverData,policy).fields.find(f=>f.k==="cover");
 assert.equal(coverField().missing.length,0);
 assert.deepEqual(coverField({openLibraryCoverDisplay:true,googleArt:false}).missing.map(b=>b.id),["held"]);
 assert.equal(coverField({openLibraryCoverDisplay:true,googleArt:true}).missing.length,0);
 assert.equal(photo.cover,"data:image/jpeg;base64,AA==");
 const signatures={signatureType:"Personally signed",signedBy:"Test author",signedDate:"2026-01-01",signingEvent:"Book fair",signatureNotes:"For the reader",signaturePhoto:"data:image/jpeg;base64,AA=="};
 const previous={...base,signed:true,...signatures,cover:"cover",notes:"keep notes",firstEdition:true,arc:true};
 const draft={...previous,signed:false};
 clearSignatureDetails(draft);
 for(const k in signatures){assert(!Object.hasOwn(draft,k),k);assert.equal(previous[k],signatures[k],k)}
 // Turning it on again before saving must not restore stale signature fields.
 const enabled={...draft,signed:true};for(const k in signatures)assert(!Object.hasOwn(enabled,k));
 const collection={books:[previous],settings:{}};
 updateBook(collection,{...previous,signed:false},previous);
 const saved=collection.books[0];assert.equal(saved.signed,false);
 for(const k in signatures)assert(!Object.hasOwn(saved,k),k+" removed on save");
 for(const k of ["cover","notes","firstEdition","arc"])assert.equal(saved[k],previous[k]);
 assert.equal(health.namespace.health(collection).fields.find(f=>f.k==="signed").missing.length,0);
 assert.equal(health.namespace.health(collection).fields.find(f=>f.k==="signaturePhoto").total,0);
 // Actual cloud write planner must produce field deletions rather than merely hiding data.
 const mod={exports:{}},offline=()=>{throw Error("Unexpected cloud access")};
 const deps={"./firebaseTransport":{firebaseFetch:offline},"./review":{readCloudSnapshot:offline,fields:offline},"./deadline":{deadline:offline},"./startupCache":{cachedLibrary:offline},"./startupResponsiveness":require("../port/startupResponsiveness"),"./snapshotStorage":require("../port/snapshotStorage"),"./launchIndex":require("../port/launchIndex"),buffer:require("buffer")};
 new Function("require","module","exports",fs.readFileSync(path.join(__dirname,"../port/liveLibrary.js"),"utf8"))(k=>{assert(Object.hasOwn(deps,k),k);return deps[k]},mod,mod.exports);
 const {planWrites,rootFor,applyReceipt}=mod.exports,docPath=rootFor("fixture")+"/books/"+previous.id;
 const encoded=Object.fromEntries(Object.entries(previous).map(([k,v])=>[k,typeof v==="boolean"?{booleanValue:v}:{stringValue:v}]));
 const docs=new Map([[docPath,{name:docPath,updateTime:"2026-12-18T00:00:00Z",fields:encoded}]]);
 const writes=planWrites("fixture",{books:[previous],settings:{}},collection,docs);
 assert.equal(writes.length,1);
 assert.deepEqual(new Set(writes[0].updateMask.fieldPaths),new Set(["signed",...Object.keys(signatures)]));
 assert.deepEqual(writes[0].update.fields,{signed:{booleanValue:false}});
 applyReceipt(docs,writes,[{updateTime:"2026-12-18T00:01:00Z"}]);
 for(const k in signatures)assert(!Object.hasOwn(docs.get(docPath).fields,k),k+" removed on cloud receipt");
 assert.deepEqual(docs.get(docPath).fields.cover,encoded.cover);
 // A still-signed copy retains all details, and unrelated ownership changes still preserve dormant data.
 assert.equal(applyOwnership({...previous},previous).signaturePhoto,signatures.signaturePhoto);
 const dormant=applyOwnership({...previous,owned:false},previous);
 for(const k in signatures)assert.equal(dormant[k],signatures[k]);
 assert.equal(applyOwnership({...previous,signed:false},previous).signed,false);
 const turnedOffThenUnowned=applyOwnership({...previous,signed:false,owned:false},previous);
 assert.equal(turnedOffThenUnowned.signed,false);
 for(const k in signatures)assert(!Object.hasOwn(turnedOffThenUnowned,k));
 const untouched={books:[base],settings:{}};
 updateBook(untouched,{...base},base);
 assert.equal(untouched.books[0].signed,false,"untouched OFF switch is saved as explicit false");
 assert(!Object.hasOwn(base,"signed"),"original record is not mutated");
 const legacy=applyOwnership({...previous,signed:undefined},previous);
 assert.equal(legacy.signed,false);
 for(const k in signatures)assert(!Object.hasOwn(legacy,k));
 console.log("PASS signed and optional flags match OFF defaults; signature fields apply only to signed copies; saved unsigned edits remove all six signature fields without touching other data.");
})().catch(error=>{console.error(error);process.exitCode=1});
