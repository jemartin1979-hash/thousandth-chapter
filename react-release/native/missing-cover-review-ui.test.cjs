"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),React=require("react"),renderer=require("react-test-renderer"),{transformSync}=require("esbuild");
global.IS_REACT_ACT_ENVIRONMENT=true;
const {act}=renderer;
const flags={openLibraryCoverDisplay:true,openArt:false};
const hit={url:"https://covers.openlibrary.org/b/id/123-L.jpg?default=false",width:500,height:750},alt={...hit,url:"https://covers.openlibrary.org/b/id/124-L.jpg?default=false"};
const b={id:"one",isbn:"9780306406157",title:"Example",author:"Writer",cover:""},b2={...b,id:"two",title:"Second"};
let books=[b,b2],reads=0,writes=0,probes=0,alternatives=0,delayed=null,tree,opened=[],online=true;
function load(file,mocks){
 const code=transformSync(fs.readFileSync(path.join(__dirname,file),"utf8"),{loader:"jsx",format:"cjs"}).code,mod={exports:{}};
 new Function("require","module","exports",code)(name=>{assert(Object.hasOwn(mocks,name),"Unexpected import "+name);return mocks[name]},mod,mod.exports);
 return mod.exports;
}
const recoverable=(b,f)=>!!b&&!b.cover;
const valid=(_b,c)=>!!c?.url;
const approval=(current,original,choice,f)=>f.openLibraryCoverDisplay&&current.cover===original.cover&&current.title===original.title?{...current,cover:choice.url}:current;
const {MissingCoverReview}=load("MissingCoverReview.jsx",{
 "react":React,"react-native":{View:"View",Image:"Image",Pressable:"Pressable",FlatList:({data,keyExtractor,renderItem,ListEmptyComponent,...props})=>React.createElement("FlatList",props,data.length?data.map(item=>React.createElement(React.Fragment,{key:keyExtractor(item)},renderItem({item}))):ListEmptyComponent)},
 "./ui":{Label:"Label",Button:"Button",BookRow:"BookRow",row:{},fill:{},useApp:()=>({t:{line:"#aaa",green:"#629",ink:"#222"},save:async change=>{writes++;const d={books:[...books]};try{change(d);books=d.books;return true}catch{return false}},open:(...args)=>opened.push(args)})},
 "./Photos":{CoverSourceLink:"CoverSourceLink"},
 "./providerPolicy":{policy:async()=>{reads++;return {...flags,openLibraryCoverDisplay:online}},coverAllowed:()=>true,coverKey:()=>"openArt"},
 "./openLibraryCoverService":{openLibraryCovers:{findDefault:async()=>{probes++;return delayed?await delayed:hit},findChoices:async()=>{alternatives++;return [alt]}}},
 "./FoundCoverApproval":{FoundCoverReviewRow:"FoundCoverReviewRow"},
 "./missingCoverRecovery":{foundCoverApprovalPending:()=>false,COVER_REVIEW_BATCH:8,recoverableCover:recoverable,reviewBatch:(rows,f,attempted)=>rows.filter(b=>recoverable(b,f)&&!attempted.has(b.id)).slice(0,8),validProposal:valid,approvedCoverChange:approval},
});
const buttons=label=>tree.root.findAllByType("Button").filter(x=>x.props.children===label);
const click=async(label,index=0)=>act(async()=>{const button=buttons(label)[index];assert(button,"Missing "+label);assert(!button.props.disabled,"Disabled "+label);await button.props.onPress()});
const render=async(visible=true)=>act(async()=>{const rows=books.filter(b=>!b.cover);const el=React.createElement(MissingCoverReview,{visible,field:{missing:rows},rows,page:0,flags,onPolicy:()=>{}});if(tree)tree.update(el);else tree=renderer.create(el)});
(async()=>{
 await render();assert.equal(reads,0);assert.equal(probes,0);assert.equal(writes,0);
 await click("Find Missing Covers");assert.equal(probes,2);assert.equal(writes,0);
 assert(buttons("Apply Found Cover").every(x=>x.props.disabled));
 await act(async()=>tree.root.findAllByType("Image")[0].props.onLoad());assert(!buttons("Apply Found Cover")[0].props.disabled);
 await click("Other Covers");assert.equal(alternatives,1);assert.equal(writes,0);
 await act(async()=>tree.root.findAllByType("Pressable").find(x=>x.props.accessibilityLabel==="Preview cover 2 for Example").props.onPress());
 assert(buttons("Apply Found Cover")[0].props.disabled);
 await act(async()=>tree.root.findAllByType("Image")[0].props.onLoad());
 await click("Apply Found Cover");assert.equal(writes,1);assert.equal(books[0].cover,alt.url);assert.equal(books[1].cover,"");
 await render();assert.equal(buttons("Apply Found Cover").length,1);
 await click("Skip");assert.equal(writes,1);assert.equal(books[1].cover,"");
 await click("Review Again");assert.equal(writes,1);
 let release,operation;delayed=new Promise(resolve=>release=resolve);
 await act(async()=>{operation=buttons("Find Next Covers")[0].props.onPress();await Promise.resolve();await Promise.resolve();});
 assert.equal(buttons("Pause Search").length,1);
 await click("Pause Search");await act(async()=>{release(hit);await operation;});assert.equal(buttons("Apply Found Cover").length,0);assert.equal(writes,1);
 delayed=null;await click("Find Next Covers");await act(async()=>tree.root.findByType("Image").props.onLoad());
 online=false;await click("Apply Found Cover");assert.equal(writes,1,"Revoked availability must not save");
 await click("Skip");
 await act(async()=>tree.root.findByType("BookRow").props.action());assert.deepEqual(opened,[["Edit Book",{id:"two"}]]);
 await render(false);assert.equal(tree.root.findAllByType("FlatList").length,0);
 await act(async()=>tree.unmount());
 console.log("PASS missing-cover list discovery is read-only, visible preview approval, alternate choice, single explicit save, skip, pause revoked source protection and editor navigation");
})().catch(e=>{console.error(e);process.exitCode=1});
