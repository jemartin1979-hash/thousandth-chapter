import { audit, healthPercent } from "./rules";
import {coverAttentionRows} from "./missingCoverRecovery";
import { metadataQueue } from "./reviews";
import { cleanISBN, validISBN, normISBN } from "../port/core";

export function health(data,coverPolicy) {
  const { books, settings } = data;
  const evidence = new Map(
    metadataQueue(data).list.map(({ b, patch }) => [
      b,
      { values: patch, editionMatched: !!patch.edition },
    ]),
  );
  const groups = audit(books, settings, evidence);
  const cover=groups.flatMap(g=>g.fields).find(f=>f.k==="cover");
  if(cover)cover.missing=coverAttentionRows(books,cover.missing,coverPolicy);
  const byISBN = new Map(),
    codes = new Map();
  for (const b of books) {
    if (!validISBN(cleanISBN(b.isbn || ""))) continue;
    const code = normISBN(b.isbn);
    codes.set(b, code);
    byISBN.set(code, (byISBN.get(code) || 0) + 1);
  }
  const duplicates = books.filter((b) => byISBN.get(codes.get(b)) > 1);
  groups.push({
    title: "Quality Checks",
    fields: [
      {
        k: "duplicates",
        l: "Possible duplicate ISBN copies",
        optional: true,
        total: books.length,
        missing: duplicates,
      },
    ],
  });
  const fields = groups.flatMap((g) => g.fields);
  for (const f of fields) {
    f.undetermined = ["series", "volume"].includes(f.k)
      ? books.length - f.total
      : 0;
    f.issue = f.k === "duplicates" ? "flagged" : "missing";
    if (f.k === "isbn" && f.missing.length) {
      const n = f.missing.filter(
        (b) => String(b.isbn || "").trim() || String(b.asin || "").trim(),
      ).length;
      f.issue =
        n === f.missing.length ? "invalid" : n ? "to review" : "missing";
    }
  }
  const core = fields.filter((f) => !f.optional);
  const total = core.reduce((n, f) => n + f.total, 0),
    missing = core.reduce((n, f) => n + f.missing.length, 0);
  return {
    groups,
    fields,
    core,
    total,
    missing,
    score: healthPercent(total - missing, total),
  };
}
// Cover review is paginated independently of discovery batch size. The screen
// virtualizes image rows so the 20-book page does not mount every image at once.
export const COVER_HEALTH_PAGE_SIZE = 20;
export function healthPage(field, page = 0) {
  const size = field.k === "cover" ? COVER_HEALTH_PAGE_SIZE : 50;
  const pages = Math.max(1, Math.ceil(field.missing.length / size));
  const current = Math.min(Math.max(0, Number.isInteger(page) ? page : 0), pages - 1);
  return {
    pages,
    current,
    rows: field.missing.slice(current * size, (current + 1) * size),
  };
}

