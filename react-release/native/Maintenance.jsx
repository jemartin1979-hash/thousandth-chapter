import React from "react";
import {Body,Button,Card,Label,row} from "./ui";
import {maintenanceMessage} from "./maintenancePolicy";
export function MaintenanceScreen({message,check,logout}){
 return <Body><Card title="Temporarily Unavailable"><Label>{maintenanceMessage(message)}</Label><View style={row}><Button onPress={check}>Retry</Button><Button onPress={logout}>Sign Out</Button></View></Card></Body>;
}
