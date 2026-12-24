import { modes, librarySorts } from "./rules";
export function allowedFilters(limited, source, sources) {
  const shared = !limited && !!source;
  const scopes = sources.find((s) => s.id === source)?.collections || [
    "owned",
    "tbr",
    "wishlist",
  ];
  const collections = modes
    .slice(1)
    .filter(([id]) => {
      if (limited) return id !== "lendable";
      if (!shared) return true;
      if (
        ["read", "borrowed", "bookClub", "lendable", "favorites"].includes(id)
      )
        return false;
      return scopes.includes(["tbr", "wishlist"].includes(id) ? id : "owned");
    })
    .map(([id, name]) => ({ id, name:shared&&id==="owned"?"Inventory":name }));
  if (shared)
    collections.push({ id: "wishlistMatches", name: "Wishlist Matches" });
  const sorts = librarySorts.filter(({ id }) =>
    limited
      ? ["title", "author", "recent"].includes(id)
      : !shared ||
        !["finished", "rating", "price", "replacementValue"].includes(id),
  );
  return { sorts, modes: collections };
}
