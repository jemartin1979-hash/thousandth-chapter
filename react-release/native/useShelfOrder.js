import React,{useLayoutEffect,useRef} from "react";
import {reconcileShelfOrder} from "./shelfClock";

// Store only an offset, never book identifiers. Flush on unmount or background
// and checkpoint long foreground sessions without writing on every animation frame.
export function useSavedOffset(key,get,offset,viewport,width,move,AppState){
 const latest=useRef(null);
 latest.current={move,width,viewport};
 React.useEffect(()=>{
  if(!key||!get||!viewport)return;
  let alive=true,slot,last=NaN;
  const save=()=>{
   if(!slot||last===offset.current||!Number.isFinite(offset.current))return;
   try{slot.write(offset.current);last=offset.current}catch{}
  };
  Promise.resolve().then(()=>get(...JSON.parse(key))).then(f=>{
   if(!alive||!f)return;
   slot=f;
   const value=f.read(),now=latest.current;
   if(value>0&&value<now.width&&offset.current<12)now.move(value);
  }).catch(()=>{});
  const sub=AppState.addEventListener("change",s=>{if(s!=="active")save()});
  const timer=setInterval(save,15000);
  return ()=>{alive=false;clearInterval(timer);sub?.remove();save()};
 },[key,get,!!viewport]);
}
const same=(a,b)=>a.length===b.length&&a.every((key,i)=>key===b[i]);

// Keep the ring identity separate from the latest book props. Metadata and
// cover updates flow into the existing keyed cells, without resetting motion.
// Commit the new position and ordered strip together before the next frame.
export function useShelfOrder(children,offset,viewport,loop,position){
 const nodes=React.Children.toArray(children),incoming=nodes.map(n=>n.key);
 const byKey=new Map(nodes.map(n=>[n.key,n]));
 const committed=useRef({incoming:[],keys:[],loop:false});
 const last=committed.current;
 const changed=!same(last.incoming,incoming)||last.loop!==loop;
 const plan=changed?reconcileShelfOrder(last.keys,incoming,offset.current,viewport,loop):{keys:last.keys,offset:offset.current};
 useLayoutEffect(()=>{
  if(!changed)return;
  committed.current={incoming,keys:plan.keys,loop};
  if(plan.offset!==offset.current)position(plan.offset);
 });
 return plan.keys.map(k=>byKey.get(k)).filter(Boolean);
}
