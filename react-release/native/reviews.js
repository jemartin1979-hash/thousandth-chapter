import { media } from "../port/core";
import { formatSpecificBook } from "./rules";
import { applySets } from "./setLinks";
import { dups, dupGroupId, metadataReviewFields } from "./records";
const year = 365 * 86400000;
export function reviewLists(data, now = Date.now()) {
  const pending = [],
    reviewed = [];
  for (const group of dups(data.books.filter((b) => !b.demo))) {
    const mark = data.duplicateReviews?.[dupGroupId(group)];
    (mark === true || (typeof mark === "number" && now - mark < year)
      ? reviewed
      : pending
    ).push(group);
  }
  return { pending, reviewed };
}
export function markCopies(d, group, reviewed, now = Date.now()) {
  const key = dupGroupId(group);
  if (!dups(d.books.filter((b) => !b.demo)).some((g) => dupGroupId(g) === key))
    throw Error("Group changed. Please review again.");
  const entries = Object.entries(d.duplicateReviews || {})
    .map(([id, v]) => [id, v === true ? now : v])
    .filter(([id, v]) => id !== key && typeof v === "number" && now - v < year);
  if (reviewed) entries.push([key, now]);
  d.duplicateReviews = Object.fromEntries(entries.slice(-300));
}
const fingerprint = (b, legacy = false) =>
  JSON.stringify(
    [
      "isbn",
      "noISBN",
      "asin",
      "genres",
      "firstEdition",
      ...metadataReviewFields,
      ...(legacy ? [] : ["digitalPlatform"]),
    ].map((k) => b[k] ?? ""),
  );
export const version = (b) => fingerprint(b);
export function metadataQueue(data) {
  const todo = [],
    list = [];
  for (const b of data.books) {
    if (b.demo) continue;
    const previous = data.metadataReview?.[b.id],
      stamp = version(b);
    if (
      previous === stamp ||
      (!b.digitalPlatform &&
        typeof previous === "string" &&
        previous === fingerprint(b, true))
    )
      continue;
    if (previous?.stamp === stamp && previous.patch)
      list.push({ b, patch: previous.patch });
    else todo.push(b);
  }
  return { todo, list };
}
export function storeChecks(d, rows) {
  const current = new Map(d.books.map((b) => [b.id, b]));
  const map = { ...d.metadataReview };
  for (const { b, patch, sources = {} } of rows) {
    const stamp = version(b);
    if (!current.has(b.id) || stamp !== version(current.get(b.id))) continue;
    map[b.id] = Object.keys(patch).length ? { stamp, patch, sources } : stamp;
  }
  d.metadataReview = map;
}

export function parts(...values) {
  const unique = new Map();
  for (const raw of values.flat()) {
    for (const item of String(raw ?? "").split(/[,;|\n]/)) {
      const v = item.trim().replace(/\s+/g, " "),
        key = v.normalize("NFKC").toLowerCase();
      if (v && !unique.has(key)) unique.set(key, v);
    }
  }
  return [...unique.values()];
}
export const currentText = (b, k) =>
  k === "genre" && b.genres?.length
    ? parts(b.genres).join(", ")
    : String(b[k] ?? "").trim();
export const dismissal = (b, k, v) =>
  JSON.stringify([b.id, k, String(b[k] ?? ""), String(v)]);
export function decideField(d, { b, field, value }, action, merged, choices) {
  const current = d.books.find((x) => x.id === b.id),
    entry = d.metadataReview?.[b.id];
  if (
    !current ||
    !entry?.patch ||
    version(current) !== entry.stamp ||
    version(b) !== entry.stamp ||
    !metadataReviewFields.includes(field) ||
    entry.patch[field] !== value ||
    !["accept", "dismiss", "defer", "merge"].includes(action)
  )
    throw Error("This suggestion has changed. Reopen Book Metadata.");
  const patch = { ...entry.patch },
    deferred = new Set(entry.deferred || []);
  if (action === "defer") deferred.add(field);
  else {
    const merge = action === "merge",
      values = parts(merged);
    if (merge && (!["author", "genre"].includes(field) || !values.length))
      throw Error("Enter at least one name.");
    if (
      merge &&
      field === "genre" &&
      (values.length > 30 || values.some((v) => v.length > 100))
    )
      throw Error("Use up to 30 genres of 100 characters each.");
    if (action !== "dismiss") {
      const next = { ...current, [field]: merge ? values.join(", ") : value };
      if (field === "genre") {
        if (merge) next.genres = values;
        else delete next.genres;
        next.genreManual = merge;
      }
      if (field === "format") {
        formatSpecificBook(next);
        if (media(next) === "audio") {
          delete patch.pages;
          deferred.delete("pages");
        }
      }
      if (["title", "author", "edition", "format"].includes(field))
        delete next.replacementQuote;
      if (choices) {
        const stage = { books: [next], settings: { ...d.settings } };
        applySets(stage, next.id, choices);
        if (stage.settings.seriesSets)
          d.settings.seriesSets = stage.settings.seriesSets;
      }
      for (const k of Object.keys(current))
        if (!Object.hasOwn(next, k)) delete current[k];
      Object.assign(current, next);
    }
    if (
      action === "dismiss" ||
      (merge && parts(values, value).length > values.length)
    ) {
      d.settings ??= {};
      d.settings.metadataDismissals = [
        ...new Set([
          ...(d.settings.metadataDismissals || []),
          dismissal(current, field, value),
        ]),
      ];
    }
    delete patch[field];
    deferred.delete(field);
  }
  const stamp = version(current);
  d.metadataReview = {
    ...d.metadataReview,
    [b.id]: Object.keys(patch).length
      ? { stamp, patch, deferred: [...deferred], sources: entry.sources || {} }
      : stamp,
  };
}
