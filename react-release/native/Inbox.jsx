import React, { useState, useEffect, useRef } from "react";
import { View } from "react-native";
import { useApp, Button, Body, Label, Card, wrap } from "./ui";
import { historyFor, destination } from "./notices";
import { inboxLabel } from "./noticeRules";
import { readConnection } from "./sharing";
import { isBetaOwner } from "./owner";
export function Inbox({popup=false,close}={}) {
  const { account, data, open, save, busy } = useApp();
  const [confirm, ask] = useState(false),
    [checking, wait] = useState(false),
    [message, report] = useState("");
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const uid = account.uid,
    rows = historyFor(data, uid);
  async function view(item) {
    if (checking || busy) return;
    wait(true);
    report("");
    try {
      let connections = [];
      if (
        item.data.connectionId &&
        ["bookAdded", "wishlistMatch"].includes(item.kind)
      ) {
        const response = await readConnection(account, { action: "list" });
        connections = response.connections;
      }
      if (!live.current) return;
      const target = destination(
        item.data,
        uid,
        data,
        isBetaOwner(account),
        connections,
      );
      if (!target) {
        report("This record is unavailable.");
        return;
      }
      if (
        !item.read &&
        !(await save((d) => {
          d.inbox = historyFor(d, uid).map((x) =>
            x.id === item.id ? { ...x, read: true } : x,
          );
        }))
      )
        return;
      if (live.current) {close?.();open(...target);}
    } catch {
      if (live.current)
        report("Could not confirm access. Reconnect and try again.");
    } finally {
      if (live.current) wait(false);
    }
  }
  const locked = busy || checking;
  const content = (
    <>
      <Card title={popup?undefined:"Notification History"}>
        <Label>
          {rows.filter((x) => !x.read).length + " unread · On this device"}
        </Label>
        {!!message && <Label>{message}</Label>}
        {confirm ? (
          <>
            <Label>Clear notification history on this device?</Label>
            <View style={wrap}>
              <Button
                tone="danger"
                disabled={locked}
                onPress={async () => {
                  if (
                    await save((d) => {
                      d.inbox = [];
                    })
                  )
                    ask(false);
                }}
              >
                Confirm Clear
              </Button>
              <Button onPress={() => ask(false)}>Cancel</Button>
            </View>
          </>
        ) : (
          <View style={wrap}>
            <Button
              disabled={locked || !rows.some((x) => !x.read)}
              onPress={() =>
                save((d) => {
                  d.inbox = historyFor(d, uid).map((x) => ({
                    ...x,
                    read: true,
                  }));
                })
              }
            >
              Mark All As Read
            </Button>
            <Button
              disabled={locked || !rows.length}
              tone="danger"
              onPress={() => ask(true)}
            >
              Clear History
            </Button>
          </View>
        )}
        {!rows.length && (
          <Label>No notifications received on this device.</Label>
        )}
      </Card>
      {rows.map((x) => (
        <Card
          key={x.id}
          title={
            (x.read ? "" : "● ") +
            (x.kind === "sharingChanged"
              ? "Sharing Changed"
              : inboxLabel(x.kind))
          }
        >
          <Label>{new Date(x.at).toLocaleString()}</Label>
          <Label>{x.body}</Label>
          <Button disabled={locked || confirm} onPress={() => view(x)}>
            Open Record
          </Button>
        </Card>
      ))}
    </>
  );
  return popup?content:<Body>{content}</Body>;
}
