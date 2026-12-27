import {directOpenLibrary} from "./providerPolicy";
import {isbnSearchStatus,SearchISBNStatus} from "../port/ISBNStatus";
import {SafeModal} from "./SafeModal";
import {Glyph} from "../port/camera/Controls";
import ISBNScanner from "../port/camera/ISBNScanner";
import {actionColors,pillStyle,pillText} from "../port/actionStyle";
import {usePageScroll,pageScrollKey} from "./pageScroll";
import {KeyboardAwareScroll} from "./KeyboardAwareScroll";
import {measureBanner} from "./headerBounds";
import {SymbolIcon} from "./Symbols";
import {SignInMethodIcon} from "./SignInMethodIcon";
import {useCachedCover} from "./persistentCovers";
import { palette, surfaceColors, DEFAULT_THEME } from "./palette";
import { Badges } from "./Badges";
export { Badges };
import { editionType, launchEdition } from "./edition";
import { editionAddress } from "./rules";
import React, { useContext, createContext } from "react";
import {
  Text,
  View,
  Image,
  Pressable,
  TextInput,
  ScrollView,
  Switch,
  useWindowDimensions,
  Platform,
  Keyboard,
} from "react-native";
import { SvgXml } from "react-native-svg";
import {
  themes,
  ownsCopy,
  validCatalogFrame,
  hasBookCover,
  coverCrop,
} from "./rules";
import { media, bookCompletionPercent } from "../port/core";
export const Context = createContext(null),
  useApp = () => useContext(Context);
export function useBackOverlay(visible,close){
 const {overlays}=useApp();
 const callback=React.useRef(close);
 callback.current=close;
 React.useLayoutEffect(()=>{
   if(!visible||!overlays)return;
   const dismiss=()=>callback.current();
   overlays.current.push(dismiss);
   return ()=>{overlays.current=overlays.current.filter(fn=>fn!==dismiss)};
 },[visible,overlays]);
}
export function colors(s = {}) {
  const [green, gold, paper, ink, card, headerInk] =
    (s.theme === "Custom" ? palette(s.customTheme) : themes[s.theme]) ||
    themes[DEFAULT_THEME];
  const surfaces=surfaceColors([green,gold,paper,ink,card,headerInk]);
  return {
    ...surfaces,
    green,
    gold,
    paper,
    ink,
    card,
    headerInk,
    border: ink + "40",
    line: ink + "25",
    negative: surfaces.dark ? "#ffabab" : "#a12236",
    positive: surfaces.dark ? "#88eeb3" : "#1c6948",
  };
}
export const row = { flexDirection: "row", alignItems: "center", gap: 7 },
  wrap = { ...row, flexWrap: "wrap" },
  fill = { flex: 1, minWidth: 0 };
export function Label({ children, big, bold, color, style, numberOfLines, literary }) {
  const { t } = useApp();
  return (
    <Text
      numberOfLines={numberOfLines}
      ellipsizeMode="tail"
      style={[
        {
          color: color || t.ink,
          fontSize: big ? 19 : 15,
          fontWeight: bold || big ? "700" : "400",
          fontFamily: literary ? "serif" : undefined,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}
export function Banner({reportIssue}={}) {
  const { t, data, font } = useApp(),
    w = useWindowDimensions().width;
  const [measuredWidth,setMeasuredWidth]=React.useState(0);
  const web=Platform.OS==="web";
  const width=web?(measuredWidth||w):w;
  // Web does not implement native adjustsFontSizeToFit. Reserve actual shelf
  // space and size using the measured title advance (8.23 em in Great Vibes;
  // a conservative 13.5 em for the serif fallback) plus side-bearing margin.
  const shelfWidth=web?Math.min(50,Math.max(24,width*0.12-4)):50;
  const gutter=web?shelfWidth+4:54;
  const titleSize=web?Math.min(36,Math.max(10,(width-2*gutter-8)/(font?8.65:13.5))):Math.min(36,w*0.087);
  const measureWidth=event=>{const next=event.nativeEvent.layout.width;if(web&&next>0)setMeasuredWidth(prior=>Math.abs(prior-next)<0.5?prior:next)};
  const banner=React.useRef(null);
  return (
    <View ref={banner} testID="app-banner" onLayout={event=>{measureWidth(event);measureBanner(banner.current,event.nativeEvent.layout)}}
      style={{
        backgroundColor: t.green,
        alignItems: "center",
        paddingVertical: 5,
        borderBottomColor: t.gold,
        borderBottomWidth: 3,
        paddingHorizontal:gutter,
      }}
    >
      {reportIssue&&<Pressable accessibilityRole="button" accessibilityLabel="Report An Issue" onPress={reportIssue} style={{position:"absolute",right:4,top:0,width:44,height:32,zIndex:2,alignItems:"center",justifyContent:"center"}}><Text style={{color:t.headerInk,fontWeight:"700",fontSize:19}}>?</Text></Pressable>}
      {[0, 1].map((i) => (
        <View
          key={i}
          testID={i?"ttc-banner-shelf-right":"ttc-banner-shelf-left"}
          style={{
            position: "absolute",
            bottom: 0,
            [i ? "right" : "left"]: 0,
            transform: [{ scaleX: i ? -1 : 1 }],
          }}
        >
          <SvgXml xml={require("./shelf.json")} width={shelfWidth} height={shelfWidth*73/50} />
        </View>
      ))}
      <Text
        numberOfLines={1}
        style={{ fontFamily: "serif", fontStyle: "italic", color: t.headerInk }}
      >
        {data?.settings?.libraryName || "Personal Library"}
      </Text>
      <Text
        testID="ttc-banner-title"
        numberOfLines={web?undefined:1}
        adjustsFontSizeToFit={!web}
        style={{
          color: t.headerInk,
          fontFamily: font ? "GreatVibes" : "serif",
          fontSize:titleSize,
          ...(web?{width:"100%",textAlign:"center"}:null),
        }}
      >
        The Thousandth Chapter
      </Text>
      <Text
        style={{ color: t.headerInk, fontFamily: "serif", fontStyle: "italic" }}
      >
        Collect · Read · Remember
      </Text>
    </View>
  );
}
// Shared ordinary action style: short, rounded and theme-aware. Dedicated
// camera, navigation and other gesture-critical targets keep their own sizes.
const actionGlyphs={
  books:"M4 4h5v16H4zM12 4h4v16h-4zM18 5l3 14",
  refresh:"M20 7a8 8 0 1 0 1 9 M20 2v5h-5",
  plus:"M12 5v14M5 12h14",edit:"M4 20h4L20 8l-4-4L4 16zM14 6l4 4",
  shield:"M12 3l8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6zM8 12l3 3 5-6",
  hand:"M5 12v-2a2 2 0 0 1 4 0V5a2 2 0 0 1 4 0v5-2a2 2 0 0 1 4 0v3a2 2 0 0 1 4 0v3a7 7 0 0 1-7 7h-3l-6-6a2 2 0 0 1 0-3z",
  mail:"M3 5h18v14H3zM3 6l9 7 9-7",
  trash:"M4 7h16M9 3h6M7 7l1 14h8l1-14M10 10v8M14 10v8",
  unlink:"M4 4l16 16M8 16l-1 1a4 4 0 0 1-6-6l4-4M16 8l1-1a4 4 0 0 1 6 6l-4 4",
  check:"M5 12l4 4L19 6",close:"M6 6l12 12M18 6L6 18",
  calendar:"M4 5h16v16H4zM4 10h16M8 3v4M16 3v4",undo:"M4 10l5-5M4 10h11a5 5 0 0 1 0 10",
  return:"M4 8l5-5M4 8h12a4 4 0 0 1 0 8h-4",chevron:"M5 9l7 7 7-7"
};
export function Button({children,onPress,disabled,tone,small,compact,accessibilityLabel,icon,signInMethod,selected,testID,tight=false}) {
  const {t}=useApp();
  const {fg}=actionColors(t,tone,selected);
  return <Pressable testID={testID}
    accessibilityRole="button" accessibilityLabel={accessibilityLabel}
    accessibilityState={{disabled:!!disabled,...(selected!==undefined?{selected}:null)}}
    disabled={disabled} onPress={onPress}
    hitSlop={6} style={({pressed})=>({...pillStyle(t,{tone,selected,disabled,pressed,icon:icon||signInMethod}),...(tight?{paddingHorizontal:2,gap:1}:null)})}>
    {!!actionGlyphs[icon]&&<SvgXml width={13} height={13} xml={'<svg viewBox="0 0 24 24" fill="none" stroke="'+fg+'" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+actionGlyphs[icon]+'"/></svg>'}/>}
    {!!signInMethod&&<View accessible={false} importantForAccessibility="no-hide-descendants" style={{width:20,alignItems:"center",justifyContent:"center"}}><SignInMethodIcon method={signInMethod} color={fg} size={17}/></View>}
    <Text numberOfLines={tight?1:undefined} adjustsFontSizeToFit={tight} minimumFontScale={tight?.9:undefined} style={pillText(t,tone)}>{children}</Text>
  </Pressable>;
}
export function Card({ title, children, gap=9, compact=false, paddingVertical }) {
  const { t } = useApp();
  return (
    <View
      style={{
        borderRadius: compact?10:14,
        padding: compact?9:12,
        ...(paddingVertical!==undefined?{paddingVertical}:null),
        gap,
        backgroundColor: t.card,
        borderColor: t.line,
        borderWidth: 1,
      }}
    >
      {title && <Label big>{title}</Label>}
      {children}
    </View>
  );
}
export function ActionBar({ children, justifyContent="center" }) {
  const { t } = useApp();
  return (
    <View
      testID="page-actions"
      style={{
        ...wrap,
        alignItems: "stretch",
        flexShrink: 0,
        justifyContent,
        padding: 8,
        backgroundColor: t.card,
        borderTopWidth: 1,
        borderTopColor: t.line,
      }}
    >
      {children}
    </View>
  );
}
export function Body({ children, actions, stickyHeaderIndices, compact=false, scrollEnabled=true }) {
  const {route,scrollPositions}=useApp()||{};
  const scroll=usePageScroll(scrollPositions,pageScrollKey(route));
  const content = (
    <KeyboardAwareScroll testID="page-scroll" {...scroll.props}
      scrollEnabled={scrollEnabled} stickyHeaderIndices={stickyHeaderIndices} style={actions ? fill : undefined}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: compact?8:10, gap: compact?5:10, paddingBottom: actions ? 12 : compact?24:40 }}
    >
      {children}
    </KeyboardAwareScroll>
  );
  if (!actions) return content;
  return (
    <View style={fill}>
      {content}
      <ActionBar>{actions}</ActionBar>
    </View>
  );
}
export function Field({ title, value, set, numeric, inputRef, compact=false, scanAction, isbnSearch=!!scanAction, ...props }) {
  const { t } = useApp();
  const isbnStatus=isbnSearch?isbnSearchStatus(value):null;
  return (
    <View style={{ gap: compact?2:4 }}>
      {title && <Label bold style={compact?{fontSize:13}:undefined}>{title}</Label>}
      <View style={{position:"relative"}}>
      <TextInput
        ref={inputRef}
        accessibilityLabel={title}
        value={String(value ?? "")}
        onChangeText={set}
        keyboardType={numeric ? "number-pad" : "default"}
        inputMode={props.keyboardType==="decimal-pad"?"decimal":numeric||props.keyboardType==="number-pad"?"numeric":undefined}
        style={{
          color: t.ink,
          borderWidth: 1,
          borderColor: t.border,
          borderRadius: 8,
          backgroundColor: t.paper,
          minHeight: compact?(props.multiline?66:34):44,
          paddingHorizontal: compact?8:9,
          paddingVertical: compact?4:9,
          fontSize: compact?14:16,
          ...(compact&&props.multiline?{textAlignVertical:"top"}:{}),
        }}
        placeholderTextColor={t.ink + "99"}
        {...props}
        {...((scanAction||isbnStatus)?{style:[{color:t.ink,borderWidth:1,borderColor:t.border,borderRadius:8,backgroundColor:t.paper,minHeight:44,paddingHorizontal:9,paddingVertical:9,fontSize:16},props.style,{paddingRight:scanAction?48:9,paddingLeft:isbnStatus?(isbnStatus.valid?28:114):9,minHeight:44,...(isbnStatus?{textAlign:"right"}:null)}]}:{})}
      />
      <SearchISBNStatus status={isbnStatus} theme={t} style={{position:"absolute",left:8,top:0,bottom:0,width:isbnStatus?.valid?18:104,justifyContent:"flex-start"}}/>
      {scanAction&&<Pressable accessibilityRole="button" accessibilityLabel="Scan ISBN" onPress={()=>{Keyboard?.dismiss?.();scanAction()}} style={{position:"absolute",right:0,top:0,bottom:0,width:44,alignItems:"center",justifyContent:"center"}}><Glyph name="scan" color={t.accentInk||t.ink}/></Pressable>}
      </View>
    </View>
  );
}
export function ScanSearchField({onScan,scanLabel, ...props}) {
  const {limited,t}=useApp();
  const [scanning,scan]=React.useState(false);
  const close=()=>scan(false);
  useBackOverlay(scanning,close);
  return <>
    {!!scanLabel&&!limited&&props.editable!==false&&<Button onPress={()=>{Keyboard?.dismiss?.();scan(true)}}>{scanLabel}</Button>}
    <Field {...props} isbnSearch={!limited} scanAction={!limited&&props.editable!==false?()=>scan(true):undefined}/>
    {scanning&&<SafeModal visible onRequestClose={close} areaStyle={{backgroundColor:"#19171c"}} animationType="none"><ISBNScanner accent={t.green} onClose={close} onScan={isbn=>{close();(onScan||props.set)(isbn)}}/></SafeModal>}
  </>;
}
export function Toggle({ title, on, set, disabled=false }) {
  return (
    <View style={row}>
      <Switch accessibilityLabel={title} value={!!on} onValueChange={set} disabled={disabled} />
      <Label style={fill}>{title}</Label>
    </View>
  );
}
export function Choices({ options, value, set, compact=false, disabled=false }) {
  return (
    <View style={wrap}>
      {options.map((x) => (
        <Button
          key={x}
          small compact={compact} disabled={disabled}
          selected={x===value}
          tone={x === value ? (compact?"selected":undefined) : (compact?"plain":"soft")}
          onPress={() => set(x)}
        >
          {x || "All"}
        </Button>
      ))}
    </View>
  );
}
// A shared Reading grant exposes only the server's rounded percentage, never raw position.
export function sharedProgressPercent(b){
 return b?.sharedReading===true&&Number.isInteger(b.sharedProgressPercent)&&b.sharedProgressPercent>=0&&b.sharedProgressPercent<=100?b.sharedProgressPercent:null;
}
export function Cover({ book: b, width = 78, compactProgress = false, sliderHeaderHeight = 0, thumbnail = false, hideProgress = false, onImageLoad, onImageError }) {
  const { t, data, account, deferCoverIO } = useApp(),
    p = b.sharedReading===true||b.sourceId ? sharedProgressPercent(b) : bookCompletionPercent(b),
    hasProgress = !hideProgress && (b.sharedReading===true || b.status === "Reading") && p != null;
  const cachedCover=useCachedCover(account,data,b,!deferCoverIO,thumbnail);
  const hasCover=hasBookCover(b);
  // Record a failure against the particular URI/attempt, never against a
  // book forever. A late native callback from the replaced image must not
  // hide a fresh local or remote cover.
  // Never serialize embedded image bytes into a huge React key. Use a small
  // monotonic image identity; retain the original reference for comparisons.
  const source=React.useRef({raw:null,uri:null,serial:0});
  if(source.current.raw!==b.cover||source.current.uri!==cachedCover.uri)
    source.current={raw:b.cover,uri:cachedCover.uri,serial:source.current.serial+1};
  const sourceKey=source.current.serial;
  const [attempt,setAttempt]=React.useState(null);
  const retry=attempt?.key===sourceKey?attempt.count:0;
  const token=sourceKey+":"+retry;
  const latest=React.useRef(token);
  latest.current=token;
  const broken=retry>=2;
  const showImage=hasCover&&cachedCover.uri&&!broken;
  const imageFailed=()=>{
    if(latest.current!==token)return;
    onImageError?.(cachedCover.uri);
    if(cachedCover.fail())return;
    // On iOS, retry a failed HTTP-cache load once without trusting the
    // stale image-cache entry. A successful disk hit never downloads again.
    setAttempt({key:sourceKey,count:Platform.OS==="ios"&&retry===0&&/^https:\/\//i.test(cachedCover.uri)?1:2});
  };
  const cutout = /^data:image\/png;base64,/i.test(b.cover || "");
  const f = cutout ? null : b.catalogCoverFrame,
    frame = validCatalogFrame(f),
    crop = coverCrop(b);
  const imageStyle = frame
    ? {
        position: "absolute",
        width: (100 * f.width) / f.w + "%",
        height: (100 * f.height) / f.h + "%",
        top: (-100 * f.y) / f.h + "%",
        left: (-100 * f.x) / f.w + "%",
      }
    : { width: "100%", height: "100%" };
  const progress = hasProgress ? (
        <View accessible accessibilityRole="progressbar"
          accessibilityLabel={(media(b) === "audio" ? "Listening" : "Reading") + " · " + b.title}
          accessibilityValue={{min:0,max:100,now:p}}
          style={{...row, height:16, gap:4}}>
          <SvgXml width={15} height={15} xml={'<svg viewBox="0 0 24 24" fill="none" stroke="'+t.ink+'" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="'+
            (media(b)==="audio" ? "M3 16v-4a9 9 0 0118 0v4M3 13h4v8H5a2 2 0 01-2-2zM21 13h-4v8h2a2 2 0 002-2z" : "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14")+'"/></svg>'} />
          <View style={{flex:1, height:6, borderRadius:4, backgroundColor:t.line}}>
            <View style={{ width:p+"%", height:6, borderRadius:4, backgroundColor:t.accentFill }} />
          </View>
        </View>
      ) : null;
  const shelf = sliderHeaderHeight > 0;
  return (
    <View style={{ width, gap: shelf ? 0 : 3 }}>
      {shelf ? <View testID="home-slider-progress-band" style={{height:sliderHeaderHeight,justifyContent:"center"}}>{progress}</View> : progress}
      <View
        style={{
          width,
          height: width * 1.46 - (compactProgress && hasProgress && !shelf ? 19 : 0),
          borderRadius: 6,
          overflow: "hidden",
          backgroundColor: hasCover&&!broken?(cutout?"transparent":t.card):t.green,
          justifyContent: "center",
        }}
      >
        {showImage ? (
          <View
            style={{
              width: "100%",
              height: "100%",
              overflow: "hidden",
              transformOrigin: crop.x + "% " + crop.y + "%",
              transform: [{ scale: cutout ? 1 : crop.zoom }],
            }}
          >
            <Image
              key={token}
              accessibilityLabel={b.title}
              source={{ uri: cachedCover.uri, cache: retry===1?"reload":directOpenLibrary(cachedCover.uri)?"default":"force-cache" }}
              fadeDuration={0}
              onError={imageFailed}
              onLoad={onImageLoad ? e=>{if(latest.current===token)onImageLoad(e,cachedCover.sourceUrl||cachedCover.uri);} : undefined}
              resizeMode={
                !cutout && (frame || data.settings.stretchCoverPhotos || (compactProgress && hasProgress && !shelf))
                  ? "stretch"
                  : "contain"
              }
              style={imageStyle}
            />
          </View>
        ) : (
          <Text
            numberOfLines={3}
            accessibilityLabel="No Cover Found"
            style={{ color: hasCover&&!broken?t.ink:t.headerInk, textAlign: "center", padding: 4, fontSize:width<55?10:12 }}
          >
            No Cover Found
          </Text>
        )}
      </View>
    </View>
  );
}
export function BookRow({
  hideDivider = false,
  book: b,
  action,
  small,
  compact,
  showLink,
  rating,
  completed,
  archived,
  titleMatch,
  authorMatch,
}) {
  const { open, t, showThoughts, limited } = useApp();
  return (
    <Pressable
      onPress={action || (() => open("Book Details", { id: b.id }))}
      style={{
        ...row,
        borderBottomWidth: hideDivider ? 0 : 1,
        borderBottomColor: t.line,
        paddingVertical: compact ? 5 : 9,
      }}
    >
      <Cover book={b} width={small ? 43 : 73} />
      <View style={{ ...fill, gap: compact?2:5 }}>
        <View style={{ ...row, gap: 3 }}>
          <View style={{ ...row, ...fill, gap: 1 }}>
            <Label big literary style={{flexShrink:1,...(compact?{fontSize:15}:{} )}}>{b.title}</Label>
            {titleMatch}
          </View>
          {!archived &&
            !limited &&
            showThoughts &&
            !b.sourceId &&
            !!b.id &&
            !!String(b.notes ?? "").trim() && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={"View Thoughts And Feelings · " + b.title}
                style={{
                  minWidth: 36,
                  minHeight: 36,
                  alignItems: "center",
                  justifyContent: "center",
                }}
                onPress={(e) => {
                  e?.stopPropagation?.();
                  showThoughts(b.id);
                }}
              >
                <SymbolIcon name="Thoughts & Feelings" size={22} color={t.ink}/>
              </Pressable>
            )}
        </View>
        <View style={{ ...row, gap: 2 }}>
          <Label style={{flexShrink:1,...(completed?{flex:1,minWidth:0}:null)}}>{b.author || "Unknown author"}</Label>
          {authorMatch}
          {showLink && !!editionType(b) && !!editionAddress(b.editionUrl) && (
            <Pressable accessibilityRole="button"
              accessibilityLabel={"Open " + editionType(b) + " · " + b.title}
              style={{minWidth:36,minHeight:36,alignItems:"center",justifyContent:"center"}}
              onPress={event => {
                event?.stopPropagation?.();
                return launchEdition(b);
              }}>
              <SymbolIcon name={media(b)==="audio"?"Open Audiobook":"Open eBook"} color={t.ink} size={21}/>
            </Pressable>
          )}
          {!!completed && (
            <View testID="completed-book-middle-row" style={{...row,flexShrink:0,gap:4,marginLeft:"auto"}}>
              <Label style={{fontSize:12,textAlign:"right"}}>{new Date(completed+"T12:00:00").toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"})}</Label>
              <Label>›</Label>
            </View>
          )}
          {!rating && !Number(b.rating) && !completed && <Label style={{marginLeft:"auto"}}>›</Label>}
        </View>
        {(!!rating || !!Number(b.rating)) && (
        <View style={{...wrap,gap:4}}>
          {rating || (!!Number(b.rating) && <Label bold>{b.rating} / 5</Label>)}
          {!completed&&<Label style={{marginLeft:"auto"}}>›</Label>}
        </View>
        )}
        {!small && <Badges book={b} />}
      </View>
    </Pressable>
  );
}


export function Band({children,soft=false}){
 const {t}=useApp();
 return <View style={{backgroundColor:soft?t.secondary:t.action,borderRadius:6,paddingVertical:soft?4:6}}>
 <Label bold color={soft?t.secondaryInk:t.actionInk} style={{fontSize:soft?15:17,textAlign:"center"}}>{children}</Label></View>
}




