import {userError} from "../port/userError";
import {ISBNField} from "./ISBNLine";
import React, { useState, useRef, useEffect } from "react";
import { View, AppState } from "react-native";
import { Body, Card, Label, Button, Field, BookRow, Choices, wrap, useApp } from "./ui";
import { copyFormats, candidates, stageCopy } from "./checklist";
import {checkedISBN} from "./model";
import {normISBN} from "../port/core";
import {lookupMemberISBN} from "./memberLookup";
import ISBNScanner from "../port/camera/ISBNScanner";
export function Member({
  member,
  books,
  members,
  accept,
  openBook,
  cancel,
  remove,
  original,
  scanning,
  scan,
  initialISBN="",
}) {
  const {account,t}=useApp();
  const [m, set] = useState(member),
    [error, fail] = useState(""),
    [format, choose] = useState("Hardcover"),
    [confirm, ask] = useState("");
  const [looking,setLooking]=useState(false),[results,setResults]=useState([]),[message,setMessage]=useState("");
  const pending=useRef(null);
  function stopLookup(){pending.current?.abort();pending.current=null;setLooking(false);}
  useEffect(()=>{
    if(initialISBN)void findISBN(initialISBN);
    const sub=AppState.addEventListener("change",state=>{if(state!=="active")stopLookup()});
    return ()=>{pending.current?.abort();pending.current=null;sub.remove()};
  },[]);
  const b = books.find((x) => x.id === m.bookId);
  const options = (m.title?.trim() || checkedISBN(m.isbn))
    ? candidates(
        m,
        books,
        members.filter((x) => x !== member),
      )
    : [];
  function change(key, value) {
    stopLookup();setResults([]);setMessage("");
    set(old=>({ ...old, [key]: value, bookId: undefined }));
    ask("");
    fail("");
  }
  function chooseResult(book,source){
    const isbn=normISBN(book.isbn);
    const found={...m,title:book.title,author:book.author||"",isbn,bookId:undefined};
    set(old=>normISBN(old.isbn||"")!==isbn?old:{...old,...found});
    if(source!=="library"&&openBook){openBook(found,book);return;}
    setResults([]);
    setMessage(source==="library"?"Found in your library. Choose the matching copy below.":source==="catalog"?"Found in the TTC Catalog.":"Found in online book databases.");
  }
  async function findISBN(isbn){
    stopLookup();setResults([]);setMessage("");fail("");ask("");
    if(!checkedISBN(isbn)){fail("Enter a valid individual ISBN.");return}
    set(old=>({...old,isbn,bookId:old.isbn===isbn?old.bookId:undefined}));
    const ctl=pending.current=new AbortController();setLooking(true);
    try{
      const found=await lookupMemberISBN(account,isbn,books,members.filter(x=>x!==member),ctl.signal);
      if(ctl.signal.aborted||pending.current!==ctl)return;
      if(found.alreadyLinked){setMessage("This ISBN is already linked to another book in this checklist.");return}
      if(!found.rows.length){setMessage(found.failed?"Some databases could not be reached. Try again or enter details manually.":"No exact book found. Enter details manually.");return}
      if(found.source==="library"||found.rows.length===1){chooseResult(found.rows[0],found.source);return}
      setResults(found.rows.map(book=>({book,source:found.source})));
      setMessage("Choose the correct edition.");
    }catch(e){if(!ctl.signal.aborted)fail(userError(e))}
    finally{if(pending.current===ctl){pending.current=null;setLooking(false)}}
  }
  function stage(kind) {
    try {
      if (!b && options.length)
        throw Error("Choose the matching library copy first.");
      const book = stageCopy(m, b, kind, format);
      accept({ ...m, bookId: book.id }, book);
    } catch (e) {
      ask("");
      fail(userError(e));
    }
  }
  if (scanning)
    return (
      <ISBNScanner accent={t.green}
        onClose={() => scan(false)}
        onScan={(isbn) => {
          scan(false);
          void findISBN(isbn);
        }}
      />
    );
  return (
    <Body
      actions={
        confirm === "owned" ? (
          <>
            <Button tone="save" onPress={() => stage("owned")}>
              Confirm Owned Copy
            </Button>
            <Button tone="soft" onPress={() => ask("")}>
              Cancel
            </Button>
          </>
        ) : confirm === "remove" ? (
          <>
            <Button tone="danger" onPress={remove}>
              Confirm Removal
            </Button>
            <Button onPress={() => ask("")}>Cancel</Button>
          </>
        ) : (
          <>
            <Button
              disabled={looking||!m.title?.trim()}
              tone="save"
              onPress={() => b||original||!openBook?accept(m):openBook(m)}
            >
              {b||original||!openBook?"Apply":"Add Book to Library"}
            </Button>
            <Button tone="soft" onPress={cancel}>
              Cancel
            </Button>
            {original && (
              <Button tone="danger" onPress={() => ask("remove")}>
                Remove Member
              </Button>
            )}
          </>
        )
      }
    >
      <Card title="Checklist Member">
        <Field
          title="Member Title"
          value={m.title}
          set={(v) => change("title", v)}
        />
        <Field
          title="Member Author"
          value={m.author}
          set={(v) => change("author", v)}
        />
        <ISBNField
          title="Individual ISBN"
          value={m.isbn}
          set={(v) => change("isbn", v)}
          scanAction={()=>{stopLookup();scan(true)}}
          onSubmitEditing={()=>findISBN(m.isbn)}
        />
        <View style={wrap}>
          <Button tone="soft" disabled={looking||!checkedISBN(m.isbn)} onPress={()=>findISBN(m.isbn)}>{looking?"Searching…":"Look Up Book"}</Button>
          {looking&&<Button tone="soft" onPress={stopLookup}>Cancel Lookup</Button>}
        </View>
        {!!message&&<Label>{message}</Label>}
        {results.map(({book,source},i)=><BookRow key={i} small book={book} action={()=>chooseResult(book,source)}/>)}
        {b ? (
          <>
            <Label bold>
              {b.owned ? "Owned" : b.wishlist ? "Wishlist" : "Linked"} ·{" "}
              {b.title}
            </Label>
            <Button tone="soft" onPress={() => change("title", m.title)}>
              Unlink Copy
            </Button>
          </>
        ) : (
          <>
            <Label>
              {options.length
                ? "Choose a matching copy"
                : "No linked library book"}
            </Label>
            {options.map((x) => (
              <View key={x.id}>
                <BookRow
                  small
                  book={x}
                  action={() => {
                    set({ ...m, bookId: x.id });
                    fail("");
                  }}
                />
                <Label>
                  {[x.format, x.edition, x.shelf, x.isbn]
                    .filter(Boolean)
                    .join(" · ")}
                </Label>
              </View>
            ))}
          </>
        )}
        {!!error && <Label>{error}</Label>}
        {!original&&!b&&openBook&&!!m.title?.trim()&&!looking&&<Button tone="soft" onPress={()=>accept(m)}>Add Missing Title Only</Button>}
        {confirm === "owned" ? (
          <>
            <Choices options={copyFormats} value={format} set={choose} />
          </>
        ) : confirm === "remove" ? (
          <>
            <Label>
              Remove this member from the checklist? The library book will stay
              in your library.
            </Label>
          </>
        ) : (
          <>
            {!b?.owned && (
              <View style={wrap}>
                <Button
                  disabled={!m.title?.trim()}
                  onPress={() => {
                    choose(
                      copyFormats.includes(b?.format) ? b.format : "Hardcover",
                    );
                    ask("owned");
                  }}
                >
                  Mark Owned
                </Button>
                {!b?.wishlist && (
                  <Button
                    disabled={!m.title?.trim()}
                    onPress={() => stage("wishlist")}
                  >
                    Add to Wishlist
                  </Button>
                )}
              </View>
            )}
            <Label>Changes take effect when you save the checklist.</Label>
          </>
        )}
      </Card>
    </Body>
  );
}
