import {
  discoveryIdentity,
  discoveryCopy,
  matchingReference,
  sharedAuthorKey,
} from "./rules";
const refKey = (ref) => ref && JSON.stringify([ref.source, ref.id]);
export const recordKey = (b) => refKey(matchingReference(b));
export function publicRow(b, grant, cursor) {
  const scope = new Set(grant.collections);
  const fields = discoveryCopy(b, "wishlist", "", "");
  const row = {
    ...fields,
    sourceId: grant.id,
    sourceName: grant.libraryName || "Shared Library",
    sharedRecordId: b.sharedRecordId,
    owned: scope.has("owned") && b.owned === true,
    wishlist: scope.has("wishlist") && b.wishlist === true,
    tbr: scope.has("tbr") && b.tbr === true,
    sharedReading:
      scope.has("readingStatus") &&
      (b.sharedReading === true || b.readingStatus === true),
    context: {
      id: grant.id,
      libraryName: grant.libraryName,
      collections: grant.collections,
      cursor,
    },
  };
  if(grant.role==="contributor"&&b.sharedBookId&&b.sharedRevision){
    row.sharedBookId=b.sharedBookId;
    row.sharedRevision=b.sharedRevision;
    row.context.role="contributor";
  }
  if(row.sharedReading&&Number.isInteger(b.sharedProgressPercent)&&b.sharedProgressPercent>=0&&b.sharedProgressPercent<=100)row.sharedProgressPercent=b.sharedProgressPercent;
  delete row.status;
  delete row.id;
  delete row.rating;
  delete row.sharedOwnerRating;
  if(typeof b.sharedOwnerRating==="number"&&Number.isInteger(b.sharedOwnerRating*4)&&b.sharedOwnerRating>0&&b.sharedOwnerRating<=5)row.sharedOwnerRating=b.sharedOwnerRating;
  delete row.readings;
  if (scope.has("readHistory") && typeof b.sharedLastRead === "string")
    row.sharedLastRead = b.sharedLastRead;
  if (row.owned && grant.borrowingAllowed && b.loanBookId) {
    row.loanBookId = b.loanBookId;
    row.loanAvailability = b.loanAvailability;
  }
  return row;
}
function authors(b) {
  return String(b.author || "")
    .split(",")
    .map(sharedAuthorKey)
    .filter(Boolean);
}
function identities(b) {
  const { isbn, work } = discoveryIdentity(b);
  return [isbn && "isbn:" + isbn, work && "work:" + work].filter(Boolean);
}
function add(index, key, value) {
  if (!index.has(key)) index.set(key, new Set());
  index.get(key).add(value);
}
function build(rows, shared) {
  const books = new Map(),
    writers = new Map();
  for (const b of rows) {
    if (b.owned && !b.borrowed)
      for (const key of identities(b)) add(books, key, b);
    if (shared || (b.owned && !b.borrowed))
      for (const key of authors(b)) add(writers, key, b);
  }
  return { books, writers };
}
export function matchIndex(personal, shared) {
  const own = build(personal, false),
    other = build(shared, true);
  const all = new Map([...personal, ...shared].map((b) => [recordKey(b), b]));
  const manual = new Map();
  for (const b of personal) {
    if (!Array.isArray(b.matchingLinks)) continue;
    for (const ref of b.matchingLinks.slice(0, 100)) {
      const target = all.get(refKey(ref));
      if (target && target !== b) {
        add(manual, recordKey(b), target);
        add(manual, recordKey(target), b);
      }
    }
  }
  function keys(b, kind) {
    return kind === "author"
      ? authors(b)
      : !b.sourceId || (b.owned && !b.borrowed)
        ? identities(b)
        : [];
  }
  function matches(b, kind, onlyCheck) {
    const source = b.sourceId ? own : other;
    const index = kind === "author" ? source.writers : source.books;
    const links = kind === "book" && manual.get(recordKey(b));
    const ids = keys(b, kind);
    if (onlyCheck) return !!links?.size || ids.some((k) => index.has(k));
    const out = new Set(links || []);
    for (const k of ids) for (const item of index.get(k) || []) out.add(item);
    return [...out];
  }
  return {
    lookup: (key) => all.get(key),
    has: (b, k) => matches(b, k, true),
    rows: (b, k) => matches(b, k, false),
  };
}
