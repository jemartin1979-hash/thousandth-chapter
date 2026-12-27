import React from "react";
import {Text} from "react-native";
import {registerRootComponent} from "expo";
import {File,Paths} from "expo-file-system";
import {readConnection,installPreviewVault,sharedInventoryPreview} from "../native/sharing";
import {nativeVault} from "../native/previewVault";
const result=new File(Paths.document,"check.txt");
async function test(){
 const vault=nativeVault();
 installPreviewVault(vault);
 const account={uid:"testuser",getIdToken:async()=>"fixture"};
 const {connections}=await readConnection(account,{action:"list",sharedSync:1});
 const grant=connections[0],id=grant.id;
 const rows=await Promise.all([...["recent","reading","tbr","wishlist","finished"].map(kind=>readConnection(account,{action:"homeRow",id,kind,preview:true})),sharedInventoryPreview(account,{...grant,canOpen:true})]);
 const pos=await vault.position(account.uid,id,"recent");
 const x=pos.read();pos.write(299);
 if(rows.some(r=>r.books.length!==20||r.books[0].title!=="Résumé 📚"||r.books[0].cover!=="data:image/png;base64,abcd"))throw Error("Incorrect shelf");
 return "grants="+globalThis.grants+" rows="+(globalThis.rows||0)+" position="+x;
}
function Probe(){
 const [line,set]=React.useState("starting");
 React.useEffect(()=>{test().catch(e=>"ERROR "+e.message).then(s=>{result.write(s);set(s)})},[]);
 return <Text style={{marginTop:120}}>{line}</Text>;
}
registerRootComponent(Probe);
