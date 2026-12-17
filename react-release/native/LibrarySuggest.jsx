import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, AppState } from "react-native";
import { Button } from "./ui";
import { matchCatalog } from "./search";
import {isbnSearchMatch} from "../port/core";
import {boxSearchText} from "./boxSearch";

const normalize = (s) =>
  String(s ?? "")
    .trim()
    .normalize("NFKC")
    .toLowerCase();
export function localSuggestions(input, scope, all) {
  const q = normalize(input),
    found = new Map(),
    titles = new Set();
  if (q.length >= 2) {
    function add(raw, kind, b, inScope) {
      const label = String(raw ?? "").trim(),
        key = normalize(label);
      if (!key.includes(q)) return;
      if (kind === "Book Title") titles.add(key);
      const id = kind + ":" + key;
      if (!found.has(id))
        found.set(id, { label, kind, inScope, source: b.sourceId || "" });
    }
    for (const group of scope === all ? [scope] : [scope, all]) {
      for (const b of group) {
        add(b.title, "Book Title", b, group === scope);
        for (const name of String(b.author || "").split(","))
          add(name, "Author", b, group === scope);
      }
    }
  }
  const rows = [...found.values()]
    .sort(
      (a, b) =>
        Number(normalize(b.label).startsWith(q)) -
          Number(normalize(a.label).startsWith(q)) ||
        a.kind.localeCompare(b.kind) ||
        a.label.localeCompare(b.label),
    )
    .slice(0, 8);
  return { rows, titles };
}
export function catalogSuggestions(found, titles) {
  const seen = new Set(titles),
    rows = [];
  for (const b of found.slice(0, 4)) {
    const key = normalize(b.title);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    rows.push({ kind: "TTC Catalog", label: b.title, isbn: b.isbn });
  }
  return rows;
}
export function LibrarySuggest({
  text,
  scope,
  all,
  account,
  limited,
  boxedSets=[],
  pick,
  close,
}) {
  const q = normalize(text);
  const local = useMemo(() => localSuggestions(q, scope, all), [q, scope, all]);
  const [extra, receive] = useState(null);
  const boxes=limited?[]:boxedSets.map(set=>({kind:"Boxed Set",label:set.name,set}));
  const exactBox=boxes.some(({set})=>boxSearchText(text)===boxSearchText(set.name)||isbnSearchMatch(text,set.isbn));
  useEffect(() => {
    const ctl = new AbortController();
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        ctl.abort();
        close();
      }
    });
    receive(null);
    const timer =
      !limited && !exactBox && q.length >= 3 && account?.getIdToken
        ? setTimeout(async () => {
            if (ctl.signal.aborted || AppState.currentState !== "active")
              return;
            try {
              const books = await matchCatalog(account, q, ctl.signal);
              if (!ctl.signal.aborted) receive({ q, books });
            } catch {}
          }, 300)
        : null;
    return () => {
      clearTimeout(timer);
      ctl.abort();
      sub.remove();
    };
  }, [account, q, limited, exactBox]);
  const options = [
    ...boxes,
    ...local.rows,
    ...(!limited && extra?.q === q
      ? catalogSuggestions(extra.books, local.titles)
      : []),
  ];
  if (!options.length) return null;
  return (
    <ScrollView
      keyboardShouldPersistTaps="always"
      style={{ maxHeight: 208, flexGrow: 0 }}
      contentContainerStyle={{ gap: 4, paddingVertical: 4 }}
    >
      {options.map((item) => (
        <Button
          tone="soft"
          key={item.kind + ":" + (item.set?.id||item.label)}
          onPress={() => pick(item)}
        >
          {item.label + " · " + item.kind}
        </Button>
      ))}
    </ScrollView>
  );
}
