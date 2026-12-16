import { discoverySameRecord, discoveryMatch, discoveryCopy } from "./rules";
import { readConnection, previewRows, requestLoan } from "./sharing";
import { sharedRowScope } from "./ranking";
import { bounded } from "./search";

export function matchesFor(books, book) {
  const copies = [],
    wishes = [];
  for (const own of books) {
    if (own.sourceId || own.demo) continue;
    if (discoverySameRecord(own, book)) copies.push(own);
    if (own.wishlist && book.owned && discoveryMatch(own, book))
      wishes.push(discoveryMatch(own, book));
  }
  return { copies, wish: wishes.includes("edition") ? "edition" : wishes[0] };
}

export function addToList(data, book, kind, target, now = Date.now()) {
  if (!["tbr", "wishlist"].includes(kind))
    throw Error("Choose a personal list.");
  const { copies } = matchesFor(data.books, book);
  if (target != null) {
    const existing = copies.find((x) => x.id === target);
    if (!existing) throw Error("Your copy changed. Choose a copy again.");
    existing[kind] = true;
    return;
  }
  if (copies.length)
    throw Error("A matching copy already exists. Choose it first.");
  let id = now.toString(36);
  while (data.books.some((b) => b.id === id)) id += "x";
  data.books.push(discoveryCopy(book, kind, id, new Date(now).toISOString()));
}

const inventory = (c) =>
  (c || []).filter((k) => ["owned", "tbr", "wishlist"].includes(k)).sort();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function identical(a, b) {
  if (a.sharedRecordId && a.sharedRecordId !== b.sharedRecordId) return false;
  if (a.loanBookId && a.loanBookId !== b.loanBookId) return false;
  return same(
    discoveryCopy(a, "tbr", "x", ""),
    discoveryCopy(b, "tbr", "x", ""),
  );
}

// Recheck only the selected page. Never send a loan or list mutation.
export async function checkShared(
  account,
  data,
  context,
  book,
  action,
  signal,
  read = readConnection,
) {
  const uid = account?.uid;
  if (!uid) throw Error("Sign in again.");
  const { id, kind, cursor } = context;
  return bounded(
    async (child) => {
      const active = () => {
        if (child.aborted || uid !== account.uid)
          throw Error("Session changed.");
      };
      const { connections } = await read(account, { action: "list" }, child,{fresh:true});
      active();
      const grant = previewRows(connections, data).find(
        (c) => c.id === id && c.canOpen,
      );
      if (!grant) throw Error("Library access changed.");
      if (kind) {
        if (!grant.collections?.includes(sharedRowScope(kind)))
          throw Error("Shelf access changed.");
      } else if (
        !same(inventory(grant.collections), inventory(context.collections))
      )
        throw Error("Collection access changed.");
      if (
        action === "borrow" &&
        (kind ||
          !grant.borrowingAllowed ||
          !grant.collections.includes("owned"))
      )
        throw Error("Borrowing is unavailable.");
      const page = await read(
        account,
        kind ? { action: "homeRow", id, kind } : { action: "view", id, cursor },
        child,{fresh:true},
      );
      active();
      if (
        !kind &&
        !same(inventory(grant.collections), [...page.collections].sort())
      )
        throw Error("Shared collections changed.");
      const current = page.books.find((b) => identical(book, b));
      if (!current) throw Error("This edition changed.");
      if (action === "borrow" && current.loanAvailability !== "available")
        throw Error("Copy no longer available.");
      return current;
    },
    signal,
    7000,
  );
}

export function applyShared(data, context, book, action, target) {
  if (action === "borrow") requestLoan(data, context, book);
  else addToList(data, book, action, target);
}
