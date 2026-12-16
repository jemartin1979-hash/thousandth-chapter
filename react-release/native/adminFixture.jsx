import React from "react";
import {Context,colors} from "./ui";
import {LiveAdminSection,writeAdmin} from "./Admin";
export {writeAdmin};
export function AdminFixture({account,section,read,send}){
 return <Context.Provider value={{account,t:colors({theme:"Classic"}),route:{adminSection:section},remember:()=>{},scrollPositions:{current:{}},overlays:{current:[]}}}><LiveAdminSection key={section} section={section} read={read} send={send}/></Context.Provider>;
}
