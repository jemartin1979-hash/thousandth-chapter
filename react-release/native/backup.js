import {validMemoryList} from "./copyMemories";
import { restore, withoutRetiredBookFields } from "./transfers";
import { shelfLayoutState } from "./shelfRules";
import { seriesState, collectionState } from "./rules";
const record = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const text = (x) => typeof x === "string";
function ensure(valid, part) {
  if (!valid)
    throw Error("Invalid " + part + " in backup. Your library is unchanged.");
}
const unique = (rows, key) =>
  new Set(rows.map((row) => row[key])).size === rows.length;
export function backupText(data) {
  return JSON.stringify({
    version: 1,
    books: data.books.map(withoutRetiredBookFields),
    settings: data.settings,
    years: data.years || {},
  });
}
export function readBackup(raw) {
  const data = JSON.parse(raw);
  const result = restore(data),
    prefs = data.settings || {},
    out = result.settings;
  for (const b of result.books) {
    ensure(!Object.hasOwn(b,"copyMemories") || validMemoryList(b.copyMemories), "copy memories");
    ensure(
      !b.readings ||
        b.readings.every(
          (r) =>
            record(r) &&
            ["started", "finished"].every(
              (k) => !r[k] || text(r[k]),
            ),
        ),
      "reading history",
    );
    ensure(
      !b.genres || (Array.isArray(b.genres) && b.genres.every(text)),
      "genres",
    );
  }
  for (const [k, parse] of [
    ["customCollections", collectionState],
    ["seriesSets", seriesState],
    ["virtualShelfLayouts", shelfLayoutState],
  ]) {
    if (!Object.hasOwn(prefs, k)) continue;
    const rows = parse(prefs);
    ensure(
      Array.isArray(prefs[k]) &&
        prefs[k].length === rows.length &&
        unique(rows, k === "virtualShelfLayouts" ? "name" : "id"),
      k,
    );
    if (k === "customCollections")
      ensure(
        rows.every((c) => c.bookIds.every(text)),
        "collection membership",
      );
    if (k === "seriesSets")
      ensure(
        rows.every(
          (s) =>
            s.members.length <= 200 &&
            s.members.every(
              (m) =>
                record(m) && text(m.title) && (!m.bookId || text(m.bookId)),
            ),
        ),
        "checklist",
      );
    out[k] = rows;
  }
  if (Array.isArray(prefs.virtualShelves)) {
    ensure(prefs.virtualShelves.every(text), "shelf names");
    out.virtualShelves = [...new Set(prefs.virtualShelves)];
  }
  if (["spines", "covers"].includes(prefs.virtualShelfView))
    out.virtualShelfView = prefs.virtualShelfView;
  if (prefs.readingAnswers != null) {
    ensure(
      record(prefs.readingAnswers) &&
        Object.entries(prefs.readingAnswers).every(
          ([k, v]) => /^\d{4}-\d\d-\d\d$/.test(k) && text(v),
        ),
      "reading calendar",
    );
    out.readingAnswers = prefs.readingAnswers;
  }
  if (Object.hasOwn(prefs,"milestones")) {
    ensure(Array.isArray(prefs.milestones)&&prefs.milestones.every(n=>Number.isInteger(n)&&n>=1&&n<=100000)&&new Set(prefs.milestones).size===prefs.milestones.length,"library milestones");
    out.milestones=[...prefs.milestones].sort((a,b)=>a-b);
    out.ownershipGoal=out.milestones.at(-1)||0;
  }
  if (Object.hasOwn(prefs,"milestoneDates")) {
    ensure(record(prefs.milestoneDates)&&Object.entries(prefs.milestoneDates).every(([n,v])=>/^\d+$/.test(n)&&Number(n)>=1&&Number(n)<=100000&&(v==="unknown"||typeof v==="string"&&/^\d{4}-\d\d-\d\d$/.test(v))),"milestone history");
    out.milestoneDates={...prefs.milestoneDates};
  }
  for(const key of ["healthIssuesOnly","stretchCoverPhotos","earlyRecommendations"])
    if(typeof prefs[key]==="boolean")out[key]=prefs[key];
  if(Object.hasOwn(prefs,"shelfDisplayOrder")){
    ensure(Array.isArray(prefs.shelfDisplayOrder)&&prefs.shelfDisplayOrder.every(text),"shelf display order");
    out.shelfDisplayOrder=[...new Set(prefs.shelfDisplayOrder)];
  }
  if (Object.hasOwn(data, "years")) {
    ensure(record(data.years), "saved years");
    for (const [key, y] of Object.entries(data.years)) {
      ensure(
        /^\d{4}$/.test(key) &&
          record(y) &&
          Number(y.year) === Number(key) &&
          ["pending", "locked", "unlocked", "editable"].includes(y.state) &&
          Array.isArray(y.rows) &&
          y.rows.every(
            (r) =>
              record(r) &&
              text(r.finished) &&
              record(r.book) &&
              text(r.book.title),
          ),
        "saved year",
      );
    }
    result.years = data.years;
  }
  return result;
}
