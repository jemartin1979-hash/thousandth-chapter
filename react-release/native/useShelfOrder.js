import React,{useLayoutEffect,useRef} from "react";
import {reconcileShelfOrder} from "./shelfClock";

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
