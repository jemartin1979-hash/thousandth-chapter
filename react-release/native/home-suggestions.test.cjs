const assert=require("node:assert/strict"),fs=require("node:fs");
const React=require("react"),{create,act}=require("react-test-renderer");
global.IS_REACT_ACT_ENVIRONMENT=true;
const topics={authors:["Author"],genres:[]};
let reads=0;
class File {
 get exists(){return true}
 async text(){
  reads++;
  return JSON.stringify({at:Date.now(),signature:JSON.stringify(topics),rows:[
   {title:"Fixture",author:"Author",cover:"data:image/jpeg;base64,YQ=="}
  ]});
 }
}
const mocks={
 react:React,"react-native":{AppState:{currentState:"active",addEventListener:()=>({remove(){}})}},
 "expo-file-system":{File,Paths:{cache:"test"}},"expo-image-manipulator":{},
 "./ranking":{recommendationProfile:()=>({topics,blocked:new Set(),saved:new Map(),authors:new Map(),genres:new Map(),series:new Map()}),
 uniqueSuggestions:x=>x,rankSuggestions:(_,rows)=>rows.map(book=>({book}))},
 "./rules":{},"./sharing":{},"./shelfRefresh":{},"./ui":{},"./SharedActions":{},"../port/activityPolicy":{}
};
const code=require("@babel/core").transformSync(fs.readFileSync(__dirname+"/Discovery.jsx","utf8"),
 {babelrc:false,configFile:false,presets:[require("@babel/preset-react")],plugins:[require("@babel/plugin-transform-modules-commonjs")]}).code;
const api={};
new Function("exports","require",code)(api,n=>{assert(Object.hasOwn(mocks,n),n);return mocks[n]});
let account={uid:"one"},data={books:[],settings:{}},frames;
function Widget(){frames.push(api.useSuggestions(data,account).items.length);return null}
async function visit(){
 frames=[];let tree;await act(async()=>{tree=create(React.createElement(Widget))});
 await act(async()=>tree.unmount());return frames;
}
(async()=>{
 assert.equal((await visit()).at(-1),1);
 for(let i=0;i<20;i++)assert.equal((await visit())[0],1);
 assert.equal(reads,1);
 account={uid:"two"};assert.equal((await visit())[0],0);
 data={books:[],settings:{}};assert.equal((await visit())[0],0);
 data.settings.hideRecommendations=true;assert.deepEqual(await visit(),[0]);
 assert.equal(reads,3);
 console.log("PASS 20 immediate recommendation returns without disk reload, new library and user invalidate, hidden rows stay hidden");
})().catch(e=>{console.error(e);process.exitCode=1});

