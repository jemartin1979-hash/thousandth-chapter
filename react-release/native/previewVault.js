// Native only. The key stays in the platform keystore. A preview never
// supplies its own authority: the active server grant must match on both
// sides of every asynchronous read. No sharing credentials are serialized.
const {gcm}=require("@noble/ciphers/aes");
const {utf8ToBytes,bytesToUtf8}=require("@noble/ciphers/utils");
const {fromByteArray:encode,toByteArray:decode}=require("base64-js");
const fields="title author isbn asin edition publisher published format added status owned borrowed tbr wishlist sharedReading sharedProgressPercent sharedLastRead cover coverZoom coverX coverY".split(" ");
const limit=4*1024*1024,week=7*86400000;
const scope={recent:"recent",reading:"readingStatus",finished:"readHistory",wishlist:"wishlist",tbr:"tbr",owned:"owned"};
function project(row){
 return {more:row.more===true,books:row.books.slice(0,20).map(b=>{
   const out={};
   for(const k of fields)if(["string","boolean","number"].includes(typeof b[k]))out[k]=b[k];
   return out;
 })};
}
function createVault(io){
 const pending=new Map();
 function key(uid){
  if(!pending.has(uid)){
   const task=io.key(uid).finally(()=>pending.delete(uid));
   pending.set(uid,task);
  }
  return pending.get(uid);
 }
 async function open({uid,id,kind,current,signal},load){
  function marker(){
   const snapshot=current();
   const g=snapshot?.connections?.find(c=>c.id===id&&c.status==="accepted"&&c.direction==="incoming");
   if(!uid||!scope[kind]||!g?.collections?.includes(scope[kind])||!(snapshot.until>Date.now())||signal?.aborted)throw Error("Shared permission expired");
   if(snapshot.sharedSync!==1||typeof g.sync?.grant!=="string"||!g.sync.grant||typeof g.sync.head!=="string"||!g.sync.head)return null;
   return JSON.stringify([1,uid,id,kind,g.role,g.borrowingAllowed,g.collections,g.sync.grant,g.sync.head]);
  }
  const auth=marker();
  if(!auth)return load();
  const check=()=>{if(marker()!==auth)throw Error("Shared access changed")};
  let secret,slot,hit;
  try{
   slot=await io.slot(uid,id,kind);
   secret=await key(uid);
   const blob=await slot.read();
   check();
   if(blob&&blob.length<=limit*2){
    const bytes=decode(blob);
    const clear=gcm(secret,bytes.slice(0,12),utf8ToBytes(auth)).decrypt(bytes.slice(12));
    const saved=JSON.parse(bytesToUtf8(clear)),age=Date.now()-saved.at;
    if(age>=0&&age<week&&Array.isArray(saved.row?.books))hit=saved.row;
   }
  }catch{} // Missing, incompatible or corrupt files are ordinary cache misses.
  check();
  if(hit)return hit;
  const row=await load();
  check();
  if(secret&&slot&&Array.isArray(row?.books)&&row.books.length<=20){
   try{
    const data=utf8ToBytes(JSON.stringify({at:Date.now(),row:project(row)}));
    if(data.length<=limit){
     const nonce=io.random(12),cipher=gcm(secret,nonce,utf8ToBytes(auth)).encrypt(data);
     const bytes=new Uint8Array(12+cipher.length);
     bytes.set(nonce);bytes.set(cipher,12);
     check();await slot.write(encode(bytes));
    }
   }catch{} // Storage pressure cannot break an authorized live shelf.
  }
  check();
  return row;
 }
 return {open,clear:uid=>io.clear(uid),position:io.position};
}
function nativeVault(){
 const {Platform}=require("react-native");
 if(Platform.OS==="web")return null;
 const {Directory,File,Paths}=require("expo-file-system");
 const secure=require("expo-secure-store"),crypto=require("expo-crypto");
 const hash=text=>crypto.digestStringAsync(crypto.CryptoDigestAlgorithm.SHA256,text);
 const root=async uid=>new Directory(Paths.document,"ttc-shelves-v1",await hash(uid));
 const keyName=async uid=>"ttc.shelves."+await hash(uid);
 const options={keychainAccessible:secure.WHEN_UNLOCKED_THIS_DEVICE_ONLY};
 async function file(uid,id,kind,ext){
  const dir=await root(uid);
  dir.create({intermediates:true,idempotent:true});
  return new File(dir,(await hash(JSON.stringify([id,kind])))+ext);
 }
 return createVault({
  random:n=>crypto.getRandomBytes(n),
  async key(uid){
   const name=await keyName(uid),raw=await secure.getItemAsync(name,options);
   if(raw)return decode(raw);
   const bytes=crypto.getRandomBytes(32);
   await secure.setItemAsync(name,encode(bytes),options);
   return bytes;
  },
  async slot(uid,id,kind){
   const f=await file(uid,id,kind,".bin");
   return {read:()=>f.exists&&f.size<=limit*2?f.text():null,write:v=>f.write(v)};
  },
  async position(uid,id,kind){
   const f=await file(uid,id,kind,".pos");
   return {read:()=>f.exists?Number(f.textSync()):0,write:x=>f.write(String(x))};
  },
  async clear(uid){
   await secure.deleteItemAsync(await keyName(uid),options);
   const dir=await root(uid);if(dir.exists)dir.delete();
  }
 });
}
module.exports={createVault,nativeVault};
