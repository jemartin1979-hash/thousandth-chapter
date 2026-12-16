// Compiled release mode; 060 review packages remain isolated. For beta builds
// app.config.js requires existing production identity and verified version codes.
export const betaCandidate=process.env.EXPO_PUBLIC_TTC_RELEASE_CHANNEL==="beta";
export function checkIdentity(user,{beta=betaCandidate,ownerCheck}={}){
 if(!user||user.isAnonymous||typeof user.uid!=="string"||!/^[a-zA-Z0-9_-]+$/.test(user.uid)||!user.email)return "unlisted";
 if(!beta&&!ownerCheck?.(user))return user.emailVerified===false?"verify":"owner";
 if(user.emailVerified!==true)return "verify";
 return null;
}
