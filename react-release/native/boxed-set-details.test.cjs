"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),React=require("react"),renderer=require("react-test-renderer"),{transformSync}=require("esbuild");
global.IS_REACT_ACT_ENVIRONMENT=true;
const {act}=renderer;
function load(file,mocks){
  const code=transformSync(fs.readFileSync(path.join(__dirname,file),"utf8"),{loader:"jsx",format:"cjs"}).code,mod={exports:{}};
  new Function("require","module","exports",code)(name=>{assert(Object.hasOwn(mocks,name),"Unexpected import "+name);return mocks[name]},mod,mod.exports);return mod.exports;
}
const books=[
  {id:"a",title:"Updated first title",author:"Author A",isbn:"9780553535945",format:"Hardcover",status:"Finished",owned:true,pages:432},
  {id:"b",title:"Second book",author:"Author B",format:"Audiobook",status:"Reading",durationMinutes:61,asin:"B08V8877BY",wishlist:true},
  {id:"c",title:"Borrowed book",owned:true,borrowed:true}
];
const box={id:"box",kind:"box",name:"A boxed set",author:"An Author",isbn:"9780553535945",contentsConfirmed:true,members:[
  {id:"m1",bookId:"a",title:"Old first title",author:"Old author",volume:"1"},
  {id:"m2",bookId:"b",title:"Second"},
  {id:"m3",bookId:"gone",title:"Missing book",author:"Missing author",isbn:"9780553535945",volume:"3"},
  {id:"m4",bookId:"c",title:"Borrowed"}
]};
const series={id:"series",kind:"series",name:"A series",members:[{bookId:"a"}]};
const data={books,settings:{seriesSets:[box,series]}},seed=JSON.stringify(data);
const theme={ink:"#fff",positive:"#0a0",negative:"#f00",line:"#444"};
const calls=[];
let ctx={route:{id:"box"},data,t:theme,open:(...args)=>calls.push(args)};
const ui={Body:"Body",Card:"Card",Label:"Label",Button:"Button",Cover:"Cover",useApp:()=>ctx,row:{flexDirection:"row"},fill:{flex:1}};
const core={media:b=>b.format==="Audiobook"?"audio":"physical",durationText:v=>v+" minutes",validISBN:()=>true,cleanISBN:v=>v,normISBN:v=>v};
const rules=load("rules.js",{"../port/core":core,"../port/asin":{validASIN:()=>true}});
const {BoxedSetDetails,setsForBook,setDetailRoute,memberRows}=load("BoxedSetDetails.jsx",{"react":React,"react-native":{View:"View",Pressable:"Pressable"},"./ui":ui,"./DetailField":{DetailField:"DetailField",DetailValue:"DetailValue"},"./ISBNLine":{ISBNLine:"ISBNLine",ASINLine:"ASINLine"},"./rules":rules,"../port/core":core});
(async()=>{
 assert.deepEqual(setsForBook(data.settings,books[0]).map(s=>s.id),["box","series"]);
 assert.deepEqual(setsForBook(data.settings,{id:"legacy",boxedSet:" A BOXED SET "}).map(s=>s.id),["box"]);
 assert.deepEqual(setsForBook({seriesSets:[box,{...box,id:"box2"}]},{id:"legacy",boxedSet:box.name}),[]);
 assert.deepEqual(setsForBook(data.settings,{id:"other",boxedSet:"Unknown"}),[]);
 assert.equal(setDetailRoute(box),"Boxed Set Details");assert.equal(setDetailRoute(series),"Series / Boxed Set");
 assert.equal(setDetailRoute({isbn:"legacy"}),"Boxed Set Details");
 const rows=memberRows(box,books);
 assert.deepEqual(rows.map(m=>m.status),["Owned","Wishlist","Missing","Borrowed"]);
 assert.equal(rows[0].title,"Updated first title");assert.equal(rows[0].author,"Author A");assert.equal(rows[0].volume,"1");
 assert.equal(rows[2].title,"Missing book");assert.equal(rows[2].author,"Missing author");assert.equal(rows[2].book,undefined);
 let tree;
 const render=async()=>await act(async()=>{tree=renderer.create(React.createElement(BoxedSetDetails))});
 await render();
 const labels=tree.root.findAllByType("Label").map(n=>n.props.children);
 for(const label of [box.name,"Books in This Set","Updated first title","Second book","Missing book","Borrowed book","Owned","Wishlist","Missing","Borrowed"])assert(labels.includes(label),label);
 assert(tree.root.findAllByType("DetailValue").some(n=>n.props.value==="1 of 4"));
 assert(tree.root.findAllByType("DetailValue").some(n=>n.props.value===432));
 assert(tree.root.findAllByType("DetailValue").some(n=>n.props.value==="61 minutes"));
 assert(!tree.root.findAllByType("TextInput").length);
 // Body's action slot is passed as a prop in this isolated UI fixture.
 const action=tree.root.findByType("Body").props.actions;
 assert.equal(action.props.children,"Edit Boxed Set");action.props.onPress();
 assert.deepEqual(calls.pop(),["Edit Boxed Set",{id:"box",fromBoxedSetDetails:true}]);
 const members=tree.root.findAllByProps({testID:"boxed-member-open"});
 assert.equal(members.length,3);members[1].props.onPress();
 assert.deepEqual(calls.pop(),["Book Details",{id:"b"}]);
 assert.equal(JSON.stringify(data),seed,"view and navigation do not modify data");
 await act(async()=>tree.unmount());
 ctx={...ctx,startupPending:true};await render();
 assert(!tree.root.findByType("Body").props.actions);assert.equal(tree.root.findAllByProps({testID:"boxed-member-open"}).length,3);
 await act(async()=>tree.unmount());
 ctx={...ctx,route:{id:"series"}};await render();
 assert.equal(tree.root.findAllByProps({testID:"boxed-member-open"}).length,0);
 assert(tree.root.findAllByType("Label").some(n=>n.props.children==="Boxed set no longer available."));
 await act(async()=>tree.unmount());
 const source=name=>fs.readFileSync(path.join(__dirname,name),"utf8");
 assert(source("App.jsx").includes('"Boxed Set Details": BoxedSetDetails'));
 assert(source("App.jsx").includes('"Edit Boxed Set": SetEditor'));
 // This compatible release deliberately retains Build 098's live-verified access path.
 assert(!source("App.jsx").includes("readPreviewLease"),"No unvalidated cached-authorization path in the compatible build");
 const openSource=source("App.jsx").split("function open(name, params = {}) {")[1].split("function replaceScan")[0];
 assert(openSource.includes("readOnly &&")&&openSource.includes("limited &&"),"Existing limited and retained-access route restrictions must remain");
 assert(!openSource.includes('"Boxed Set Details"'),"Do not add the boxed-set editor/viewer to either limited-mode route allowlist");
 assert(source("Books.jsx").includes('open(setDetailRoute(s), { id: s.id })'));
 assert(source("Books.jsx").includes('open(setDetailRoute(set),{id:set.id})'));
 assert(source("Add.jsx").includes('if (box) return open("Boxed Set Details", {id:box.id})'));
 assert(source("Add.jsx").includes('back(true, route.fromBoxedSetDetails ? 2 : 1)'));
 assert(source("Manage.jsx").includes('R.setKind(s)==="box"?"Edit Boxed Set":"Series / Boxed Set"'));
 for(const file of ["App.jsx","Books.jsx","Add.jsx","Manage.jsx","BoxedSetDetails.jsx"])transformSync(source(file),{loader:"jsx",format:"cjs"});
 console.log("PASS boxed set read-only view, current member details, missing/wishlist/borrowed states, explicit edit and member navigation, local cached display, legacy ambiguity, route separation");
})().catch(e=>{console.error(e);process.exitCode=1});
