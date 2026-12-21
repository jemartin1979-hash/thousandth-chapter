import React from "react";
import {Context,colors} from "./ui";
import {LiveAdminSection,AdminSection,writeAdmin} from "./Admin";
export {writeAdmin};
export function AdminFixture({account,section,read,send}){
 return <Context.Provider value={{account,t:colors({theme:"Classic"}),route:{adminSection:section},remember:()=>{},scrollPositions:{current:{}},overlays:{current:[]}}}><LiveAdminSection key={section} section={section} read={read} send={send}/></Context.Provider>;
}

export function DraftAdminFixture({section,account,repo}){
 const [data,setData]=React.useState(()=>repo.snapshot());
 const scrollPositions=React.useRef({}),overlays=React.useRef([]);
 const save=async change=>{const result=await repo.edit(data.revision,change);setData(result);return result};
 return <Context.Provider value={{account,data,save,t:colors({theme:"Classic"}),route:{adminSection:section},remember:()=>{},busy:false,scrollPositions,overlays}}><AdminSection key={section} section={section}/></Context.Provider>;
}
