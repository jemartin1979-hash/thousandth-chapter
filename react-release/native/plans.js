import {
  freeMobileLimits,
  validArchive,
  checkFreeChanges,
  freeScanCount,
  billingNames,
} from "./planRules";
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
    Object.entries(freeMobileLimits).every(([k, v]) => plan.limits?.[k] === v)
  )
    return "free";
  return "locked";
}
export function isBetaTester(plan) {
  return plan?.membershipType === "betaTester" && plan.betaTester === true &&
    plan.tier === "premium" && plan.plan === "lifetime" && mobileMode(plan) === "premium";
}
export function planName(plan) {
  return isBetaTester(plan)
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
  checkFreeChanges(before, next);
  const used = freeScanCount(before.used);
  if (
    next.used !== used + Number(savedScan) ||
    next.used > freeMobileLimits.savedIsbnScans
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
