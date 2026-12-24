'use strict';
// Copy validated local JSON data without serializing megabytes of cover
// strings into new intermediate buffers. This is display-only: preserve the
// repository's existing independent cloud mutation and revision machinery.
function copyStartupSnapshot(value){
 if(value===null||typeof value==="string"||typeof value==="boolean")return value;
 if(typeof value==="number")return Number.isFinite(value)?value:null;
 if(Array.isArray(value))return Array.from(value,v=>v===undefined?null:copyStartupSnapshot(v));
 if(value&&typeof value==="object"&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null))
  return Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined).map(([k,v])=>[k,copyStartupSnapshot(v)]));
 throw Error("Invalid cached startup value.");
}
function scheduleStartupBackground(callback,{schedule=setTimeout,cancel=clearTimeout,idle=globalThis.requestIdleCallback,cancelIdle=globalThis.cancelIdleCallback,delay=400}={}){
 let active=true,timer,job;
 function run(){if(active){active=false;callback();}}
 timer=schedule(()=>{if(!active)return;if(typeof idle==="function"&&typeof cancelIdle==="function"){try{job=idle(run,{timeout:400});}catch{run();}}else run();},delay);
 return ()=>{active=false;if(timer!=null)cancel(timer);if(job!=null&&typeof cancelIdle==="function")cancelIdle(job);};
}
// Permit the actual personal cached routes and the local Manage menu. All
// protected screens are represented by an interactive shell until verified.
function cachedStartupRoute(name,route={}){
 return !route.shared&&!route.snapshot&&!route.filters?.source&&
 (["Home","Library","Book Details","Boxed Set Details","Cover Photo","Signature Photo","My Goals","All Genres"].includes(name)||
 (name==="Manage"&&(!route.section||route.section==="menu")));
}
module.exports={copyStartupSnapshot,scheduleStartupBackground,cachedStartupRoute};
