const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('app.js','utf8');
assert.equal(JSON.parse(fs.readFileSync('capacitor.config.json','utf8')).loggingBehavior,'none','Native bridge must not log identity credentials, including in debug builds');
const code=source.slice(source.indexOf('async function clearNativeIdentitySession()'),source.indexOf('async function signOutAccount()'))+source.slice(source.indexOf('function providerFor(id)'),source.indexOf('function addUnlinkControls(el)'));
class OAuthProvider{constructor(providerId){this.providerId=providerId;this.scopes=[]}addScope(scope){this.scopes.push(scope)}credential(value){return {providerId:this.providerId,...value}}}
class GoogleAuthProvider extends OAuthProvider{constructor(){super('google.com')}setCustomParameters(params){this.parameters=params}static credential(idToken,accessToken){return {providerId:'google.com',idToken,accessToken}}}
class FacebookAuthProvider extends OAuthProvider{constructor(){super('facebook.com')}static credential(accessToken){return {providerId:'facebook.com',accessToken}}}
const same=value=>JSON.parse(JSON.stringify(value));
function fixture(platform='web'){
 const events=[],flags={emailPassword:true,google:true,apple:true,facebook:true,replacementLookup:false};
 const user={uid:'reader',email:'reader@example.com',providerData:[{providerId:'password'},{providerId:'google.com'},{providerId:'apple.com'},{providerId:'facebook.com'}],reload:async()=>events.push('reload')};
 const context={console,featureAvailable:key=>flags[key]===true,featureAvailabilityReady:()=>true,featureUnavailableMessage:key=>key+' is currently turned off.',currentFeatureAvailability:()=>({flags:{...flags},revision:1}),requireFeatureAvailable:async key=>{if(!flags[key])throw Object.assign(Error(key+' is currently turned off.'),{code:'feature/unavailable'})},refreshFeatureAvailability:async()=>({flags:{...flags},revision:1}),auth:{currentUser:user},sdk:{OAuthProvider,GoogleAuthProvider,FacebookAuthProvider,EmailAuthProvider:{credential:(email,password)=>({providerId:'password',email,password})},reauthenticateWithCredential:async(u,c)=>events.push(['verify',u.uid,c.providerId]),reauthenticateWithPopup:async(u,p)=>events.push(['popup-verify',u.uid,p.providerId]),unlink:async(u,id)=>{events.push(['unlink',u.uid,id]);u.providerData=u.providerData.filter(p=>p.providerId!==id)},getApp:()=>({})},Capacitor:{isNativePlatform:()=>platform!=='web',getPlatform:()=>platform,Plugins:{FirebaseAuthentication:{signOut:async()=>events.push('native-clear'),getCurrentUser:async()=>({user:null}),signInWithGoogle:async options=>{events.push(['google',options]);return {credential:{providerId:'google.com',idToken:'google-id',accessToken:'google-access'}}},signInWithApple:async options=>{events.push(['apple',options]);return {credential:{providerId:'apple.com',idToken:'apple-id',nonce:'apple-nonce'}}},signInWithFacebook:async options=>{events.push(['facebook',options]);return {credential:platform==='ios'?{providerId:'facebook.com',idToken:'facebook-id',nonce:'facebook-nonce'}:{providerId:'facebook.com',accessToken:'facebook-access'}}}}}}};
 vm.createContext(context);vm.runInContext(code,context);return {context,events,user,flags,run:value=>vm.runInContext(value,context)};
}
(async()=>{
 for(const platform of ['web','ios','android']){
  const f=fixture(platform);
  assert.deepEqual(same(f.run("['password','google.com','apple.com','facebook.com'].map(id=>signInMethodAvailable(id))")),[true,true,true,true]);
  assert.equal(f.run("signInMethodAvailable('unknown.com')"),false);
  assert.equal(f.run("signInMethodAvailable('apple.com',true,'unsupported')"),false);
  assert.deepEqual(same(f.run("usableRemainingMethods({providerData:[{providerId:'password'}]},'password')")),[]);
  await f.run("disconnectSignInMethod(auth.currentUser,'facebook.com','google.com','')");
  assert.equal(f.events.filter(e=>Array.isArray(e)&&e[0]==='unlink').length,1);
  assert(f.user.providerData.some(p=>p.providerId==='google.com'));
 }
 let f=fixture('ios');
 delete f.context.Capacitor.Plugins.FirebaseAuthentication;await assert.rejects(f.run("requestNativeIdentity('apple.com')"),/unavailable/);
 f=fixture('ios');
 assert.deepEqual(same(await f.run("requestNativeIdentity('apple.com')")),{providerId:'apple.com',idToken:'apple-id',rawNonce:'apple-nonce'});
 assert.deepEqual(same(await f.run("requestNativeIdentity('facebook.com')")),{providerId:'facebook.com',idToken:'facebook-id',rawNonce:'facebook-nonce'});
 assert.equal(f.events.find(e=>e[0]==='facebook')[1].useLimitedLogin,true);
 assert.equal(f.events.find(e=>e[0]==='facebook')[1].skipNativeAuth,true);
 for(const result of [{credential:{idToken:'id'}},{credential:{nonce:'nonce'}},{credential:{providerId:'google.com',idToken:'id',nonce:'nonce'}}]){
  f.context.result=result;assert.throws(()=>f.run("nativeIdentityCredential('apple.com',result)"));
 }
 f=fixture('android');assert.deepEqual(same(await f.run("requestNativeIdentity('facebook.com')")),{providerId:'facebook.com',accessToken:'facebook-access'});
 // Never unlink after failed reauthentication, changed account or stale methods.
 for(const failure of ['verify','account','methods']){
  f=fixture('ios');
  if(failure==='verify')f.context.sdk.reauthenticateWithCredential=async()=>{throw Error('Wrong credential')};
  if(failure==='account')f.context.sdk.reauthenticateWithCredential=async()=>{f.context.auth.currentUser={uid:'other'}};
  if(failure==='methods')f.user.reload=async()=>{f.user.providerData=[{providerId:'password'}]};
  await assert.rejects(f.run("disconnectSignInMethod(auth.currentUser,'password','google.com','')"));
  assert.equal(f.events.filter(e=>Array.isArray(e)&&e[0]==='unlink').length,0);
 }
 f=fixture('android');f.user.providerData=[{providerId:'password'}];
 f.context.firebaseModule=async()=>({getFunctions:()=>({}),httpsCallable:()=>async data=>{f.events.push(['session',data]);return {data:{uid:'reader',token:'test-token'}}}});
 f.context.Capacitor.Plugins.TTCAccountAuth={linkApple:async options=>{assert.equal(options.uid,'reader');f.user.providerData.push({providerId:'apple.com'});f.events.push('native-link');return {uid:'reader'}},unlinkAfterAppleVerification:async options=>{assert.equal(options.removeProvider,'password');f.user.providerData=f.user.providerData.filter(p=>p.providerId!=='password');f.events.push('native-unlink');return {uid:'reader'}}};
 await f.run("androidAppleAccountOperation(auth.currentUser,'link')");
 await f.run("disconnectSignInMethod(auth.currentUser,'password','apple.com','')");
 assert.deepEqual(same(f.user.providerData),[{providerId:'apple.com'}]);
 assert(!f.events.some(e=>Array.isArray(e)&&e[0]==='apple'),'Apple linking/reauth never signs into a different native account');
 assert(!f.events.some(e=>Array.isArray(e)&&e[0]==='unlink'),'Apple reauth is verified and unlinked in one native operation');
 f=fixture('android');let called=false;
 f.context.firebaseModule=async()=>({getFunctions:()=>({}),httpsCallable:()=>async()=>({data:{uid:'other',token:'wrong-token'}})});
 f.context.Capacitor.Plugins.TTCAccountAuth={linkApple:async()=>{called=true}};
 await assert.rejects(f.run("androidAppleAccountOperation(auth.currentUser,'link')"));assert.equal(called,false);
 assert.match(f.run("accountMethodError({code:'auth/credential-already-in-use'})"),/not been merged/);
 assert.match(f.run("accountMethodError({code:'auth/operation-not-allowed'})"),/configuration/);
 assert.equal(f.run("accountMethodCancelled({code:'auth/popup-closed-by-user'})"),true);
 // Exercise the actual Connect handler: no sign-in fallback on conflict, cancellation,
 // account change, or declined Apple identity-association consent.
 const connectCode=source.slice(source.indexOf('async function connectSignInMethod('),source.indexOf('function providerControls('));
 for(const scenario of ['success','conflict','account-change','consent-declined']){
  f=fixture('ios');f.user.providerData=[{providerId:'password'}];
  const alerts=[],links=[];let libraryRefreshes=0;
  f.context.offlineCached=true;f.context.refreshCloud=async()=>{libraryRefreshes++};
  f.context.alert=value=>alerts.push(value);f.context.confirm=()=>scenario!=='consent-declined';f.context.toast=()=>{};
  f.context.el={isConnected:false};f.context.button={disabled:false};
  f.context.sdk.linkWithCredential=async(user,credential)=>{
   links.push([user.uid,credential.providerId]);
   if(scenario==='conflict')throw Object.assign(Error('Credential belongs to another user'),{code:'auth/credential-already-in-use'});
   user.providerData.push({providerId:credential.providerId});
  };
  f.context.sdk.signInWithCredential=async()=>{throw Error('Link must never fall back to signing in')};
  if(scenario==='account-change')f.context.Capacitor.Plugins.FirebaseAuthentication.signInWithApple=async()=>{f.context.auth.currentUser={uid:'other'};return {credential:{providerId:'apple.com',idToken:'id',nonce:'nonce'}}};
  vm.runInContext(connectCode,f.context);
  await f.run("connectSignInMethod(el,'apple.com',button)");
  if(scenario==='success'){assert.deepEqual(links,[['reader','apple.com']]);assert.equal(alerts.length,0);assert.equal(libraryRefreshes,1)}
  if(scenario!=='success')assert.equal(libraryRefreshes,0);
  if(scenario==='conflict'){assert.equal(links.length,1);assert.match(alerts[0],/not been merged/);assert.equal(f.user.providerData.length,1)}
  if(scenario==='account-change'||scenario==='consent-declined')assert.equal(links.length,0);
  if(scenario==='consent-declined')assert.equal(f.events.length,0);
 }
 // Disabled methods cannot be connected, invoked natively, or retained as the
 // only usable method; a settings change during reauthentication blocks unlink.
 f=fixture('ios');f.flags.facebook=false;
 assert.equal(f.run("signInMethodAvailable('facebook.com')"),false);
 await assert.rejects(f.run("requestNativeIdentity('facebook.com')"),/turned off/);
 assert.equal(f.events.length,0);
 f=fixture('web');f.flags.google=false;
 assert.deepEqual(same(f.run("usableRemainingMethods({providerData:[{providerId:'password'},{providerId:'google.com'}]},'password')")),[]);
 await assert.rejects(f.run("disconnectSignInMethod(auth.currentUser,'password','google.com','')"),/No usable/);
 assert.equal(f.events.length,0);
 f=fixture('ios');f.context.sdk.reauthenticateWithCredential=async()=>{f.flags.google=false};
 await assert.rejects(f.run("disconnectSignInMethod(auth.currentUser,'password','google.com','')"),/disconnect cancelled/);
 assert(!f.events.some(e=>Array.isArray(e)&&e[0]==='unlink'));
 f=fixture('ios');let refreshes=0;
 f.context.refreshFeatureAvailability=async options=>{refreshes++;if(options?.requireFresh)throw Error('Settings unavailable')};
 await assert.rejects(f.run("disconnectSignInMethod(auth.currentUser,'password','google.com','')"),/Settings unavailable/);
 assert.equal(refreshes,2);assert(!f.events.some(e=>Array.isArray(e)&&e[0]==='unlink'));
 f=fixture('android');f.flags.apple=false;
 await assert.rejects(f.run("androidAppleAccountOperation(auth.currentUser,'link')"),/turned off/);
 assert.equal(f.events.length,0);
 f=fixture('ios');f.flags.facebook=false;
 f.context.alert=()=>{};f.context.el={isConnected:false};f.context.button={disabled:false};
 vm.runInContext(connectCode,f.context);await f.run("connectSignInMethod(el,'facebook.com',button)");
 assert.equal(f.events.length,0);assert.equal(f.context.button.disabled,true);
 const native=fs.readFileSync('native/android/TTCAccountAuth.java','utf8');
 assert(!native.includes('startActivityForSignInWithProvider'));
 assert.match(native,/startActivityForLinkWithProvider/);assert.match(native,/startActivityForReauthenticateWithProvider/);
 assert.match(native,/auth\.signOut\(\); busy = false/);
 console.log('PASS: all provider routes, nonce validation, limited Facebook login, safe linking, verified remaining method, account-switch rejection and no Apple account creation during management');
})().catch(error=>{console.error(error);process.exitCode=1});
