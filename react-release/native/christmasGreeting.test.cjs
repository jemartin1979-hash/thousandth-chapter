const assert=require("node:assert/strict");
const {buildSync}=require("esbuild");
const React=require("react"),{act,create}=require("react-test-renderer");
global.IS_REACT_ACT_ENVIRONMENT=true;
function load(name,mocks={}){
  const src=buildSync({entryPoints:["native/"+name],bundle:true,packages:"external",platform:"node",format:"cjs",write:false,loader:{".mp3":"empty"}}).outputFiles[0].text;
  const m={exports:{}};
  new Function("require","module","exports",src)(n=>Object.hasOwn(mocks,n)?mocks[n]:require(n),m,m.exports);
  return m.exports;
}
(async()=>{
  const {christmasGreetingKey,claimChristmasGreeting,untilNextLocalDay}=load("christmasRules.js");
  const before=new Date(2026,11,24,23,59),day=new Date(2026,11,25,0,0),after=new Date(2026,11,26);
  assert.equal(christmasGreetingKey(before),null);assert.equal(christmasGreetingKey(after),null);
  assert.equal(christmasGreetingKey(day),"ttc.holiday.christmas.shown.2026");
  assert.equal(untilNextLocalDay(before),61000);
  const store=new Map();let reads=0,writes=0;
  const storage={getItem:async key=>{reads++;return store.get(key)??null},setItem:async(key,v)=>{writes++;store.set(key,v)}};
  assert.equal(await claimChristmasGreeting(storage,before),false);
  assert.equal(await claimChristmasGreeting(storage,after),false);
  assert.equal(reads+writes,0);
  const claims=await Promise.all([claimChristmasGreeting(storage,day),claimChristmasGreeting(storage,day)]);
  assert.deepEqual(claims,[true,false]);assert.equal(writes,1);
  assert.equal(await claimChristmasGreeting(storage,day),false);
  assert.equal(await claimChristmasGreeting(storage,new Date(2027,11,25)),true);
  assert.equal(await claimChristmasGreeting({getItem:async()=>null,setItem:async()=>{throw Error("unavailable")}},day),false);
  store.clear();reads=writes=0;
  const listeners=new Set();
  const rn=Object.fromEntries(["Modal","Pressable","ScrollView","StatusBar","Text","View"].map(k=>[k,k]));
  rn.useWindowDimensions=()=>({width:390,height:844});
  rn.AppState={addEventListener:(_,fn)=>{listeners.add(fn);return{remove:()=>listeners.delete(fn)}}};
  rn.Platform={OS:"android"};
  rn.AppState.currentState="active";
  let played=0,paused=0,released=0,subRemoved=0,mode;
  const audioMock={createAudioPlayer:()=>({play(){played++},pause(){paused++},remove(){released++},seekTo:async()=>{},addListener:()=>({remove(){subRemoved++}})}),setAudioModeAsync:async value=>{mode=value}};
  const Greeting=load("ChristmasGreeting.jsx",{
    "react-native":rn,"react-native-safe-area-context":{SafeAreaView:"SafeAreaView",SafeAreaProvider:"SafeAreaProvider"},"@react-native-async-storage/async-storage":storage,"expo-audio":audioMock,"expo-asset":{Asset:{fromModule:()=>({uri:"test.mp3"})}}
  }).default;
  const RealDate=Date;let clock=before,ui;
  global.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[clock.getTime()]))}static now(){return clock.getTime()}};
  const mount=async(ready=true,signedIn=true)=>act(async()=>{ui=create(React.createElement(Greeting,{ready,signedIn,font:true,storage}))});
  const failClosed=()=>assert.equal(ui.root.findAllByType("Modal").length,0);
  const foreground=async()=>act(async()=>{for(const listener of listeners)listener("active")});
  try{
    await mount(false);failClosed();assert.equal(reads+writes,0);
    await act(async()=>ui.update(React.createElement(Greeting,{ready:true,signedIn:true,font:true,storage})));
    failClosed();assert.equal(reads+writes,0);
    clock=day;await foreground();
    assert.equal(ui.root.findAllByType("Modal").length,1);assert.equal(writes,1);
    assert.equal(played,1);assert.equal(mode.interruptionMode,"mixWithOthers");assert.equal(mode.playsInSilentMode,false);assert.equal(mode.shouldPlayInBackground,false);
    await act(async()=>ui.root.findByProps({accessibilityLabel:"Mute Christmas Music"}).props.onPress());
    assert.equal(paused,1);
    await act(async()=>ui.root.findByProps({accessibilityLabel:"Play Christmas Music"}).props.onPress());assert.equal(played,2);
    await act(async()=>{for(const listener of listeners)listener("background")});assert.equal(paused,2);
    assert(ui.root.findByProps({accessibilityLabel:"Play Christmas Music"}));
    const continueButton=ui.root.findByProps({accessibilityLabel:"Continue to My Library"});
    await act(async()=>continueButton.props.onPress());
    failClosed();assert.equal(released,1);assert.equal(subRemoved,1);await foreground();failClosed();assert.equal(writes,1);
    await act(async()=>ui.unmount());await mount();failClosed();assert.equal(writes,1);
    await act(async()=>ui.unmount());clock=new RealDate(2027,11,25);await mount(true,false);
    assert.equal(ui.root.findAllByType("Modal").length,1);assert.equal(writes,2);
    assert(ui.root.findByProps({accessibilityLabel:"Continue"}));
    await act(async()=>ui.root.findByType("Modal").props.onRequestClose());failClosed();
    await act(async()=>ui.unmount());ui=null;
    assert.equal(listeners.size,0);
  }finally{
    if(ui)await act(async()=>ui.unmount());
    global.Date=RealDate;
  }
  // Browser autoplay may be blocked, but an explicit play gesture must succeed.
  const prevAudio=global.Audio;let webPlays=0,webPauses=0,webDisposed=false;
  global.Audio=class{addEventListener(){}removeEventListener(){}play(){webPlays++;return webPlays===1?Promise.reject(Error("Autoplay blocked")):Promise.resolve()}pause(){webPauses++}removeAttribute(){webDisposed=true}load(){}};
  try{
    rn.Platform.OS="web";const states=[];const {createChristmasMusic}=load("christmasMusic.js",{"react-native":rn,"expo-audio":audioMock,"expo-asset":{Asset:{fromModule:()=>({uri:"test.mp3"})}}});
    const music=createChristmasMusic(v=>states.push(v));assert.equal(await music.play(),false);assert.deepEqual(states,[false]);
    await music.toggle();assert.equal(states.at(-1),true);music.close();assert(webDisposed);assert.equal(webPauses,1);
  }finally{global.Audio=prevAudio}
  console.log("PASS Silent Night native autoplay, mute/replay, background pause, dismissal cleanup and web autoplay fallback");
  console.log("PASS Christmas greeting local date, once-per-year persistent claim, concurrent claim, no storage outside Christmas, foreground appearance, dismiss and restart, signed-out and signed-in, storage failure");
})().catch(e=>{console.error(e);process.exitCode=1});
