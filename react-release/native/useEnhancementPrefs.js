// Preferences are projected from the account's already-loaded settings
// document (including its cached startup copy). No separate storage read,
// listener, timer, or network request is needed to display them.
const fields=Object.freeze({
  quickAdd:"quickAddEnabled",
  guideDismissed:"gettingStartedDismissed",
  releaseReminders:"wishlistReleaseReminders",
  releaseDismissed:"wishlistReleaseReminderDismissed",
  challenges:"readingChallengeTargets",
  challengeDecade:"readingChallengeDecade"
});
const challengeKinds=["Genres","Authors","Decade","Owned Books","Series"];
const targets=new Set([1,2,3,5,10,20]);
const validDate=value=>typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value);
function cleanChallenges(input){
  if(!input||typeof input!=="object"||Array.isArray(input))return {};
  const result={};
  for(const [year,value] of Object.entries(input)){
    if(!/^[12]\d{3}$/.test(year)||!value||typeof value!=="object")continue;
    const next={};
    for(const kind of challengeKinds)if(targets.has(value[kind]))next[kind]=value[kind];
    if(Object.keys(next).length)result[year]=next;
  }
  return result;
}
function normalize(key,value){
  if(key==="quickAdd"||key==="guideDismissed"||key==="releaseReminders")return value===true;
  if(key==="releaseDismissed")return validDate(value)?value:"";
  if(key==="challengeDecade")return Number.isInteger(value)&&value>=1950&&value<=2020&&value%10===0?value:1990;
  if(key==="challenges")return cleanChallenges(value);
}
function equal(a,b){return JSON.stringify(a)===JSON.stringify(b)}
export function enhancementPrefs(settings={}){
  return Object.fromEntries(Object.entries(fields).map(([key,field])=>[key,normalize(key,settings[field])]));
}
// Return only changed top-level fields. Defaults need not be materialized.
// Separate fields permit the repository's existing conflict-safe masked
// rebase to preserve unrelated settings changed on a different device.
export function enhancementPreferenceChanges(settings,patch){
  const before=enhancementPrefs(settings),out={};
  for(const [key,value] of Object.entries(patch||{})){
    if(!Object.hasOwn(fields,key))continue;
    const wanted=normalize(key,value);
    if(!equal(before[key],wanted))out[fields[key]]=wanted;
  }
  return out;
}
export function applyEnhancementPreferences(settings,patch){
  const changes=enhancementPreferenceChanges(settings,patch);
  if(!Object.keys(changes).length)return false;
  Object.assign(settings,changes);return true;
}
