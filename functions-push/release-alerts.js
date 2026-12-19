'use strict';

const {channelChoices} = require('./alert-channels');
const hosting = 'https://thousandth-chapter-dev.web.app';
const repository = 'https://api.github.com/repos/jemartin1979-hash/thousandth-chapter';
const distributions = ['web', 'ios', 'androidPlay', 'androidDev'];
const semver = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const day = 86400000;
function older(installed, available) {
  if (!semver.test(installed) || !semver.test(available)) return false;
  const a = installed.split('.').map(Number), b = available.split('.').map(Number);
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}
function wantsUpdates(prefs) {
  const choices = channelChoices(prefs || {}, 'requiredUpdate');
  return choices.email || choices.push;
}

async function availableRelease(fetchImpl = fetch, signal) {
  const get = url => fetchImpl(url, {signal: AbortSignal.timeout(10000), headers:{'User-Agent':'The-Thousandth-Chapter'}});
  const response = await get(hosting + '/update-policy.json');
  if (!response.ok) throw Error('Release policy temporarily unavailable.');
  const policy = await response.json();
  if (!semver.test(policy.latest) || typeof policy.beta !== 'boolean') throw Error('Invalid release policy.');
  const version = signal?.version || policy.latest;
  // The store markers are created only after the internal track commit or confirmed TestFlight delivery.
  const urls = {
    web: hosting + '/sw.js',
    ios: repository + '/git/ref/tags/testflight-ready-v' + version,
    androidPlay: repository + '/git/ref/tags/play-ready-v' + version,
    androidDev: repository + '/releases/tags/android-dev-v' + version
  };
  const ready = {};
  await Promise.all((signal?[signal.channel]:distributions).map(async channel => {
    try {
      const r = await get(urls[channel]);
      if (!r.ok) return;
      if (channel === 'web') {
        ready.web = (await r.text()).match(/thousandth-chapter-v([0-9.]+)/)?.[1] === version;
      } else if (channel === 'androidDev') {
        const release = await r.json();
        ready.androidDev = release.draft === false && release.assets?.some(a => a.name === 'thousandth-chapter-android-' + version + '.apk');
      } else {
        const ref = await r.json();
        ready[channel] = ref.ref === 'refs/tags/' + (channel === 'ios' ? 'testflight-ready-v' : 'play-ready-v') + version;
      }
    } catch { /* Other distributions may already be confirmed. Retry this one on the next check. */ }
  }));
  const versions={};
  if(signal){
    if(!ready[signal.channel]||signal.channel==='web'&&policy.latest!==version||older(version,policy.latest))
      throw Error('Availability is not yet confirmed.');
    versions[signal.channel]=version;
    return {policy,ready,versions};
  }
  // iOS readiness is independent of the web release, and only signed-off, unexpired
  // build-specific markers created after App Store Connect confirmation are used.
  try {
    const response=await get(repository+'/git/matching-refs/tags/testflight-ready-v');
    if(response.ok){
      const rows=await response.json();
      const stamp=Date.now();
      const releases=rows.map(row=>String(row.ref||'').match(/^refs\/tags\/testflight-ready-v(\d+\.\d+\.\d+)-b(\d+)-t(\d+)$/)).filter(Boolean).map(m=>({version:m[1],build:Number(m[2]),published:Number(m[3])*1000})).filter(x=>semver.test(x.version)&&x.build>0&&x.published<=stamp&&stamp-x.published<85*day).sort((a,b)=>older(a.version,b.version)?1:older(b.version,a.version)?-1:b.build-a.build);
      if(releases.length){versions.ios=releases[0].version;ready.ios=true;}
    }
  } catch { /* Keep other distribution availability independent. */ }
  return {policy, ready, versions};
}

function eligibleChannels(rows, release, now) {
  const {policy, ready} = release, result = new Set();
  for (const row of rows) {
    const channel = row.distribution, lastSeen = row.seenAt?.toMillis?.(), available=release.versions?.[channel]||policy.latest;
    if (!distributions.includes(channel) || !ready[channel] || !Number.isFinite(lastSeen) ||
        lastSeen < now - 90 * day || lastSeen > now || !older(row.version, available)) continue;
    if (policy.beta || older(row.version, policy.minimumSupported?.[channel])) result.add(channel);
  }
  return [...result];
}

function releaseAlerts({db, deliverAlert, fetchRelease = signal=>availableRelease(fetch,signal), now = Date.now}) {
  const members = db.collection('requiredUpdateSubscribersV1');
  // A single private durable overview avoids four separate completed-release
  // marker reads every idle timer tick. Canonical platform markers remain the
  // authority; the overview records only successfully completed versions.
  const overview=db.doc('releaseAlertWatermarksV1/_overviewV2');
  const overviewAge=day;
  function completed(row,channel,version,stamp){
    const v=row?.[channel];
    return v&&semver.test(v.version)&&Number.isSafeInteger(v.checkedAt)&&
      stamp>=v.checkedAt&&stamp-v.checkedAt<overviewAge&&
      (v.version===version||older(version,v.version));
  }
  async function refreshOverview(channel,marker){
    await db.runTransaction(async tx=>{
      const canonical=(await tx.get(marker)).data()?.version;
      tx.set(overview,{[channel]:semver.test(canonical||'')?{version:canonical,checkedAt:now()}:null},{merge:true});
    });
  }
  async function preferencesEvent(event) {
    if (event.params.preferenceId !== 'notifications') return;
    const uid = event.params.uid;
    await db.runTransaction(async tx => {
      const [prefs, grant, member] = await Promise.all([tx.get(db.doc('users/'+uid+'/preferences/notifications')), tx.get(db.doc('approvedUsers/'+uid)), tx.get(members.doc(uid))]);
      if (grant.data()?.enabled && wantsUpdates(prefs.data())) { if (!member.exists) tx.set(members.doc(uid), {checkAfter: now()}); }
      else tx.delete(members.doc(uid));
    });
  }
  // Seed existing approved accounts, including ones that still run an older client.
  // Bounded pages; only fill absent preferences and never overwrite an explicit opt-out.
  async function seedDefaultSubscribers(stamp) {
    const control=db.doc('requiredUpdateMigrationV1/defaultOn');
    const state=(await control.get()).data()||{};
    if(state.nextSweep>stamp)return;
    let q=db.collection('approvedUsers').orderBy('__name__').limit(100);
    if(state.cursor)q=q.startAfter(state.cursor);
    const page=await q.get();
    for(let i=0;i<page.docs.length;i+=10)await Promise.all(page.docs.slice(i,i+10).map(row=>db.runTransaction(async tx=>{
      const uid=row.id, prefRef=db.doc('users/'+uid+'/preferences/notifications'), memberRef=members.doc(uid);
      const [grant,prefs,member]=await Promise.all([tx.get(row.ref),tx.get(prefRef),tx.get(memberRef)]);
      if(grant.data()?.enabled!==true)return;
      const values=prefs.data()||{},patch={};
      for(const key of ['requiredUpdate','email_requiredUpdate'])if(typeof values[key]!=='boolean')patch[key]=true;
      if(Object.keys(patch).length)tx.set(prefRef,patch,{merge:true});
      if(wantsUpdates({...values,...patch})){if(!member.exists)tx.set(memberRef,{checkAfter:stamp});}
      else if(member.exists)tx.delete(memberRef);
    })));
    await control.set(page.docs.length===100?{cursor:page.docs.at(-1).id,nextSweep:0}:{cursor:'',nextSweep:stamp+7*day});
  }
  // A signed publication wakes just that platform. A completed watermark
  // keeps scheduled recovery from scanning every subscriber on idle ticks.
  async function publish(channel, version, policy, triggerAt) {
    if (!distributions.includes(channel)||!semver.test(version)) throw Error('Invalid availability marker.');
    const marker=db.doc('releaseAlertWatermarksV1/'+channel);
    const prior=(await marker.get()).data()?.version;
    if(prior===version||older(version,prior)){try{await refreshOverview(channel,marker)}catch{}return;}
    const release={policy,ready:{[channel]:true},versions:{[channel]:version}};
    let cursor,failed=false;
    do {
      let q=members.orderBy('__name__').limit(100);
      if(cursor)q=q.startAfter(cursor);
      const page=await q.get();
      for(let start=0;start<page.docs.length;start+=12){
        const batch=await Promise.allSettled(page.docs.slice(start,start+12).map(async member=>{
          const uid=member.id;
          const installs=await db.collection('users/'+uid+'/alertInstallations').orderBy('seenAt','desc').limit(30).get();
          if(!eligibleChannels(installs.docs.map(x=>x.data()),release,now()).includes(channel))return;
          // The dispatcher revalidates the live grant and preferences and checks
          // each current device again. All platforms share a single email key.
          await deliverAlert({uid,kind:'requiredUpdate',eventId:channel+'/'+version,emailEventId:'update/'+version,
            platform:channel.startsWith('android')?'android':channel,distribution:channel,route:{releaseVersion:version},triggerAt});
        }));
        if(batch.some(x=>x.status==='rejected'))failed=true;
      }
      cursor=page.docs.length===100?page.docs.at(-1):null;
    }while(cursor);
    if(failed)throw Error('Some release notifications need recovery.');
    await db.runTransaction(async tx=>{
      const last=(await tx.get(marker)).data()?.version;
      if(!last||older(last,version))tx.set(marker,{version,triggerAt,completedAt:now()});
    });
    // A failed optimization write cannot break a successfully published
    // release. It only causes the next timer to re-read the canonical marker.
    try{await refreshOverview(channel,marker)}catch{}
  }
  async function announce(signal){
    const release=await fetchRelease(signal);
    if(!release.ready[signal.channel]||(release.versions?.[signal.channel]||release.policy.latest)!==signal.version)throw Error('Distribution still pending.');
    await publish(signal.channel,signal.version,release.policy,signal.issuedAt||now());
  }
  async function flush(){
    const stamp=now();
    await seedDefaultSubscribers(stamp);
    const release=await fetchRelease();
    let view;
    try{view=(await overview.get()).data()}catch{/* Use canonical per-platform markers. */}
    const checks=await Promise.allSettled(distributions.filter(k=>release.ready[k]&&
      !completed(view,k,release.versions?.[k]||release.policy.latest,stamp)).map(k=>
      publish(k,release.versions?.[k]||release.policy.latest,release.policy,stamp)));
    if(checks.some(x=>x.status==='rejected'))throw Error('Release recovery incomplete.');
  }
  return {preferencesEvent,flush,announce};
}
module.exports = {availableRelease, eligibleChannels, releaseAlerts};
