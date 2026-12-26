import {PageRoller} from "../native/PageRoller";
import {isbnSearchStatus,SearchISBNStatus} from "./ISBNStatus";
import {Glyph} from "./camera/Controls";
import ISBNScanner from "./camera/ISBNScanner";
import React, { useState, useRef } from "react";
import {
  View,
  Text,
  Pressable,
  TextInput,
  ScrollView,
  Alert,
  Keyboard,
} from "react-native";
import { DateSelection } from "../native/DateSelection";
import { Popup } from "../native/Popup";
import { Rating } from "../native/Rating";
import * as core from "./core";
import { useReading } from "./useReading";
const row = {
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "center",
  gap: 5,
  flexWrap: "wrap",
};
function load(book, date) {
  const audio = core.media(book) === "audio",
    saved = book.readings?.find((r) => r.daily?.[date])?.daily[date];
  const prior = saved?.audio === audio ? saved : null;
  const raw = prior
    ? prior.progress
    : audio
      ? book.listeningPercent
      : book.currentPage;
  const minutes = prior ? prior.minutes : book.listeningMinutes;
  return {
    date,
    value: String(raw ?? ""),
    minutes:
      audio && minutes != null && minutes !== "" ? Number(minutes) : null,
  };
}
// Mounted by the session owner below the v1 banner. The owner controls cancellation,
// account changes, camera access, cover resolution and commit/rollback.
export default function ReadingLog({
  session,
  theme,
  BookCover,
  ReadingBadge,
  navigationGuard,
}) {
  const [scanning, scan] = useState(false);
  const [wheelActive,setWheelActive]=useState(false);
  const f = useReading({ ...core, ...session });
  const [time, T] = useState(null),
    [notes, N] = useState(null),
    [calendar, D] = useState(false),
    [choosing, choose] = useState(false),
    [busy, B] = useState(false);
  const lock = useRef(false);
  const b = f.book,
    p = b && (time || load(b, session.date)),
    audio = b && core.media(b) === "audio";
  const dirty = !!(p?.edited || (p && p.date !== session.date) ||
    f.changed || (notes !== null && notes !== (b?.notes ?? "")));
  React.useLayoutEffect(() => {
    if (!navigationGuard) return;
    const guard = scanning ? () => scan(false) : busy ? () => {} : dirty ? "dirty" : null;
    navigationGuard.current = guard;
    return () => {
      if (navigationGuard.current === guard) navigationGuard.current = null;
    };
  }, [navigationGuard, scanning, busy, dirty]);
  const pos = audio
    ? core.listeningPosition(b.durationMinutes, p.minutes, p.value)
    : {};
  const field = {
    backgroundColor: theme.paper,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 9,
    color: theme.ink,
    paddingHorizontal: 9,
    paddingVertical: 5,
    minHeight: 36,
    fontSize: 14,
  };
  const text = (v, bold = false, size = 14, align = "center") => (
    <Text
      style={{
        textAlign: align,
        fontWeight: bold ? "700" : "400",
        fontSize: size,
        color: theme.ink,
      }}
    >
      {v}
    </Text>
  );
  async function invoke(action) {
    if (lock.current) return;
    lock.current = true;
    B(true);
    try {
      await action();
    } catch {
      Alert.alert(
        "Unable to save",
        "Your entry is still open. Please try again.",
      );
    } finally {
      lock.current = false;
      B(false);
    }
  }
  const button = (title, fn, tone = "soft", flex = false) => (
    <Pressable
      key={title}
      accessibilityRole="button"
      disabled={busy}
      onPress={() => invoke(fn)}
      hitSlop={3}
      style={{minHeight:34,paddingHorizontal:10,paddingVertical:5,borderRadius:17,justifyContent:"center",alignItems:"center",
        ...(flex?{flex:1}:{}),
        backgroundColor:tone==="save"?"#246b48":tone==="primary"?(theme.action??theme.green):(theme.secondary??theme.line),
        opacity:busy ? .5 : 1}}
    >
      <Text style={{color:tone==="save"?"#fff":tone==="primary"?(theme.actionInk??theme.headerInk):(theme.secondaryInk??theme.ink),fontSize:13,fontWeight:"700",textAlign:"center"}}>{title}</Text>
    </Pressable>
  );
  function input(title, v, set) {
    return (
      <View style={{flex:1,minWidth:0,gap:3}}>
        {text(title,true,13,"left")}
        <TextInput
          accessibilityLabel={title}
          style={field}
          keyboardType="number-pad"
          value={String(v ?? "")}
          onChangeText={(x) => {
            if (/^\d*$/.test(x)) set(x);
          }}
        />
      </View>
    );
  }
  function setMinutes(minutes) {
    if (minutes != null && (minutes < 0 || minutes > 599999)) return;
    T({
      ...p,
      edited: true,
      minutes,
      value:
        minutes == null
          ? ""
          : String(
              core.listeningPosition(b.durationMinutes, minutes, null)
                .percent ?? "",
            ),
    });
  }
  function duration(hours) {
    const title = hours ? "Hours" : "Minutes",
      n = pos.minutes ?? 0,
      v = hours ? Math.floor(n / 60) : n % 60;
    return (
      <View style={{flex:1,minWidth:0,gap:3}}>
        {text(title,true,13,"left")}
        <View style={{...row,flexWrap:"nowrap",gap:3}}>
          {button("−", () => setMinutes(Math.max(0, n - (hours ? 60 : 1))))}
          <TextInput
            keyboardType="number-pad"
            style={{ ...field, flex: 1, textAlign: "center" }}
            accessibilityLabel={title}
            placeholder="0"
            value={pos.minutes == null ? "" : String(v)}
            onChangeText={(x) => {
              if (/^\d*$/.test(x))
                setMinutes(
                  x === "" && n === (hours ? 60 : 1) * v
                    ? null
                    : hours
                      ? Number(x) * 60 + (n % 60)
                      : Number(x) >= 60
                        ? Number(x)
                        : n - v + Number(x),
                );
            }}
          />
          {button("+", () => setMinutes(n + (hours ? 60 : 1)))}
        </View>
      </View>
    );
  }
  function submit(state) {
    if (audio && Number(p.value) > 100)
      return Alert.alert("Percentage must be between 0 and 100.");
    return f.submit(state, p.date, p.value, p.minutes);
  }
  const skip =
    session.date === session.today() ? (
      <>
        {button("Ask Again Later", () => f.respond("later"))}
        {button("I’m Not Going To Read Today", () => f.respond("no"))}
      </>
    ) : (
      button("I Didn’t Read", () => f.respond("no"))
    );
  function bookIdentity(book,{coverWidth=52, badges=true, dropdown=false, full=false}={}){
    return <View style={{flexDirection:"row",alignItems:"center",gap:8,minWidth:0}}>
      <BookCover book={book} width={coverWidth} compactProgress/>
      <View style={{flex:1,minWidth:0,gap:3}}>
        <Text numberOfLines={full?undefined:2} style={{fontSize:15,fontWeight:"700",color:theme.ink}}>{book.title||"Untitled Book"}</Text>
        <Text numberOfLines={full?undefined:2} style={{fontSize:13,color:theme.ink}}>{book.author||"Unknown author"}</Text>
        {badges&&<ReadingBadge book={book}/>}
      </View>
      {dropdown&&<Text style={{fontSize:19,fontWeight:"700",color:theme.ink}}>⌄</Text>}
    </View>
  }
  const selectorStyle={borderWidth:1,borderColor:theme.border,borderRadius:10,backgroundColor:theme.card,padding:8};
  let body, actions;
  if (f.step === "ask") {
    const c=f.choice,multiple=f.active.length>1;
    const others=f.active.map((book,i)=>({book,i})).filter(({i})=>i!==f.index);
    const previews=others.slice(0,2);
    const answer=<View testID="reading-answer-buttons" style={{...row,gap:5}}>{button("Yes",f.yes,"save",true)}{button("No",f.noReading,"soft",true)}</View>;
    body=<>{text("Did you read "+f.when+"?",true,16,"left")}{answer}{c&&<>
      {multiple?<View style={{gap:4}} testID="reading-active-books">
        <View style={{flexDirection:"row",justifyContent:"space-between",alignItems:"center",gap:4}}>
          {text(f.active.length+" Books Currently Reading",true,13,"left")}
          <Text style={{fontSize:12,color:theme.ink}}>{f.index+1} of {f.active.length}</Text>
        </View>
        <Pressable testID="reading-book-selector" accessibilityRole="button" accessibilityLabel="Currently reading" accessibilityHint="Choose a different book" accessibilityValue={{text:c.title||"Untitled Book"}} accessibilityState={{expanded:choosing,disabled:busy}} disabled={busy} onPress={()=>choose(true)}
          style={{...selectorStyle,borderColor:theme.accentFill??theme.green}}>
          <Text style={{fontSize:12,fontWeight:"700",color:theme.ink,marginBottom:4}}>✓ Selected for this log</Text>
          {bookIdentity(c,{coverWidth:55,dropdown:true})}
        </Pressable>
        {text("Also Reading",true,12,"left")}
        {previews.map(({book,i})=><Pressable key={book.id} testID="reading-other-book"
          accessibilityRole="button" accessibilityLabel={"Select reading book: "+(book.title||"Untitled Book")}
          accessibilityHint="Select this book for the reading log" disabled={busy}
          onPress={()=>f.select(i)}
          style={{flexDirection:"row",alignItems:"center",gap:6,padding:5,borderRadius:9,borderWidth:1,borderColor:theme.line,backgroundColor:theme.card}}>
          <View style={{flex:1,minWidth:0}}>{bookIdentity(book,{coverWidth:32,badges:false})}</View>
          <Text style={{fontSize:13,fontWeight:"700",color:theme.ink}}>Select ›</Text>
        </Pressable>)}
        {others.length>previews.length&&<Pressable testID="reading-more-books" accessibilityRole="button"
          accessibilityLabel="Show all currently reading books" disabled={busy} onPress={()=>choose(true)}
          style={{alignSelf:"flex-end",paddingHorizontal:10,paddingVertical:5,borderRadius:13,backgroundColor:theme.secondary??theme.line}}>
          {text("+"+(others.length-previews.length)+" more · Show all",true,12)}
        </Pressable>}
      </View>:bookIdentity(c,{coverWidth:55})}
      {button("Log A Different Book",f.otherBook,"soft")}
    </>}</>;
    actions=null;
  } else if (f.step === "skip") actions = skip;
  else if (f.step === "search") {
    body = (
      <>
        <View style={{...row,flexWrap:"nowrap",...field,paddingHorizontal:0,paddingVertical:0}}>
          <SearchISBNStatus status={isbnSearchStatus(f.query)} theme={theme}/>
          <TextInput
            accessibilityLabel="Search my books"
            placeholder="Title, author or ISBN"
            placeholderTextColor={theme.ink+"99"}
            style={{ ...field, borderWidth:0, flex: 1, minWidth:0,...(isbnSearchStatus(f.query)?{textAlign:"right"}:null) }}
            value={f.query}
            onChangeText={f.setQuery}
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Scan ISBN" onPress={()=>session.scan?session.scan(f.setQuery):scan(true)} style={{width:44,minHeight:44,alignItems:"center",justifyContent:"center"}}><Glyph name="scan" color={theme.accentInk||theme.ink}/></Pressable>
        </View>
        {f.matches.map((x) => (
          <Pressable key={x.id} accessibilityRole="button" accessibilityLabel={[x.title,x.author].filter(Boolean).join(" · ")} disabled={busy} onPress={()=>invoke(()=>f.pick(x))}
            style={{paddingVertical:5,borderBottomWidth:1,borderColor:theme.line}}>
            {bookIdentity(x,{coverWidth:39,badges:true})}
          </Pressable>
        ))}
        {f.query.trim() && !f.matches.length
          ? button("Add Book", () => session.add(f.query.trim()))
          : null}
      </>
    );
    if (!session.direct) actions = skip;
  } else if (f.step === "progress") {
    const date = new Date(p.date + "T12:00:00");
    body = (
      <>
        {bookIdentity(b,{coverWidth:44,badges:false})}
        <View style={{...row,flexWrap:"nowrap",alignItems:"flex-end"}}>
          <View style={{flex:1,gap:3}}>
            {text("Reading Date",true,13,"left")}
            <Pressable accessibilityRole="button" accessibilityLabel="Reading Date" style={{...field,flexDirection:"row",alignItems:"center",justifyContent:"space-between"}} onPress={()=>{Keyboard?.dismiss?.();D(true)}}>
              {text(date.toLocaleDateString(),true,14,"left")}
              {text("⌄",true,14)}
            </Pressable>
          </View>
        </View>
        {!audio&&<PageRoller key={b.id} theme={theme} value={p.value} total={b.pages}
          set={value=>T({...p,value,edited:true})} editable={!busy} onInteractionChange={setWheelActive}/>}
        {calendar && (
          <DateSelection title="Reading Date" idPrefix="reading-log-date" value={p.date}
            maximumDate={session.today()} apply={d=>{T(p.edited?{...p,date:d}:load(b,d));D(false)}}
            close={()=>D(false)}
          />
        )}
        {audio ? (
          <>
            {text("Reading Progress", true, 16)}
            <View style={row}>
              {duration(true)}
              {duration(false)}
            </View>
            {input("Percentage (%)", pos.percent, (value) =>
              T({ ...p, value, minutes: null, edited: true }),
            )}
            {text(
              b.durationMinutes > 0
                ? "Total Duration · " + core.durationText(b.durationMinutes)
                : "Add the total duration to calculate both values.",
              false,
              13,
            )}
          </>
        ) : null}
      </>
    );
    actions = (
      <>
        {button("Still Reading", () => submit("Reading"),"save",true)}
        {button("Finished", () => submit("Finished"),"soft",true)}
        {button("Did Not Finish", () => submit("Did not finish"),"soft",true)}
      </>
    );
  } else {
    body = (
      <>
        {bookIdentity(b,{coverWidth:44,badges:false})}
        {text("Thoughts and feelings (optional)",true,14,"left")}
        <TextInput
          multiline
          style={{ ...field, height: 204, textAlignVertical: "top" }}
          value={notes ?? b.notes ?? ""}
          onChangeText={N}
        />
        {text("Rating (optional)", true)}
        <Rating directSelect value={f.rating} set={f.rate} size={44} />
      </>
    );
    actions = (
      <>
        {button("Save", () => f.finish(notes ?? b.notes ?? ""),"save",true)}
        {button("Skip & Save", () => f.finish(null),"soft",true)}
      </>
    );
  }
  if (scanning)
    return (
      <ISBNScanner
        onScan={(isbn) => {
          f.setQuery(isbn);
          scan(false);
        }}
        onClose={() => scan(false)}
      />
    );
  return (
    <View style={{flex:1,minHeight:0}} testID="daily-reading-log">
      <View style={{...row,flexWrap:"nowrap",justifyContent:"space-between",marginHorizontal:10,minHeight:43,gap:5}}>
        <Text style={{flex:1,minWidth:0,fontSize:17,fontWeight:"700",color:theme.ink}}>Daily Reading Log</Text>
        {button("Cancel",session.close)}
      </View>
      <View style={{backgroundColor:theme.card,borderWidth:1,borderColor:theme.line,flexShrink:1,marginHorizontal:10,marginBottom:8,borderRadius:12,padding:9}}>
        <ScrollView key={f.step} scrollEnabled={!wheelActive} keyboardShouldPersistTaps="handled" style={{flexShrink:1}} contentContainerStyle={{gap:7,paddingVertical:2}}>
          {body}
        </ScrollView>
        {!!actions&&<View testID="page-actions" style={{...row,gap:5,paddingTop:7,marginTop:5,borderTopWidth:1,borderColor:theme.line}}>{actions}</View>}
      </View>
      {choosing&&<Popup title="Currently Reading" close={()=>choose(false)}>
        {f.active.map((book,i)=><Pressable key={book.id} accessibilityRole="radio" accessibilityLabel={book.title||"Untitled Book"} accessibilityState={{checked:i===f.index}} onPress={()=>{f.select(i);choose(false)}} testID="reading-book-option"
          style={{padding:6,borderRadius:8,backgroundColor:i===f.index?(theme.action??theme.line):"transparent",flexDirection:"row",alignItems:"center",gap:6}}>
          <View style={{flex:1,minWidth:0}}>{bookIdentity(book,{coverWidth:36,badges:false,full:true})}</View>
          {i===f.index&&<Text style={{color:theme.ink,fontWeight:"700"}}>✓</Text>}
        </Pressable>)}
      </Popup>}
    </View>
  );
}


