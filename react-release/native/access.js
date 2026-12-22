import {firebaseFetch} from "../port/firebaseTransport";
import {count} from "../port/usage";
import { deadline } from "../port/deadline";
import { isBetaOwner, matchesOwnerEmail } from "./owner";
import { mobileMode } from "./plans";
import {betaCandidate,checkIdentity} from "./releaseChannel";
export function entitled(plan, now = Date.now()) {
  return mobileMode(plan, now) === "premium";
}
// Empty request only. The v1.24.3 callable reads the server-verified record.
// Never request scan claims, transfer receipts or purchase reconciliation.
function stop(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}
export async function access(user, beta = betaCandidate, bookFeed = false) {
  if(!beta&&!isBetaOwner(user)){
    if(user?.emailVerified===false&&matchesOwnerEmail(user.email))stop("verify","Verify your email in the current app before signing in.");
    stop("owner","Sign in with the TTC owner account.");
  }
  const identity=checkIdentity(user,{beta,ownerCheck:isBetaOwner});
  if(identity==="verify")stop("verify","Verify your email before opening your library.");
  if(identity)stop(identity, beta?"An approved beta account is required.":"Sign in with the TTC owner account.");
  if (!/^[a-zA-Z0-9_-]+$/.test(user.uid)) throw Error("Invalid account.");
  const token = await deadline(() => user.getIdToken());
  count("account.approvalRequests");
  const clearanceUrl="https://firestore.googleapis.com/v1/projects/thousandth-chapter-dev/databases/(default)/documents/approvedUsers/"+user.uid;
  const readClearance=()=>accountRequest(clearanceUrl,{method:"GET",headers:{Authorization:"Bearer "+token}});
  let clearance=await readClearance();
  if(clearance.status===404&&beta){
    // The deployed server claims only an exact, verified preapproved email or a
    // valid legacy invitation. Never write an approval grant from the client.
    const status=await claimApproval(user,token);
    if(status==="accepted")clearance=await readClearance();
    else if(status!=="unlisted")stop(status,"Account approval required.");
    if(status==="accepted"&&!clearance.ok)stop("unavailable","Unable to verify approval.");
  }
  if (clearance.status === 404) {
    const req = await accountRequest(
      "https://firestore.googleapis.com/v1/projects/thousandth-chapter-dev/databases/(default)/documents/accessRequests/" +
        user.uid,
      { method: "GET", headers: { Authorization: "Bearer " + token } },
    );
    const status = req.ok
      ? (await req.json()).fields?.status?.stringValue
      : null;
    if (status === "pending" || status === "declined")
      stop(status, "Account approval required.");
    if (req.status === 404) stop("unlisted", "Invitation required.");
    stop("unavailable", "Unable to confirm access.");
  }
  if (!clearance.ok) {if([401,403].includes(clearance.status)){const e=Error("Sign in again to verify approval.");e.status="unavailable";e.accessDenied=true;throw e;}stop("unavailable", "Unable to verify approval.");}
  const enabled = (await clearance.json()).fields?.enabled?.booleanValue;
  if (enabled === false) stop("suspended", "Access disabled.");
  if (enabled !== true) stop("unavailable", "Unable to verify approval.");
  return requestSubscription(token,beta&&bookFeed);
}

// Returning account: one server callable verifies the live Firebase identity,
// approval, subscription and sync fence. No separate client approval read.
export async function revalidateStartupAccess(user,bookFeed=true){
 const identity=checkIdentity(user,{beta:true,ownerCheck:isBetaOwner});
 if(identity){const e=Error("Sign in again to verify library access.");e.status=identity;e.accessDenied=true;throw e}
 const token=await deadline(()=>user.getIdToken());
 const plan=await requestSubscription(token,bookFeed);
 if(plan.sessionVerified!==1){const e=Error("Current library access verification is unavailable.");e.accessDenied=true;throw e;}
 return plan;
}
async function requestSubscription(token,bookFeed){
  count("account.subscriptionRequests");
  const response = await accountRequest(
    "https://us-central1-thousandth-chapter-dev.cloudfunctions.net/getSubscriptionAccess",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify({ data: {freeVersion:2,...(bookFeed?{bookSync:1}:{})} }),
    },
  );
  if (!response.ok){
    let detail;try{detail=(await response.json()).error?.details}catch{}
    if(detail?.maintenance===true){
      const message=typeof detail.message==="string"&&detail.message.trim()?detail.message.slice(0,500):"Access is temporarily blocked for database maintenance. Please try again later.";
      const error=Error(message);error.status="maintenance";error.maintenanceMessage=message;throw error;
    }
    if(detail?.sessionDenied===true||[401,403].includes(response.status)){
      const e=Error("Sign in again to confirm library access.");
      e.status=["verify","suspended","unlisted","unavailable"].includes(detail?.status)?detail.status:"unavailable";e.accessDenied=true;throw e;
    }
    const e=Error("Couldn't confirm your subscription. Please reconnect and retry.");
    e.transient=[408,429,500,502,503,504].includes(response.status);throw e;
  }
  const { result } = await response.json();
  if (mobileMode(result) === "locked")
    stop("unavailable", "Reconnect to verify your mobile plan.");
  return result;
}

// Public feature flags only. Do not cache sign-in decisions or entitlements.
let pendingFeatureFlags, cachedFeatureFlags, featureFlagsAt=0;
export async function signInAvailable(method) {
  if(betaCandidate&&cachedFeatureFlags&&Date.now()>=featureFlagsAt&&Date.now()-featureFlagsAt<60000)return cachedFeatureFlags[method]===true;
  const task = pendingFeatureFlags ??= requestFeatureFlags();
  try {
    const flags=await task;if(flags&&typeof flags==="object"){cachedFeatureFlags=flags;featureFlagsAt=Date.now()}
    return flags?.[method] === true;
  } finally {
    if (pendingFeatureFlags === task) pendingFeatureFlags = undefined;
  }
}
async function requestFeatureFlags() {
  const r = await accountRequest(
    "https://us-central1-thousandth-chapter-dev.cloudfunctions.net/betaAdministration",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: { action: "getFeatureAvailability" } }),
    },
  );
  if (!r.ok) throw Error("Could not confirm sign-in settings.");
  return (await r.json()).result?.flags;
}

export async function accountRequest(url, options, ms = 20000) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error=Error("Account check timed out. Reconnect and retry.");error.name="TimeoutError";reject(error);
      controller.abort();
    }, ms);
  });
  try {
    const response = await Promise.race([
      firebaseFetch(url, { ...options, signal: controller.signal }),
      timeout,
    ]);
    if (!response.ok) return response;
    const value = await Promise.race([response.json(), timeout]);
    return { ok: true, status: response.status, json: async () => value };
  } finally {
    clearTimeout(timer);
  }
}

export async function registrationMode(){
 const document="projects/thousandth-chapter-dev/databases/(default)/documents/appConfig/registration";
 const r=await accountRequest("https://firestore.googleapis.com/v1/"+document,{method:"GET"});
 // The existing server defaults to Invite only when this registration document
 // is absent. Accept the exact Firestore document-not-found result, never an
 // authorization failure, bad URL, malformed response or network failure.
 if(r.status===404){
  const error=(await deadline(()=>r.json())).error;
  if(error?.code===404&&error.status==="NOT_FOUND"&&error.message==='Document "'+document+'" not found.')return "invite";
 }
 if(!r.ok)throw Error("Unable to check registration.");
 const mode=(await r.json()).fields?.mode?.stringValue;
 if(!["invite","closed","open"].includes(mode))throw Error("Unable to check registration.");
 return mode;
}
export async function claimApproval(user,token,requestAccess=false){
 if(!user?.uid||user.emailVerified!==true||!user.email)return "verify";
 const proof=token||await deadline(()=>user.getIdToken());
 const r=await accountRequest("https://us-central1-thousandth-chapter-dev.cloudfunctions.net/claimTesterApproval",{
  method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+proof},
  body:JSON.stringify({data:requestAccess?{requestAccess:true}:{}})
 });
 if(!r.ok)throw Error("Unable to check approval.");
 const status=(await r.json()).result?.status;
 if(!["accepted","verify","unlisted","pending","declined","closed","suspended"].includes(status))throw Error("Unable to check approval.");
 return status;
}

// Standalone beta claim: the callable validates the live Firebase identity and
// revocation state. Its accepted result is not authoritative until the actual
// server-managed grant can be read. Do not request a subscription or write a grant.
export async function confirmClaimApproval(user){
 if(!user?.uid||user.emailVerified!==true||!user.email)return "verify";
 if(!/^[a-zA-Z0-9_-]+$/.test(user.uid))throw Error("Invalid account.");
 const token=await deadline(()=>user.getIdToken());
 const status=await claimApproval(user,token);
 if(status!=="accepted")return status;
 count("account.approvalRequests");
 const r=await accountRequest("https://firestore.googleapis.com/v1/projects/thousandth-chapter-dev/databases/(default)/documents/approvedUsers/"+user.uid,{method:"GET",headers:{Authorization:"Bearer "+token}});
 if(!r.ok)return "unavailable";
 const enabled=(await r.json()).fields?.enabled?.booleanValue;
 return enabled===true?"accepted":enabled===false?"suspended":"unavailable";
}

export async function requestAccountEmail(action,userOrEmail){
 if(!["verify","reset"].includes(action))throw Error("Invalid email action.");
 const headers={"Content-Type":"application/json"};
 const data={action};
 if(action==="verify"){
  if(!userOrEmail?.uid||!userOrEmail.email||typeof userOrEmail.getIdToken!=="function")throw Error("Sign in first.");
  headers.Authorization="Bearer "+await deadline(()=>userOrEmail.getIdToken());
 }else{
  const email=String(userOrEmail||"").trim().toLowerCase();
  if(email.length>254||!/^\S+@\S+\.\S+$/.test(email))throw Error("Enter a valid email address.");
  data.email=email;
 }
 const r=await accountRequest("https://us-central1-thousandth-chapter-dev.cloudfunctions.net/sendAccountEmail",{method:"POST",headers,body:JSON.stringify({data})},40000);
 if(!r.ok){
  const code=(await deadline(()=>r.json()).catch(()=>null))?.error?.status;
  if(code==="RESOURCE_EXHAUSTED"||r.status===429)throw Object.assign(Error("Please wait before requesting another email."),{code:"ttc/email-rate-limited"});
  throw Error("Unable to send email. Please try again later.");
 }
 const status=(await r.json()).result?.status;
 if(action==="verify"&&status!=="sent")throw Error("Unable to confirm verification email was sent.");
 if(action==="reset"&&status!=="requested")throw Error("Unable to request password reset.");
 return status;
}
