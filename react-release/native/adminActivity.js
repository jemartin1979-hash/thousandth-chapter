import {accountRequest} from "./access";
const HOUR_MS=3600000;
const attempts=new Map();
// Never delay app startup or navigation for an observational admin timestamp.
// Device-local throttle persists across restarts; server also throttles across
// devices. Only a mounted, verified, post-onboarding reader calls this.
export async function reportActivity(account,files,current=()=>true,now=Date.now){
 if(!account?.uid||account.emailVerified!==true||!current())return;
 const key="ttc-admin-activity-v1-"+account.uid,time=now();
 if(attempts.has(key)&&time>=attempts.get(key)&&time-attempts.get(key)<HOUR_MS)return;
 attempts.set(key,time);
 try{
  const saved=Number(await files.read(key));
  if(!current()||Number.isSafeInteger(saved)&&saved>0&&saved<=time&&time-saved<HOUR_MS)return;
  const token=await account.getIdToken();if(!current())return;
  const r=await accountRequest("https://us-central1-thousandth-chapter-dev.cloudfunctions.net/reportBetaAppActivity",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({data:{}})},15000);
  if(!r.ok||!current())return;
  const recorded=(await r.json()).result?.recordedAtMs;
  if(Number.isSafeInteger(recorded)&&recorded>0&&current())await files.write(key,String(recorded));
 }catch{/* Reporting must never disrupt reading or cloud sync. */}
}
