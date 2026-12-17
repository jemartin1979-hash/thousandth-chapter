import {matchingBoxedSets} from "./boxSearch";
import { shelfLayoutState } from "./shelfRules";
import { replacementEvidence, recordInsuranceValuation } from "./records";
import {
  media,
  bookCompletionPercent,
  readingCalendar,
  readingStreak,
  validISBN,
  cleanISBN,
  normISBN,
} from "../port/core";
import {
  discoveryIdentity,
  applyOwnership,
  formatSpecificBook,
  genreLabels,
  collectionState,
  libraryMatches,
  v122CompareLibrary,
  readDate,
  librarySorts,
  ownsCopy,
  canValueCopy,
  known,
} from "./rules";
export const today = (d = new Date()) =>
  [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");
export function annual({ books, settings, years }, year) {
  const archive = years?.[year],
    fixed = ["locked", "pending"].includes(archive?.state);
  const rows = fixed
    ? archive.rows
    : books.flatMap((book) =>
        (book.readings || [])
          .filter((r) => r.finished?.startsWith(year + "-"))
          .map((r) => ({ ...r, book })),
      );
  return {
    rows,
    goal: Number(fixed ? archive.goal : settings.goals?.[year]) || 0,
    fixed,
    state: archive?.state,
  };
}
export function preserve(data, year, state, replace = false, day = today()) {
  if (year >= Number(day.slice(0, 4)))
    throw Error("Only past years can be preserved.");
  const { goal, rows } = annual(data, year);
  data.years ??= {};
  const old = data.years[year];
  data.years[year] =
    state === "editable"
      ? { year, state, rows: [] }
      : old && !replace
        ? { ...old, state }
        : {
            year,
            state,
            goal,
            captured: day,
            rows: rows.map(({ finished, book: b }) => ({
              finished,
              book: {
                id: b.id,
                title: b.title,
                author: b.author,
                pages: b.pages,
                durationMinutes: b.durationMinutes ?? null,
                format: b.format,
                cover: b.cover,
                genres: genreLabels(b),
              },
            })),
          };
}
export function setGoal(data, key, value) {
  const maximum = key === "physical" ? 100000 : 10000;
  if (!/^[1-9]\d*$/.test(value) || Number(value) > maximum)
    throw Error(
      "Enter a goal between 1 and " + maximum.toLocaleString("en-US") + ".",
    );
  if (key === "physical") data.settings.ownershipGoal = Number(value);
  else {
    if (annual(data, key).fixed) throw Error("Unlock the year first.");
    data.settings.goals = { ...data.settings.goals, [key]: Number(value) };
  }
}
export const checkedISBN = (value) =>
  /^[0-9X\s-]+$/i.test(String(value || "").trim()) &&
  validISBN(cleanISBN(value));
export function updateBook(data, draft, previous) {
  const b = { ...draft, title: draft.title?.trim() };
  if (!b.title) throw Error("Enter a title.");
  if (b.owned && b.wishlist) throw Error("Choose Owned or Wishlist.");
  if (b.owned && b.borrowed) throw Error("Choose Owned or Borrowed.");
  if (b.noISBN && b.isbn) throw Error("Clear the ISBN or uncheck No ISBN.");
  if (b.isbn !== previous?.isbn && b.isbn && !checkedISBN(b.isbn))
    throw Error("Check the ISBN or leave it blank.");
  if (
    b.listeningPercent != null &&
    (b.listeningPercent < 0 || b.listeningPercent > 100)
  )
    throw Error("Enter a percentage between 0 and 100.");
  const clean = applyOwnership(formatSpecificBook(b), previous);
  if (
    clean.shelf &&
    ownsCopy(clean) &&
    media(clean) === "physical" &&
    (!previous ||
      previous.shelf !== clean.shelf ||
      !ownsCopy(previous) ||
      media(previous) !== "physical")
  ) {
    const capacity = shelfLayoutState(data.settings).find(
      (l) => l.name === clean.shelf,
    )?.capacity;
    if (
      capacity &&
      data.books.filter(
        (x) =>
          x.id !== clean.id &&
          x.shelf === clean.shelf &&
          ownsCopy(x) &&
          media(x) === "physical",
      ).length >= capacity
    )
      throw Error("This shelf is full. Choose another location.");
  }
  if (canValueCopy(clean) && !replacementEvidence(clean))
    delete clean.replacementQuote;
  if (canValueCopy(clean)) recordInsuranceValuation(previous, clean);
  if (previous) {
    const i = data.books.findIndex((x) => x.id === previous.id);
    if (i < 0) throw Error("This book is no longer available.");
    data.books[i] = clean;
  } else {
    if (!clean.id || data.books.some((x) => x.id === clean.id))
      throw Error("Book identifier already used.");
    data.books.push(clean);
  }
}
export function removeBook(data, id) {
  data.books = data.books.filter((x) => x.id !== id);
  for (const c of collectionState(data.settings))
    c.bookIds = c.bookIds.filter((x) => x !== id);
  for (const s of data.settings.seriesSets || [])
    for (const m of s.members || []) if (m.bookId === id) delete m.bookId;
}
export function wishlistIndex(personalBooks) {
  const editions=new Set(),works=new Set();
  for(const b of personalBooks){
    if(b.wishlist!==true||b.sourceId)continue;
    const {isbn,work}=discoveryIdentity(b);
    if(isbn)editions.add(isbn);
    if(work)works.add(work);
  }
  return b=>{
    if(!b.sourceId||b.owned!==true)return false;
    const {isbn,work}=discoveryIdentity(b);
    return editions.has(isbn)||works.has(work);
  };
}
export function library(
  data,
  query = "",
  filters = {},
  sort = "title",
  limited = false,
  personalBooks = data.books,
) {
  const aliases = {
    Title: "title",
    Author: "author",
    Newest: "recent",
    Rating: "rating",
    Series: "series",
  };
  const key = aliases[sort] || sort;
  const order =
    librarySorts.some(
      (o) =>
        o.id === key &&
        (!limited || ["title", "author", "recent"].includes(key)),
    ) ||
    (!limited && key === "series")
      ? key
      : "title";
  const collection = collectionState(data.settings).find(
    (c) => c.id === filters.collection,
  );
  const ids = collection && new Set(collection.bookIds);
  const search = String(query || "").trim();
  const isbn =
    !limited && checkedISBN(search) ? normISBN(search) : null;
  const boxIds=new Set(limited?[]:matchingBoxedSets(data.settings,search).flatMap(set=>set.members.map(m=>m?.bookId).filter(Boolean)));
  const f = { ...filters, search };
  const wishes=!limited&&f.mode==="wishlistMatches"?wishlistIndex(personalBooks):null;
  if(wishes)f.mode="all";
  const rows = data.books.filter((b) => {
    if(wishes&&!wishes(b))return false;
    if ((ids && !ids.has(b.id)) || (filters.shelf && b.shelf !== filters.shelf))
      return false;
    if (order === "finished" && !readDate(b)) return false;
    if (!limited) {
      if (
        filters.flag &&
        !(filters.flag === "owned" ? ownsCopy(b) : b[filters.flag])
      )
        return false;
      if (filters.rating && Number(b.rating || 0) < Number(filters.rating))
        return false;
    }
    const match = (isbn && normISBN(b.isbn || "") === isbn)||(!b.sourceId&&boxIds.has(b.id));
    return libraryMatches(
      b,
      match ? { ...f, search: "" } : f,
      personalBooks,
      limited,
    );
  });
  return rows.sort(
    (a, b) =>
      v122CompareLibrary(a, b, order) ||
      (order === "series" ? Number(a.volume || 0) - Number(b.volume || 0) : 0),
  );
}
export function valuation(books) {
  const copies = books.filter((b) => canValueCopy(b) && !b.demo);
  const totals = {};
  for (const k of ["retailValue", "marketValue", "replacementValue"]) {
    const list = copies.filter((b) => known(b[k]));
    totals[k] = {
      total: list.reduce((s, b) => s + Number(b[k]), 0),
      count: list.length,
    };
  }
  return { copies, totals };
}
export function saveSet(data, draft) {
  const sets = data.settings.seriesSets || [];
  const prior = sets.find((x) => x.id === draft.id);
  const name = draft.name.trim();
  if (!name) throw Error("Enter a set name.");
  const raw = String(draft.isbn || "").trim();
  if (raw && !validISBN(cleanISBN(raw)))
    throw Error("Enter a valid boxed-set ISBN.");
  const isbn = raw ? normISBN(raw) : "";
  if (
    isbn &&
    sets.some((x) => x.id !== draft.id && x.isbn && normISBN(x.isbn) === isbn)
  )
    throw Error("This boxed set already exists.");
  if (
    draft.members.some(
      (m) =>
        m.isbn && (!validISBN(cleanISBN(m.isbn)) || normISBN(m.isbn) === isbn),
    )
  )
    throw Error(
      "Each member ISBN must be valid and different from the outer box ISBN.",
    );
  const kind = isbn || draft.kind === "box" ? "box" : "series";
  const field = kind === "box" ? "boxedSet" : "series";
  const oldField =
    prior?.kind === "box" || (prior?.kind !== "series" && prior?.isbn)
      ? "boxedSet"
      : "series";
  const linked = new Set(draft.members.map((m) => m.bookId).filter(Boolean));
  const old = new Set((prior?.members || []).map((m) => m.bookId));
  for (const b of data.books) {
    if (
      old.has(b.id) &&
      b[oldField] === prior.name &&
      (oldField !== field || !linked.has(b.id))
    )
      b[oldField] = "";
    if (linked.has(b.id)) b[field] = name;
  }
  data.settings.seriesSets = [
    ...sets.filter((x) => x.id !== draft.id),
    { ...draft, name, isbn, kind },
  ];
}
export function attachMember(data, link, id) {
  const set = data.settings.seriesSets?.find((x) => x.id === link.setId);
  const member = set?.members[link.index];
  const book = data.books.find((b) => b.id === id);
  if (
    !member ||
    !book ||
    member.title !== link.title ||
    member.id !== link.memberId ||
    (member.bookId && data.books.some((b) => b.id === member.bookId))
  )
    throw Error("Set changed. Reopen it before adding this title.");
  member.bookId = id;
  book[
    set.kind === "box" || (set.kind !== "series" && set.isbn)
      ? "boxedSet"
      : "series"
  ] = set.name;
}

// The saved library is the year-end source until the first write of the new year.
export function prepareYear(d, day = today()) {
  const year = Number(day.slice(0, 4)) - 1;
  if (year < 2026 || d.years?.[year]) return;
  const a = annual(d, year);
  if (!a.goal && !a.rows.length) return;
  preserve(d, year, "pending", true, day);
}
export function pendingYear(d, day = today()) {
  return Object.values(d.years || {})
    .filter(
      (x) =>
        x?.state === "pending" &&
        x.year < Number(day.slice(0, 4)) &&
        d.yearReminder?.[x.year] !== day,
    )
    .sort((x, y) => x.year - y.year)[0];
}
export function decideYear(d, year, choice, day = today()) {
  prepareYear(d, day);
  if (d.years?.[year]?.state !== "pending" || year >= Number(day.slice(0, 4)))
    throw Error("This report has changed. Reopen My Goals.");
  if (choice === "later") {
    d.yearReminder = { ...d.yearReminder, [year]: day };
    return;
  }
  if (!["locked", "editable"].includes(choice))
    throw Error("Select how to keep this year.");
  preserve(d, year, choice, false, day);
  if (d.yearReminder) delete d.yearReminder[year];
}
export function reportPages(rows) {
  return rows.reduce(
    (sum, { book }) =>
      sum +
      (media(book) === "audio" || !(Number(book.pages) > 0)
        ? 0
        : Number(book.pages)),
    0,
  );
}
