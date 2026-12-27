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
 const Input=load("PageRoller.jsx").PageNumberInput,updates=[];
 const theme={ink:"#ffffff",paper:"#222222",card:"#333333",border:"#444444",line:"#555555",green:"#238445"};
 function Fixture({initial="146",total=352,editable=true}){
  const [value,set]=React.useState(initial);
  return React.createElement(Input,{value,total,theme,editable,set:v=>{updates.push(v);set(v)}});
 }
 let tree;
 await act(async()=>{tree=create(React.createElement(Fixture))});
 const input=()=>tree.root.findByType("TextInput");
 assert.equal(input().props.value,"146");
 assert.equal(input().props.keyboardType,"number-pad");
 assert.equal(input().props.inputMode,"numeric");
 assert.equal(tree.root.findAllByType("Pressable").length,0);
 for(const x of ["220","abc","2.5","","999999"])await act(async()=>input().props.onChangeText(x));
 assert.deepEqual(updates,["220","","999999"]);
 await act(async()=>tree.unmount());
 console.log("PASS manual page input "+platform);
}
(async()=>{await pure();if(!process.argv.includes("--pure"))for(const p of ["android","ios","web"])await mounted(p)})().catch(e=>{console.error(e);process.exitCode=1});
