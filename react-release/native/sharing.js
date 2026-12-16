// Share only overlapping inventory requests for the identical session and
// cancellation scope. Nothing survives completion, failure or cancellation.
const pendingInventory = new WeakMap();
export async function readConnection(account, request, signal) {
  if (signal?.aborted) throw Error("Search cancelled.");
  const { action, id, cursor } = request;
  if (action !== "list" && action !== "view")
    return fetchConnection(account, request, signal);
  let pending = pendingInventory.get(account);
  if (!pending) pendingInventory.set(account, pending = new Map());
  const key = JSON.stringify([account.uid, action, id, cursor || null]);
  let entry = pending.get(key);
  if (!entry || entry.signal !== signal) {
    entry = { signal, task: fetchConnection(account, request, signal) };
    pending.set(key, entry);
  }
  try {
    const result = await entry.task;
    if (signal?.aborted) throw Error("Search cancelled.");
    return result == null ? result : JSON.parse(JSON.stringify(result));
  } finally {
    if (pending.get(key) === entry) pending.delete(key);
  }
}
async function fetchConnection(account, request, signal) {
  const { action } = request;
  if (!["list", "view", "loanList", "loanGet", "homeRow"].includes(action))
    throw Error("Only read operations are enabled in private review.");
  if (
    action === "homeRow" &&
    (!/^[a-f0-9]{64}$/.test(request.id) ||
      !["recent", "finished", "reading", "tbr", "wishlist"].includes(
        request.kind,
      ))
  )
    throw Error("Invalid shared shelf.");
  if (
    action === "loanGet" &&
    (typeof request.id !== "string" ||
      !/^[A-Za-z0-9_-]{1,150}$/.test(request.id))
  )
    throw Error("Invalid loan reference.");
  const data =
    action === "loanGet"
      ? { action, id: request.id }
      : action === "homeRow"
        ? { action, id: request.id, kind: request.kind, all: true, ...(request.preview===true?{preview:true}:{}) }
        : action === "list"
          ? { action }
          : action === "view"
            ? { action, id: request.id, cursor: request.cursor || null }
            : {
                action,
                direction: request.direction,
                after: request.after || "",
              };
  const token = await account.getIdToken();
  if (signal?.aborted) throw Error("Search cancelled.");
  const endpoint =
    action === "view" ? "libraryConnections" : "libraryProfileConnections";
  const r = await fetch(
    "https://us-central1-thousandth-chapter-dev.cloudfunctions.net/" + endpoint,
    {
      method: "POST",
      signal,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ data }),
    },
  );
  if (!r.ok) throw Error("Cannot confirm access. Reconnect and retry.");
  return (await r.json()).result;
}
import { loanActions, loanClosed } from "./rules";
import { shareChoices } from "./connectionOptions";
import { today } from "./model";
const lower = (x) =>
  String(x || "")
    .trim()
    .toLowerCase();
export const lists = (values) =>
  shareChoices.map(([k]) => k).filter((k) => values?.includes(k));
export function invite(
  d,
  email,
  collections,
  self,
  connections,
  now = Date.now(),
) {
  const address = lower(email),
    keys = lists(collections);
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ||
    address.length > 254 ||
    address === lower(self)
  )
    throw Error("Enter another registered reader’s email address.");
  if (!keys.length) throw Error("Select at least one collection.");
  if (
    connections.some(
      (c) =>
        c.direction === "outgoing" &&
        lower(c.recipientEmail) === address &&
        ["pending", "accepted", "paused"].includes(c.status),
    )
  )
    throw Error("This reader already has access or a pending invitation.");
  const entry = {
    id: "private-" + now,
    direction: "outgoing",
    recipientEmail: address,
    collections: keys,
    status: "pending",
    role: "viewer",
    borrowingAllowed: false,
    local: true,
    expires: now + 7 * 86400000,
  };
  d.privateInvitations = [...(d.privateInvitations || []), entry];
}
export function changePermission(item, mode, value) {
  const incoming = item.direction === "incoming",
    status = item.status;
  if (incoming) {
    if (status === "pending" && ["accept", "decline"].includes(mode))
      return { status: mode === "accept" ? "accepted" : "declined" };
    if (status === "accepted" && mode === "leave") return { status: "removed" };
  } else if (item.direction === "outgoing") {
    if (mode === "remove" && !["accepted","paused"].includes(status)) return {status:"revoked",hidden:true};
    if (status === "pending" && mode === "resend") return { resend: true };
    if (status === "pending" && mode === "cancel")
      return { status: "cancelled" };
    if (
      mode === "Access" &&
      ["accepted", "paused"].includes(status) &&
      ["accepted", "paused", "revoke"].includes(value)
    )
      return { status: value === "revoke" ? "revoked" : value };
    if (status === "accepted") {
      if (mode === "Edit") {
        const keys = lists(value);
        if (!keys.length) throw Error("Choose at least one shared list.");
        return {
          collections: keys,
          borrowingAllowed: keys.includes("owned") && !!item.borrowingAllowed,
        };
      }
      if (mode === "Contribute" && ["viewer", "contributor"].includes(value))
        return { role: value };
      if (mode === "Borrowing" && typeof value === "boolean") {
        if (value && !item.collections?.includes("owned"))
          throw Error("Share Inventory first.");
        return { borrowingAllowed: value };
      }
    }
  }
  throw Error("This change is unavailable for this connection.");
}
export function previewRows(remote, data, now = Date.now()) {
  const legacy = (data.invitations || []).map((email, i) => ({
    id: "old-" + i,
    local: true,
    recipientEmail: email,
    direction: "outgoing",
    status: "pending",
    collections: ["owned"],
  }));
  return [...remote, ...legacy, ...(data.privateInvitations || [])].map(
    (raw) => {
      const key = raw.direction + ":" + raw.id;
      const fingerprint = JSON.stringify([
        raw.status,
        raw.collections,
        raw.role,
        raw.borrowingAllowed,
        raw.ownerEmail,
        raw.recipientEmail,
      ]);
      const draft = data.connectionDrafts?.[key];
      const patch = draft?.fingerprint === fingerprint ? draft.patch : {};
      const item = { ...raw, ...patch };
      if (raw.local && raw.expires <= now && item.status === "pending")
        item.status = "expired";
      return {
        ...item,
        key,
        fingerprint,
        patch,
        canOpen:
          !raw.local &&
          raw.direction === "incoming" &&
          raw.status === "accepted" &&
          item.status === "accepted",
      };
    },
  );
}
export function previewChange(d, item, mode, value) {
  const patch = { ...item.patch, ...changePermission(item, mode, value) };
  d.connectionDrafts = {
    ...d.connectionDrafts,
    [item.key]: { fingerprint: item.fingerprint, patch },
  };
}
export function requestLoan(d, route, book, now = Date.now()) {
  if (
    !route.id ||
    !book.loanBookId ||
    book.loanAvailability !== "available" ||
    !route.collections.includes("owned")
  )
    throw Error("Copy unavailable.");
  const loans = d.privateLoans || [];
  if (
    loans.some(
      (x) =>
        x.connectionId === route.id &&
        x.bookId === book.loanBookId &&
        !loanClosed(x.status),
    )
  )
    throw Error("A request already exists for this copy.");
  d.privateLoans = [
    ...loans,
    {
      id: "local-" + now,
      book: { title: book.title, author: book.author,format:book.format||"",isbn:book.isbn||"",cover:book.cover||"" },
      bookId: book.loanBookId,
      connectionId: route.id,
      otherEmail: route.libraryName,
      requestedAt: new Date(now).toISOString(),
      local: true,
      status: "requested",
    },
  ];
}
export function loanDraft(
  loan,
  action,
  due = "",
  direction = "lending",
  now = new Date(),
) {
  if (!loanActions(direction, loan.status).some(([k]) => k === action))
    throw Error("Unavailable loan change.");
  const status = {
    loanApprove: "approved",
    loanCancel: "cancelled",
    loanDecline: "declined",
    loanHandover: "active",
    loanChangeDue: "active",
    loanConfirmReturn: "returned",
    loanReturnRequest: "returnPending",
  }[action];
  const next = { ...loan, status };
  if (action === "loanHandover" || action === "loanChangeDue") {
    if (due) {
      const date = new Date(due + "T00:00:00Z");
      if (
        !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== due ||
        due < today(now)
      )
        throw Error(
          "Choose today or a future return date, or clear the field.",
        );
    }
    next.dueDate = due || "";
  }
  if (action === "loanHandover") next.handedOverAt = now.toISOString();
  if (action === "loanConfirmReturn") next.returnedAt = now.toISOString();
  return next;
}
export function loanPreview(original, direction, data, day = today()) {
  const patch = data.loanDrafts?.[direction + "-" + original.id];
  if (
    !patch ||
    patch.baseStatus !== original.status ||
    patch.revision !== original.revision
  )
    return original;
  return {
    ...original,
    ...patch,
    preview: true,
    overdue: !!(
      patch.status === "active" &&
      patch.dueDate &&
      patch.dueDate < day
    ),
  };
}
export function recordLoan(
  d,
  original,
  direction,
  action,
  due,
  now = new Date(),
) {
  const current = loanPreview(original, direction, d);
  const next = loanDraft(current, action, due, direction, now);
  if (original.local) {
    const i = d.privateLoans.findIndex((x) => x.id === original.id);
    if (i < 0 || original.status !== d.privateLoans[i].status)
      throw Error("This request has changed.");
    d.privateLoans[i] = next;
  } else {
    d.loanDrafts = {
      ...d.loanDrafts,
      [direction + "-" + original.id]: {
        baseStatus: original.status,
        revision: original.revision,
        status: next.status,
        dueDate: next.dueDate || "",
        handedOverAt: next.handedOverAt || null,
        returnedAt: next.returnedAt || null,
        overdue: !!(
          next.status === "active" &&
          next.dueDate &&
          next.dueDate < today(now)
        ),
      },
    };
  }
}
