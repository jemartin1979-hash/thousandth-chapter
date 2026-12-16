import { media } from "../port/core";
import {
  seriesState,
  collectionState,
  homeTileLabels,
  lendableCopy,
} from "./rules";

// Derive counts once per snapshot without running text search for every tile.
export function homeCounts(books, settings) {
  const totals = Object.fromEntries(
    Object.keys(homeTileLabels).map((k) => [k, 0]),
  );
  const shelves = new Set(
    (Array.isArray(settings.virtualShelves)
      ? settings.virtualShelves
      : []
    ).filter((x) => typeof x === "string"),
  );
  const owned = new Set();
  for (const b of books) {
    if (b.status === "Reading") totals.reading++;
    if (b.status === "Finished") totals.read++;
    if (b.rating === 5) totals.favorites++;
    if (b.arc === true) totals.arc++;
    for (const key of ["borrowed", "bookClub", "wishlist", "tbr"])
      if (b[key] === true) totals[key]++;
    if (!b.owned || b.borrowed) continue;
    owned.add(b.id);
    const format = media(b);
    totals[format]++;
    if (format !== "physical") totals.digital++;
    else {
      if (b.shelf) shelves.add(b.shelf);
      if (b.signed === true) totals.signed++;
      if (b.firstEdition === true) totals.firstEdition++;
      if (lendableCopy(b)) totals.lendable++;
    }
  }
  totals.shelves = shelves.size;
  totals.collections = collectionState(settings).length;
  for (const set of seriesState(settings)) {
    const missing = set.members.reduce(
      (n, m) => n + Number(!owned.has(m?.bookId)),
      0,
    );
    totals.missingSetBooks += missing;
    if (set.contentsConfirmed && set.members.length && !missing)
      totals.completeSets++;
    else totals.partialSets++;
  }
  return totals;
}
export const goalWidth = (s) =>
  s.physicalGoalWidth === 50 && s.readingGoalWidth === 50 ? 50 : 100;
export function pairGoals(rows, settings, editing) {
  if (editing || goalWidth(settings) !== 50) return rows;
  const goal = (x) => ["summary:physical", "summary:reading"].includes(x?.key);
  const result = [];
  for (let i = 0; i < rows.length; i++) {
    const first = rows[i];
    if (goal(first) && goal(rows[i + 1]))
      result.push({ pair: [first, rows[++i]] });
    else result.push(first);
  }
  return result;
}
