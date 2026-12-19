// Local preview only: this record is not an entitlement, access token, or
// authorization for any cloud call. A fresh server check is required before
// enabling mutations or shared/admin screens.
const {fields}=require("./review");
const MAX_PREVIEW_MS=24*60*60*1000;
function identity(user){
 if(!user||user.isAnonymous||user.emailVerified!==true||!/^[a-zA-Z0-9_-]+$/.test(user.uid||"")||
    typeof user.email!=="string"||!user.email.trim()||!user.metadata?.lastSignInTime)return null;
 const signedInAt=Date.parse(user.metadata.lastSignInTime);
 if(!Number.isFinite(signedInAt))return null;
 return {uid:user.uid,email:user.email.trim().toLowerCase(),signedInAt};
}
const leaseKey=uid=>"ttc-startup-preview-v1-"+uid;
const premium=(p,now)=>p?.mobileLibrary==="premium"&&p.tier==="premium"&&p.canChangeBooks===true&&
 (p.paidThroughMs===null||Number.isSafeInteger(p.paidThroughMs)&&p.paidThroughMs>now);
const eligible=(p,now)=>premium(p,now)||p?.tier==="free"&&["free","annual-read-only"].includes(p.mobileLibrary)&&p.paidThroughMs===null;
function createPreviewLease(user,plan,now=Date.now()){
 const account=identity(user);
 if(!account||plan?.sessionVerified!==1||!eligible(plan,now))return null;
 if(account.signedInAt>now)return null;
 const {bookSync,...displayPlan}=plan;
 return {version:1,account,checkedAt:now,until:Math.min(now+MAX_PREVIEW_MS,plan.paidThroughMs??Infinity),plan:displayPlan};
}
// A previous server confirmation is a local-display record only. Its age
// does not delay opening the owner's personal cache. The signed-in identity,
// session binding, known membership end date and cache ownership still apply.
function validLocalPreview(record,user,now=Date.now()){
 const account=identity(user),stored=record?.account;
 return !!(account&&stored&&record.version===1&&account.uid===stored.uid&&account.email===stored.email&&account.signedInAt===stored.signedInAt&&
 Number.isSafeInteger(record.checkedAt)&&Number.isSafeInteger(record.until)&&record.checkedAt>=account.signedInAt&&record.checkedAt<=now&&
 record.until>record.checkedAt&&record.until<=record.checkedAt+MAX_PREVIEW_MS&&eligible(record.plan,now)&&record.plan.sessionVerified===1&&record.until<=(record.plan.paidThroughMs??Infinity));
}
function validPreviewLease(record,user,now=Date.now()){
 return validLocalPreview(record,user,now)&&record.until>now;
}
async function readPreviewLease(files,user,now=Date.now(),{allowStale=false}={}){
 const account=identity(user);if(!account)return null;
 try{const raw=await files.read(leaseKey(account.uid));const record=raw&&JSON.parse(raw);return (allowStale?validLocalPreview:validPreviewLease)(record,user,now)?record:null}catch{return null}
}
// Returning owners can display previously verified personal data immediately,
// even after the check freshness window. Never treat that record as a cloud
// grant. If no safe identity-bound record exists, verify once before trying
// a local snapshot; this also avoids a full cloud load after a fresh sign-in.
async function resolveStartupPreview({files,user,verify,onVerificationRequired=()=>{},guard=()=>{}}){
 const cached=await readPreviewLease(files,user,Date.now(),{allowStale:true});guard();
 if(cached)return {lease:cached,verifiedPlan:null};
 onVerificationRequired();
 const verifiedPlan=await verify();guard();
 return {lease:createPreviewLease(user,verifiedPlan),verifiedPlan};
}
async function writePreviewLease(files,user,plan,now=Date.now()){
 const account=identity(user);if(!account)return;
 const record=createPreviewLease(user,plan,now);
 await files.write(leaseKey(account.uid),record?JSON.stringify(record):"");
}
async function clearPreviewLease(files,uid){
 if(/^[a-zA-Z0-9_-]+$/.test(uid||""))await files.write(leaseKey(uid),"");
}
function isDefinitiveDenial(error){
 return !!(error?.status&&error.status!=="unavailable"||error?.accessDenied===true||
 ["auth/user-disabled","auth/user-token-expired","auth/user-not-found","auth/invalid-user-token"].includes(error?.code)||
 /Review import failed \((401|403)\)/.test(error?.message||""));
}
function isTransientStartup(error){
 return !isDefinitiveDenial(error)&&(error?.transient===true||error?.name==="TimeoutError"||error?.name==="AbortError"||
 error instanceof TypeError||error?.code==="auth/network-request-failed"||/\b(408|429|500|502|503|504)\b|network|offline|connection interrupted|failed to fetch/i.test(error?.message||""));
}
function cachedLibrary(uid,record){
 if(record?.uid!==uid||!Array.isArray(record.documents))throw Error("Invalid cached library.");
 const root="projects/thousandth-chapter-dev/databases/(default)/documents/users/"+uid+"/";
 const docs=new Map(),books=[],years={},pages=new Map();let settings={},alerts={};
 const declared=record.schema===1?record.count:record.cursor?.count;
 if(!Number.isSafeInteger(declared)||declared<0||record.cursor&&(record.cursor.owner!==uid||record.cursor.count!==declared))throw Error("Incomplete cached library.");
 for(const d of record.documents){
  if(typeof d?.name!=="string"||!d.name.startsWith(root)||typeof d.updateTime!=="string"||!d.fields||docs.has(d.name))throw Error("Invalid cached library document.");
  const path=d.name.slice(root.length),parts=path.split("/"),value=fields(d.fields);
  if(parts.length===2&&parts[0]==="books"&&parts[1]&&![".",".."].includes(parts[1])){
   delete value.priority;delete value.condition;books.push({...value,id:parts[1]});
  }else if(path==="preferences/library")settings=value;
  else if(path==="preferences/notifications")alerts=value;
  else if(parts[0]==="readingYears"&&/^\d{4}$/.test(parts[1])){
   if(parts.length===2&&value.year===Number(parts[1])&&Number.isSafeInteger(value.parts)&&value.parts>=0)years[parts[1]]={...value,rows:[]};
   else if(parts.length===4&&parts[2]==="pages"&&/^(0|[1-9]\d*)$/.test(parts[3])&&Array.isArray(value.rows))pages.set(path,value);
   else throw Error("Invalid cached reading archive.");
  }else throw Error("Unexpected cached library path.");
  docs.set(d.name,d);
 }
 if(books.length!==declared)throw Error("Incomplete cached book list.");
 for(const [year,meta] of Object.entries(years)){
  if(meta.parts>pages.size)throw Error("Incomplete cached reading archive.");
  for(let i=0;i<meta.parts;i++){
   const path="readingYears/"+year+"/pages/"+i,part=pages.get(path);
   if(!part||part.revision!==meta.revision)throw Error("Incomplete cached reading archive.");
   meta.rows.push(...part.rows);pages.delete(path);
  }
 }
 if(pages.size)throw Error("Unexpected cached reading archive page.");
 if(!docs.has(root+"preferences/library")){if(!books.length)settings.onboardingComplete=false;}
 books.sort((a,b)=>String(a.added||"").localeCompare(String(b.added||"")));
 return {data:{books,settings,alerts,years},documents:docs,cursor:record.cursor||null};
}
module.exports={MAX_PREVIEW_MS,leaseKey,createPreviewLease,validPreviewLease,validLocalPreview,readPreviewLease,resolveStartupPreview,writePreviewLease,clearPreviewLease,isDefinitiveDenial,isTransientStartup,cachedLibrary};
