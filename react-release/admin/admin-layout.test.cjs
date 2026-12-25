"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),React=require("react"),renderer=require("react-test-renderer"),{transformSync}=require("esbuild");
global.IS_REACT_ACT_ENVIRONMENT=true;
const {act}=renderer;
let size={width:1366,height:768},owner={uid:"test-owner"},listener,tree;
const mocks={
 react:React,"react-native":{View:"View",ScrollView:"ScrollView",ActivityIndicator:"ActivityIndicator",useWindowDimensions:()=>size},
 "react-native-safe-area-context":{SafeAreaProvider:"SafeAreaProvider",SafeAreaView:"SafeAreaView"},
 "firebase/app":{initializeApp:()=>({})},
 "firebase/auth":{initializeAuth:()=>({}),onAuthStateChanged:(_auth,onChange)=>{listener=onChange;onChange(owner);return()=>{}},signOut:async()=>{},inMemoryPersistence:{},browserPopupRedirectResolver:{}},
 "../native/firebase.json":{},"../native/owner":{isBetaOwner:u=>u===owner},
 "../native/ui":{Context:React.createContext(null),colors:()=>({}),Label:"Label",Field:"Field",Button:"Button",Card:"Card",fill:{flex:1,minWidth:0},row:{flexDirection:"row"}},
 "../native/Admin":{Admin:({section})=>React.createElement("ScrollView",{testID:"section-scroll",style:{flex:1}},React.createElement("Label",null,section)),adminSections:["App Access","Book Data & Providers","Database Maintenance","Tester Approvals"]},
 "../port/readCache":{pageReads:{invalidate(){}}}
};
const src=fs.readFileSync(path.join(__dirname,"AdminApp.jsx"),"utf8"),code=transformSync(src,{loader:"jsx",format:"cjs"}).code,mod={exports:{}};
new Function("require","module","exports",code)(key=>{assert(Object.hasOwn(mocks,key),"Unexpected import "+key);return mocks[key]},mod,mod.exports);
const App=mod.exports.default;
const one=id=>tree.root.find(x=>x.props.testID===id);
const render=async()=>act(async()=>{if(tree)tree.update(React.createElement(App));else tree=renderer.create(React.createElement(App));});
(async()=>{
 await render();
 for(const [width,height] of [[1366,768],[390,720],[1024,500],[360,390]]){
  size={width,height};await render();
  const viewport=one("admin-viewport"),panel=one("admin-content-viewport");
  assert.equal(viewport.props.style.height,height);
  assert.equal(viewport.props.style.maxHeight,height);
  assert.equal(viewport.props.style.minHeight,0);
  assert.equal(panel.props.style.alignSelf,"stretch");
  assert.equal(panel.props.style.minHeight,0);
  assert.equal(panel.props.style.minWidth,0);
  assert.equal(panel.props.style.flex,1);
  assert.equal(panel.parent.props.style.flexDirection,width>=800?"row":"column");
  assert.equal(panel.parent.props.style.minHeight,0);
  assert.equal(one("section-scroll").props.style.flex,1);
  const nav=tree.root.findAllByType("ScrollView").find(x=>x.props.horizontal!==undefined);
  assert.equal(nav.props.horizontal,width<800);
  assert.equal(nav.props.style.flexGrow,width<800?0:undefined);
 }
 await act(async()=>listener(null));assert.equal(tree.root.findAllByType("Card").length,1);
 assert(tree.root.findAllByType("ScrollView").some(x=>x.props.contentContainerStyle?.flexGrow===1),"Short sign-in screens must also scroll");
 await act(async()=>tree.unmount());
 console.log("PASS private admin bounded viewport and independently scrollable panels, desktop/mobile/tablet orientation, short sign-in viewport");
})().catch(e=>{console.error(e);process.exitCode=1});
