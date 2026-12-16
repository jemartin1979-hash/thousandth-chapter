import React,{useState} from "react";
import {View,Platform,Linking} from "react-native";
import {Card,Label,Button,row,fill,useApp} from "./ui";
import {Popup} from "./Popup";
import {expo} from "../app.json";
export function ApplicationUpdates(){
  const [visible,show]=useState(false);
  const build=String(Platform.OS==="ios"?expo.ios.buildNumber:expo.android.versionCode).padStart(3,"0");
  return <Card title="Application Updates" gap={3}>
    <View style={row}><Label style={fill}>Version {expo.version} · Build {build}</Label><Button small tone="soft" onPress={()=>show(true)}>Check for Updates</Button></View>
    {visible&&<Popup title="Application Updates" close={()=>show(false)}>
      <Label>Installed build: {build}</Label>
      <Label>Install updates through the same distribution channel used for this app. Automatic update checks are not available for this build.</Label>
      <View style={row}><Button small tone="soft" onPress={()=>show(false)}>Close</Button></View>
    </Popup>}
  </Card>;
}
