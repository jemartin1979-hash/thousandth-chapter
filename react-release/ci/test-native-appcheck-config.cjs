const assert=require('node:assert/strict');
const fs=require('node:fs');
const configFn=require('../app.config.js');
const {expo}=require('../app.json');
const original={...process.env};
const clear=()=>{for(const k of Object.keys(process.env))if(k.startsWith('TTC_')||k.startsWith('EXPO_PUBLIC_TTC_'))delete process.env[k]};
const candidate=p=>{
 clear();
 Object.assign(process.env,{EXPO_PUBLIC_TTC_RELEASE_CHANNEL:'beta',TTC_RELEASE_PLATFORM:p,EXPO_PUBLIC_TTC_NATIVE_APP_CHECK_MODE:'monitor',EXPO_PUBLIC_TTC_APP_CHECK_NATIVE_APP_ID:'1:409262482559:'+p+':abcd1234'});
 if(p==='android')Object.assign(process.env,{TTC_ANDROID_APPLICATION_ID:'com.thethousandthchapter.app',TTC_ANDROID_VERSION_CODE:'125018',TTC_PREVIOUS_ANDROID_VERSION_CODE:'125017',TTC_ANDROID_GOOGLE_CONFIG:'/fixture/google-services.json'});
 if(p==='ios')Object.assign(process.env,{TTC_IOS_BUNDLE_ID:'com.thethousandthchapter.app',TTC_IOS_BUILD_NUMBER:'100',TTC_PREVIOUS_IOS_BUILD_NUMBER:'99',TTC_IOS_GOOGLE_CONFIG:'/fixture/GoogleService-Info.plist',EXPO_PUBLIC_TTC_GOOGLE_IOS_ID:'123-fixture.apps.googleusercontent.com'});
};
try{
 clear();let c=configFn({config:expo});assert(!c.plugins.includes('@react-native-firebase/app'));
 for(const p of ['android','ios']){
  candidate(p);c=configFn({config:expo});
  if(p==='ios')assert(c.plugins.some(x=>Array.isArray(x)&&x[0]==='@react-native-firebase/app'&&x[1].ios.disableSPM===true));else assert(c.plugins.includes('@react-native-firebase/app'));assert(c.plugins.includes('@react-native-firebase/app-check'));
  assert(c[p].googleServicesFile.includes('/fixture/'));
  if(p==='ios'){assert.equal(c.ios.entitlements['com.apple.developer.devicecheck.appattest-environment'],'production');assert(c.plugins.some(x=>Array.isArray(x)&&x[0]==='expo-build-properties'))}
  process.env.EXPO_PUBLIC_TTC_APP_CHECK_NATIVE_APP_ID='1:117940933133:'+p+':abcd1234';
  assert.throws(()=>configFn({config:expo}),/registered live Firebase app ID/);
  candidate(p);delete process.env[p==='ios'?'TTC_IOS_GOOGLE_CONFIG':'TTC_ANDROID_GOOGLE_CONFIG'];
  assert.throws(()=>configFn({config:expo}),/Missing verified native Firebase/);
 }
 candidate('web');assert.throws(()=>configFn({config:expo}),/verified native beta/);
 console.log('PASS native-only monitor configuration: exact project/platform app IDs, required registration files, providers, App Attest entitlement, review and web isolation');
}finally{clear();Object.assign(process.env,original)}
