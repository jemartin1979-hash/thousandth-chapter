const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('app.js','utf8');
const startup=src.slice(src.indexOf('async function firebaseModule('),src.indexOf('const themes='));
function context(sdk,ready=Promise.resolve(),nativeCleanup=async()=>{}){
 const root={textContent:'',children:[],append(x){this.children.push(x)}};
 let registered=false, initialized=false;
 const local={}, indexed={};
 const auth={authStateReady:()=>ready};
 const modules={app:{initializeApp:()=>({})},auth:{browserLocalPersistence:local,indexedDBLocalPersistence:indexed,initializeAuth(app,options){initialized=true;assert.equal(options.persistence[0],local);assert.equal(options.persistence[1],indexed);assert(!options.popupRedirectResolver);return auth},getAuth(){throw Error('Browser auth must not initialize on iOS')},setPersistence(){throw Error('Browser persistence must not run on iOS')},onAuthStateChanged(){registered=true}},firestore:{getFirestore:()=>({})},functions:{getFunctions:()=>({})}};
 const ctx={isIOSNative:()=>true,Capacitor:{isNativePlatform:()=>true,Plugins:{FirebaseAuthentication:{signOut:nativeCleanup,getCurrentUser:async()=>({user:null})}}},TTCFirebaseModules:sdk?modules:undefined,TTC_TEST_CONFIG:{projectId:'thousandth-chapter-dev'},checkAndroidAtStartup(){},initializeIOSUpdates(){},openDB:async()=>({}),read:async()=>null,navigator:{},location:{search:'',reload(){}},window:{addEventListener(){}},document:{createElement:()=>({})},$:()=>root,URLSearchParams,setTimeout,clearTimeout,console,db:null,legacy:null,sdk:null,auth:null,store:null};
 vm.createContext(ctx);
 return {ctx,root,registered:()=>registered,initialized:()=>initialized};
}
(async()=>{
 const ok=context(true);
 await vm.runInContext(startup+';startCloud()',ok.ctx);
 assert(ok.initialized());assert(ok.registered());
 assert.equal(await vm.runInContext("firebaseModule('functions')",ok.ctx),ok.ctx.TTCFirebaseModules.functions);
 const uncleared=context(true,Promise.resolve(),async()=>{throw Error('Native cleanup failed')});
 await vm.runInContext(startup+';startCloud()',uncleared.ctx);
 assert(!uncleared.registered(),'Failed native cleanup must not resume the library session');
 assert.match(uncleared.root.textContent,/Native cleanup failed/);
 const missing=context(false);
 await vm.runInContext(startup+';startCloud()',missing.ctx);
 assert.match(missing.root.textContent,/bundled Firebase app module did not load/);
 assert.equal(missing.root.children[0].textContent,'Retry');
 await assert.rejects(vm.runInContext("iosStartupDeadline(new Promise(()=>{}),'Test stage',5)",ok.ctx),/Test stage timed out/);
 console.log('PASS: iOS bundled Firebase, native-specific auth setup, observer registration, missing-bundle retry, startup timeout');
})().catch(e=>{console.error(e);process.exitCode=1});
