import React from "react";
import {liveFiles} from "./liveStorage";
import {preferencePatch} from "./enhancementModel";
// One asynchronous private device read after Reader mounts. No write during
// hydration or ordinary rendering; never gate library display on this file.
export function useEnhancementPrefs(uid,enabled){
  const key=uid&&enabled?"ttc-enhancements-v1-"+uid:null;
  const [state,setState]=React.useState(null);
  const latest=React.useRef(null),queue=React.useRef(Promise.resolve());
  React.useEffect(()=>{
    let alive=true;
    latest.current=null;setState(null);
    if(!key)return;
    Promise.resolve().then(()=>liveFiles.read(key)).then(raw=>{
      if(!alive)return;
      let value={};
      try{const parsed=typeof raw==="string"?JSON.parse(raw):raw;if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed))value=parsed}catch{}
      latest.current={key,value};setState(latest.current);
    }).catch(()=>{if(alive){latest.current={key,value:{}};setState(latest.current)}});
    return()=>{alive=false};
  },[key]);
  const patch=React.useCallback(async changes=>{
    if(!key||latest.current?.key!==key)return false;
    const prior=latest.current.value,next=preferencePatch(prior,changes);
    if(next===prior)return true;
    const entry={key,value:next};latest.current=entry;setState(entry);
    const operation=queue.current.catch(()=>{}).then(()=>liveFiles.write(key,JSON.stringify(next)));
    queue.current=operation;
    try{await operation;return true}catch{
      if(latest.current===entry){latest.current={key,value:prior};setState(latest.current)}
      return false;
    }
  },[key]);
  return {prefs:key&&state?.key===key?state.value:null,patch};
}
