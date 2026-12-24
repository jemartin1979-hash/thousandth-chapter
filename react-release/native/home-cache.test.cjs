"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const React=require("react"),{act,create}=require("react-test-renderer");
global.IS_REACT_ACT_ENVIRONMENT=true;
const disk=new Map();
let downloads=0,decodes=0,allowed=true;
class Directory {
 constructor(root,...parts){this.uri=[root,...parts].join("/")}
 create(){}
 list(){return [...disk.keys()].filter(x=>x.startsWith(this.uri+"/")).map(x=>new File(x))}
}
class File {
 constructor(path,name){this.uri=name?path.uri+"/"+name:path;this.name=this.uri.split("/").pop()}
 get exists(){return disk.has(this.uri)}
 get size(){return disk.get(this.uri)}
 delete(){disk.delete(this.uri)}
 move(other){disk.set(other.uri,this.size);this.delete();this.uri=other.uri;this.name=other.name}
 static async downloadFileAsync(url,temp){downloads++;disk.set(temp.uri,2000)}
}
const policy={visibleCover:()=>allowed,allowedCover:async()=>allowed,
 coverKey:()=> "openArt",directOpenLibrary:u=>u?.includes("openlibrary.org"),
 subscribeProviderPolicy:()=>()=>{}};
const mocks={react:React,"react-native":{Platform:{OS:"ios"}},"../port/usage":require("../port/usage"),
 "./providerPolicy":policy,"./openLibraryCovers":{personalBook:(rows,id)=>rows.find(b=>b.id===id),displayCoverReference:b=>b.cover},
 "expo-file-system":{File,Directory,Paths:{document:"file:///private"}},
 "expo-crypto":{CryptoDigestAlgorithm:{SHA256:"sha256"},digestStringAsync:async(a,v)=>crypto.createHash(a).update(v).digest("hex")},
 "expo-image-manipulator":{SaveFormat:{JPEG:"jpg"},manipulateAsync:async(uri,actions)=>{
  assert(disk.has(uri));assert.equal(actions[0].resize.width,240);const tmp="file:///temp/"+(++decodes);disk.set(tmp,100);return {uri:tmp};
 }}};
function boot(){
 const exports={};
 const code=require("@babel/core").transformSync(fs.readFileSync(__dirname+"/persistentCovers.js","utf8"),
 {babelrc:false,configFile:false,plugins:[require("@babel/plugin-transform-modules-commonjs")]}).code;
 new Function("exports","require",code)(exports,n=>{assert(Object.hasOwn(mocks,n),n);return mocks[n]});
 return exports;
}
let cache=boot(),book={id:"a",cover:"https://covers.openlibrary.org/b/id/1-L.jpg?default=false"},data={books:[book]};
let account={uid:"one"},tree;
function Cell({small}){const image=cache.useCachedCover(account,data,book,true,small);return React.createElement("Image",{...image})}
async function mount(){
 await act(async()=>{tree=create(React.createElement(React.Fragment,null,...[true,true,false].map((small,key)=>React.createElement(Cell,{small,key}))))});
 const images=tree.root.findAllByType("Image").map(x=>x.props);
 await act(async()=>tree.unmount());
 return images;
}
(async()=>{
 const first=await mount();
 assert.equal(first[0].uri,first[1].uri);assert.notEqual(first[0].uri,first[2].uri);
 assert(first.every(x=>x.uri.startsWith("file:///private/ttc-cover-cache-v1/one/")&&x.sourceUrl===book.cover));
 assert.equal(await cache.existingCoverForEdit(account,data,book),null);
 for(let i=0;i<20;i++)assert.equal((await mount())[0].uri,first[0].uri);
 cache=boot();assert.equal((await mount())[0].uri,first[0].uri);
 assert.deepEqual([downloads,decodes],[1,1]);
 allowed=false;assert((await mount()).every(x=>x.uri===null));allowed=true;
 data={books:[]};assert((await mount()).every(x=>x.uri===book.cover));assert.equal(downloads,1);
 account={uid:"two"};data={books:[book]};assert.notEqual((await mount())[0].uri,first[0].uri);
 book={...book,cover:book.cover.replace("/1-","/2-")};data={books:[book]};await mount();
 assert.deepEqual([downloads,decodes],[3,3]);
 console.log("PASS duplicate cells, 20 Home remounts and restart share one original and thumbnail, policy revocation, shared exclusion, account and image changes");
})().catch(e=>{console.error(e);process.exitCode=1});
