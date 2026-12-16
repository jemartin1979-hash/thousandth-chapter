import {
  checkFreeBooks,
  validArchive,
  sameArchive,
  equalCanonical,
} from "./planRules";
import { transferChoices, transferPreferences } from "./upgradeRules";
export function limitedKey(uid, archive) {
  return (
    "ttc-private-limited-" +
    uid +
    "-" +
    (archive ? archive.plan + "-" + archive.endedAtMs : "free")
  );
}
const indexKey = (uid) => "ttc-upgrade-source-" + uid;
export async function rememberSource(files, uid, archive) {
  await files.write(
    indexKey(uid),
    JSON.stringify({ uid, archive: archive || null }),
  );
}
export async function readSource(files, uid) {
  const raw = await files.read(indexKey(uid));
  if (raw === null) return null;
  const index = JSON.parse(raw),
    archive = index.archive;
  if (
    uid &&
    index.uid === uid &&
    validArchive(archive) &&
    archive.plan === "annual"
  )
    return null;
  if (
    !uid ||
    uid !== index.uid ||
    !(archive === null || (validArchive(archive) && archive.plan === "monthly"))
  )
    throw Error("Invalid Free library reference.");
  const key = limitedKey(uid, archive);
  const stored = JSON.parse(await files.read(key));
  const record = stored?.state;
  if (
    stored?.uid !== uid ||
    !sameArchive(archive, stored.archive) ||
    !Number.isSafeInteger(record?.revision) ||
    record.revision < 0 ||
    !record.settings ||
    !Array.isArray(record.books)
  )
    throw Error("Cannot verify the Free library.");
  checkFreeBooks(record.books);
  const ids = new Set();
  for (const b of record.books) {
    if (!b?.id || typeof b.id !== "string" || ids.has(b.id))
      throw Error("Invalid Free book identifier.");
    ids.add(b.id);
  }
  if (!record.books.length || (archive && !record.localChanges?.length))
    return null;
  return { archive, record, token: key + ":" + record.revision };
}
export function review(source, data) {
  if (!source || source.token === data.reviewedFree) return null;
  return {
    source,
    revision: data.revision,
    rows: transferChoices(source.record, source.archive, data.books),
  };
}
export function applyReview(
  draft,
  preview,
  current,
  revision,
  selected,
  preferences,
) {
  if (
    !current ||
    preview.revision !== revision ||
    !equalCanonical(current, preview.source) ||
    draft.reviewedFree === current.token
  )
    throw Error("Library changed. Review the books again.");
  const books = new Map(draft.books.map((b) => [b.id, b]));
  for (const { old, next } of preview.rows) {
    if (!selected.has(next.id)) continue;
    if (!equalCanonical(books.get(next.id) || null, old))
      throw Error("Book changed. Review the books again.");
    books.set(next.id, next);
  }
  draft.books = [...books.values()];
  if (preferences)
    draft.settings = transferPreferences(
      draft.settings,
      current.record.settings,
      new Set(books.keys()),
    );
  draft.reviewedFree = current.token;
}
