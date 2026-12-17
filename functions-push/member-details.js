"use strict";
const methods={password:"Email","google.com":"Google","apple.com":"Apple"};
const ms=value=>{
 try{const n=typeof value?.toMillis==="function"?value.toMillis():value instanceof Date?value.getTime():typeof value==="string"?Date.parse(value):value;
 return Number.isSafeInteger(n)&&n>0&&n<=Date.now()?n:null}catch{return null}
};
const providers=user=>user?[...new Set((user.providerData||[]).map(p=>methods[p.providerId]).filter(Boolean))]:null;
const fullName=p=>typeof p?.firstName==="string"&&p.firstName.trim().length>0&&p.firstName.trim().length<=60&&typeof p?.lastName==="string"&&p.lastName.trim().length>0&&p.lastName.trim().length<=60;
function onboardingStatus(grant,settings,bookCount){
 // Existing accounts may have completed setup before entry markers existed.
 // A completed saved setup, or an existing cloud book with a complete profile,
 // is historical evidence. Missing data is unknown rather than failure.
 const entered=ms(grant.appEnteredAtMs);
 if(!settings)return entered?"unknown":"unknown";
 const saved=settings.onboardingComplete===true;
 const historical=Number.isSafeInteger(bookCount)&&bookCount>0;
 const complete=fullName(settings.userProfile);
 if((entered||saved||historical)&&(settings.profileSetupSkipped===true&&!complete||settings.librarySetupSkipped===true))return "skipped";
 if(complete&&settings.onboardingComplete!==false&&(entered||saved||historical))return "complete";
 if(settings.onboardingComplete===false||!complete&&(!entered&&!historical))return "incomplete";
 return "unknown";
}
async function lastBookActivity(db,uid){
 try{const page=await db.collection("users/"+uid+"/bookChangesV1").orderBy("lastSavedAt","desc").limit(1).get();
 return ms(page.docs[0]?.data()?.lastSavedAt)}catch{return null}
}
function memberActivity(grant,user,settings,count,lastBookAtMs){
 const active=ms(grant.appLastActiveAtMs);
 return {signInMethods:providers(user),lastActiveAtMs:active,lastSignInAtMs:ms(user?.metadata?.lastSignInTime),
  enteredAppAtMs:ms(grant.appEnteredAtMs),onboarding:onboardingStatus(grant,settings,count),lastBookAtMs};
}
module.exports={memberActivity,lastBookActivity,onboardingStatus,providers};
