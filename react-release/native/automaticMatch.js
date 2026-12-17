import React from "react";
import * as Crypto from "expo-crypto";
import {AppState} from "react-native";
import {accountRequest} from "./access";
import {liveFiles} from "./liveStorage";
import {identity,confidence} from "./matchConfidence";
const MAX_AGE=12*3600000;
const sessions=new WeakMap();
const validScore=v=>Number.isSafeInteger(v)&&v>=0&&v<=100;
const validResult=v=>v&&validScore(v.catalogScore)&&validScore(v.otherScore)&&Number.isSafeInteger(v.checkedAtMs)&&typeof v.eligible==="boolean";
const fresh=(v,signature,now)=>v?.signature===signature&&validResult(v.result)&&v.savedAt<=now&&now-v.savedAt<MAX_AGE;
function scope(account){
 let state=sessions.get(account);if(!state){state={values:new Map(),pending:new Map(),failed:new Map()};sessions.set(account,state)}return state;
}
export async function automaticMatch(account,book,{files=liveFiles,request=accountRequest,now=Date.now,force=false}={}){
 if(!account?.uid||account.emailVerified!==true||!book?.id||!identity(book))return null;
 const id=String(book.id),signature=JSON.stringify(identity(book)),session=scope(account),key=id+"|"+signature;
 if(session.pending.has(key))return session.pending.get(key);
 if(!force&&now()-(session.failed.get(key)||0)<300000&&session.failed.has(key))throw Error("Matching temporarily unavailable.");
 const task=(async()=>{
  if(!force&&fresh(session.values.get(id),signature,now()))return session.values.get(id).result;
  const hash=await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,id);
  const disk="ttc-match-status-v1-"+account.uid+"-"+hash;
  if(!force)try{const stored=JSON.parse(await files.read(disk));if(fresh(stored,signature,now())){session.values.set(id,stored);return stored.result}}catch{}
  const token=await account.getIdToken();
  const r=await request("https://us-central1-thousandth-chapter-dev.cloudfunctions.net/getBookMatchStatus",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({data:{bookId:id}})},25000);
  if(!r.ok)throw Error("Unable to confirm automatic matching.");
  const result=(await r.json()).result;
  // Cache the minimal projection only, never private records, IDs, or counts.
  if(!validResult(result)||result.ownSignature!==signature)throw Error("Saved edition changed. Reopen to check matching.");
  const safe={catalogScore:result.catalogScore,otherScore:result.otherScore,eligible:result.eligible,checkedAtMs:result.checkedAtMs};
  const stored={signature,savedAt:now(),result:safe};
  if(session.values.size>=512)session.values.delete(session.values.keys().next().value);
  session.values.set(id,stored);session.failed.delete(key);await files.write(disk,JSON.stringify(stored)).catch(()=>{});return safe;
 })().catch(error=>{session.failed.set(key,now());throw error}).finally(()=>session.pending.delete(key));
 session.pending.set(key,task);return task;
}
export function useAutomaticMatch(account,book,enabled){
 const [state,set]=React.useState(null),[attempt,retry]=React.useState(0);
 const signature=JSON.stringify(identity(book)),id=book?.id,force=React.useRef(false);
 React.useEffect(()=>{
  let active=true;set(null);if(!enabled||!account||!id)return;
  const run=()=>{if(AppState.currentState==="background")return;const refresh=force.current;force.current=false;
   automaticMatch(account,book,{force:refresh}).then(value=>{if(active)set({account,id,signature,value})}).catch(()=>{if(active)set({account,id,signature,error:true})})};
  run();return()=>{active=false};
 },[account,id,signature,enabled,attempt]);
 const visible=enabled&&state&&state.account===account&&state.id===id&&state.signature===signature?state:null;
 return {value:visible?.value,error:visible?.error,refresh:()=>{force.current=true;retry(n=>n+1)}};
}
// Never treat the connected library's source ID as part of its bibliographic
// identity, and never use an expired connection proof or share identities via
// the anonymous server-response surface.
export function localConnectedScore(book,rows){
 const own=identity(book);
 return rows.reduce((best,row)=>Math.max(best,confidence(own,identity({...row,sourceId:undefined}))),0);
}
