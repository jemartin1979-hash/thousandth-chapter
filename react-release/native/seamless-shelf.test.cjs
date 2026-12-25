"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const src=n=>fs.readFileSync(path.join(__dirname,n),"utf8");
async function pure(){
 const importText=n=>import("data:text/javascript;base64,"+Buffer.from(src(n)).toString("base64"));
 const {reconcileShelfOrder,SHELF_PITCH:p}=await importText("shelfClock.js");
 const {retainAuthorizedShelves}=await importText("shelfRefresh.js");
 const previous=Array.from({length:12},(_,i)=>"b"+i),incoming=["new",...previous.slice(0,-1)];
 const viewport=300,offset=4*p+17;
 const view=(keys,pos,count)=>Array.from({length:count},(_,i)=>keys[(Math.floor(pos/p)+i)%keys.length]);
 const next=reconcileShelfOrder(previous,incoming,offset,viewport,true);
 assert.deepEqual(view(next.keys,next.offset,6),view(previous,offset,6));
 assert.equal(view(next.keys,next.offset,7).at(-1),"new");
 assert.equal(next.offset,offset);assert.deepEqual([...next.keys].sort(),[...incoming].sort());
 // A larger or smaller list must preserve the same anchor and fractional pitch,
 // even if the viewport is currently spanning the cyclic boundary.
 for(const incoming of [["new",...previous],previous.filter(k=>!["b1","b2","b3"].includes(k))]){
  const pos=10*p+20,n=reconcileShelfOrder(previous,incoming,pos,200,true);
  assert.equal(view(n.keys,n.offset,1)[0],"b10");assert.equal(n.offset%p,20);
  assert.equal(new Set(n.keys).size,incoming.length);assert.deepEqual([...n.keys].sort(),[...incoming].sort());
 }
 const removed=reconcileShelfOrder(previous,previous.filter(k=>k!=="b4"),offset,300,true);
 assert(!removed.keys.includes("b4"));assert.equal(view(removed.keys,removed.offset,1)[0],"b5");
 assert.deepEqual(reconcileShelfOrder(previous,[],offset,300,false),{keys:[],offset:0});
 assert.equal(reconcileShelfOrder(previous,["a","b"],offset,300,false).offset,0);
 const account={uid:"guest"},grant={id:"connection",direction:"incoming",status:"accepted",collections:["owned","readingStatus"],sync:{grant:"same",head:"1"}};
 const row={books:[{}],connection:grant,account};const current={"connection:owned":row};
 const allowed=connection=>[{source:"connection",kind:"owned",connection}];
 assert.equal(retainAuthorizedShelves(current,allowed({...grant,sync:{grant:"same",head:"2"}}),account)["connection:owned"],row);
 for(const [rows,who] of [[[],account],[allowed({...grant,sync:{grant:"changed",head:"2"}}),account],[allowed({...grant,collections:["owned"]}),account],[allowed({...grant,status:"revoked"}),account],[allowed(grant),{uid:"other"}]])assert.deepEqual(retainAuthorizedShelves(current,rows,who),{});
 console.log("PASS buffered ring replacement, fractional position, wrap, removed/empty books and unchanged-grant-only retention");
}
async function mounted(platform){
 const React=require("react"),{act,create}=require("react-test-renderer");
 global.IS_REACT_ACT_ENVIRONMENT=true;
 const scrolls=[],shifts=[],calls={added:0,removed:0},listeners=new Set();
 const ScrollView=React.forwardRef((props,ref)=>{React.useImperativeHandle(ref,()=>({scrollTo:x=>scrolls.push(x.x)}),[]);return React.createElement("ScrollView",props)});
 class Value{constructor(v){this.value=v}setValue(v){this.value=v;shifts.push(-v)}}
 const RN={Platform:{OS:platform},View:"View",ScrollView,Animated:{Value,View:"AnimatedView"},AppState:{currentState:"active",addEventListener:()=>({remove(){}})},
  AccessibilityInfo:{addEventListener:()=>({remove(){}}),isReduceMotionEnabled:async()=>false,isScreenReaderEnabled:async()=>false},PanResponder:{create:()=>({panHandlers:{}})}};
 const cache=new Map();
 function load(name){
  if(cache.has(name))return cache.get(name);
  const exports={};cache.set(name,exports);
  const code=require("@babel/core").transformSync(src(name),{babelrc:false,configFile:false,plugins:[require("@babel/plugin-transform-modules-commonjs"),require("@babel/plugin-transform-react-jsx")]}).code;
  new Function("exports","require",code)(exports,mod=>mod==="react"?React:mod==="react-native"?RN:mod.startsWith("./")?load(mod.slice(2)+(fs.existsSync(path.join(__dirname,mod+".js"))?".js":".jsx")):require(mod));
  return exports;
 }
 const Shelf=load("Shelf.jsx").default;
 const clock={add(entry){calls.added++;listeners.add(entry);return()=>{calls.removed++;listeners.delete(entry)}}};
 const scene=keys=>React.createElement(Shelf,{clock,paused:false},keys.map(key=>React.createElement("Book",{key,title:key})));
 const keys=Array.from({length:12},(_,i)=>"b"+i);
 let tree;
 await act(async()=>{tree=create(scene(keys))});
 const viewport=()=>platform==="ios"?tree.root.findByProps({testID:"ios-shelf-viewport"}):tree.root.findByType("ScrollView");
 await act(async()=>viewport().props.onLayout({nativeEvent:{layout:{width:300}}}));
 assert.equal(listeners.size,1);assert.equal(calls.added,1);
 const entry=[...listeners][0];
 await act(async()=>{entry.tick(0,0,0);for(let i=0;i<40;i++)entry.tick(0,0,10)});
 const positions=platform==="ios"?shifts:scrolls,at=positions.at(-1);
 assert.equal(at,400);
 // Add an item ahead of the off-screen buffer, leaving the displayed anchor
 // and active clock subscription unchanged, even though strip width grows.
 await act(async()=>tree.update(scene(["new",...keys])));
 assert.equal(calls.added,1);assert.equal(calls.removed,0);assert.equal(positions.at(-1),at);
 await act(async()=>entry.tick(0,0,10));assert.equal(positions.at(-1),at+10);
 const visible=tree.root.findAllByType("Book").map(x=>x.props.title);
 assert.equal(visible[4],"b4");assert.equal(visible[10],"new");assert(visible.includes("b11"));
 await act(async()=>tree.unmount());assert.equal(listeners.size,0);
 console.log("PASS "+platform+" actual shelf remains subscribed and advances immediately after a structural refresh");
}
(async()=>{await pure();if(!process.argv.includes("--pure")){await mounted("android");await mounted("web");await mounted("ios")}})().catch(e=>{console.error(e);process.exitCode=1});
