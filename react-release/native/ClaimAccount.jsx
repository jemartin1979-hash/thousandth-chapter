import React,{useEffect,useRef,useState} from "react";
import {View,ScrollView,ActivityIndicator} from "react-native";
import {Label,Card,Field,Button,fill,useApp} from "./ui";
import {usableEmail,passwordHint} from "./Enrollment";

const outcomes={
 accepted:["Account Claimed","Your email is verified and your TTC account is approved. You can now sign in to The Thousandth Chapter with this same email and password. Your beta membership is managed separately."],
 unlisted:["Approval Not Found","Use the exact email address that was approved. If this is the right address, contact TTC support before trying again."],
 suspended:["Access Disabled","Your account cannot claim access. Contact TTC support."],
 closed:["Registration Closed","New claims are currently closed. Existing members can still sign in to TTC."],
 pending:["Approval Pending","Your request is awaiting approval."],
 declined:["Approval Declined","Contact TTC support for assistance."],
 verify:["Verify Your Email","Open the verification email and then return here to claim your account."]
};
export function claimRoute(path){return typeof path==="string"&&/^\/claim\/?$/.test(path);}
export function ClaimAccount({service}){
 const {t}=useApp();
 const [account,setAccount]=useState(null),[loaded,setLoaded]=useState(false),[mode,setMode]=useState(""),[form,setForm]=useState("create"),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[confirmation,setConfirmation]=useState(""),[notice,setNotice]=useState(""),[result,setResult]=useState(""),[busy,setBusy]=useState(false);
 const lock=useRef(false),live=useRef(true);
 useEffect(()=>{
  live.current=true;
  const unsubscribe=service.observe(user=>{if(live.current){setAccount(user||null);setLoaded(true);setResult("");}});
  service.registration().then(value=>{if(live.current)setMode(value)}).catch(()=>{if(live.current)setMode("unavailable")});
  return()=>{live.current=false;unsubscribe?.()};
 },[service]);
 async function run(work){
  if(lock.current)return;lock.current=true;setBusy(true);setNotice("");
  try{await work()}catch(e){if(live.current)setNotice(e?.code==="ttc/email-rate-limited"?"Please wait before requesting another verification email.":e?.code==="auth/admin-restricted-operation"?"Account creation is temporarily unavailable. Contact TTC support.":e?.code==="auth/email-already-in-use"?"An account already exists. Choose Sign In To Claim to continue.":e?.code==="auth/invalid-credential"||e?.code==="auth/wrong-password"?"Check your email address and password.":"Unable to complete this request. Please try again.")}
  finally{lock.current=false;if(live.current)setBusy(false)}
 }
 const valid=usableEmail(email)&&(form==="create"?password.length>=8:password.length>0);
 const canCreate=valid&&password===confirmation&&["invite","open"].includes(mode);
 async function create(){
  if(!canCreate)return;
  const user=await service.create(email.trim().toLowerCase(),password);
  setPassword("");setConfirmation("");
  try{await service.verify(user);setNotice("Verification email sent. Check your inbox and spam folder.")}catch(e){setNotice(e?.code==="ttc/email-rate-limited"?"Account created. Please wait before requesting another verification email.":"Account created. Use Resend Verification Email to try again.")}
 }
 async function signIn(){
  if(!valid)return;
  await service.signIn(email.trim().toLowerCase(),password);setPassword("");setConfirmation("");
 }
 async function check(){
  if(!account)return;
  const user=await service.refresh(account);
  if(!user||user.uid!==account.uid)throw Error("Account changed.");
  setAccount(user);
  if(!user.emailVerified){setResult("verify");return;}
  const status=await service.claim(user);
  setResult(Object.hasOwn(outcomes,status)?status:"unlisted");
 }
 const status=result&&outcomes[result];
 return <ScrollView keyboardShouldPersistTaps="handled" style={fill} contentContainerStyle={{padding:16,paddingBottom:30,alignItems:"center"}}>
  <View style={{width:"100%",maxWidth:480,gap:12}}>
   <Card title="Claim Your Approved Account">
    <Label>Use the email address approved for your TTC beta invitation.</Label>
    {!loaded?<View style={{alignItems:"center",padding:12}}><ActivityIndicator color={t.ink}/><Label>Checking account…</Label></View>:account?<>
      <Label bold>{account.email}</Label>
      {status?<><Label bold>{status[0]}</Label><Label>{status[1]}</Label></>:account.emailVerified?<Label>Confirm your approved email to claim your TTC account.</Label>:<Label>Verify your email before claiming access. Check your inbox and spam folder.</Label>}
      {result!=="accepted"&&<Button disabled={busy} tone="save" onPress={()=>run(check)}>{account.emailVerified?"Claim Approved Account":"I’ve Verified My Email"}</Button>}
      {!account.emailVerified&&result!=="accepted"&&<Button disabled={busy} tone="soft" onPress={()=>run(async()=>{await service.verify(account);setNotice("Verification email requested. Check your inbox and spam folder.")})}>Resend Verification Email</Button>}
      {result!=="accepted"&&<Button disabled={busy} tone="soft" onPress={()=>run(async()=>{await service.signOut();setResult("");setForm("create");setEmail("");setPassword("");setConfirmation("")})}>Use A Different Email</Button>}
    </>:<>
     {form==="create"&&mode==="closed"?<Label>Registration is closed. You cannot create a new TTC account right now.</Label>:form==="create"&&!["invite","open"].includes(mode)?<Label>{mode?"Unable to check registration. Refresh this page to try again.":"Checking registration availability…"}</Label>:<>
      <Field title="Approved Email Address" value={email} set={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" maxLength={254} editable={!busy}/>
      <Field title={form==="create"?"New Password":"Password"} value={password} set={setPassword} secureTextEntry autoComplete={form==="create"?"new-password":"current-password"} editable={!busy}/>
      {form==="create"&&<><Field title="Confirm Password" value={confirmation} set={setConfirmation} secureTextEntry autoComplete="new-password" editable={!busy}/><Label>{passwordHint(password,confirmation)}</Label></>}
      <Button tone="save" disabled={busy||(form==="create"?!canCreate:!valid)} onPress={()=>run(form==="create"?create:signIn)}>{form==="create"?"Create Account":"Sign In To Claim"}</Button>
     </>}
     <Button tone="soft" disabled={busy} onPress={()=>{setForm(form==="create"?"signin":"create");setPassword("");setConfirmation("");setNotice("")}}>{form==="create"?"Already Created An Account? Sign In To Claim":"Create A New Account"}</Button>
    </>}
    {!!notice&&<Label>{notice}</Label>}
   </Card>
  </View>
 </ScrollView>;
}
