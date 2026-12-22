import {LookupNotice} from "./LookupNotice";
import {AutomaticMatchStatus} from "./AutomaticMatchStatus";
import {identity,confidence} from "./matchConfidence";
import {Alert} from "react-native";
import {userError} from "../port/userError";
import React, { useState, useRef, useEffect, useMemo } from "react";
import { View, AppState } from "react-native";
import { Label, ScanSearchField, Card, Button, BookRow, Body, useApp } from "./ui";
import {
  matchingReference,
  sameMatchingReference,
  discoveryIdentity,
} from "./rules";
import { matchCatalog } from "./search";
import { candidatesFor, changeLink, validLinks } from "./matching";
import { useInventory } from "./useInventory";
import { recordKey } from "./libraryIndex";

export function Match() {
  const { route, account, data, save, inventorySearch, busy } = useApp();
  const book = data.books.find((x) => x.id === route.id);
  const [q, search] = useState(book?.title || ""),
    [external, update] = useState([]),
    [message, status] = useState(""),
    [limit, more] = useState(40),
    [checking, wait] = useState(false);
  const pending = useRef(null),
    linking = useRef(null);
  const shared = useInventory(inventorySearch, data, !!book);
  const candidates = useMemo(
    () => data.books.concat(shared.rows, external),
    [data.books, shared.rows, external],
  );
  const list = useMemo(
    () => (book ? candidatesFor(book, candidates, q) : []),
    [book, candidates, q],
  );
  async function lookup(value) {
    pending.current?.abort();
    const ctl = (pending.current = new AbortController());
    status("Checking catalog…");
    try {
      const result = await matchCatalog(account, value, ctl.signal);
      if (ctl.signal.aborted) return;
      update(result);
      status(result.length ? "" : "No TTC Catalog Match Found");
    } catch (e) {
      if (!ctl.signal.aborted) status(userError(e));
    } finally {
      if (pending.current === ctl) pending.current = null;
    }
  }
  useEffect(() => {
    // Automatic status already checks the catalog; fetch the actual catalog
    // candidate only when the reader explicitly searches for verification.
    function stop() {
      pending.current?.abort();
      linking.current?.abort();
    }
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") {
        stop();
        status("");
      }
    });
    return () => {
      stop();
      sub.remove();
    };
  }, [account, route.id]);
  if (!book) return <Label>Book unavailable</Label>;
  async function link(ref, remove, target) {
    if (!ref || busy || linking.current) return;
    pending.current?.abort();
    const ctl = (linking.current = new AbortController());
    wait(true);
    try {
      if (target?.proof) {
        status("Checking shared access…");
        await inventorySearch.confirm(
          data,
          { book: target.seed, proof: target.proof },
          ctl.signal,
        );
        if (ctl.signal.aborted || AppState.currentState !== "active") return;
      }
      const ok = await save((d) => changeLink(d, book.id, ref, remove));
      if (!ctl.signal.aborted)
        status(ok ? "Changes saved locally." : "Unable to save changes.");
    } catch (e) {
      if (!ctl.signal.aborted) {
        if (target?.proof) shared.expire();
        status(userError(e));
      }
    } finally {
      linking.current = null;
      wait(false);
    }
  }
  const links = validLinks(book);
  return (
    <Body>
      <LookupNotice screen="match"/>
      <Card title={book.title}>
        <AutomaticMatchStatus book={book} sharedRows={shared.rows} showRefresh/>
      </Card>
      <Card title="Manually Linked Books">
        {links.map((ref, i) => {
          const match = candidates.find((x) =>
            sameMatchingReference(ref, matchingReference(x)),
          );
          return (
            <View key={i}>
              <Label>
                {match
                  ? [match.title, match.author, match.sourceName]
                      .filter(Boolean)
                      .join(" · ")
                  : ref.source === "catalog"
                    ? "TTC Catalog · ISBN " + ref.id
                    : "Linked Record No Longer Available"}
              </Label>
              <Button
                small
                disabled={busy || checking}
                tone="soft"
                onPress={() => link(ref, true)}
              >
                Remove Link
              </Button>
            </View>
          );
        })}
      </Card>
      <Card title="Book Matching">
        <ScanSearchField
          title="Search Title, Author Or ISBN"
          onScan={isbn=>{search(isbn);more(40);update([]);lookup(isbn)}}
          value={q}
          editable={!checking}
          returnKeyType="search"
          set={(v) => {
            pending.current?.abort();
            search(v);
            more(40);
            update([]);
            status("");
          }}
          onSubmitEditing={() => lookup(q)}
        />
        <Button disabled={checking} onPress={() => lookup(q)}>
          Search TTC Catalog
        </Button>
        {!!message && <Label>{message}</Label>}
        {!!shared.message && <Label>{shared.message}</Label>}
        {shared.message && shared.message !== "Loading shared libraries…" ? (
          <Button small onPress={shared.refresh}>
            Refresh Shared Libraries
          </Button>
        ) : null}
        {!list.length && <Label>No Results Found!</Label>}
      </Card>
      {list.slice(0, limit).map((x) => {
        const score=confidence(identity(book),identity({...x,sourceId:undefined}));
        const choose = () => {
          if(score===100)return link(matchingReference(x),false,x);
          Alert.alert("Verify This Match","Compare the title, author, identifiers and edition before confirming. This creates a personal link only; uncertain matches do not merge private edition groups.",[
            {text:"Cancel",style:"cancel"},{text:"Confirm Match",onPress:()=>link(matchingReference(x),false,x)}
          ]);
        };
        return (
          <Card
            key={recordKey(x)}
            title={
              x.sourceId === "catalog"
                ? "TTC Catalog"
                : x.sourceName || "My Personal Library"
            }
          >
            <BookRow book={x} small action={choose} />
            <Label>{[x.format, x.isbn].filter(Boolean).join(" · ")}</Label>
            <Label>{score===100?"100% · Exact edition":score+"% · Verification Required"}</Label>
            <Button disabled={checking || busy} onPress={choose}>
              {score===100?"Link Book":"Verify & Link"}
            </Button>
          </Card>
        );
      })}
      {list.length > limit && (
        <Button onPress={() => more(limit + 40)}>Show More</Button>
      )}
    </Body>
  );
}
