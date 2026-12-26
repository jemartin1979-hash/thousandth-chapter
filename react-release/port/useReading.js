import { useState } from "react";
export function useReading(a) {
  const [active] = useState(() =>
    a.books.filter((b) => b.status === "Reading"),
  );
  const initial = a.books.find((b) => b.id === a.initialId);
  const [step, set] = useState(
    initial ? "progress" : !active.length && a.direct ? "search" : "ask",
  );
  const [index, select] = useState(0),
    [book, chosen] = useState(initial || null),
    [query, setQuery] = useState("");
  const [position, remember] = useState(null),
    [rating, R] = useState(a.quarterRating(initial?.rating)),
    [changed, C] = useState(false);
  const day = a.date,
    now = a.today(),
    when =
      day === now
        ? "today"
        : day === a.priorReadingDay(now)
          ? "yesterday"
          : "on " +
            new Date(day + "T12:00:00Z").toLocaleDateString(undefined, {
              weekday: "long",
              month: "short",
              day: "numeric",
              timeZone: "UTC",
            });
  const pick = (b) => {
    chosen(b);
    R(a.quarterRating(b.rating));
    set("progress");
  };
  const q = query.trim().toLowerCase();
  const matches = q
    ? a.books
        .filter(
          (b) =>
            [b.title, b.author, b.isbn].join(" ").toLowerCase().includes(q) ||
            (a.cleanISBN(q) && a.normISBN(b.isbn || "") === a.normISBN(q)),
        )
        .slice(0, 30)
    : [];
  function apply(p, note = "", score = "") {
    const { date, state, value, minutes } = p;
    return a.save(
      date,
      "read",
      book,
      a.readingUpdate(book, date, state, value, note, score, minutes),
    );
  }
  return {
    step,
    index,
    select,
    active,
    choice: active[index],
    book,
    query,
    setQuery,
    matches,
    when,
    pick,
    rating,
    changed,
    yes: () => (active.length ? pick(active[index]) : set("search")),
    no: () =>
      active.length
        ? set("search")
        : day !== now
          ? a.save(day, "no")
          : set("skip"),
    noReading: () => day !== now ? a.save(day, "no") : set("skip"),
    otherBook: () => set("search"),
    respond: (answer) => a.save(day, answer),
    submit(state, date, value, minutes) {
      const p = { state, date, value, minutes };
      if (state !== "Finished") return apply(p);
      remember(p);
      set("thoughts");
    },
    rate: (n) => {
      C(true);
      R(n === rating ? 0 : n);
    },
    finish: (note) =>
      apply(position, note ?? "", note !== null && changed ? rating : ""),
  };
}

