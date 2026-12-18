import {KeyboardAwareScroll} from "./KeyboardAwareScroll";
import React,{useEffect,useRef,useState} from "react";
import {View,ScrollView,ActivityIndicator} from "react-native";
import {Label,Card,Field,Button,fill,useApp} from "./ui";
import {usableEmail,passwordHint} from "./Enrollment";
import {createClaimSession,checkClaim} from "./claimSession";

const outcomes={
 accepted:["Account Claimed","Your email is verified and your TTC account is approved. You can now sign in to The Thousandth Chapter with this same email and password. Your beta membership is managed separately."],
 unlisted:["Approval Not Found","Use the exact email address that was approved. If this is the right address, contact TTC support before trying again."],
 suspended:["Access Disabled","Your account cannot claim access. Contact TTC support."],
 closed:["Registration Closed","New claims are currently closed. Existing members can still sign in to TTC."],
 pending:["Approval Pending","Your request is awaiting approval."],
 declined:["Approval Declined","Contact TTC support for assistance."],
 verify:["Verify Your Email","Open the verification email and then return here to claim your account."],
 unavailable:["Unable To Confirm Approval","Your approval could not be confirmed. Reconnect and try again."]
};
export function claimRoute(path){return typeof path==="string"&&/^\/claim\/?$/.test(path);}
export function ClaimAccount({service}){
 const {t}=useApp();
 const [account,setAccount]=useState(null),[loaded,setLoaded]=useState(false),[mode,setMode]=useState(""),[form,setForm]=useState("create"),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[confirmation,setConfirmation]=useState(""),[notice,setNotice]=useState(""),[result,setResult]=useState(""),[busy,setBusy]=useState(false);
 const lock=useRef(null),live=useRef(true),sessionRef=useRef(null),noticeOwner=useRef(null);
 useEffect(()=>{
  live.current=true;
  const session=createClaimSession(service.currentUser);
  sessionRef.current=session;lock.current=null;setBusy(false);
  let active=true;
  const unsubscribe=service.observe(user=>{
   if(!active)return;
   const previous=session.capture().generation;
   session.observe(user);
   setAccount(user||null);setLoaded(true);
   if(previous!==session.capture().generation){
    const owner=noticeOwner.current;
    setResult("");setPassword("");setConfirmation("");
    // A create/verify response can precede the auth observer. Retain a notice
    // only when it was explicitly scoped to the account being observed.
    if(!owner||owner.uid!==user?.uid||owner.email!==user?.email){noticeOwner.current=null;setNotice("");}
   }
  });
  service.registration().then(value=>{if(active)setMode(value)}).catch(()=>{if(active)setMode("unavailable")});
  return()=>{active=false;live.current=false;session.close();unsubscribe?.()};
 },[service]);
 async function run(work){
  if(lock.current||!sessionRef.current)return;
  const session=sessionRef.current,ticket=session.capture();
  const task={};lock.current=task;setBusy(true);noticeOwner.current=null;setNotice("");
  try{await work(session,ticket)}catch(e){if(session.current(ticket))setNotice(e?.code==="ttc/email-rate-limited"?"Please wait before requesting another account email.":form==="create"&&["auth/admin-restricted-operation","auth/blocking-function-error-response","auth/internal-error"].includes(e?.code)?"Account creation is restricted during the beta. Use your approved email or contact TTC support if the problem continues.":e?.code==="auth/email-already-in-use"?"An account already exists. Choose Sign In To Claim to continue.":e?.code==="auth/invalid-credential"||e?.code==="auth/wrong-password"?"Check your email address and password.":"Unable to complete this request. Please try again.")}
  finally{if(lock.current===task){lock.current=null;if(live.current&&sessionRef.current===session)setBusy(false)}}
 }
 const valid=usableEmail(email)&&(form==="recover"|| (form==="create"?password.length>=8:password.length>0));
 const canCreate=valid&&password===confirmation&&["invite","open"].includes(mode);
 function accountNotice(session,user,message){
  if(session.matches(user)){noticeOwner.current={uid:user.uid,email:user.email};setNotice(message);}
 }
 async function create(session,ticket){
  if(!canCreate||!session.current(ticket))return;
  const user=await service.create(email.trim().toLowerCase(),password);
  if(!session.matches(user))return;
  setPassword("");setConfirmation("");
  try{
   await service.verify(user);
   accountNotice(session,user,"Verification email sent. Check your inbox and spam folder.");
  }catch(e){accountNotice(session,user,e?.code==="ttc/email-rate-limited"?"Account created. Please wait before requesting another verification email.":"Account created. Use Resend Verification Email to try again.")}
 }
 async function signIn(session,ticket){
  if(!valid||!session.current(ticket))return;
  await service.signIn(email.trim().toLowerCase(),password);
 }
 async function recover(session,ticket){
  if(!valid||!session.current(ticket))return;
  await service.recover(email.trim().toLowerCase());
  if(session.current(ticket)){setForm("signin");setPassword("");setConfirmation("");setNotice("If this email has an account, check your inbox and spam folder for reset instructions.");}
 }
 async function check(session,ticket){
  await checkClaim({service,account,session,ticket,onRefreshed:setAccount,onResult:status=>setResult(Object.hasOwn(outcomes,status)?status:"unavailable")});
 }
 async function resend(session,ticket){
  if(!session.current(ticket)||account?.uid!==ticket.uid)return;
  await service.verify(account);
  if(session.current(ticket))accountNotice(session,account,"Verification email requested. Check your inbox and spam folder.");
 }
 async function switchAccount(session,ticket){
  if(!session.current(ticket))return;
  await service.signOut();
  if(live.current&&sessionRef.current===session&&!service.currentUser()){setResult("");setForm("signin");setEmail("");setPassword("");setConfirmation("");}
 }
 const status=result&&outcomes[result];
 return <KeyboardAwareScroll keyboardShouldPersistTaps="handled" style={fill} contentContainerStyle={{padding:16,paddingBottom:30,alignItems:"center"}}>
  <View style={{width:"100%",maxWidth:480,gap:12}}>
   <Card title="Claim Your Approved Account">
    <Label>Use the email address approved for your TTC beta invitation.</Label>
    {!loaded?<View style={{alignItems:"center",padding:12}}><ActivityIndicator color={t.ink}/><Label>Checking account…</Label></View>:account?<>
      <Label bold>{account.email}</Label>
      {status?<><Label bold>{status[0]}</Label><Label>{status[1]}</Label></>:account.emailVerified?<Label>Confirm your approved email to claim your TTC account.</Label>:<Label>Verify your email before claiming access. Check your inbox and spam folder.</Label>}
      {result!=="accepted"&&<Button disabled={busy} tone="save" onPress={()=>run(check)}>{account.emailVerified?"Claim Approved Account":"I’ve Verified My Email"}</Button>}
      {!account.emailVerified&&result!=="accepted"&&<Button disabled={busy} tone="soft" onPress={()=>run(resend)}>Resend Verification Email</Button>}
      {result==="accepted"&&<Button disabled={busy} tone="save" onPress={()=>{const session=sessionRef.current,ticket=session?.capture();if(ticket?.uid===account?.uid&&session.current(ticket))service.openApp()}}>Continue To App</Button>}
      <Button disabled={busy} tone="soft" onPress={()=>run(switchAccount)}>Use A Different Email</Button>
    </>:<>
     {form==="create"&&mode==="closed"?<Label>Registration is closed. You cannot create a new TTC account right now.</Label>:form==="create"&&!["invite","open"].includes(mode)?<Label>{mode?"Unable to check registration. Refresh this page to try again.":"Checking registration availability…"}</Label>:<>
      <Field title="Approved Email Address" value={email} set={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" maxLength={254} editable={!busy}/>
      {form!=="recover"&&<Field title={form==="create"?"New Password":"Password"} value={password} set={setPassword} secureTextEntry autoComplete={form==="create"?"new-password":"current-password"} editable={!busy}/>}
      {form==="create"&&<><Field title="Confirm Password" value={confirmation} set={setConfirmation} secureTextEntry autoComplete="new-password" editable={!busy}/><Label>{passwordHint(password,confirmation)}</Label></>}
      <Button tone="save" disabled={busy||(form==="create"?!canCreate:!valid)} onPress={()=>run(form==="create"?create:form==="recover"?recover:signIn)}>{form==="create"?"Create Account":form==="recover"?"Request Password Reset":"Sign In To Claim"}</Button>
     </>}
     <Button tone="soft" disabled={busy} onPress={()=>{setForm(form==="create"||form==="recover"?"signin":"create");setPassword("");setConfirmation("");setNotice("")}}>{form==="create"?"Already Created An Account? Sign In To Claim":form==="recover"?"Return To Sign In":"Create A New Account"}</Button>
     {form!=="recover"&&<Button tone="soft" disabled={busy} onPress={()=>{setForm("recover");setPassword("");setConfirmation("");setNotice("")}}>Forgot Password?</Button>}
    </>}
    {!!notice&&<Label>{notice}</Label>}
   </Card>
  </View>
 </KeyboardAwareScroll>;
}
