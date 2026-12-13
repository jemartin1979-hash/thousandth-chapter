'use strict';
const assert = require('node:assert/strict');
const {milestoneService} = require('../functions-push/milestones');
const history = new Map(), deliveries = new Map();
let time = Date.UTC(2026,2,5), bookScans = 0, failOnce = false;
class Stamp {
  constructor(ms) { this.seconds=Math.floor(ms/1000); this.nanoseconds=ms%1000*1e6; }
  toMillis() { return this.seconds*1000+this.nanoseconds/1e6; }
  static fromMillis(ms) { return new Stamp(ms); }
}
const value = (path, when) => history.get(path)?.findLast(v=>v.time<=when)?.data;
function write(path, data) {
  if (!history.has(path)) history.set(path,[]);
  history.get(path).push({time,data});
}
const snapshot = (path,when) => ({ref:doc(path),data:()=>value(path,when)});
function doc(path) {
  return {path,get:async()=>snapshot(path,time),delete:async()=>write(path,undefined),create:async data=>{
    if (value(path,time)) throw Object.assign(Error('Already exists'),{code:6});
    write(path,data);
  }};
}
function collection(path) {
  return {path,select(...fields) {
    assert.deepEqual(fields,['owned','borrowed','format','readings']);
    this.projectsBooks=true;return this;
  },where(key,op,num) {assert.equal(op,'<=');this.condition=d=>d[key]<=num;return this;},limit(n) {this.max=n;return this;},
  read(when) {
    if (this.projectsBooks) bookScans++;
    const paths=[...history.keys()].filter(p=>p.startsWith(path+'/') && !p.slice(path.length+1).includes('/'));
    const docs=paths.map(p=>snapshot(p,when)).filter(s=>s.data()&&(!this.condition||this.condition(s.data())));
    return {docs:docs.slice(0,this.max??docs.length)};
  },get(){return this.read(time)}};
}
const db = {doc,collection,runTransaction:async(fn,options)=>{
  const when=options?.readTime?.toMillis() ?? time;
  return fn({
    get:async r=>r.read?r.read(when):snapshot(r.path,when),
    delete:r=>write(r.path,undefined),
    set:(r,data,opts)=>write(r.path,opts?.merge?{...value(r.path,time),...data}:data)
  });
}};
const service=milestoneService({db,project:()=>'thousandth-chapter-dev',now:()=>time,
  deliverAlert:async({uid,kind,eventId})=>{
    if (failOnce) { failOnce=false; throw Error('temporary delivery failure'); }
    deliveries.set(uid+'/'+eventId,kind);
  }});
const date=y=>[{finished:y+'-01-01'}];
const prefs='users/u/preferences/notifications', library='users/u/preferences/library';
function change(path,data) {
  const before=value(path,time);
  time++;write(path,data);
  const stamp=new Stamp(time);
  return {time:new Date(time).toISOString(),params:{uid:'u',preferenceId:path.split('/').at(-1)},
    data:{before:{data:()=>before,updateTime:stamp},after:{data:()=>data,updateTime:stamp}}};
}
async function book(id,record) {return service.bookEvent(change('users/u/books/'+id,record));}
async function advance() {time+=5*60*1000;await service.flush();}
(async()=>{
  write('approvedUsers/u',{enabled:true});write(prefs,{readingGoal:false,collectionGoal:false});
  change(library,{ownershipGoal:3,goals:{2026:2},physicalGoalEnabled:false,readingChallengeEnabled:false});
  await book('one',{owned:true,format:'Paperback',readings:date('2026')});
  await book('borrowed',{owned:true,borrowed:true});await book('digital',{owned:true,format:'Kindle'});
  const enable=change(prefs,{readingGoal:true,collectionGoal:false,email_collectionGoal:true});
  await book('two',{owned:true,readings:date('2026')});
  await book('three',{owned:true});
  // The preferences event arrives after the two book events. Baseline reads use the opt-in snapshot.
  failOnce=true;
  await assert.rejects(service.preferencesEvent(enable),/temporary/);
  assert.equal((await db.collection('goalMilestoneWorkV1').get()).docs.length,1);
  await service.flush();
  assert.equal(deliveries.size,2,'no timer or clock advance for milestone recovery');
  const beforeBulk=bookScans;
  for (let i=0;i<120;i++) await book('bulk'+i,{owned:true});
  assert.equal(bookScans,beforeBulk,'no book collection scan inside a book trigger');
  assert.equal((await db.collection('goalMilestoneWorkV1').get()).docs.length,0);
  await service.flush();
  assert.deepEqual([...deliveries.values()].sort(),['collectionGoal','readingGoal']);
  assert.ok(deliveries.has('u/reading:2026:2') && deliveries.has('u/collection:3'));
  const afterDelivery=bookScans;
  await book('one-more',{owned:true});await advance();
  assert.equal(bookScans,afterDelivery,'settled targets skip further collection scans');

  // A lowered collection goal that was already met is a baseline; editing a title cannot trigger an alert.
  await service.preferencesEvent(change(library,{ownershipGoal:2,goals:{2026:2}}));
  await book('bulk0',{owned:true,title:'Renamed'});await advance();
  assert.equal(deliveries.size,2);
  await service.preferencesEvent(change(library,{ownershipGoal:1000,goals:{2026:3}}));
  const disable=change(prefs,{readingGoal:false,collectionGoal:false,email_collectionGoal:true});
  await service.preferencesEvent(disable);
  await book('audio',{owned:true,format:'Audiobook',readings:date('2026')});
  await service.preferencesEvent(enable); // Delayed replay must not undo an opt-out.
  await advance();assert.equal(deliveries.size,2);
  await service.preferencesEvent(change(prefs,{readingGoal:true,collectionGoal:false,email_collectionGoal:true}));
  await advance();assert.equal(deliveries.size,2,'re-enabling does not announce the existing 3 readings');
  await service.preferencesEvent(change(library,{ownershipGoal:1000,goals:{2026:4,2027:1}}));
  write('approvedUsers/u',{enabled:false});await book('another-read',{readings:date('2026')});
  await advance();assert.equal(deliveries.size,2);
  write('approvedUsers/u',{enabled:true});
  time=Date.UTC(2027,0,2);
  await book('new-year',{readings:date('2027')});
  assert.ok(deliveries.has('u/reading:2027:1'),'new year sent immediately');await advance();

  // Existing users without server-side goal state start from their current totals.
  write('goalMilestoneStatesV1/u',undefined);
  await book('legacy-book',{owned:true,readings:date('2027')});await advance();
  assert.equal(deliveries.size,3);
  console.log('PASS: opt-in baseline, real collection and annual counts, bulk coalescing, safe replay, target changes, opt-out, suspended access and year rollover');
})().catch(e=>{console.error(e);process.exitCode=1});
