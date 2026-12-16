const media = (b) =>
  /audio/i.test(b.format || "")
    ? "audio"
    : /ebook|e-book|kindle|digital/i.test(b.format || "")
      ? "ebook"
      : "physical";
const clone = (b) => JSON.parse(JSON.stringify(b));
const uid = () =>
  Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
function quarterRating(v) {
  return Math.min(5, Math.max(0, Math.round((Number(v) || 0) * 4) / 4));
}
function streakIcon(n) {
  return n >= 30
    ? "🔥🔥🔥"
    : n >= 14
      ? "🔥🔥"
      : n >= 7
        ? "🔥"
        : n >= 4
          ? "⭐"
          : n >= 2
            ? "📖"
            : n === 1
              ? "🌱"
              : "☹️";
}
function priorReadingDay(day) {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
function readingCalendar(library) {
  const days = new Map();
  for (const book of library)
    for (const reading of book.readings || []) {
      for (const date of new Set([
        reading.started,
        reading.finished,
        ...Object.keys(reading.daily || {}),
      ])) {
        if (
          !/^\d{4}-\d\d-\d\d$/.test(date) ||
          !Number.isFinite(Date.parse(date)) ||
          new Date(date).toISOString().slice(0, 10) !== date
        )
          continue;
        if (!days.has(date)) days.set(date, new Set());
        days.get(date).add(book);
      }
    }
  return days;
}
function readingStreak(days, day) {
  let longest = 0,
    run = 0,
    last = "";
  for (const date of [...days.keys()].filter((x) => x <= day).sort()) {
    run = last === priorReadingDay(date) ? run + 1 : 1;
    longest = Math.max(longest, run);
    last = date;
  }
  return {
    current: last === day || last === priorReadingDay(day) ? run : 0,
    longest,
  };
}
function readingDue(day, hour, days, answers) {
  const prior = priorReadingDay(day);
  if (answers[prior] === "later" && !days.has(prior)) return prior;
  return hour >= 20 && !days.has(day) && !answers[day] ? day : "";
}
function hasLaterReading(list, day) {
  return list.some((r) =>
    [r.finished, r.started, ...Object.keys(r.daily || {})].some(
      (date) => date > day,
    ),
  );
}
function readingUpdate(book, day, state, value, note, rating, minutes = null) {
  const b = clone(book),
    audio = media(b) === "audio",
    list = (b.readings ??= []);
  const same =
    list.find((r) => r.daily?.[day]) || list.find((r) => r.finished === day);
  const open = [...list]
    .reverse()
    .find((r) => !r.finished && !r.abandoned && r.started && r.started <= day);
  const span = list.find(
    (r) => r.started && r.started <= day && r.finished > day,
  );
  const later = hasLaterReading(list, day);
  // Attach a missed day to the relevant read, without creating a phantom open
  // session or moving a later finish, start, page number or listening position.
  const next =
    later &&
    list
      .filter((r) => r.started > day)
      .sort((a, b) => a.started.localeCompare(b.started))[0];
  let entry =
    same ||
    span ||
    open ||
    next ||
    list.find((r) => !r.started && r.finished > day);
  // A separate, earlier completion or abandoned read belongs before the next
  // read. Never change the start or completion dates of a later session.
  if (entry?.started > day && state !== "Reading") {
    if (entry.daily) delete entry.daily[day];
    entry = null;
  }
  if (!entry) {
    entry = { id: uid(), started: day, finished: "", note: "" };
    list.splice(next ? list.indexOf(next) : list.length, 0, entry);
  }
  entry.daily = {
    ...entry.daily,
    [day]: {
      audio,
      progress: value,
      state,
      ...(audio && minutes != null ? { minutes } : {}),
    },
  };
  if (!later && (!entry.finished || state === "Finished")) {
    b.status = state;
    if (value !== "")
      b[audio ? "listeningPercent" : "currentPage"] = Number(value);
    if (audio && minutes != null) {
      b.listeningMinutes = minutes;
      if (value === "") delete b.listeningPercent;
    } else if (audio && value !== "") delete b.listeningMinutes;
    if (state === "Finished") b.tbr = false;
  }
  if (!hasLaterReading([entry], day)) {
    if (state === "Finished") {
      entry.finished = day;
      delete entry.abandoned;
    } else if (!entry.finished) entry.abandoned = state === "Did not finish";
  }
  if (state === "Finished") {
    if (note.trim()) b.notes = note;
    if (rating !== "" && rating != null) b.rating = quarterRating(rating);
  }
  return b;
}
function listeningPosition(total, minutes, percent) {
  const t = Number(total),
    known = Number.isFinite(t) && t > 0;
  const number = (x) =>
    x === "" || x == null || !Number.isFinite(Number(x)) ? null : Number(x);
  const m = number(minutes),
    p = number(percent);
  if (m !== null)
    return { minutes: m, percent: known ? Math.floor((100 * m) / t) : null };
  return {
    minutes: known && p !== null ? Math.round((t * p) / 100) : null,
    percent: p === null ? null : Math.floor(p),
  };
}
function validISBN(s) {
  if (/^97[89]\d{10}$/.test(s))
    return (
      [...s].reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0) % 10 === 0
    );
  if (/^\d{9}[\dX]$/.test(s))
    return (
      [...s].reduce(
        (a, c, i) => a + (c === "X" ? 10 : Number(c)) * (10 - i),
        0,
      ) %
        11 ===
      0
    );
  return false;
}
function cleanISBN(s) {
  return String(s)
    .replace(/[^0-9X]/gi, "")
    .toUpperCase();
}
function normISBN(s) {
  s = cleanISBN(s);
  if (s.length === 10 && validISBN(s)) {
    let p = "978" + s.slice(0, 9);
    return (
      p +
      ((10 -
        ([...p].reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0) % 10)) %
        10)
    );
  }
  return s;
}
// Match ISBN-10 and ISBN-13 forms of the same edition, including hyphens.
function isbnSearchMatch(query, isbn) {
  const q = String(query || "").trim();
  const value = String(isbn || "").trim();
  return /^[0-9Xx\s-]+$/.test(q) && /^[0-9Xx\s-]+$/.test(value) &&
    validISBN(cleanISBN(q)) && validISBN(cleanISBN(value)) &&
    normISBN(q) === normISBN(value);
}
function durationText(v) {
  const n = Math.max(0, Math.floor(Number(v) || 0));
  return Math.floor(n / 60) + " hr " + (n % 60) + " min";
}
function bookCompletionPercent(b) {
  const audio = media(b) === "audio",
    timed = audio && b.listeningMinutes != null && b.listeningMinutes !== "";
  const value = timed
      ? b.listeningMinutes
      : audio
        ? b.listeningPercent
        : b.currentPage,
    total = timed ? Number(b.durationMinutes) : audio ? 100 : Number(b.pages);
  if (
    value == null ||
    String(value).trim() === "" ||
    !Number.isFinite(Number(value)) ||
    !Number.isFinite(total) ||
    total <= 0 ||
    Number(value) < 0
  )
    return null;
  return Math.max(0, Math.min(100, Math.floor((100 * Number(value)) / total)));
}
const pages =
  "M24 10V38M8 13Q15 11 20 16M8 19Q15 17 20 22M8 25Q15 23 20 28M28 16Q34 11 40 13M28 22Q34 17 40 19M28 28Q34 23 40 25";
const outline =
  "M24 10C17 4 10 4 3 7V33C11 30 18 33 24 38C30 33 37 30 45 33V7C38 4 31 4 24 10Z";
export {
  media,
  priorReadingDay,
  readingCalendar,
  readingStreak,
  readingDue,
  readingUpdate,
  streakIcon,
  listeningPosition,
  quarterRating,
  cleanISBN,
  validISBN,
  normISBN,
  isbnSearchMatch,
  durationText,
  bookCompletionPercent,
  pages,
  outline,
};
