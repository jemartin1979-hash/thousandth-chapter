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

async function availableRelease(fetchImpl = fetch) {
  const get = url => fetchImpl(url, {signal: AbortSignal.timeout(10000), headers:{'User-Agent':'The-Thousandth-Chapter'}});
  const response = await get(hosting + '/update-policy.json');
  if (!response.ok) throw Error('Release policy temporarily unavailable.');
  const policy = await response.json();
  if (!semver.test(policy.latest) || typeof policy.beta !== 'boolean') throw Error('Invalid release policy.');
  const version = policy.latest;
  // The store markers are created only after the internal track commit or confirmed TestFlight delivery.
  const urls = {
    web: hosting + '/sw.js',
    ios: repository + '/git/ref/tags/testflight-ready-v' + version,
    androidPlay: repository + '/git/ref/tags/play-ready-v' + version,
    androidDev: repository + '/releases/tags/android-dev-v' + version
  };
  const ready = {};
  await Promise.all(distributions.map(async channel => {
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
  return {policy, ready};
}

function eligibleChannels(rows, release, now) {
  const {policy, ready} = release, result = new Set();
  for (const row of rows) {
    const channel = row.distribution, lastSeen = row.seenAt?.toMillis?.();
    if (!distributions.includes(channel) || !ready[channel] || !Number.isFinite(lastSeen) ||
        lastSeen < now - 90 * day || lastSeen > now || !older(row.version, policy.latest)) continue;
    if (policy.beta || older(row.version, policy.minimumSupported?.[channel])) result.add(channel);
  }
  return [...result];
}

function releaseAlerts({db, deliverAlert, fetchRelease = availableRelease, now = Date.now}) {
  const members = db.collection('requiredUpdateSubscribersV1');
  async function preferencesEvent(event) {
    if (event.params.preferenceId !== 'notifications') return;
    const before = wantsUpdates(event.data.before.data()), after = wantsUpdates(event.data.after.data());
    if (before === after) return;
    const uid = event.params.uid;
    await db.runTransaction(async tx => {
      const [prefs, grant] = await Promise.all([tx.get(db.doc('users/'+uid+'/preferences/notifications')), tx.get(db.doc('approvedUsers/'+uid))]);
      if (grant.data()?.enabled && wantsUpdates(prefs.data())) tx.set(members.doc(uid), {checkAfter: now()});
      else tx.delete(members.doc(uid));
    });
  }
  async function flush() {
    const stamp = now();
    const pending = await members.where('checkAfter','<=',stamp).orderBy('checkAfter').limit(100).get();
    if (pending.empty) return;
    const release = await fetchRelease();
    const processMember = async member => {
      const uid = member.id;
      const [prefs, grant] = await Promise.all([db.doc('users/'+uid+'/preferences/notifications').get(), db.doc('approvedUsers/'+uid).get()]);
      if (!grant.data()?.enabled || !wantsUpdates(prefs.data())) { await member.ref.delete(); return; }
      const installs = await db.collection('users/'+uid+'/alertInstallations').orderBy('seenAt','desc').limit(30).get();
      for (const distribution of eligibleChannels(installs.docs.map(s=>s.data()), release, stamp)) {
        const version = release.policy.latest;
        await deliverAlert({uid, kind:'requiredUpdate', eventId:distribution+'/'+version, emailEventId:'update/'+version,
          platform:distribution.startsWith('android')?'android':distribution, distribution});
      }
      await member.ref.update({checkAfter:stamp+3600000});
    };
    for (let i=0; i<pending.docs.length; i+=10) {
      const batch = await Promise.allSettled(pending.docs.slice(i,i+10).map(processMember));
      // A failed subscriber remains due; continue servicing the other accounts.
      for (const result of batch) if (result.status==='rejected') console.error('Required update delivery will retry.');
    }
  }
  return {preferencesEvent, flush};
}
module.exports = {availableRelease, eligibleChannels, releaseAlerts};
