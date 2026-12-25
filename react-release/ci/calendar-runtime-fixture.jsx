// Test-only isolated entry. No account, credentials, Firestore, or production writes.
import React,{useState} from "react";
import {View,Text} from "react-native";
import {registerRootComponent} from "expo";
import {Context,colors,Button} from "../native/ui";
import {DateField,DateSelection} from "../native/DateSelection";
import {Popup} from "../native/Popup";
import {Publication} from "../native/PublicationEditor";
function Fixture(){
 const [date,setDate]=useState("2024-02-29"),[publication,setPublication]=useState(false),[published,savePublished]=useState("2024-02-29"),[sheet,setSheet]=useState(false),[calendar,setCalendar]=useState(false);
 const t=colors();
 const original=<Popup title="Existing editing popup" close={()=>setSheet(false)}>
  <DateField title="Memory Date" value={date} idPrefix="nested-field" onOpen={()=>setCalendar(true)}/>
 </Popup>;
 return <Context.Provider value={{t,data:{settings:{},books:[]}}}>
  <View style={{flex:1,padding:12,gap:12,backgroundColor:t.paper}}>
   <Text style={{color:t.ink}}>TTC calendar runtime fixture</Text>
   {publication?<Publication value={published} apply={v=>{savePublished(v);setPublication(false)}} cancel={()=>setPublication(false)}/>:<>
    <DateField title="Acquired Date" value={date} apply={setDate} idPrefix="acquired"/>
    <Button onPress={()=>setPublication(true)}>Edit Publication</Button>
    <Text testID="publication-value">{published}</Text>
    <Button onPress={()=>setSheet(true)}>Open editing popup</Button>
    {sheet&&<DateSelection active={calendar} fallback={original} value={date} title="Memory Date" maximumDate="2026-12-24" idPrefix="nested-date"
      apply={v=>{setDate(v);setCalendar(false)}} close={()=>setCalendar(false)}/>}
   </>}
  </View>
 </Context.Provider>;
}
registerRootComponent(Fixture);
