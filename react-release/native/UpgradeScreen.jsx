import {userError} from "../port/userError";
import React, { useEffect, useState, useRef } from "react";
import { Body, Card, Label, Button, Toggle, useApp } from "./ui";
import { review, applyReview } from "./upgrade";
import {betaCandidate} from "./releaseChannel";
export function FreeOffer() {
  const { repo, data, open } = useApp();
  const [status, set] = useState(""),
    [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    if (repo.freeSource)
      repo
        .freeSource()
        .then((s) => {
          if (active) set(s && s.token !== data.reviewedFree ? "ready" : "");
        })
        .catch(() => {
          if (active) set("error");
        });
    return () => {
      active = false;
    };
  }, [repo, data.reviewedFree, attempt]);
  if (!status) return null;
  return (
    <Card title="Free Library On This Device">
      {status === "error" ? (
        <>
          <Label>
            Unable to read your Free library. Your original books are still on
            this device.
          </Label>
          <Button onPress={() => retry(attempt + 1)}>Retry</Button>
        </>
      ) : (
        <Button onPress={() => open("Review Free Library")}>
          Review Books
        </Button>
      )}
    </Card>
  );
}
export function ReviewFree() {
  const { repo, data, save, busy, back } = useApp();
  const [preview, set] = useState(null),
    [error, fail] = useState(""),
    [selected, choose] = useState(new Set()),
    [prefs, include] = useState(true),
    [checking, wait] = useState(false),
    [confirm, ask] = useState(false);
  const live = useRef(false);
  useEffect(() => {
    live.current = true;
    let cancelled = false;
    repo
      .freeSource()
      .then((source) => {
        if (cancelled) return;
        const p = review(source, data);
        if (!p) throw Error("No Free library awaiting review.");
        choose(new Set(p.rows.filter((r) => r.selected).map((r) => r.next.id)));
        set(p);
      })
      .catch((e) => {
        if (!cancelled) fail(userError(e));
      });
    return () => {
      live.current = false;
      cancelled = true;
    };
  }, [repo]);
  async function apply() {
    if (checking || busy) return;
    wait(true);
    try {
      const current = await repo.freeSource();
      if (!live.current) return;
      const ok = await save((d) =>
        applyReview(d, preview, current, data.revision, selected, prefs),
      );
      if (ok && live.current) back(true);
    } catch (e) {
      if (live.current) fail(userError(e));
    } finally {
      if (live.current) wait(false);
    }
  }
  return (
    <Body>
      <Card title="Free Library On This Device">
        <Label>
          {betaCandidate?"Choose which previous device books to copy into your cloud library. The original device records remain available.":"Choose which books to copy to your private Premium library. Your originals stay on this device. No changes will be sent to the cloud."}
        </Label>
        {error ? (
          <Label>{error}</Label>
        ) : !preview ? (
          <Label>Checking books…</Label>
        ) : confirm ? (
          <>
            <Label>
              Apply {selected.size} selected book changes
              {prefs ? " and add new library settings" : ""}? Unselected books
              will stay on this device.
            </Label>
            <Button disabled={checking || busy} onPress={apply}>
              Confirm Changes
            </Button>
            <Button
              disabled={checking || busy}
              tone="soft"
              onPress={() => ask(false)}
            >
              Cancel
            </Button>
          </>
        ) : (
          <>
            {preview.rows.length === 0 && (
              <Label>All matching books are already in Premium.</Label>
            )}
            {preview.rows.map(({ next, label }) => (
              <Toggle
                key={next.id}
                title={
                  (next.title || "Untitled") +
                  "\n" +
                  (betaCandidate?label:label.replace("cloud", "local Premium"))
                }
                on={selected.has(next.id)}
                set={(on) =>
                  choose((prev) => {
                    const ids = new Set(prev);
                    if (on) ids.add(next.id);
                    else ids.delete(next.id);
                    return ids;
                  })
                }
              />
            ))}
            <Toggle
              title="Copy new collections, shelf names and reading goals"
              on={prefs}
              set={include}
            />
            <Button disabled={checking || busy} onPress={() => ask(true)}>
              Apply
            </Button>
          </>
        )}
        <Button disabled={checking || busy} tone="soft" onPress={() => back()}>
          Close
        </Button>
      </Card>
    </Body>
  );
}
