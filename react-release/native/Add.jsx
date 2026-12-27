import {editionGroups,editionFormat,rankedEditionGroups} from "./enhancementModel";
import {LookupNotice,OnlineBookSearch} from "./LookupNotice";
import {ExistingISBNPopup} from "./ExistingISBNPopup";
import {exactISBN,existingISBNBooks,membershipSummary} from "./existingISBN";
import {ShoppingSample} from "./Shop";
import {recordScan,tripIndex,isbnKey,edition,summary as cartSummary,dollars,cents} from "./shopping";
import {contrast} from "./palette";
import {freeMobileLimits} from "./planRules";
import {PremiumPreview} from "./PremiumPreview";
import {isbnSearchStatus,SearchISBNStatus} from "../port/ISBNStatus";
import {ScanSearchField} from "./ui";
import {pillStyle,pillText} from "../port/actionStyle";
import {usePageScroll,pageScrollKey} from "./pageScroll";
import {userError} from "../port/userError";
import {ISBNField} from "./ISBNLine";
import {validASIN} from "../port/asin";
import {checkedISBN} from "./model";
import { commitChecklist } from "./checklist";
import { lookupBoxSet, addBoxContents } from "./boxLookup";
import { Member } from "./Member";
import { emptyBatch, scanned, finishLookup } from "./batch";
import React, { useState, useRef } from "react";
import { Alert, View, AppState, Text, TextInput, Pressable, ActivityIndicator, ScrollView, Keyboard } from "react-native";
import {
  Button,
  Body,
  Label,
  Card,
  BookRow,
  Field,
  Choices,
  Toggle,
  row,
  wrap,
  useApp,
  useBackOverlay,
} from "./ui";
import { Select, Editor } from "./Books";
import {Glyph} from "../port/camera/Controls";
import ISBNScanner from "../port/camera/ISBNScanner";
import { discoverEditions, lookupPage, completeEdition, bookSeed } from "./search";
import {openLibraryCovers} from "./openLibraryCoverService";
import {openLibraryCover,pendingSearchCoverRows} from "./openLibraryCovers";
import {directOpenLibrary,visibleCover} from "./providerPolicy";
import { searchIdentifier,resultRanker } from "./catalog";
import { normISBN, validISBN, cleanISBN, isbnSearchMatch } from "../port/core";
import { seriesState,setKind,SHOPPING_ENABLED } from "./rules";
const modes = ["auto", "isbn", "title", "title-author", "author", "asin"].map(
  (id, i) => ({
    id,
    name: [
      "Automatic Search",
      "ISBN",
      "Title",
      "Title And Author",
      "Author",
      "ASIN",
    ][i],
  }),
);
export function Add(){
  const {route,remember,limited,t,guard,startupPending,stackDepth,back}=useApp();
  if(!SHOPPING_ENABLED)return <AddPanel key="catalog" shopping={false}/>;
  const shopping=route.shopping===true;
  const lavender=t.green==="#8969b6"&&t.headerInk==="#ffffff";
  const [selectedFill,selectedInk]=lavender?["#7652a3","#ffffff"]:
    contrast(t.green,t.headerInk)>=4.5?[t.green,t.headerInk]:[t.ink,t.paper];
  function select(value){
    if(value===shopping||startupPending)return;
    Keyboard?.dismiss?.();
    guard.current=null;
    // Never carry an Add result, automatic lookup or scan-save flag across modes.
    remember({shopping:value,page:null,index:0,scanned:false,startLookup:false,unmatched:false,localISBN:"",
      scan:route.scan!==false&&!route.text,mode:route.mode||"auto"});
  }
  return <View style={{flex:1}}>
    <View style={{flexDirection:"row",gap:6,paddingHorizontal:7,paddingTop:6}}>
      {!route.tabRoot&&stackDepth>1&&<Button onPress={()=>back()}>‹ Back</Button>}
      {["Add Book","Before You Buy"].map((label,i)=>{
        const active=shopping===(i===1);
        return <Pressable key={label} accessibilityRole="button" accessibilityLabel={label}
          accessibilityState={{selected:active}} onPress={()=>select(i===1)}
          style={{flex:1,minHeight:32,borderRadius:18,paddingHorizontal:4,justifyContent:"center",alignItems:"center",backgroundColor:active?selectedFill:t.action}}>
          <Text style={{fontWeight:"700",fontSize:13,textAlign:"center",color:active?selectedInk:t.actionInk}}>{label}</Text>
        </Pressable>
      })}
    </View>
    {shopping&&limited?<ShoppingSample/>:<AddPanel key={shopping?"shopping":"catalog"} shopping={shopping}/>}
  </View>;
}
function AddPanel({shopping}) {
  const {trip,startupPending,plan,limited,route,open,data,account,t,remember,guard,scrollPositions,enhancements,feedbackDelivery}=useApp();
  const [discoveries,setDiscoveries]=useState({});
  const [expanded,setExpanded]=useState({});
  const limits=limited&&plan?.limits||freeMobileLimits;
  const [mode, choose] = useState(route.mode || "auto"),
    [text, type] = useState(route.text || ""),
    [author, name] = useState(route.author || ""),
    [review, reviewBooks] = useState(null),
    [localISBN,setLocalISBN]=useState(route.localISBN||""),
    [existing,setExisting]=useState(null),
    [page, setPage] = useState(route.page || null),
    [index, setIndex] = useState(route.index || 0),
    [busy, wait] = useState(false),
    [message, show] = useState(""),
    [scan, scanner] = useState(route.scan===true || (route.scan!==false&&!route.page&&!route.startLookup&&!route.scanned&&!route.text&&(!limited||data.used<limits.savedIsbnScans))),
    [focused,focus]=useState(false);
  const pageScroll=usePageScroll(scrollPositions,pageScrollKey(route),{ready:!busy||!!page?.rows?.length});
  const seq = useRef(0), pending = useRef(null), coverRequest=useRef(null);
  const pageRef=useRef(page),coverWindow=useRef(null),indexRef=useRef(index),viewTarget=useRef(index);
  function changeIndex(value){indexRef.current=value;setIndex(value);}
  const active=useRef(true);
  React.useLayoutEffect(()=>{active.current=true;return ()=>{active.current=false;pending.current?.abort();coverRequest.current?.abort();seq.current++}},[]);
  const cameraWanted=useRef(scan);
  const canScan=mode==="auto"||mode==="isbn";
  const rows = page?.rows || [];
  function displayGroups(result){
    const query=result?.searchQuery;
    return rankedEditionGroups(result?.rows||[],query&&resultRanker(query.text,query.mode,query.author),result?.pinned,visibleCover);
  }
  const groups=React.useMemo(()=>displayGroups(page),[page]);
  const visibleGroups=groups.slice(index*10,index*10+10);
  const visibleBooks=(items,filters)=>items.flatMap(g=>{
    const filter=filters[g.key];
    if(!filter)return [g.books[0]];
    const matches=g.books.filter(b=>editionFormat(b)===filter);
    return matches.length?matches:g.books;
  });
  const expandedRef=useRef(expanded);
  expandedRef.current=expanded;
  function selectFormat(key,format){
    const filters={...expandedRef.current,[key]:format};
    expandedRef.current=filters;
    setExpanded(filters);
    discoverCovers(pageRef.current,index);
  }
  const shopReady=shopping&&!!trip&&!limited&&!startupPending;
  function inspect(value,source){
    if(!shopReady||!active.current)return;
    const code=isbnKey(value);
    const item=recordScan(trip,code,tripIndex(trip,data.books));
    if(!item){show(code?"Trip full. End the current trip before checking more books.":"Select an edition with a valid ISBN.");return;}
    if(source&&!item.book.title&&isbnKey(source.isbn)===code)item.book=edition(code,source);
    guard.current=null;
    open("Before You Buy",{shopISBN:code});
  }
  function cancelCovers(){coverRequest.current?.abort();coverRequest.current=null;clearTimeout(coverWindow.current?.timer);coverWindow.current=null;}
  function cancel() {
    cancelCovers();
    seq.current++;
    pending.current?.abort();
    pending.current = null;
    wait(false);
  }
  function revise(patch) {
    expandedRef.current={};setExpanded({});setDiscoveries({});
    pageScroll.reset();
    scanner(false);
    cancel();
    show("");
    reviewBooks(null);setExisting(null);setLocalISBN("");
    pageRef.current=null;setPage(null);
    viewTarget.current=0;changeIndex(0);
    remember({ ...patch, page:null, index:0, scanned:false, scan:false,localISBN:"" });
  }
  // Do not probe a saved library or run a cover fetch on component mount.
  // Only explicit external search / result pagination starts discovery.
  function sameSearchBook(a,b){
    if(!a||!b)return false;
    if(a.isbn&&b.isbn)return normISBN(a.isbn)===normISBN(b.isbn);
    if(a.editionKey&&b.editionKey)return a.editionKey===b.editionKey;
    if(a.asin&&b.asin)return String(a.asin).toUpperCase()===String(b.asin).toUpperCase();
    if(a.isbn||b.isbn||a.editionKey||b.editionKey||a.asin||b.asin||a.workKey||b.workKey)
      return !!a.workKey&&a.workKey===b.workKey&&["format","publisher","published","edition","language","pages","googleVolumeId"].every(k=>a[k]===b[k])&&!a.editionKey&&!b.editionKey&&!a.isbn&&!b.isbn&&!a.asin&&!b.asin;
    return ["title","author","format","published","edition","publisher","language","pages"].every(k=>String(a[k]||"")===String(b[k]||""));
  }
  function writePage(next,patch={}){
    pageRef.current=next;setPage(next);remember({...patch,page:next});
  }
  function preparePage(next){
    if(shopping)return next;
    const current=pageRef.current;
    return {...next,rows:next.rows.map((book,i)=>{
      const clean=externalResult(book);
      const old=current?.rows?.[i];
      const prior=sameSearchBook(old,clean)?old:current?.rows?.find(b=>directOpenLibrary(b.cover)&&sameSearchBook(b,clean));
      // A late metadata provider must not erase a verified cover already
      // attached to this same edition or reset the user's visible rows.
      if(prior&&directOpenLibrary(prior.cover)&&!directOpenLibrary(clean.cover))
        return {...clean,cover:prior.cover,coverZoom:prior.coverZoom,coverX:prior.coverX,coverY:prior.coverY};
      return clean;
    })};
  }
  function discoverCovers(base,position){
    if(shopping||!base?.rows?.length)return;
    const start=position*10,visibleGroups=displayGroups(base).slice(start,start+10);
    const visibleRows=visibleBooks(visibleGroups,expandedRef.current);
    // Provider results may grow one page in several waves. Do not cancel a
    // cover request for a still-visible edition just because another row
    // arrived. Only a different page, a new search or navigation cancels it.
    let window=coverWindow.current;
    if(!window||window.position!==position||window.controller.signal.aborted){
      cancelCovers();
      const controller=coverRequest.current=new AbortController();
      window={position,controller,requested:new Set(),updates:new Map(),timer:null};
      coverWindow.current=window;
    }
    const controller=window.controller;
    const valid=()=>active.current&&!controller.signal.aborted&&coverWindow.current===window;
    const publish=()=>{
      clearTimeout(window.timer);window.timer=null;
      if(!valid()||!window.updates.size)return;
      const current=pageRef.current;if(!current)return;
      const next={...current,rows:current.rows.slice()};let changed=false;
      const displayed=new Set(displayGroups(next).slice(start,start+10).flatMap(g=>g.books));
      for(const {original,book} of window.updates.values()){
        const i=next.rows.findIndex((row,j)=>displayed.has(row)&&sameSearchBook(row,original));
        if(i<0)continue;
        const old=next.rows[i];
        if(old.cover===book.cover||(old.cover&&old.cover!==original.cover))continue;
        next.rows[i]={...old,cover:book.cover,coverZoom:book.coverZoom,coverX:book.coverX,coverY:book.coverY};changed=true;
      }
      window.updates.clear();if(changed)writePage(next);
    };
    // An initial ISBN probe may miss while a later provider supplies a
    // trustworthy OL edition identifier. Attempt that new identifier once,
    // but skip unresolved work-only rows and never re-probe the same URL.
    const fresh=pendingSearchCoverRows(visibleRows,window.requested);
    // If the lead edition has no cover, try one other exact edition of
    // that work after the primary checks. Keep the existing provider cap.
    if(!fresh.length&&window.checking)return;
    window.checking=(window.checking||0)+1;
    const primary=fresh.length?openLibraryCovers.enrich(fresh,controller.signal,12000,(i,book)=>{
      if(!valid())return;
      const original=fresh[i];window.updates.set(original,{original,book});
      if(!window.timer)window.timer=setTimeout(publish,100);
    }):Promise.resolve();
    primary.finally(()=>{window.checking--}).then(()=>{
      publish();
      if(window.checking)return;
      if(!valid()||!pageRef.current)return;
      const fallback=[];
      for(const group of displayGroups(pageRef.current).slice(start,start+10)){
        if(expandedRef.current[group.key]||group.books.some(b=>b.cover&&visibleCover(b.cover))||window.alternate?.has(group.key))continue;
        for(const b of group.books.slice(1)){
          if(!pendingSearchCoverRows([b],window.requested).length)continue;
          (window.alternate??=new Set()).add(group.key);fallback.push(b);break;
        }
      }
      if(!fallback.length)return;
      return openLibraryCovers.enrich(fallback,controller.signal,12000,(i,book)=>{
        if(valid())window.updates.set(fallback[i],{original:fallback[i],book});
      }).then(publish);
    }).catch(()=>{});
  }
  function eligibleForEditions(group){
    const seed=group.books[0];
    return !limited&&!shopping&&!!account?.getIdToken&&!group.key.startsWith("row:")&&seed.title.trim().length>=3&&seed.author.trim().length>=3;
  }
  // Only a user-opened list starts discovery. Wait for progressive results
  // to settle so a late provider cannot overwrite the expanded editions.
  React.useEffect(()=>{
    if(busy||pending.current||page!==pageRef.current)return;
    const group=visibleGroups.find(g=>expandedRef.current[g.key]&&!discoveries[g.key]&&eligibleForEditions(g));
    if(group)void findMore(group);
  },[busy,expanded,page,index,discoveries,account,limited,shopping]);
  async function findMore(group){
    if(busy||pending.current||!active.current||limited||shopping||!pageRef.current)return;
    const id=++seq.current,controller=pending.current=new AbortController();
    const key=group.key,prior=discoveries[key];
    setDiscoveries(prev=>({...prev,[key]:{...prior,partial:true,note:"Edition check interrupted."}}));
    wait(true);show("");
    try{
      const result=await discoverEditions(account,group,prior?.state,controller.signal,editionGroups);
      if(controller.signal.aborted||id!==seq.current||!active.current)return;
      const current=pageRef.current;
      const latest=editionGroups(current.rows).find(g=>g.key===key);
      if(!latest)return;
      const members=new Set(latest.books),first=current.rows.indexOf(latest.books[0]);
      const rows=current.rows.filter(b=>!members.has(b));
      const found=result.books.map(externalResult);
      rows.splice(first,0,...found);
      const next={...current,rows};
      writePage(next);
      setDiscoveries(prev=>({...prev,[key]:{...result,books:undefined,
        note:result.partial?"Some sources could not be checked. Try again.":found.length>latest.books.length?
          (found.length-latest.books.length)+" more found.":result.done?"No other matching editions found.":"More results available."}}));
      if(indexRef.current===index)discoverCovers(next,index);
    }catch(e){
      if(active.current&&id===seq.current&&!controller.signal.aborted)
        setDiscoveries(prev=>({...prev,[key]:{...prior,partial:true,note:"Unable to check editions."}}));
    }finally{if(id===seq.current){pending.current=null;wait(false)}}
  }
  function reviewCatalog(candidates){
    cancelCovers();
    const books=candidates.map(book=>({source:"TTC Catalog",book:externalResult(book)}));
    reviewBooks(books);
    const controller=coverRequest.current=new AbortController();
    openLibraryCovers.enrich(books.map(hit=>hit.book),controller.signal,12000,(i,book)=>{
      if(!active.current||controller.signal.aborted||coverRequest.current!==controller)return;
      reviewBooks(current=>current?.map((hit,j)=>j===i?{...hit,book}:hit)??current);
    }).catch(()=>{}).finally(()=>{if(coverRequest.current===controller)coverRequest.current=null;});
  }
  function externalResult(book){
    // Open Library metadata may contain an S/M image or a work-level ID.
    // Never render these unverified images in new search results.
    if(!openLibraryCover(book.cover)||directOpenLibrary(book.cover))return book;
    const {cover,catalogCoverFrame,...rest}=book;return rest;
  }
  function move(next) {
    pageScroll.reset();
    viewTarget.current=next;changeIndex(next);
    remember({index:next});
    discoverCovers(pageRef.current,next);
  }
  const batch = route.batch || emptyBatch();
  const summary =
    batch.added || batch.duplicates || batch.review ? (
      <Label bold>
        {batch.added} Added · {batch.duplicates} Existing · {batch.review}{" "}
        Unmatched
      </Label>
    ) : null;
  function stop() {
    cameraWanted.current=false;
    remember({ scan: false });
    scanner(false);
  }

  const { inventorySearch: session } = useApp();
  function dismiss() {
    cancel();
    reviewBooks(null);setExisting(null);
  }
  React.useEffect(() => {
    const sub = AppState.addEventListener("change", state => {
      if (state !== "active") {
        dismiss();
      }
    });
    return () => {
      sub.remove();
      seq.current++;
      pending.current?.abort();
      cancelCovers();
    };
  }, [session]);
  React.useEffect(() => {
    const expires = review?.find(hit => hit.proof)?.proof.until;
    if (!expires) return;
    const expire = () => {
      session.clear();
      dismiss();
      show("Search again to confirm shared access.");
    };
    const timer = setTimeout(expire, Math.max(0,expires-Date.now()));
    return () => clearTimeout(timer);
  }, [review,session]);
  React.useEffect(()=>{
    if(!shopping&&!limited&&route.startLookup&&route.text){
      remember({startLookup:false});
      search(route.text,route.mode||"title");
    }
  },[]);
  useBackOverlay(canScan&&scan&&!review&&!existing,stop);
  guard.current = review ? dismiss : null;
  async function accept(hit) {
    if (busy || pending.current) return;
    cancelCovers();
    // A personal edition from a title search still gets the same exact-ISBN
    // collection decision, before doing any metadata enrichment.
    if(!hit.proof&&existingISBNBooks(data.books,hit.book.isbn).length){
      return showExisting(exactISBN(hit.book.isbn),!!route.scanned);
    }
    if (!hit.proof && (limited || !hit.book.isbn || hit.book.matchingLinks)) {
      guard.current = null;
      return edit(hit.book, !!route.scanned, !!hit.book.matchingLinks);
    }
    const id = ++seq.current;
    const controller = pending.current = new AbortController();
    wait(true);
    try {
      const seed = hit.proof ? await session.confirm(data,hit,controller.signal) : hit.book;
      if (id !== seq.current) return;
      const book = await completeEdition(seed,controller.signal);
      if (id !== seq.current) return;
      if (hit.proof && (AppState.currentState !== "active" || Date.now() >= hit.proof.until))
        throw Error("Shared edition expired.");
      guard.current = null;
      reviewBooks(null);
      edit(book, !!route.scanned);
    } catch {
      if (id !== seq.current) return;
      reviewBooks(null);
      show("This shared edition could not be confirmed. Search again or enter the book manually.");
    } finally {
      if (id === seq.current) {
        pending.current = null;
        wait(false);
      }
    }
  }
  function showExisting(isbn,rapid,preferredId){
    const matches=existingISBNBooks(data.books,isbn);
    if(!matches.length)return false;
    cancelCovers();reviewBooks(null);guard.current=null;
    setLocalISBN(isbn);remember({localISBN:isbn,scan:false});
    setExisting({isbn,rapid,preferredId});
    return true;
  }
  function openNew(seed,rapid,onlineEdition,duplicateApprovedISBN=""){
    guard.current=null;
    if(rapid&&!limited&&seed.cover&&seed.title)
      return open("Review Scanned Book",{seed,rapid:true,onlineEdition,scannedISBN:seed.isbn,duplicateApprovedISBN});
    if(!rapid&&!limited&&enhancements?.quickAdd?.enabled)return open("Quick Add",{seed,onlineEdition,duplicateApprovedISBN});
    return open("New Book",{seed,onlineEdition,rapid:rapid&&!limited,scannedISBN:rapid?seed.isbn:"",duplicateApprovedISBN});
  }
  function edit(seed={},rapid=false,onlineEdition=false){
    if(shopping)return inspect(seed.isbn,seed);
    if(showExisting(exactISBN(seed.isbn),rapid))return;
    openNew(seed,rapid,onlineEdition);
  }
  // An explicit connected-library search remains available without making
  // every ordinary Add Book lookup enumerate other people's inventories.
  async function searchConnected(){
    if(!active.current||shopping||limited||!text.trim()||busy||AppState.currentState!=="active")return;
    Keyboard?.dismiss?.();focus(false);scanner(false);cancel();show("");reviewBooks(null);setExisting(null);
    const id=seq.current,controller=pending.current=new AbortController();
    wait(true);
    try{
      const isbn=["auto","isbn","asin"].includes(mode)?exactISBN(text):"";
      const matches=(await session.find(data,[text,mode,mode==="title-author"?author:"",isbn],controller.signal,true,true));
      if(seq.current!==id||controller.signal.aborted)return;
      if(matches.length)reviewBooks(matches);
      else show(matches.incomplete?"No match in the loaded shared books. Use Search Connected Libraries again to check more books or retry unavailable libraries.":"No matching books found in connected libraries.");
    }catch(e){if(seq.current===id&&!controller.signal.aborted)show(userError(e));}
    finally{if(seq.current===id){pending.current=null;wait(false)}}
  }
  async function search(q = text, kind = mode, action = "new") {
    if(!active.current)return;
    Keyboard?.dismiss?.();
    focus(false);scanner(false);
    cancel();
    const id = seq.current;
    const controller = pending.current = new AbortController();
    const fresh = ["new","scan","outside"].includes(action);
    const declinedTTC=action==="outside"&&review?.some(hit=>hit.source==="TTC Catalog");
    reviewBooks(null);
    if(shopping&&!shopReady){pending.current=null;return;}
    if(shopping&&fresh&&["auto","isbn","asin"].includes(kind)&&isbnKey(q)){
      pending.current=null;
      show("");
      return inspect(q);
    }
    const rapid = !shopping&&(action === "scan" || !!route.scanned);
    const counts = !shopping && action === "scan"
      ? scanned(route.scanned || route.scan ? batch : emptyBatch(), data.books, q)
      : batch;
    const by = kind === "title-author" ? author : "";
    const query = {text:q, author:by, mode:kind, scan:false, scanned:rapid};
    if (fresh) {
      expandedRef.current={};setExpanded({});setDiscoveries({});
      setExisting(null);setLocalISBN("");
      pageRef.current=null;setPage(null);
      viewTarget.current=0;changeIndex(0);
      remember({...query, page:null, index:0, localISBN:"",batch:counts, unmatched:action === "scan" ? false : route.unmatched});
    }
    wait(true);
    show("");
    try {
      const check = fresh && action !== "outside";
      if (check) {
        const raw = cleanISBN(q);
        const isbn = ["auto","isbn","asin"].includes(kind) && /^[0-9Xx -]+$/.test(q.trim()) &&
          validISBN(raw) ? normISBN(raw) : "";
        if (!q.trim() || (kind === "title-author" && !by.trim()))
          throw Error("Enter the search details.");
        if (limited && rapid && data.used >= limits.savedIsbnScans) throw Error("All "+limits.savedIsbnScans+" free scans have been used.");
        if (isbn && !limited) {
          const box = seriesState(data.settings).find(s => setKind(s)==="box" && s.isbn && normISBN(s.isbn) === isbn);
          if (box) return open("Boxed Set Details", {id:box.id});
        }
        if(isbn&&existingISBNBooks(data.books,isbn).length){
          showExisting(isbn,rapid);return;
        }
        if (limited && !rapid) {
          if (isbn) return edit({isbn});
          if (kind === "asin" || kind === "isbn" || searchIdentifier(q.trim(),"auto") ||
              /^(isbn|asin|oclc|lccn):/i.test(q.trim()))
            throw Error("Search by title or author, or enter the book manually. Link and ASIN searches require Premium.");
        }
        if (kind === "isbn" && !isbn) throw Error("Check the ISBN before searching.");
        // Check personal rows locally only; the next lookup stage is TTC Catalog.
        const matches = shopping?[]:await session.find(data, [q,kind,by,isbn], controller.signal,false);
        if (seq.current !== id) return;
        // A single common word in a personal book must not block catalog search.
        if (matches.length && (kind!=="auto" || isbn || matches[0].score===0)) return reviewBooks(matches);
      }
      let next = fresh ? null : page;
      const target = fresh ? 0 : indexRef.current + Number(action === "more");
      viewTarget.current=target;
      // Ordinary text searches fetch one page per source per action; do not
      // silently walk several pages (or spend external quota) to fill a list.
      const textLookup=!(["isbn","asin"].includes(kind)||kind==="auto"&&(!!exactISBN(q)||!!searchIdentifier(q.trim(),kind)));
      const positionFor=result=>Math.min(viewTarget.current,Math.max(0,Math.ceil(editionGroups(result.rows).length/10)-1));
      const pinned=fresh?[]:groups.slice(0,target*10).map(g=>g.key);
      const prepare=result=>preparePage({...result,searchQuery:textLookup?query:null,pinned});
      const publishPartial=result=>{
        if(id!==seq.current||controller.signal.aborted||!active.current||!result.rows.length)return;
        const snapshot=prepare(result),position=positionFor(snapshot);
        writePage(snapshot,{...query,index:position,batch:counts});
        changeIndex(position);
        discoverCovers(snapshot,position);
      };
      for (let n = 0; n < (textLookup?1:3); n++) {
        next = await lookupPage(account, q, kind, by, {
          // Text queries use the paginated TTC index once, in parallel
          // with permitted sources. Exact edition/personal duplicate checks
          // still use the existing confirmation path.
          review:!shopping&&!textLookup&&!declinedTTC&&(check||action==="outside")&&n===0,
          skipCatalog:!!declinedTTC&&!textLookup,
          expand:true, previous:next, visible:fresh ? 0 : rows.length, retry:action === "retry", signal:controller.signal,
          ...(!rapid&&!shopping?{onProgress:publishPartial,visibleLimit:()=>Math.max(pageRef.current?.rows?.length||0,Math.max(indexRef.current+1,viewTarget.current+1)*10)}:{}),
        });
        if (id !== seq.current) return;
        if (next.candidates) return reviewCatalog(next.candidates);
        if (action === "retry" || !next.more || next.rows.length > (target+1)*10) break;
      }
      next=prepare(next);
      const position=positionFor(next);
      const unmatched = rapid && !next.rows.length && !next.failed.length && !next.more;
      writePage(next,{...query,index:position,
        batch:unmatched && (action === "scan" || !route.unmatched) ? finishLookup(counts, []) : counts,
        unmatched:unmatched || (action !== "scan" && route.unmatched),
      });
      changeIndex(position);
      if (rapid && next.rows.length === 1 && next.rows[0].isbn && normISBN(next.rows[0].isbn)===normISBN(q) && (fresh || !rows.length)){
        const enriched=await openLibraryCovers.enrich(next.rows,controller.signal,3200);
        if(id!==seq.current||controller.signal.aborted)return;
        if(enriched[0]!==next.rows[0]){
          next={...next,rows:enriched};writePage(next);
        }
        edit(next.rows[0], true, true);
      }else discoverCovers(next,position);
    } catch (e) {
      if (id === seq.current) show(userError(e));
    } finally {
      if (id === seq.current) {
        pending.current = null;
        wait(false);
      }
    }
  }
  if (limited && data.books.length >= limits.books)
    return (
      <Body>
        <Card title="Free Library">
          <Label>
            Your Free library holds {limits.books} books. You can still view and edit your books. Remove one to make room or explore Premium.
          </Label>
          <PremiumPreview />
          <Button onPress={() => open("Library")}>Library</Button>
        </Card>
      </Body>
    );
  if (review)
    return (
      <Body
        actions={(
          <>
            {review.length===1&&<Button compact tone="save" disabled={busy} onPress={()=>accept(review[0])}>Yes, Add Book</Button>}
            <Button compact disabled={busy} onPress={() => search(text,mode,"outside")}>{review.length===1?"No, Expand Search":"Expand Search"}</Button>
            <Button tone="soft" onPress={dismiss}>Cancel</Button>
          </>
        )}
      >
        {summary}
        <Card title="Is This Your Book?">
          <Label>{busy ? "Preparing Book Details…" : "Confirm the correct edition or continue searching."}</Label>
          {review.map(({book,source},i) => (
            <View key={i} style={{gap:4}}>
              <Label bold>{source}</Label>
              <BookRow book={book} action={() => accept(review[i])} />
              <Label>{[book.isbn,book.format,book.publisher,book.published].filter(Boolean).join(" · ")}</Label>
            </View>
          ))}
        </Card>
      </Body>
    );
  const visibleCamera=canScan&&scan&&!focused&&!busy&&!existing&&(!limited||data.used<limits.savedIsbnScans);
  const isbnStatus=canScan?isbnSearchStatus(text,{explicit:mode==="isbn",focused}):null;
  const placeholders={auto:"Title, author, ISBN or ASIN",isbn:"Enter ISBN",asin:"Enter ASIN",title:"Enter title",author:"Enter author","title-author":"Enter title"};
  const searchPanel=<View style={{backgroundColor:t.card,borderColor:t.line,borderWidth:1,borderRadius:12,padding:8,gap:7}}>
   <View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:2}}>
    {["auto","isbn","asin","title","author"].map((id,i)=>{
     const selected=mode===id||mode==="title-author"&&id==="title";
     return <Pressable key={id} accessibilityRole="button" accessibilityState={{selected}} onPress={()=>{choose(id);revise({mode:id});if((id==="auto"||id==="isbn")&&cameraWanted.current&&!text.trim()){scanner(true);remember({scan:true})}}}
        style={{backgroundColor:selected?t.action:"transparent",borderRadius:13,minHeight:26,flex:1,minWidth:0,alignItems:"center",justifyContent:"center",paddingHorizontal:2}}>
      <Text adjustsFontSizeToFit numberOfLines={1} style={{color:t.ink,fontSize:13,fontWeight:selected?"700":"500"}}>{["Auto","ISBN","ASIN","Title","Author"][i]}</Text>
     </Pressable>;
    })}
   </View>
   <View style={{flexDirection:"row",alignItems:"center",gap:5,borderWidth:1,borderColor:focused?t.accentFill:t.border,borderRadius:10,paddingHorizontal:7,minHeight:44}}>
    <Pressable accessibilityRole="button" accessibilityLabel="Search Book Databases" onPress={()=>search()} disabled={busy||!text.trim()} hitSlop={5} style={({pressed})=>pillStyle(t,{pressed,disabled:busy||!text.trim(),icon:true})}><Glyph name="search" color={t.actionInk} size={13}/><Text style={pillText(t)}>Search</Text></Pressable>
    <SearchISBNStatus status={isbnStatus} theme={t}/>
    <TextInput accessibilityLabel="Search" returnKeyType="search" onSubmitEditing={()=>search()} onFocus={()=>focus(true)} onBlur={()=>focus(false)}
      value={text} placeholder={placeholders[mode]||placeholders.auto} placeholderTextColor={t.ink+"88"} autoCorrect={false}
      autoCapitalize={["isbn","asin"].includes(mode)?"characters":"sentences"} onChangeText={v=>{type(v);revise({text:v})}}
      style={{flex:1,minWidth:0,fontSize:15,color:t.ink,padding:0,minHeight:42,...(isbnStatus||mode==="isbn"?{textAlign:"right"}:null)}}/>
    {mode==="asin"&&validASIN(text)&&<Text accessibilityLabel="Valid ASIN format" style={{color:t.positive,fontSize:16,fontWeight:"700"}}>✓</Text>}
    {canScan&&<Pressable accessibilityRole="button" accessibilityLabel="Open Scanner" disabled={busy||(limited&&data.used>=limits.savedIsbnScans)} style={{width:36,minHeight:40,alignItems:"center",justifyContent:"center",opacity:busy||(limited&&data.used>=limits.savedIsbnScans)?.5:1}} onPress={()=>{cameraWanted.current=true;Keyboard?.dismiss?.();focus(false);remember({scan:true});scanner(true)}}><Glyph name="scan" color={t.accentInk}/></Pressable>}
   </View>
   {mode==="auto"&&<Text style={{color:t.ink,fontSize:12}}>Enter title or author words, or both. “By” is optional. Most matching words appear first.</Text>}
   {!shopping&&!limited&&!!text.trim()&&!busy&&<View style={{alignItems:"center"}}><Button compact tone="plain" onPress={searchConnected}>Search Connected Libraries</Button></View>}
   {!shopping&&!limited&&enhancements?.quickAdd&&<>
     <Toggle title="Quick Add" on={enhancements.quickAdd.enabled} disabled={!enhancements.quickAdd.ready} set={value=>{void enhancements.quickAdd.set(value)}}/>
     {enhancements.quickAdd.error&&<View style={row}><Label style={{flex:1}}>Quick Add could not be saved on this device.</Label><Button compact tone="soft" onPress={()=>void enhancements.quickAdd.set(enhancements.quickAdd.enabled)}>Retry</Button></View>}
   </>}
   {mode==="title-author"&&<Field title="Author" value={author} set={v=>{name(v);revise({author:v})}} onSubmitEditing={()=>search()}/>}
   {busy&&<View style={{flexDirection:"row",alignItems:"center",gap:7}}><ActivityIndicator size="small" color={t.accentInk}/><Label style={{flex:1,fontSize:12}}>{rows.length?"Searching additional databases…":"Searching for book…"}</Label><Pressable accessibilityRole="button" onPress={cancel} style={{padding:7}}><Label bold style={{fontSize:12}}>Cancel Search</Label></Pressable></View>}
   <View style={{flexDirection:"row",gap:6,flexWrap:shopping?"wrap":"nowrap",justifyContent:"center"}}>
    {shopping?<>
      <Button disabled={busy} onPress={()=>open("Library",{filters:{mode:"wishlist"}})}>Wishlist</Button>
      <Button disabled={busy} onPress={()=>open("Shopping History")}>Scan History</Button>
      <Button disabled={busy} onPress={()=>open("Shopping Trip")}>Trip</Button>
    </>:<>
    <Pressable accessibilityRole="button" accessibilityLabel="Enter Book Manually" disabled={busy} onPress={()=>edit(mode==="isbn"?{isbn:text}:mode==="asin"?{asin:text}:mode==="author"?{author:text}:{title:text},route.scanned===true&&mode==="isbn")}
      hitSlop={6} style={({pressed})=>({...pillStyle(t,{icon:true,pressed,disabled:busy}),flex:1,minWidth:0})}>
      <Glyph name="manual" color={t.actionInk} size={15}/><Text style={pillText(t)}>Manual Entry</Text></Pressable>
    {!limited&&<Pressable accessibilityRole="button" accessibilityLabel="Add Series / Boxed Set" onPress={()=>open("Series / Boxed Set")} hitSlop={6} style={({pressed})=>({...pillStyle(t,{icon:true,pressed}),flex:1,minWidth:0})}>
      <Glyph name="series" color={t.actionInk} size={15}/><Text style={pillText(t)}>Series / Boxed Set</Text></Pressable>}
    </>}
   </View>
  </View>;
  return <View style={{flex:1,padding:7,gap:6}}>
    {shopReady?<TripBar trip={trip} open={open}/>:summary}
    {searchPanel}
    {!existing&&<LookupNotice screen={shopping?"shopping":"add"}>{visibleCamera?<View style={{flex:1,minHeight:0,gap:4}}>
    {limited&&<Label style={{fontSize:11}}>{data.used} of {limits.savedIsbnScans} free scans used</Label>}
    <ISBNScanner accent={t.green} onClose={stop} onScan={q=>{if(!active.current||AppState.currentState==="background")return;guard.current=null;scanner(false);name("");choose("isbn");type(q);return search(q,"isbn","scan")}}/>
  </View>:null}</LookupNotice>}
  {!visibleCamera&&<ScrollView {...pageScroll.props} style={{flex:1}} keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:7,paddingBottom:20}}>
      {limited&&<Label>{data.used} of {limits.savedIsbnScans} free scans used</Label>}
      {!!message && <Label>{message}</Label>}
      {!!localISBN&&<Card title="In Your Library" compact>{existingISBNBooks(data.books,localISBN).map(b=><View key={b.id} style={{gap:3}}><BookRow book={b} action={()=>showExisting(localISBN,!!route.scanned,b.id)}/><Label style={{fontSize:12}}>{membershipSummary(data,b).labels.join(" · ")||"Not Owned"}</Label></View>)}</Card>}
      {!busy && page && !rows.length && !page.more &&
        <Label>{page.paused?"Online lookups are paused. Use Manual Entry to add this book.":page.failed.length?"Search could not be completed. Try again or use Manual Entry.":"No matching books found."}</Label>}
      {!busy&&page&&!rows.length&&!page.more&&!page.paused&&<OnlineBookSearch query={text}/>}
      {(!!rows.length || page?.more) && (
        <View style={wrap}>
          <Button disabled={!index} onPress={() => move(index-1)}>Previous</Button>
          <Label>Page {index+1} · {groups.length} Result{groups.length===1?"":"s"}</Label>
          <Button disabled={groups.length <= (index+1)*10&&(busy||!page.more)}
            onPress={() => groups.length > (index+1)*10 ? move(index+1) : search(text,mode,"more")}>
            {groups.length>(index+1)*10||!page?.more?"Next":"Load More"}
          </Button>
        </View>
      )}
      {visibleGroups.map(group=>{
        const more=group.books.length>1,filter=expanded[group.key],showAll=!!filter;
        const discovery=discoveries[group.key],seed=group.books[0];
        const canDiscover=eligibleForEditions(group);
        const formats=[...new Set(group.books.map(editionFormat))];
        const toggle=()=>selectFormat(group.key,showAll?null:"All Formats");
        const choose=edition=>{cancel();edit(edition,!!route.scanned,true)};
        return <View key={group.key} style={{gap:5,paddingBottom:10,borderBottomWidth:1,borderBottomColor:t.line}}>
          {showAll&&<View style={{gap:5,paddingTop:8}}>
            <Label bold>{group.books[0].title} · {group.books.length} {more?"Editions":"Edition"}</Label>
            <Button compact tone="soft" onPress={toggle}>Hide Editions</Button>
            {formats.length>1&&<Choices compact options={["All Formats",...formats]} value={filter} set={value=>selectFormat(group.key,value)}/>}
          </View>}
          {visibleBooks([group],expanded).map((edition,i)=>{
            const summary=more&&!showAll;
            const details=[edition.format||editionFormat(edition),edition.edition,edition.publisher,edition.published,edition.language,edition.pages&&edition.pages+" pages",edition.isbn?"ISBN "+edition.isbn:edition.asin?"ASIN "+edition.asin:null,edition.referenceSource];
            return <View key={i} style={{gap:3,...(showAll?{padding:8,borderRadius:10,borderWidth:1,borderColor:t.line}:{})}}>
              <BookRow book={edition} hideDivider action={summary?toggle:()=>choose(edition)}/>
              <Label style={{fontSize:12}}>{summary?formats.join(" · "):details.filter(Boolean).join(" · ")}</Label>
              {summary&&<Label style={{fontSize:11}}>{"Shown: "+details.filter(Boolean).join(" · ")}</Label>}
              {showAll&&<Button compact tone="soft" onPress={()=>choose(edition)}>Select This Edition</Button>}
            </View>
          })}
          {(more||canDiscover)&&!showAll&&<Button compact tone="soft" onPress={toggle}>View Editions</Button>}
          {canDiscover&&showAll&&<View style={{gap:4}}>
            {!busy&&!!discovery?.note&&<Label style={{fontSize:12}}>{discovery.note}</Label>}
            <View style={wrap}>
              {discovery&&!discovery.done&&!busy&&<Button compact tone="soft" onPress={()=>findMore(group)}>{discovery.partial?"Retry Edition Search":"Next Edition Page"}</Button>}
              <Button compact tone="plain" disabled={busy} onPress={()=>{cancel();guard.current=null;open("New Book",{seed:{title:seed.title,author:seed.author}})}}>Can't Find Your Edition?</Button>
            </View>
          </View>}
        </View>
      })}
      {!shopping&&!limited&&feedbackDelivery&&!busy&&page&&<Button compact tone="soft" onPress={()=>open("Report An Issue",{issueContext:{page:"Add Book Search",search:true,suggestedDetails:[mode,text,mode==="title-author"?author:""].filter(Boolean).join(" · ").slice(0,450)}})}>Report Search Issue</Button>}
    </ScrollView>}
    {!!existing&&<ExistingISBNPopup key={existing.isbn+":"+(existing.preferredId||"")} isbn={existing.isbn} preferredId={existing.preferredId}
      allowNew={!limited||data.books.length<limits.books}
      close={()=>setExisting(null)} viewBook={b=>{setExisting(null);guard.current=null;open("Book Details",{id:b.id})}}
      addCopy={b=>{setExisting(null);openNew(bookSeed(b),existing.rapid,false,existing.isbn)}}
      onSaved={title=>{setExisting(null);show("Updated Collections · "+title)}}/>}
    </View>;
}
function TripBar({trip,open}){
  const {amount,unknown}=cartSummary(trip.cart),limit=cents(trip.budget);
  const remaining=limit===null?null:limit-amount-trip.spent;
  return <View style={{flexDirection:"row",flexWrap:"wrap",alignItems:"center",justifyContent:"space-between",gap:5}}>
    <Button onPress={()=>open("Shopping Cart")}>Cart ({trip.cart.size}) · {dollars(amount)}{unknown?" + unpriced":""}</Button>
    <Button onPress={()=>open("Shopping Cart")}>{remaining===null?"Set Budget":dollars(Math.abs(remaining))+(remaining<0?" over":" left")}</Button>
  </View>;
}
export function SetEditor() {
  const { route, save, data, back, guard, busy, account, t } = useApp();
  const list = seriesState(data.settings);
  const [draft, set] = useState(
    () =>
      list
        .map((s) => (s.kind ? s : { ...s, kind: s.isbn ? "box" : "series" }))
        .find((s) => s.id === route.id) || {
        id: Date.now().toString(),
        name: "",
        kind: "series",
        members: [],
        ...route.seed,
      },
  );
  const [q, type] = useState(""),
    [dirty, mark] = useState(!!route.seed);
  const [index, edit] = useState(null),
    [initialISBN,setInitialISBN]=useState(""),
    [fullEntry,setFullEntry]=useState(null),
    [scan, scanner] = useState(false),
    [deleting, confirm] = useState(false),
    [staged, stage] = useState(new Map());
  const [boxResult,setBoxResult]=useState(null),[boxBusy,setBoxBusy]=useState(false),[boxMessage,setBoxMessage]=useState("");
  const boxRequest=useRef(null);
  function editMember(next,isbn=""){setInitialISBN(isbn);edit(next)}
  function openMemberISBN(isbn){if(draft.members.length>=200)return Alert.alert("Maximum 200 books per checklist.");type(isbn);editMember(draft.members.length,isbn)}
  function cancelBoxLookup(){boxRequest.current?.abort();boxRequest.current=null;setBoxBusy(false);setBoxResult(null);setBoxMessage("");}
  function changeBoxISBN(isbn){cancelBoxLookup();patch({isbn,contentsConfirmed:false});}
  async function findBox(isbn){
    cancelBoxLookup();
    if(!validISBN(cleanISBN(isbn||""))){setBoxMessage("Enter a valid boxed-set ISBN.");return;}
    const ctl=boxRequest.current=new AbortController();setBoxBusy(true);
    try{
      const result=await lookupBoxSet(account,isbn,ctl.signal);
      if(ctl.signal.aborted||boxRequest.current!==ctl)return;
      if(result.name||result.author){mark(true);set(old=>old.kind!=="box"||normISBN(old.isbn||"")!==normISBN(isbn)?old:{...old,name:old.name.trim()?old.name:result.name,author:old.author?.trim()?old.author:result.author});}
      setBoxResult(result);
      setBoxMessage(result.name?result.contents.length?"Set found. Review the listed titles before adding them.":"Set found. The catalog does not list individual books; add or link them below.":result.failed?"Set lookup incomplete. Try again or enter details manually.":"No exact set found. Enter details manually.");
    }catch(e){if(!ctl.signal.aborted)setBoxMessage("Unable to look up this set. Try again or enter details manually.");}
    finally{if(boxRequest.current===ctl){boxRequest.current=null;setBoxBusy(false);}}
  }
  React.useEffect(()=>{
    if(!route.id&&route.seed?.kind==="box"&&validISBN(cleanISBN(route.seed.isbn||"")))void findBox(route.seed.isbn);
    return ()=>{boxRequest.current?.abort();boxRequest.current=null;};
  },[]);
  const prior = list.find((s) => s.id === draft.id);
  guard.current = scan
    ? () => scanner(false)
    : index !== null
      ? () => editMember(null)
      : deleting
        ? () => confirm(false)
        : dirty
          ? "dirty"
          : null;
  const books = data.books
    .map((b) => staged.get(b.id)?.book || b)
    .concat([...staged.values()].filter((e) => !e.original).map((e) => e.book));
  if(route.id&&!prior){guard.current=null;return <Body compact><Card compact><Label>Boxed set or series no longer available.</Label></Card></Body>;}
  if (fullEntry) {
    return <Editor key={fullEntry.key} checklistEntry={{seed:fullEntry.seed,field:draft.kind==="box"?"boxedSet":"series",onlineEdition:fullEntry.onlineEdition,cancel:()=>{setFullEntry(null);editMember(null)},commit:async(book,mutate,again)=>{
      if(!draft.name.trim())return Alert.alert("Enter a name for the set before saving books.");
      if(!book.title?.trim())return Alert.alert("Enter a book title.");
      const members=draft.members.slice();
      const existing=members[fullEntry.index];
      members[fullEntry.index]={...fullEntry.member,title:book.title.trim(),author:book.author||"",isbn:book.isbn||"",volume:book.volume||"",bookId:book.id};
      const nextDraft={...draft,members};
      const nextStaged=new Map(staged);
      if(existing?.bookId&&existing.bookId!==book.id)nextStaged.delete(existing.bookId);
      const ok=await save(d=>{
        if(checkedISBN(book.isbn)&&[...d.books,...[...nextStaged.values()].map(e=>e.book)].some(b=>isbnSearchMatch(book.isbn,b.isbn)))throw Error("This ISBN is already in your library. Link the existing copy instead.");
        mutate(d);
        commitChecklist(d,nextDraft,nextStaged);
      });
      if(!ok)return;
      set(nextDraft);stage(new Map());mark(false);setFullEntry(null);type("");guard.current=null;
      if(again&&members.length<200){editMember(members.length);scanner(true)}else editMember(null);
    }}}/>;
  }
  if (scan && index === null)
    return (
      <ISBNScanner
        onScan={(isbn) => {
          changeBoxISBN(isbn);
          scanner(false);
          void findBox(isbn);
        }}
        onClose={() => scanner(false)}
      />
    );
  if (deleting)
    return (
      <Body
        actions={(
          <>
            <Button
              tone="danger"
              onPress={async () => {
                if (
                  await save((d) => {
                    d.settings.seriesSets = d.settings.seriesSets.filter(
                      (x) => x.id !== draft.id,
                    );
                  })
                )
                  back(true, route.fromBoxedSetDetails ? 2 : 1);
              }}
            >
              Confirm Removal
            </Button>
            <Button onPress={() => confirm(false)}>Cancel</Button>
          </>
        )}
      >
        <Card title="Remove Checklist?">
          <Label>Individual books will stay in your library.</Label>
        </Card>
      </Body>
    );
  if (index !== null) {
    const existing = draft.members[index];
    const member = existing || {
      id: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2),
      title: "",
      author: "",
      isbn: "",
    };
    function apply(m, book) {
      const next = new Map(staged);
      if (existing?.bookId && existing.bookId !== m?.bookId)
        next.delete(existing.bookId);
      if (book)
        next.set(book.id, {
          original: data.books.find((x) => x.id === book.id),
          book,
        });
      stage(next);
      const members = draft.members.slice();
      if (m) members[index] = m;
      else members.splice(index, 1);
      patch({ members });
      editMember(null);
    }
    return (
      <Member
        member={member}
        members={draft.members}
        books={books}
        original={!!existing}
        accept={apply}
        openBook={(m,metadata)=>{
          if(!draft.name.trim()){Alert.alert("Enter a name for the set before adding books.");return}
          const seed={...bookSeed(metadata||{}),title:m.title||metadata?.title||"",author:m.author||metadata?.author||"",isbn:m.isbn||metadata?.isbn||"",owned:true,wishlist:false,borrowed:false,[draft.kind==="box"?"boxedSet":"series"]:draft.name.trim()};
          setFullEntry({key:Date.now().toString(36),index,member:m,seed,onlineEdition:!!metadata});
        }}
        cancel={() => editMember(null)}
        initialISBN={initialISBN}
        remove={() => apply(null)}
        scanning={scan}
        scan={scanner}
      />
    );
  }
  function patch(v) {
    mark(true);
    set(old=>({ ...old, ...v }));
  }
  function add(b) {
    if (draft.members.length >= 200)
      return Alert.alert("Maximum 200 books per checklist.");
    let id = Date.now();
    while (draft.members.some((member) => String(member.id) === String(id)))
      id++;
    const m = {
      id: String(id),
      title: b.title,
      author: b.author || "",
      volume: b.volume || "",
      isbn: b.isbn || "",
    };
    if (b.id) m.bookId = b.id;
    patch({ members: [...draft.members, m] });
    type("");
  }
  async function submit() {
    if (await save((d) => commitChecklist(d, draft, staged))) back(true, route.fromBoxedSetDetails && draft.kind !== "box" ? 2 : 1);
  }
  return (
      <Body actions={<Button tone="save" onPress={submit} disabled={!draft.name.trim() || !dirty || busy || boxBusy}>Save</Button>}>
        {draft.kind==="box"&&<LookupNotice screen="box"/>}
        <Card title={route.name==="Edit Boxed Set"?"Boxed Set Information":"Series / Boxed Set"}>
          <Choices
            options={["Series", "Boxed Set"]}
            set={(v) => {
              cancelBoxLookup();patch({kind:v==="Series"?"series":"box",...(v==="Series"?{isbn:""}:{})});
            }}
            value={draft.kind === "box" ? "Boxed Set" : "Series"}
          />
          <Field
            title="Name"
            value={draft.name}
            set={(name) => patch({ name })}
          />
          {draft.kind === "box" && <>
            <Field title="Author" value={draft.author} set={author=>patch({author})}/>
            <ISBNField title="Boxed Set ISBN" value={draft.isbn} set={changeBoxISBN} scanAction={()=>scanner(true)} onSubmitEditing={()=>findBox(draft.isbn)}/>
            <View style={wrap}><Button tone="soft" disabled={boxBusy||!validISBN(cleanISBN(draft.isbn||""))} onPress={()=>findBox(draft.isbn)}>{boxBusy?"Searching…":"Look Up Boxed Set"}</Button>{boxBusy&&<Button tone="soft" onPress={cancelBoxLookup}>Cancel Lookup</Button>}</View>
            {!!boxMessage&&<Label>{boxMessage}</Label>}
            {boxResult?.name&&boxResult.name!==draft.name&&<Button tone="soft" onPress={()=>patch({name:boxResult.name})}>Use Catalog Name · {boxResult.name}</Button>}
            {boxResult?.author&&boxResult.author!==draft.author&&<Button tone="soft" onPress={()=>patch({author:boxResult.author})}>Use Catalog Author · {boxResult.author}</Button>}
            {!!boxResult?.contents.length&&<View style={{gap:4}}><Label bold>Suggested Contents</Label><Label style={{fontSize:12}}>Check the titles against your box. Catalog contents may include non-book entries.</Label>{boxResult.contents.map((m,i)=><Label key={i}>{m.title}{m.author?" · "+m.author:""}</Label>)}<Button tone="soft" onPress={()=>{patch({members:addBoxContents(draft.members,boxResult.contents,draft.isbn),contentsConfirmed:false});setBoxResult(old=>({...old,contents:[]}));}}>Add Listed Titles</Button></View>}
          </>}
          {prior && (
            <Button tone="danger" onPress={() => confirm(true)}>
              Remove Checklist
            </Button>
          )}
          <Toggle
            title="Contents Confirmed"
            on={draft.contentsConfirmed}
            set={(contentsConfirmed) => patch({ contentsConfirmed })}
          />
        </Card>
        <Card title="Members">
          {draft.members.map((m, i) => (
            <View key={m.id || i}>
              <Label bold>{m.title}</Label>
              <Label>{[m.author, m.isbn].filter(Boolean).join(" · ")}</Label>
              <Label>
                {(() => {
                  const b = books.find((x) => x.id === m.bookId);
                  return b?.owned
                    ? "Owned"
                    : b?.wishlist
                      ? "Wishlist"
                      : b
                        ? "Linked"
                        : "Missing";
                })()}
              </Label>
              <Button small tone="soft" onPress={() => editMember(i)}>
                {"Edit Member " + (i + 1)}
              </Button>
            </View>
          ))}
          <Button
            disabled={draft.members.length >= 200}
            onPress={() => editMember(draft.members.length)}
          >
            Add Member
          </Button>
          <ScanSearchField title="Find A Book" value={q} set={type} onScan={openMemberISBN} onSubmitEditing={()=>{if(checkedISBN(q))openMemberISBN(q)}} />
          {!!q.trim() && (
            <>
              {checkedISBN(q)?<Button onPress={()=>openMemberISBN(q)}>Look Up Book</Button>:<Button onPress={() => add({ title: q.trim() })}>Add Missing Title</Button>}
              {data.books
                .filter(
                  (b) =>
                    (isbnSearchMatch(q,b.isbn) || [b.title, b.author, b.isbn]
                      .join(" ")
                      .toLowerCase()
                      .includes(q.toLowerCase())) &&
                    !draft.members.some((m) => m.bookId === b.id),
                )
                .slice(0, 20)
                .map((b) => (
                  <BookRow key={b.id} book={b} small action={() => add(b)} />
                ))}
            </>
          )}
        </Card>
      </Body>
  );
}




