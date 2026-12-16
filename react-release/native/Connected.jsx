import {userError} from "../port/userError";
import {StatusBadge} from "./Symbols";
import {SectionSelector,SectionDropdown,sectionOptionStyle} from "./SectionNavigation";
import {discoveryCopy,hasBookCover} from "./rules";
import { loanPage, mergeLoanPage } from "./loanPages";
import { SharedActions } from "./SharedActions";
import {ScanSearchField} from "./ui";
import React, { useEffect, useState } from "react";
import { View, Pressable } from "react-native";
import { Label, Toggle, Button, Field, Card, useApp } from "./ui";
export { Alerts, Feedback } from "./Preferences";
export { Connections } from "./Permissions";
import { Alert } from "react-native";
import DatePicker from "@react-native-community/datetimepicker";
import { today } from "./model";
import { questions } from "./connectionOptions";
import { readConnection, connectionLease, invalidateConnections, loanPreview, recordLoan } from "./sharing";
import { loanClosed, loanActions, loanStatusLabels } from "./rules";
import { Body, Cover, wrap, row,fill,useBackOverlay } from "./ui";
import { AppState } from "react-native";
export function Shared() {
  const { route, data, save, account, back,open } = useApp();
  const [books, set] = useState([]),
    [error, fail] = useState(""),
    [q, search] = useState(""),
    [next, cursor] = useState(null),
    [busy, wait] = useState(false);
  const version = React.useRef(0),
    activeRead = React.useRef(null),
    pages = React.useRef(new Set());
  async function refresh(start = null) {
    activeRead.current?.abort();
    const ctl = new AbortController();
    activeRead.current = ctl;
    if (!start) pages.current.clear();
    const v = ++version.current;
    wait(true);
    try {
      const result = await readConnection(
        account,
        {
          action: "view",
          id: route.id,
          cursor: start,
        },
        ctl.signal,
      );
      if (version.current !== v) return;
      const expected = route.collections
        .filter((x) => ["owned", "tbr", "wishlist"].includes(x))
        .sort();
      if (
        !Array.isArray(result.books) ||
        !Array.isArray(result.collections) ||
        JSON.stringify([...result.collections].sort()) !==
          JSON.stringify(expected)
      )
        throw Error("Sharing permissions changed.");
      pages.current.add(start);
      if (
        result.nextCursor &&
        (typeof result.nextCursor !== "string" ||
          pages.current.has(result.nextCursor))
      )
        throw Error("Shared library page repeated. Refresh to retry.");
      const page = result.books.map((b, index) => ({
        ...b,
        pageCursor: start,
        rowKey: v + "-" + index,
      }));
      set((old) => (start ? [...old, ...page] : page));
      cursor(result.nextCursor || null);
      fail("");
    } catch (e) {
      if (version.current === v) {
        set([]);
        cursor(null);
        fail(userError(e));
      }
    } finally {
      if (version.current === v) wait(false);
    }
  }
  useEffect(() => {
    refresh();
    const timer = setTimeout(() => {
      version.current++;
      activeRead.current?.abort();
      set([]);
      cursor(null);
      wait(false);
      fail("Refresh to confirm access again.");
    }, Math.max(0,(connectionLease(account,true)>Date.now()?connectionLease(account,true):Date.now()+90000)-Date.now()));
    const sub = AppState.addEventListener("change", (v) => {
      if (v !== "active") {
        version.current++;
        activeRead.current?.abort();
        set([]);
        cursor(null);
        wait(false);
        fail("Refresh to confirm access again.");
      }
    });
    return () => {
      version.current++;
      activeRead.current?.abort();
      clearTimeout(timer);
      sub.remove();
    };
  }, [route.id, route.renew]);
  const { remember } = useApp();
  const target =
    route.noticeBook &&
    books.find(
      (b) =>
        b.sharedRecordId === route.noticeBook ||
        b.loanBookId === route.noticeBook,
    );
  return (
    <Body>
      <Card title={route.libraryName}>
        {route.noticeBook && (
          <>
            <Label>
              {target
                ? "Book from notification"
                : next
                  ? "Book not on this page. Select Show More."
                  : busy
                    ? "Checking shared books…"
                    : "Book unavailable or no longer shared."}
            </Label>
            <Button onPress={() => remember({ noticeBook: null })}>
              Show All Shared Books
            </Button>
          </>
        )}
        <ScanSearchField title="Search Shared Books" value={q} set={search} />
        {!!error && (
          <>
            <Label>{error}</Label>
            <Button onPress={() => {invalidateConnections(account);remember({ renew: Date.now() })}}>
              Refresh
            </Button>
          </>
        )}
      </Card>
      {(route.noticeBook ? (target ? [target] : []) : books)
        .filter((b) =>
          [b.title, b.author, b.isbn]
            .join(" ")
            .toLowerCase()
            .includes(q.toLowerCase()),
        )
        .map((b, i) => {
          return (
            <Card key={b.rowKey}>
              <Pressable onPress={()=>open("Book Details",{shared:true,snapshot:{...discoveryCopy(b,"tbr","",""),tbr:!!b.tbr,owned:!!b.owned,sourceName:route.libraryName}})}>
              <Label big>{b.title}</Label>
              <Cover book={b} />
              <Label>{b.author}</Label>
              <Label>{b.isbn}</Label></Pressable>
              <SharedActions
                book={b}
                context={{
                  id: route.id,
                  role:route.role,
                  collections: route.collections,
                  libraryName: route.libraryName,
                  cursor: b.pageCursor,
                }}
                expire={() => {
                  version.current++;
                  activeRead.current?.abort();
                  set([]);
                  cursor(null);
                  wait(false);
                  fail("Refresh to confirm access and availability.");
                }}
              />
            </Card>
          );
        })}
      {next && (
        <Button disabled={busy} onPress={() => refresh(next)}>
          Show More
        </Button>
      )}
      {busy && <Label>Opening library…</Label>}
    </Body>
  );
}
export function Loans() {
  const { account, data, save, open, route, remember, inventorySearch, t, back, stackDepth,loanDelivery } = useApp();
  const [menu,showMenu]=useState(false);
  useBackOverlay(menu,()=>showMenu(false));
  const [day, setDay] = useState(() => today());
  useEffect(() => {
    let timer;
    function sync() {
      clearTimeout(timer);
      const now = new Date();
      setDay(today(now));
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      timer = setTimeout(sync, midnight.getTime() - now.getTime() + 100);
    }
    sync();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") sync();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, []);
  function resetDate(key) {
    pick("");
    type((old) => {
      const next = { ...old };
      delete next[key];
      return next;
    });
  }
  const requested = route.direction || "borrowing";
  const [page, setPage] = useState(null),
    [filter, scope] = useState("all"),
    [message, info] = useState(""),
    [due, type] = useState({}),
    [picker, pick] = useState(""),
    [retry, refresh] = useState(0);
  const pending = React.useRef(null);
  const current =
    page?.requested === requested && page?.target === route.loanId
      ? page
      : null;
  const direction = current?.direction || requested;
  const after = current?.next;
  async function load(cursor) {
    if (pending.current) return;
    const ctrl = (pending.current = new AbortController());
    info("Loading loans…");
    try {
      const result = await loanPage(
        account,
        requested,
        cursor ? null : route.loanId,
        cursor,
        ctrl.signal,
      );
      if (ctrl.signal.aborted) return;
      const seen = new Set(cursor ? current.seen : []);
      if (cursor) seen.add(cursor);
      const loans = mergeLoanPage(cursor ? current.loans : [], result, seen);
      setPage({ ...result, loans, seen, requested, target: route.loanId });
      info("");
    } catch (e) {
      if (!ctrl.signal.aborted) info(userError(e));
    } finally {
      if (pending.current === ctrl) pending.current = null;
    }
  }
  useEffect(() => {
    setPage(null);
    type({});
    pick("");
    load("");
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [requested, route.loanId, retry, account?.uid]);
  const rows = [
    ...(!loanDelivery&&direction === "borrowing" &&
    !current?.focused &&
    (!route.loanId || current)
      ? data.privateLoans || []
      : []),
    ...(current?.loans || []),
  ]
    .map((original) => ({
      original,
      r: loanDelivery?original:loanPreview(original, direction, data, day),
    }))
    .filter(
      ({ r }) =>
        filter === "all" || loanClosed(r.status) === (filter === "history"),
    )
    .sort(
      (a, b) => Number(loanClosed(a.r.status)) - Number(loanClosed(b.r.status)),
    );
  return (
    <View style={fill}>
      <SectionSelector prefix="loans" parent="Borrowing & Lending" selected={direction==="lending"?"Lending":"Borrowing"} label="Loan section menu"
        expanded={menu} toggle={()=>showMenu(v=>!v)} back={stackDepth>1&&back?()=>back():null}/>
      <View testID="loans-body-bounds" style={{...fill,position:"relative",overflow:"hidden"}}>
      <View style={fill} importantForAccessibility={menu?"no-hide-descendants":"auto"} accessibilityElementsHidden={menu}>
    <Body compact>
      <View testID="loans-toolbar" style={{...row,justifyContent:"space-between",gap:4}}>
        <View style={{...row,gap:3,flex:1,minWidth:0}}>
          {["all","active","history"].map(v=><Button key={v} compact testID="loan-filter" selected={filter===v}
            tone={filter===v?"selected":"plain"} onPress={()=>scope(v)}>{v[0].toUpperCase()+v.slice(1)}</Button>)}
        </View>
        <Button compact tone="soft" icon="refresh" disabled={message==="Loading loans…"}
          onPress={()=>{invalidateConnections(account);type({});pick("");refresh(retry+1)}}>Refresh</Button>
      </View>
      {!loanDelivery&&<Label style={{fontSize:11}}>Review changes stay on this device. No requests or reminders are sent.</Label>}
      {(route.loanId||message||!rows.length)&&<View style={{gap:3}}>
        {route.loanId && (
          <View style={{alignItems:"flex-start"}}><Button compact tone="soft" icon="books" onPress={() => remember({ direction, loanId: null })}>
            Show All Loans
          </Button></View>
        )}
        {route.loanId && current && !current.focused && (
          <Label>
            Couldn’t open that notification. Showing your loan list.
          </Label>
        )}
        {!!message && <Label style={{fontSize:12}}>{message}</Label>}
        {!rows.length && !message && (
          <Label style={{fontSize:12}}>No matching loans on this page.</Label>
        )}
      </View>}
      {rows.map(({ original, r }) => {
        const key = direction + "-" + original.id;
        const date = due[key] ?? r.dueDate ?? "";
        const actions = loanActions(direction, r.status);
        return (
          <Card key={key} compact gap={5}>
            <View testID="loan-compact-card" style={{...row,alignItems:"flex-start",gap:7}}>
            <Cover width={56} book={loanCover(r,direction,data,inventorySearch)}/>
            <View style={{...fill,gap:2}}>
            <Label bold style={{fontSize:15,lineHeight:19}}>{r.book?.title || "Untitled Book"}</Label>
            {!![r.book?.author,r.book?.format].filter(Boolean).length&&<Label style={{fontSize:12,lineHeight:16}}>
              {[r.book?.author,r.book?.format].filter(Boolean).join(" · ")}
            </Label>}
            <Label style={{fontSize:11,lineHeight:15}}>{direction === "lending" ? "Borrower" : "Lender"} · {r.otherEmail}</Label>
            {(r.preview || r.local) && <Label bold style={{fontSize:10}}>Local draft</Label>}
            {["requestedAt", "handedOverAt", "returnedAt"].map((k, i) =>
              r[k] ? (
                <Label key={k} style={{fontSize:11}}>
                  {["Requested", "Handed over", "Returned"][i]}{" "}
                  {new Date(r[k]).toLocaleDateString()}
                </Label>
              ) : null,
            )}
            <StatusBadge status={(loanStatusLabels[r.status]||"Unknown status")+(r.overdue?" · Overdue":"")}
              tone={r.overdue||["cancelled","declined","expired"].includes(r.status)?"bad":["active","returned"].includes(r.status)?"good":"pending"}/>
            </View></View>
            {actions.some(
              ([k]) => k === "loanHandover" || k === "loanChangeDue",
            ) ? (
              <View style={{gap:4}}>
                <View style={{...row,justifyContent:"space-between"}}>
                <Label bold style={{...fill,fontSize:12}}>Return Date (optional)</Label>
                <View style={{...wrap,gap:4}}>
                  <Button compact tone="soft" icon="calendar" onPress={() => pick(key)}>
                    {date || "Choose Date"}
                  </Button>
                  {!!date && (
                    <Button compact tone="soft" icon="close" onPress={() => type({ ...due, [key]: "" })}>
                      Clear
                    </Button>
                  )}
                </View></View>
                {picker === key && (
                  <DatePicker
                    minimumDate={new Date()}
                    value={
                      date && date >= today()
                        ? new Date(date + "T12:00:00")
                        : new Date()
                    }
                    onChange={(event, v) => {
                      pick("");
                      if (v && event.type !== "dismissed")
                        type({ ...due, [key]: today(v) });
                    }}
                  />
                )}
              </View>
            ) : r.dueDate ? (
              <Label style={{fontSize:11}}>Return due {r.dueDate}</Label>
            ) : null}
            <View style={{...wrap,gap:4}}>
              {actions.map(([action, label]) => (
                <Button compact testID="loan-action"
                  tone={["loanCancel","loanDecline"].includes(action)?"mutedDanger":"save"}
                  icon={["loanCancel","loanDecline"].includes(action)?"close":action==="loanChangeDue"?"calendar":action==="loanReturnRequest"?"return":"check"}
                  key={action}
                  onPress={() =>
                    Alert.alert(
                      questions[action],
                      loanDelivery?"This updates the loan for both readers.":"Only the local review copy will change.",
                      [
                        { text: "Cancel" },
                        {
                          text: "Confirm",
                          onPress: async () => {
                            if(loanDelivery){
                              try{await loanDelivery.update(original,direction,action,date);resetDate(key);refresh(v=>v+1)}
                              catch(e){Alert.alert("Unable To Update Loan",userError(e))}
                              return;
                            }
                            if (
                              await save((d) =>
                                recordLoan(
                                  d,
                                  original,
                                  direction,
                                  action,
                                  date,
                                ),
                              )
                            )
                              resetDate(key);
                          },
                        },
                      ],
                    )
                  }
                >
                  {label}
                </Button>
              ))}
              {r.preview && (
                <Button
                  compact tone="soft" icon="undo"
                  onPress={async () => {
                    if (
                      await save((d) => {
                        delete d.loanDrafts[key];
                      })
                    )
                      resetDate(key);
                  }}
                >
                  Undo Local Changes
                </Button>
              )}
            </View>
          </Card>
        );
      })}
      {!!after && (
        <Button compact tone="soft" icon="chevron"
          disabled={message === "Loading loans…"}
          onPress={() => load(after)}
        >
          Show More
        </Button>
      )}
    </Body>
      </View>
      {menu&&<SectionDropdown prefix="loans" label="Loan section menu" close={()=>showMenu(false)} level="direction">
        {["borrowing","lending"].map(v=><Pressable testID="loans-submenu-option" key={v} accessibilityRole="button" accessibilityState={{selected:direction===v}} style={sectionOptionStyle(t,direction===v)}
          onPress={()=>{showMenu(false);if(v===direction)return;scope("all");remember({direction:v,loanId:null})}}>
          <Label bold={direction===v} style={{...fill,fontSize:14}}>{v==="lending"?"Lending":"Borrowing"}</Label>
          {direction===v&&<Label bold style={{fontSize:13}}>✓</Label>}
        </Pressable>)}
      </SectionDropdown>}
      </View>
    </View>
  );
}

export function loanCover(r,direction,data,inventory){
 const book=r.book||{};
 const id=r.bookId||book.id;
 const copy=direction==="lending"&&id?data.books?.find(b=>b.id===id):inventory?.loanCover?.(r.connectionId,id);
 if(hasBookCover(copy))return copy;
 if(hasBookCover(book))return book;
 const fallback={...book,cover:book.coverUrl||r.cover||r.coverUrl};
 if(hasBookCover(fallback))return fallback;
 const isbn=String(book.isbn||"").replace(/[ -]/g,"");
 if(isbn)return data.books?.find(b=>String(b.isbn||"").replace(/[ -]/g,"")===isbn&&hasBookCover(b))||book;
 const matches=data.books?.filter(b=>book.title&&book.author&&b.title===book.title&&b.author===book.author&&b.format===book.format&&hasBookCover(b));
 return matches?.length===1?matches[0]:book;
}
