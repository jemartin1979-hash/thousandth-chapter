'use strict';
const {OWNER_UID}=require('./beta-owner');


const emailPattern=/^[a-z0-9.!#$%&'*+=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,63}$/i;

function normalizedEmail(raw){
 const email=typeof raw==='string'?raw.trim().toLowerCase():'';
 return email.length<=254&&emailPattern.test(email)?email:null;
}
function ownerApprovedRoster(roster,email){
 return roster?.status==='approved'&&roster.approvedBy===OWNER_UID&&roster.email===email;
}
function ownerPendingInvite(invite,email,now){
 return invite?.createdBy===OWNER_UID&&invite.email===email&&invite.status==='pending'&&
  typeof invite.expiresAt==='number'&&Number.isFinite(invite.expiresAt)&&invite.expiresAt>now;
}

// Runs only as an Identity Platform beforeCreate event, never as a public
// callable. A successful check allows an identity to be created; it does NOT
// mark email verified, approve access, create grants, or change entitlements.
async function enforceBetaAuthAdmission(event,{db,fail,now=Date.now,report=()=>{}}){
 const deny=()=>{report('denied');return fail('permission-denied','Account creation is restricted during the TTC beta. Contact TTC support.');};
 const user=event?.data;
 const type=typeof event?.eventType==='string'?event.eventType:'';
 const match=/^providers\/cloud\.auth\/eventTypes\/user\.beforeCreate:([^:]+)$/.exec(type);
 const provider=match?.[1];
 const email=normalizedEmail(user?.email);
 // During beta only email/password account claiming may create identities.
 // Existing Google/Apple sign-in or provider linking is not a creation event.
 // No new Google, Apple, anonymous, phone, custom, tenant or unknown identity.
 if(!user?.uid||user.disabled||user.tenantId||!email||provider!=='password')return deny();
 if(event.credential?.providerId&&event.credential.providerId!==provider)return deny();
 // Password signup must be able to start the existing verification flow.
 // Only the separate verified-email claim transaction can grant TTC access.
 // Missing config is the existing invite-only default. Closed or an
 // unexpected/malformed explicit mode fails closed. Open still does not
 // mean public self-registration during closed beta.
 let eligible=false;
 try{
  const config=(await db.doc('appConfig/registration').get()).data();
  if(!config||['invite','open'].includes(config.mode)){
   const entry=(await db.doc('betaTesterRoster/'+email).get()).data();
   // A removed or already claimed roster entry supersedes old invitations.
   if(entry)eligible=ownerApprovedRoster(entry,email);
   else{
    const invite=(await db.doc('invitations/'+email).get()).data();
    eligible=ownerPendingInvite(invite,email,now());
   }
  }
 }catch{
  report('unavailable');
  return fail('unavailable','Account creation is temporarily unavailable. Try again later.');
 }
 if(!eligible)return deny();
 report('allowed');
}
module.exports={enforceBetaAuthAdmission,ownerApprovedRoster,ownerPendingInvite};
