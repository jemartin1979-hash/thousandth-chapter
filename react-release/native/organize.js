import { collectionState, ownsCopy } from "./rules";
import { freeShelfNames } from "./planRules";
import { media } from "../port/core";
import { shelfLayoutState, shelfOrderedBooks } from "./shelfRules";
export const physical = (b) => ownsCopy(b) && media(b) === "physical";
export function groups(d, kind, limited = false) {
  if (kind === "collections") return collectionState(d.settings);
  const books = d.books.filter(physical),
    layouts = shelfLayoutState(d.settings);
  const names = limited
    ? [...freeShelfNames(d)].slice(0, 1)
    : [
        ...new Set(
          [
            ...(d.settings.virtualShelves || []),
            ...books.map((b) => b.shelf),
          ].filter(Boolean),
        ),
      ].sort((a, b) => a.localeCompare(b));
  const order=new Map((d.settings.shelfDisplayOrder||[]).map((name,i)=>[name,i]));
  names.sort((a,b)=>(order.get(a)??Infinity)-(order.get(b)??Infinity));
  return names.map((name) => {
    const layout = layouts.find((x) => x.name === name);
    return {
      id: name,
      name,
      capacity: layout?.capacity || 0,
      bookIds: shelfOrderedBooks(
        books.filter((b) => b.shelf === name),
        layout,
      ).map((b) => b.id),
    };
  });
}
export function changeGroup(d, kind, id, edit, limited = false) {
  const collections = kind === "collections",
    all = groups(d, kind, limited),
    old = all.find((x) => x.id === id),
    s = d.settings;
  if (id && !old) throw Error("Reopen this group before editing.");
  if (!id && all.length >= (limited ? 1 : 250))
    throw Error("Group limit reached.");
  const name = (edit.name ?? old?.name ?? "").trim();
  if (
    !name ||
    name.length > 100 ||
    all.some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase())
  )
    throw Error("Enter a unique name up to 100 characters.");
  const ids = [...new Set(edit.ids ?? old?.bookIds ?? [])];
  if (collections) {
    if (edit.remove) s.customCollections = all.filter((x) => x.id !== id);
    else if (old)
      s.customCollections = all.map((x) =>
        x.id === id ? { ...x, name, bookIds: ids } : x,
      );
    else
      s.customCollections = [
        ...all,
        {
          id:
            Date.now().toString(36) + "-" + Math.random().toString(36).slice(2),
          name,
          bookIds: ids,
        },
      ];
    return;
  }
  const capacity = Number(edit.capacity ?? old?.capacity ?? 0);
  if (!Number.isInteger(capacity) || capacity < 0 || capacity > 10000)
    throw Error("Capacity must be between 0 and 10,000.");
  if (edit.remove && old.bookIds.length)
    throw Error("Move the books before removing this shelf.");
  if (edit.ids && capacity && ids.length > capacity)
    throw Error("This shelf is over capacity. Select fewer books.");
  const selected = new Set(ids),
    prior = new Set(old?.bookIds || []);
  const moved = new Set([
    ...ids.filter((x) => !prior.has(x)),
    ...[...prior].filter((x) => !selected.has(x)),
  ]);
  if (limited && moved.size > 1)
    throw Error("Free allows one book move at a time.");
  const eligible = new Set(d.books.filter(physical).map((b) => b.id));
  if (ids.some((x) => !eligible.has(x)))
    throw Error("Only owned physical books can be shelved.");
  const names = new Set([
    ...(s.virtualShelves || []),
    ...all.map((x) => x.name),
  ]);
  names.delete(id);
  if (!edit.remove) names.add(name);
  s.virtualShelves = [...names];
  if(s.shelfDisplayOrder)s.shelfDisplayOrder=s.shelfDisplayOrder.map(n=>n===id?name:n).filter(n=>names.has(n));
  const layouts = shelfLayoutState(s);
  const was = layouts.find((x) => x.name === id);
  s.virtualShelfLayouts = layouts
    .filter((x) => x.name !== id)
    .map((x) => ({ ...x, order: x.order.filter((key) => !moved.has(key)) }));
  if (!edit.remove)
    s.virtualShelfLayouts.push({
      name,
      capacity,
      order: ids,
      ordered: !!was?.ordered || !!edit.ordered,
    });
  for (const b of d.books) {
    if (selected.has(b.id)) b.shelf = name;
    else if (prior.has(b.id)) b.shelf = "";
  }
}

import { validISBN, cleanISBN, normISBN } from "../port/core";
export function shelfSearch(books, query, limited = false, collection = false) {
  const q = query.trim().toLowerCase();
  const isbn = !limited && validISBN(cleanISBN(q)) ? normISBN(q) : null;
  return books.filter(
    (b) =>
      (collection || physical(b)) &&
      (!q ||
        (isbn && normISBN(b.isbn || "") === isbn) ||
        [b.title, b.author, limited ? "" : b.isbn]
          .join(" ")
          .toLowerCase()
          .includes(q)),
  );
}
export function moveBooks(
  d,
  ids,
  target,
  limited = false,
  before = "",
  manual = false,
) {
  const moving = new Set(ids);
  if (!moving.size || moving.size !== ids.length || moving.has(before))
    throw Error("Choose books and a different destination.");
  if (limited && moving.size > 1)
    throw Error("Free allows one book move at a time.");
  const rows = d.books.filter((b) => moving.has(b.id) && physical(b));
  if (rows.length !== ids.length)
    throw Error("Book selection changed. Check your selection.");
  const shelves = groups(d, "shelves", limited);
  const dest = shelves.find((g) => g.name === target);
  if (target && !dest) throw Error("Shelf no longer exists.");
  const remaining = (dest?.bookIds || []).filter((id) => !moving.has(id));
  const index = before ? remaining.indexOf(before) : remaining.length;
  if (index < 0)
    throw Error("Destination book moved. Choose another position.");
  if (dest?.capacity && remaining.length + ids.length > dest.capacity)
    throw Error("This shelf is over capacity. Select fewer books.");
  const layouts = shelfLayoutState(d.settings).map((l) => ({
    ...l,
    order: l.order.filter((id) => !moving.has(id)),
  }));
  if (dest) {
    remaining.splice(index, 0, ...ids);
    let next = layouts.find((l) => l.name === target);
    if (!next) {
      next = { name: target, capacity: 0, ordered: false };
      layouts.push(next);
    }
    next.order = remaining;
    next.ordered = next.ordered || !!before || manual;
  }
  d.settings.virtualShelfLayouts = layouts;
  for (const b of rows) b.shelf = target;
}
