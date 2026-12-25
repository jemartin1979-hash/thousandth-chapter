import React,{useEffect,useRef,useState} from "react";
import {View,ScrollView,useWindowDimensions,ActivityIndicator} from "react-native";
import {SafeAreaProvider,SafeAreaView} from "react-native-safe-area-context";
import {initializeApp} from "firebase/app";
import {initializeAuth,inMemoryPersistence,browserPopupRedirectResolver,onAuthStateChanged,signInWithEmailAndPassword,signInWithPopup,GoogleAuthProvider,signOut} from "firebase/auth";
import config from "../native/firebase.json";
import {isBetaOwner} from "../native/owner";
import {Context,colors,Label,Field,Button,Card,fill,row} from "../native/ui";
import {Admin,adminSections} from "../native/Admin";
import {pageReads} from "../port/readCache";
const auth=initializeAuth(initializeApp(config,"ttc-private-admin"),{persistence:inMemoryPersistence,popupRedirectResolver:browserPopupRedirectResolver});
const t=colors({theme:"Midnight"});
export default function AdminApp(){
 const [account,setAccount]=useState(undefined),[section,setSection]=useState("App Access"),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[error,setError]=useState(""),[busy,wait]=useState(false);
 const [adminOperationBusy,setAdminOperationBusy]=useState(false);
 const scrollPositions=useRef({}),overlays=useRef([]),{width,height}=useWindowDimensions(),wide=width>=800;
 // The web root needs a definite viewport height; flex alone lets the
 // centered desktop panel size itself to its content and clip every scroll view.
 const viewportHeight=Number.isFinite(height)&&height>0?height:undefined;
 const lock=useRef(false);
 useEffect(()=>onAuthStateChanged(auth,user=>{
   if(user&&!isBetaOwner(user)){setError("Sign in with the verified TTC owner account.");void signOut(auth);setAccount(null);return}
   setAccount(user||null);
 }),[]);
 async function login(google){
   if(lock.current)return;lock.current=true;wait(true);setError("");
   try{if(google)await signInWithPopup(auth,new GoogleAuthProvider());else await signInWithEmailAndPassword(auth,email.trim(),password);}
   catch{setError("Unable to sign in. Use the verified owner account or check your connection.")}
   finally{setPassword("");lock.current=false;wait(false)}
 }
 async function logout(){if(account){pageReads.invalidate(account,"admin");pageReads.invalidate(account,"maintenance");}await signOut(auth);setSection("App Access");}
 const route={name:"Private Admin",navKey:section,adminSection:section};
 return <SafeAreaProvider style={{...fill,minHeight:0,height:viewportHeight}}><Context.Provider value={{account,t,route,remember:()=>{},scrollPositions,overlays,setAdminOperationBusy}}><SafeAreaView testID="admin-viewport" style={{...fill,minHeight:0,height:viewportHeight,maxHeight:viewportHeight,backgroundColor:t.paper,overflow:"hidden"}}>
  <View style={{flexShrink:0,borderBottomWidth:1,borderColor:t.gold,backgroundColor:t.card,padding:16,...row,justifyContent:"space-between",flexWrap:"wrap"}}>
   <View style={{flex:1,minWidth:220}}><Label big literary>The Thousandth Chapter</Label><Label style={{fontSize:13}}>Private owner console</Label></View>
   {!!account&&<Button tone="soft" disabled={adminOperationBusy} onPress={logout}>Sign Out</Button>}
  </View>
  {account===undefined?<ActivityIndicator/>:!account?<ScrollView style={{...fill,minHeight:0}} contentContainerStyle={{flexGrow:1,justifyContent:"center",alignItems:"center",padding:14}}><View style={{width:"100%",maxWidth:440}}><Card title="Owner Sign In">
   <Field title="Email" value={email} set={setEmail} autoCapitalize="none" keyboardType="email-address" editable={!busy}/>
   <Field title="Password" value={password} set={setPassword} secureTextEntry editable={!busy}/>
   <Button disabled={busy||!email.trim()||!password} onPress={()=>login(false)}>Sign In</Button>
   <Button tone="soft" disabled={busy} onPress={()=>login(true)}>Continue with Google</Button>
   {!!error&&<Label color={t.negative}>{error}</Label>}
  </Card></View></ScrollView>:<View style={{...fill,flexDirection:wide?"row":"column",minHeight:0,minWidth:0,overflow:"hidden"}}>
   <View style={{width:wide?248:"100%",flexShrink:0,minHeight:0,backgroundColor:t.card,borderColor:t.line,borderRightWidth:wide?1:0,borderBottomWidth:wide?0:1,padding:10}}>
    <ScrollView style={wide?{...fill,minHeight:0}:{flexGrow:0,flexShrink:0}} horizontal={!wide} showsHorizontalScrollIndicator={!wide} contentContainerStyle={{gap:6}}>{adminSections.map(name=><Button key={name} selected={section===name} tone="soft" disabled={adminOperationBusy} onPress={()=>setSection(name)}>{name}</Button>)}</ScrollView>
   </View>
   <View testID="admin-content-viewport" style={{...fill,minHeight:0,minWidth:0,maxWidth:1180,alignSelf:"stretch",overflow:"hidden",paddingTop:8}}><View style={{paddingHorizontal:14,paddingBottom:7}}><Label big>{section}</Label></View><View style={{...fill,minHeight:0,minWidth:0,overflow:"hidden"}}><Admin key={section} section={section}/></View></View>
  </View>}
 </SafeAreaView></Context.Provider></SafeAreaProvider>
}
