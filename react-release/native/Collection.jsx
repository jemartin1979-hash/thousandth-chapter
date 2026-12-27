import {DateField} from "./DateSelection";
import {LookupNotice} from "./LookupNotice";
import {userError} from "../port/userError";
import {RankedSection} from "../port/RankChart";
import { chooseSets } from "./setLinks";
import { Offer } from "./Valuation";
import { fromRecords } from "./checklist";
import { seriesState, setProgress } from "./rules";
import {
  reviewLists,
  markCopies,
  metadataQueue,
  version,
  storeChecks,
  decideField,
  parts,
  currentText,
  dismissal,
} from "./reviews";
import React, { useState, useEffect, useRef } from "react";
import { View, Alert, AppState, Image, Linking,Pressable } from "react-native";
import { getDocumentAsync } from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import { shareAsync } from "expo-sharing";

import { shareRecord } from "./attachment";
import {
  Label,
  Button,
  Choices,
  Card,
  BookRow,
  Field,
  Body,
  useApp,
  wrap,row,fill,Cover,
} from "./ui";
import { media, normISBN, validISBN, cleanISBN } from "../port/core";
import { genreLabels, canValueCopy } from "./rules";
import { lookupPage } from "./search";
import * as C from "./records";
function Ranking({title,values}){
 const {t}=useApp();
 const rows=C.frequency(values),total=rows.reduce((s,r)=>s+r[1],0);
 const hues=["#986687","#477e73","#c59445","#756eb0","#b45d56","#567e9d","#a4a35a","#b47c48"];
 const ranked=rows.map(([name,count],i)=>({name,count,percent:Math.floor(100*count/total),color:hues[i%hues.length]}));
 return <Card gap={4}><RankedSection t={t} title={title} ranked={ranked}/></Card>;
}
export function Intelligence({embeddedMode}) {
  const { data, save, open, route, remember, busy,t } = useApp(),
    books = data.books;
  const requestedMode=embeddedMode||route.mode||"Insights";
  const mode=requestedMode==="Catalog Health"?"Insights":requestedMode;
  const Container = embeddedMode ? React.Fragment : Body;
  const select = (mode) => remember({ mode });
  const groups = mode === "Duplicates" ? reviewLists(data) : null;
  const choices = [
    "Insights",
    "Duplicates",
    "Series",
    "Bookshelves",
    "Valuation",
    "Notifications",
    "Offline Drafts",
  ];
  return (
    <Container>
      {!embeddedMode && <Choices options={choices} value={mode} set={select} />}
      {mode === "Insights" && (
        <>
          <Ranking
            title="Authors"
            values={books.flatMap((b) => C.authorEntries(b.author))}
          />
          <Ranking title="Genres" values={books.flatMap(genreLabels)} />
          <Ranking title="Formats" values={books.map((b) => b.format)} />
          <Ranking title="Publishers" values={books.map((b) => b.publisher)} />
        </>
      )}
      {mode === "Duplicates" && (
        <>
          <Label>
            Review each group before making changes. No books are deleted
            automatically.
          </Label>
          {[false, true].map((reviewed) => {
            const list = reviewed ? groups.reviewed : groups.pending;
            return (
              <View key={String(reviewed)} style={{ gap: 5 }}>
                <Label bold style={{fontSize:17}}>
                  {(reviewed ? "Reviewed Intentional Copies" : "Needs Review") +
                    " · " +
                    list.length}
                </Label>
                {!reviewed && !list.length && (
                  <Label>No unreviewed duplicate groups.</Label>
                )}
                {list.map((group, i) => (
                  <Card
                    gap={4} key={C.dupGroupId(group)}
                    title={
                      (reviewed ? "Reviewed Copies " : "Possible Match ") +
                      (i + 1) +
                      " · " +
                      group.length +
                      " Records"
                    }
                  >
                    {group.every(b=>b.title===group[0].title&&b.author===group[0].author&&b.cover===group[0].cover&&(b.isbn||b.asin)===(group[0].isbn||group[0].asin))?<>
                      <View style={{...row,gap:7}}><Cover book={group[0]} width={43}/><View style={{...fill,gap:2}}><Label bold style={{fontSize:15}}>{group[0].title}</Label><Label style={{fontSize:13}}>{group[0].author}</Label>{!!(group[0].isbn||group[0].asin)&&<Label style={{fontSize:11}}>{group[0].isbn?"ISBN":"ASIN"} · {group[0].isbn||group[0].asin}</Label>}</View></View>
                      {group.map((b,j)=><Pressable key={b.id} accessibilityRole="button" accessibilityLabel={"Open copy "+(j+1)} onPress={()=>open("Book Details",{id:b.id})} style={{...row,borderTopWidth:1,borderColor:t.line,minHeight:28,paddingVertical:3}}><Label bold style={{fontSize:12}}>Copy {j+1}</Label><Label style={{...fill,fontSize:12}}>{[b.format,b.edition,b.shelf].filter(Boolean).join(" · ")}</Label><Label>›</Label></Pressable>)}
                    </>:group.map(b=><View key={b.id}><BookRow small compact book={b}/><Label style={{fontSize:11,marginLeft:51}}>{[b.format,b.edition,b.isbn?"ISBN "+b.isbn:b.asin?"ASIN "+b.asin:"",b.shelf].filter(Boolean).join(" · ")}</Label></View>)}
                    <Button
                      small tone="soft" disabled={busy}
                      onPress={() =>
                        save((d) => markCopies(d, group, !reviewed))
                      }
                    >
                      {reviewed
                        ? "Reopen Review"
                        : "Mark As Intentional Copies"}
                    </Button>
                  </Card>
                ))}
              </View>
            );
          })}
        </>
      )}
      {mode === "Series" && (
        <>
          <Button small tone="soft" onPress={()=>open("Series / Boxed Set")}>Add Series / Boxed Set</Button>
          {seriesState(data.settings).map(s=>{
           const p=setProgress(s,books);
           return <Card key={s.id} gap={5}>
             <View style={row}><Label bold style={{...fill,fontSize:17}}>{s.name}</Label><Button small tone="soft" onPress={()=>open("Series / Boxed Set",{id:s.id})}>Edit Checklist</Button></View>
             <View style={row}><Label bold style={{...fill,fontSize:13}}>{p.held} of {p.total} Owned</Label><Label style={{fontSize:11}} color={p.complete?t.positive:t.ink}>{p.complete?"✓ Complete":s.contentsConfirmed?"Incomplete":"Contents Unconfirmed"}</Label></View>
             <View style={{height:5,borderRadius:4,backgroundColor:t.line}}><View style={{height:5,borderRadius:4,backgroundColor:t.positive,width:(p.total?100*p.held/p.total:0)+"%"}}/></View>
             {!!s.author&&<Label style={{fontSize:13}}>{s.author}</Label>}
             {!!s.isbn&&<Label style={{fontSize:11}}>Box ISBN · {s.isbn}</Label>}
             {s.members.map((m,i)=>{const b=books.find(x=>x.id===m.bookId),held=b?.owned&&!b.borrowed;return <View key={m.id||i} style={{backgroundColor:held?"transparent":"#e6a33b20",borderRadius:5,paddingHorizontal:3}}>
               {b?<BookRow book={b} small compact rating/>:<Label style={{fontSize:13,padding:4}}>{m.title}</Label>}
               {!held&&<Label style={{fontSize:11,paddingLeft:b?48:4,paddingBottom:3}}>Missing from owned collection</Label>}
             </View>})}
           </Card>
          })}
          {fromRecords(books,seriesState(data.settings)).map(g=>{
           const entries=g.members.map(m=>books.find(b=>b.id===m.bookId)).filter(Boolean);
           const volumes=[...new Set(entries.map(b=>Number(b.volume)).filter(n=>Number.isInteger(n)&&n>0))];
           const min=Math.min(...volumes),max=Math.max(...volumes);
           const gaps=volumes.length&&max-min<=100?Array.from({length:max-min+1},(_,i)=>min+i).filter(n=>!volumes.includes(n)):[];
           const dates=entries.map(b=>Date.parse(b.added||"")).filter(Number.isFinite).sort((a,b)=>a-b);
           const cluster=dates.length>=5&&dates.at(-1)-dates[0]<=86400000;
           return <Card key={g.kind+g.name} gap={5}>
            <View style={row}><Label bold style={{...fill,fontSize:17}}>{g.name}</Label><Button small tone="soft" onPress={()=>open("Series / Boxed Set",{seed:g})}>Create Checklist</Button></View>
            <Label style={{fontSize:12}}>{g.kind==="box"?"Boxed Set":"Series"} · {entries.filter(b=>b.owned&&!b.borrowed).length} Owned · {entries.length} Records</Label>
            {!!gaps.length&&<Label style={{fontSize:12}}>Unrecorded volume positions: {gaps.join(", ")} (not confirmed missing)</Label>}
            {cluster&&<Label style={{fontSize:12}}>Several books were added together. Check series assignments.</Label>}
            <Button small tone="soft" onPress={()=>open("Add",{text:g.name,mode:"title",startLookup:true,scan:false})}>Find Other Books In Series</Button>
            {entries.map(b=><View key={b.id} style={row}><View style={fill}><BookRow book={b} small compact rating/></View><Button small tone="soft" onPress={()=>open("Edit Book",{id:b.id})}>Edit</Button></View>)}
           </Card>
          })}
        </>
      )}
      {mode === "Bookshelves" && (
        <>
          <Button onPress={() => open("Organization", { kind: "shelves" })}>
            Virtual Bookshelf
          </Button>
          <Button onPress={() => open("Organization", { kind: "collections" })}>
            Custom Collections
          </Button>
          <Ranking title="Books Per Shelf" values={books.map((b) => b.shelf)} />
        </>
      )}
      {mode === "Valuation" && (
        <Button onPress={() => open("Manage", { section: "insurance" })}>
          Insurance Center
        </Button>
      )}
      {mode === "Notifications" && (
        <>
          <Button onPress={() => open("Notification History")}>History</Button>
          <Button onPress={() => open("Manage", { section: "account" })}>
            Notification Settings
          </Button>
        </>
      )}
      {mode === "Offline Drafts" && (
        <Button small tone="soft" onPress={()=>open("Manage",{section:"health",healthSection:"Offline Drafts"})}>Offline Book Drafts</Button>
      )}
    </Container>
  );
}
const norm = (s) =>
  String(s || "")
    .trim()
    .toLowerCase();
export function suggestions(b, results, dismissed = [], sources = {}) {
  const isbn = validISBN(cleanISBN(b.isbn || "")) ? normISBN(b.isbn) : "";
  const same = results.filter((x) =>
    isbn
      ? x.isbn && normISBN(x.isbn) === isbn
      : norm(b.title) === norm(x.title) && norm(b.author) === norm(x.author),
  );
  const keys = ["publisher", "published", "format", "edition"].filter((k) =>
    norm(b[k]),
  );
  const editions = isbn
    ? same
    : same.filter(
        (x) => keys.length >= 2 && keys.every((k) => norm(x[k]) === norm(b[k])),
      );
  const patch = {};
  for (const k of C.metadataReviewFields) {
    if (k === "pages" && media(b) === "audio") continue;
    const candidates = ["series", "volume", "boxedSet", "genre"].includes(k)
      ? same
      : editions;
    const usable = candidates.filter(
      (x) => ["string", "number"].includes(typeof x[k]) && norm(x[k]),
    );
    const values = new Map(usable.map((x) => [norm(x[k]), x[k]]));
    if (values.size !== 1) continue;
    const value = [...values.values()][0],
      current = currentText(b, k);
    if (
      k === "edition" &&
      /^(?:n\/?a|none|unknown|not (?:applicable|available|specified)|[-–—]+)$/i.test(
        String(value).trim(),
      )
    )
      continue;
    if (
      k === "pages" &&
      (!Number.isSafeInteger(Number(value)) || Number(value) <= 0)
    )
      continue;
    if (
      ["author", "genre"].includes(k)
        ? parts(current, value).length === parts(current).length
        : norm(current) === norm(value)
    )
      continue;
    if (dismissed.includes(dismissal(b, k, value))) continue;
    patch[k] = value;
    sources[k] = [
      ...new Set(usable.map((x) => x.reviewSource).filter(Boolean)),
    ].join(", ");
  }
  return patch;
}
const fieldNames = {
  author: "Author(s)",
  published: "Publication Date",
  pages: "Page Count",
  boxedSet: "Boxed Set",
};
export function Metadata() {
  const { data, account, save, busy: saving, guard, open } = useApp(),
    [busy, wait] = useState(false),
    [status, show] = useState(""),
    [decision, confirm] = useState(null),
    [later, selectLater] = useState(false),
    [limit, display] = useState(15),
    latest = useRef(save),
    mounted = useRef(true),
    active = useRef(null);
  latest.current = save;
  function stop() {
    active.current?.abort();
  }
  useEffect(() => {
    mounted.current = true;
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") stop();
    });
    return () => {
      mounted.current = false;
      stop();
      sub.remove();
    };
  }, []);
  const { todo, list } = React.useMemo(() => metadataQueue(data), [data]);
  const fields = list.flatMap(({ b, patch }) =>
    Object.entries(patch).map(([field, value]) => ({
      b,
      field,
      value,
      deferred: !!data.metadataReview[b.id].deferred?.includes(field),
    })),
  );
  const pending = fields.filter((x) => !x.deferred).length,
    visible = fields.filter((x) => x.deferred === later);
  async function scan() {
    if (active.current || saving) return;
    const run = new AbortController(),
      signal = run.signal;
    active.current = run;
    guard.current = stop;
    wait(true);
    let batch = [],
      failed = 0,
      n = 0,
      checked = 0;
    async function flush() {
      if (!batch.length) return;
      const rows = batch;
      if (!(await latest.current((d) => storeChecks(d, rows))))
        throw Error("Unable to save checks. Retry the remaining books.");
      checked += rows.length;
      batch = [];
    }
    try {
      for (const b of todo) {
        if (signal.aborted) break;
        show("Checking " + ++n + " of " + todo.length);
        const isbn = validISBN(cleanISBN(b.isbn || "")) ? b.isbn : "";
        if (!isbn && (!b.author || !b.title)) {
          failed++;
          continue;
        }
        try {
          const evidence = [],
            sources = {};
          const page = await lookupPage(
            account,
            isbn || b.title,
            isbn ? "isbn" : "title-author",
            b.author || "",
            { signal, evidence },
          );
          if (signal.aborted) break;
          const patch = suggestions(
            b,
            evidence,
            data.settings.metadataDismissals || [],
            sources,
          );
          if (page.failed.length && !Object.keys(patch).length) failed++;
          else batch.push({ b, patch, sources });
        } catch {
          if (!signal.aborted) failed++;
        }
        if (batch.length >= 10) await flush();
        if (!signal.aborted && n < todo.length)
          await new Promise((r) => setTimeout(r, 500));
      }
      if (!mounted.current) return;
      await flush();
      if (mounted.current)
        show(
          (signal.aborted ? "Stopped · " : "") +
            checked +
            " checked · " +
            failed +
            " unresolved",
        );
    } catch (e) {
      if (mounted.current) show(userError(e));
    } finally {
      active.current = null;
      if (guard.current === stop) guard.current = null;
      if (mounted.current) wait(false);
    }
  }
  async function decide(item, action) {
    const { b, field, value } = item;
    let choices;
    if (action === "accept" && ["series", "boxedSet"].includes(field)) {
      choices = await chooseSets(data, { ...b, [field]: value }, b, field);
      if (!choices || !mounted.current) return;
    }
    if (
      await save((d) => decideField(d, item, action, decision?.text, choices))
    ) {
      confirm(null);
      show(
        action === "accept" || action === "merge"
          ? "Changes Saved Successfully"
          : action === "dismiss"
            ? "Suggestion Removed"
            : "Suggestion Deferred",
      );
    }
  }
  const locked = busy || saving;
  return (
    <Body>
      <LookupNotice screen="metadata"/>
      <Card title="Book Metadata">
        <Label>{todo.length} books to check. Reviews are saved locally.</Label>
        <Label>{status}</Label>
        {busy ? (
          <Button onPress={stop}>Stop</Button>
        ) : (
          <Button
            disabled={!todo.length || saving || !!decision}
            onPress={scan}
          >
            Scan Metadata
          </Button>
        )}
        <View style={wrap}>
          {[false, true].map((flag) => (
            <Button
              key={String(flag)}
              tone={later === flag ? "save" : "soft"}
              onPress={() => {
                selectLater(flag);
                display(15);
                confirm(null);
              }}
            >
              {(flag ? "Deferred · " : "Pending · ") +
                (flag ? fields.length - pending : pending)}
            </Button>
          ))}
        </View>
      </Card>
      {visible.slice(0, limit).map((item) => {
        const { b, field, value } = item,
          key = JSON.stringify([b.id, field]),
          name = fieldNames[field] || field[0].toUpperCase() + field.slice(1);
        return (
          <Card title={b.title} key={key}>
            <Label>{b.author}</Label>
            <Label>
              {name} · {currentText(b, field) || "Empty"} → {String(value)}
            </Label>
            <Label>
              {validISBN(cleanISBN(b.isbn || ""))
                ? "Matching ISBN"
                : "Matching title and author · Verify the edition"}
            </Label>
            {!!data.metadataReview[b.id].sources?.[field] && (
              <Label>{data.metadataReview[b.id].sources[field]}</Label>
            )}
            {decision?.key === key ? (
              <>
                {decision.action === "merge" ? (
                  <Field
                    title={
                      field === "genre" ? "Combined Genres" : "Combined Authors"
                    }
                    value={decision.text}
                    set={(text) => confirm({ ...decision, text })}
                    multiline
                  />
                ) : (
                  <Label>
                    {decision.action === "accept"
                      ? "Save this change to your library?"
                      : "Remove this suggestion without changing the book?"}
                  </Label>
                )}
                {field === "format" &&
                  decision.action === "accept" &&
                  media(b) !== media({ ...b, format: value }) && (
                    <Label>
                      Changing format clears incompatible page or listening
                      progress.
                    </Label>
                  )}
                <View style={wrap}>
                  <Button
                    disabled={locked}
                    tone="save"
                    onPress={() => decide(item, decision.action)}
                  >
                    Confirm
                  </Button>
                  <Button
                    disabled={locked}
                    tone="soft"
                    onPress={() => confirm(null)}
                  >
                    Cancel
                  </Button>
                </View>
              </>
            ) : (
              <View style={wrap}>
                <Button
                  tone="save"
                  disabled={locked}
                  onPress={() => confirm({ key, action: "accept" })}
                >
                  Accept
                </Button>
                {["genre", "author"].includes(field) &&
                  !!currentText(b, field) && (
                    <Button
                      disabled={locked}
                      onPress={() =>
                        confirm({
                          key,
                          action: "merge",
                          text: parts(currentText(b, field), value).join(", "),
                        })
                      }
                    >
                      Merge
                    </Button>
                  )}
                <Button
                  tone="soft"
                  disabled={locked}
                  onPress={() => confirm({ key, action: "dismiss" })}
                >
                  Dismiss
                </Button>
                {!later && (
                  <Button
                    disabled={locked}
                    onPress={() => decide(item, "defer")}
                  >
                    Defer
                  </Button>
                )}
                <Button
                  disabled={locked}
                  onPress={() => open("Edit Book", { id: b.id })}
                >
                  Edit Book
                </Button>
              </View>
            )}
          </Card>
        );
      })}
      {visible.length > limit && (
        <Button onPress={() => display(limit + 15)}>Show More</Button>
      )}
    </Body>
  );
}
export async function exportPDF(books, name, active) {
  let file;
  try {
    if (books.some((b) => b.demo))
      throw Error(
        "Remove sample books before generating an insurance inventory.",
      );
    const { Asset } = require("expo-asset");
    const font = Asset.fromModule(
      require("@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf"),
    );
    await font.downloadAsync();
    if (!font.localUri || !active()) return;
    const { createInsurancePdf } = require("./insurancePdf");
    const bytes = await createInsurancePdf(
      C.insuranceReportData(
        books,
        name || "My Personal Library",
        new Date().toISOString(),
      ),
      await new File(font.localUri).bytes(),
    );
    if (!active()) return;
    file = new File(
      Paths.cache,
      "physical-library-insurance-" + Date.now() + ".pdf",
    );
    file.create();
    file.write(bytes);
    await shareAsync(file.uri, {
      mimeType: "application/pdf",
      UTI: "com.adobe.pdf",
    });
  } catch (e) {
    if (active()) Alert.alert("PDF Export Failed", userError(e));
  } finally {
    if (file?.exists) file.delete();
  }
}
export async function exportInsurance(books) {
  const file = new File(Paths.cache, "insurance-" + Date.now() + ".csv");
  try {
    file.create();
    file.write(C.insuranceCsv(books));
    await shareAsync(file.uri, { mimeType: "text/csv" });
  } catch (e) {
    Alert.alert("Export Failed", userError(e));
  } finally {
    if (file.exists) file.delete();
  }
}
export function Evidence({ book, change, item, edit, photo }) {
  const docs = C.insuranceDocuments(book);
  const [busy, wait] = useState(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const update = (patch) => edit({ ...item, ...patch });
  function commit(remove) {
    const next = docs.filter((x) => x.id !== item.id);
    if (!remove) next.push(item);
    try {
      C.validateInsuranceDocuments(next, book);
      change("insuranceDocuments", next);
      edit(null);
    } catch (e) {
      Alert.alert("Supporting Record", userError(e));
    }
  }
  async function attach() {
    wait(true);
    try {
      const result = await getDocumentAsync({
        type: [
          "image/jpeg",
          "image/png",
          "image/webp",
          "image/heic",
          "image/heif",
          "application/pdf",
        ],
        copyToCacheDirectory: true,
      });
      if (!active.current || result.canceled) return;
      const a = result.assets[0];
      const pdf = a.mimeType === "application/pdf" || /\.pdf$/i.test(a.name);
      if (a.size > (pdf ? 240000 : 22.5 * 1024 * 1024))
        throw Error("Choose a photo up to 22.5 MB or a PDF up to 240 KB.");
      if (!pdf) return photo({ source: a.uri, name: a.name });
      const attachment = {
        name: a.name.slice(0, 150),
        mime: "application/pdf",
        data: "data:application/pdf;base64," + (await new File(a.uri).base64()),
      };
      if (!active.current) return;
      if (!C.insuranceAttachmentValid(attachment))
        throw Error("Choose a valid PDF up to 240 KB.");
      edit((old) => (old && old.id === item.id ? { ...old, attachment } : old));
    } catch (e) {
      if (active.current) Alert.alert("Attachment Failed", userError(e));
    } finally {
      if (active.current) wait(false);
    }
  }
  return (
    <Card compact gap={5} title="Supporting Documents">
      {item ? (
        <>
          <Choices compact
            options={Object.keys(C.insuranceDocumentKinds)}
            value={item.kind}
            set={(kind) => update({ kind })}
          />
          {["title", "issuer", "date", "amount", "url", "notes"].map((k) => k==="date"?
            <DateField key={k} title="Date" idPrefix="insurance-document-date" value={item.date}
              apply={date=>update({date})} clear={()=>update({date:""})}/>:
            <Field compact key={k} {...(k==="amount"?{keyboardType:"decimal-pad"}:{})} title={k[0].toUpperCase()+k.slice(1)}
              value={item[k]} set={v=>update({[k]:v})}/>
          )}
          {item.attachment && (
            <>
              <Label>{item.attachment.name}</Label>
              {item.attachment.mime.startsWith("image/") && (
                <Image
                  source={{ uri: item.attachment.data }}
                  style={{ height: 120 }}
                  resizeMode="contain"
                />
              )}
              {item.attachment.mime.startsWith("image/") && (
                <Button compact
                  disabled={busy}
                  onPress={() =>
                    photo({
                      source: item.attachment.data,
                      name: item.attachment.name,
                    })
                  }
                >
                  Adjust Document Crop
                </Button>
              )}
              <Button compact
                disabled={busy}
                onPress={() => update({ attachment: null })}
              >
                Remove Attachment
              </Button>
            </>
          )}
          <View style={{...wrap,gap:4}}><Button compact tone="soft"
            disabled={busy}
            onPress={() => photo({ name: "document-photo.jpg" })}
          >
            Take Document Photo
          </Button>
          <Button compact tone="soft" disabled={busy} onPress={attach}>
            Attach Photo Or PDF
          </Button></View>
          <View style={wrap}>
            <Button compact tone="save" disabled={busy} onPress={() => commit(false)}>
              Apply
            </Button>
            <Button compact onPress={() => edit(null)}>Cancel</Button>
            {docs.some((d) => d.id === item.id) && (
              <Button compact
                tone="mutedDanger"
                disabled={busy}
                onPress={() =>
                  Alert.alert("Delete Supporting Record?", item.title, [
                    { text: "Cancel" },
                    {
                      text: "Delete",
                      style: "destructive",
                      onPress: () => commit(true),
                    },
                  ])
                }
              >
                Delete
              </Button>
            )}
          </View>
        </>
      ) : (
        <>
          {docs.map((d) => (
            <Button compact tone="soft" key={d.id} onPress={() => edit(d)}>
              {d.title}
            </Button>
          ))}
          <Button compact
            onPress={() =>
              edit({
                id: String(Date.now()),
                kind: "receipt",
                title: "",
                issuer: "",
                date: "",
                amount: "",
                url: "",
                notes: "",
              })
            }
          >
            Add Supporting Record
          </Button>
        </>
      )}
      {C.insuranceValuationHistory(book).map((h, i) => (
        <Label key={i}>
          {h.recordedAt?.slice(0, 10) || "Previous"} · Replacement{" "}
          {h.values.replacementValue ?? "—"}
        </Label>
      ))}
    </Card>
  );
}

export function SupportingRecords({ book }) {
  const [sharing, markSharing] = useState(false);
  const documents = C.insuranceDocuments(book),
    history = C.insuranceValuationHistory(book);
  const quote = C.replacementEvidence(book);
  if (!documents.length && !history.length && !quote) return null;
  return (
    <Card compact gap={5} title="Insurance Records">
      <Offer quote={quote} />
      {documents.map((d) => (
        <View key={d.id} style={{ gap: 3 }}>
          <Label bold>
            {C.insuranceDocumentKinds[d.kind]} · {d.title}
          </Label>
          <Label>
            {[
              d.issuer,
              d.date,
              d.amount !== "" && d.amount != null
                ? "$" + Number(d.amount).toFixed(2)
                : "",
              d.notes,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Label>
          {C.insuranceLink(d.url) && (
            <Button compact tone="soft"
              onPress={() =>
                Alert.alert("Open external link?", d.url, [
                  { text: "Cancel" },
                  {
                    text: "Open",
                    onPress: () =>
                      Linking.openURL(d.url).catch(() =>
                        Alert.alert("Unable to open this link."),
                      ),
                  },
                ])
              }
            >
              View Source
            </Button>
          )}
          {C.insuranceAttachmentValid(d.attachment) && (
            <>
              <Label>{d.attachment.name}</Label>
              {d.attachment.mime.startsWith("image/") && (
                <Image
                  source={{ uri: d.attachment.data }}
                  style={{ width: "100%", height: 120 }}
                  resizeMode="contain"
                />
              )}
              <Button compact tone="soft"
                disabled={sharing}
                onPress={async () => {
                  markSharing(true);
                  try {
                    await shareRecord(d.attachment);
                  } catch (e) {
                    Alert.alert("Cannot open record", userError(e));
                  } finally {
                    markSharing(false);
                  }
                }}
              >
                {d.attachment.mime === "application/pdf"
                  ? "Save or Share PDF"
                  : "Save or Share Photo"}
              </Button>
            </>
          )}
        </View>
      ))}
      {history.map((h, i) => (
        <View key={i}>
          <Label bold>{h.recordedAt?.slice(0, 10) || "Earlier Value"}</Label>
          {["replacementValue", "marketValue", "retailValue"].map((k, j) =>
            h.values[k] != null && h.values[k] !== "" ? (
              <Label key={k}>
                {["Replacement", "Market", "Retail"][j]} · $
                {Number(h.values[k]).toFixed(2)}
              </Label>
            ) : null,
          )}
          <Label>
            {[h.values.source, h.values.date, h.values.notes]
              .filter(Boolean)
              .join(" · ")}
          </Label>
        </View>
      ))}
    </Card>
  );
}
