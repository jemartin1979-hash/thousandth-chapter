import { saveSet, checkedISBN } from "./model";
import { normISBN } from "../port/core";
import { seriesMatches } from "./seriesRules";
export const copyFormats = ["Hardcover", "Paperback", "eBook", "Audiobook"];
export function candidates(m, books, members) {
  const used = new Set(members.filter((x) => x !== m).map((x) => x.bookId));
  return seriesMatches(m, books).filter((b) => !used.has(b.id));
}
export function stageCopy(m, b, kind, format) {
  if (!m.title?.trim()) throw Error("Enter the member title first.");
  if (m.isbn && !checkedISBN(m.isbn)) throw Error("Check the individual ISBN.");
  if (kind === "owned" && b?.borrowed)
    throw Error("This book is borrowed. Update it in Edit Book first.");
  if (kind === "wishlist" && b?.owned)
    throw Error("This copy is already owned.");
  if (kind === "owned" && !copyFormats.includes(format))
    throw Error("Choose a format.");
  const next = b
    ? { ...b }
    : {
        id: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2),
        title: m.title.trim(),
        author: (m.author || "").trim(),
        isbn: m.isbn ? normISBN(m.isbn) : "",
        owned: false,
        status: "Not started",
        readings: [],
        added: new Date().toISOString(),
      };
  if (kind === "owned")
    return next.owned
      ? next
      : { ...next, owned: true, wishlist: false, borrowed: false, format };
  return { ...next, wishlist: true };
}
export function commitChecklist(data, draft, staged) {
  if (draft.members.length > 200)
    throw Error("Maximum 200 books per checklist.");
  const linked = new Set();
  const members = draft.members.map((m) => {
    if (!m.title?.trim()) throw Error("Enter a title for each member.");
    if (m.bookId && linked.has(m.bookId))
      throw Error("Each copy can only be linked once.");
    if (m.bookId) linked.add(m.bookId);
    return { ...m, title: m.title.trim() };
  });
  const books = data.books.map((b) => ({ ...b }));
  for (const [id, entry] of staged) {
    if (!linked.has(id)) continue;
    const i = books.findIndex((b) => b.id === id);
    if (
      entry.original
        ? i < 0 || JSON.stringify(entry.original) !== JSON.stringify(books[i])
        : i >= 0
    )
      throw Error("Library changed. Reopen this checklist.");
    if (i < 0) books.push(entry.book);
    else books[i] = entry.book;
  }
  const next = { books, settings: { ...data.settings } };
  saveSet(next, { ...draft, members });
  data.books = next.books;
  data.settings = next.settings;
}
export function fromRecords(books, sets) {
  const result = [];
  for (const kind of ["series", "box"]) {
    const field = kind === "box" ? "boxedSet" : "series";
    const groups = new Map();
    for (const b of books) {
      const name = String(b[field] || "").trim();
      if (
        !name ||
        sets.some(
          (x) =>
            x.name === name &&
            (x.kind === "box" || (!x.kind && x.isbn) ? "box" : "series") ===
              kind,
        )
      )
        continue;
      if (!groups.has(name)) groups.set(name, { kind, name, members: [] });
      groups
        .get(name)
        .members.push({
          id: "member-" + b.id,
          bookId: b.id,
          title: b.title || "",
          author: b.author || "",
          isbn: b.isbn || "",
          volume: b.volume || "",
        });
    }
    result.push(...groups.values());
  }
  return result;
}
