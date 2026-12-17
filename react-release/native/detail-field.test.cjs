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
 "../port/asin":{asinStatus:()=>({valid:true,text:"Valid Format",accessibilityLabel:"Valid Format"})},"./model":{checkedISBN:()=>true},"./ui":ui});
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
 for(const [kind,Component,identifier] of [["asin",ASINLine,"B08V8877BY"],["isbn",ISBNLine,"9780553535945"]]){
  await act(async()=>{tree=renderer.create(React.createElement(DetailField,{title:kind.toUpperCase(),identifier:true},React.createElement(Component,{compact:true,detail:true,value:identifier})))});
  const field=tree.root.findByProps({testID:"detail-field"}),line=tree.root.findByProps({testID:kind+"-line"});
  assert.equal(field.props.style.flexDirection,"row");assert.equal(field.findByType("Label").props.style.width,"16%");
  assert.equal(line.props.style.flexDirection,"row");assert.equal(line.props.style.justifyContent,"flex-end");
  const digits=line.findAllByType("Text").find(n=>n.props.children===identifier);
  assert.equal(digits.props.style.textAlign,"right");assert.equal(digits.props.numberOfLines,1);
  assert(line.findByProps({testID:kind+"-status"}));assert(line.findByProps({testID:kind+"-mark"}));
  await act(async()=>tree.unmount());
 }
 console.log("PASS balanced right-aligned publisher metadata and single-row ASIN/ISBN value plus validation mark");
})().catch(e=>{console.error(e);process.exitCode=1});
