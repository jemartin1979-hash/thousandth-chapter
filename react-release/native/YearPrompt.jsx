import React from "react";
import { View, Alert } from "react-native";
import { useApp, Button, Card, Label, wrap } from "./ui";
import { decideYear, reportPages, preserve } from "./model";
export function YearPrompt() {
  const { yearReview: snap, save, busy } = useApp();
  if (!snap) return null;
  const choose = (state) => save((d) => decideYear(d, snap.year, state));
  return (
    <Card title={"Preserve Your " + snap.year + " Year In Books?"}>
      <Label>
        You completed {snap.rows.length} books and read{" "}
        {reportPages(snap.rows).toLocaleString()} pages in {snap.year}.
      </Label>
      <Label>
        Preserve this report so later edits or deletions won’t change your
        statistics. You can unlock it in My Goals.
      </Label>
      <View style={wrap}>
        <Button disabled={busy} tone="save" onPress={() => choose("locked")}>
          Preserve My Statistics
        </Button>
        <Button disabled={busy} tone="soft" onPress={() => choose("later")}>
          Remind Me Later
        </Button>
        <Button disabled={busy} tone="soft" onPress={() => choose("editable")}>
          Keep Editable
        </Button>
      </View>
    </Card>
  );
}

export function YearControls({ year: y, archive: a }) {
  const { yearReview, save } = useApp();
  if (yearReview?.year === y || y >= new Date().getFullYear()) return null;
  const change = (state, replace = false) =>
    save((d) => preserve(d, y, state, replace));
  const ask = (title, fn) =>
    Alert.alert(title, undefined, [
      { text: "Cancel" },
      { text: "Continue", onPress: fn },
    ]);
  return (
    <View style={wrap}>
      {a.state === "locked" ? (
        <Button
          onPress={() =>
            ask("Show live reading history for " + y + "?", () =>
              change("unlocked"),
            )
          }
        >
          Unlock Year
        </Button>
      ) : a.state === "pending" ? (
        <>
          <Button onPress={() => change("locked")}>
            Preserve My Statistics
          </Button>
          <Button onPress={() => change("editable")}>Keep Editable</Button>
        </>
      ) : a.state === "unlocked" ? (
        <>
          <Button onPress={() => change("locked")}>Restore Saved Year</Button>
          <Button
            onPress={() =>
              ask("Replace the preserved report?", () => change("locked", true))
            }
          >
            Update And Lock
          </Button>
        </>
      ) : (
        <Button onPress={() => change("locked", true)}>
          Preserve My Statistics
        </Button>
      )}
    </View>
  );
}
