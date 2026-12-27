import {HomeEnhancements} from "./Enhancements";
import {MemoryBanner} from "./MemoryBanner";
import {libraryMemory} from "./copyMemories";
import {usePageScroll,pageScrollKey} from "./pageScroll";
import {useYearSwipe} from "./useYearSwipe";
import {GoalDialog,YearTitle,Milestones} from "./GoalWidgets";
import {changeTarget,rollingMonths,targets} from "./milestones";

import Svg, {Path} from "react-native-svg";
import { HomeGoal, HomeTile, HomeCard, HomeShelfCard } from "./HomeCards";
import { Rating } from "./Rating";
import { homeCounts } from "./homeStats";
import { YearPrompt, YearControls } from "./YearPrompt";
import { useSuggestions, useSharedRows } from "./Discovery";
import { Layout } from "./Layout";
import {shelfPosition} from "./sharing";
import Shelf from "./Shelf";
import {createShelfClock,SHELF_PITCH} from "./shelfClock";
import React, { useState, useMemo, useEffect } from "react";
import { View, Pressable, Alert, FlatList } from "react-native";
import {
  useApp,
  Label,
  Button,
  Card,
  Field,
  Body,
  ActionBar,
  BookRow,
  Cover,
  sharedProgressPercent,
  Badges,
  fill,
  row,
  wrap,
} from "./ui";
import { Select } from "./Books";
import { Meter, Reports, GenreChart, Panel, MonthlyChart } from "../port/Goals";
import {LightPill} from "../port/RankChart";
import ReadingLog from "../port/ReadingLog";
import { report } from "../port/metrics";
import {
  quarterRating,
  bookCompletionPercent,
  readingCalendar,
  readingStreak,
  streakIcon,
  priorReadingDay,
  media,
} from "../port/core";
import { today, annual, setGoal } from "./model";
import * as R from "./rules";
const current = () => new Date().getFullYear();
export function Log() {
  const { route, repo, back, addFromLog, refresh, t, guard } = useApp();
  const session = useMemo(
    () =>
      repo.readingSession(
        {
          date: route.date || today(),
          today,
          direct: !route.prompt,
          initialId: route.id,
          close: () => back(),
          add: addFromLog,
        },
        (next) => {
          refresh(next);
          back(true);
        },
      ),
    [repo],
  );
  return (
    <ReadingLog
      session={session}
      navigationGuard={guard}
      theme={t}
      BookCover={Cover}
      ReadingBadge={Badges}
    />
  );
}
function invalidGoal(value, physical) {
  return !/^[1-9]\d*$/.test(value) || Number(value) > (physical ? 100000 : 10000);
}
function GoalActions({ editor, setEditor, annualGoal, fixed, inline=false }) {
  const { data, save, busy } = useApp();
  const { key, value } = editor;
  const physical = key === "physical";
  const year = key;
  const target = physical ? editor.previous : annualGoal;
  const error = (!physical && fixed) || invalidGoal(value, physical);
  const submit = async () => {
    if (await save((d) => physical?changeTarget(d,editor.previous,value):setGoal(d,key,value))) setEditor(null);
  };
  const controls = (
    <>
      <Button small={inline}
        disabled={busy || error || Number(value) === Number(target)}
        tone="save"
        onPress={() =>
          !physical && year < current()
            ? Alert.alert(
                "Change the recorded reading goal for " + year + "?",
                undefined,
                [{ text: "Cancel" }, { text: "Save", onPress: submit }],
              )
            : submit()
        }
      >
        Save
      </Button>
      <Button small={inline} disabled={busy} tone="soft" onPress={() => setEditor(null)}>
        Cancel
      </Button>
    </>
  );
  return inline ? <View style={{...wrap,gap:4,justifyContent:"center"}}>{controls}</View>
    : <ActionBar>{controls}</ActionBar>;
}
function Progress({
  year,
  physical = false,
  edit = false,
  count,
  compact,
  blocked,
  stepYear,
  yearGestures,
  editor,
  setEditor,
}) {
  const { data, t, busy, open } = useApp(),
    a = useMemo(
      () => (physical ? null : annual(data, year)),
      [data, year, physical],
    );
  const target = physical ? data.settings.ownershipGoal : a.goal,
    n = physical
      ? (count ??
        data.books.filter((b) => R.ownsCopy(b) && media(b) === "physical")
          .length)
      : a.rows.length;
  const {route}=useApp();
  const goalInput = React.useRef(null);
  const [expanded,expand]=useState(false);
  const key=physical?"physical":year;
  const editing=editor?.key===key;
  const title=physical?"Physical Library Goal":"Book Goal";
  const value=editing?editor.value:String(target||"");
  const fixed=!physical && a.fixed;
  const pencil=!editor && !fixed && !route.arranging ? (
    <Pressable accessibilityRole="button" accessibilityLabel={"Edit "+title}
      disabled={busy} hitSlop={9}
      style={{width:30,height:24,justifyContent:"center",alignItems:"center"}}
      onPress={()=>{if(!blocked?.current) physical?start(targets(data.settings).at(-1)):start(target)}}>
      <Svg width={16} height={16} viewBox="0 0 24 24">
        <Path d="M4 16L17 3Q18 2 19 3L21 5Q22 6 21 7L8 20L2 22Z M14 6L18 10M4 16L8 20"
          stroke={t.ink} strokeWidth={1.8} strokeLinejoin="round" fill="none"/>
      </Svg>
    </Pressable>
  ):null;
  function start(previous){
    const initial=String(previous||"");
    setEditor({key,previous,value:initial,initial});
  }
  const form=editing && (
    <GoalDialog inputRef={goalInput} actions={<GoalActions inline editor={editor} setEditor={setEditor} annualGoal={target} fixed={fixed}/>} onClose={()=>editor.value===editor.initial?setEditor(null):Alert.alert("Discard unsaved goal?",undefined,[{text:"Cancel"},{text:"Discard",onPress:()=>setEditor(null)}])}>
    <View style={{gap:5,padding:edit?0:6}}>
      <Field title={title} inputRef={goalInput} keyboardType="number-pad" selectTextOnFocus value={value}
        set={text=>setEditor({...editor,value:text})}/>
      {invalidGoal(value,physical) && <Label>Enter a whole number from 1 to {physical?"100,000":"10,000"}.</Label>}
    </View></GoalDialog>
  );
  if(!edit) return (
    <HomeGoal year={year} stepYear={stepYear} physical={physical} n={n} target={target}
      compact={compact} blocked={blocked} pencil={pencil} editing={editing}>{form}</HomeGoal>
  );
  return (
    <Card gap={4}>
      <View style={{...row,gap:2}}>
        {physical?<Pressable style={{...fill,...row}} accessibilityRole="button" accessibilityState={{expanded}} onPress={()=>expand(!expanded)}><Label big>Library Milestones</Label><Label>{expanded?"▴":"▾"}</Label></Pressable>:<YearTitle year={year} step={stepYear}/>}
        {pencil}
      </View>
      {physical?<><Milestones expanded={expanded} count={n} edit={start}/></>:<Meter t={t} n={n} target={target} year={year}/>}
      {form}
    </Card>
  );
}
import { FreeOffer } from "./UpgradeScreen";
function challengeYears(data, days, now, browsing=false) {
  return [...new Set([
    ...Array.from({length:browsing ? 21 : 11}, (_,i)=>now+10-i),
    ...Object.keys(data.years || {}).map(Number),
    ...Object.keys(data.settings.goals || {}).map(Number),
    ...Array.from(days.keys(), date=>Number(date.slice(0,4))),
  ])].filter(y=>Number.isInteger(y) && y>=1000 && y<=9999).sort((a,b)=>b-a);
}
// Keep computed personal shelves across navigation. New book snapshots
// invalidate the cache automatically. Never retain shared permission data.
const homeShelves=new WeakMap();
// Shared Home previews deliberately omit private copy IDs. Use only public
// bibliographic identity for those rows; cover and progress changes are not keys.
function shelfCellKey(b,seen){
 const base=String(b.sharedRecordId||b.loanBookId||b.id||JSON.stringify([b.isbn,b.asin,b.title,b.author,b.format,b.edition,b.publisher,b.published,b.added]));
 const n=seen.get(base)||0;seen.set(base,n+1);
 return JSON.stringify([base,n]);
}
function personalShelf(books,kind){
 let rows=homeShelves.get(books);
 if(!rows){rows=new Map();homeShelves.set(books,rows)}
 if(!rows.has(kind))rows.set(kind,R.rowBooks(kind,books).slice(0,20));
 return rows.get(kind);
}
export function Home() {
  const blocked = React.useRef(false);
  const clockRef = React.useRef(null);
  if (!clockRef.current) clockRef.current = createShelfClock();
  const clock = clockRef.current;
  const now = current();
  const [choice, choose] = useState(null);
  const {homeEditor, setHomeEditor, guard}=useApp();
  const year = typeof homeEditor?.key==="number" ? homeEditor.key : choice?.base === now ? choice.year : now;
  const homeGoalProps={editor:homeEditor,setEditor:setHomeEditor};
  const open = (...args) => !blocked.current && navigate(...args);
  const { data, t, open: navigate, route, save, account, readingDays, startupPending,trip, limited, readOnly } = useApp(),
    { settings: s, books } = data;
  const days = readingDays ?? readingCalendar(books),
    streak = readingStreak(days, today());
  if(!route.arranging) guard.current=homeEditor && homeEditor.value!==homeEditor.initial?"dirty":null;
  function stepYear(delta) {
    if(homeEditor) return;
    const years = challengeYears(data, days, now, true);
    const next = year + delta;
    if (next >= years.at(-1) && next <= years[0]) choose({base:now, year:next});
  }
  const week = [today()];
  while (week.length < 7) week.unshift(priorReadingDay(week[0]));
  const tiles = R.homeTileSelection(s);
  const counts = useMemo(() => homeCounts(books, s), [books, s]);
  const memoryDay=today();
  const memory=useMemo(()=>!limited&&!readOnly&&s.showLibraryMemories!==false?libraryMemory(books,memoryDay):null,[books,memoryDay,limited,readOnly,s.showLibraryMemories]);
  const annualMonths=useMemo(()=>s.homeAnnualChart===true?report(annual(data,now).rows,R.genreLabels,media).months:null,[data,now,s.homeAnnualChart]);
  const rolling=useMemo(()=>s.homeRollingChart===true?rollingMonths(data):null,[data,memoryDay,s.homeRollingChart]);
  const suggestions = useSuggestions(data, startupPending?null:account);
  const shared = useSharedRows(data, startupPending?null:account);
  return (
    <Layout blocked={blocked} onTouchHome={()=>clock.releaseAll()} before={<>{memory&&account?.uid&&<MemoryBanner key={account.uid+":"+memoryDay} uid={account.uid} day={memoryDay} memory={memory} open={()=>open("Book Details",{id:memory.book.id,memoryEventId:memory.event.id})}/>}
      {!startupPending&&<><HomeEnhancements/><YearPrompt /><FreeOffer /></>}</>}>
        {(s.showReadingStreak ?? s.homeTiles?.includes("streak")) &&
          s.trackReadingLog !== false && (
            <HomeCard key="summary:streak">
              <View style={wrap}>
                <Label bold style={{ ...fill, fontSize:19 }}>
                  {streakIcon(streak.current)} {dayCount(streak.current)}
                </Label>
                <Label bold color={t.accentInk}>Best: {dayCount(streak.longest)}</Label>
              </View>
              <View style={{ ...row, gap: 4 }}>
                {week.map((date) => {
                  const done = days.has(date),
                    d = new Date(date + "T12:00:00Z");
                  const long = d.toLocaleDateString(undefined, {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                    timeZone: "UTC",
                  });
                  return (
                    <Pressable
                      key={date}
                      accessibilityRole="button"
                      accessibilityLabel={
                        "Log reading for " +
                        long +
                        (done ? ", logged" : ", not logged")
                      }
                      onPress={() =>
                        open("Daily Reading Log", { date, prompt: true })
                      }
                      style={{
                        ...fill,
                        alignItems: "center",
                        minHeight: 44, justifyContent:"center",
                        gap: 1,
                      }}
                    >
                      <Label bold style={{fontSize:13,lineHeight:16,includeFontPadding:false}}>{"SMTWTFS"[d.getUTCDay()]}</Label>
                      <View style={{ width:18, height:18, borderRadius:9, alignItems:"center", justifyContent:"center",
                        backgroundColor:done ? "#338438" : "transparent", borderColor:t.border, borderWidth:done ? 0 : 1 }}>
                        <Label bold style={{fontSize:12,lineHeight:15,includeFontPadding:false}} color={done ? "white" : t.ink}>{done ? "✓" : "–"}</Label>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
              <View style={row}>
                <Label bold color={days.has(week[6]) ? t.positive : t.ink} style={fill}>
                  {days.has(week[6]) ? "✓ Logged Today" : "Not Logged Today"}
                </Label>
                <Button small onPress={() => open("Daily Reading Log")}>
                  Log Reading
                </Button>
              </View>
            </HomeCard>
          )}
        {s.physicalGoalEnabled !== false && (
          <Progress
            {...homeGoalProps} key="summary:physical"
            count={counts.physical}
            physical
            year={current()}
          />
        )}
        {s.readingChallengeEnabled !== false && (
          <Progress {...homeGoalProps} key="summary:reading" year={year} stepYear={stepYear} />
        )}
        {s.homeAnnualChart===true&&<HomeCard key="summary:annualChart" title={now+" Monthly Reading"}>
          <MonthlyChart t={t} months={annualMonths}/>
        </HomeCard>}
        {s.homeRollingChart===true&&<HomeCard key="summary:rollingChart" title="Rolling 12 Months Reading">
          <MonthlyChart t={t} months={rolling.bins} start={rolling.start}/>
        </HomeCard>}
        {tiles.map((k) => {
          const other = [
            "shelves",
            "collections",
            "completeSets",
            "partialSets",
            "missingSetBooks",
          ].includes(k);
          const filters = k === "reading" ? { status: "Reading" } : { mode: k };
          const n = k==="shop"?(trip?.cart.size||0):counts[k];
          return (
            <HomeTile key={"tile:" + k} name={k} count={n}
              onPress={() => k==="shop"?open("Add Book",{shopping:true,scan:true,tabRoot:true}):other ? open("Organization", {kind:k}) : open("Library", {filters})} />
          );
        })}
        {R.homeRowSelection(s).map(({ source, kind }) => {
          const recommended = kind === "recommended";
          const other = source !== "own";
          if(startupPending&&(other||recommended))return null;
          const shelf = shared.items[source + ":" + kind];
          if(other && !shelf && shared.expired.includes(source+":"+kind)) {
            return <HomeCard key={"row:"+source+":"+kind} title={"Shared Library · "+R.homeRowLabels[kind]}>
              <View style={{minHeight:131,justifyContent:"center",alignItems:"center",gap:6}}>
                <Label>Shared preview expired</Label>
                <Button small onPress={()=>{if(!blocked.current) shared.refresh()}}>Refresh Shared Shelves</Button>
              </View>
            </HomeCard>;
          }
          const list = other
            ? shelf?.books || []
            : recommended
              ? suggestions.items.map((x) => x.book)
              : personalShelf(books,kind);
          if (recommended && !list.length) {
            const {early,loading,ready,retry}=suggestions;
            if (!early && !ready) return null;
            return (
              <HomeCard key="row:own:recommended" title={R.homeRowLabels.recommended}>
                <View style={row}>
                  <Label style={{...fill,fontSize:13}}>
                    {early ? "Starts after 20 distinct finished books. Start earlier using your authors and genres?"
                      : loading ? "Finding books for you…" : "No recommendations available right now."}
                  </Label>
                  {!loading && <Button small onPress={()=>{
                    if(blocked.current) return;
                    if(early) save(d=>{d.settings.earlyRecommendations=true});
                    else retry();
                  }}>{early?"Show Now":"Retry"}</Button>}
                </View>
              </HomeCard>
            );
          }
          if(other&&kind==="owned"&&!list.length&&shelf?.more)return <HomeCard key={"row:"+source+":"+kind} title={shelf.connection.libraryName+" · Inventory"}><Button small onPress={()=>{if(!blocked.current)open("Library",{filters:{source,mode:"owned"}})}}>View Inventory</Button></HomeCard>;
          const shelfKeys=new Map();
          return list.length ? (
            <HomeShelfCard
              key={"row:" + source + ":" + kind}
              count={list.length}
              showProgress={!recommended&&list.some(b=>other?kind==="reading"&&sharedProgressPercent(b)!=null:b.status==="Reading"&&bookCompletionPercent(b)!=null)}
              title={
                (other ? shelf.connection.libraryName + " · " : "") +
                R.homeRowLabels[kind]
              }
            >
              {band => <Shelf clock={clock} paused={!!route.arranging} positionKey={JSON.stringify([account?.uid,source,kind])} getPosition={shelfPosition}>
                {list.map((b, i) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={"Open "+b.title}
                    testID={"home-slider-book-"+(b.id||i)}
                    onPress={() =>
                      other
                        ? kind==="owned"?open("Library",{filters:{source,mode:"owned"}}):open("Shared Shelf", { source, kind })
                        : recommended
                          ? open("Recommended for You", { book: b })
                          : open("Book Details", { id: b.id })
                    }
                    key={shelfCellKey(b,shelfKeys)}
                    style={{ width: SHELF_PITCH, gap: 4, flexShrink:0 }}
                  >
                    <Cover thumbnail book={b} width={87} sliderHeaderHeight={band} hideProgress={recommended||other&&kind!=="reading"} />
                    {s.bookSliderDisplay !== "cover" && (
                      <Label numberOfLines={2} style={{ fontSize: 13 }}>
                        {s.bookSliderDisplay === "author"
                          ? b.author || "Unknown author"
                          : b.title}
                      </Label>
                    )}
                  </Pressable>
                ))}
              </Shelf>}
            </HomeShelfCard>
          ) : null;
        })}
    </Layout>
  );
}
import { listeningText } from "./readingText";
function dayCount(n) {
  return n + (n === 1 ? " Day" : " Days");
}
function StreakHistory({ days }) {
  const { open, t, route, remember } = useApp();
  const stats = readingStreak(days, today());
  const week=[today()];while(week.length<7)week.unshift(priorReadingDay(week[0]));
  const limit = route.historyLimit || 0;
  const dates = limit ? [...days.keys()].sort().reverse() : [];
  return (
    <Card gap={4}>
      <View style={{...row,justifyContent:"space-between"}}>
        <Label bold style={{fontSize:17,flex:1}}>Reading Streaks</Label>
        <Label bold style={{fontSize:12}}>Best: {dayCount(stats.longest)}</Label>
      </View>
      <View style={{...row,justifyContent:"space-between"}}>
        <Label bold style={{fontSize:16}}>{streakIcon(stats.current)} {dayCount(stats.current)}</Label>
        <LightPill t={t} label="Log Reading" onPress={()=>open("Daily Reading Log")}>＋ Log Reading</LightPill>
      </View>
      <View style={{...row,gap:2}}>
      {week.map(date=>{
        const d=new Date(date+"T12:00:00Z"),done=days.has(date);
        return <Pressable key={date} accessibilityRole="button" accessibilityLabel={"Log reading for "+date+(done?", logged":", not logged")} onPress={()=>open("Daily Reading Log",{date,prompt:true})}
          style={{...fill,minHeight:44,alignItems:"center",justifyContent:"center",gap:2}}>
          <Label bold style={{fontSize:11}}>{"SMTWTFS"[d.getUTCDay()]}</Label>
          <View style={{width:18,height:18,borderRadius:9,alignItems:"center",justifyContent:"center",backgroundColor:done?"#338438":"transparent",borderColor:t.border,borderWidth:done?0:1}}>
            <Label bold color={done?"white":t.ink} style={{fontSize:11,lineHeight:14,includeFontPadding:false}}>{done?"✓":"–"}</Label>
          </View>
        </Pressable>
      })}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: !!limit }}
        onPress={() => remember({ historyLimit: limit ? 0 : 30 })}
        style={{ ...row, minHeight: 32,borderTopWidth:1,borderColor:t.line }}
      >
        <Label bold style={{...fill,fontSize:13}}>
          Reading History
        </Label>
        <Label>{limit ? "▴" : "▾"}</Label>
      </Pressable>
      {!!limit && !dates.length && <Label>No reading logged yet.</Label>}
      {dates.slice(0, limit).map((date) => (
        <View
          key={date}
          style={{ borderTopWidth: 1, borderColor: t.line, paddingTop: 6 }}
        >
          <Label bold>{date}</Label>
          {[...days.get(date)].map((book) => {
            const log = book.readings?.find((r) => r.daily?.[date])?.daily[
              date
            ];
            const progress = log?.audio
              ? listeningText(book.durationMinutes, log.minutes, log.progress)
              : "";
            return (
              <Pressable
                key={book.id}
                accessibilityRole="button"
                style={{ paddingVertical: 9 }}
                onPress={() => open("Book Details", { id: book.id })}
              >
                <Label>
                  {book.title + (progress ? " (" + progress + ")" : "")}
                </Label>
              </Pressable>
            );
          })}
        </View>
      ))}
      {dates.length > limit && (
        <Button
          tone="soft"
          onPress={() => remember({ historyLimit: limit + 30 })}
        >
          Show Older Days
        </Button>
      )}
    </Card>
  );
}
export function Goals() {
  const [editor, setEditor] = useState(null);
  const { data, t, open, route, remember, readingDays, guard, scrollPositions } = useApp(),
    { settings: s, books } = data;
  const pageScroll=usePageScroll(scrollPositions,pageScrollKey(route),{list:true});
  const dirty = editor && editor.value !== editor.initial;
  guard.current = dirty ? "dirty" : null;
  function yearChange(v) {
    const year = Number(v) || current();
    if (year === (route.year || current())) return;
    const go = () => {
      setEditor(null);
      remember({ year });
    };
    if (!dirty) return go();
    Alert.alert("Discard unsaved goal?", undefined, [
      { text: "Cancel" },
      { text: "Discard", onPress: go },
    ]);
  }
  const y = route.year || current(),
    a = useMemo(() => annual(data, y), [data, y]),
    days = readingDays ?? readingCalendar(books);
  const years=challengeYears(data,days,current(),true);
  const {yearGestures,cancelSwipe}=useYearSwipe(y,()=>years,yearChange);
  const completed = useMemo(
    () => [...a.rows].sort((x, z) => z.finished.localeCompare(x.finished)),
    [a.rows],
  );
  return (
    <View style={fill}>
      <FlatList
        {...pageScroll.props}
        style={fill}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 8, paddingBottom: 25 }}
        initialNumToRender={8}
        windowSize={7}

        onScrollBeginDrag={()=>{pageScroll.props.onScrollBeginDrag();cancelSwipe()}}
        data={completed}
        keyExtractor={(entry, i) =>
          JSON.stringify([entry.book.id, entry.finished, i])
        }
        ListHeaderComponent={
          <View style={{ gap: 7 }}>
            <YearPrompt />
            <Progress key={y} stepYear={delta=>{if(y+delta>=years.at(-1)&&y+delta<=years[0]) yearChange(y+delta)}}
              year={y}
              edit
              editor={editor}
              setEditor={setEditor}
            />
            <Progress
              physical
              year={y}
              edit
              editor={editor}
              setEditor={setEditor}
            />
            <YearControls year={y} archive={a} />
            <View style={wrap}><Button compact tone="soft" onPress={()=>open("Reading Recap",{year:y})}>Reading Recap</Button><Button compact tone="soft" onPress={()=>open("Reading Challenges")}>Reading Challenges</Button></View>
            {s.trackReadingLog !== false && <StreakHistory days={days} />}
            <Reports
              yearGestures={yearGestures} stepYear={delta=>{if(y+delta>=years.at(-1)&&y+delta<=years[0])yearChange(y+delta)}}
              year={y}
              t={t}
              scale={s.rankScale}
              rows={a.rows}
              mark={a.state === "locked" ? " 🔒" : ""}
              genres={R.genreLabels}
              media={media}
            />
          </View>
        }
        ListEmptyComponent={<View style={{backgroundColor:t.card,borderColor:t.line,borderLeftWidth:1,borderRightWidth:1,paddingHorizontal:10,paddingVertical:6}}><Label>Nothing recorded yet.</Label></View>}
        ListFooterComponent={<View style={{backgroundColor:t.card,borderColor:t.line,borderWidth:1,borderTopWidth:0,borderBottomLeftRadius:13,borderBottomRightRadius:13,height:10}}/>}
        renderItem={({ item: { book, finished } }) => (
          <View style={{backgroundColor:t.card,paddingHorizontal:10,borderColor:t.line,borderLeftWidth:1,borderRightWidth:1}}><BookRow
            book={book}
            small compact
            completed={finished}
            archived={a.fixed}
            showLink={!a.fixed}
            rating={
              quarterRating(book.rating) > 0 && (
                <Rating value={quarterRating(book.rating)} size={18} />
              )
            }
            action={() =>
              open("Book Details", a.fixed ? { snapshot: book } : { id: book.id })
            }
          /></View>
        )}
      />
    </View>
  );
}
export function Genres() {
  const { data, route, t } = useApp();
  const stats=report(annual(data,route.year).rows,R.genreLabels,media),ranked=stats.ranked;
  return (
    <Body>
      <Panel t={t} title={route.year+" Genres Read"}>
        <GenreChart t={t} ranked={ranked} scale={data.settings.rankScale} total={stats.completed}/>
        <Label style={{fontSize:12}}>Counts include every completed reading in each genre. Multi-genre books split their percentage across genres.</Label>
      </Panel>
    </Body>
  );
}



