import {
  matchingReference,
  sameMatchingReference,
  discoveryIdentity,
  discoveryMatch,
} from "./rules";
import { cleanSearchText } from "./ranking";
import { recordKey } from "./libraryIndex";

export function validLinks(b) {
  return (Array.isArray(b?.matchingLinks) ? b.matchingLinks : []).filter(
    (r) =>
      typeof r?.source === "string" &&
      r.source.length > 0 &&
      r.source.length <= 100 &&
      typeof r.id === "string" &&
      r.id.length > 0 &&
      r.id.length <= 1500,
  );
}
export function candidatesFor(book, rows, q) {
  const linked = new Set(
    validLinks(book).map((r) => JSON.stringify([r.source, r.id])),
  );
  const query = cleanSearchText(q),
    isbn = discoveryIdentity({ isbn: q }).isbn;
  const matches = [[], [], []];
  for (const b of rows) {
    const key = recordKey(b);
    if (!key || linked.has(key) || (!b.sourceId && b.id === book.id)) continue;
    const match = discoveryMatch(book, b);
    if (
      query &&
      b.sourceId !== "catalog" &&
      !(q === book.title && match) &&
      !(isbn && discoveryIdentity(b).isbn === isbn) &&
      !cleanSearchText([b.title, b.author, b.isbn].join(" ")).includes(query)
    )
      continue;
    linked.add(key);
    matches[match === "edition" ? 0 : match ? 1 : 2].push(b);
  }
  return matches.flat();
}
export function changeLink(data, id, ref, remove) {
  const b = data.books.find((b) => b.id === id);
  if (!b || !ref || sameMatchingReference(matchingReference(b), ref))
    throw Error("Book unavailable.");
  if (
    !remove &&
    ref.source === "own" &&
    !data.books.some((x) => x.id === ref.id)
  )
    throw Error("This book is no longer available.");
  const links = validLinks(b).filter((x) => !sameMatchingReference(x, ref));
  if (!remove && links.length >= 100)
    throw Error("Maximum of 100 links reached.");
  b.matchingLinks = remove
    ? links
    : [...links, { source: ref.source, id: ref.id }];
  if (ref.source === "catalog") b.excludedCatalogId = remove ? ref.id : "";
}

export function matchSummary(book, personal, shared) {
  const links = validLinks(book);
  const source = matchingReference(book);
  const keys = new Set(
    links.map((ref) => JSON.stringify([ref.source, ref.id])),
  );
  let count = 0;
  for (const other of [...personal, ...shared]) {
    if (!other.sourceId && other.id === book.id) continue;
    if (
      discoveryMatch(book, other) ||
      keys.has(recordKey(other)) ||
      validLinks(other).some((ref) => sameMatchingReference(ref, source))
    )
      count++;
  }
  return (
    [
      count ? count + " Library Match" + (count === 1 ? "" : "es") : "",
      links.length ? "Linked · " + links.length : "",
    ]
      .filter(Boolean)
      .join(" · ") || "No Library Matches Yet"
  );
}
