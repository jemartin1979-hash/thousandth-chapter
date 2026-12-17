"use strict";
const {createHash}=require("node:crypto");
const URL="https://app.thethousandthchapter.com/";
const TEMPLATES=Object.freeze({
 welcome:["Welcome to the beta","Welcome to The Thousandth Chapter! Your beta account is ready. Sign in with the email address that was approved, complete your profile and library setup, and start adding books."],
 setup:["Finish setting up your library","We noticed you may still need to finish setting up your library. Sign in with your approved email, save your profile, and follow the remaining setup steps. If you have already finished, thank you!"],
 signin:["Need help signing in?","Use the same approved email address and sign-in method you used when registering. If you signed up using email and password, choose Forgot Password on the sign-in page if needed. Please contact support if you cannot access your library."],
 checkin:["How is your beta testing going?","Thank you for helping test The Thousandth Chapter! Have you encountered any problems or found anything that could be improved? Please let us know so we can make the app better."]
});
const hash=s=>createHash("sha256").update(s).digest("hex");
async function memberEmail(request,{auth,db,requireOwner,reject,deliver,now=Date.now}){
 await requireOwner(request,{auth,db,fail:reject});
 const {action,uid,email,template}=request.data||{};
 const validEmail=typeof email==="string"&&email.length<=254&&/^\S+@\S+\.\S+$/.test(email)&&!email.includes("/");
 if(!["previewMemberEmail","sendMemberEmail"].includes(action)||typeof uid!=="string"||!/^[a-zA-Z0-9_-]{1,128}$/.test(uid)||!validEmail||!Object.hasOwn(TEMPLATES,template)||Object.keys(request.data).some(k=>!["action","uid","email","template"].includes(k)))reject("invalid-argument","Choose a tester and a predefined email.");
 const user=await auth.getUser(uid).catch(e=>{if(e.code==="auth/user-not-found")return null;throw e});
 const address=email.trim().toLowerCase(),member=db.doc("approvedUsers/"+uid);
 const matches=row=>row?.enabled===true&&!row.deleting&&(!row.email||row.email.toLowerCase()===address);
 if(!user||user.disabled||!user.emailVerified||user.email?.toLowerCase()!==address)reject("failed-precondition","The verified tester account changed.");
 const [subject,message]=TEMPLATES[template],text=message+"\n\nOpen your library: "+URL+"\n\nNeed help? Contact support@thethousandthchapter.com.\n\nThank you,\nThe Thousandth Chapter";
 if(action==="previewMemberEmail"){
  if(!matches((await member.get()).data()))reject("failed-precondition","Tester access changed.");
  return {email:address,subject,text};
 }
 const time=now(),day=new Date(time).toISOString().slice(0,10),id=hash(uid+":"+address+":"+template+":"+day);
 const log=db.doc("adminEmailIssues/admin-member-"+id),quota=db.doc("invitationEmailLimits/adminMember-global-"+day);
 const reservation=await db.runTransaction(async tx=>{
  const [grant,prior,cap]=await Promise.all([tx.get(member),tx.get(log),tx.get(quota)]);
  if(!matches(grant.data()))reject("failed-precondition","Tester access changed.");
  if(prior.exists)return {status:prior.data().status,duplicate:true};
  const count=cap.data()?.count||0;
  if(count>=10)reject("resource-exhausted","Daily tester email limit reached.");
  tx.set(quota,{day,count:count+1});
  tx.set(log,{type:"adminMemberMessage",uid,email:address,template,day,status:"sending",createdAt:time});
  return null;
 });
 if(reservation)return reservation;
 let status="unknown";
 try{status=await deliver({email:address,subject,text,id});if(!["accepted","rejected","unknown"].includes(status))status="unknown"}catch{}
 await log.set({status,updatedAt:now()},{merge:true});
 return {status,duplicate:false};
}
module.exports={memberEmail,TEMPLATES};
