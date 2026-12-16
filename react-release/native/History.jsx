import {userError} from "../port/userError";
import React, { useState } from "react";
import { View, Alert } from "react-native";
import { DateSelection } from "./DateSelection";
import { today } from "./model";
import { Button, Card, Label, wrap, useApp } from "./ui";

export function sessionPatch(book, index, dates, now = today()) {
  const readings = [...(book.readings || [])];
  if (index >= readings.length)
    throw Error("Reopen this book to review its latest history.");
  if (!dates) {
    if (index < 0) throw Error("Select a reading session.");
    readings.splice(index, 1);
    return { readings };
  }
  const { started, finished } = dates;
  if (index < 0 && !started && !finished) throw Error("Enter a start or finish date.");
  for (const d of [started, finished])
    if (
      d &&
      (!/^\d{4}-\d\d-\d\d$/.test(d) ||
        !Number.isFinite(Date.parse(d)) ||
        new Date(d).toISOString().slice(0, 10) !== d ||
        d > now)
    )
      throw Error("Choose a valid date on or before today.");
  if (started && finished && started > finished)
    throw Error("Finish must be on or after the start.");
  if (index < 0) {
    if (readings.some((r) => r.started === started && r.finished === finished))
      throw Error(
        "This reading session is already recorded. Use Edit Dates to correct it.",
      );
    readings.push({
      id: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2),
      started,
      finished,
      note: "",
    });
  } else readings[index] = { ...readings[index], started, finished };
  return {
    readings,
    status: finished || book.status === "Finished" ? "Finished" : started ? "Reading" : book.status,
    ...(finished ? { tbr: false } : {}),
  };
}
export function applyHistory(data, book, patch) {
  const current = data.books.find((x) => x.id === book.id);
  if (
    !current ||
    JSON.stringify(current.readings || []) !==
      JSON.stringify(book.readings || [])
  )
    throw Error("Reading history changed. Reopen this book before editing.");
  Object.assign(current, patch);
}
export function History({ book, existing, onApply, draft, setDraft }) {
  const { save, busy } = useApp();
  const [picker, pick] = useState("");
  const rows = book.readings || [];
  async function commit(i, dates) {
    try {
      const patch = sessionPatch(book, i, dates);
      if (existing && !(await save((d) => applyHistory(d, book, patch))))
        return;
      onApply(patch);
      setDraft(null);
    } catch (e) {
      Alert.alert("Reading History", userError(e));
    }
  }
  return (
    <Card compact gap={5} title="Reading History">
      {!rows.length && <Label>No reading sessions recorded.</Label>}
      {rows.map((r, i) => (
        <View key={r.id || i} style={{gap:3}}>
          <Label bold style={{fontSize:13}}>
            {r.started || "Unknown start"} →{" "}
            {r.finished || (r.abandoned ? "Did Not Finish" : "In progress")}
          </Label>
          {!!r.note && <Label style={{fontSize:13}}>{r.note}</Label>}
          {!draft && (
            <View style={wrap}>
              <Button compact
                small tone="soft"
                disabled={busy}
                onPress={() =>
                  setDraft({
                    index: i,
                    started: r.started || "",
                    finished: r.finished || "",
                  })
                }
              >
                Edit Dates
              </Button>
              <Button compact
                small tone="mutedDanger"
                disabled={busy}
                onPress={() =>
                  Alert.alert(
                    "Remove Reading Session",
                    "Are you sure you want to remove this reading session?",
                    [
                      { text: "Cancel" },
                      {
                        text: "Remove",
                        style: "destructive",
                        onPress: () => commit(i, null),
                      },
                    ],
                  )
                }
              >
                Remove
              </Button>
            </View>
          )}
        </View>
      ))}
      {!draft ? (
        <Button compact
          disabled={busy}
          onPress={() => setDraft({ index: -1, started: "", finished: "" })}
        >
          Add Reading Session
        </Button>
      ) : (
        <>
          {["started", "finished"].map((k) => (
            <View key={k} style={wrap}>
              <Button compact disabled={busy} onPress={() => pick(k)}>
                {(k === "started" ? "Started · " : "Finished · ") +
                  (draft[k] || "Choose Date")}
              </Button>
              {!!draft[k] && (
                <Button compact small onPress={() => setDraft({ ...draft, [k]: "" })}>
                  Clear
                </Button>
              )}
            </View>
          ))}
          {!!picker && (
            <DateSelection
              key={picker}
              maximumDate={new Date()}
              value={
                draft[picker]
                  ? new Date(draft[picker] + "T12:00:00")
                  : new Date()
              }
              onChange={(event, value) => {
                pick("");
                if (value && event.type !== "dismissed")
                  setDraft({ ...draft, [picker]: today(value) });
              }}
            />
          )}
          <Label style={{fontSize:13}}>
            {existing
              ? "Saving dates updates this reading session."
              : "Save the new book to keep this session."}
          </Label>
          <View style={wrap}>
            <Button compact
              disabled={busy}
              tone="save"
              onPress={() => commit(draft.index, draft)}
            >
              Save Dates
            </Button>
            <Button compact
              disabled={busy}
              onPress={() => {
                pick("");
                setDraft(null);
              }}
            >
              Cancel
            </Button>
          </View>
        </>
      )}
    </Card>
  );
}
