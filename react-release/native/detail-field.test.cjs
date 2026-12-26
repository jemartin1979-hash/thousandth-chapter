"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),React=require("react"),renderer=require("react-test-renderer"),{transformSync}=require("esbuild");
global.IS_REACT_ACT_ENVIRONMENT=true;
const {act}=renderer;
const theme={line:"#444",ink:"#fff",positive:"#0a0",negative:"#c00"};
const ui={Label:"Label",useApp:()=>({t:theme}),row:{flexDirection:"row",alignItems:"center"},fill:{flex:1}};
const native={View:"View",Text:"Text",TextInput:"TextInput",Pressable:"Pressable",Platform:{OS:"android"},Keyboard:{}};
function load(file,mocks){
 const code=transformSync(fs.readFileSync(path.join(__dirname,file),"utf8"),{loader:"jsx",format:"cjs"}).code,mod={exports:{}};
 new Function("require","module","exports",code)(name=>{assert(Object.hasOwn(mocks,name),"Unexpected import "+name);return mocks[name]},mod,mod.exports);return mod.exports;
}
const {DetailField,DetailValue,balanceWords}=load("DetailField.jsx",{"react":React,"react-native":native,"./ui":ui});
const {ISBNLine,ASINLine}=load("ISBNLine.jsx",{"react":React,"react-native":native,"../port/camera/Controls":{Glyph:"Glyph"},"../port/core":{cleanISBN:v=>v},
 "../port/asin":{asinStatus:()=>({valid:true,text:"Valid Format",accessibilityLabel:"Valid Format"})},"./model":{checkedISBN:v=>v==="9780553535945"||v==="0306406152"},"./ui":ui});
(async()=>{
 const publisher="Random House Books for Young Readers";
 assert.equal(balanceWords(publisher,2),"Random House Books\nfor Young Readers");
 let tree;
 const element=()=>React.createElement(DetailField,{title:"Publisher"},React.createElement(DetailValue,{value:publisher}));
 await act(async()=>{tree=renderer.create(element())});
 const row=tree.root.findByProps({testID:"detail-field"});
 assert.equal(row.props.style.flexDirection,"row");assert.equal(row.findByType("Label").props.style.width,"40%");
 const value=tree.root.findByProps({testID:"detail-value"});
 assert.equal(value.props.style.textAlign,"right");assert.equal(value.props.numberOfLines,undefined);assert.equal(value.props.textBreakStrategy,"balanced");
 await act(async()=>tree.unmount());
 native.Platform.OS="ios";await act(async()=>{tree=renderer.create(element())});
 await act(async()=>tree.root.findByProps({testID:"detail-value"}).props.onLayout({nativeEvent:{layout:{width:180}}}));
 await act(async()=>tree.root.findByProps({testID:"detail-value"}).props.onTextLayout({nativeEvent:{lines:[{},{}]}}));
 assert.equal(tree.root.findByProps({testID:"detail-value"}).props.children,"Random House Books\nfor Young Readers");
 await act(async()=>tree.root.findByProps({testID:"detail-value"}).props.onTextLayout({nativeEvent:{lines:[{},{},{}]}}));
 assert.equal(tree.root.findByProps({testID:"detail-value"}).props.children,publisher,"never create extra visual lines");
 await act(async()=>tree.unmount());native.Platform.OS="android";
 for(const os of ["android","ios","web"])for(const [kind,Component,identifier] of [["asin",ASINLine,"B08V8877BY"],["isbn",ISBNLine,"9780553535945"]]){
  native.Platform.OS=os;
  await act(async()=>{tree=renderer.create(React.createElement(DetailField,{title:kind.toUpperCase(),identifier:true},React.createElement(Component,{compact:true,detail:true,value:identifier})))});
  const field=tree.root.findByProps({testID:"detail-field"}),line=tree.root.findByProps({testID:kind+"-line"});
  assert.equal(field.props.style.flexDirection,"row");assert.equal(field.findByType("Label").props.style.width,"16%");
  assert.equal(line.props.style.flexDirection,"row");assert.equal(line.props.style.justifyContent,"flex-end");
  const digits=line.findAllByType("Text").find(n=>n.props.children===identifier);
  assert.equal(digits.props.style.textAlign,"right");assert.equal(digits.props.numberOfLines,1);
  const status=line.findByProps({testID:kind+"-status"}),mark=line.findByProps({testID:kind+"-mark"});
  if(kind==="isbn"){
   assert.equal(digits.props.style.flex,0,"number must not expand away from check");
   const texts=line.findAllByType("Text");
   assert.deepEqual(texts.map(n=>n.props.children),["✓",identifier],os+" valid ISBN check left, digits right, no status text");
   assert.equal(mark.props.style.color,theme.positive);
   assert.equal(status.props.accessibilityLabel,"Valid ISBN-13","screen reader still announces validation");
  }else{
   assert(line.findAllByType("Text").some(n=>n.props.children==="Valid Format"),"ASIN status remains unchanged");
  }
  await act(async()=>tree.unmount());
 }
 native.Platform.OS="android";
 await act(async()=>{tree=renderer.create(React.createElement(ISBNLine,{detail:true,value:"bad"}))});
 assert(tree.root.findAllByType("Text").some(n=>n.props.children==="Invalid ISBN"),"invalid ISBN retains clear warning");
 assert.equal(tree.root.findByProps({testID:"isbn-mark"}).props.style.color,theme.negative);
 await act(async()=>tree.unmount());
 await act(async()=>{tree=renderer.create(React.createElement(ISBNLine,{value:"0306406152",set:()=>{}}))});
 assert.deepEqual(tree.root.findAllByType("Text").map(n=>n.props.children),["✓"],"editor also uses check-only success");
 assert.equal(tree.root.findByType("TextInput").props.style.textAlign,"right");
 assert.equal(tree.root.findByProps({testID:"isbn-status"}).props.accessibilityLabel,"Valid ISBN-10");
 await act(async()=>tree.unmount());
 await act(async()=>{tree=renderer.create(React.createElement(ISBNLine,{boxed:true,value:"9780553535945"}))});
 assert.deepEqual(tree.root.findAllByType("Text").map(n=>n.props.children),["✓","9780553535945"]);
 assert.equal(tree.root.findByProps({testID:"isbn-line"}).props.style.justifyContent,"flex-end");
 await act(async()=>tree.unmount());
 const {SearchISBNStatus}=load("../port/ISBNStatus.jsx",{"react":React,"react-native":native,"./core":{cleanISBN:v=>v,validISBN:()=>true}});
 await act(async()=>{tree=renderer.create(React.createElement(SearchISBNStatus,{status:{valid:true,text:"Valid ISBN-13"},theme}))});
 assert.deepEqual(tree.root.findAllByType("Text").map(n=>n.props.children),["✓"]);
 assert.equal(tree.root.findByProps({testID:"search-isbn-status"}).props.accessibilityLabel,"Valid ISBN-13");
 await act(async()=>tree.update(React.createElement(SearchISBNStatus,{status:{valid:false,text:"Invalid ISBN"},theme})));
 assert.deepEqual(tree.root.findAllByType("Text").map(n=>n.props.children),["Invalid ISBN","✕"]);
 await act(async()=>tree.unmount());
 console.log("PASS consistent ISBN check-only display, right-aligned digits, accessible status, invalid warnings and unchanged ASIN across Android/iOS/web");
})().catch(e=>{console.error(e);process.exitCode=1});
