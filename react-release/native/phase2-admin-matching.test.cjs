"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),React=require("react"),renderer=require("react-test-renderer"),{transformSync}=require("esbuild");
global.IS_REACT_ACT_ENVIRONMENT=true;
const {act}=renderer;
const source=file=>fs.readFileSync(path.join(__dirname,file),"utf8");
function loadCode(code,mocks){const compiled=transformSync(code,{loader:"jsx",format:"cjs"}).code,mod={exports:{}};new Function("require","module","exports",compiled)(name=>{assert(Object.hasOwn(mocks,name),"Unexpected import "+name);return mocks[name]},mod,mod.exports);return mod.exports;}
const native={View:"View",Image:"Image",Pressable:"Pressable",AppState:{currentState:"active"}};
const t={ink:"#fff",positive:"#0f0",negative:"#f00",line:"#aaa",dark:true},ui={useApp:()=>({t,open:()=>{}}),Label:"Label",Button:"Button",row:{flexDirection:"row"},fill:{flex:1}};
const {AdminMemberDetails}=loadCode(source("AdminMemberDetails.jsx"),{"react":React,"react-native":native,"./ui":ui,"./SignInMethodIcon":{SignInMethodIcon:"SignInMethodIcon"}});
const confidence=loadCode(source("matchConfidence.js"),{});
const book={id:"b",title:"Example Book",author:"Example Author",isbn:"9780553535945",format:"Hardcover",language:"English"};
const account={uid:"a",emailVerified:true,getIdToken:async()=>"fixture"};
const disk=new Map(),files={read:async k=>disk.get(k)||null,write:async(k,v)=>disk.set(k,v)};
let network=0,clock=1760000000000;
const request=async(_,options)=>{network++;assert.deepEqual(JSON.parse(options.body),{data:{bookId:"b"}});return {ok:true,json:async()=>({result:{catalogScore:100,otherScore:75,eligible:true,checkedAtMs:clock,ownSignature:JSON.stringify(confidence.identity(book)),accidentalPrivateField:"never retain"}})}};
const {automaticMatch,localConnectedScore}=loadCode(source("automaticMatch.js"),{"react":React,"react-native":native,"expo-crypto":{CryptoDigestAlgorithm:{SHA256:"sha"},digestStringAsync:async(_,id)=>id},"./access":{accountRequest:request},"./liveStorage":{liveFiles:files},"./matchConfidence":confidence});
(async()=>{
 let tree;const member={profile:{firstName:"Test",lastName:"Reader",photo:"data:image/jpeg;base64,AAAA"},email:"fixture@example.test",signInMethods:["Email","Google","Apple"],onboarding:"skipped",lastActiveAtMs:clock,lastBookAtMs:clock};
 await act(async()=>{tree=renderer.create(React.createElement(AdminMemberDetails,{member}))});
 assert.equal(tree.root.findByType("Image").props.source.uri,member.profile.photo);
 assert.equal(tree.root.findAllByType("SignInMethodIcon").length,3);
 assert(tree.root.findByProps({accessibilityLabel:"Entered app after skipping setup"}));
 await act(async()=>tree.unmount());
 // Use the real BookRow implementation with mocked presentation primitives.
 const code=source("ui.jsx"),start=code.indexOf("export function BookRow("),end=code.indexOf("export function Band(",start);
 const {BookRow}=loadCode('import React from "react"; import {View,Pressable} from "react-native"; import {Label,Cover,Badges,useApp,row,fill,wrap} from "./ui";\n'+code.slice(start,end),{"react":React,"react-native":native,"./ui":{...ui,Cover:"Cover",Badges:"Badges",wrap:{flexDirection:"row"}}});
 await act(async()=>{tree=renderer.create(React.createElement(BookRow,{book:{...book,rating:4},small:true,completed:"2026-12-16",rating:React.createElement("Rating")}))});
 const middle=tree.root.findByProps({testID:"completed-book-middle-row"}),labels=middle.findAllByType("Label").map(n=>n.props.children);
 assert.equal(labels.length,2);assert.equal(labels[1],"›");assert(middle.parent.findAllByType("Label").some(n=>n.props.children===book.author));
 assert.equal(middle.findAllByType("Rating").length,0);assert.equal(tree.root.findAllByType("Rating").length,1);await act(async()=>tree.unmount());
 // A transparent saved PNG uses the same common Cover renderer at all sizes,
 // including Home, Book Details and enlarged preview, without forced stretch.
 const coverStart=code.indexOf("export function Cover("),coverEnd=code.indexOf("export function BookRow(",coverStart);
 const provider=loadCode(source("providerPolicy.js"),{});
 const {Cover}=loadCode('import React from "react"; import {Image,View,Text,Platform} from "react-native"; import {directOpenLibrary} from "./providerPolicy"; import {useApp,row,useCachedCover,bookCompletionPercent,hasBookCover,validCatalogFrame,coverCrop} from "./ui";\n'+code.slice(coverStart,coverEnd),
 {"react":React,"react-native":{...native,Text:"Text",Platform:{OS:"ios"}},"./providerPolicy":provider,"./ui":{...ui,useApp:()=>({t:{...t,card:"#123456",green:"#666"},data:{settings:{stretchCoverPhotos:true}},account}),useCachedCover:(_,__,b)=>({uri:b.cover,fail:()=>false}),bookCompletionPercent:()=>null,hasBookCover:b=>!!b.cover,validCatalogFrame:()=>false,coverCrop:()=>({x:50,y:50,zoom:2})}});
 await act(async()=>{tree=renderer.create(React.createElement(Cover,{book:{...book,cover:"data:image/png;base64,AAAA"}}))});
 const savedCover=tree.root.findByType("Image");
 assert.equal(savedCover.props.resizeMode,"contain");assert.equal(savedCover.parent.parent.props.style.backgroundColor,"transparent");assert.equal(savedCover.parent.props.style.transform[0].scale,1);
 await act(async()=>tree.update(React.createElement(Cover,{book:{...book,cover:"data:image/jpeg;base64,AAAA"}})));
 assert.equal(tree.root.findByType("Image").props.resizeMode,"stretch");
 await act(async()=>tree.update(React.createElement(Cover,{book:{...book,cover:"https://covers.openlibrary.org/b/id/8503012-L.jpg?default=false"}})));
 assert.equal(tree.root.findByType("Image").props.source.cache,"default");
 await act(async()=>tree.unmount());
 const first=await automaticMatch(account,book,{files,request,now:()=>clock});assert.equal(first.catalogScore,100);assert.equal(first.otherScore,75);assert(!Object.hasOwn(first,"accidentalPrivateField"));
 await automaticMatch(account,book,{files,request,now:()=>clock});assert.equal(network,1);
 await automaticMatch({...account},book,{files,request,now:()=>clock});assert.equal(network,1,"persisted local cache avoids new request");
 assert(!JSON.stringify([...disk]).includes("accidentalPrivateField"));
 assert.equal(localConnectedScore(book,[{...book,sourceId:"connected"}]),100);
 const activity=loadCode(source("adminActivity.js"),{"./access":{accountRequest:async()=>({ok:true,json:async()=>({result:{recordedAtMs:clock}})})}});
 await activity.reportActivity(account,files,()=>true,()=>clock);assert.equal(disk.get("ttc-admin-activity-v1-a"),String(clock));
 console.log("PASS admin profile/icon/skip information, Goals date and chevron middle row with rating below, automatic score cache and connected confidence, activity record");
})().catch(e=>{console.error(e);process.exitCode=1});
