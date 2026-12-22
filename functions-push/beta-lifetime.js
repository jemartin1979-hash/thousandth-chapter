"use strict";
const {createHash}=require("node:crypto");
// Only call inside the first verified OWNER-approved beta admission
// transaction, before any other writes. Do not use from sign-in alone.
// Never overwrite a previous entitlement or any billing history, including an
// intentional Free downgrade, existing store contract or a revoked receipt.
async function stageInitialBetaLifetime(tx,db,uid,now=Date.now()){
 const key=createHash("sha256").update("production:ttc-beta:"+uid).digest("hex");
 const purchases=db.collection("billingPurchases"),receipt=purchases.doc(key),grant=db.doc("subscriptionEntitlements/"+uid);
 const [existing,projected,history]=await Promise.all([tx.get(receipt),tx.get(grant),tx.get(purchases.where("uid","==",uid))]);
 if(existing.exists||projected.exists||history.docs.length)return false;
 const row={uid,membershipType:"betaTester",environment:"production",store:"ttc-beta",checkedAt:now,plan:"lifetime",paidThroughMs:null,revoked:false,input:null,nextCheckMs:null};
 tx.set(receipt,row);
 tx.set(grant,{membershipType:row.membershipType,source:"billing",environment:row.environment,store:row.store,plan:row.plan,paidThroughMs:null,revoked:false,recurringStore:null});
 return true;
}
module.exports={stageInitialBetaLifetime};
