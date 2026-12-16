module.exports = ({ config }) => {
  const id = process.env.EXPO_PUBLIC_TTC_GOOGLE_IOS_ID;
  const plugins = [...config.plugins, "expo-apple-authentication"];
  if (id) {
    if (!/^[a-z0-9-]+\.apps\.googleusercontent\.com$/.test(id))
      throw Error("Invalid iOS Google client ID");
    plugins.push([
      "@react-native-google-signin/google-signin",
      { iosUrlScheme: id.split(".").reverse().join(".") },
    ]);
  }
  const beta=process.env.EXPO_PUBLIC_TTC_RELEASE_CHANNEL==="beta";
  const target=process.env.TTC_RELEASE_PLATFORM;
  if(beta){
    if(!["android","ios","web"].includes(target))throw Error("Specify TTC_RELEASE_PLATFORM for the beta candidate.");
    // The existing beta IDs/counters must come from the actual distribution artifacts.
    // Never reuse the private review package or signing key for live testers.
    if(target==="android"){
      if(process.env.TTC_ANDROID_APPLICATION_ID!=="com.thethousandthchapter.app"||
         !/^\d+$/.test(process.env.TTC_ANDROID_VERSION_CODE||"")||
         !/^\d+$/.test(process.env.TTC_PREVIOUS_ANDROID_VERSION_CODE||"")||
         Number(process.env.TTC_ANDROID_VERSION_CODE)<=Number(process.env.TTC_PREVIOUS_ANDROID_VERSION_CODE))
        throw Error("Verify the installed beta application ID and select a higher Android version code.");
      config={...config,android:{...config.android,package:process.env.TTC_ANDROID_APPLICATION_ID,versionCode:Number(process.env.TTC_ANDROID_VERSION_CODE),...(process.env.TTC_ANDROID_GOOGLE_CONFIG?{googleServicesFile:process.env.TTC_ANDROID_GOOGLE_CONFIG}:{})}};
    }
    if(target==="ios"){
      if(process.env.TTC_IOS_BUNDLE_ID!=="com.thethousandthchapter.app"||!id||
         !/^\d+$/.test(process.env.TTC_IOS_BUILD_NUMBER||"")||
         !/^\d+$/.test(process.env.TTC_PREVIOUS_IOS_BUILD_NUMBER||"")||
         Number(process.env.TTC_IOS_BUILD_NUMBER)<=Number(process.env.TTC_PREVIOUS_IOS_BUILD_NUMBER))
        throw Error("Verify the existing TestFlight bundle ID, OAuth registration and higher build number.");
      config={...config,ios:{...config.ios,bundleIdentifier:process.env.TTC_IOS_BUNDLE_ID,buildNumber:process.env.TTC_IOS_BUILD_NUMBER,...(process.env.TTC_IOS_GOOGLE_CONFIG?{googleServicesFile:process.env.TTC_IOS_GOOGLE_CONFIG}:{}),entitlements:{...config.ios.entitlements,"aps-environment":"production"},infoPlist:{...config.ios.infoPlist,ITSAppUsesNonExemptEncryption:false}}};
    }
    config={...config,name:"The Thousandth Chapter",slug:"the-thousandth-chapter"};
  }
  return { ...config, plugins, ios: { ...config.ios, usesAppleSignIn: true } };
};
