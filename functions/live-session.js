"use strict";
// A verified token alone is insufficient: it may predate a disabled account,
// password reset, email change, or refresh-token revocation. This check is
// invoked at subscription/access boundaries, not on cached UI navigation.
async function requireLiveIdentity(request,{auth,reject}){
 const session=request.auth,uid=session?.uid,token=session?.token;
 const deny=(status)=>reject("permission-denied","Sign in again to confirm library access.",{sessionDenied:true,status});
 if(!uid||!/^[a-zA-Z0-9_-]+$/.test(uid)||!token)deny("unavailable");
 if(token.email_verified!==true||typeof token.email!=="string")deny("verify");
 let user;
 try{user=await auth.getUser(uid)}catch(e){
  if(e?.code==="auth/user-not-found")deny("suspended");
  throw e;
 }
 if(user.disabled)deny("suspended");
 if(!user.emailVerified||!user.email||user.email.trim().toLowerCase()!==token.email.trim().toLowerCase())deny("verify");
 const after=Date.parse(user.tokensValidAfterTime);
 if(!Number.isFinite(after)||!Number.isSafeInteger(token.auth_time)||token.auth_time*1000<after)deny("unavailable");
 return uid;
}
// Align callable approval checks with the Phase 3 rules candidate. Old records
// without the deletion flag remain compatible; malformed flags fail closed.
const activeApproval=grant=>grant?.enabled===true&&(grant.deleting===undefined||grant.deleting===false);
async function withLiveIdentity(request,services,handler){
 await requireLiveIdentity(request,services);
 return handler(request);
}
async function requireApprovedRecord(request,{auth,db,reject}){
 const uid=await requireLiveIdentity(request,{auth,reject});
 const grant=await db.doc("approvedUsers/"+uid).get();
 if(!activeApproval(grant.data()))reject("permission-denied","Sign in again to confirm library access.",{sessionDenied:true,status:grant.exists?"suspended":"unlisted"});
 return {uid,grant};
}
async function requireApprovedSession(request,services){return (await requireApprovedRecord(request,services)).uid;}
module.exports={requireLiveIdentity,requireApprovedSession,requireApprovedRecord,activeApproval,withLiveIdentity};
