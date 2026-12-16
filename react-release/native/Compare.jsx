import {userError} from "../port/userError";
import React, { useState, useRef, useEffect } from "react";
import { Alert, AppState, View } from "react-native";
import { useApp, Label, Button, Choices, wrap } from "./ui";
export function Compare() {
  const { repo, data } = useApp(),
    active = useRef(null),
    live = useRef(false);
  const [progress, report] = useState(""),
    [result, show] = useState(null),
    [filter, select] = useState("All"),
    [limit, more] = useState(15);
  function stop() {
    active.current?.abort();
    active.current = null;
    report("");
  }
  useEffect(() => {
    live.current = true;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") stop();
    });
    return () => {
      live.current = false;
      active.current?.abort();
      active.current = null;
      subscription.remove();
    };
  }, [repo]);
  if (!repo?.compareCloud) return null;
  async function check() {
    if (!live.current || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    show(null);
    select("All");
    more(15);
    report("Checking library…");
    try {
      const summary = await repo.compareCloud(
        data.revision,
        controller.signal,
        (msg) => {
          if (active.current === controller) report(msg);
        },
      );
      if (active.current === controller)
        show({ ...summary, revision: data.revision });
    } catch (e) {
      if (active.current === controller)
        Alert.alert("Comparison Incomplete", userError(e));
    } finally {
      if (active.current === controller) stop();
    }
  }
  function begin() {
    Alert.alert(
      "Compare With Cloud Library?",
      "This reads your entire cloud library, preferences, notifications and saved reading years once. It uses data and database reads. Nothing will be uploaded or replaced.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Compare", onPress: check },
      ],
    );
  }
  const visible =
    result?.changes.filter((c) => filter === "All" || filter === c.kind) || [];
  return (
    <>
      {progress ? (
        <>
          <Label>{progress}</Label>
          <Button onPress={stop}>Cancel Comparison</Button>
        </>
      ) : (
        <Button onPress={begin}>Compare With Cloud Library</Button>
      )}
      {result &&
        (result.revision !== data.revision ? (
          <Label>
            Your local copy has changed. Compare again for current results.
          </Label>
        ) : (
          <>
            {["cloud", "local"].map((k) => (
              <Label key={k}>
                {k === "cloud" ? "Cloud" : "Device"} · {result[k].books} books ·{" "}
                {result[k].readings} reading sessions · {result[k].years} saved
                years
              </Label>
            ))}
            <Label>
              {result.matched} identical books · {result.changes.length}{" "}
              differences
            </Label>
            <Label>
              Library settings {result.settings ? "match" : "differ"} · Saved
              years {result.years ? "match" : "differ"} · Alert preferences{" "}
              {result.alerts ? "match" : "differ"}
            </Label>
            {!!result.changes.length && (
              <>
                <Label>
                  Local edits and newer cloud changes can both cause
                  differences.
                </Label>
                <Choices
                  options={["All", "Cloud only", "Device only", "Different"]}
                  value={filter}
                  set={(v) => {
                    select(v);
                    more(15);
                  }}
                />
                <Label>{visible.length} books</Label>
                {visible.slice(0, limit).map((c, i) => (
                  <View key={i}>
                    <Label bold>{c.title || "Untitled"}</Label>
                    <Label>
                      {c.kind}
                      {c.fields ? " · " + c.fields.join(", ") : ""}
                    </Label>
                  </View>
                ))}
                {visible.length > limit && (
                  <Button onPress={() => more(limit + 15)}>Show More</Button>
                )}
              </>
            )}
            <Button tone="soft" onPress={() => show(null)}>
              Close Comparison
            </Button>
          </>
        ))}
    </>
  );
}
