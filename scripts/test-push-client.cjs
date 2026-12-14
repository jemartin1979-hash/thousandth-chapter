const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('app.js','utf8');
const segment=src.slice(src.indexOf('const nativePushKinds='),src.indexOf('function initializeNativePush('));
let localUid='a',platform='android',sent=[],channels=[],dest=[],duringChannel;
const ctx={isAndroidNative:()=>platform==='android',cloudReady:true,cloudUser:{uid:'a'},pushLocal:()=>({uid:localUid}),openMore:x=>dest.push(x),Capacitor:{Plugins:{LocalNotifications:{createChannel:async x=>{channels.push(x);duringChannel?.()},schedule:async x=>sent.push(x)}}}};
vm.createContext(ctx);vm.runInContext(segment,ctx);
const run=s=>vm.runInContext(s,ctx);
(async()=>{
 await run("presentAndroidPush({notification:{data:{kind:'invitation'}}})");
 assert.equal(sent.length,1);assert.equal(sent[0].notifications[0].body,'You have a new library connection invitation.');
 assert.equal(channels[0].id,'ttc_library_alerts');assert.equal(channels[0].importance,4);
 await run("presentAndroidPush({notification:{data:{kind:'revoked'}}})");assert.equal(sent.length,2);
 assert.equal(sent[1].notifications[0].extra.kind,'revoked');
 await run("presentAndroidPush({notification:{data:{kind:'unknown'}}})");assert.equal(sent.length,2);
 platform='ios';await run("presentAndroidPush({notification:{data:{kind:'test'}}})");assert.equal(sent.length,2);
 platform='android';localUid='b';await run("presentAndroidPush({notification:{data:{kind:'test'}}})");assert.equal(sent.length,2);
 localUid='a';duringChannel=()=>{ctx.cloudUser={uid:'b'};localUid='b'};
 await run("presentAndroidPush({notification:{data:{kind:'test'}}})");assert.equal(sent.length,2);
 duringChannel=null;ctx.cloudUser={uid:'a'};localUid='a';run("openPushDestination('revoked')");run("openPushDestination('bookAdded')");assert.deepEqual(dest,['sharing','sharing']);
 ctx.go = (page,options) => dest.push(options?[page,options.source,options.filters.notificationBookId]:page);
 dest.length=0;run("openPushDestination({kind:'bookAdded',recipientUid:'a',connectionId:'shared',bookId:'exact-book'})");
 assert.deepEqual(dest,[['library','shared','exact-book']]);
 dest.length=0;run("openPushDestination({kind:'bookAdded',recipientUid:'wrong',connectionId:'shared',bookId:'private'})");assert.deepEqual(dest,[]);
 await run("presentAndroidPush({notification:{data:{kind:'bookAdded',recipientUid:'a',connectionId:'shared',bookId:'exact-book'},body:'A reader added a book.'}})");
 assert.equal(sent.at(-1).notifications[0].body,'A reader added a book.');assert.equal(sent.at(-1).notifications[0].extra.bookId,'exact-book');
 for (const kind of ['readingGoal', 'collectionGoal']) {
   dest.length = 0;
   run(`openPushDestination('${kind}')`);
   assert.deepEqual(dest, ['goals']);
 }
 dest.length=0;
 const announce={kind:'adminAnnouncement',recipientUid:'a',destination:'backup',title:'Back Up Your Library'};
 ctx.announce=announce;
 run('openPushDestination(announce)');assert.deepEqual(dest,['backup']);
 dest.length=0;
 run("openPushDestination({...announce,recipientUid:'wrong'})");assert.deepEqual(dest,[]);
 run("openPushDestination({...announce,destination:'https://invalid.example'})");assert.deepEqual(dest,[]);
 run("openPushDestination({...announce,recipientUid:''})");assert.deepEqual(dest,[]);
 const old=sent.length;
 await run("presentAndroidPush({notification:{data:announce,body:'Export both backups.'}})");
 assert.equal(sent.length,old+1);
 assert.equal(sent.at(-1).notifications[0].title,'Back Up Your Library');
 assert.equal(sent.at(-1).notifications[0].body,'Export both backups.');
 assert.equal(sent.at(-1).notifications[0].extra.destination,'backup');
 dest.length=0;
 ctx.cloudReady=false;run('openPushDestination(announce)');assert.deepEqual(dest,[]);
 ctx.cloudReady=true;run('flushPendingPushDestination()');assert.deepEqual(dest,['backup']);
 console.log('PASS: Android native notification details, channel, revocation, account switch, iOS isolation and tap routing');
})().catch(e=>{console.error(e);process.exitCode=1});

// Exercise independent Android, iOS and web processes against one preference document.
// The small Firestore double publishes snapshots to every subscriber for that exact UID.
async function crossDevicePreferences() {
 const docs=new Map(), subscriptions=new Map(), writes=[];
 const snapshot=path=>({exists:()=>docs.has(path),data:()=>docs.get(path),metadata:{fromCache:false,hasPendingWrites:false}});
 const sdk={
  doc:(store,...segments)=>segments.join('/'),
  onSnapshot(path,options,callback) {
   const subscribers=subscriptions.get(path)||new Set();
   subscriptions.set(path,subscribers);
   subscribers.add(callback);
   callback(snapshot(path));
   return ()=>subscribers.delete(callback);
  },
  async setDoc(path,changes,options) {
   assert.equal(options.merge,true);
   writes.push({...changes});
   docs.set(path,{...docs.get(path),...changes});
   for(const callback of subscriptions.get(path)||[])callback(snapshot(path));
  }
 };
 const source=src.slice(src.indexOf('const pushCategories ='),src.indexOf('// Native push is opt-in'));
 assert.ok(source.includes('function setPushPreference('));
 const makeDevice=uid=>{
  const inputs=['invitation','accepted','revoked','disconnected','bookAdded','readingGoal','collectionGoal','requiredUpdate'].flatMap(name=>['email','push'].map(channel=>({name,dataset:{channel}})));
  const status={},retry={},fieldset={querySelectorAll:()=>inputs};
  const user={uid},device=vm.createContext({
   cloudReady:true,cloudUser:user,auth:{currentUser:user},sdk,store:{},
   $:id=>({'#pushCategories':fieldset,'#pushPreferenceStatus':status,'#retryPushPreferences':retry}[id])
  });
  vm.runInContext(source,device);
  vm.runInContext('watchPushPreferences()',device);
  return {device,checked:(key,channel='push')=>inputs.find(i=>i.name===key&&i.dataset.channel===channel).checked,
   set:(key,value,channel='push')=>device.setPushPreference(key,value,channel)};
 };
 const android=makeDevice('a'),ios=makeDevice('a'),different=makeDevice('b');
 assert.equal(ios.checked('bookAdded'),true);
 assert.equal(writes.length,0,'Upgrading a device must not overwrite any settings');
 await Promise.all([android.set('bookAdded',false),ios.set('accepted',false)]);
 const web=makeDevice('a');
 for(const device of [android,ios,web]) {
  assert.equal(device.checked('bookAdded'),false);
  assert.equal(device.checked('accepted'),false);
  assert.equal(device.checked('invitation'),true);
 }
 assert.equal(different.checked('bookAdded'),true);
 await web.set('invitation',false);
 assert.equal(android.checked('invitation'),false);
 assert.equal(ios.checked('invitation'),false);
 assert.deepEqual(writes,[{bookAdded:false},{accepted:false},{invitation:false}]);
 assert.equal(ios.checked('invitation','email'),false);
 assert.equal(ios.checked('bookAdded','email'),false);
 assert.equal(ios.checked('collectionGoal','push'),true);
 await android.set('bookAdded',true,'email');
 await ios.set('readingGoal',true,'push');
 assert.equal(web.checked('bookAdded','email'),true);
 assert.equal(web.checked('bookAdded','push'),false);
 assert.equal(web.checked('readingGoal','push'),true);
 assert.equal(web.checked('readingGoal','email'),false);
 const path='users/a/preferences/notifications';
 const lastCallback=[...subscriptions.get(path)].at(-1);
 vm.runInContext("stopPushPreferences(); cloudUser={uid:'b'};auth.currentUser=cloudUser;watchPushPreferences()",web.device);
 lastCallback(snapshot(path));
 assert.equal(web.checked('bookAdded'),true,'Late callbacks from another account are ignored');
 assert.equal(subscriptions.get(path).size,2,'Old account listener removed');
}
crossDevicePreferences().then(()=>console.log('PASS: cross-device category synchronization, upgrade defaults and account isolation'))
 .catch(error=>{console.error(error);process.exitCode=1});
