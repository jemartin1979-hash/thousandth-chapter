import {
  freeMobileLimits,
  validArchive,
  checkFreeChanges,
  freeScanCount,
  billingNames,
} from "./planRules";
// The server owns entitlement decisions. Recognize only the two deployed
// shapes, never combine their book and receipt limits or infer Premium.
const legacyLimits=Object.freeze({...freeMobileLimits,books:20,savedIsbnScans:5});
function confirmedLimits(plan){
  return [freeMobileLimits,legacyLimits].find(profile=>
    Object.entries(profile).every(([k,v])=>plan?.limits?.[k]===v));
}
export function limitedPayload(plan,data){
  const mode=mobileMode(plan);
  if(mode==="annual-read-only")return {...data};
  if(mode!=="free")throw Error("Reconnect to confirm your plan.");
  return confirmedLimits(plan)===legacyLimits?{...data}:{...data,freeVersion:2};
}
export function mobileMode(plan, now = Date.now()) {
  if (!plan) return "locked";
  if (
    plan.mobileLibrary === "premium" &&
    plan.tier === "premium" &&
    plan.canChangeBooks === true &&
    (plan.paidThroughMs === null ||
      (Number.isSafeInteger(plan.paidThroughMs) && plan.paidThroughMs > now))
  )
    return "premium";
  if (
    plan.tier !== "free" ||
    (plan.canExportFullCollectionCsv === true) !== validArchive(plan.archive) ||
    (plan.archive && !validArchive(plan.archive))
  )
    return "locked";
  if (
    plan.mobileLibrary === "annual-read-only" &&
    plan.canChangeBooks === false &&
    plan.archive?.plan === "annual"
  )
    return "annual-read-only";
  if (
    plan.mobileLibrary === "free" &&
    plan.canChangeBooks === true &&
    (!plan.archive || plan.archive.plan === "monthly") &&
    confirmedLimits(plan)
  )
    return "free";
  return "locked";
}
export function planName(plan) {
  return plan.betaTester === true || plan.membershipType === "betaTester"
    ? "Beta Tester"
    : billingNames[plan.plan] ||
        (plan.tier === "premium"
          ? "Premium"
          : plan.mobileLibrary === "annual-read-only"
            ? "Annual · Read Only"
            : "Free");
}
export function checkEdit(plan, before, next, savedScan = false) {
  const mode = mobileMode(plan);
  if (mode === "premium") return;
  if (mode !== "free")
    throw Error(
      mode === "annual-read-only"
        ? "Your annual archive is read-only."
        : "Reconnect to verify your plan.",
    );
  const limits=confirmedLimits(plan);
  // A rollback must never truncate an existing collection or consume another scan.
  if(next.books.length>limits.books&&next.books.length>before.books.length)
    throw Error("Your Free library holds "+limits.books+" books. You can still edit existing books.");
  checkFreeChanges(before, next);
  const used = freeScanCount(before.used);
  if (
    next.used !== used + Number(savedScan) ||
    (savedScan&&next.used>limits.savedIsbnScans)
  )
    throw Error("Check the saved scan count.");
}
export function connectedMethods(account) {
  const labels = {
    "google.com": "Google",
    password: "Email",
    "apple.com": "Apple",
  };
  return [...new Set((account.providerData || []).map((x) => x.providerId))]
    .filter((k) => Object.hasOwn(labels, k))
    .map((k) => labels[k]);
}
