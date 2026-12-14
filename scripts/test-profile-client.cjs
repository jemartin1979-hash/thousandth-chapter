const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('app.js','utf8'),segment=src.slice(src.indexOf('function profilePhotoValid('),src.indexOf('function invitationPanel('));
let data={libraryName:'Existing library',goals:{2026:42}},cached={snapshot:{settings:{libraryName:'Cached library'}},pending:[{id:'book1'}]},writes=0;
const ctx={cloudUser:{uid:'a'},auth:{currentUser:{uid:'a'}},settings:{...data},cloudBase:{settings:{...data}},clone:x=>JSON.parse(JSON.stringify(x)),navigator:{onLine:true},store:{},cloudRefs:()=>({settings:'users/a/preferences/library'}),sdk:{runTransaction:async(_,fn)=>fn({get:async()=>({data:()=>data}),set:(r,v,opts)=>{assert(opts.merge);data={...data,...v};writes++}})},offlineRecord:async(uid,fn)=>{assert.equal(uid,'a');cached=fn(cached)}};
vm.createContext(ctx);vm.runInContext(segment,ctx);
const run=x=>vm.runInContext(x,ctx);
(async()=>{
 assert.equal(run("profileComplete({firstName:' ',lastName:'Reader'})"),false);
 assert.equal(run("profileComplete({firstName:'Alice',lastName:'Reader'})"),true);
 assert.equal(run("profilePrefill({displayName:'Alice Marie Reader'},null).lastName"),'Marie Reader');
 assert.equal(run("profilePhotoValid('data:image/svg+xml;base64,AAAA')"),false);
 await assert.rejects(run("saveUserProfile(cloudUser,{firstName:'Alice',lastName:'',photo:''},'en')"));
 assert.equal(run('preferredBookLanguage(settings)'),'en');
 for(const invalid of [undefined,null,'','xx','constructor']){
  ctx.invalid=invalid;
  await assert.rejects(run("saveUserProfile(cloudUser,{firstName:'A',lastName:'B',photo:''},invalid)"),/book language/);
 }
 assert.equal(writes,0);
 await run("saveUserProfile(cloudUser,{firstName:' Alice ',lastName:' Reader ',photo:''},'es')");
 for(const prefs of [data,ctx.settings,ctx.cloudBase.settings,cached.snapshot.settings]){
  assert.equal(prefs.recommendationLanguage,'es');
  assert.equal(prefs.userProfile.recommendationLanguage,undefined);
 }
 assert.equal(data.libraryName,'Existing library');assert.equal(data.goals[2026],42);assert.equal(data.userProfile.firstName,'Alice');assert.equal(cached.pending[0].id,'book1');assert.equal(cached.snapshot.settings.libraryName,'Cached library');
 ctx.navigator.onLine=false;await assert.rejects(run("saveUserProfile(cloudUser,{firstName:'A',lastName:'B',photo:''},'en')"));assert.equal(writes,1);
 ctx.navigator.onLine=true;ctx.auth.currentUser={uid:'b'};await assert.rejects(run("saveUserProfile(cloudUser,{firstName:'A',lastName:'B',photo:''},'en')"));assert.equal(writes,1);
 assert.match(src,/if\(!profileComplete\(settings.userProfile\)\)\{profileSetupScreen\(user\);return\}/);
 assert.match(src,/profile-submit-actions/);
 assert.match(src,/logout.type='button'/);
 assert.match(src,/d.querySelector\('\.profile-submit-actions'\).append\(logout\)/);
 assert.match(fs.readFileSync('style.css','utf8'),/\.profile-submit-actions\{display:flex/);
 assert.match(src,/\['profile','Profile & Appearance'\]/);assert.match(src,/profileAvatar\(item.profile\)/);
 console.log('PASS: required first and last name, prefill, optional validated photo, profile-only cloud merge and cache, account switch, startup gate and profile tab');
})().catch(e=>{console.error(e);process.exitCode=1});
