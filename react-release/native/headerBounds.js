import React from "react";
// The banner is shared by account, library and claim screens. Native modal
// coordinates may include the status bar, so retain a conservative clearance
// until measureInWindow has completed.
let clearance=120;
const listeners=new Set();
function publish(value){
 if(!Number.isFinite(value)||value<1)return;
 const next=Math.ceil(value);
 if(next===clearance)return;
 clearance=next;for(const callback of listeners)callback(next);
}
export function measureBanner(node,layout){
 const height=layout?.height;
 if(Number.isFinite(height)&&height>0)publish(height+32);
 node?.measureInWindow?.((_x,y,_w,h)=>{if(Number.isFinite(y)&&Number.isFinite(h)&&h>0)publish(Math.max(h,y+h)+8)});
}
export function useHeaderClearance(){
 const [top,setTop]=React.useState(clearance);
 React.useEffect(()=>{listeners.add(setTop);setTop(clearance);return()=>listeners.delete(setTop)},[]);
 return top;
}
