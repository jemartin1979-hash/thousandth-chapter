import { Alert } from "react-native";
import { setKind, seriesState } from "./rules";
import { seriesMatches } from "./seriesRules";
import { validISBN, cleanISBN, normISBN } from "../port/core";
const uid = () =>
  Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
const text = (v) => String(v ?? "").trim();
const norm = (v) => text(v).normalize("NFKC").toLowerCase();
function ask(title, message, options) {
  return new Promise((resolve) =>
    Alert.alert(
      title,
      message,
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(null) },
        ...options.map(([text, value]) => ({
          text,
          onPress: () => resolve(value),
        })),
      ],
      { cancelable: true, onDismiss: () => resolve(null) },
    ),
  );
}
export async function chooseSets(data, draft, previous, only) {
  const choices = {};
  for (const [field, kind] of [
    ["series", "series"],
    ["boxedSet", "box"],
  ]) {
    if (only && only !== field) continue;
    if (text(draft[field]) === text(previous?.[field])) continue;
    const name = text(draft[field]),
      sets = seriesState(data.settings).filter((s) => setKind(s) === kind);
    const primary =
      draft.id &&
      sets.find((s) => s.members.some((m) => m.bookId === draft.id));
    const matches = name ? sets.filter((s) => norm(s.name) === norm(name)) : [];
    let target = matches.find((s) => s.id === primary?.id) || matches[0];
    if (matches.length > 1 && target?.id !== primary?.id) {
      let i = 0;
      while (true) {
        target = matches[i];
        const pick = await ask(
          "Choose Matching " + (kind === "box" ? "Boxed Set" : "Series"),
          name +
            " · " +
            (i + 1) +
            " of " +
            matches.length +
            "\n" +
            target.members.length +
            " titles\n" +
            target.members
              .slice(0, 3)
              .map((m) => [m.title, m.author].filter(Boolean).join(" · "))
              .join("\n"),
          [
            ["Use This Set", true],
            ["Next", false],
          ],
        );
        if (pick === null) return null;
        if (pick) break;
        i = (i + 1) % matches.length;
      }
    }
    if (
      target &&
      draft.author &&
      !(draft.id && target.members.some((m) => m.bookId === draft.id)) &&
      target.members.some(
        (m) => m.author && norm(m.author) !== norm(draft.author),
      )
    ) {
      if (
        !(await ask(
          "Different Authors",
          name + " includes books by other authors. Add this book anyway?",
          [["Add Book", true]],
        ))
      )
        return null;
    }
    choices[field] = { kind, name, primary: primary?.id, target: target?.id };
  }
  return choices;
}
export function applySets(d, id, choices) {
  if (!choices || !Object.keys(choices).length) return;
  const b = d.books.find((x) => x.id === id);
  if (!b) throw Error("Book no longer available.");
  const all = (d.settings.seriesSets || []).map((s) => ({
    ...s,
    members: s.members.map((m) => ({ ...m })),
  }));
  const updates = {};
  for (const [field, c] of Object.entries(choices)) {
    const previous = all.find((s) => s.id === c.primary),
      existing = all.find((s) => s.id === c.target);
    if (
      text(b[field]) !== c.name ||
      (c.target &&
        (!existing ||
          setKind(existing) !== c.kind ||
          norm(existing.name) !== norm(c.name))) ||
      (c.primary && !previous?.members.some((m) => m.bookId === id))
    )
      throw Error("The checklist changed. Reopen the book.");
    if (previous && previous !== existing)
      for (const m of previous.members) if (m.bookId === id) delete m.bookId;
    updates[field] = "";
    if (!c.name) continue;
    const target = existing || {
      id: uid(),
      kind: c.kind,
      name: c.name,
      isbn: "",
      members: [],
      contentsConfirmed: false,
    };
    if (!existing) all.push(target);
    if (!target.members.some((m) => m.bookId === id)) {
      const free = target.members.filter(
        (m) => !m.bookId && seriesMatches(m, [b]).length,
      );
      if (free.length === 1) free[0].bookId = id;
      else {
        if (target.members.length >= 200)
          throw Error("Maximum 200 member books per checklist.");
        target.members.push({
          id: uid(),
          bookId: id,
          title: b.title || "",
          author: b.author || "",
          isbn: validISBN(cleanISBN(b.isbn || "")) ? normISBN(b.isbn) : "",
          volume: b.volume || "",
        });
        target.contentsConfirmed = false;
      }
    }
    updates[field] = target.name;
  }
  Object.assign(b, updates);
  d.settings.seriesSets = all;
}
