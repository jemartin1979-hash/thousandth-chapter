import { Platform } from "react-native";
import { requireNativeModule } from "expo-modules-core";
import { readLegacyState, buildPage, validateLegacy } from "./legacyRead";
export async function readLegacyDevice(uid,archive,guard){
 guard();
 let value;
 if(Platform.OS==="web")value=await readLegacyState(globalThis.indexedDB,uid,archive);
 else {
   const raw=await requireNativeModule("TTCLegacyStorage").read(buildPage(uid,archive));
   guard();
   const result=JSON.parse(raw);if(!result?.ok)throw Error("Previous library storage could not be verified.");
   value=result.value;
 }
 guard();return validateLegacy(value,uid);
}
// Preserve an immutable copy of recovered device data, account-scoped. Do not
// overwrite a previous recovery with a later empty result. The old store remains intact.
export async function preserveLegacyDevice(files,uid,value,guard){
 guard();
 const key="ttc-legacy-recovery-v1-"+uid;
 const raw=await files.read(key);guard();
 if(raw!==null){
   const previous=validateLegacy(JSON.parse(raw),uid);
   // Retain the first recovery snapshot; a later legacy rollback may create
   // new device-only changes. Store them separately rather than replace it.
   const meaningful=v=>!!(v.free||v.archive||v.priorArchive||v.pending.length||Object.keys(v.drafts).length);
   if(!meaningful(value)&&meaningful(previous))return previous;
   const now=JSON.stringify(value);
   if(JSON.stringify(previous)!==now)await files.write(key+"-latest",now);
   guard();return value;
 }
 await files.write(key,JSON.stringify(value));guard();
 return value;
}
