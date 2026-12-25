import {subscribeInteraction} from "../port/activityPolicy";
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
import { previewRows, readConnection, connectionLease, invalidateConnections, peekSharedShelf, peekSharedGrants, sharedInventoryPreview} from "./sharing";
import { homeRowSelection, homeRowLabels, rowBooks } from "./rules";
import {retainAuthorizedShelves} from "./shelfRefresh";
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
  const flags=await require("./providerPolicy").policy();
  if(!flags.openArt||!flags.enrich||signal.aborted)return null;
  const response = await fetch(url + "?default=false", { signal,redirect:"error" });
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
      const flags=await require("./providerPolicy").policy();
      if(!flags.open||!flags.enrich||signal.aborted)throw Error("Discovery paused");
      const r = await fetch(queryURL(term, profile.language), { signal,redirect:"error" });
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
// A remount can paint the last ranking immediately without waiting for
// the suggestions file. Never reuse across sessions or changed libraries.
const warmSuggestions=new WeakMap();
export function useSuggestions(data, account) {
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
  const previous=account&&warmSuggestions.get(data.books);
  const warm=previous&&previous.uid===account.uid&&previous.account===account&&
    previous.signature===signature&&Date.now()>=previous.at&&Date.now()-previous.at<3600000?previous.items:[];
  const [result,set]=useState(null);
  const items=result&&result.account===account&&result.profile===profile?result.items:warm;
  const early = useMemo(() => {
    if(profile || data.settings.hideRecommendations || data.settings.earlyRecommendations) return false;
    const trial = recommendationProfile(data.books,{...data.settings,earlyRecommendations:true});
    return !!trial && terms(trial).length>0;
  },[profile,data.books,data.settings]);
  useEffect(() => {
    load(false);
    if (!profile || !account?.uid || !terms(profile).length) return;
    // Only skip the disk path on a quick return with the same inputs.
    if (!attempt && warm.length && Date.now()-previous.at<60000) {
      set({account,profile,items:warm});
      return;
    }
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
          if (request === controller && !controller.signal.aborted) {
            warmSuggestions.set(data.books,{uid:account.uid,account,signature,items,at:Date.now()});
            set({account,profile,items});
          }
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
  }, [profile, account, attempt]);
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
  const configKey = JSON.stringify(homeRowSelection(data.settings).filter(x=>x.source!=="own"));
  const accessKey = JSON.stringify(data.connectionDrafts || {});
  function warmRows(){
    if(AppState.currentState!=="active"||!account?.uid)return {};
    const next={};
    for(const {source,kind} of JSON.parse(configKey)){
      if(kind==="owned")continue;
      const cached=peekSharedShelf(account,{action:"homeRow",id:source,kind,preview:true});
      if(!cached||!Array.isArray(cached.payload.books))continue;
      const hit=cached.payload;
      // The async path confirms the authorized connection and populates its
      // display metadata. Do not expose a row for a local permission draft.
      if(data.connectionDrafts?.["incoming:"+source])continue;
      const books=rowBooks(kind,hit.books).slice(0,20);
      if(books.length)next[source+":"+kind]={books,connection:cached.grant,account};
    }
    return next;
  }
  const [items, set] = useState(warmRows);
  const [attempt,retry] = useState(0);
  const [expired,expire] = useState([]);
  useEffect(() => {
    const config=JSON.parse(configKey);
    if (!config.length || !account?.uid) {set({});expire([]);return;}
    let generation=0,controller,timeout,active=false,loading=false,leaseUntil=0,retryAfter=0;
    function stop(hide=true) {
      generation++;controller?.abort();clearTimeout(timeout);loading=false;leaseUntil=0;
      if(hide)set({});
    }
    async function refresh(){
      stop(false);
      if(!active)return;
      loading=true;
      const warm=warmRows();
      const cached=peekSharedGrants(account);
      const oldAllowed=cached?approvedRows(config,previewRows(cached.connections,data)):[];
      set(current=>({...retainAuthorizedShelves(current,oldAllowed,account),...warm}));
      const seq=generation;
      // Never extend an old authorization lease just to keep a slider visible.
      // A slow request may finish after this deadline; hide old rows, but let
      // that request complete and publish a newly authorized snapshot.
      if(cached)timeout=setTimeout(()=>{if(seq===generation)set({})},Math.max(0,cached.until-Date.now()));
      controller=new AbortController();
      const {signal}=controller;
      try{
        const {connections}=await readConnection(account,{action:"list",sharedSync:1},signal);
        if(seq!==generation)return;
        const allowed=approvedRows(config,previewRows(connections,data));
        const until=connectionLease(account,true);
        clearTimeout(timeout);
        // Version/head changes do not revoke an unchanged grant. Scope or
        // grant changes remove the old strip immediately, before fetching.
        set(current=>retainAuthorizedShelves(current,allowed,account));
        // Expire locally without performing any network work. A new grant is
        // requested only when the user interacts, resumes, or requests refresh.
        leaseUntil=until;
        timeout=setTimeout(()=>{
          if(active&&seq===generation){
            stop();expire(config.map(x=>x.source+":"+x.kind));
          }
        },Math.max(0,until-Date.now()));
        const next={},failed=[];
        await Promise.all(allowed.map(async({source,kind,connection})=>{
          const result=await (kind==="owned"?sharedInventoryPreview(account,connection,signal):readConnection(account,{action:"homeRow",id:source,kind,preview:true},signal)).catch(()=>null);
          if(seq!==generation||Date.now()>=until)return;
          if(!Array.isArray(result?.books)){failed.push(source+":"+kind);return;}
          const books=rowBooks(kind,result.books).slice(0,20);
          if(books.length||kind==="owned"&&result.more)next[source+":"+kind]={books,connection,more:result.more===true,account};
        }));
        if(seq!==generation)return;
        set(next);expire(failed);
      }catch{
        if(seq===generation){retryAfter=Date.now()+60000;expire(config.map(x=>x.source+":"+x.kind));set({});}
      }finally{if(seq===generation)loading=false}
    }
    function change(v){
      const next=v==="active";
      if(active===next)return;
      active=next;
      if(active){retryAfter=0;expire([]);refresh()}else{stop();expire([])}
    }
    const offInteraction=subscribeInteraction(account,()=>{
      if(active&&!loading&&Date.now()>=leaseUntil&&Date.now()>=retryAfter)refresh();
    });
    const sub=AppState.addEventListener("change",change);
    change(AppState.currentState);
    return()=>{active=false;generation++;controller?.abort();clearTimeout(timeout);offInteraction();sub.remove()};
  }, [configKey, account, accessKey, attempt]);
  // A previous account or a changed sharing draft must not flash its rows
  // for even a render while the effect is revalidating.
  const configured=new Set(JSON.parse(configKey).map(x=>x.source+":"+x.kind));
  const visible=Object.fromEntries(Object.entries(items).filter(([key,v])=>v.account===account&&configured.has(key)&&!data.connectionDrafts?.["incoming:"+v.connection.id]));
  return {items:visible,expired,refresh:()=>{invalidateConnections(account);retry(n=>n+1)}};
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
    let timer;
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") expire();
    });
    async function get() {
      set(null);
      const { connections } = await readConnection(
        account,
        { action: "list", sharedSync:1 },
        signal,
      );
      if (!live) return;
      timer=setTimeout(expire,Math.max(0,connectionLease(account,true)-Date.now()));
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
        <Button onPress={() => {invalidateConnections(account);retry(attempt + 1)}}>Refresh</Button>
      </Body>
    );
  return (
    <Body>
      <Card title={result.connection.libraryName + " · " + homeRowLabels[kind]}>
        {result.books.map((b, i) => (
          <Card key={i} title={b.title}>
            <Cover book={b} />
            <Label>{b.author}</Label>
            {typeof b.sharedOwnerRating==="number"&&Number.isInteger(b.sharedOwnerRating*4)&&b.sharedOwnerRating>0&&b.sharedOwnerRating<=5&&<Label bold>{(result.connection.libraryName||"Library owner")+" rated this · "+b.sharedOwnerRating.toFixed(2)+" / 5"}</Label>}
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


