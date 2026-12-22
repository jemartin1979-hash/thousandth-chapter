'use strict';

// The Free library lives on the phone. The server only needs up to ten
// random save receipts per account. Never send it the book or its barcode.
const receiptPattern = /^[a-f0-9]{32}$/;
function freeScanUsage({ db, readAccess, reject }) {
  function receipts(snapshot) {
    if (!snapshot.exists) return [];
    const ids = snapshot.data()?.receipts;
    if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string' || !receiptPattern.test(id)) ||
        new Set(ids).size !== ids.length) reject('internal', 'Scan usage is unavailable.');
    return ids;
  }

  async function access(request) {
    const uid = request.auth?.uid;
    if (!uid) reject('unauthenticated', 'Sign in to check your subscription.');
    const plan = await readAccess(uid);
    // Only clients that support this protocol ask for a server read fence.
    // Older deployments and disabled feeds continue to use the full query.
    if (plan.mobileLibrary === 'premium' && plan.canUseWeb && request.data?.bookSync === 1) {
      let config;
      try {
        config = await db.doc('appConfig/bookChangesV1').get();
      } catch (error) {
        // A missing sync service must not change a verified entitlement.
        console.warn('Book change service unavailable', error.code);
        // A failed server fence lookup is distinct from a disabled or missing
        // feed. This sentinel conveys no authorization or usable cursor.
        return { ...plan, bookSync: { version:1, unavailable:true } };
      }
      const { enabled, epoch } = config.data() || {};
      if (enabled === true && typeof epoch === 'string' && epoch && config.readTime) {
        const { seconds, nanoseconds } = config.readTime;
        return { ...plan, bookSync: { version:1, epoch, seconds, nanoseconds } };
      }
    }
    if (plan.mobileLibrary !== 'free') return plan;
    const ids = receipts(await db.doc('freeScanUsage/' + uid).get());
    const pending = request.data?.pendingScan;
    // Older apps require the exact 20/5 contract. Never truncate the stored receipts.
    const limits = request.data?.freeVersion === 2 ? plan.limits : {...plan.limits,books:20,savedIsbnScans:5};
    return { ...plan, limits, savedIsbnScans: Math.min(ids.length,limits.savedIsbnScans), pendingScanClaimed: ids.includes(pending) };
  }

  async function claim(request) {
    const uid = request.auth?.uid;
    if (!uid) reject('unauthenticated', 'Sign in to save a scan.');
    const id = request.data?.receipt;
    if (typeof id !== 'string' || !receiptPattern.test(id) || Object.keys(request.data).some(k=>!['receipt','freeVersion'].includes(k)) ||
        ('freeVersion' in request.data && request.data.freeVersion!==2))
      reject('invalid-argument', 'Invalid scan receipt.');
    const usage = db.doc('freeScanUsage/' + uid);
    return db.runTransaction(async tx => {
      const [approval, plan, snapshot] = await Promise.all([
        tx.get(db.doc('approvedUsers/' + uid)), readAccess(uid, tx), tx.get(usage),
      ]);
      if (approval.data()?.enabled !== true) reject('permission-denied', 'Account is not approved.');
      if (plan.mobileLibrary !== 'free' || !plan.canChangeBooks)
        reject('failed-precondition', 'Your plan changed. Reopen your library.');
      const ids = receipts(snapshot);
      // A lost response or a restarted app can retry the final save safely.
      if (!ids.includes(id)) {
        const limit=request.data.freeVersion===2 ? plan.limits.savedIsbnScans : 5;
        if (ids.length >= limit)
          reject('resource-exhausted', `All ${limit} Free ISBN scans have been saved.`, {reason:'free-scan-limit'});
        ids.push(id);
        tx.set(usage, { receipts: ids });
      }
      return { savedIsbnScans: request.data.freeVersion===2 ? ids.length : Math.min(5,ids.length) };
    });
  }
  return { access, claim };
}
module.exports = { freeScanUsage };
