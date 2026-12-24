"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),React=require("react"),renderer=require("react-test-renderer"),{transformSync}=require("esbuild");
global.IS_REACT_ACT_ENVIRONMENT=true;
const {act}=renderer;
function load(file,mocks={}){
 const code=transformSync(fs.readFileSync(path.join(__dirname,file),"utf8"),{loader:"jsx",format:"cjs"}).code,mod={exports:{}};
 new Function("require","module","exports",code)(name=>{assert(Object.hasOwn(mocks,name),"Unexpected import "+name);return mocks[name]},mod,mod.exports);
 return mod.exports;
}
const core=load("../port/core.js"),pp=load("providerPolicy.js"),ol=load("openLibraryCovers.js",{"../port/core":core,"./providerPolicy":pp});
const recovery=load("missingCoverRecovery.js",{"./providerPolicy":pp,"./openLibraryCovers":ol});
const url="https://covers.openlibrary.org/b/id/8503012-L.jpg?default=false";
const book={id:"one",title:"Test",author:"Writer",isbn:"9780306406157",cover:"https://covers.openlibrary.org/b/id/8503012-M.jpg",notes:"keep",coverZoom:1.3};
let flags={openLibraryCoverDisplay:true,openArt:false},books=[book],writes=0,searches=0,alternatives,applies=0,drafts=0,crops=0,readOnly=false,tree;
const save=async fn=>{const d={books:[...books]};try{fn(d);books=d.books;writes++;return true}catch{return false}};
const ui={View:"View",Label:"Label",Button:"Button",Cover:"Cover",row:{},fill:{},useApp:()=>({data:{books},t:{ink:"#222",green:"#629",line:"#aaa"},save,readOnly})};
const rn={View:"View",Image:"Image",Pressable:"Pressable",Text:"Text",Alert:{alert:()=>{}},Linking:{openURL:async()=>true},useWindowDimensions:()=>({width:400,height:800})};
const policy={...pp,policy:async()=>flags,allowedCover:async()=>true,visibleCover:()=>true};
const photos=load("Photos.jsx",{"react":React,"react-native":rn,"../port/userError":{userError:()=>""},"./choosePhoto":{choosePhoto:async()=>null},"./ui":ui,"./rules":{hasBookCover:b=>!!b.cover},"./Popup":{Popup:({children,actions})=>React.createElement("Popup",null,children,actions)},"./openLibraryCoverService":{openLibraryCovers:{findChoices:async()=>{searches++;return alternatives||[]}}},"./openLibraryCovers":ol,"./missingCoverRecovery":recovery,"./providerPolicy":policy,"./catalogArt":{findOnlineArt:async()=>{throw Error("Unexpected second search")},applyArt:b=>b,hasCoverSearchIdentity:()=>true},"../port/core":core,"./catalog":{catalogImageChoices:new Map(),imageChoices:()=>[],catalogCoverFromProvider:()=>true}});
const found=load("FoundCoverApproval.jsx",{"react":React,"react-native":rn,"./ui":ui,"./Photos":photos,"./providerPolicy":policy,"./missingCoverRecovery":recovery});
function Harness({book}){
 const proof=found.useLoadedFoundCover(book),approval=found.useFoundCoverApproval({book,saved:book,loaded:proof.loaded});
 return React.createElement(React.Fragment,null,React.createElement("Cover",{onImageLoad:proof.onImageLoad,onImageError:proof.onImageError}),React.createElement(found.ApplyFoundCoverButton,{approval}));
}
const buttons=label=>tree.root.findAllByType("Button").filter(x=>x.props.children===label);
async function render(el){await act(async()=>{if(tree)tree.update(el);else tree=renderer.create(el);});}
async function unmount(){await act(async()=>tree.unmount());tree=null;}
async function decode(w,h){await act(async()=>tree.root.findByType("Cover").props.onImageLoad({nativeEvent:{source:{width:w,height:h}}},url));}
async function click(label){const b=buttons(label)[0];assert(b,"Missing "+label);assert(!b.props.disabled,"Disabled "+label);await act(async()=>b.props.onPress());}
(async()=>{
 await render(React.createElement(Harness,{book}));
 assert.equal(buttons("Apply Found Cover").length,0);
 await decode(1,1);assert.equal(buttons("Apply Found Cover").length,0);
 await decode(331,500);assert.equal(buttons("Apply Found Cover").length,1);assert.equal(writes,0);
 flags={openLibraryCoverDisplay:false,openArt:false};await click("Apply Found Cover");assert.equal(writes,0);
 flags={openLibraryCoverDisplay:true,openArt:false};readOnly=true;await render(React.createElement(Harness,{book}));assert(buttons("Apply Found Cover")[0].props.disabled);
 readOnly=false;await render(React.createElement(Harness,{book}));
 books=[{...book,cover:"file:///personal.jpg"}];await click("Apply Found Cover");assert.equal(writes,0);
 books=[book];await click("Apply Found Cover");assert.equal(writes,1);
 assert.deepEqual(books[0],{...book,cover:url,openLibraryCoverApprovedUrl:url});
 await render(React.createElement(Harness,{book:books[0]}));assert.equal(buttons("Apply Found Cover").length,0);await unmount();
 // The same approval component is actually present in the Missing Covers row.
 books=[book];await render(React.createElement(found.FoundCoverReviewRow,{book,edit:()=>{}}));
 await decode(331,500);await click("Apply Found Cover");assert.equal(writes,2);await unmount();
 // Sequential cover approvals on a large retained library. Keep each book's
 // own keyed row/remount, explicit image proof, and independent save.
 books=Array.from({length:991},(_,i)=>({...book,id:"repeat-"+i,notes:"Keep "+i}));
 const startWrites=writes;
 for(let i=0;i<30;i++){
  const pending=books[i];
  await render(React.createElement(found.FoundCoverReviewRow,{key:pending.id,book:pending,edit:()=>{}}));
  assert.equal(buttons("Apply Found Cover").length,0,"Never use another row's decode proof");
  await decode(331,500);
  await click("Apply Found Cover");
  assert.equal(books[i].openLibraryCoverApprovedUrl,url);
  assert.equal(books[i].notes,"Keep "+i);
  assert.equal(writes,startWrites+i+1);
 }
 assert.equal(books[30].openLibraryCoverApprovedUrl,undefined);
 await unmount();

 // Already decoded exact reference is available before alternatives return.
 books=[book];const proof={original:book,url,width:331,height:500};
 let release;alternatives=new Promise(r=>release=r);let searching;
 await render(React.createElement(photos.CoverLookup,{book,set:()=>drafts++,loadedFoundCover:proof,foundApproval:{available:true,canApply:true,apply:async()=>{applies++;return true}}}));
 await act(async()=>{searching=buttons("Choose Cover")[0].props.onPress();await Promise.resolve();await Promise.resolve();});
 assert(tree.root.findByType("Popup"));assert.equal(searches,1);
 const current=()=>tree.root.findAllByType("Pressable").find(x=>x.props.accessibilityLabel==="Current cover for Test");
 assert(current(),"Current decoded image must be available without a new search result");
 await act(async()=>{release([]);await searching;});
 assert(current(),"Empty new search must retain existing choice");await act(async()=>current().props.onPress());
 assert.equal(applies,1);assert.equal(drafts,0);await unmount();
 // Do not open a local image manipulation flow for linked provider artwork.
 await render(React.createElement(photos.PhotoButtons,{book,show:()=>crops++,patch:()=>{}}));
 assert(buttons("Adjust Crop")[0].props.disabled);await act(async()=>buttons("Adjust Crop")[0].props.onPress());assert.equal(crops,0);
 await render(React.createElement(photos.PhotoButtons,{book:{...book,cover:"file:///personal.jpg"},show:()=>crops++,patch:()=>{}}));
 await click("Adjust Crop");assert.equal(crops,1);
 await render(React.createElement(photos.PhotoButtons,{signature:true,book:{...book,signaturePhoto:"file:///signature.jpg"},show:()=>crops++,patch:()=>{}}));
 await click("Adjust Crop");assert.equal(crops,2);await unmount();
 console.log("PASS actual decoded retained cover approval, stale/revoked/read-only protection, direct review row, empty alternate search, and remote crop guard");
})().catch(e=>{console.error(e);process.exitCode=1});
