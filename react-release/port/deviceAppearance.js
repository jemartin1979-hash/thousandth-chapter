// Visual preferences are local to this installation. The theme is device-wide
// so it can also style sign-in. Layout is scoped to the signed-in account to
// keep shared-library grant IDs and shelf names from crossing account boundaries.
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
async function read(files,key){const raw=await files.read(key);return raw==null?null:JSON.parse(raw)}
async function readDeviceTheme(files){return validTheme(await read(files,themeKey))}
async function prefetchAppearance(files,uid){
 if(!/^[a-zA-Z0-9_-]+$/.test(uid))throw Error("Invalid appearance account.");
 const layoutKey="ttc-device-layout-v1-"+uid;
 const [rawTheme,layout]=await Promise.all([read(files,themeKey),read(files,layoutKey)]);
 return {uid,rawTheme,layout};
}
async function attachAppearance(repo,{files,uid,prior,changed=()=>{},preloaded,initialSnapshot,onInitial}){
 if(!/^[a-zA-Z0-9_-]+$/.test(uid))throw Error("Invalid appearance account.");
 const layoutKey="ttc-device-layout-v1-"+uid;
 const prepared=preloaded?await preloaded:null;
 let {rawTheme,layout}=prepared?.uid===uid?prepared:await prefetchAppearance(files,uid);
 let theme=validTheme(rawTheme||prior);
 const limited=!!repo.mode;
 if(!rawTheme){await files.write(themeKey,JSON.stringify(theme))}
 if(!layout){layout=pick(prior,layoutKeys);await files.write(layoutKey,JSON.stringify(layout))}
 changed(theme);
 function display(data){
  if(!data)return data;
  const settings={...data.settings};
  // Free continues to expose starter themes only; previously stored Premium
  // layouts remain private and can be restored when the account upgrades.
  if(limited){settings.theme=["Classic","Lavender"].includes(theme.theme)?theme.theme:"Lavender";delete settings.customTheme;}
  else {for(const key of allKeys)delete settings[key];Object.assign(settings,clone(layout),clone(theme))}
  return {...data,settings};
 }
 const rawEdit=repo.edit.bind(repo);
 async function edit(revision,change,...args){
  let nextTheme=theme,nextLayout=layout;
  const result=await rawEdit(revision,d=>{
   const before=d.settings,view=display(d),oldTheme=pick(view.settings,themeKeys);Object.assign(d,view);
   const ret=change(d);if(ret?.then)throw Error("Library edits must be synchronous.");
   const proposed=pick(d.settings,themeKeys);
   if(!equal(proposed,oldTheme))nextTheme=validTheme({...theme,...proposed});
   if(!limited)nextLayout=pick(d.settings,layoutKeys);
   // Do not upload or delete any legacy appearance fields. The underlying
   // repository sees exactly its previous raw cloud preference values.
   const restored={...d.settings};
   for(const k of limited?themeKeys:allKeys){delete restored[k];if(before[k]!==undefined)restored[k]=before[k]}
   d.settings=restored;
   return ret;
  },...args);
  if(!equal(nextTheme,theme)){await files.write(themeKey,JSON.stringify(nextTheme));theme=nextTheme;changed(theme)}
  if(!equal(nextLayout,layout)){await files.write(layoutKey,JSON.stringify(nextLayout));layout=nextLayout}
  return display(result);
 }
 const wrapped={...repo,snapshot:()=>display(repo.snapshot()),edit};
 if(repo.refreshCloud)wrapped.refreshCloud=async(...args)=>display(await repo.refreshCloud(...args));
 if(repo.syncStartup)wrapped.syncStartup=async(...args)=>display(await repo.syncStartup(...args));
 if(repo.hydrateStartup)wrapped.hydrateStartup=async(...args)=>display(await repo.hydrateStartup(...args));
 if(repo.resolvePending)wrapped.resolvePending=async(...args)=>display(await repo.resolvePending(...args));
 if(repo.readingSession)wrapped.readingSession=(options,onSaved)=>repo.readingSession(options,data=>onSaved(display(data)));
 // The caller already copied/validated the raw personal snapshot. Reuse it
 // for the first Reader frame instead of cloning the entire library twice.
 if(initialSnapshot&&onInitial)onInitial(display(initialSnapshot));
 return wrapped;
}
module.exports={attachAppearance,readDeviceTheme,prefetchAppearance,validTheme,layoutKeys};

