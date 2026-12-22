'use strict';

const freeLimits = Object.freeze({
  books: 25,
  savedIsbnScans: 10,
  customCollections: 1,
  virtualBookshelves: 1,
  activeAnnualGoals: 1,
  suggestedHealthFixes: 1,
});

const premiumFeatures = Object.freeze([
  'fullLookup', 'rapidScan', 'goodreadsImport', 'fullSearch', 'combinedFilters',
  'bulkShelfMoves', 'seriesChecklists', 'boxedSetIsbnLookup', 'supportingRecords',
  'goalHistoryAndPace', 'readingSessionHistory', 'collectionMilestones',
  'fullHealthReview', 'duplicateReview', 'detailedStatistics', 'valuationHistory',
  'insuranceCenter', 'sharedLists', 'connectedLibraries', 'connectedLibraryMatches',
  'borrowingAndLending', 'customHome', 'premiumThemes', 'connectedLibraryRows',
  'cloudBackupAndSync',
]);

// Read only server-verified entitlement records. Store verification and renewal
// handlers must write these records. Never accept this shape from a client.
function resolveSubscriptionAccess(entitlement, now = Date.now()) {
  const plan = entitlement?.plan;
  const storeVerified = ['app-store', 'google-play'].includes(entitlement?.store) &&
    ['production', 'sandbox'].includes(entitlement?.environment);
  const tester = entitlement?.store === 'ttc-beta' && entitlement.environment === 'production' &&
    plan === 'lifetime' && entitlement.source === 'billing';
  const complimentary = entitlement?.store === 'ttc-beta' && entitlement.environment === 'production' &&
    entitlement.source === 'billing' && entitlement.ownerAssigned === true && ['monthly','annual'].includes(plan);
  const recognized = (storeVerified || tester || complimentary) && ['monthly', 'annual', 'lifetime'].includes(plan) &&
    entitlement.revoked === false &&
    (plan === 'lifetime' || (Number.isSafeInteger(entitlement.paidThroughMs) && entitlement.paidThroughMs > 0));

  const active = recognized && (plan === 'lifetime' || entitlement.paidThroughMs > now);
  // A sandbox receipt never confers access to a retained production library.
  const expired = recognized && !active && entitlement.environment === 'production';
  const annualArchive = expired && plan === 'annual';
  // The existing mobile 'monthly' archive is the limited Free view. Only an
  // explicit owner downgrade can request it, never a store refund or revocation.
  const retainedFree = entitlement?.source === 'billing' && entitlement.environment === 'production' &&
    entitlement.store === 'ttc-beta' && entitlement.ownerAssigned === true && entitlement.revoked === true &&
    ['monthly','annual','lifetime'].includes(plan) && Number.isSafeInteger(entitlement.freeSinceMs) &&
    entitlement.freeSinceMs > 0 && entitlement.freeSinceMs <= now;
  const monthlyArchive = retainedFree || (expired && plan === 'monthly');

  return {
    archive: retainedFree ? {plan:'monthly', endedAtMs:entitlement.freeSinceMs} : expired ? {plan, endedAtMs: entitlement.paidThroughMs} : null,
    tier: active ? 'premium' : 'free',
    plan: active ? plan : 'free',
    ...(active && tester && entitlement.membershipType === 'betaTester'
      ? {betaTester:true, membershipType:'betaTester'} : {}),
    mobileLibrary: active ? 'premium' : annualArchive ? 'annual-read-only' : 'free',
    limits: active || annualArchive ? null : freeLimits,
    premiumFeatures: active ? premiumFeatures : [],
    canChangeBooks: !annualArchive,
    canExportFullCollectionCsv: active || annualArchive || monthlyArchive,
    canUseWeb: active && entitlement.environment === 'production',
    paidThroughMs: active && plan!=='lifetime' ? entitlement.paidThroughMs : null,
    ...(active && plan !== 'lifetime' && entitlement.environment === 'production' &&
      entitlement.source === 'billing' && entitlement.inGracePeriod === true ? {graceStore:entitlement.store} : {}),
  };
}

function subscriptionAccessReader(db, now = Date.now) {
  return async (uid, transaction) => {
    const ref = db.collection('subscriptionEntitlements').doc(uid);
    const snapshot = transaction ? await transaction.get(ref) : await ref.get();
    return resolveSubscriptionAccess(snapshot.data(), now());
  };
}

module.exports = { resolveSubscriptionAccess, subscriptionAccessReader };
