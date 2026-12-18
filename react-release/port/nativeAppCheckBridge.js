// Phase 3 native adapter seam. Not activated until native SDK/config and signed
// device attestation are verified. No synthetic tokens or debug provider.
const {Buffer}=require('buffer');
function nativeTokenExpiry(token,now=Date.now){
 if(typeof token!=='string'||token.length>12000||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(token))throw Error('Invalid native App Check result.');
 let claims;
 try{claims=JSON.parse(Buffer.from(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'),'base64').toString('utf8'))}catch{throw Error('Invalid native App Check result.')}
 const expiry=claims.exp*1000;
 // This claim is used only for local refresh scheduling. The Firebase service
 // verifies the signature, audience and integrity; this is not authorization.
 if(!Number.isFinite(expiry)||expiry<=now())throw Error('Expired native App Check result.');
 return expiry;
}
function configureNativeAppCheck({app,nativeApp,expectedProject,expectedNativeAppId,initializeNative,getNativeToken,initializeJs,CustomProvider,getJsToken,setTransportProvider,now=Date.now}){
 if(!expectedProject||!expectedNativeAppId||
    app?.options?.projectId!==expectedProject||nativeApp?.options?.projectId!==expectedProject||
    nativeApp?.options?.appId!==expectedNativeAppId)return false;
 try{
  const nativeCheck=initializeNative(nativeApp,{provider:{providerOptions:{android:{provider:'playIntegrity'},apple:{provider:'appAttestWithDeviceCheckFallback'}}},isTokenAutoRefreshEnabled:true});
  const loadNative=async()=>{
   const result=await getNativeToken(await nativeCheck,false);
   return {token:result.token,expireTimeMillis:nativeTokenExpiry(result.token,now)};
  };
  const jsCheck=initializeJs(app,{provider:new CustomProvider({getToken:loadNative}),isTokenAutoRefreshEnabled:true});
  setTransportProvider(async()=> (await getJsToken(jsCheck,false)).token);
  return true;
 }catch{
  setTransportProvider(null);
  return false;
 }
}
module.exports={configureNativeAppCheck,nativeTokenExpiry};
