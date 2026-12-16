import { normISBN } from "../port/core";
export const emptyBatch = () => ({ added: 0, duplicates: 0, review: 0 });
export function scanned(batch, books, isbn) {
  const key = normISBN(isbn);
  return {
    ...batch,
    duplicates:
      batch.duplicates +
      Number(books.some((b) => b.isbn && normISBN(b.isbn) === key)),
  };
}
export function finishLookup(batch, rows) {
  return rows.length ? batch : { ...batch, review: batch.review + 1 };
}
export function afterSave(stack, scan, added=true) {
  const parent = stack.at(-2);
  const prev = parent?.batch || emptyBatch();
  const route = {
    name: "Add Book",
    scan,
    batch: { ...prev, added: prev.added + Number(added) },
    scanned: false,
  };
  return [...stack.slice(0, parent?.name === "Add Book" ? -2 : -1), route];
}
