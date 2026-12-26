// Premium appearance lives in the existing account settings document.
// The device-wide theme file styles signed-out screens only; legacy account
// layout files are retained as rollback/migration sources.
const themeKey="ttc-device-theme-v1";
const themeKeys=["theme","customTheme"];
const layoutKeys=["stretchCoverPhotos","trackReadingLog","showReadingStreak","showLibraryMemories","physicalGoalEnabled","readingChallengeEnabled","physicalGoalWidth","readingGoalWidth","homeAnnualChart","homeRollingChart","showHomeTiles","homeTiles","showHomeSliders","homeRows","hideRecommendations","earlyRecommendations","bookSliderDisplay","homeSummaryOrder","homeLayout","shelfDisplayOrder","rankScale"];
const allKeys=[...themeKeys,...layoutKeys];
const clone=x=>JSON.parse(JSON.stringify(x));
const pick=(s,keys)=>Object.fromEntries(keys.filter(k=>s?.[k]!==undefined).map(k=>[k,clone(s[k])]));
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const names=["Classic","Bohemian","Garden","Romantasy","Cottage","Rainbow","Lavender","Ocean","Berry","Midnight","Custom"];
function validTheme(s){
 const theme=names.includes(s?.theme)?s.theme:"Lavender";
 const customTheme=Array.isArray(s?.customTheme)&&s.customTheme.length===6&&s.customTheme.every(x=>/^#[0-9a-f]{6}$/i.test(x))?s.customTheme:undefined;
 return {theme:theme==="Custom"&&!customTheme?"Lavender":theme,...(customTheme?{customTheme}:null)};
}
async function read(files,key){try{const raw=await files.read(key);return raw==null?null:JSON.parse(raw)}catch{return null}}
async function readDeviceTheme(files){return validTheme(await read(files,themeKey))}
async function prefetchAppearance(files,uid){
 if(!/^[a-zA-Z0-9_-]+$/.test(uid))throw Error("Invalid appearance account.");
 const layoutKey="ttc-device-layout-v1-"+uid;
 const [rawTheme,layout]=await Promise.all([read(files,themeKey),read(files,layoutKey)]);
 return {uid,rawTheme,layout};
}
const synced=s=>s?.appearanceSyncVersion===1;
function restoreAppearance(settings,before,keys=allKeys){
 for(const k of keys){delete settings[k];if(before[k]!==undefined)settings[k]=before[k]}
}
async function attachAppearance(repo,{files,uid,prior,changed=()=>{},preloaded,initialSnapshot,onInitial}){
 if(!/^[a-zA-Z0-9_-]+$/.test(uid))throw Error("Invalid appearance account.");
 const prepared=preloaded?await preloaded:null;
 const {rawTheme,layout}=prepared?.uid===uid?prepared:await prefetchAppearance(files,uid);
 const limited=!!repo.mode;
 const initial=initialSnapshot||repo.snapshot();
 // Only use a legacy layout belonging to this account. A device-wide
 // signed-out theme must not become another account's cloud preference.
 const legacyLayout=layout&&typeof layout==="object"&&!Array.isArray(layout)?pick(layout,layoutKeys):null;
 let deviceTheme=validTheme(rawTheme||prior||initial.settings);
 let cachedTheme=rawTheme?validTheme(rawTheme):null;
 const accountChoice=new WeakSet();
 function display(data){
  if(!data)return data;
  const settings={...data.settings};
  if(limited){settings.theme=["Classic","Lavender"].includes(deviceTheme.theme)?deviceTheme.theme:"Lavender";delete settings.customTheme;}
  else if(legacyLayout&&!synced(settings)){
   // Existing users keep their current look until an explicit appearance
   // save or account-layout choice. No startup migration/write.
   for(const key of allKeys)delete settings[key];Object.assign(settings,clone(legacyLayout),clone(deviceTheme));
  }else{
   const selected=validTheme(settings);
   delete settings.customTheme;Object.assign(settings,selected);
  }
  return {...data,settings};
 }
 // The sign-in cache is not authoritative for Premium. A local cache failure
 // must not turn a confirmed cloud save into a failed save.
 async function rememberTheme(view,initial=false){
  if(!view)return view;
  const next=validTheme(view.settings);
  if(initial||!equal(next,cachedTheme))changed(next);
  if(!equal(next,cachedTheme)){
   cachedTheme=next;
   try{await files.write(themeKey,JSON.stringify(next))}catch{}
  }
  return view;
 }
 const rawEdit=repo.edit.bind(repo);
 async function edit(revision,change,...args){
  let nextDeviceTheme=deviceTheme;
  const result=await rawEdit(revision,d=>{
   const before=d.settings,view=display(d),oldAppearance=pick(view.settings,allKeys);Object.assign(d,view);
   const ret=change(d);if(ret?.then)throw Error("Library edits must be synchronous.");
   const proposed=pick(d.settings,allKeys);
   if(limited){
    if(!equal(pick(proposed,themeKeys),pick(oldAppearance,themeKeys)))nextDeviceTheme=validTheme({...deviceTheme,...proposed});
    restoreAppearance(d.settings,before,themeKeys);
   }else{
    const explicitSync=synced(d.settings)&&!synced(before),useAccount=accountChoice.has(d);
    if(useAccount||(!explicitSync&&equal(proposed,oldAppearance))){
     // An unrelated book/preference save must never upload a legacy layout
     // or materialize defaults from the projection.
     restoreAppearance(d.settings,before);
    }else{
     // One intentional appearance save adopts the current layout atomically
     // with the sync marker, using existing scoped settings field masks.
     const clean=validTheme(d.settings);
     delete d.settings.customTheme;Object.assign(d.settings,clean);
     d.settings.appearanceSyncVersion=1;
    }
   }
   return ret;
  },...args);
  deviceTheme=nextDeviceTheme;
  return rememberTheme(display(result));
 }
 const wrapped={...repo,snapshot:()=>display(repo.snapshot()),edit,
  hasLegacyAppearance:!limited&&!!legacyLayout,
  chooseSharedAppearance(d,useAccount=false){
   if(limited)throw Error("Cloud appearance requires Premium.");
   if(useAccount)accountChoice.add(d);
   d.settings.appearanceSyncVersion=1;
  }};
 if(repo.refreshCloud)wrapped.refreshCloud=async(...args)=>rememberTheme(display(await repo.refreshCloud(...args)));
 if(repo.syncStartup)wrapped.syncStartup=async(...args)=>rememberTheme(display(await repo.syncStartup(...args)));
 if(repo.hydrateStartup)wrapped.hydrateStartup=async(...args)=>rememberTheme(display(await repo.hydrateStartup(...args)));
 if(repo.resolvePending)wrapped.resolvePending=async(...args)=>rememberTheme(display(await repo.resolvePending(...args)));
 if(repo.readingSession)wrapped.readingSession=(options,onSaved)=>repo.readingSession(options,data=>{
  const view=display(data);void rememberTheme(view);onSaved(view);
 });
 // Reuse the caller's already-confirmed local startup snapshot. Only the
 // sign-in theme cache can be written here; never the cloud settings doc.
 const view=display(initial);
 await rememberTheme(view,true);
 if(initialSnapshot&&onInitial)onInitial(view);
 return wrapped;
}
module.exports={attachAppearance,readDeviceTheme,prefetchAppearance,validTheme,layoutKeys};
