// Keep this limit low enough that the owner can verify all recipients and
// each existing server approval transaction remains small and serial.
export const MAX_TESTER_EMAIL_BATCH=25;
const EMAIL=/^[a-z0-9.!#$%&'*+=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,63}$/i;
export function parseTesterEmails(raw){
 const tokens=String(raw??"").split(/[,\n\r]+/).map(x=>x.trim().toLowerCase()).filter(Boolean);
 const emails=[],invalid=[],seen=new Set();
 let duplicates=0;
 for(const token of tokens){
  if(token.length>254||!EMAIL.test(token)){invalid.push(token);continue;}
  if(seen.has(token)){duplicates++;continue;}
  seen.add(token);emails.push(token);
 }
 return {emails,invalid,duplicates,tooMany:emails.length>MAX_TESTER_EMAIL_BATCH};
}
export function knownTesterInvites(result){
 const known=new Map();
 for(const item of [...(result?.entries||[]),...(result?.roster||[])]){
  const email=typeof item?.email==="string"?item.email.trim().toLowerCase():"";
  if(email)known.set(email,item.status||"previous invitation");
 }
 return known;
}
export async function approveTesterEmailBatch(emails,send,{onProgress=()=>{},canContinue=()=>true}={}){
 const parsed=parseTesterEmails(emails.join(","));
 if(parsed.invalid.length||parsed.tooMany||parsed.duplicates||parsed.emails.length!==emails.length||!emails.length)throw Error("Invalid tester approval batch.");
 const results=[];
 for(const email of parsed.emails){
  if(!canContinue()){results.push({email,status:"notAttempted"});continue;}
  try{
   const response=await send(email);
   if(response?.status==="approved")results.push({email,status:"approved"});
   else if(response?.status==="alreadyInvited")results.push({email,status:"skipped",reason:response.reason||"previous invitation"});
   else results.push({email,status:"unconfirmed"});
  }catch{results.push({email,status:"unconfirmed"});}
  onProgress(results.length,parsed.emails.length);
 }
 return results;
}
