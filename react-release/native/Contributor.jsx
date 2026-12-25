import {userError} from "../port/userError";
import React, { useState, useEffect, useRef } from "react";
import { AppState, View } from "react-native";
import { useApp, Body, Card, Field, Label, Button, row } from "./ui";
import { Publication } from "./PublicationEditor";
import { publicationDateLabel } from "./publication";
import { Time } from "./AudioPosition";
import {
  reference,
  readContribution,
  changesFor,
  localChanges,
  storeContribution,
  contributionFields,
} from "./contributorRules";
export function ContributionButton({ book, context }) {
  const { data, open } = useApp();
  const ref = reference(book, context);
  if (!ref) return null;
  const draft = localChanges(data, ref);
  return (
    <>
      {Object.keys(draft).length > 0 && (
        <View>
          <Label bold>Local corrections · {Object.keys(draft).length}</Label>
          {contributionFields(book)
            .filter(([key]) => Object.hasOwn(draft, key))
            .map(([key, label]) => (
              <Label key={key}>
                {label +
                  " · " +
                  (key === "durationMinutes"
                    ? Math.floor(draft[key] / 60) +
                      " hr " +
                      (draft[key] % 60) +
                      " min"
                    : String(draft[key] || "Cleared"))}
              </Label>
            ))}
        </View>
      )}
      <Button
        tone="soft"
        onPress={() => open("Edit Shared Book Details", { reference: ref })}
      >
        Edit Shared Book Details
      </Button>
    </>
  );
}
export function Contributor() {
  const { route, account, data, save, back, busy, guard,contributorDelivery,inventorySearch } = useApp(),
    ref = route.reference;
  const [book, setBook] = useState(null),
    [draft, edit] = useState({}),
    [status, show] = useState(""),
    [working, wait] = useState(false), [publication,setPublication]=useState(false);
  const hidden = useRef(null),
    latest = useRef(null);
  const request = useRef(null),
    live = useRef(false);
  const saved = localChanges(data, ref);
  const dirty =
    book &&
    contributionFields(book).some(
      ([k]) => String(draft[k] ?? "") !== String(saved[k] ?? book[k] ?? ""),
    );
  latest.current = { dirty, draft };
  guard.current = publication&&book ? ()=>setPublication(false) : dirty || hidden.current ? "dirty" : null;
  async function run(submit) {
    if (request.current || busy || !live.current) return;
    const controller = new AbortController();
    request.current = controller;
    wait(true);
    show("Checking contributor access…");
    try {
      const fresh = await readContribution(
        account,
        data,
        ref,
        controller.signal,
      );
      if (controller.signal.aborted || !live.current) return;
      if (!submit) {
        setBook(fresh);
        edit(hidden.current || { ...fresh, ...saved });
        hidden.current = null;
        show("");
        return;
      }
      if (JSON.stringify(fresh) !== JSON.stringify(book))
        throw Error("This book changed. Reopen the shared library.");
      if(contributorDelivery){await contributorDelivery(ref,fresh,draft);inventorySearch?.clear?.();if(live.current)back(true)}
      else {const ok=await save(d=>storeContribution(d,ref,fresh,draft));if(ok&&live.current)back(true)}
    } catch (e) {
      if (!controller.signal.aborted && live.current) {
        if (latest.current?.dirty) hidden.current = latest.current.draft;
        setBook(null);setPublication(false);
        edit({});
        show(userError(e));
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (live.current) wait(false);
      }
    }
  }
  useEffect(() => {
    live.current = true;
    run(false);
    function hide() {
      request.current?.abort();
      request.current = null;
      if (latest.current?.dirty) hidden.current = latest.current.draft;
      setBook(null);setPublication(false);
      edit({});
      wait(false);
      show("Refresh to confirm contributor access.");
    }
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") hide();
    });
    return () => {
      live.current = false;
      request.current?.abort();
      sub.remove();
    };
  }, []);
  useEffect(() => {
    if (!book) return;
    const timeout = setTimeout(() => {
      if (latest.current?.dirty) hidden.current = latest.current.draft;
      request.current?.abort();
      request.current = null;
      setBook(null);setPublication(false);
      edit({});
      wait(false);
      show("Refresh to confirm contributor access.");
    }, 90000);
    return () => clearTimeout(timeout);
  }, [book]);
  function submit() {
    try {
      changesFor(book, draft);
      if (!dirty) return show("No changes to save.");
      return run(true);
    } catch (e) {
      show(userError(e));
    }
  }
  if(publication&&book)return <Publication value={draft.published} cancel={()=>setPublication(false)} apply={published=>{edit(prev=>({...prev,published}));setPublication(false)}}/>;
  return (
    <>
      <View style={{ ...row, padding: 8 }}>
        <Button tone="soft" disabled={busy} onPress={() => back()}>
          Close
        </Button>
        {book && (
          <Button tone="save" disabled={working || busy} onPress={submit}>
            Save Shared Details
          </Button>
        )}
      </View>
      <Body>
        <Card title="Shared Book Details">
          <Label>
            {contributorDelivery?"Only public bibliographic details can be edited. Changes are saved to the connected library. Ownership, ratings, notes and other private details are protected.":"Only public book details can be edited. Corrections stay on this device and are never sent to the owner."}
          </Label>
          {!!status && <Label>{status}</Label>}
          {!working && !book && (
            <Button onPress={() => run(false)}>Refresh</Button>
          )}
          {book &&
            contributionFields(book).map(([k, title]) => {
              const set = (value) => edit((prev) => ({ ...prev, [k]: value }));
              return k==="published"?<View key={k} style={{...row,justifyContent:"space-between"}}><Label bold>{title}</Label><Button compact tone="soft" icon="calendar" disabled={working} onPress={()=>setPublication(true)}>{publicationDateLabel(draft[k])}</Button></View>:k === "durationMinutes" ? (
                <Time key={k} title={title} value={draft[k]} set={set} />
              ) : (
                <Field
                  key={k}
                  title={title}
                  value={draft[k]}
                  set={set}
                  numeric={k === "pages"}
                  maxLength={k === "pages" ? 6 : 500}
                  editable={!working}
                />
              );
            })}
          {book && !!Object.keys(saved).length && (
            <Button
              tone="soft"
              disabled={working}
              onPress={() => edit({ ...book })}
            >
              Restore Owner Values
            </Button>
          )}
        </Card>
      </Body>
    </>
  );
}
