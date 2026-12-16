import { SharedActions } from "./SharedActions";
import React, { useState, useEffect, useMemo } from "react";
import { AppState, View } from "react-native";
import { File, Paths } from "expo-file-system";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { useApp, Body, Button, Cover, Card, Label, wrap } from "./ui";

import {
  sharedRowScope,
  recommendationProfile,
  rankSuggestions,
  uniqueSuggestions,
  searchEditionRows,
  cleanSearchText,
  queryURL,
} from "./ranking";
import { previewRows, readConnection } from "./sharing";
import { homeRowSelection, homeRowLabels, rowBooks } from "./rules";
export function terms(profile) {
  return [
    ...profile.topics.authors.map(
      (a) => 'author:"' + a.replace(/["\\]/g, " ") + '"',
    ),
    ...profile.topics.genres.map((g) => 'subject:"' + cleanSearchText(g) + '"'),
  ];
}
export function shortlist(profile, candidates) {
  return uniqueSuggestions(rankSuggestions(profile, candidates));
}
export function addSuggestion(d, book, wishlist, tbr) {
  const match = rankSuggestions(recommendationProfile(d.books, d.settings), [
    book,
  ])[0];
  if (!match || (!wishlist && !tbr))
    throw Error("This recommendation is no longer available.");
  if (match.existing) Object.assign(match.existing, { wishlist, tbr });
  else
    d.books.push({
      ...book,
      id: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2),
      added: new Date().toISOString(),
      status: "Not started",
      readings: [],
      rating: 0,
      owned: false,
      wishlist,
      tbr,
      bookClub: false,
      borrowed: false,
    });
}
async function cover(url, signal) {
  if (!/^https:\/\/covers\.openlibrary\.org\/b\/id\/\d+-[SML]\.jpg$/.test(url))
    return "";
  const response = await fetch(url + "?default=false", { signal });
  if (!response.ok || Number(response.headers.get("content-length")) > 1500000)
    return "";
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > 1500000 || bytes.length < 300 || signal.aborted) return "";
  const temp = new File(
    Paths.cache,
    "cover-" + Date.now() + "-" + Math.random().toString(36).slice(2) + ".jpg",
  );
  let output;
  try {
    temp.create();
    temp.write(bytes);
    output = await manipulateAsync(temp.uri, [], {
      base64: true,
      compress: 0.86,
      format: SaveFormat.JPEG,
    });
    if (
      output.width < 50 ||
      output.height < 60 ||
      !output.base64 ||
      output.base64.length > 219977
    )
      return "";
    return "data:image/jpeg;base64," + output.base64;
  } finally {
    if (temp.exists) temp.delete();
    if (output?.uri && output.uri !== temp.uri) {
      const f = new File(output.uri);
      if (f.exists) f.delete();
    }
  }
}
export function cleanRecommendation(book, photo) {
  if (
    typeof photo !== "string" ||
    !/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(photo) ||
    photo.length > 220000
  )
    return null;
  if (
    !book ||
    typeof book.title !== "string" ||
    typeof book.author !== "string"
  )
    return null;
  const safe = { title: book.title, author: book.author, cover: photo };
  for (const key of [
    "genre",
    "series",
    "volume",
    "workKey",
    "editionKey",
    "isbn",
    "published",
    "publisher",
    "language",
  ]) {
    if (typeof book[key] === "string" || Number.isFinite(book[key]))
      safe[key] = book[key];
  }
  return safe;
}
export async function recommend(uid, profile, paint, signal, services = {}) {
  const signature = JSON.stringify(profile.topics);
  const cache =
    services.cache ||
    new File(
      Paths.cache,
      "suggestions-" + uid + "-" + profile.language + ".json",
    );
  let old = {};
  try {
    if (cache.exists) old = JSON.parse(await cache.text());
  } catch {}
  if (signal.aborted) return;
  const previous = Array.isArray(old?.rows)
    ? old.rows
        .slice(0, 10)
        .map((b) => cleanRecommendation(b, b?.cover))
        .filter(Boolean)
    : [];
  const cached = shortlist(profile, previous);
  if (cached.length) paint(cached);
  const elapsed = Date.now() - old?.at;
  if (
    !services.force && old?.signature === signature &&
    elapsed >= 0 &&
    elapsed < (cached.length ? 86400000 : 3600000) &&
    (!old.rows?.length || previous.length)
  )
    return;
  const query =
    services.query ||
    (async (term) => {
      const r = await fetch(queryURL(term, profile.language), { signal });
      if (!r.ok) throw Error("Search unavailable");
      return (await r.json()).docs.flatMap((w) =>
        searchEditionRows(w, profile.language),
      );
    });
  const results = await Promise.allSettled(
    [...new Set(terms(profile))].map((term) => query(term)),
  );
  if (signal.aborted || results.every((r) => r.status === "rejected")) return;
  const candidates = results.flatMap((r) =>
    r.status === "fulfilled" ? r.value : [],
  );
  const found = [],
    seen = new Set(),
    images = new Map(
      previous.map((b) => [b.editionKey, b.cover]).filter(([k]) => k),
    );
  let attempts = 0;
  for (const item of rankSuggestions(profile, candidates).slice(0, 36)) {
    if (signal.aborted) return;
    if (found.length >= 10 || attempts >= 16) break;
    if (item.keys.some((k) => seen.has(k))) continue;
    const key = item.book.editionKey;
    let photo = key && images.get(key);
    if (!photo) {
      attempts++;
      photo = await (services.cover || cover)(item.book.cover, signal).catch(
        () => "",
      );
    }
    const safe = cleanRecommendation(item.book, photo);
    if (!safe) continue;
    item.keys.forEach((k) => seen.add(k));
    found.push(safe);
  }
  if (signal.aborted) return;
  const next = shortlist(profile, [...found, ...previous]);
  if (found.length || !cached.length) paint(next);
  if (
    !found.length &&
    (cached.length || attempts || results.some((r) => r.status === "rejected"))
  )
    return;
  if (!cache.exists) cache.create();
  cache.write(
    JSON.stringify({
      signature,
      at: Date.now(),
      rows: next.map((x) => x.book),
    }),
  );
}
export function useSuggestions(data, account) {
  const [items, set] = useState([]);
  const [loading, load] = useState(false);
  const [attempt, retry] = useState(0);
  // Goal and appearance edits may clone every record without changing recommendations.
  const candidate = useMemo(()=>data.settings.hideRecommendations ? null :
    recommendationProfile(data.books,data.settings),[data.books,data.settings]);
  const signature = candidate && JSON.stringify([candidate.language,candidate.topics,
    [...candidate.blocked], [...candidate.saved.keys()],
    ...[candidate.authors,candidate.genres].map(map=>Array.from(map,([key,v])=>
      [key,v.points,v.text,v.book.title,v.book.status])),
    Array.from(candidate.series,([key,v])=>[key,v.author,v.volume])]);
  const profile = useMemo(()=>candidate,[signature,account?.uid]);
  const early = useMemo(() => {
    if(profile || data.settings.hideRecommendations || data.settings.earlyRecommendations) return false;
    const trial = recommendationProfile(data.books,{...data.settings,earlyRecommendations:true});
    return !!trial && terms(trial).length>0;
  },[profile,data.books,data.settings]);
  useEffect(() => {
    set([]);
    load(false);
    if (!profile || !account?.uid || !terms(profile).length) return;
    let request = null,
      timer;
    function stop() {
      clearTimeout(timer);
      request?.abort();
      request = null;
    }
    function change(state) {
      if (state !== "active") {
        stop();
        return;
      }
      if (request) return;
      const controller = new AbortController();
      request = controller;
      load(true);
      timer = setTimeout(() => {controller.abort();load(false)}, 60000);
      recommend(
        account.uid,
        profile,
        (items) => {
          if (request === controller && !controller.signal.aborted) set(items);
        },
        controller.signal,
        {force:attempt>0},
      )
        .catch(() => {})
        .finally(() => {
          if (request === controller) {clearTimeout(timer);load(false)}
        });
    }
    const sub = AppState.addEventListener("change", change);
    change(AppState.currentState);
    return () => {
      stop();
      sub.remove();
    };
  }, [profile, account?.uid, attempt]);
  return {items, early, loading, ready:!!account?.uid && !!profile && terms(profile).length>0,
    retry:()=>retry(n=>n+1)};
}
export function Recommended() {
  const { data, route, busy, save, back } = useApp();
  const match = rankSuggestions(
    recommendationProfile(data.books, data.settings),
    [route.book],
  )[0];
  if (!match)
    return (
      <Body>
        <Label>This recommendation is no longer available.</Label>
      </Body>
    );
  const { book, reason } = match;
  async function add(w, t) {
    if (await save((d) => addSuggestion(d, book, w, t))) back(true);
  }
  return (
    <Body>
      <Card title={book.title}>
        <Cover book={book} width={130} />
        <Label bold>{book.author}</Label>
        <Label>{reason}</Label>
        <Button disabled={busy} onPress={() => add(true, false)}>
          Add To Wishlist
        </Button>
        <Button disabled={busy} onPress={() => add(false, true)}>
          Add To TBR
        </Button>
        <Button disabled={busy} onPress={() => add(true, true)}>
          Add To Both
        </Button>
      </Card>
    </Body>
  );
}
export function approvedRows(config, connections) {
  return config.flatMap((row) => {
    const c = connections.find(
      (x) =>
        x.canOpen &&
        x.id === row.source &&
        x.collections?.includes(sharedRowScope(row.kind)),
    );
    return c ? [{ ...row, connection: c }] : [];
  });
}
export function useSharedRows(data, account) {
  const [items, set] = useState({});
  const configKey = JSON.stringify(homeRowSelection(data.settings).filter(x=>x.source!=="own"));
  const accessKey = JSON.stringify(data.connectionDrafts || {});
  const [attempt,retry] = useState(0);
  const [expired,expire] = useState([]);
  useEffect(() => {
    const config=JSON.parse(configKey);
    if (!config.length || !account?.uid) {set({});expire([]);return;}
    const loaded = new Set();
    let generation = 0,
      controller,
      timeout;
    function clear() {
      generation++;
      controller?.abort();
      clearTimeout(timeout);
      set({});
      loaded.clear();
    }
    async function refresh() {
      clear();
      const seq = generation;
      controller = new AbortController();
      const { signal } = controller;
      timeout = setTimeout(()=>{
        expire([...loaded]);
        clear();
      }, 90000);
      const { connections } = await readConnection(
        account,
        { action: "list" },
        signal,
      );
      if (seq !== generation) return;
      const allowed = approvedRows(config, previewRows(connections, data));
      for (const { source, kind, connection } of allowed) {
        if (seq !== generation) return;
        const result = await readConnection(
          account,
          {
            action: "homeRow",
            id: source,
            kind,
            preview:true,
          },
          signal,
        ).catch(() => null);
        if (seq !== generation || !Array.isArray(result?.books)) continue;
        const books = rowBooks(kind, result.books).slice(0, 20);
        if (books.length) {
          loaded.add(source+":"+kind);
          set((old) => ({
            ...old,
            [source + ":" + kind]: { books, connection },
          }));
        }
      }
    }
    let active=null;
    function change(v) {
      if (active === (v==="active")) return;
      active=v==="active";
      expire([]);
      if(active) refresh().catch(()=>{});
      else clear();
    }
    const sub = AppState.addEventListener("change", change);
    change(AppState.currentState);
    return () => {
      generation++;
      controller?.abort();
      clearTimeout(timeout);
      sub.remove();
    };
  }, [configKey, account?.uid, accessKey, attempt]);
  return {items,expired,refresh:()=>retry(n=>n+1)};
}
export function SharedShelf() {
  const { route, account, data, save } = useApp();
  const { source, kind } = route;
  const [result, set] = useState(null);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    const controller = new AbortController(),
      { signal } = controller;
    function expire() {
      live = false;
      controller.abort();
      set({ error: "Refresh to confirm access again." });
    }
    const timer = setTimeout(expire, 90000);
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") expire();
    });
    async function get() {
      set(null);
      const { connections } = await readConnection(
        account,
        { action: "list" },
        signal,
      );
      if (!live) return;
      const allowed = approvedRows(
        [{ source, kind }],
        previewRows(connections, data),
      )[0];
      if (!allowed) throw Error("Access unavailable.");
      const { books } = await readConnection(
        account,
        {
          action: "homeRow",
          id: source,
          kind,
        },
        signal,
      );
      if (live)
        set({ books: rowBooks(kind, books), connection: allowed.connection });
    }
    get().catch(() => {
      if (live) set({ error: "Unable to confirm sharing permissions." });
    });
    return () => {
      live = false;
      controller.abort();
      clearTimeout(timer);
      sub.remove();
    };
  }, [source, kind, account, attempt]);
  if (!result) return <Label>Loading shelf…</Label>;
  if (result.error)
    return (
      <Body>
        <Label>{result.error}</Label>
        <Button onPress={() => retry(attempt + 1)}>Refresh</Button>
      </Body>
    );
  return (
    <Body>
      <Card title={result.connection.libraryName + " · " + homeRowLabels[kind]}>
        {result.books.map((b, i) => (
          <Card key={i} title={b.title}>
            <Cover book={b} />
            <Label>{b.author}</Label>
            <SharedActions
              book={b}
              context={{
                id: source,
                kind,
                libraryName: result.connection.libraryName,
              }}
              expire={() => set({ error: "Refresh to confirm access again." })}
            />
          </Card>
        ))}
      </Card>
    </Body>
  );
}
