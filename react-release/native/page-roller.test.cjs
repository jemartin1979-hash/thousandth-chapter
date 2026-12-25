"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const src=n=>fs.readFileSync(path.join(__dirname,n),"utf8");
async function pure(){
 const m=await import("data:text/javascript;base64,"+Buffer.from(src("pageRollerMath.js")).toString("base64"));
 assert.equal(m.pageLimit(352,146),352);
 assert.equal(m.pageLimit(352,400),400);
 assert.equal(m.pageLimit("",10),Number.MAX_SAFE_INTEGER);
 assert.equal(m.pagePercent("",352),null);
 assert.equal(m.pagePercent(146,352),41);
 assert.equal(m.pagePercent(600,352),100);
 assert.deepEqual(m.pageDialPosition(146,-88,352),{page:148,remainder:0});
 assert.deepEqual(m.pageDialPosition(146,44,352),{page:145,remainder:0});
 assert.deepEqual(m.pageDialPosition(351,-440,352),{page:352,remainder:0});
 assert.deepEqual(m.pageDialPosition(1,440,352),{page:0,remainder:0});
 console.log("PASS integer wheel bounds, unknown page totals, blank drafts and exact progress");
}
async function mounted(platform){
 const React=require("react"),{act,create}=require("react-test-renderer");
 global.IS_REACT_ACT_ENVIRONMENT=true;
 const rn={Platform:{OS:platform},View:"View",Text:"Text",Pressable:"Pressable",TextInput:"TextInput",
  Animated:{View:"AnimatedView",Value:class{constructor(v){this.value=v}setValue(v){this.value=v}}},
  Keyboard:{dismiss(){}},PanResponder:{create:panHandlers=>({panHandlers})}};
 const cache=new Map();
 function load(name){
  if(cache.has(name))return cache.get(name);const exports={};cache.set(name,exports);
  const code=require("@babel/core").transformSync(src(name),{babelrc:false,configFile:false,plugins:[require("@babel/plugin-transform-modules-commonjs"),require("@babel/plugin-transform-react-jsx")]}).code;
  new Function("exports","require",code)(exports,n=>n==="react"?React:n==="react-native"?rn:load(n.substring(2)+".js"));return exports;
 }
 const Wheel=load("PageRoller.jsx").PageRoller,updates=[],locks=[];
 const theme={ink:"#ffffff",paper:"#222222",card:"#333333",border:"#444444",line:"#555555",green:"#238445"};
 function Fixture({initial="146",total=352,editable=true}){
  const [value,set]=React.useState(initial);
  return React.createElement(Wheel,{value,total,theme,editable,set:v=>{updates.push(v);set(v)},onInteractionChange:v=>locks.push(v)});
 }
 let tree;
 await act(async()=>{tree=create(React.createElement(Fixture))});
 const input=()=>tree.root.findByType("TextInput"),view=()=>tree.root.findByProps({testID:"page-wheel-viewport"});
 assert.equal(input().props.value,"146");assert.equal(updates.length,0);
 assert.equal(tree.root.findAllByType("Pressable").length,7);
 await act(async()=>{view().props.onTouchStart();view().props.onPanResponderGrant();view().props.onPanResponderMove(null,{dy:-88,dx:0})});
 assert.equal(input().props.value,"148");assert.equal(updates.length,0,"Swipe preview must not mutate the parent until release");
 await act(async()=>view().props.onPanResponderRelease());
 assert.deepEqual(updates,["148"]);assert.deepEqual(locks,[true,false]);assert.equal(input().props.value,"148");
 await act(async()=>input().props.onChangeText("220"));assert.deepEqual(updates,["148","220"]);assert.equal(input().props.value,"220");
 await act(async()=>input().props.onChangeText("abc"));assert.equal(input().props.value,"220");
 await act(async()=>{view().props.onPanResponderGrant();view().props.onPanResponderMove(null,{dy:44,dx:0});view().props.onPanResponderTerminate()});
 assert.deepEqual(updates,["148","220"]);assert.equal(input().props.value,"220");assert.equal(locks.at(-1),false);
 await act(async()=>input().props.onChangeText(""));assert.equal(input().props.value,"");assert.equal(updates.at(-1),"");
 await act(async()=>tree.unmount());
 await act(async()=>{tree=create(React.createElement(Fixture,{initial:"999999",total:null}))});
 assert.equal(input().props.value,"999999");assert.equal(tree.root.findAllByType("Pressable").length,7);
 await act(async()=>tree.unmount());
 console.log("PASS "+platform+": fixed mounted row count, drag only changes local draft on release, exact typing, cancel and large/unknown total");
}
(async()=>{await pure();if(!process.argv.includes("--pure"))for(const p of ["android","ios","web"])await mounted(p)})().catch(e=>{console.error(e);process.exitCode=1});
