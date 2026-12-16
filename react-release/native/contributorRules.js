import { media } from "../port/core";
import { readConnection, previewRows } from "./sharing";
import { bounded } from "./search";
export function contributionFields(book) {
  return [
    ["title", "Title"],
    ["subtitle", "Subtitle"],
    ["author", "Author"],
    ["publisher", "Publisher"],
    ["published", "Publication Date"],
    media(book) === "audio"
      ? ["durationMinutes", "Audiobook Duration"]
      : ["pages", "Page Count"],
    ["genre", "Genres"],
    ["language", "Language"],
    ["edition", "Edition"],
  ];
}
export function reference(book, context) {
  if (
    context.kind ||
    context.role !== "contributor" ||
    !context.id ||
    !book.sharedBookId ||
    !book.sharedRevision
  )
    return null;
  return {
    id: context.id,
    bookId: book.sharedBookId,
    revision: book.sharedRevision,
    record: book.sharedRecordId,
    cursor: context.cursor || null,
    collections: context.collections || [],
  };
}
export const contributionKey = (ref) => JSON.stringify([ref.id, ref.bookId]);
export function changesFor(book, draft) {
  const changes = {};
  for (const [key, title] of contributionFields(book)) {
    if (!Object.hasOwn(draft, key)) continue;
    if (key === "pages" || key === "durationMinutes") {
      const n = Number(draft[key] || 0),
        max = key === "pages" ? 100000 : 599999;
      if (!Number.isSafeInteger(n) || n < 0 || n > max)
        throw Error(
          title + " must be a whole number between 0 and " + max + ".",
        );
      if (n !== Number(book[key] || 0)) changes[key] = n;
    } else {
      const next = String(draft[key] ?? "").trim();
      if (next === String(book[key] ?? "").trim()) continue;
      if (key === "title" && !next) throw Error("Book title cannot be blank.");
      if (next.length > 500)
        throw Error(title + " cannot exceed 500 characters.");
      changes[key] = next;
    }
  }
  return changes;
}
export function localChanges(data, ref) {
  if (!ref) return {};
  const saved = data.contributorDrafts?.[contributionKey(ref)];
  return saved?.revision === ref.revision ? saved.changes || {} : {};
}
export function storeContribution(d, ref, book, draft) {
  const key = contributionKey(ref);
  if (book.sharedRevision !== ref.revision || book.sharedBookId !== ref.bookId)
    throw Error("This shared book changed.");
  const changes = changesFor(book, draft);
  d.contributorDrafts = { ...d.contributorDrafts };
  if (Object.keys(changes).length)
    d.contributorDrafts[key] = { revision: ref.revision, changes };
  else delete d.contributorDrafts[key];
}
const scopes = (values) =>
  JSON.stringify(
    values.filter((k) => ["owned", "tbr", "wishlist"].includes(k)).sort(),
  );
export async function readContribution(
  account,
  data,
  ref,
  parent,
  read = readConnection,
) {
  const uid = account?.uid;
  if (!uid || !ref?.id || !ref.bookId || !ref.revision)
    throw Error("Reopen the shared library.");
  return bounded(
    async (signal) => {
      function verify() {
        if (signal.aborted || account.uid !== uid)
          throw Error("Session changed.");
      }
      const { connections } = await read(account, { action: "list" }, signal,{fresh:true});
      verify();
      const raw = connections.find(
        (x) => x.id === ref.id && x.direction === "incoming",
      );
      const grant = raw && previewRows([raw], data)[0];
      if (
        !grant?.canOpen ||
        raw.role !== "contributor" ||
        grant.role !== "contributor" ||
        scopes(grant.collections) !== scopes(ref.collections)
      )
        throw Error("Contributor access changed. Reopen the shared library.");
      const page = await read(
        account,
        { action: "view", id: ref.id, cursor: ref.cursor },
        signal,{fresh:true},
      );
      verify();
      if (
        !Array.isArray(page.collections) ||
        JSON.stringify([...page.collections].sort()) !== scopes(ref.collections)
      )
        throw Error("Shared collections changed.");
      const b = page.books.find(
        (b) =>
          b.sharedBookId === ref.bookId &&
          (!ref.record || ref.record === b.sharedRecordId),
      );
      if (!b || b.sharedRevision !== ref.revision)
        throw Error("This shared book changed. Reopen the shared library.");
      const result = {
        sharedRevision: b.sharedRevision,
        sharedBookId: b.sharedBookId,
        format: b.format,
      };
      for (const [key] of contributionFields(b))
        if (["string", "number"].includes(typeof b[key])) result[key] = b[key];
      return result;
    },
    parent,
    10000,
  );
}
