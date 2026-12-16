import {userError} from "../port/userError";
import {ContributionButton} from "./Contributor";
import React, { useState, useEffect, useRef } from "react";
import { View, Alert, AppState } from "react-native";
import { useApp, Label, Button, wrap } from "./ui";
import { matchesFor, checkShared, applyShared } from "./sharedLists";
import { loanClosed } from "./rules";

export function SharedActions({ book, context, expire }) {
  const { account, data, busy, save, loanDelivery,inventorySearch } = useApp();
  const [choice, choose] = useState(null),
    [pending, wait] = useState(false),[requested,setRequested]=useState(false);
  const lock = useRef(null),
    live = useRef(false);
  useEffect(() => {
    live.current = true;
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") lock.current?.abort();
    });
    return () => {
      live.current = false;
      lock.current?.abort();
      sub.remove();
    };
  }, [book, account]);
  const { copies, wish } = matchesFor(data.books, book);
  const target =
    copies.length === 1 ? copies[0] : copies.find((x) => x.id === choice);
  async function act(action) {
    if (
      !live.current ||
      lock.current ||
      busy ||
      AppState.currentState !== "active"
    )
      return;
    const ctl = (lock.current = new AbortController());
    wait(true);
    try {
      const current = await checkShared(
        account,
        data,
        context,
        book,
        action,
        ctl.signal,
      );
      if (!ctl.signal.aborted && AppState.currentState === "active"){
        if(action==="borrow"&&loanDelivery){
          await loanDelivery.request(context,current);
          if(live.current){setRequested(true);inventorySearch?.clear?.();Alert.alert("Borrow request sent","The lender must approve before arranging pickup.")}
        }else await save((d) => applyShared(d, context, current, action, target?.id));
      }
    } catch (e) {
      if (!ctl.signal.aborted) {if(loanDelivery)Alert.alert("Unable to confirm request",userError(e));else expire();}
    } finally {
      lock.current = null;
      if (live.current) wait(false);
    }
  }
  const unavailable =
    requested||book.loanAvailability !== "available" ||
    data.privateLoans?.some(
      (x) =>
        x.connectionId === context.id &&
        x.bookId === book.loanBookId &&
        !loanClosed(x.status),
    );
  return (
    <>
      <ContributionButton book={book} context={context}/>
      {wish && (
        <Label>
          Wishlist match ·{" "}
          {wish === "edition"
            ? "exact ISBN"
            : "title and author (edition may differ)"}
        </Label>
      )}
      {!context.kind &&
        !!book.loanBookId &&
        context.collections.includes("owned") &&
        (unavailable ? (
          <Label>Copy reserved or on loan</Label>
        ) : (
          <Button
            disabled={busy || pending}
            onPress={() =>
              Alert.alert(
                "Request to Borrow",
                book.title + (loanDelivery?"\nThe lender must approve your request.":"\nThis review request stays on your device."),
                [
                  { text: "Cancel", style: "cancel" },
                  { text: "Request", onPress: () => act("borrow") },
                ],
              )
            }
          >
            Request to Borrow
          </Button>
        ))}
      {copies.length === 1 && <Label>In My Library · {target.title}</Label>}
      {copies.length > 1 && (
        <>
          <Label>Choose your copy</Label>
          {copies.map((x, i) => (
            <Button key={x.id} disabled={pending} onPress={() => choose(x.id)}>
              {[
                choice === x.id ? "✓ Copy " + (i + 1) : "Copy " + (i + 1),
                x.format,
                x.shelf,
                x.isbn,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Button>
          ))}
        </>
      )}
      <View style={wrap}>
        {["wishlist", "tbr"].map((k) => (
          <Button
            key={k}
            disabled={
              pending || busy || !!target?.[k] || !!(copies.length && !target)
            }
            onPress={() => act(k)}
          >
            {(target?.[k] ? "Already on " : "Add to ") +
              (k === "wishlist" ? "Wishlist" : "TBR")}
          </Button>
        ))}
      </View>
      {pending && <Label>Checking access…</Label>}
    </>
  );
}
