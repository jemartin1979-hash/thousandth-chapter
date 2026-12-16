import { nativePushKinds, normalizePushDestination } from "./noticeRules";
import { previewRows } from "./sharing";
export function historyFor(d, uid, now = Date.now()) {
  if (!uid || !Array.isArray(d.inbox)) return [];
  return d.inbox
    .filter(
      (x) =>
        x?.owner === uid &&
        typeof x.id === "string" &&
        Number.isFinite(x.at) &&
        x.at <= now &&
        now - x.at < 90 * 86400000 &&
        x.data?.kind === x.kind &&
        Object.hasOwn(nativePushKinds, x.kind) &&
        (!x.data.recipientUid || x.data.recipientUid === uid),
    )
    .slice(0, 100);
}
export function recordNotice(d, uid, raw, body, now = Date.now()) {
  const data = normalizePushDestination(raw);
  if (!uid || !data || (raw?.recipientUid && raw.recipientUid !== uid))
    return false;
  const kind = data.kind,
    text = ((typeof body === "string" && body) || nativePushKinds[kind]).slice(
      0,
      360,
    );
  const prior = historyFor(d, uid, now);
  if (
    prior.some(
      (n) =>
        n.body === text &&
        JSON.stringify(n.data) === JSON.stringify(data) &&
        now - n.at < 15000,
    )
  )
    return false;
  d.inbox = [
    {
      id: now + "-" + Math.random().toString(36).slice(2),
      owner: uid,
      kind,
      body: text,
      data,
      at: now,
      read: false,
    },
    ...prior,
  ].slice(0, 100);
  return true;
}
export function destination(raw, uid, d, admin = false, connections = []) {
  const n = normalizePushDestination(raw);
  if (!uid || !n || (raw?.recipientUid && raw.recipientUid !== uid))
    return null;
  const { kind, bookId, connectionId, direction, loanId } = n;
  if (["readingGoal", "collectionGoal"].includes(kind)) return ["My Goals"];
  if (kind === "borrowedDue")
    return bookId && d.books.some((b) => b.id === bookId && b.borrowed)
      ? ["Book Details", { id: bookId }]
      : ["Library", { filters: { mode: "borrowed" } }];
  if (["loanRequest", "loanChanged", "loanDue", "loanOverdue"].includes(kind))
    return [
      "Borrowing & Lending",
      {
        direction:
          direction || (kind === "loanRequest" ? "lending" : "borrowing"),
        loanId,
      },
    ];
  if (["bookAdded", "wishlistMatch"].includes(kind) && connectionId) {
    const r = previewRows(connections, d).find(
      (x) => x.id === connectionId && x.canOpen,
    );
    if (r)
      return [
        "Shared Library",
        {
          id: r.id,
          collections: r.collections || [],
          libraryName: r.libraryName,
          noticeBook: bookId,
        },
      ];
  }
  if (kind === "testerRequest")
    return admin ? ["Manage", { section: "beta" }] : null;
  if (["test", "requiredUpdate"].includes(kind))
    return ["Manage", { section: "account" }];
  return ["Manage", { section: "sharing" }];
}
