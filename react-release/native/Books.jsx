import {PageRoller} from "./PageRoller";
import {StoryOfThisCopy} from "./LibraryMemories";
import {personalCopy} from "./copyMemories";
import {LookupNotice} from "./LookupNotice";
import {freeMobileLimits} from "./planRules";
import {CatalogCoverContribution} from "./CatalogCoverContribution";
import {setsForBook,setDetailRoute} from "./BoxedSetDetails";
import {matchingBoxedSets} from "./boxSearch";
import {isbnSearchStatus,SearchISBNStatus} from "../port/ISBNStatus";
import {pillStyle,pillText} from "../port/actionStyle";
import {usePageScroll,pageScrollKey} from "./pageScroll";
import {GenrePicker} from "./GenrePicker";
import {genrePatch} from "./genreOptions";
import { Rocker } from "./Preferences";
import { Popup, PopupChoice } from "./Popup";
import Svg,{Path} from "react-native-svg";
import { allowedFilters } from "./libraryTools";
import { LibrarySuggest } from "./LibrarySuggest";
import { Keyboard,AppState } from "react-native";
import { chooseSets, applySets } from "./setLinks";
import { MatchSummary } from "./MatchSummary";
import { useInventory } from "./useInventory";
import { matchIndex, recordKey } from "./libraryIndex";
import { SharedResult, Indicators } from "./LibraryRows";
import { editionType, launchEdition } from "./edition";
import { quarterRating } from "../port/core";
import { Replacement } from "./Valuation";
import { Publication } from "./PublicationEditor";
import { publicationDateLabel } from "./publication";
import { ASINLine, ISBNLine } from "./ISBNLine";
import { AudioPosition, AudioDetails } from "./AudioPosition";
import { listeningText } from "./readingText";
import { Preview, PhotoButtons, CoverLookup, CoverSourceLink, selectImage } from "./Photos";
import {ScreenshotDetails} from "./ScreenshotDetails";
import {existingISBNBooks} from "./existingISBN";
import {ApplyFoundCoverButton,useFoundCoverApproval,useLoadedFoundCover} from "./FoundCoverApproval";
import {mergeAppliedCoverDraft} from "./missingCoverRecovery";
import { SupportingRecords } from "./Collection";
import { attachMember } from "./model";
import { History } from "./History";
import { Rating } from "./Rating";
import { Evidence } from "./Collection";
import React, { useMemo, useState } from "react";
import { View, Alert, FlatList, Pressable, Image, Text, TextInput, useWindowDimensions, Platform } from "react-native";
import {DetailField,DetailValue} from "./DetailField";
import { DateSelection } from "./DateSelection";
import {
  Label,
  Field,
  Body,
  Button,
  Choices,
  Card,
  BookRow,
  Cover,
  Badges,
  useApp,
  row,
  wrap,
  fill,
} from "./ui";
import * as R from "./rules";
import { library, updateBook, removeBook, today } from "./model";
import {isbnKey,recordScan,tripIndex,cents,settle} from "./shopping";
import { media, validISBN, cleanISBN, normISBN } from "../port/core";
import { documentPhoto } from "./documentPhoto";
import CoverCamera, { BookCoverEditor } from "../port/camera/CoverCamera";
import {existingCoverForEdit} from "./persistentCovers";
import {lookupPage,bookSeed} from "./search";
import ISBNScanner from "../port/camera/ISBNScanner";
export function Select({ title, options, value, set, all = "All", compact=false }) {
  const { t } = useApp();
  const [expanded,toggle]=useState(false);
  const choices=[{id:"",name:all},...options.map(x=>({id:x.id||x,name:x.name||x}))];
  return <View style={{gap:2}}>
    <Label bold style={{fontSize:compact?13:15,textAlign:"left",alignSelf:"stretch"}}>{title}</Label>
    <Pressable accessibilityRole="button" accessibilityLabel={title}
      accessibilityState={{expanded}} onPress={()=>{Keyboard?.dismiss?.();toggle(true)}}
      style={{...row,minHeight:compact?34:42,borderRadius:8,paddingHorizontal:8,paddingVertical:4,
        borderWidth:1,borderColor:t.border,backgroundColor:t.line}}>
      <DetailValue wide value={choices.find(x=>x.id===(value||""))?.name||value||all} fontSize={14} grow/>
      <Label bold>⌄</Label>
    </Pressable>
    {expanded&&<PopupChoice label={title} options={choices} value={value} choose={set} close={()=>toggle(false)}/>}
  </View>;
}
const statuses = ["Not started", "Reading", "Finished", "Did not finish"];
export const signatureTypes = ["Personally signed","Personalized inscription","Signed edition","Signed bookplate","Multiple author signatures"];
export function signatureTypeOptions(value) {
  return typeof value === "string" && value && !signatureTypes.includes(value) ? [...signatureTypes,value] : signatureTypes;
}
export const formats = [
  "Hardcover",
  "Paperback",
  "Mass market paperback",
  "Other",
  "eBook",
  "Kindle eBook",
  "Audiobook",
];
const shortcutLines = {
  "Borrowing & Lending": "Borrowing\n& Lending",
  "Bookshelf & Collections": "Bookshelf &\nCollections",
  "Wishlist Matches": "Wishlist\nMatches",
  "Collection Health": "Collection\nHealth",
};

function LibraryShortcut({ label, onPress, fontSize, twoColumns }) {
  const { t } = useApp();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label}
      onPress={onPress}
      style={({pressed})=>({
        ...pillStyle(t,{pressed}), flex:twoColumns?0:1, flexBasis:twoColumns?"48.5%":undefined,
        minWidth:0, minHeight:48, borderRadius:24, paddingHorizontal:3,paddingVertical:4,
      })}>
      {(shortcutLines[label] || label).split("\n").map((line,i)=>
        <Text key={i} accessible={false} numberOfLines={1}
          style={{...pillText(t),fontSize,lineHeight:Math.ceil(fontSize*1.25)}}>
          {line}
        </Text>
      )}
    </Pressable>
  );
}

export function libraryShortcutLayout(width, fontScale=1) {
  // Keep real text sizes; never ask native text layout to squeeze two lines
  // into a fixed-height text block. Larger accessibility text gets more room.
  const scale=Math.max(1,fontScale||1);
  const twoColumns=(width-35)/scale<320;
  const fontSize=twoColumns||width>=400?13:12;
  return {twoColumns,fontSize};
}

export function Library() {
  const {width,fontScale}=useWindowDimensions();
  const shortcutLayout=libraryShortcutLayout(width,fontScale);
  const {
      limited,startupPending,
      data,
      account,
      route,
      open,
      remember,
      guard,
      inventorySearch,t,scrollPositions,
    } = useApp(),
    { books, settings } = data;
  const [f, change] = useState(route.filters || {}),
    [page, jump] = useState(route.page || 1),
    [filters, expand] = useState(false),
    [draftFilters, setDraftFilters] = useState({}),
    [scan, scanner] = useState(false), [choice,choose]=useState("");
  const [typing, suggest] = useState(false);
  const blurTimer = React.useRef();
  React.useEffect(() => () => clearTimeout(blurTimer.current), []);
  function closeSuggestions() {
    clearTimeout(blurTimer.current);
    suggest(false);
  }
  function selectSuggestion(item) {
    closeSuggestions();
    Keyboard?.dismiss?.();
    if(item.kind==="Boxed Set"&&item.set){openBox(item.set);return;}
    if (item.kind === "TTC Catalog") {
      open("Add Book", {
        text: item.isbn || item.label,
        mode: item.isbn ? "isbn" : "title",
        startLookup: true,
      });
    } else if (item.inScope) update({ search: item.label });
    else update({ search: item.label, source: item.source }, true);
  }
  const connected = !startupPending && !limited && !!f.source;
  const inventory = useInventory(inventorySearch, data, connected, false, f.source);
  const pageScroll=usePageScroll(scrollPositions,pageScrollKey(route),{
    list:true,initial:route.offset??0,ready:!connected||!!inventory.rows.length});
  const {offset}=pageScroll;
  React.useEffect(() => {
    if (!filters && !scan) return;
    closeSuggestions();
    const close = () => {
      expand(false);
      scanner(false);
    };
    guard.current = close;
    return () => {
      if (guard.current === close) guard.current = null;
    };
  }, [filters, scan, guard]);
  function resetPosition() {
    pageScroll.reset();
  }
  const update = (patch, replace = false) => {
    if(startupPending&&patch?.source)return;
    const next = patch ? { ...(replace ? {} : f), ...patch } : {};
    change(next);
    jump(1);
    resetPosition();
    remember({ filters: next, page: 1, offset: 0 });
  };
  const combined = useMemo(
    () => (connected ? [...books, ...inventory.rows] : books),
    [connected, books, inventory.rows],
  );
  const index = useMemo(
    () => (limited ? null : matchIndex(books, inventory.rows)),
    [limited, books, inventory.rows],
  );
  const origin = f.origin && index?.lookup(f.origin);
  const visible = useMemo(() => {
    if (limited) return books;
    if (f.origin) return origin ? index.rows(origin, f.by) : [];
    if (!connected) return books;
    if (f.source === "all") return combined;
    if (f.source === "shared") return inventory.rows;
    return inventory.rows.filter((b) => b.sourceId === f.source);
  }, [
    index,
    origin,
    f.origin,
    f.by,
    f.source,
    books,
    combined,
    inventory.rows,
    limited,
    connected,
  ]);
  const result = useMemo(() => {
    const filtered = library(
      { ...data, books: visible },
      f.search,
      f,
      f.sort,
      limited,
      books,
    );
    return filtered;
  }, [visible, data, f, limited, books]);
  const boxedMatches=useMemo(()=>{
    if(limited||f.origin||(f.source&&f.source!=="all"))return [];
    const filtered=Object.entries(f).some(([k,v])=>!!v&&(!["search","sort","source","mode"].includes(k)||(k==="mode"&&v!=="all")));
    const ids=new Set(result.filter(b=>!b.sourceId).map(b=>b.id));
    return matchingBoxedSets(settings,f.search).filter(set=>!filtered||set.members.some(m=>ids.has(m?.bookId)));
  },[limited,f,result,settings]);
  function openBox(set){closeSuggestions();Keyboard?.dismiss?.();remember({offset:offset.current,page:p.page});open(setDetailRoute(set),{id:set.id});}
  function matches(book, by) {
    remember({ offset: offset.current, page: p.page });
    open("Library", {
      filters: { source: connected ? "all" : "", origin: recordKey(book), by },
    });
  }
  const sources = [
    { id: "all", name: "All Libraries" },
    { id: "shared", name: "Shared Libraries" },
    ...inventory.sources,
  ];
  const sourceName = connected
    ? sources.find((x) => x.id === f.source)?.name || "Shared Library"
    : "My Library";
  const p = R.libraryPage(result, page);
  if (scan)
    return (
      <ISBNScanner
        onClose={() => scanner(false)}
        onScan={(isbn) => {
          update({ search: isbn });
          scanner(false);
        }}
      />
    );
  const values = (k, rows=visible) =>
    [
      ...new Set(
        rows
          .flatMap((b) => (k === "genre" ? R.genreLabels(b) : [b[k]]))
          .filter(Boolean),
      ),
    ].sort();
  const { sorts, modes } = allowedFilters(limited, f.source, inventory.sources);
  const switchSource = (source) => {
    closeSuggestions();
    update(source ? { source } : {}, true);
  };
  const tools = [
    ...(!limited
      ? [
          [
            "Borrowing & Lending",
            () =>
              open("Borrowing & Lending", {
                direction: f.mode === "lendable" ? "lending" : "borrowing",
              }),
          ],
        ]
      : []),
    [
      "Bookshelf & Collections",
      () => open("Organization", { kind: "shelves", showBoth: true }),
    ],
    ...(!limited
      ? [
          [
            "Wishlist Matches",
            () => update({ source: "all", mode: "wishlistMatches" }, true),
          ],
        ]
      : []),
    [
      "Collection Health",
      () =>
        open(
          limited ? "Organization" : "Manage",
          limited ? { kind: "health" } : {section:"catalog"},
        ),
    ],
  ];
  const fields = [
    ["mode", "Collection", modes, "All Books"],
    ["sort", "Sort", sorts.slice(1), "Title A–Z"],
    ...(limited
      ? []
      : [
          ["collection", "Custom Collections", R.collectionState(settings)],
          [
            "format",
            "Format",
            [
              { id: "physical", name: "Physical" },
              { id: "ebook", name: "eBook" },
              { id: "audio", name: "Audiobook" },
            ],
          ],
          [
            "feature",
            "Edition Features",
            [
              { id: "signed", name: "Signed Copies" },
              { id: "firstEdition", name: "First Editions" },
              { id: "arc", name: "ARCs" },
            ],
          ],
          ["status", "Reading Status", statuses],
          ["genre", "Genre"],
          ["shelf", "Shelf"],
          ["author", "Author"],
          ["series", "Series"],
          ["language", "Language"],
          [
            "valuation",
            "Replacement Value",
            [
              { id: "valued", name: "Value Recorded" },
              { id: "missing", name: "Missing Value" },
            ],
          ],
          [
            "year",
            "Publication Year",
            [
              ...new Set(
                visible
                  .map((b) => String(b.published || "").match(/\d{4}/)?.[0])
                  .filter(Boolean),
              ),
            ]
              .sort()
              .reverse(),
          ],
          [
            "dateAdded",
            "Added",
            [
              ["today", "Today"],
              ["3", "Last 3 Days"],
              ["7", "Last 7 Days"],
              ["30", "Last 30 Days"],
              ["90", "Last 90 Days"],
              ["year", "This Year"],
              ["lastyear", "Last Year"],
            ].map(([id, name]) => ({ id, name })),
          ],
          ["rating", "Minimum Rating", ["1", "2", "3", "4", "5"]],
        ]),
  ];
  const visibleFields=fields.filter(([k])=>!connected||!["status","collection","valuation","shelf","rating"].includes(k));
  const optionsFor=(k,opts,all)=>[{id:"",name:all||"All"},...(opts||values(k)).filter(x=>(x.id||x)!=="").map(x=>typeof x==="string"?{id:x,name:x}:x)];
  const modeOptions=optionsFor("mode",modes.filter(x=>x.id!=="all"),"All Books");
  const sortOptions=optionsFor("sort",sorts.filter(x=>x.id!=="title"),"Title A–Z");
  const sourceOptions=optionsFor("source",sources,"My Library");
  const selected=(opts,id)=>opts.find(x=>x.id===id)?.name||opts[0].name;
  const active=visibleFields.filter(([k])=>!["sort","mode"].includes(k)&&!!f[k]);
  const draft = draftFilters;
  const draftShared = !limited && !!draft.source;
  const draftKnown = !draftShared || (connected && !inventory.message && !inventory.hasMore);
  const draftVisible = !draftShared ? books : !draftKnown ? [] :
    draft.source==="all"?combined:draft.source==="shared"?inventory.rows:inventory.rows.filter(b=>b.sourceId===draft.source);
  const draftAllowed=allowedFilters(limited,draft.source,inventory.sources);
  const draftFields=fields.filter(([k])=>!draftShared||!["status","collection","valuation","shelf","rating"].includes(k));
  const draftOptions=(k,v)=>k==="mode"?draftAllowed.modes:k==="sort"?draftAllowed.sorts.slice(1):k==="year"?
    [...new Set(draftVisible.map(b=>String(b.published||"").match(/\d{4}/)?.[0]).filter(Boolean))].sort().reverse():v||values(k,draftVisible);
  const draftTotal=filters&&draftKnown?library({...data,books:draft.origin&&draft.origin===f.origin?visible:draftVisible},
    draft.search,draft,draft.sort,limited,books).length:null;
  const draftShow=draftTotal===null?"Show Books":draftTotal===1?"Show 1 Book":"Show "+draftTotal+" Books";
  const glyph={search:"M21 21l-5-5m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0",scan:"M3 8V3h5m8 0h5v5m0 8v5h-5M8 21H3v-5M7 7v10m3-10v10m4-10v10m3-10v10",filter:"M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-6 2v4",close:"M6 6l12 12M18 6 6 18"};
  const icon=(name)=><Svg width={20} height={20} viewBox="0 0 24 24"><Path d={glyph[name]} fill="none" stroke={t.ink} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"/></Svg>;
  const quick=(label,name)=> <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={()=>{closeSuggestions();choose(name)}} hitSlop={5} style={({pressed})=>({...pillStyle(t,{pressed}),flex:1,minWidth:0})}><Text style={pillText(t)}>{name==="source"?sourceName:name==="mode"?selected(modeOptions,f.mode):selected(sortOptions,f.sort)} ▾</Text></Pressable>;
  const pagerButton=(label,value,isCurrent,disabled)=> <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{selected:!!isCurrent,disabled:!!disabled}} disabled={disabled} onPress={()=>go(value)} style={{width:32,height:32,borderRadius:16,alignItems:"center",justifyContent:"center",backgroundColor:isCurrent?t.action:"transparent",opacity:disabled?.3:1}}><Label color={isCurrent?t.actionInk:t.ink} bold={isCurrent}>{label==="Previous Page"?"‹":label==="Next Page"?"›":label}</Label></Pressable>;
  const pager=<View testID="library-pagination" style={{backgroundColor:t.paper,paddingVertical:3,borderBottomWidth:1,borderColor:t.line}}>
    <View style={{...row,gap:2,justifyContent:"center"}}>
      {pagerButton("Previous Page",p.page-1,false,p.page<=1)}
      {R.libraryPageLinks(p.page,p.pages).map((n,i)=>n?pagerButton(String(n),n,n===p.page,false):<Label key={"gap"+i}>…</Label>)}
      {pagerButton("Next Page",p.page+1,false,p.page>=p.pages)}
    </View>
    <Label style={{textAlign:"center",fontSize:12}}>Showing {p.start}–{p.end} Of {p.total}{connected&&inventory.hasMore?" Loaded":""} Books</Label>
  </View>;
  function go(n) {
    jump(n);
    resetPosition();
    remember({ page: n, offset: 0 });
  }
  return (
    <View style={{ ...fill, paddingHorizontal: 10 }}>
      <View style={{...row,gap:6,paddingTop:3}}>
        <View style={{...row,...fill,gap:5,borderWidth:1,borderColor:t.border,backgroundColor:t.card,borderRadius:11,minHeight:40,paddingHorizontal:8}}>
          {icon("search")}
          {!limited&&<SearchISBNStatus status={isbnSearchStatus(f.search)} theme={t}/>}
          <TextInput accessibilityLabel="Search books" returnKeyType="search" value={f.search||""} placeholder={limited?"Search title or author":"Search books"} placeholderTextColor={t.ink+"88"} style={{...fill,color:t.ink,fontSize:15,minHeight:40,paddingVertical:3,...(!limited&&isbnSearchStatus(f.search)?{textAlign:"right"}:null)}}
            onFocus={()=>{clearTimeout(blurTimer.current);suggest(true)}} onBlur={()=>{clearTimeout(blurTimer.current);blurTimer.current=setTimeout(closeSuggestions,180)}} onSubmitEditing={()=>{closeSuggestions();resetPosition()}} onChangeText={search=>{suggest(true);update({search})}}/>
          {!!f.search&&<Pressable accessibilityLabel="Clear search" onPress={()=>update({search:""})} hitSlop={5}>{icon("close")}</Pressable>}
          {!limited&&<Pressable accessibilityRole="button" accessibilityLabel="Scan" onPress={()=>{closeSuggestions();scanner(true)}} hitSlop={5}>{icon("scan")}</Pressable>}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={limited?"Browse":"Filters"} onPress={()=>{closeSuggestions();setDraftFilters({...f});expand(true)}} style={{width:42,height:40,borderRadius:10,backgroundColor:active.length?t.line:t.card,borderWidth:1,borderColor:t.border,alignItems:"center",justifyContent:"center"}}>{icon("filter")}</Pressable>
      </View>
      {!startupPending&&!limited&&typing&&f.search?.trim().length>=3&&account?.getIdToken&&<LookupNotice screen="suggestions"/>}
      {!startupPending && typing && f.search?.trim().length >= 2 && (
        <LibrarySuggest
          text={f.search}
          account={account}
          limited={limited}
          scope={visible}
          all={combined}
          boxedSets={boxedMatches}
          pick={selectSuggestion}
          close={closeSuggestions}
        />
      )}
      <View style={{...row,gap:5,paddingVertical:4}}>
        {!limited&&!startupPending&&quick("Library Source","source")}{quick("Collection","mode")}{quick("Sort","sort")}
      </View>
      {!!active.length&&<View style={{...wrap,gap:4,paddingBottom:3}}>{active.map(([k,l,v,all])=><Pressable accessibilityLabel={"Remove "+l+" filter"} onPress={()=>update({[k]:""})} key={k} style={{backgroundColor:t.line,borderRadius:10,paddingVertical:4,paddingHorizontal:7}}><Label style={{fontSize:12}}>{selected(optionsFor(k,v,all),f[k])} ×</Label></Pressable>)}</View>}
      {!!f.origin&&<Label bold>{origin?f.by==="author"?"By "+origin.author:"Matches for "+origin.title:inventory.message||"This match is no longer available."}</Label>}
      {Object.values(f).some(Boolean)&&<View style={{...row,justifyContent:"flex-end",gap:8}}>{connected&&<Pressable onPress={inventory.refresh}><Label style={{fontSize:12}}>Refresh</Label></Pressable>}<Pressable onPress={()=>update(null)}><Label style={{fontSize:12}}>Clear Filters</Label></Pressable></View>}
      {connected&&!!inventory.message&&<Label>{inventory.message}</Label>}
      {connected&&inventory.hasMore&&<Button small disabled={inventory.loadingMore} onPress={inventory.loadMore}>{inventory.loadingMore?"Loading Shared Books…":"Load More Shared Books"}</Button>}
      {!!choice&&<PopupChoice label={choice==="source"?"Library Source":choice==="mode"?"Collection":"Sort"} options={choice==="source"?sourceOptions:choice==="mode"?modeOptions:sortOptions} value={choice==="source"?f.source:choice==="mode"?f.mode==="all"?"":f.mode:f.sort==="title"?"":f.sort} choose={v=>choice==="source"?switchSource(v):update({[choice]:v})} close={()=>choose("")}/>}
      {filters&&<Popup title={limited?"Browse Library":"Advanced Search"} close={()=>expand(false)} top actionAlignment="space-between"
        actions={<><Button small tone="soft" onPress={()=>setDraftFilters({})}>Clear Filters</Button><Button tone="save" onPress={()=>{expand(false);if(JSON.stringify(draft)!==JSON.stringify(f))update(draft,true)}}>{draftShow}</Button></>}>
        {!limited&&!startupPending&&<Select title="Library Source" value={draft.source} all="My Library" options={sources} set={source=>setDraftFilters(source?{source}:{})}/>}
        {draftFields.map(([k,l,v,all])=><Select key={k} title={l} all={all} value={k==="mode"&&draft[k]==="all"||k==="sort"&&draft[k]==="title"?"":draft[k]} options={draftOptions(k,v)} set={x=>setDraftFilters(old=>({...old,[k]:x}))}/>)}
      </Popup>}
      <FlatList
        {...pageScroll.props}
        initialNumToRender={pageScroll.origin.current ? 26 : 11}
        stickyHeaderIndices={[1]}
        ListHeaderComponent={
          !typing && !f.origin ? (
            <View testID="library-shortcuts" style={{ ...row, gap: 5, paddingVertical: 5,flexWrap:shortcutLayout.twoColumns?"wrap":"nowrap",alignItems:"stretch" }}>
              {tools.map(([label, act]) => (
                <LibraryShortcut key={label} label={label} {...shortcutLayout} onPress={() => {
                  remember({ offset: offset.current, page: p.page });
                  act();
                }} />
              ))}
            </View>
          ) : <View/>
        }
        key={p.page}
        data={[{_ttcPager:true},...(p.page===1?boxedMatches.map(set=>({_ttcBox:set})):[]),...(p.total?p.items:boxedMatches.length?[]:[{_ttcEmpty:true}])]}
        keyExtractor={item=>item._ttcPager?"__pager":item._ttcEmpty?"__empty":item._ttcBox?"box:"+item._ttcBox.id:recordKey(item)}
        renderItem={({ item }) =>
          item._ttcPager ? pager : item._ttcBox ? <Card compact gap={3}>
            <Pressable accessibilityRole="button" accessibilityLabel={item._ttcBox.name+" · Boxed Set"} onPress={()=>openBox(item._ttcBox)} style={{...row,justifyContent:"space-between"}}>
              <View style={fill}><Label bold>{item._ttcBox.name}</Label><Label style={{fontSize:12}}>Boxed Set · {item._ttcBox.members.length} {item._ttcBox.members.length===1?"book":"books"}{item._ttcBox.isbn?" · ISBN "+item._ttcBox.isbn:""}</Label></View><Label color={t.accentInk||t.ink}>›</Label>
            </Pressable>
          </Card> : item._ttcEmpty?<Label>{connected&&inventory.message?inventory.message:"No books match this search."}</Label>: item.sourceId ? (
            <SharedResult
              onOpen={()=>{if(item.proof?.until<=Date.now())return inventory.expire();remember({offset:offset.current,page:p.page});open("Book Details",{snapshot:item,shared:true})}}
              book={item}
              key={recordKey(item)}
              index={index}
              choose={matches}
              expire={inventory.expire}
            />
          ) : (
            <View>
              <BookRow
                book={item}
                showLink={!limited}
                titleMatch={<Indicators only="book" book={item} index={index} choose={matches} />}
                authorMatch={<Indicators only="author" book={item} index={index} choose={matches} />}
                rating={
                  quarterRating(item.rating) > 0 && (
                    <Rating value={quarterRating(item.rating)} size={20} />
                  )
                }
                action={() => {
                  remember({ offset: offset.current, page: p.page });
                  open("Book Details", { id: item.id });
                }}
              />
            </View>
          )
        }
      />
    </View>
  );
}
const collection = {
  owned: "Owned",
  tbr: "To Be Read",
  wishlist: "Wishlist",
  bookClub: "Book Club",
  borrowed: "Borrowed",
  lendable: "Lendable",
  signed: "Signed Copy",
  firstEdition: "First Edition",
  arc: "Advance Reader Copy",
};
const labels = {
  ...Object.fromEntries(R.fields),
  format: "Format",
  status: "Reading Status",
  asin: "ASIN",
  digitalPlatform: "Digital Platform",
  narrator: "Narrator",
  durationMinutes: "Duration (Minutes)",
  listeningMinutes: "Listening Position (Minutes)",
  listeningPercent: "Listening Progress (%)",
  currentPage: "Current Page",
  notes: "Thoughts & Feelings",
  quotes: "Favorite Quotes",
  borrowedSource: "Borrowed From",
  returnDueDate: "Return Due Date",
  price: "Purchase Price",
  signatureType: "Signature Type",
  signedBy: "Signed By",
  signedDate: "Date Signed",
  signingEvent: "Signing Event",
  signatureNotes: "Signature Notes",
  retailValue: "Original Retail Price",
  marketValue: "Market Value",
  replacementValue: "Replacement Cost",
  valuationSource: "Valuation Source",
  valuationDate: "Valuation Date",
  valuationNotes: "Valuation Notes",
  boxedSet: "Boxed Set",
  rating: "Personal Rating",
};
const numeric = [
  "durationMinutes",
  "currentPage",
  "pages",
  "listeningMinutes",
  "listeningPercent",
  "rating",
  "price",
  "replacementValue",
  "marketValue",
  "retailValue",
];
function EditorToggle({title,on,set}) {
  return <View style={{...row,gap:4,justifyContent:"space-between"}}>
    <Label style={{flex:1,fontSize:13}}>{title}</Label>
    <Rocker label={title} on={!!on} set={set}/>
  </View>;
}
function ReadingHistorySession({book:b,session:r,limited,current}){
 const {t}=useApp(),[expanded,setExpanded]=useState(false);
 const daily=limited?[]:Object.entries(r.daily||{}).sort(([a],[z])=>a.localeCompare(z));
 const progress=current&&!limited?(media(b)==="audio"?listeningText(b.durationMinutes,b.listeningMinutes,b.listeningPercent):
  b.currentPage!==undefined&&b.currentPage!==null&&b.currentPage!==""?"Page "+b.currentPage+(Number(b.pages)>0?" of "+b.pages:""):""):"";
 return <View style={{borderTopWidth:1,borderTopColor:t.line,paddingTop:4,gap:3}}>
  <Label bold style={{fontSize:13}}>{r.started||"Unknown start"} – {r.abandoned?"Did Not Finish":r.finished||(current?"Reading":"In Progress")}</Label>
  {!!progress&&<Label style={{fontSize:13}}>{progress}</Label>}
  {!limited&&!!r.note&&<Label style={{fontSize:13}}>{r.note}</Label>}
  {!limited&&!!daily.length&&<Pressable accessibilityRole="button" accessibilityState={{expanded}} onPress={()=>setExpanded(v=>!v)} style={{paddingVertical:8}}>
   <Label bold style={{fontSize:13}}>{expanded?"Hide Daily Reading Entries":"View Daily Reading Entries"} ({daily.length}) {expanded?"▴":"▾"}</Label>
  </Pressable>}
  {expanded&&daily.map(([k,v])=><Label key={k} style={{fontSize:13}}>{k} · {v?.state||"Read"} {v?.audio||v?.minutes!=null?
   listeningText(b.durationMinutes,v.minutes,v.progress):v?.progress!=null&&v.progress!==""?v.progress+" pages":""}</Label>)}
 </View>;
}
export function Details() {
  const { route, open, data, limited, readOnly, t,startupPending } = useApp(),
    b = route.snapshot || data.books.find((x) => x.id === route.id);
  const {back,trip}=useApp();
  const closeShared=React.useRef(back);
  closeShared.current=back;
  React.useEffect(()=>{
    if(!route.shared)return;
    const close=()=>closeShared.current(true);
    const timer=setTimeout(close,Math.max(0,(route.snapshot?.proof?.until??Date.now()+90000)-Date.now()));
    const sub=AppState.addEventListener("change",state=>{if(state!=="active")close()});
    return ()=>{clearTimeout(timer);sub.remove()};
  },[route.shared,route.snapshot]);
  if (!b) return <Label>Book unavailable</Label>;
  const personal = !limited && !readOnly && !route.snapshot;
  const type = personal && editionType(b);
  const link = type && R.editionAddress(b.editionUrl);
  const sets = personal ? setsForBook(data.settings,b) : [];
  const rating = quarterRating(b.rating);
  const audio = media(b) === "audio";
  return (
    <Body compact
        actions={!readOnly && !route.snapshot && (
          <>
            <Button compact icon="edit" onPress={() => open("Edit Book", { id: b.id })}>
              Edit
            </Button>
            {!limited && (
              <>
                {data.settings.trackReadingLog !== false && (
                  <Button compact icon="books"
                    onPress={() => open("Daily Reading Log", { id: b.id })}
                  >
                    Log Reading
                  </Button>
                )}
                {!!link && (
                  <Button compact onPress={() => launchEdition(b)}>
                    {"Open " + type}
                  </Button>
                )}
                {!!type && (
                  <Button compact tone="soft" onPress={() => open("Title Link", { id: b.id })}>
                    {link ? "Edit Link" : "Add " + type + " Link"}
                  </Button>
                )}
              </>
            )}
          </>
        )}
      >
      {route.shared&&<Label bold>{b.sourceName}</Label>}
      {route.shared&&typeof b.sharedOwnerRating==="number"&&Number.isInteger(b.sharedOwnerRating*4)&&b.sharedOwnerRating>0&&b.sharedOwnerRating<=5&&<Label bold>{(b.sourceName||"Library owner")+" rated this · "+b.sharedOwnerRating.toFixed(2)+" / 5"}</Label>}
      <Card compact gap={5}>
        <View style={row}>
          {route.shared?<Cover book={b}/>:<Preview book={b} compact />}
          <View style={fill}>
            <Label big literary style={{fontSize:18}}>{b.title}</Label>
            <Label style={{fontSize:14,marginTop:3}}>{b.author || "Unknown author"}</Label>
            <CoverSourceLink book={b}/>
          </View>
        </View>
        <Badges book={b} />
        {personal&&trip&&!startupPending&&!!isbnKey(b.isbn)&&<Button onPress={()=>{
          const entry=recordScan(trip,b.isbn,tripIndex(trip,data.books));
          if(entry)open("Before You Buy",{shopISBN:entry.book.isbn});
          else Alert.alert("End the current shopping trip before checking more books.");
        }}>Before You Buy</Button>}
        {personal&&<CatalogCoverContribution book={b}/>}
      </Card>
      {personal && !route.shared && personalCopy(b) && <StoryOfThisCopy key={b.id} book={b} focusEvent={route.memoryEventId} />}
      {!route.shared&&<><Card compact gap={5}>
        <View style={{alignItems:"center",gap:2}}>
          <Label big style={{textAlign:"center",fontSize:15,fontFamily:undefined}}>{"Personal Rating · " + rating.toFixed(2) + " / 5.00"}</Label>
          <Rating value={rating} size={44} />
        </View>
        <View style={{borderTopWidth:1,borderTopColor:t.line,paddingTop:5,gap:2}}>
          <Label bold style={{fontSize:14}}>Community Rating: Not Available Yet</Label>
          <Label style={{fontSize:13}}>
          Community ratings are coming soon. An average will appear after at
          least 5 different readers contribute a rating.
          </Label>
        </View>
      </Card>
      </>}
      {R.ownsCopy(b) && b.signed && !!b.signaturePhoto && (
        <Card compact gap={5} title="Signature Photo">
          <Preview book={b} signature compact />
        </Card>
      )}
      {!route.shared&&R.canValueCopy(b) && <SupportingRecords book={b} />}
      <Card compact gap={5} title="Book Details">
        {media(b) === "audio" && <AudioDetails book={b} />}
        {Object.entries(labels).map(([k, l]) => {
          if (audio && ["pages", "currentPage"].includes(k)) return null;
          if (k === "asin" && !R.supportsASIN(b)) return null;
          if (k === "boxedSet" && sets.some((s) => R.setKind(s) === "box"))
            return null;
          if (k === "isbn" && R.isbnNotIssued(b))
            return (
              <DetailField key={k} title="ISBN"><DetailValue value="No ISBN Issued"/></DetailField>
            );
          if (
            [
              "title",
              "author",
              "rating",
              "durationMinutes",
              "listeningPercent",
              "listeningMinutes",
            ].includes(k) ||
            (!R.ownsCopy(b) &&
              [
                "shelf",
                "acquired",
                "signedBy",
                "signatureType",
                "signatureNotes",
                "signedDate",
                "signingEvent",
              ].includes(k)) ||
            (!R.canValueCopy(b) && /Value|valuation/.test(k)) ||
            (!R.canRecordPrice(b) && k === "price")
          )
            return null;
          let v = k === "genre" ? R.bookGenres(b).join(", ") : b[k];
          if (v == null || !String(v).trim()) return null;
          if (
            [
              "price",
              "marketValue",
              "retailValue",
              "replacementValue",
            ].includes(k)
          )
            v = Number.isFinite(Number(v))
              ? Number(v).toLocaleString("en-US", {
                  style: "currency",
                  currency: "USD",
                })
              : "Not Available";
          return v != null && v !== "" ? (
            <DetailField key={k} title={l} identifier={["isbn","asin"].includes(k)} wide={["notes","quotes","signatureNotes","valuationNotes"].includes(k)}>
              {k === "isbn" ? <ISBNLine compact detail value={v}/> : k === "asin" ? <ASINLine compact detail value={v}/> : (
                <DetailValue wide={["notes","quotes","signatureNotes","valuationNotes"].includes(k)} value={k === "published" ? publicationDateLabel(v) : String(v)}/>
              )}
            </DetailField>
          ) : null;
        })}
        {sets.map((s) => (
          <View key={s.id} style={{gap:3}}>
            <Label bold>
              {R.setKind(s) === "box" ? "Boxed Set" : "Series Checklist"}
            </Label>
            <Button compact
              tone="soft"
              onPress={() => open(setDetailRoute(s), { id: s.id })}
            >
              {s.name}
            </Button>
          </View>
        ))}
      </Card>
      {personal && !startupPending && <MatchSummary book={b} />}
      {route.shared?(b.sharedLastRead?<Label>Last read · {b.sharedLastRead}</Label>:null):<Card compact gap={5} title={limited ? "Reading Dates" : "Reading History"}>
        {!b.readings?.length && <Label style={{fontSize:13}}>No reading dates recorded.</Label>}
        {(limited ? (b.readings || []).slice(-1) : b.readings || []).map(
          (r,i)=><ReadingHistorySession key={i+":"+(r.started||"")} book={b} session={r} limited={limited}
            current={i===(b.readings||[]).length-1 && b.status==="Reading" && !r.finished && !r.abandoned}/>,
        )}
      </Card>}
    </Body>
  );
}
export function Editor({checklistEntry}={}) {
  const [publication, editPublication] = useState(false);
  const [session, setSession] = useState(null);
  const { trip, limited, plan, data, account, route:activeRoute, save, back, busy, guard, t, nextScan } = useApp();
  const route=checklistEntry?{seed:checklistEntry.seed,onlineEdition:checklistEntry.onlineEdition}:activeRoute;
  const [screenshotImport,setScreenshotImport]=useState(!!route.screenshotImport);
  const previous = data.books.find((b) => b.id === route.id);
  const purchase=route.shopPurchase&&trip?.cart.get(route.shopPurchase);
  const amount=purchase?cents(purchase.price):null;
  const init = () => ({
    id: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2),
    added: new Date().toISOString(),
    rating: 0,
    owned: false,
    language: "English",
    status: "Not started",
    readings: [],
    ...route.seed,
    ...previous,
    ...(purchase&&previous?.wishlist?{owned:true,wishlist:false,acquired:today(),...(amount===null?{}:{price:amount/100})}:{}),
  });
  const [collectionsOpen, setCollectionsOpen] = useState(false);
  const [wheelActive,setWheelActive]=useState(false);
  const [scanned, setScanned] = useState(route.scannedISBN || "");
  const [b, set] = useState(init),
    [camera, show] = useState(""),
    [date, pick] = useState(""),
    [members, select] = useState(() =>
      R.collectionState(data.settings)
        .filter((c) => c.bookIds.includes(b.id))
        .map((c) => c.id),
    );
  const [isbnLooking,lookingISBN]=useState(false);
  const isbnLookup=React.useRef(null);
  React.useEffect(()=>()=>{isbnLookup.current?.abort();isbnLookup.current=null;},[]);
  const [record, editRecord] = useState(null);
  const [document, setDocument] = useState(null);
  const pendingPhoto = React.useRef(null);
  const photograph = (value) => {
    pendingPhoto.current = value;
    setDocument(value);
  };
  const correction = React.useRef(null);
  const attemptedCover = React.useRef(false);
  const baseline = React.useRef({ b, members });
  const foundProof=useLoadedFoundCover(b);
  const foundApproval=useFoundCoverApproval({book:b,saved:previous,loaded:foundProof.loaded,
    onApplied:(applied,original)=>{
      // Apply only the approved cover. Keep other changes in the editor
      // unsaved, with the normal Cancel/Save behavior and dirty guard.
      const oldBaseline=baseline.current.b;
      const nextBaseline=mergeAppliedCoverDraft(oldBaseline,original,applied);
      baseline.current={...baseline.current,b:nextBaseline};
      set(old=>old===oldBaseline?nextBaseline:mergeAppliedCoverDraft(old,original,applied));
    }});

  const dirty =
    !!purchase || !!route.seed?.title ||
    b !== baseline.current.b ||
    members !== baseline.current.members;
  guard.current = document
    ? () => photograph(null)
    : record
      ? () => editRecord(null)
      : publication
        ? () => editPublication(false)
        : camera
          ? () => show("")
          : session
            ? () => setSession(null)
            : checklistEntry
              ? () => dirty ? Alert.alert("Discard unsaved book?",undefined,[{text:"Cancel"},{text:"Discard",style:"destructive",onPress:checklistEntry.cancel}]) : checklistEntry.cancel()
              : dirty ? "dirty" : null;
  const patch = (v) =>
    set((old) => {
      const next = { ...old, ...v };
      if (v.signed === false) R.clearSignatureDetails(next);
      if (
        !v.replacementQuote &&
        [
          "isbn",
          "noISBN",
          "edition",
          "format",
          "signed",
          "firstEdition",
          "arc",
          "title",
          "author",
          "replacementValue",
        ].some((k) => next[k] !== old[k])
      )
        delete next.replacementQuote;
      return next;
    });
  const change = (k, v) => {
    if(k==="isbn"){isbnLookup.current?.abort();isbnLookup.current=null;lookingISBN(false);}
    patch({[k]:v});
  };
  function applyScreenshot(changes){
    const finish=()=>{isbnLookup.current?.abort();isbnLookup.current=null;lookingISBN(false);patch(changes);setScreenshotImport(false);};
    if(changes.isbn&&!previous&&route.duplicateApprovedISBN!==changes.isbn&&existingISBNBooks(data.books,changes.isbn).length){
      Alert.alert("ISBN Already In Your Library","Review your existing copies before adding another.",[
        {text:"Cancel",style:"cancel"},{text:"Add Another Copy",onPress:finish}
      ]);
      return;
    }
    finish();
  }
  async function findManualISBN(){
    const isbn=cleanISBN(b.isbn||"");
    if(limited||isbnLooking||!validISBN(isbn))return;
    Keyboard?.dismiss?.();
    const controller=new AbortController();isbnLookup.current?.abort();isbnLookup.current=controller;lookingISBN(true);
    try{
      const canonical=normISBN(isbn);
      const result=await lookupPage(account,canonical,"isbn","",{review:true,expand:true,signal:controller.signal});
      if(controller.signal.aborted||isbnLookup.current!==controller)return;
      const matches=(result.candidates||result.rows||[]).filter(x=>x.title&&x.isbn&&normISBN(x.isbn)===canonical);
      if(!matches.length){Alert.alert("No Matching Book","Check the ISBN or search by title. Your manual entry is unchanged.");return;}
      const apply=match=>{
        if(controller.signal.aborted)return;
        const seed=bookSeed(match,!!match.matchingLinks);
        set(old=>{
          if(normISBN(old.isbn||"")!==canonical)return old;
          const additions=Object.fromEntries(Object.entries(seed).filter(([key,value])=>key!=="isbn"&&value!==undefined&&(old[key]===undefined||old[key]===""||old[key]===null)));
          return {...old,...additions,isbn:canonical,noISBN:false};
        });
      };
      if(matches.length===1)apply(matches[0]);
      else Alert.alert("Choose Matching Edition","Existing draft fields will be kept.",[...matches.slice(0,2).map(x=>({text:x.title+(x.format?" · "+x.format:""),onPress:()=>apply(x)})),{text:"Cancel",style:"cancel"}]);
    }catch{if(!controller.signal.aborted&&isbnLookup.current===controller)Alert.alert("ISBN Search Unavailable","Try again or continue entering the book manually.");}
    finally{if(isbnLookup.current===controller){isbnLookup.current=null;lookingISBN(false);}}
  }
  async function commit(again = false) {
    const draft = { ...b };
    if(route.shopPurchase&&draft.price!==undefined&&draft.price!==""&&draft.price!==null&&cents(String(draft.price))===null)
      return Alert.alert("Check price","Use dollars and up to two decimal places.");
    if(route.shopPurchase&&(!purchase||!R.ownsCopy(draft)||draft.wishlist||
       isbnKey(draft.isbn)!==route.shopPurchase||(route.id&&(!previous?.wishlist||previous.borrowed||previous.owned||isbnKey(previous.isbn)!==route.shopPurchase))))
      return Alert.alert("Check purchase","Confirm ownership and the original ISBN, or go back to the cart and review this item again.");
    if (media(draft) === "audio") {
      for (const k of ["durationMinutes", "listeningMinutes"]) {
        if (
          draft[k] != null &&
          draft[k] !== "" &&
          (!Number.isSafeInteger(Number(draft[k])) ||
            draft[k] < 0 ||
            draft[k] > 599999)
        )
          return Alert.alert("Enter a time under 10,000 hours.");
      }
      if (
        Number(draft.durationMinutes) > 0 &&
        Number(draft.listeningMinutes) > Number(draft.durationMinutes)
      )
        return Alert.alert("Reading progress exceeds the total duration.");
    }
    for (const k of numeric)
      if (draft[k] !== previous?.[k] && draft[k] != null && draft[k] !== "") {
        const n = Number(draft[k]);
        if (
          !Number.isFinite(n) ||
          n < 0 ||
          (k === "rating" && (n > 5 || !Number.isInteger(n * 4)))
        )
          return Alert.alert("Check " + labels[k]);
        draft[k] = n;
      }
    // A status change is not a dated reading session; preserve existing history.
    const selectedSets =
      limited || route.memberLink
        ? {}
        : await chooseSets(data, draft, previous,checklistEntry?(checklistEntry.field==="boxedSet"?"series":"boxedSet"):undefined);
    if (!selectedSets) return;
    const mutate=(d) => {
        updateBook(d, draft, previous);
        applySets(d, draft.id, selectedSets);
        if (route.memberLink) attachMember(d, route.memberLink, draft.id);
        for (const c of R.collectionState(d.settings)) {
          const ids = new Set(c.bookIds);
          if (members.includes(b.id)) ids.add(b.id);
          else ids.delete(b.id);
          c.bookIds = [...ids];
        }
      };
    if(checklistEntry){await checklistEntry.commit(draft,mutate,again);return;}
    const ok=await save(mutate,
      limited &&
        scanned &&
        draft.isbn &&
        normISBN(scanned) === normISBN(draft.isbn) &&
        normISBN(previous?.isbn || "") !== normISBN(scanned)
        ? b.id
        : undefined,
    );
    if (ok) {
      if(route.shopPurchase)settle(trip,route.shopPurchase,draft);
      guard.current = null;
      if (!limited && (again || route.rapid)) nextScan(again);
      else back(true);
    }
  }
  if (document && record)
    return (
      <CoverCamera
        source={document.source}
        detectEdges={false}
        accent={t.green}
        onClose={() => photograph(null)}
        onApply={async (data) => {
          const attachment = await documentPhoto(document.name, data);
          if (pendingPhoto.current !== document) return;
          editRecord((old) =>
            old && old.id === record.id ? { ...old, attachment } : old,
          );
          photograph(null);
        }}
      />
    );
  if (record)
    return (
      <Body compact>
        <Evidence
          book={b}
          change={change}
          item={record}
          edit={editRecord}
          photo={photograph}
        />
      </Body>
    );
  if (publication)
    return (
      <Publication
        value={b.published}
        cancel={() => editPublication(false)}
        apply={(value) => {
          if (value !== (b.published ?? "")) change("published", value);
          editPublication(false);
        }}
      />
    );
  if (camera === "isbn")
    return (
      <ISBNScanner
        accent={t.green}
        onClose={() => show("")}
        onScan={(isbn) => {
          setScanned(isbn);
          patch({ isbn, noISBN: false });
          show("");
        }}
      />
    );
  if (camera)
    return (
      <BookCoverEditor
        source={camera.source}
        signature={camera.signature}
        startInCrop={camera.manualCrop}
        getCachedSource={!camera.signature&&camera.source===b.cover
          ? url=>url===b.cover?existingCoverForEdit(account,data,b):null
          : undefined}
        accent={t.green}
        setDraft={set}
        onClose={() => show("")}
      />
    );
  const field = (k) =>
    k === "currentPage" ? (
      <PageRoller key={k} value={b[k]} total={b.pages} set={v=>change(k,v)} theme={t}
        editable={checklistEntry?.field!==k} onInteractionChange={setWheelActive}/>
    ) : k === "signatureType" ? (
      <Select compact key={k} title={labels[k]} all="Choose Signature Type"
        options={signatureTypeOptions(b[k])} value={b[k]} set={v=>change(k,v)}/>
    ) : k === "published" ? (
      <View key={k} style={{...row,flexWrap:"wrap",gap:4}}>
        <Label bold style={{flex:1,fontSize:13}}>Publication Date</Label>
        <Button compact tone="soft" icon="calendar" onPress={() => editPublication(true)}>
          {publicationDateLabel(b.published)}
        </Button>
      </View>
    ) : ["signedDate", "valuationDate", "returnDueDate", "acquired"].includes(
        k,
      ) ? (
      <View key={k} style={{...row,flexWrap:"wrap",gap:4}}>
        <Label bold style={{flex:1,fontSize:13}}>{labels[k]}</Label>
        <View style={{...row,gap:4}}>
          <Button compact tone="soft" icon="calendar" accessibilityLabel={"Choose "+labels[k]} onPress={() => {Keyboard?.dismiss?.();pick(k);}}>
            {b[k] || "Choose Date"}
          </Button>
          {!!b[k] && (
            <Button compact tone="plain" onPress={() => change(k, "")}>
              Clear
            </Button>
          )}
        </View>
      </View>
    ) : (
      <Field compact
        key={k}
        title={labels[k]}
        numeric={numeric.includes(k)}
        value={b[k]}
        editable={checklistEntry?.field!==k}
        multiline={/notes|quotes/i.test(k)}
        set={(v) => change(k, v)}
      />
    );
  const pair=(...keys)=><View style={{flexDirection:"row",alignItems:"flex-start",gap:6}}>
    {keys.map(k=><View key={k} style={{flex:k==="series"?2:1,minWidth:0}}>{field(k)}</View>)}
  </View>;
  const flag = (k) => (
    <EditorToggle
      key={k}
      title={collection[k]}
      on={b[k]}
      set={(v) =>
        patch({
          [k]: v,
          ...(v && k === "owned"
            ? { borrowed: false, wishlist: false }
            : v && ["borrowed", "wishlist"].includes(k)
              ? { owned: false, lendable: false }
              : {}),
        })
      }
    />
  );
  const collectionKeys = ["owned", "tbr", "wishlist", "borrowed", "bookClub"];
  const customGroups = R.collectionState(data.settings);
  const selection = [
    ...collectionKeys.filter(k => b[k]).map(k => collection[k]),
    ...(b.status === "Finished" ? ["Already Read"] : []),
    ...customGroups.filter(c => members.includes(c.id)).map(c => c.name),
  ].join(" · ") || "Select Collections";
  const valuationFields = (
    <>
      {!limited && R.canValueCopy(b) && (
        <Card compact gap={5} title="Optional Valuation">
          {pair("retailValue","marketValue")}
          {[
            "replacementValue",
            "valuationSource",
            "valuationDate",
            "valuationNotes",
          ].map(field)}
          <Replacement book={b} patch={patch} />
        </Card>
      )}
      {!limited && R.canValueCopy(b) && (
        <Evidence
          book={b}
          change={change}
          item={null}
          edit={editRecord}
          photo={photograph}
        />
      )}
    </>
  );
  const audio = media(b) === "audio";
  return (
    <Body compact scrollEnabled={!wheelActive} actions={<>
        <Button compact icon="check"
          tone="save"
          disabled={!!session || !dirty || busy}
          onPress={() => commit()}
        >
          {previous ? "Save" : "Save & Finish"}
        </Button>
        {!limited && !previous && !route.memberLink && !route.shopPurchase && (
          <Button compact icon="plus" tone="save"
            disabled={!!session || busy || !dirty}
            onPress={() => commit(true)}
          >
            {checklistEntry?"Save & Add Next":"Save & Next"}
          </Button>
        )}
        {previous && (
          <Button compact icon="trash"
            disabled={busy}
            tone="mutedDanger"
            onPress={() =>
              Alert.alert("Delete Book?", b.title, [
                { text: "Cancel" },
                {
                  text: "Delete",
                  style: "destructive",
                  onPress: async () => {
                    if (await save((d) => removeBook(d, b.id)))
                      back(true, route.fromDetails ? 2 : 1);
                  },
                },
              ])
            }
          >
            Delete
          </Button>
        )}
      </>}>
        {checklistEntry&&<Label big>Add Book · {checklistEntry.seed[checklistEntry.field]}</Label>}
        {route.insurance && (
          <>
            <Label big literary>{b.title}</Label>
            {valuationFields}
          </>
        )}
        {!previous && (
          <Button compact tone="soft"
            disabled={limited && data.used >= (plan?.limits||freeMobileLimits).savedIsbnScans}
            onPress={() => show("isbn")}
          >
            Open Scanner
          </Button>
        )}
        <Card compact gap={5}>
          {!limited&&<LookupNotice screen="editor"/>}
          {screenshotImport?<ScreenshotDetails book={b} lockedField={checklistEntry?.field}
            close={()=>setScreenshotImport(false)}
            apply={applyScreenshot}/>
            :<Button compact tone="soft" onPress={()=>setScreenshotImport(true)}>Import Book Details from Screenshot</Button>}
          <View style={row}>
            <Cover book={b} width={74} onImageLoad={foundProof.onImageLoad} onImageError={foundProof.onImageError} />
            <View style={{ ...fill, gap: 4 }}>
              <PhotoButtons compact book={b} patch={patch} show={show} />
              <CoverSourceLink book={b}/>
              {!limited&&<ApplyFoundCoverButton approval={foundApproval}/>}
            </View>
          </View>
          {!limited && (
            <CoverLookup compact
              book={b}
              set={set}
              seed={route.seed}
              automatic={!previous && route.onlineEdition}
              attempted={attemptedCover}
              correction={correction}
              loadedFoundCover={foundProof.loaded}
              foundApproval={foundApproval}
              choosePersonal={()=>selectImage(source=>show({source,manualCrop:true}))}
            />
          )}
          <Pressable accessibilityRole="button" accessibilityLabel="Collections"
            accessibilityState={{ expanded: collectionsOpen }}
            onPress={() => setCollectionsOpen(open => !open)}>
            <Label bold style={{fontSize:13,marginBottom:2,textAlign:"left",alignSelf:"stretch"}}>Collections</Label>
            <View style={{ ...row, borderWidth: 1, borderColor: t.border,
              minHeight: 34, borderRadius: 8, paddingHorizontal: 8,backgroundColor:t.line }}>
              <DetailValue wide value={selection} grow/>
              <Label>{collectionsOpen ? "▲" : "▼"}</Label>
            </View>
          </Pressable>
          {collectionsOpen && <>
            {collectionKeys.map(flag)}
            {customGroups.map(c => (
              <EditorToggle key={c.id} title={c.name} on={members.includes(c.id)}
                set={v => select(v ? [...members, c.id] : members.filter(x => x !== c.id))}
              />
            ))}
          </>}
          {field("title")}
          {field("author")}
          <Select compact
            title="Format"
            all="Select Format"
            options={formats}
            value={b.format}
            set={(x) => change("format", x)}
          />
          <View style={{gap:4}}>
            <View style={{...row,justifyContent:"space-between"}}><Label bold style={{fontSize:13}}>ISBN</Label>
              {!limited&&!previous&&Platform.OS==="web"&&<Button compact disabled={isbnLooking||!validISBN(cleanISBN(b.isbn||""))} onPress={findManualISBN}>{isbnLooking?"Searching…":"Search ISBN"}</Button>}{isbnLooking&&Platform.OS!=="web"&&<Label style={{fontSize:12}}>Searching…</Label>}</View>
            <ISBNLine compact value={b.isbn} set={v=>change("isbn",v)} scanAction={()=>show("isbn")} scanDisabled={limited && data.used >= (plan?.limits||freeMobileLimits).savedIsbnScans} returnKeyType={!limited&&!previous?"search":"done"} enterKeyHint={!limited&&!previous?"search":"done"} keyboardType="default" onSubmitEditing={!limited&&!previous?findManualISBN:undefined}/>
          </View>
          <EditorToggle
            title="This Edition Does Not Have An ISBN"
            on={b.noISBN}
            set={(v) => patch({ noISBN: v, ...(v ? { isbn: "" } : {}) })}
          />
          {R.supportsASIN(b) && <View style={{gap:4}}>
            <Label bold style={{fontSize:13}}>ASIN</Label>
            <ASINLine compact value={b.asin} set={v=>change("asin",v)}/>
          </View>}
        </Card>
        <Card compact gap={5}>
          <View style={{alignItems: "center"}}>
            <Label bold>Personal Rating · {quarterRating(b.rating).toFixed(2)} / 5.00</Label>
            <Rating value={quarterRating(b.rating)} set={v => change("rating", v)} size={46} />
          </View>
        </Card>
        {!limited && (
          <History
            book={b}
            existing={!!previous}
            draft={session}
            setDraft={setSession}
            onApply={(changes) => {
              const next = { ...b, ...changes };
              if (previous)
                baseline.current.b =
                  baseline.current.b === b
                    ? next
                    : { ...baseline.current.b, ...changes };
              set(next);
            }}
          />
        )}
        <Card compact gap={5} title="Reading Journal">
          <Choices compact
            options={statuses}
            value={b.status}
            set={(v) => change("status", v)}
          />
          {audio ? (
            <>
              <AudioPosition compact book={b} patch={patch} />
              {field("narrator")}
            </>
          ) : (
            <>{field("pages")}{field("currentPage")}</>
          )}
          {media(b) !== "physical" && field("digitalPlatform")}
          {field("notes")}
          {field("quotes")}
        </Card>
        <Card compact gap={5} title="Book Details">
          {["publisher","published"].map(field)}
          {pair("edition","language")}
          {pair("series","volume")}
          {!limited && field("boxedSet")}
          <GenrePicker value={R.bookGenres(b)} books={data.books}
            change={genres=>patch(genrePatch(genres))}/>
          {b.borrowed && ["borrowedSource", "returnDueDate"].map(field)}
          {R.ownsCopy(b) && (
            <>
              {["shelf", "acquired"].map(field)}
              {["signed", "firstEdition", "arc", "lendable"]
                .filter((k) => !limited || k !== "lendable")
                .map(flag)}
              {!limited && b.signed && (
                <>
                  <Label bold>Signature Photo</Label>
                  {!!b.signaturePhoto && (
                    <Image
                      source={{ uri: b.signaturePhoto }}
                      style={{ width: "100%", height: 150 }}
                      resizeMode="contain"
                    />
                  )}
                  <PhotoButtons compact signature book={b} patch={patch} show={show} />
                </>
              )}
              {!limited &&
                b.signed &&
                [
                  "signatureType",
                  "signedBy",
                  "signedDate",
                  "signingEvent",
                  "signatureNotes",
                ].map(field)}
            </>
          )}
          {R.canRecordPrice(b) && field("price")}
        </Card>
        {!route.insurance && valuationFields}
        {!!date && (
          <DateSelection
            key={date}
            title={labels[date]}
            idPrefix={date==="returnDueDate"?"return-due":date}
            value={b[date]}
            apply={value=>{change(date,value);pick("");}}
            close={()=>pick("")}
          />
        )}
    </Body>
  );
}



