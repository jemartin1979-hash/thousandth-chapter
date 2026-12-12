'use strict';

// The Free library lives on the phone. The server only needs up to five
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
    if (plan.mobileLibrary !== 'free') return plan;
    const ids = receipts(await db.doc('freeScanUsage/' + uid).get());
    const pending = request.data?.pendingScan;
    return { ...plan, savedIsbnScans: ids.length, pendingScanClaimed: ids.includes(pending) };
  }

  async function claim(request) {
    const uid = request.auth?.uid;
    if (!uid) reject('unauthenticated', 'Sign in to save a scan.');
    const id = request.data?.receipt;
    if (typeof id !== 'string' || !receiptPattern.test(id) || Object.keys(request.data).length !== 1)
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
      // A lost response or a restarted app can retry the fifth save safely.
      if (!ids.includes(id)) {
        if (ids.length >= plan.limits.savedIsbnScans)
          reject('resource-exhausted', 'All five Free ISBN scans have been saved.', {reason:'free-scan-limit'});
        ids.push(id);
        tx.set(usage, { receipts: ids });
      }
      return { savedIsbnScans: ids.length };
    });
  }
  return { access, claim };
}
module.exports = { freeScanUsage };
