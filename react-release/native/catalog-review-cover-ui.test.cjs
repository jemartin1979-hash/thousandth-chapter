"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),React=require("react"),renderer=require("react-test-renderer"),{transformSync}=require("esbuild");
global.IS_REACT_ACT_ENVIRONMENT=true;
const {act}=renderer;
const ref={title:"Example Book",author:"Author",thumbnail:"https://covers.openlibrary.org/b/id/123-M.jpg?default=false",large:"https://covers.openlibrary.org/b/id/123-L.jpg?default=false"};
const record={isbn:"9780553535945",title:ref.title,author:ref.author};
function load(file,mocks){
 const code=transformSync(fs.readFileSync(path.join(__dirname,file),"utf8"),{loader:"jsx",format:"cjs"}).code,mod={exports:{}};
 new Function("require","module","exports",code)(name=>{assert(Object.hasOwn(mocks,name),"Unexpected import "+name);return mocks[name]},mod,mod.exports);
 return mod.exports;
}
const real=load("catalogReviewCovers.js",{});
const {CatalogReviewCover,useReviewCovers}=load("CatalogReviewCover.jsx",{"./providerPolicy":{visibleCover:()=>true},"react":React,"react-native":{View:"View",Image:"Image",Pressable:"Pressable",useWindowDimensions:()=>({width:360,height:740})},"./ui":{Label:"Label",Button:"Button",useApp:()=>({t:{line:"#777",paper:"#fff"}})},"./Popup":{Popup:"Popup"},"./catalogReviewCovers":real});
(async()=>{
 let tree;
 function InitiallyLoading(){return React.createElement("Label",null,useReviewCovers(undefined,true)===null?"Waiting for catalog":"Unexpected result")}
 await act(async()=>{tree=renderer.create(React.createElement(InitiallyLoading))});
 assert.equal(tree.root.findByType("Label").props.children,"Waiting for catalog");
 await act(async()=>tree.unmount());tree=null;
 let decision=null;
 const update=async props=>act(async()=>{const el=React.createElement(CatalogReviewCover,{record,references:{[record.isbn]:ref},...props});if(tree)tree.update(el);else tree=renderer.create(el)});
 await update({approve:value=>{decision=value}});
 assert.equal(tree.root.findByType("Image").props.source.uri,ref.thumbnail);
 assert.equal(tree.root.findByType("Image").props.resizeMode,"contain");
 const thumbnail=tree.root.findByProps({testID:"catalog-review-cover"});
 assert.equal(thumbnail.props.accessibilityRole,"button");
 await act(async()=>thumbnail.props.onPress());
 assert.equal(tree.root.findByProps({testID:"catalog-review-enlarged-cover"}).props.source.uri,ref.large);
 assert.equal(tree.root.findByType("Popup").props.title,"Public Reference Cover");
 // The mocked Popup does not render the actions prop; inspect the real
 // action elements and require a successful full-size image before approval.
 const coverAction=()=>tree.root.findByType("Popup").props.actions.props.children[1];
 assert.equal(coverAction().props.disabled,true);
 await act(async()=>tree.root.findByProps({testID:"catalog-review-enlarged-cover"}).props.onLoad());
 assert.equal(coverAction().props.disabled,false);
 await act(async()=>coverAction().props.onPress());
 assert.deepEqual(decision,{source:"openlibrary",url:ref.large});
 assert.equal(tree.root.findAllByType("Popup").length,0);
 await update({disabled:true});assert.equal(tree.root.findByProps({testID:"catalog-review-cover"}).props.disabled,true);
 await update({record:{...record,title:"Conflicting book"},disabled:false});
 assert.equal(tree.root.findAllByType("Image").length,0);assert(tree.root.findByProps({testID:"catalog-review-cover-missing"}));
 await update({references:null});
 assert.equal(tree.root.findByType("Label").props.children,"Checking cover…");
 await update({});
 await act(async()=>tree.root.findByType("Image").props.onError());
 assert.equal(tree.root.findAllByType("Image").length,0);
 assert.equal(tree.root.findByType("Label").props.children,"No matching public cover");
 await act(async()=>tree.unmount());
 console.log("PASS catalog review thumbnail, enlargement, failure state, conflict isolation and busy control");
})().catch(e=>{console.error(e);process.exitCode=1});
