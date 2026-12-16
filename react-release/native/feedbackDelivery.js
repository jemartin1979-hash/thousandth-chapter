import {expo} from "../app.json";
/** Live host adapter. The private reader never supplies a callable transport. */
export function createFeedbackDelivery({getAccount,callable,platform,testFlight=false}){
  if(typeof callable!=="function"||typeof getAccount!=="function"||!["android-dev","android-play","ios","web"].includes(platform))throw Error("Feedback delivery unavailable.");
  async function submit({category,message,requestId}){
    const account=getAccount();
    if(!account?.uid||account.emailVerified!==true)throw Error("Verified sign-in required.");
    if(!["bug","feature","comment","general"].includes(category)||typeof message!=="string"||message.trim().length<10||message.length>3000||typeof requestId!=="string"||!requestId)throw Error("Invalid feedback.");
    const result=await callable("submitFeedback",{category,message,requestId,version:expo.version,platform});
    if(getAccount()?.uid!==account.uid)throw Error("Account changed.");
    const data=result?.data??result;
    if(!["sent","saved"].includes(data?.status))throw Error("Delivery could not be confirmed.");
    return data;
  }
  submit.testFlight=!!testFlight;
  return submit;
}
