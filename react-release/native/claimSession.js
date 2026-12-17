// Claims are account-scoped. Changing users, signing out, or unmounting
// invalidates pending UI results, even if a later sign-in returns to the same UID.
export function createClaimSession(currentUser){
 let active=true, uid=null, email=null, generation=0;
 const userId=user=>user?.uid||null;
 const userEmail=user=>user?.email?.trim().toLowerCase()||null;
 return {
  observe(user){const next=userId(user),address=userEmail(user);if(next!==uid||address!==email){uid=next;email=address;generation++;}},
  capture(){return {uid,email,generation};},
  current(ticket){
   const user=currentUser();
   return active&&ticket.generation===generation&&ticket.uid===uid&&ticket.email===email&&ticket.uid===userId(user)&&ticket.email===userEmail(user);
  },
  matches(user){const current=currentUser();return active&&!!userId(user)&&userId(user)===userId(current)&&userEmail(user)===userEmail(current);},
  close(){active=false;generation++;}
 };
}
export async function checkClaim({service,account,session,ticket,onRefreshed,onResult}){
 if(!account?.uid||!session.current(ticket)||ticket.uid!==account.uid)return;
 const user=await service.refresh(account);
 if(!session.current(ticket)||user?.uid!==account.uid)return;
 onRefreshed(user);
 if(user.emailVerified!==true){onResult("verify");return;}
 const result=await service.claim(user);
 if(session.current(ticket))onResult(result);
}
