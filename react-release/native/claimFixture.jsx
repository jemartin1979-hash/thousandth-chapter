import React from "react";
import {ClaimAccount,claimRoute} from "./ClaimAccount";
import {Context,colors} from "./ui";
export {claimRoute};
export function ClaimFixture({service}){return <Context.Provider value={{t:colors({theme:"Lavender"})}}><ClaimAccount service={service}/></Context.Provider>;}
