import {enhancementPrefs,enhancementPreferenceChanges,applyEnhancementPreferences} from "./useEnhancementPrefs";
import {deviceQuickAdd} from "../port/deviceQuickAdd";
import {GettingStarted,UpcomingReleases,ReadingRecap,ReadingChallenges,IssueReport} from "./Enhancements";
import {QuickAdd} from "./QuickAdd";
import {attachAppearance,readDeviceTheme,prefetchAppearance} from "../port/deviceAppearance";
import {STARTUP_FALLBACK_MS,canRevealStartup,afterVisibleFrame,scheduleStartupRecovery} from "../port/startupPresentation";
import {cachedStartupRoute,scheduleStartupBackground} from "../port/startupResponsiveness";
import {retryProviderPolicyOnInteraction} from "./providerPolicy";
import {releaseNativeLaunch} from "./launchScreen";
import {pageScrollKey,resetPageScroll} from "./pageScroll";
import {fields as firestoreFields} from "../port/review";
import {count} from "../port/usage";
import {pageReads} from "../port/readCache";
import {userError} from "../port/userError";
import ChristmasGreeting from "./ChristmasGreeting";
import {BetaParticipationReminder,useBetaParticipationReminder} from "./BetaParticipationReminder";
import {ApplicationUpdates} from "./ApplicationUpdates";
import {markReached,bookSnapshotsDiffer} from "./milestones";
import {SymbolIcon} from "./Symbols";
import {verifiedEditions} from "./editionCache";
import {Contributor} from "./Contributor";
import {QuickScan} from "./QuickScan";
import { Thoughts } from "./Thoughts";
import { TitleLink } from "./TitleLink";
import { deadline } from "../port/deadline";
import { sharedSearch } from "./sharedSearch";
import { openLimitedOwner,openLimitedBeta } from "./limitedStore";
import {reportActivity} from "./adminActivity";
import {readLegacyDevice,preserveLegacyDevice} from "./legacyRecovery";
import {LegacyRecoveryScreen,recoveryRows} from "./LegacyRecoveryScreen";
import { mobileMode } from "./plans";
import {
  Archive,
  FreeManage,
  FreeHome,
  FreeGoals,
  LanguageSetup,
  LimitedActions,
} from "./Limited";
import { Enrollment, StatusCard } from "./Enrollment";
import { ClaimAccount, claimRoute } from "./ClaimAccount";
import { Setup, setupStage } from "./Onboarding";
import { DEFAULT_THEME } from "./palette";
import { Enlarged } from "./Photos";
import { Recommended, SharedShelf } from "./Discovery";
import { afterSave } from "./batch";
import { matchesOwnerEmail,isBetaOwner } from "./owner";
import {watchMaintenance,watchApproval} from "./maintenancePolicy";
import {MaintenanceScreen} from "./Maintenance";
import {betaCandidate} from "./releaseChannel";
import {liveServices} from "./liveServices";
import {liveFiles} from "./liveStorage";
import {openLiveLibrary} from "../port/liveLibrary";
import {readSnapshotPreference} from "../port/snapshotStorage";
import {verifiedPersonalWrite,activityRecheck,publishInteraction} from "../port/activityPolicy";
import {resolveStartupPreview,validLocalPreview,writePreviewLease,clearPreviewLease,isTransientStartup} from "../port/startupCache";
import { Providers } from "./Identity";
import { Match } from "./Match";
import { Shared, Loans } from "./Connected";
import { Metadata } from "./Collection";
import { Add, SetEditor } from "./Add";
import {BoxedSetDetails} from "./BoxedSetDetails";
import React, { useEffect, useRef, useState } from "react";
import Svg,{Circle} from "react-native-svg";
import {
  View,
  Pressable,
  Alert,
  BackHandler, Keyboard, ToastAndroid,
  AppState,
  ActivityIndicator,
  StatusBar,
  Text as RawStartupText,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { useFonts } from "expo-font";
import { initializeApp } from "firebase/app";
import {
  reload,
  initializeAuth,
  inMemoryPersistence,
  getReactNativePersistence,
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import config from "./firebase.json";
import { access, entitled, signInAvailable, registrationMode, claimApproval, confirmClaimApproval, revalidateStartupAccess, requestAccountEmail } from "./access";
import { files, openPrivateLibrary } from "../port/private";
import { watchReadingPrompt } from "./readingPrompt";
import { readingCalendar } from "../port/core";
import { today, prepareYear, pendingYear } from "./model";
import {
  Context,
  Banner,
  Label,
  Button,
  Card,
  Body,
  Field,
  colors,
  fill,
  row,
} from "./ui";
import {Shop} from "./Shop";
import {newTrip} from "./shopping";
import { tabs, SHOPPING_ENABLED } from "./rules";
import {configureTtcAppCheck} from "./appCheckSetup";
import { Library, Editor, Details } from "./Books";
import { Home, Goals, Log, Genres } from "./Reading";
import { Manage, Organization, DEFAULT_MANAGE_SECTION } from "./Manage";
import { MissingCovers } from "./MissingCovers";
const firebaseApp=initializeApp(config,betaCandidate?"ttc-beta":"private-review");
if(betaCandidate)configureTtcAppCheck(firebaseApp);
const auth = initializeAuth(firebaseApp, {
  persistence: betaCandidate?(Platform.OS==="web"?browserLocalPersistence:getReactNativePersistence(require("@react-native-async-storage/async-storage").default)):inMemoryPersistence,
});
import { ReviewFree } from "./UpgradeScreen";
import { readSource } from "./upgrade";
import { Inbox } from "./Inbox";
const screens = {
  ...(SHOPPING_ENABLED?{"Shopping Trip":Shop,"Before You Buy":Shop,"Shopping Cart":Shop,"Shopping History":Shop}:{}),
  "Notification History": Inbox,
  "Review Free Library": ReviewFree,
  "Recover Previous Library":LegacyRecoveryScreen,
  "Cover Photo": Enlarged,
  "Signature Photo": Enlarged,
  "Recommended for You": Recommended,
  "Shared Shelf": SharedShelf,
  "Book Matching": Match,
  "Shared Library": Shared,
  "Edit Shared Book Details": Contributor,
  "Borrowing & Lending": Loans,
  "View Book Metadata": Metadata,
  Home: Home,
  Library: Library,
  "Add Book": Add,
  "Series / Boxed Set": SetEditor,
  "Boxed Set Details": BoxedSetDetails,
  "Edit Boxed Set": SetEditor,
  "New Book": Editor,
  "Quick Add":QuickAdd,
  "Getting Started":GettingStarted,
  "Upcoming Releases":UpcomingReleases,
  "Reading Recap":ReadingRecap,
  "Reading Challenges":ReadingChallenges,
  "Report An Issue":IssueReport,
  "Review Scanned Book":QuickScan,
  "My Goals": Goals,
  Manage: Manage,
  "Missing Covers": MissingCovers,
  "Book Details": Details,
  "Title Link": TitleLink,
  "Edit Book": Editor,
  "Daily Reading Log": Log,
  "All Genres": Genres,
  Organization,
};
const titles = ["Home", "Library", "Add Book", "My Goals", "Manage"];
const passwordRecoveryService={
  async recover(email){await requestAccountEmail("reset",email)}
};
// Creating a Firebase identity never grants access. The verified account
// observer uses the deployed claimTesterApproval callable before opening a library.
const betaEnrollmentService={
 ...passwordRecoveryService,
 async registration(){return registrationMode()},
 async create(email,password){
  if(!betaCandidate||await registrationMode()==="closed"||!(await signInAvailable("emailPassword")))throw Error("Registration unavailable.");
  return (await createUserWithEmailAndPassword(auth,email,password)).user;
 },
 async verify(user){await requestAccountEmail("verify",user)},
 async refresh(user){await reload(user);if(user.emailVerified)await user.getIdToken(true);return user;},
 async approval(){return null},
 async claim(user){return claimApproval(user)},
 async joinOpen(user){return {enabled:(await claimApproval(user))==="accepted"}},
 async signOut(){await signOut(auth)}
};
function Login({beta=betaCandidate,registrationService=betaEnrollmentService}={}) {
  const inFlight = useRef(false);
  const [help, page] = useState(""),
    [error, message] = useState("");
  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => message(""), 6500);
    return () => clearTimeout(timer);
  }, [error]);
  const [email, user] = useState(""),
    [password, secret] = useState(""),
    [busy, wait] = useState(false);
  if (help) return <Enrollment initial={help} close={() => page("")}
    service={beta?(help==="recover"?passwordRecoveryService:registrationService):undefined} accepted={()=>page("")} />;
  async function login() {
    if (inFlight.current || busy || !password || !email.trim()) return;
    message("");
    if (!beta&&!matchesOwnerEmail(email))
      return message("Use your TTC owner email for private review.");
    inFlight.current = true;
    wait(true);
    try {
      if (!(await signInAvailable("emailPassword")))
        return message("Email sign-in is unavailable.");
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (e) {
      message(
        [
          "auth/wrong-password",
          "auth/invalid-credential",
          "auth/invalid-login-credentials",
          "auth/user-not-found",
        ].includes(e.code)
          ? "Check your email address and password."
          : "Unable to sign in. Reconnect and retry.",
      );
    } finally {
      inFlight.current = false;
      wait(false);
    }
  }
  return (
    <Body>
      <Card title="Welcome to Your Library">
        <Label>
          {beta?"Sign in with your approved TTC beta account.":"Private review · Sign in with your existing library account. Changes stay on this device."}
        </Label>
        <Field
          title="Email"
          value={email}
          set={(v) => {
            message("");
            user(v);
          }}
          editable={!busy}
          autoComplete="email"
          autoCapitalize="none"
          keyboardType="email-address"
        />
        <Field
          title="Password"
          value={password}
          set={(v) => {
            message("");
            secret(v);
          }}
          returnKeyType="go"
          onSubmitEditing={login}
          secureTextEntry
          editable={!busy}
          autoComplete="current-password"
          autoCapitalize="none"
        />
        {!!error && <Label bold>{error}</Label>}
        <Button signInMethod="Email" disabled={!email.trim() || !password || busy} onPress={login}>
          {busy ? "Signing In…" : "Sign In"}
        </Button>
        <Button
          disabled={busy}
          tone="soft"
          onPress={() => {
            secret("");
            page("recover");
          }}
        >
          Forgot Password?
        </Button>
        <Providers
          auth={auth}
          wait={wait}
          busy={busy}
          message={message}
          inFlight={inFlight}
        />
        {<Button
          disabled={busy}
          tone="soft"
          onPress={() => {
            secret("");
            page("register");
          }}
        >
          Create Account
        </Button>}
      </Card>
    </Body>
  );
}
const freeScreens = {
  Home: FreeHome,
  Manage: FreeManage,
  "My Goals": FreeGoals,
};
export function Reader({ repo, account, plan, font, logout, recheck, feedbackDelivery, sharingDelivery, loanDelivery, contributorDelivery, startupPending=false, startupCompact=false, startupSnapshot, onActivity, startupNoticePending=false,coverIOReady=false,quickAddStorage=liveFiles }) {
  const limited = !!repo.mode,
    readOnly = repo.mode === "annual-read-only";
  const root = readOnly ? "Library" : "Home";
  const [data, refresh] = useState(() => startupSnapshot||repo.snapshot()),
    [homeEditor,setHomeEditor] = useState(null),
    [stack, nav] = useState([{ name: root, tabRoot:true, navKey:0 }]),
    [busy, wait] = useState(false);
  const guard = useRef(null),
    seen = useRef(""),
    live = useRef(true),
    saving = useRef(false), scrollPositions=useRef({}), navSerial=useRef(0);
  useEffect(()=>{if(startupSnapshot)refresh(startupSnapshot)},[startupSnapshot]);
  const quickAddStore=React.useMemo(()=>!limited&&account?.uid?deviceQuickAdd(quickAddStorage,account.uid):null,[limited,account?.uid,quickAddStorage]);
  const [quickAddView,setQuickAddView]=useState(null);
  useEffect(()=>{
    if(!quickAddStore)return;
    const view=state=>setQuickAddView({store:quickAddStore,...state});
    const unsubscribe=quickAddStore.subscribe(view);
    view(quickAddStore.snapshot());
    void quickAddStore.load(data.settings?.quickAddEnabled);
    return unsubscribe;
  },[quickAddStore]);
  const quickAdd=quickAddView?.store===quickAddStore?quickAddView:null;
  const [profileColors, previewProfile] = useState(null);
  const [theme, preview] = useState(null),
    stage = limited
      ? data.languageSetupPending
        ? "language"
        : null
      : setupStage(data.settings);
  const reportInteraction=useRef(null);
  useEffect(()=>{
    if(!betaCandidate||stage||startupPending||!account)return;
    let alive=true;
    const active=()=>alive&&(AppState.currentState==="active"||(Platform.OS==="web"&&AppState.currentState!== "background"));
    const record=()=>{if(active())void reportActivity(account,liveFiles,active)};
    record();const sub=AppState.addEventListener("change",state=>{if(state==="active")record()});
    reportInteraction.current=record;
    return()=>{alive=false;reportInteraction.current=null;sub.remove()};
  },[account,stage,startupPending]);
  // Retain one short-lived inventory across Save & Next, scoped to this reader.
  const grantsKey = JSON.stringify(data.connectionDrafts || {});
  const trip=React.useMemo(()=>!SHOPPING_ENABLED||limited?null:newTrip(),[repo,account?.uid,limited]);
  const inventorySearch = React.useMemo(
    () => sharedSearch(account),
    [account, repo, grantsKey],
  );
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") inventorySearch.clear();
    });
    return () => {
      sub.remove();
      inventorySearch.clear();
      verifiedEditions.clear(account);
    };
  }, [inventorySearch]);
  useEffect(()=>()=>pageReads.invalidate(account),[account,repo]);
  const [thoughtId, showThoughts] = useState(null);
  const thought =
    thoughtId &&
    !limited &&
    data.books.find((b) => b.id === thoughtId && b.notes);
  const [calendarDay, setCalendarDay] = useState(today);
  useEffect(() => {
    function tick() {
      const day = today();
      if (day !== calendarDay) setCalendarDay(day);
    }
    const timer = setInterval(tick, 30000);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") tick();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [calendarDay]);
  const display = React.useMemo(() => {
    if (readOnly) return data;
    const next = { ...data, years: { ...data.years } };
    prepareYear(next, calendarDay);
    return next;
  }, [data, calendarDay, readOnly]);
  const yearReview = readOnly ? null : pendingYear(display, calendarDay);
  const route = stack[stack.length - 1],
    t = colors(
      stage === "profile" || stage === "library"
        ? { ...data.settings, theme: theme || DEFAULT_THEME }
        : route.name === "Manage" && profileColors
          ? profileColors
          : data.settings,
    );
  function transition(next, force = false, onProceed) {
    if (thought) return showThoughts(null);
    if (saving.current) return;
    const proceed = () => {
      guard.current = null;
      setHomeEditor(null);
      onProceed?.();
      nav(next);
    };
    if (!force && typeof guard.current === "function") return guard.current();
    if (!force && guard.current === "dirty")
      return Alert.alert("Discard unsaved changes?", undefined, [
        { text: "Cancel" },
        { text: "Discard", style: "destructive", onPress: proceed },
      ]);
    proceed();
  }
  function back(force = false, n = 1) {
    if(force!==true&&overlays.current.length){overlays.current.at(-1)();return;}
    transition(
      stack.length > n ? stack.slice(0, -n) : [{ name: root, tabRoot:true, navKey:0 }],
      force === true,
    );
  }
  function open(name, params = {}) {
    return openAfterCheck(name,params);
  }
  function openAfterCheck(name,params={}) {
    // A retired route must not mount or start any retailer/collection lookup.
    if(!SHOPPING_ENABLED){
      if(["Shopping Trip","Before You Buy","Shopping Cart","Shopping History"].includes(name))return;
      if(name==="Add Book"&&params.shopping)params={...params,shopping:false};
    }
    // Route older Collection Intelligence links into the unified Manage
    // hierarchy rather than resurrecting a second section selector.
    if(name==="Collection Intelligence"){
      const mode=params.mode;
      name="Manage";
      params={...params,section:mode==="Notifications"?"account":mode==="Catalog Health"||mode==="Field Review & Book Covers"?"catalog":mode==="Duplicates"?"duplicates":"health",healthSection:mode||"Insights"};
    }
    if (
      readOnly &&
      !["Book Details", "Cover Photo", "Signature Photo","Recover Previous Library"].includes(name)
    )
      return;
    if (
      limited &&
      !readOnly &&
      ![
        "Library",
        "Book Details",
        "Cover Photo",
        "My Goals",
        "All Genres",
        "Organization",
        "New Book",
        "Edit Book",
        "Recover Previous Library",
      ].includes(name)
    )
      return;

    transition((current) => [
      ...current,
      { name, fromDetails: route.name === "Book Details", ...params, navKey: ++navSerial.current },
    ]);
  }
  function replaceScan(name,params){
    if(limited||saving.current||!["Review Scanned Book","Quick Add"].includes(route.name))return;
    transition(s=>[...s.slice(0,-1),{...params,name,navKey:++navSerial.current}],true);
  }
  function nextScan(scan = true,added=true) {
    if(saving.current)return;
    guard.current = null;
    nav((s) => {const next=afterSave(s,scan,added);return [...next.slice(0,-1),{...next.at(-1),navKey:++navSerial.current}]});
  }
  function nextShoppingScan(){
    if(!SHOPPING_ENABLED||limited||startupPending||saving.current)return;
    let at=stack.length-1;
    while(at>=0&&["Before You Buy","Shopping Trip","Shopping History","Shopping Cart"].includes(stack[at].name))at--;
    const prior=stack[at];
    const reuse=prior?.name==="Add Book"&&prior.shopping;
    transition([...stack.slice(0,at+(reuse?0:1)),{name:"Add Book",tabRoot:true,
      shopping:true,scan:true,navKey:++navSerial.current}]);
  }
  function selectTab(name){
    return selectTabAfterCheck(name);
  }
  function selectTabAfterCheck(name){
    let latest=-1;
    for(let i=stack.length-1;i>=0;i--)if(stack[i].tabRoot&&stack[i].name===name){latest=i;break;}
    const active=[...stack].reverse().find(r=>titles.includes(r.name))?.name;
    if(name==="Add Book"&&stack[latest]?.shopping){
      transition([...stack.slice(0,active===name?latest:stack.length),{name,tabRoot:true,navKey:++navSerial.current}]);
      return;
    }
    if(active===name&&latest>=0){
      // A repeated selected tab returns to its root and scrolls to zero.
      // Do not remount the current root or discard filter/form state.
      const resetRoot=()=>resetPageScroll(scrollPositions,pageScrollKey(stack[latest]));
      if(latest!==stack.length-1)transition(stack.slice(0,latest+1),false,resetRoot);
      else if(!thought&&!saving.current)resetRoot();
      return;
    }
    const previous=latest>=0?stack[latest]:null;
    const navKey=++navSerial.current;
    if(previous&&name!=="Manage")scrollPositions.current[navKey]=scrollPositions.current[previous.navKey??previous.name]||0;
    transition([...stack,{...(name!=="Manage"?previous:null),name,tabRoot:true,navKey,
      ...(name==="Manage"?{section:DEFAULT_MANAGE_SECTION}:null)}]);
  }
  function remember(patch) {
    nav((s) => [...s.slice(0, -1), { ...s[s.length - 1], ...patch }]);
  }
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(()=>{
    if(!repo.refreshCloud||startupPending)return;
    const sub=AppState.addEventListener("change",async state=>{
      if(state!=="active"||saving.current||guard.current)return;
      try{const next=await repo.refreshCloud();if(next&&live.current)refresh(next)}catch(e){/* keep current snapshot; next save must pass its server revision */}
    });
    return ()=>sub.remove();
  },[repo,startupPending]);
  const pendingCloudSave=startupPending?null:repo.pendingSave?.();
  const localScanPending=pendingCloudSave?.kind==="local-scan";
  const legacySource=repo.legacySource?.();
  const legacyItems=legacySource?recoveryRows(legacySource,data.books):null;
  const showLegacyRecovery=legacyItems&&(legacyItems.rows.length||legacyItems.conflicts.length||legacyItems.drafts);
  async function resolveCloud(choice){
    if(saving.current)return;
    saving.current=true;wait(true);
    try{const next=await repo.resolvePending(choice);if(live.current)refresh(next)}
    catch(e){if(live.current)Alert.alert("Pending Cloud Save",userError(e,"The cloud save could not be confirmed. Please try again.","TTC-SAVE-003"))}
    finally{saving.current=false;if(live.current)wait(false)}
  }

  const exitAt=useRef(0),overlays=useRef([]);
  useEffect(()=>{
    const sub=AppState.addEventListener("change",state=>{if(state!=="active")exitAt.current=0});
    return ()=>sub.remove();
  },[]);
  useEffect(()=>{exitAt.current=0},[stack]);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if(Keyboard?.isVisible?.()){Keyboard.dismiss();exitAt.current=0;return true}
      if (thought) {
        showThoughts(null);
        return true;
      }
      if(overlays.current.length){overlays.current.at(-1)();return true}
      if (stack.length === 1 && !guard.current && route.name === root && !route.arranging){
        const now=Date.now();
        if(now-exitAt.current<2000){exitAt.current=0;return false}
        exitAt.current=now;
        ToastAndroid?.show?.("Press back again to exit",ToastAndroid.SHORT);
        return true;
      }
      exitAt.current=0;
      back();
      return true;
    });
    return () => sub.remove();
  });
  const readingDays = React.useMemo(
    () => (limited ? null : readingCalendar(data.books)),
    [limited, data.books],
  );
  useEffect(() => {
    if (
      startupPending ||
      startupNoticePending ||
      thought ||
      limited ||
      yearReview ||
      stage ||
      busy ||
      route.name !== "Home" ||
      route.arranging ||
      data.settings.trackReadingLog === false
    )
      return;
    return watchReadingPrompt({
      state: AppState,
      days: readingDays,
      answers: data.settings.readingAnswers || {},
      seen,
      blocked: () => !live.current || saving.current || !!guard.current,
      show: (date) => open("Daily Reading Log", { date, prompt: true }),
    });
  }, [
    route,
    data,
    yearReview,
    calendarDay,
    limited,
    stage,
    busy,
    readingDays,
    thought,startupPending,startupNoticePending,
  ]);
  async function save(change, scanId, operation) {
    if(startupPending){Alert.alert("Reconnect To Save","Your library is available from this device. Please reconnect to confirm access before saving.");return false;}
    if (saving.current) return false;
    saving.current = true;
    wait(true);
    try {
      const next = await repo.edit(data.revision, d=>{const result=change(d);if(!limited&&!operation&&(bookSnapshotsDiffer(d.books,data.books)||JSON.stringify(d.settings.milestones)!==JSON.stringify(data.settings.milestones)||d.settings.ownershipGoal!==data.settings.ownershipGoal))markReached(d,data);return result}, scanId, operation);
      if (!live.current) return false;
      refresh(next);
      return true;
    } catch (e) {
      if (live.current) {if(repo.pendingSave?.())refresh(repo.snapshot());Alert.alert("Unable To Save", userError(e,"Your changes could not be saved. Please try again.","TTC-SAVE-003"))}
      return false;
    } finally {
      saving.current = false;
      if (live.current) wait(false);
    }
  }
  async function saveSettings(change) { const ok=await save(change); if(ok) back(true); return ok; }
  // Read the existing confirmed/cached account settings. Skip unchanged
  // actions before entering the save journal or doing an access check.
  const enhancements={
    prefs:!limited&&account?.uid?enhancementPrefs(data.settings):null,
    quickAdd:quickAddStore?{ready:quickAdd?.ready===true,enabled:quickAdd?.enabled===true,error:quickAdd?.error===true,set:value=>quickAddStore.set(value)}:null,
    writable:!limited&&!startupPending&&!busy&&!pendingCloudSave&&!!account?.uid,
    patch:async changes=>{
      if(limited||!account?.uid||startupPending||saving.current||pendingCloudSave)return false;
      if(!Object.keys(enhancementPreferenceChanges(data.settings,changes)).length)return true;
      return save(d=>{applyEnhancementPreferences(d.settings,changes)});
    }
  };
  const activeTab=[...stack].reverse().find(x=>titles.includes(x.name))?.name;
  // The compact index is enough for Home and personal Library browsing.
  // Detail/photo/archive screens wait only for raw local hydration, not cloud.
  const compactBlocked=startupCompact&&![ "Home","Library","Manage" ].includes(route.name);
  const Page = (startupPending&&!cachedStartupRoute(route.name,route)||startupPending&&compactBlocked) ? StartupProtectedRoute :
    readOnly && route.name === "Library"
      ? Archive
      : (limited && freeScreens[route.name]) || screens[route.name];
  return (
    <Context.Provider
      value={{
        repo,enhancements,startupPending,startupCompact,deferCoverIO:startupPending&&!coverIOReady,trip,
        feedbackDelivery, sharingDelivery, loanDelivery, contributorDelivery,
        limited,
        readOnly,
        recheck,
        data: display,
        readingDays,
        yearReview,
        inventorySearch,
        account,
        plan,
        logout,
        font,
        t,
        refresh,
        save, saveSettings, scrollPositions, stackDepth:stack.length,
        busy,
        route,
        overlays, remember, homeEditor, setHomeEditor,
        open,
        back,
        guard,
        previewProfile,
        showThoughts,
        nextScan,replaceScan,nextShoppingScan,
        addFromLog: (text) => transition([{ name: "Add Book", text }]),
      }}
    >
      <SafeAreaView style={{ ...fill, backgroundColor: t.green }} onStartShouldSetResponderCapture={()=>{reportInteraction.current?.();onActivity?.();retryProviderPolicyOnInteraction();publishInteraction(account);return false}}>
        <StatusBar barStyle="light-content" />
        <Banner reportIssue={!stage&&!limited&&!startupPending&&feedbackDelivery&&route.name!=="Report An Issue"?()=>open("Report An Issue",{issueContext:{page:route.name==="Manage"?"Manage · "+(route.section||"menu"):route.name}}):undefined} />
        {!!pendingCloudSave&&!busy&&!saving.current&&<View style={{...row,padding:6,backgroundColor:t.card}}>
          <Label color={t.negative} style={fill}>{localScanPending?"A saved scan needs confirmation.":"An earlier save needs review before editing."}</Label>
          {pendingCloudSave.status==="retryable"&&<Button small disabled={busy} onPress={()=>resolveCloud("retry")}>{localScanPending?"Retry Scan":"Retry Save"}</Button>}
          <Button small tone="mutedDanger" disabled={busy} onPress={()=>Alert.alert(localScanPending?"Keep the current device library?":"Keep the current cloud library?",localScanPending?"The original scan draft is preserved on this device for recovery.":"The pending changes will be retained on this device, not uploaded.",[{text:"Cancel",style:"cancel"},{text:localScanPending?"Keep Local Library":"Keep Cloud Library",onPress:()=>resolveCloud("discard")}])}>{localScanPending?"Keep Local":"Keep Cloud"}</Button>
        </View>}
        {!!showLegacyRecovery&&route.name!=="Recover Previous Library"&&!stage&&<View style={{...row,padding:6,backgroundColor:t.card}}>
          <Label color={t.negative} style={fill}>Previous device records need review.</Label>
          <Button small tone="soft" disabled={busy} onPress={()=>open("Recover Previous Library")}>Review</Button>
        </View>}
        <KeyboardAvoidingView
          style={{ ...fill, backgroundColor: t.paper }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          {stage === "language" ? (
            <LanguageSetup />
          ) : stage ? (
            <Setup stage={stage} preview={preview} />
          ) : (
            <>
              {!route.tabRoot && route.name!=="Add Book" && !(route.name==="Manage"&&!limited) && route.name!=="Daily Reading Log" && route.name!=="Borrowing & Lending" && <View testID="secondary-page-header" style={{ ...row, paddingHorizontal: 10, minHeight: 43 }}>
                {stack.length > 1 && (
                  <Button small tone="soft" onPress={() => back()}>
                    ‹ Back
                  </Button>
                )}
                <Label style={fill} big>
                  {route.name==="Missing Covers"?"Missing & Found Covers":route.name}
                </Label>
                {busy ? (
                  <ActivityIndicator />
                ) : (
                  <Label style={{ fontSize: 12 }}>
                    {readOnly
                      ? "Read Only"
                      : limited
                        ? "Free · Local"
                        : ""}
                  </Label>
                )}
              </View>}
              <Page key={route.navKey??route.name} />
            </>
          )}
          {thought && (
            <Thoughts book={thought} close={() => showThoughts(null)} />
          )}
        </KeyboardAvoidingView>
        {readOnly ? (
          <LimitedActions />
        ) : (
          !stage && (
            <View style={row}>
              {tabs.map(([id, , label], i) => (
                <Pressable
                  key={id}
                  accessibilityRole="tab"
                  accessibilityLabel={label}
                  accessibilityState={{ selected: activeTab === titles[i] }}
                  style={{
                    ...fill,
                    alignItems: "center",
                    paddingVertical: 7,
                    borderRadius: 10,
                    backgroundColor:
                      activeTab === titles[i] ? "#ffffff22" : "transparent",
                  }}
                  onPress={() => selectTab(titles[i])}
                >
                  <SymbolIcon name={label} color={t.headerInk} size={22}/>
                  <RawStartupText numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}
                    style={{color:t.headerInk,fontSize:13,maxWidth:"100%",textAlign:"center"}}>
                    {label}
                  </RawStartupText>
                </Pressable>
              ))}
            </View>
          )
        )}
        {!stage&&!startupPending&&!startupNoticePending&&route.tabRoot&&betaCandidate&&Platform.OS!=="web"&&<ApplicationUpdates automatic/>}
      </SafeAreaView>
    </Context.Provider>
  );
}
function StartupProtectedRoute(){
 const {route,startupCompact}=React.useContext(Context);
 return <Body><Card title={route.name}><Label>{startupCompact?"Opening the rest of your saved library…":"Checking account access. Your personal library is available while this finishes."}</Label><Label>Use Home or Library to continue browsing.</Label></Card></Body>;
}
export function SignedOut(props) {
  return (
    <Context.Provider value={{ t: colors() }}>
      <Login {...props}/>
    </Context.Provider>
  );
}
// Returning accounts with a verified personal cache render the Reader instead.
// For first-run, expired or invalid caches show the branded fallback, with actual local milestones when available.
export function StartupShell({color="#76648b",ink="#76648b",completed,total,quiet=false,onRetry}={}){
 const [recovery,setRecovery]=useState(false);
 const tapped=useRef(false);
 useEffect(()=>{if(!onRetry||quiet)return;return scheduleStartupRecovery(()=>setRecovery(true));},[!!onRetry,quiet]);
 // Keep the native launch screen in front of this during normal restoration.
 // Web and native fallback must also never render an empty content frame.
 if(quiet)return <View testID="startup-local-frame" style={{...fill,alignItems:"center",justifyContent:"center",padding:24}}>
   <LabelStartup color={ink} size={21}>Your Next Chapter Awaits</LabelStartup>
 </View>;
 const measured=Number.isFinite(completed)&&Number.isFinite(total)&&total>0&&completed>=0&&completed<=total;
 const percent=measured?Math.floor(completed/total*100):null,r=46,c=2*Math.PI*r;
 return <View testID="startup-neutral-shell" style={{...fill,alignItems:"center",justifyContent:"center",gap:12,padding:24}}>
   {measured&&<View style={{width:114,height:114,alignItems:"center",justifyContent:"center"}}>
     <Svg width={114} height={114} style={{position:"absolute",top:0,left:0}}>
       <Circle cx={57} cy={57} r={r} fill="none" stroke={color+"35"} strokeWidth={8}/>
       {measured&&<Circle cx={57} cy={57} r={r} fill="none" stroke={color} strokeWidth={8} strokeLinecap="round" strokeDasharray={[c,c]} strokeDashoffset={c*(1-percent/100)} transform="rotate(-90 57 57)"/>}
     </Svg>
     <LabelStartup color={ink} size={24}>{percent}%</LabelStartup>
   </View>}
   <LabelStartup color={ink} size={21}>Your Next Chapter Awaits</LabelStartup>
   {recovery&&onRetry&&<View testID="startup-recovery" style={{gap:12,alignItems:"center",maxWidth:360}}>
     <LabelStartup color={ink} size={15}>Opening is taking longer than expected. Your library and saved changes will not be cleared.</LabelStartup>
     <Pressable accessibilityRole="button" accessibilityLabel="Retry opening library" testID="startup-retry" onPress={()=>{if(tapped.current)return;tapped.current=true;onRetry();}} style={{borderWidth:1,borderColor:color,borderRadius:24,paddingHorizontal:20,paddingVertical:12}}>
       <LabelStartup color={ink} size={16}>Retry</LabelStartup>
     </Pressable>
   </View>}
 </View>;
}
function LabelStartup({color,size,children}){return <RawStartupText style={{color,fontSize:size,fontWeight:size>18?"700":"400",textAlign:"center"}}>{children}</RawStartupText>}

// Use a stable container so background reconciliation changes props on the
// same Reader rather than remounting the library or introducing a flash.
export function StartupSurface({ready,onPaint,children}){
 useEffect(()=>{
   if(!ready)return;
   // The committed surface gets two frames. A missing native onLayout
   // event cannot indefinitely prevent background reconciliation.
   return afterVisibleFrame(()=>{releaseNativeLaunch();onPaint?.()},requestAnimationFrame,cancelAnimationFrame);
 },[ready,onPaint]);
 return <View style={fill}>{children}</View>;
}

function MainApp() {
  const [font] = useFonts({
    GreatVibes: require("@expo-google-fonts/great-vibes/400Regular/GreatVibes_400Regular.ttf"),
  });
  const [deviceTheme,setDeviceTheme]=useState(null);
  useEffect(()=>{let active=true;readDeviceTheme(liveFiles).then(v=>{if(active)setDeviceTheme(v)}).catch(()=>{if(active)setDeviceTheme({theme:"Lavender"})});return()=>{active=false}},[]);
  const [state, set] = useState({loading:true}),
    [attempt, retry] = useState(0),[verificationNotice,setVerificationNotice]=useState("");
  // Recovery restarts the same startup path, including cache-first account
  // restoration. Do not turn a stalled startup into force-refresh or sign-out.
  const [startupRetry,retryStartup]=useState(0);
  const [showStartupFallback,setShowStartupFallback]=useState(false);
  useEffect(()=>{
    setShowStartupFallback(false);
    if(!state.loading)return;
    // A returning account stays on the OS launch surface until the actual
    // Reader frame. A slow or missing local cache uses a static branded
    // message with non-destructive recovery, not an indefinite spinner.
    const timer=setTimeout(()=>setShowStartupFallback(true),STARTUP_FALLBACK_MS);
    return()=>clearTimeout(timer);
  },[state.loading]);
  const resendLock=useRef(false);
  async function resendVerification(user){
   if(resendLock.current)return;resendLock.current=true;setVerificationNotice("");
   try{await requestAccountEmail("verify",user);setVerificationNotice("Verification email requested. Check your inbox and spam folder.");}
   catch(e){setVerificationNotice(e?.code==="ttc/email-rate-limited"?"Please wait before requesting another verification email.":"Unable to send verification email. Please try again later.");}
   finally{resendLock.current=false;}
  }
  useEffect(() => {
    let generation = 0,
      opened,
      pendingImport,
      timer, maintenanceOff, approvalOff, appStateOff, initialBackgroundOff;
    const clear = () => {
      generation++;
      clearInterval(timer);initialBackgroundOff?.();initialBackgroundOff=null;
      maintenanceOff?.();maintenanceOff=null;approvalOff?.();approvalOff=null;appStateOff?.remove();appStateOff=null;
      pendingImport?.abort();
      pendingImport = null;
      opened?.close();
      opened = null;
    };
    const off = onAuthStateChanged(auth, async (account) => {
      clear();
      const epoch = generation;
      let signalReady=false,observedSignal=null,handledSignal,handleSignal=null,foregroundActivity=null;
      const mismatch=plan=>signalReady&&plan?.accessSignalV1===1&&plan.accessRevisionV1!==observedSignal;
      const promptSignalCheck=(plan,run)=>{
        if(!mismatch(plan)||handledSignal===observedSignal)return;
        if(run()!==false)handledSignal=observedSignal;
      };
      const startMaintenanceWatch=()=>{
        if(epoch!==generation||!betaCandidate||!account||isBetaOwner(account)||maintenanceOff||!auth.app)return;
        try{maintenanceOff=watchMaintenance(auth,status=>{
          if(epoch!==generation||auth.currentUser!==account||!status.enabled)return;
          clear();pageReads.invalidate(account);clearPreviewLease(liveFiles,account.uid).catch(()=>{});set({account,status:"maintenance",maintenanceMessage:status.message});
        },()=>{maintenanceOff=null;});}catch{}
      };
      const revoke=()=>{
        if(epoch!==generation||auth.currentUser!==account)return;
        clear();pageReads.invalidate(account);
        // Remove the Reader immediately. A delayed sign-out must never replace
        // a different account's UI. Clear the account-specific preview lease.
        set({account,status:"suspended"});
        void clearPreviewLease(liveFiles,account.uid).catch(()=>{}).then(()=>{
          if(auth.currentUser===account)return signOut(auth);
        }).catch(()=>{});
      };
      const startApprovalWatch=()=>{
        if(epoch!==generation||!betaCandidate||!account||approvalOff||!auth.app)return;
        try{approvalOff=watchApproval(auth,account,(approved,revision)=>{
          if(epoch!==generation||auth.currentUser!==account)return;
          if(approved===null){signalReady=false;return;}
          if(!approved){revoke();return;}
          if(observedSignal!==revision)handledSignal=undefined;
          signalReady=true;observedSignal=revision;handleSignal?.();
        },()=>{approvalOff=null;signalReady=false;});}catch{}
      };
      const startWatches=()=>{startMaintenanceWatch();startApprovalWatch();};
      const stopWatches=()=>{maintenanceOff?.();maintenanceOff=null;approvalOff?.();approvalOff=null;signalReady=false;};
      if (!account) {
        setVerificationNotice("");
        set({});
        return;
      }
      set({loading:true});
      try {
        let checkedStartupPlan=null;
        // A returning verified identity can display only its locally stored
        // personal library before contacting any service. A fresh server
        // session is still required for mutations, connected data and admin.
        if(betaCandidate&&attempt===0){
          const assertCurrent=()=>{if(epoch!==generation||auth.currentUser!==account)throw Error("Account changed.");};
          // Appearance is account-scoped and purely local. Start its reads
          // alongside the local lease; it never grants access to the library.
          const appearance=account.emailVerified===true&&!account.isAnonymous?prefetchAppearance(liveFiles,account.uid).catch(()=>null):null;
          const {lease,verifiedPlan}=await resolveStartupPreview({files:liveFiles,user:account,
            verify:()=>access(account,betaCandidate,betaCandidate),guard:assertCurrent,
            onVerificationRequired:()=>set({loading:true})});
          assertCurrent();checkedStartupPlan=verifiedPlan;
          if(lease&&mobileMode(lease.plan)!=="locked"&&(Platform.OS!=="web"||lease.plan.canUseWeb===true)){
            const cachedMode=mobileMode(lease.plan);
            const controller=new AbortController();pendingImport=controller;
            let activePlan=verifiedPlan||lease.plan,bookGrant=verifiedPlan?.bookSync||null,services=null,verified=!!verifiedPlan,synced=false,lastAccessCheck=verifiedPlan?Date.now():0,repo,cachedSnapshot,checking=null,validationTask=null,nextStartupRetry=0,retryDelay=60000;
            let freshStartupPlan=verifiedPlan;
            const current=()=>epoch===generation&&auth.currentUser===account&&!controller.signal.aborted;
            const guard=()=>{if(!current())throw Error("Account changed.");};
            const allowed=id=>current()&&id===account.uid&&account.emailVerified===true&&mobileMode(activePlan)===cachedMode&&(verified||validLocalPreview(lease,account));
            const lock=error=>{
              if(!current())return;
              if(["suspended","unlisted"].includes(error?.status)||["auth/user-disabled","auth/user-token-expired","auth/user-not-found","auth/invalid-user-token"].includes(error?.code)){revoke();return;}
              clear();pageReads.invalidate(account);clearPreviewLease(liveFiles,account.uid).catch(()=>{});
              set({account,status:error?.status||"unavailable",maintenanceMessage:error?.maintenanceMessage});
            };
            const validate=()=>{
              guard();
              if(validationTask)return validationTask;
              validationTask=(async()=>{
              // Share one live authorization/fence request across startup,
              // foreground reconciliation, and any simultaneous save check.
              const next=await revalidateStartupAccess(account,cachedMode==="premium");guard();
              if(mobileMode(next)!==cachedMode||JSON.stringify(next.archive||null)!==JSON.stringify(lease.plan.archive||null)||(Platform.OS==="web"&&!next.canUseWeb)){
                // Reopen in the newly verified mode; never show the old paid library.
                clear();clearPreviewLease(liveFiles,account.uid).catch(()=>{});set({loading:true});retry(n=>n+1);
                throw Error("Account plan changed.");
              }
              activePlan=next;verified=true;lastAccessCheck=Date.now();bookGrant=next.bookSync||null;
              return next;
              })().finally(()=>{validationTask=null});
              return validationTask;
            };
            const checkAccess=async purpose=>{
              guard();if(purpose==="startup"&&verified)return;
              if(verifiedPersonalWrite({verified,plan:activePlan,mode:mobileMode(activePlan),emailVerified:account.emailVerified,purpose})){count("account.personalPreflightSkipped");return;}
              if(verified&&purpose!=="refresh"&&purpose!=="denied"&&Date.now()-lastAccessCheck>=0&&Date.now()-lastAccessCheck<90000)return;
              try{await validate();}catch(e){if(current()&&!isTransientStartup(e))lock(e);throw e;}
            };
            try{
              repo=cachedMode!=="premium"?await openLimitedBeta(auth,lease.plan,()=>allowed(account.uid),liveFiles,null,true):await openLiveLibrary({auth,allowed,files:liveFiles,defaults:{ownershipGoal:1000,goals:{}},prepare:prepareYear,
                cacheOnly:true,signal:controller.signal,checkAccess,getBookGrant:()=>bookGrant,
                checkBookChanges:(...args)=>{if(!services)throw Error("Reconnect to confirm library access.");return services.loanDelivery.checkRemoved(...args)}});
              guard();const firstSnapshot=repo.snapshot();
              repo=await attachAppearance(repo,{files:liveFiles,uid:account.uid,prior:firstSnapshot.settings,preloaded:verifiedPlan?null:appearance,initialSnapshot:firstSnapshot,onInitial:v=>{cachedSnapshot=v},changed:v=>{if(current())setDeviceTheme(v)}});
              guard();if(cachedMode==="premium"?setupStage(cachedSnapshot.settings):cachedSnapshot.languageSetupPending)throw Error("Initial setup requires a verified connection.");
            }catch(e){repo?.close();repo=null;controller.abort();pendingImport=null;if(epoch!==generation||auth.currentUser!==account)return;set({loading:true});}
            if(repo){
              // No progress state or loading overlay on a valid cached startup.
              // Keep the same Reader and repository when current cloud data arrives.
              const refreshInBackground=(force=false)=>{
                if(checking||!current()||!activityRecheck({active:AppState.currentState==="active"||Platform.OS==="web",synced,plan:activePlan,lastChecked:lastAccessCheck,signalReady,signalMismatch:force||mismatch(activePlan)&&Date.now()-lastAccessCheck>=60000})||Date.now()<nextStartupRetry)return checking;
                checking=(async()=>{
                  try{
                    if(!synced&&repo.hydrateStartup){
                      const local=await repo.hydrateStartup();guard();
                      if(local)set(previous=>previous.repo===repo?{...previous,startupCompact:false,startupSnapshot:local}:previous);
                    }
                    // A lease refreshed immediately before opening this cache
                    // already supplied the sync fence. Do not verify twice.
                    const initial=Date.now()-lastAccessCheck>=0&&Date.now()-lastAccessCheck<90000?freshStartupPlan:null;freshStartupPlan=null;
                    const plan=initial||await validate();guard();
                    if(!services)services=cachedMode==="premium"?liveServices(auth,account):{};
                    if(!synced){
                      const prior=await readLegacyDevice(account.uid,plan.archive,guard);
                      const legacy=await preserveLegacyDevice(liveFiles,account.uid,prior,guard);
                      guard();
                      repo.legacySource=()=>current()?legacy:null;
                      const archive=legacy.mode?.transfer?.archive||legacy.mode?.archive||null;
                      const record=archive?legacy.priorArchive:legacy.free;
                      if(cachedMode==="premium"&&plan.canUseWeb===true&&record?.books?.length&&(!archive||archive.plan==="monthly"&&record.localChanges?.length))repo.freeSource=async()=>{guard();return {archive,record,token:"legacy:"+account.uid+":"+JSON.stringify(archive)+":"+record.revision}};
                      const snapshot=await repo.syncStartup(plan);guard();synced=true;
                      set({account,repo,plan,...services,startupPending:false,startupSnapshot:snapshot,onActivity:refreshInBackground});
                    }else set(previous=>previous.repo===repo?{...previous,plan}:previous);
                    await writePreviewLease(liveFiles,account,plan).catch(()=>{});
                    nextStartupRetry=0;retryDelay=60000;
                  }catch(e){
                    if(!current())return;
                    // Only actual transport/transient failures retain the
                    // personal preview. Authorization and unexpected errors lock.
                    if(!isTransientStartup(e))lock(e);
                    else{nextStartupRetry=Date.now()+retryDelay;retryDelay=Math.min(retryDelay*2,900000);}
                  }finally{checking=null;handleSignal?.()}
                })();
                return checking;
              };
              handleSignal=()=>promptSignalCheck(activePlan,()=>{
                if(checking||!synced||Date.now()<nextStartupRetry)return false;
                return !!refreshInBackground(true);
              });
              let painted=false,backgroundReady=false;
              const queueStartupWork=()=>{
                if(!painted||!current())return;
                if(backgroundReady)return refreshInBackground();
                if(initialBackgroundOff)return;
                initialBackgroundOff=scheduleStartupBackground(()=>{
                  initialBackgroundOff=null;if(!current())return;backgroundReady=true;
                  if(AppState.currentState==="active"||Platform.OS==="web")startWatches();
                  refreshInBackground();
                });
              };
              const onStartupPaint=()=>{
                if(painted||!current())return;painted=true;
                // Release cover rendering separately from access reconciliation.
                // Let the first visible frame and touch events run before
                // the Firebase/legacy-sync work starts, without changing fences.
                setTimeout(()=>{if(current())set(previous=>previous.repo===repo?{...previous,coverIOReady:true}:previous)},200);
                queueStartupWork();
              };
              opened=repo;set({account,repo,plan:lease.plan,startupPending:true,startupCompact:repo.isCompactStartup?.()===true,startupSnapshot:cachedSnapshot,onActivity:queueStartupWork,onStartupPaint});
              appStateOff=AppState.addEventListener("change",state=>{
                if(state==="active"&&painted){if(!synced)nextStartupRetry=0;if(backgroundReady)startWatches();queueStartupWork();}
                else stopWatches();
              });
              timer=setInterval(()=>{
                if(!current())return;
                if(mobileMode(activePlan)!==cachedMode||(!verified&&!validLocalPreview(lease,account))){lock(Error("Local preview ended."));return;}
                // Local expiry only; no timer-triggered requests. Retry on interaction or activation.
              },15000);
              return;
            }
          }
          set({loading:true});
        }
        if (attempt > 0 && (!account.emailVerified||betaCandidate)) {
          if(!account.emailVerified)await deadline(() => reload(account));
          if (epoch !== generation || auth.currentUser !== account) return;
          if (account.emailVerified)
            await deadline(() => account.getIdToken(true));
          if (epoch !== generation || auth.currentUser !== account) return;
        }
        const plan = checkedStartupPlan||await access(account,betaCandidate,betaCandidate);
        if(epoch===generation&&betaCandidate){
          if(AppState.currentState==="active"||Platform.OS==="web")startWatches();
          appStateOff=AppState.addEventListener("change",state=>{
            if(state==="active"){startWatches();foregroundActivity?.();}
            else stopWatches();
          });
        }
        if (epoch !== generation) return;
        const mode = mobileMode(plan);
        const controller = new AbortController();
        pendingImport = controller;
        if(betaCandidate&&mode!=="premium"&&Platform.OS==="web")throw Error("Free and retained libraries remain available on your mobile device. Premium is required to open the web library.");
        const migrationGuard=()=>{if(epoch!==generation||auth.currentUser!==account||controller.signal.aborted)throw Error("Account changed.");};
        let activePlan=plan,bookGrant=plan.bookSync||null,lastAccessCheck=Date.now();
        let legacy=null;
        if(betaCandidate){
          const prior=await readLegacyDevice(account.uid,plan.archive,migrationGuard);
          legacy=await preserveLegacyDevice(liveFiles,account.uid,prior,migrationGuard);
        }
        const checkAccess=async(purpose)=>{
          migrationGuard();
          if(verifiedPersonalWrite({verified:activePlan.sessionVerified===1,plan:activePlan,mode:mobileMode(activePlan),emailVerified:account.emailVerified,purpose})){count("account.personalPreflightSkipped");return;}
          if(purpose!=="refresh"&&purpose!=="denied"&&entitled(activePlan)&&Date.now()>=lastAccessCheck&&Date.now()-lastAccessCheck<90000){count("account.saveLeaseHits");return;}
          try{
            const next=activePlan.sessionVerified===1?await revalidateStartupAccess(account,purpose==="refresh"):await access(account,true,purpose==="refresh");
            migrationGuard();
            if(!entitled(next)||Platform.OS==="web"&&!next.canUseWeb){
              clear();pageReads.invalidate(account);void clearPreviewLease(liveFiles,account.uid).catch(()=>{});set({loading:true});retry(n=>n+1);
              throw Error("Premium access ended. Reopen your library.");
            }
            activePlan=next;lastAccessCheck=Date.now();if(purpose==="refresh")bookGrant=next.bookSync||null;
            if(betaCandidate)void writePreviewLease(liveFiles,account,next).catch(()=>{});
          }catch(e){
            if(epoch===generation&&auth.currentUser===account&&!isTransientStartup(e)){
              if(["suspended","unlisted"].includes(e?.status)||["auth/user-disabled","auth/user-token-expired","auth/user-not-found","auth/invalid-user-token"].includes(e?.code))revoke();
              else{clear();pageReads.invalidate(account);void clearPreviewLease(liveFiles,account.uid).catch(()=>{});set({account,status:e?.status||"unavailable",maintenanceMessage:e?.maintenanceMessage});}
            }
            throw e;
          }
        };
        const report=(progress,canCancel=true)=>{
          if(epoch===generation&&auth.currentUser===account&&pendingImport===controller)set({loading:true,progress,cancel:canCancel?()=>controller.abort():null});
        };
        const services=betaCandidate&&mode==="premium"?liveServices(auth,account):{};
        // Only locally present, pre-update preferences qualify for migration.
        // Never copy another device's cloud theme over a fresh install.
        let priorAppearance=legacy?.free?.settings||legacy?.archive?.settings||legacy?.priorArchive?.settings;
        if(betaCandidate&&mode==="premium"){
          try{const doc=await readSnapshotPreference(liveFiles,"ttc-live-v1-"+account.uid+"-snapshot",account.uid);if(doc)priorAppearance=firestoreFields(doc.fields);}
          catch{/* missing local cache is a fresh default */}
        }

        let repo = betaCandidate&&mode!=="premium"
          ? await openLimitedBeta(auth,plan,()=>epoch===generation,liveFiles,legacy)
          : betaCandidate
          ? await openLiveLibrary({auth,allowed:id=>epoch===generation&&id===account.uid&&entitled(activePlan),files:liveFiles,
            defaults:{ownershipGoal:1000,goals:{}},prepare:prepareYear,report,signal:controller.signal,checkAccess,getBookGrant:()=>bookGrant,checkBookChanges:services.loanDelivery.checkRemoved})
          : mode !== "premium"
            ? await openLimitedOwner(
                auth,
                plan,
                () => epoch === generation,
                files,
              )
            : await openPrivateLibrary(
                auth,
                (id) =>
                  epoch === generation && id === account.uid && entitled(plan),
                { ownershipGoal: 1000, goals: {} },
                (progress, canCancel = true) => {
                  if (epoch === generation && auth.currentUser === account)
                    set({
                      loading: true,
                      progress,
                      cancel: canCancel ? () => controller.abort() : null,
                    });
                },
                controller.signal,
              );
        if(epoch!==generation){repo.close();return}
        if(betaCandidate){
          try{repo=await attachAppearance(repo,{files:liveFiles,uid:account.uid,prior:priorAppearance,changed:v=>{if(epoch===generation&&auth.currentUser===account)setDeviceTheme(v)}})}
          catch(e){repo.close();throw e}
        }
        if (epoch !== generation) {
          repo.close();
          return;
        }
        if(betaCandidate&&legacy){
          repo.legacySource=()=>epoch===generation&&auth.currentUser===account?legacy:null;
          if(mode==="premium"&&plan.canUseWeb===true){
            const priorArchive=legacy.mode?.transfer?.archive||legacy.mode?.archive||null;
            const record=priorArchive?legacy.priorArchive:legacy.free;
            if(record?.books?.length&&(!priorArchive||priorArchive.plan==="monthly"&&record.localChanges?.length)){
              repo.freeSource=async()=>{
                if(epoch!==generation||auth.currentUser!==account||!entitled(activePlan))throw Error("Account changed.");
                return {archive:priorArchive,record,token:"legacy:"+account.uid+":"+JSON.stringify(priorArchive)+":"+record.revision};
              };
            }
          }
        }
        if (!betaCandidate&&mode === "premium" && plan.canUseWeb === true)
          repo.freeSource = async () => {
            if (
              epoch !== generation ||
              auth.currentUser !== account ||
              !entitled(plan)
            )
              throw Error("Access ended.");
            const source = await readSource(files, account.uid);
            if (
              epoch !== generation ||
              auth.currentUser !== account ||
              !entitled(plan)
            )
              throw Error("Access ended.");
            return source;
          };
        pendingImport = null;
        opened = repo;
        set({ account, repo, plan, ...services, onActivity:()=>checkOnActivity() });
        if(betaCandidate)writePreviewLease(liveFiles,account,plan).catch(()=>{});
        let checkingAccess=false,lastBackgroundAttempt=0;
        const checkOnActivity=(force=false)=>{
          if(epoch!==generation||auth.currentUser!==account)return;
          if (mobileMode(activePlan) !== mode) {
            clear();void clearPreviewLease(liveFiles,account.uid).catch(()=>{});
            set({loading:true});retry(n=>n+1);return;
          }
          if(!betaCandidate||checkingAccess||!activityRecheck({active:AppState.currentState==="active"||Platform.OS==="web",synced:true,plan:activePlan,lastChecked:Math.max(lastAccessCheck,lastBackgroundAttempt),signalReady,signalMismatch:force||mismatch(activePlan)&&Date.now()-Math.max(lastAccessCheck,lastBackgroundAttempt)>=60000}))return false;
          checkingAccess=true;
          // One bounded recheck, only on a real interaction.
          lastBackgroundAttempt=Date.now();
          void revalidateStartupAccess(account,false).then(next=>{
            if(epoch!==generation||auth.currentUser!==account)return;
            if(mobileMode(next)!==mode||JSON.stringify(next.archive||null)!==JSON.stringify(activePlan.archive||null)||(Platform.OS==="web"&&!next.canUseWeb)){
              clear();void clearPreviewLease(liveFiles,account.uid).catch(()=>{});set({loading:true});retry(n=>n+1);return;
            }
            activePlan=next;lastAccessCheck=Date.now();set(previous=>previous.repo===repo?{...previous,plan:next}:previous);
            void writePreviewLease(liveFiles,account,next).catch(()=>{});
          }).catch(e=>{
            if(epoch!==generation||auth.currentUser!==account||isTransientStartup(e))return;
            if(["suspended","unlisted"].includes(e?.status)||["auth/user-disabled","auth/user-token-expired","auth/user-not-found","auth/invalid-user-token"].includes(e?.code)){revoke();return;}
            clear();pageReads.invalidate(account);void clearPreviewLease(liveFiles,account.uid).catch(()=>{});
            set({account,status:e?.status||"unavailable",maintenanceMessage:e?.maintenanceMessage});
          }).finally(()=>{checkingAccess=false;handleSignal?.()});
          return true;
        };
        foregroundActivity=checkOnActivity;
        handleSignal=()=>promptSignalCheck(activePlan,()=>checkOnActivity(true));
        handleSignal();
        // No polling timer. Expiration is enforced by the local guard and the
        // server; the next foreground action reopens in the current mode.
      } catch (e) {
        if (epoch === generation){
          if(e?.accessDenied||e?.status&&e.status!=="unavailable")clearPreviewLease(liveFiles,account.uid).catch(()=>{});
          set({
            error: userError(e),
            status: e.status,
            maintenanceMessage:e.maintenanceMessage,
            recovery: e.recovery,
            account,
          });
        }
      }
    });
    return () => {
      clear();
      off();
    };
  }, [attempt,startupRetry]);
  const logout = async () => {const account=auth.currentUser;set({loading:true});if(account)await clearPreviewLease(liveFiles,account.uid).catch(()=>{});return signOut(auth);};
  const t = colors(deviceTheme||{});
  const startupReady=!state.loading&&!state.error&&!state.status;
  const betaNotice=useBetaParticipationReminder({beta:betaCandidate&&state.plan?.betaTester===true,ready:startupReady,themeReady:!!deviceTheme});
  return (
    <SafeAreaProvider>
      <StartupSurface ready={canRevealStartup({loading:state.loading,repo:state.repo,fallback:showStartupFallback})} onPaint={state.onStartupPaint}>
      {state.repo ? (
        <Reader
          key={state.account.uid}
          {...state}
          startupNoticePending={betaNotice.pending}
          font={font}
          logout={logout}
          recheck={() => {
            set({ loading: true });
            retry((n) => n + 1);
          }}
        />
      ) : (
        <Context.Provider value={{ t, font }}>
          <SafeAreaView style={{ ...fill, backgroundColor: t.paper }}>
            <Banner />
            {state.loading ? (
              <StartupShell key={attempt+":"+startupRetry} color={t.accentInk||t.green} ink={t.ink} quiet={false} onRetry={()=>retryStartup(n=>n+1)}/>
            ) : state.status==="maintenance" ? (
              <MaintenanceScreen message={state.maintenanceMessage} check={()=>retry(n=>n+1)} logout={logout}/>
            ) : state.status ? (
              <Body>
                <StatusCard
                  account={state.account}
                  status={state.status}
                  logout={logout}
                  check={() => retry((n) => n + 1)}
                  notice={verificationNotice}
                  resend={betaCandidate&&state.account?.emailVerified===false?()=>resendVerification(state.account):undefined}
                />
              </Body>
            ) : state.error ? (
              <Body>
                <Card title="Library Unavailable">
                  <Label>{state.error}</Label>
                  {state.recovery && (
                    <Button
                      onPress={() =>
                        Alert.alert(
                          "Restore Previous Copy?",
                          "The previous copy contains " +
                            state.recovery.books +
                            " books. Recent local edits may be missing. The unreadable file will be kept on this device. Your cloud library will stay unchanged.",
                          [
                            { text: "Cancel", style: "cancel" },
                            {
                              text: "Restore",
                              onPress: () => {
                                try {
                                  state.recovery.restore();
                                  set({ loading: true });
                                  retry((n) => n + 1);
                                } catch (error) {
                                  Alert.alert(
                                    "Unable To Restore",
                                    userError(error),
                                  );
                                }
                              },
                            },
                          ],
                        )
                      }
                    >
                      Restore Previous Copy
                    </Button>
                  )}
                  <Button onPress={() => retry((n) => n + 1)}>Retry</Button>
                  <Button onPress={logout}>Sign Out</Button>
                </Card>
              </Body>
            ) : (
              <KeyboardAvoidingView style={fill} behavior={Platform.OS==="ios"?"padding":undefined}><Login /></KeyboardAvoidingView>
            )}
          </SafeAreaView>
        </Context.Provider>
      )}
      {betaNotice.visible&&<BetaParticipationReminder t={t} font={font} close={betaNotice.dismiss}/>}
      <ChristmasGreeting ready={startupReady&&!betaNotice.pending} signedIn={!!state.repo} font={font}/>
      </StartupSurface>
    </SafeAreaProvider>
  );
}

const claimService={
 ...betaEnrollmentService,
 observe:callback=>onAuthStateChanged(auth,callback),
 currentUser:()=>auth.currentUser,
 claim:confirmClaimApproval,
 openApp:()=>globalThis.location?.assign("/"),
 async signIn(email,password){
  if(!betaCandidate||!(await signInAvailable("emailPassword")))throw Error("Sign-in unavailable.");
  await signInWithEmailAndPassword(auth,email,password);
 }
};
function ClaimPage(){
 const [font]=useFonts({GreatVibes:require("@expo-google-fonts/great-vibes/400Regular/GreatVibes_400Regular.ttf")});
 const [deviceTheme,setDeviceTheme]=useState(null);
 useEffect(()=>{let active=true;readDeviceTheme(liveFiles).then(v=>{if(active)setDeviceTheme(v)}).catch(()=>{if(active)setDeviceTheme({theme:"Lavender"})});return()=>{active=false}},[]);
 const t=colors(deviceTheme||{});
 return <SafeAreaProvider><Context.Provider value={{t,font}}><SafeAreaView style={{...fill,backgroundColor:t.paper}}><Banner/>{deviceTheme&&<ClaimAccount service={claimService}/>}</SafeAreaView></Context.Provider></SafeAreaProvider>;
}
export default function App(){
 return betaCandidate&&Platform.OS==="web"&&claimRoute(globalThis.location?.pathname)?<ClaimPage/>:<MainApp/>;
}



