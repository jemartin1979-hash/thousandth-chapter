const assert = require("node:assert/strict");
const React = require("react"),
  renderer = require("react-test-renderer"),
  { act } = React;
global.IS_REACT_ACT_ENVIRONMENT = true;
const stub = {
  Animated: {
    View:"View",
    Value:class { interpolate(o){return o;} setValue(){} },
    ValueXY:class { setValue(v){this.v=v} getTranslateTransform(){return [{translateX:this.v?.x||0},{translateY:this.v?.y||0}]} }
  },
  Platform: { OS: "android" },
  PanResponder: {create:config=>({panHandlers:config})},
  Alert: {
    alert: (text, msg) => {
      throw Error(text + " " + msg);
    },
  },
  BackHandler: { addEventListener: () => ({ remove() {} }) },
  AppState: {
    currentState: "background",
    addEventListener: () => ({ remove() {} }),
  },
  FlatList: ({ data, renderItem, ListHeaderComponent, ListEmptyComponent, ...props }) =>
    React.createElement(
      "List",
      props,
      ListHeaderComponent,
      !data.length&&ListEmptyComponent,
      ...data.map((item, i) =>
        React.createElement("Item", { key: i }, renderItem({ item, index: i })),
      ),
    ),
};
for (const k of "Modal Text View TextInput Pressable Image Switch ScrollView StatusBar KeyboardAvoidingView ActivityIndicator".split(
  " ",
))
  stub[k] = k;
stub.useWindowDimensions = () => ({ width: 390, height: 844 });
function Picker(p) {
  return React.createElement("Picker", p);
}
Picker.Item = "Item";
let savedFlash = null;
const mocks = {
  "@react-native-async-storage/async-storage": {
    getItem: async () => savedFlash,
    setItem: async (_, value) => { savedFlash = value; },
  },
  "react-native": stub,
  "@react-native-community/datetimepicker": {__esModule:true,default:"MockDatePicker"},
  "react-native-svg": {
    __esModule: true,
    SvgXml: "Svg",
    default: "Svg",
    Polygon: "Polygon",
    Circle: "Circle",
    Path: "Path",
    Defs: "Defs",
    ClipPath: "ClipPath",
    Rect: "Rect",
  },
  "react-native-safe-area-context": {
    SafeAreaView: "Safe",
    SafeAreaProvider: "Provider",
  },
  "@react-native-picker/picker": { Picker },
  "firebase/app": { initializeApp: () => ({}) },
  "firebase/auth": { initializeAuth: () => ({}) },
  "expo-font": { useFonts: () => [false] },
  "react-native-vision-camera": {
    Camera: "MockCamera",
    useCameraDevice: () => ({id:"mock",hasTorch:true, hasFlash:true,neutralZoom:1,minZoom:1,maxZoom:4}),
    runAtTargetFps: (_, fn) => fn(),
    useFrameProcessor: fn => fn,
    useCameraPermission: () => ({ hasPermission: true }),
    useCodeScanner: (x) => x,
  },
  "vision-camera-resize-plugin": {useResizePlugin: () => ({resize: f => f})},
  "react-native-worklets-core": {useRunOnJS: fn => fn},
};
function load(file,injectProviderFixture=true) {
  const js = require("esbuild").buildSync({
    entryPoints: ["native/" + file],
    ...(injectProviderFixture?{inject: [require("path").resolve("native/providerFixture.js")]}:{}),
    bundle: true,
    platform: "node",
    packages: "external",
    write: false,
    loader: { ".ttf": "empty", ".mp3": "empty" },
  }).outputFiles[0].text;
  const m = { exports: {} };
  new Function("module", "exports", "require", js)(
    m,
    m.exports,
    (n) =>
      mocks[n] ||
      (/^(expo-|@expo|@react-native-community|@react-native-google-signin)/.test(
        n,
      )
        ? {}
        : require(n)),
  );
  return m.exports;
}
const rules = load("rules.js"),
  model = load("model.js"),
  { entitled } = load("access.js"),
  transfers = load("transfers.js");
const { Reader } = load("App.jsx");
const data = {
  settings: {
    goals: { 2026: 50 },
    userProfile: { firstName: "Test", lastName: "Reader", photo: "" },
    libraryName: "Unit Test",
    ownershipGoal: 30,
    theme: "Lavender",
    homeRows: [{ source: "own", kind: "recent" }],
  },
  books: [
    {
      id: "a",
      title: "Sample Title",
      genre: "Fantasy",
      owned: true,
      added: "2026-01-01",
      format: "Paperback",
      pages: 350,
      status: "Reading",
      readings: [],
      unknown: { test: true },
    },
    {
      id: "b",
      title: "Audio Title",
      format: "Audiobook",
      owned: true,
      readings: [{ finished: "2025-12-01" }],
    },
  ],
  revision: 1,
};
assert.equal(
  entitled({
    tier: "premium",
    mobileLibrary: "premium",
    canChangeBooks: true,
    paidThroughMs: null,
  }),
  true,
);
assert.equal(
  entitled({
    tier: "premium",
    mobileLibrary: "premium",
    canChangeBooks: true,
    paidThroughMs: 0,
  }),
  false,
);
assert.equal(entitled({ tier: "free" }), false);
assert.equal(rules.libraryPage(Array(32).fill({}), 2).items.length, 7);
assert.deepEqual(rules.genreLabels(data.books[0]), ["Fantasy"]);
assert.equal(
  rules.audit(data.books, data.settings)[0].fields.find((f) => f.k === "isbn")
    .total,
  1,
);
assert.equal(rules.healthPercent(3292, 3294), 99);
for (const k of Object.keys(rules.homeTileLabels))
  rules.libraryMatches(data.books[0], { mode: k });
model.preserve(data, 2025, "locked", true);
assert.throws(() => model.setGoal(data, 2025, 1));
assert.equal(model.annual(data, 2025).rows.length, 1);
model.preserve(data, 2025, "unlocked");
model.setGoal(data, 2025, "5");
assert.equal(model.annual(data, 2025).goal, 5);
assert.equal(model.library(data, "sample").length, 1);
assert(transfers.libraryCsv(data.books).includes("Sample Title"));
assert.equal(transfers.restore({ version: 1, ...data }).books.length, 2);
const plan = transfers.externalImportPlan(
  transfers.parseImportTable("Title,Author\nExample,Test"),
  data.books,
  { source: "generic", scope: "all" },
);
assert.equal(plan.stats.added, 1);
async function test() {
  {
    // Reproduce the post-upgrade blank image using the actual independent
    // direct-cover policy, not the permissive legacy Open Library fixture.
    // The image endpoint itself is exercised by the bounded provider QA;
    // here assert the exact URI passed to the real Cover component.
    const oldFetch=global.fetch,oldPlatform=stub.Platform.OS;
    const book={id:"retained-cover",title:"Retained fixture",author:"Writer",isbn:"0306406152",format:"Paperback",
      cover:"https://covers.openlibrary.org/b/id/123-M.jpg",coverZoom:2,coverX:40};
    const original=JSON.stringify(book),expected="https://covers.openlibrary.org/b/id/123-L.jpg?default=false";
    const flags={finna:true,dnb:true,poland:true,wikidata:true,catalog:true,google:false,open:false,crossref:true,
      googleArt:false,openArt:false,publisherArt:false,otherArt:true,enrich:true,isbnio:true,datacite:false,openLibraryCoverDisplay:true};
    const requests=[];
    let display=true,tree;
    global.fetch=async(url,opts)=>{requests.push(url);assert.equal(url,"https://us-central1-thousandth-chapter-dev.cloudfunctions.net/ttcBookProviders");
      assert.equal(opts.credentials,"omit");return {ok:true,json:async()=>({revision:2,flags:{...flags,openLibraryCoverDisplay:display}})};};
    try{
      for(const platform of ["android","ios","web"]){
        stub.Platform.OS=platform;
        for(const allowed of [true,false]){
          display=allowed;
          const {Cover,Context,colors}=load("ui.jsx",false);
          const value={account:{uid:"fixture"},data:{books:[book],settings:{}},t:colors({})};
          const render=(b=book,ctx=value)=>React.createElement(Context.Provider,{value:ctx},React.createElement(Cover,{book:b,width:74}));
          const before=requests.length;
          await act(async()=>{tree=renderer.create(render(book,{...value,deferCoverIO:true}));});
          const images=()=>tree.root.findAllByType("Image");
          assert.equal(images().length,0,"startup frame does not mount a remote cover");
          assert.equal(requests.length,before,"no cover service request before startup paint");
          await act(async()=>tree.update(render({...book,cover:"data:image/jpeg;base64,personal"},{...value,deferCoverIO:true})));
          assert.equal(images()[0].props.source.uri,"data:image/jpeg;base64,personal");
          assert.equal(requests.length,before,"local photo needs no service");
          await act(async()=>tree.update(render()));
          if(allowed){
            assert.equal(images().length,1);assert.equal(images()[0].props.source.uri,expected);
            const olid={...book,isbn:"",noISBN:true,cover:"https://covers.openlibrary.org/b/olid/OL12M-M.jpg"};
            await act(async()=>tree.update(render(olid,{...value,data:{...value.data,books:[olid]}})));
            assert.equal(images()[0].props.source.uri,"https://covers.openlibrary.org/b/olid/OL12M-L.jpg?default=false");
            assert.equal(images()[0].props.source.cache,"default","direct images must not be forced to stale cache entries");
            const direct="https://covers.openlibrary.org/b/isbn/9780306406157-L.jpg?default=false";
            await act(async()=>tree.update(render({...book,cover:direct})));
            assert.equal(images()[0].props.source.uri,direct,"newly selected direct artwork must display independently of the legacy hold");
            await act(async()=>tree.update(render({...book,cover:"data:image/jpeg;base64,custom"})));
            assert.equal(images()[0].props.source.uri,"data:image/jpeg;base64,custom");
            await act(async()=>tree.update(render(book,{...value,data:{...value.data,books:[]}})));
            assert.equal(images().length,0,"unsaved legacy references are not restored");
          }else assert.equal(images().length,0,"direct cover pause hides restored references");
          assert(tree.root.findAllByType("Text").some(n=>n.children.join("")==="No Cover Found"),"unavailable artwork must show the explicit No Cover Found placeholder");
          await act(async()=>tree.unmount());tree=null;
          assert.equal(JSON.stringify(book),original,"rendering never writes the retained cover or crop");
        }
      }
      assert(requests.length<=6,"no search, edition lookup, image download or backend read on rendering");
    }finally{if(tree)await act(async()=>tree.unmount());global.fetch=oldFetch;stub.Platform.OS=oldPlatform;}
    console.log("PASS retained Open Library cover rendering with legacy hold, direct-only policy, full-size source, local photo preservation, no write and visible fallback across Android/iOS/web fixtures");
  }
  // Quiet feedback only when there is no safe cached library to display.
  // The fallback must not appear frozen or show routine verification text.
  {
    const {StartupShell,StartupSurface}=load("App.jsx");
    let shell;
    await act(async()=>{shell=renderer.create(React.createElement(StartupShell))});
    const startupText=()=>shell.root.findAllByType("Text").map(n=>n.children.join(""));
    assert(startupText().includes("Your Next Chapter Awaits"));
    assert(!startupText().some(t=>/Opening|Checking|Verifying/i.test(t)));
    assert.equal(shell.root.findAllByType("Pressable").length,0);
    assert.equal(shell.root.findAllByType("ActivityIndicator").length,0,"unmeasured startup never displays an indefinite spinner");
    assert.equal(shell.root.findAllByType("Svg").length,0,"no empty progress ring");
    assert(shell.root.findByProps({testID:"startup-neutral-shell"}));
    await act(async()=>shell.update(React.createElement(StartupShell,{completed:2,total:4})));
    assert(startupText().includes("50%"));
    assert.equal(shell.root.findAllByType("ActivityIndicator").length,0);
    await act(async()=>shell.update(React.createElement(StartupShell,{quiet:true})));
    assert(shell.root.findByProps({testID:"startup-local-frame"}));
    assert(startupText().includes("Your Next Chapter Awaits"),"local startup must never be an empty frame");
    assert(!startupText().some(t=>/Opening|Checking|Verifying/i.test(t)));
    assert.equal(shell.root.findAllByType("ActivityIndicator").length,0);
    await act(async()=>{shell.unmount()});
    // Real shell: a stalled startup offers recovery, does not offer destructive
    // actions, and accepts at most one explicit retry for this opening attempt.
    const priorSetTimeout=global.setTimeout,priorClearTimeout=global.clearTimeout;
    let recoveryCallback,cleared=false,retries=0;const recoveryTimer={};
    global.setTimeout=(fn,ms,...args)=>ms===8000?(recoveryCallback=fn,recoveryTimer):priorSetTimeout(fn,ms,...args);
    global.clearTimeout=timer=>{if(timer===recoveryTimer){cleared=true;return;}return priorClearTimeout(timer);};
    try{
      await act(async()=>{shell=renderer.create(React.createElement(StartupShell,{onRetry:()=>retries++}))});
      assert.equal(shell.root.findAllByType("Pressable").length,0);
      assert.equal(typeof recoveryCallback,"function");
      await act(async()=>recoveryCallback());
      assert(shell.root.findByProps({testID:"startup-recovery"}));
      const retryButton=shell.root.findByProps({testID:"startup-retry"});
      assert.equal(shell.root.findAllByType("Pressable").length,1);
      await act(async()=>{retryButton.props.onPress();retryButton.props.onPress();});
      assert.equal(retries,1);assert(!startupText().some(t=>/Sign Out|Clear Library|Delete|Reset/i.test(t)));
      await act(async()=>shell.unmount());shell=null;assert(cleared);
    }finally{if(shell)await act(async()=>shell.unmount());global.setTimeout=priorSetTimeout;global.clearTimeout=priorClearTimeout;}
    const frames=new Map();let sequence=0,painted=0;
    const previousRAF=global.requestAnimationFrame,previousCancel=global.cancelAnimationFrame;
    global.requestAnimationFrame=cb=>{frames.set(++sequence,cb);return sequence};global.cancelAnimationFrame=id=>frames.delete(id);
    const flushFrame=()=>{const tasks=[...frames.values()];frames.clear();tasks.forEach(fn=>fn())};
    const onPaint=()=>painted++;
    let surface;
    try{
      await act(async()=>{surface=renderer.create(React.createElement(StartupSurface,{ready:false,onPaint},React.createElement("Text",null,"Brand")))});
      // Missing native onLayout: the committed Reader still paints.
      assert.equal(frames.size,0);assert.equal(painted,0);
      await act(async()=>surface.update(React.createElement(StartupSurface,{ready:true,onPaint},React.createElement("Text",null,"Cached library"))));
      assert.equal(surface.root.findByType("Text").children.join(""),"Cached library");
      flushFrame();assert.equal(painted,0);flushFrame();assert.equal(painted,1);
      await act(async()=>surface.update(React.createElement(StartupSurface,{ready:true,onPaint},React.createElement("Text",null,"Synced library"))));
      assert.equal(frames.size,0);assert.equal(painted,1);
    }finally{if(surface)await act(async()=>surface.unmount());global.requestAnimationFrame=previousRAF;global.cancelAnimationFrame=previousCancel;}
    console.log("PASS nonblank local startup; cached Reader commits before launch release/background sync; no routine loading text");
    const {focusedFieldOffset}=load("KeyboardAwareScroll.jsx");
    assert.equal(focusedFieldOffset(0,240,300,40),112);
    assert.equal(focusedFieldOffset(0,240,100,40),null);
    assert.equal(focusedFieldOffset(200,240,100,34),88);
    const {approvalSnapshot}=load("maintenancePolicy.js");
    const snapshot=(data,fromCache=false,hasPendingWrites=false)=>({metadata:{fromCache,hasPendingWrites},exists:()=>data!==null,data:()=>data});
    assert.equal(approvalSnapshot(snapshot(null,true)),null);
    assert.equal(approvalSnapshot(snapshot({enabled:false},false,true)),null);
    assert.equal(approvalSnapshot(snapshot({enabled:true})),true);
    assert.equal(approvalSnapshot(snapshot({enabled:false})),false);
    assert.equal(approvalSnapshot(snapshot(null)),false);
    assert.equal(approvalSnapshot(snapshot({enabled:true,deleting:true})),false);
    console.log("PASS approval revocation requires a server-confirmed snapshot, not local/cache-only events");
  }
  {
    const {ClaimFixture,claimRoute}=load("claimFixture.jsx");
    assert(claimRoute("/claim"));assert(claimRoute("/claim/"));assert(!claimRoute("/"));assert(!claimRoute("/claim/other"));
    let listener,account=null,mode="invite",claimStatus="accepted",log=[];
    const service={observe:f=>{listener=f;f(account);return()=>{}},currentUser:()=>account,registration:async()=>mode,openApp:()=>{},recover:async()=>{},
      create:async(email,password)=>{assert.equal(email,"approved@example.invalid");assert.equal(password,"test-only");log.push("create");account={uid:"claim-fixture",email,emailVerified:false};listener(account);return account},
      verify:async()=>log.push("verify"),refresh:async user=>account,claim:async user=>{assert(user.emailVerified);log.push("claim");return claimStatus},
      signIn:async()=>{},signOut:async()=>{account=null;listener(null)}};
    let claimUI;const mount=async()=>act(async()=>{claimUI=renderer.create(React.createElement(ClaimFixture,{service}));});
    const text=label=>claimUI.root.findAllByType("Text").some(n=>n.children.join("")===label);
    const field=async(title,value)=>act(async()=>claimUI.root.findAllByType("TextInput").find(x=>x.props.accessibilityLabel===title).props.onChangeText(value));
    const tap=async label=>{let node=claimUI.root.findAllByType("Text").find(n=>n.children.join("")===label);assert(node,label);while(!node.props.onPress)node=node.parent;assert(!node.props.disabled,label);await act(async()=>{await node.props.onPress()})};
    await mount();assert(text("Claim Your Approved Account"));assert(!text("Manage")&&!text("Home"));
    await field("Approved Email Address","approved@example.invalid");await field("New Password","test-only");await field("Confirm Password","test-only");
    await tap("Create Account");assert.deepEqual(log,["create","verify"]);assert(text("I’ve Verified My Email"));
    await tap("I’ve Verified My Email");assert.deepEqual(log,["create","verify"]);assert(text("Verify Your Email"));
    account={...account,emailVerified:true};await tap("I’ve Verified My Email");assert(text("Account Claimed"));assert.deepEqual(log,["create","verify","claim"]);
    await act(async()=>claimUI.unmount());account={uid:"unlisted",email:"unlisted@example.invalid",emailVerified:true};claimStatus="unlisted";await mount();await tap("Claim Approved Account");assert(text("Approval Not Found"));assert(!text("Account Claimed"));await act(async()=>claimUI.unmount());
    account=null;mode="closed";await mount();assert(text("Registration is closed. You cannot create a new TTC account right now."));assert.equal(claimUI.root.findAllByType("TextInput").length,0);await act(async()=>claimUI.unmount());
    console.log("PASS standalone claim route: exact approved email, create, verification, verified claim, denied unlisted and closed registration without library navigation");
  }
  {
    const {createSharingDelivery}=load("sharingDelivery.js"),calls=[];
    let account={uid:"reader",emailVerified:true,email:"self@example.invalid"};
    const deliver=createSharingDelivery({getAccount:()=>account,callable:async(name,payload)=>{calls.push({name,payload});return {data:{status:"accepted"}}}});
    const id="a".repeat(64);
    await deliver({action:"invite",email:"Friend@example.invalid",collections:["owned","wishlist"],ignored:"private"});
    await deliver({action:"editBorrowing",id,allowed:true});
    await deliver({action:"setAccess",id,status:"paused"});
    await deliver({action:"editCollections",id,collections:["tbr"]});
    await deliver({action:"editRole",id,role:"contributor"});
    await deliver({action:"revoke",id});
    assert.equal(calls[0].name,"libraryConnections");assert.deepEqual(calls[0].payload,{action:"invite",email:"friend@example.invalid",collections:["owned","wishlist"]});
    assert(calls.slice(1).every(x=>x.name==="libraryProfileConnections"));
    await assert.rejects(deliver({action:"editBorrowing",id,allowed:"true"}));await assert.rejects(deliver({action:"invite",email:account.email,collections:["owned"]}));
    account={...account,emailVerified:false};await assert.rejects(deliver({action:"accept",id}));
    const {reorderHomeLayout}=load("AppearanceLayout.jsx");
    const start=[{key:"summary:reading",column:0},{key:"tile:read",column:1},{key:"row:own:recent",column:0},{key:"tile:tbr",column:2}];
    const result=reorderHomeLayout(start,"tile:",["tbr","read","physical"]);assert.deepEqual(result.map(x=>x.key),["summary:reading","tile:tbr","row:own:recent","tile:read","tile:physical"]);assert.equal(result[1].column,1);
    console.log("PASS 058 sharing live adapter mock-only endpoints, validated arguments and account checks; reorder preserves other Home blocks");
  }
  const { access, signInAvailable } = load("access.js");
  const { readConnection, loanDraft } = load("sharing.js");
  const { dups, insuranceCsv, validateInsuranceDocuments } = load("records.js");
  const { suggestions } = load("Collection.jsx");
  {
    const {allowedFilters}=load("libraryTools.js");
    const remote=allowedFilters(false,"one",[{id:"one",collections:["tbr"]}]);
    assert.deepEqual(remote.modes.map(x=>x.id),["tbr","wishlistMatches"]);
    assert.equal(allowedFilters(false,"one",[{id:"one",collections:["owned","tbr","wishlist"]}]).modes.find(x=>x.id==="owned").name,"Inventory");
    assert(!remote.sorts.some(x=>x.id==="rating"));
    assert(allowedFilters(false,"",[]).sorts.some(x=>x.id==="rating"));
    assert(!allowedFilters(true,"",[]).modes.some(x=>x.id==="lendable"));
    const own=Array.from({length:1047},(_,i)=>({id:"b"+i,title:"Title "+i,author:"Reader",wishlist:i%3===0}));
    own[0].isbn="0306406152";
    const rows=own.map((b,i)=>({...b,owned:i%2===0,sourceId:"a",wishlist:false,sharedRecordId:"r"+i}));
    rows[0].isbn="9780306406157";rows[0].title="Another title";
    rows[6].title=" Title—6 ";
    const expected=rows.filter(b=>rules.wishlistMatchesShared(b,own));
    const all={books:[...rows,...own],settings:{}};
    const actual=model.library(all,"",{mode:"wishlistMatches"},"title",false,own);
    assert.equal(actual.length,175);
    assert.deepEqual(new Set(actual.map(b=>b.sharedRecordId)),new Set(expected.map(b=>b.sharedRecordId)));
    assert.equal(model.library(all,"Another title",{mode:"wishlistMatches"},"title",false,own).length,1);
    console.log("PASS indexed Wishlist Matches agrees with v1.24.3 across 1,047 personal and 1,047 shared books, scoped filters and search");
  }
  {
    const {chooseSets,applySets}=load("setLinks.js"),rv=load("reviews.js");
    const b={id:"stem",title:"Title",author:"A",isbn:"9780593405741",genre:"Fiction",genres:["Fiction"],format:"Paperback",pages:280};
    const d={books:[b],settings:{seriesSets:[{id:"s",name:"Saga",kind:"series",contentsConfirmed:true,members:[{isbn:b.isbn,title:b.title}]}]}};
    const old={...b};b.series="saga";
    applySets(d,b.id,await chooseSets(d,b,old));
    assert.equal(d.settings.seriesSets[0].members.length,1);
    assert.equal(d.settings.seriesSets[0].members[0].bookId,b.id);
    assert.equal(b.series,"Saga");
    const prior={...b};b.series="Another";b.boxedSet="Pack";
    applySets(d,b.id,await chooseSets(d,b,prior));
    assert.equal(d.settings.seriesSets.length,3);
    assert(!d.settings.seriesSets[0].members[0].bookId);
    assert.equal(d.settings.seriesSets[1].members[0].bookId,b.id);
    assert.equal(d.settings.seriesSets[2].kind,"box");
    const full={id:"full",name:"Full",members:Array.from({length:200},()=>({title:"Other"}))};
    d.settings.seriesSets.push(full);
    const moved={...b};b.series="Full";
    const choices=await chooseSets(d,b,moved);
    assert.throws(()=>applySets(d,b.id,choices),/200/);
    assert.equal(d.settings.seriesSets[1].members[0].bookId,b.id);
    Object.assign(b,moved);
    const orig=stub.Alert.alert;
    try{
      d.settings.seriesSets.push({id:"second",name:"Full",members:[{title:"Other",author:"Other"}]});
      let calls=0;
      stub.Alert.alert=(t,m,opts)=>{const pick=["Next","Use This Set","Add Book"][calls++];opts.find(x=>x.text===pick).onPress()};
      const selection=await chooseSets(d,{...b,series:"Full"},b);
      assert.equal(selection.series.target,"second");
      assert.equal(calls,3);
      stub.Alert.alert=(t,m,opts)=>opts[0].onPress();
      assert.equal(await chooseSets(d,{...b,series:"Full"},b),null);
    }finally{stub.Alert.alert=orig}
    console.log("PASS set membership moves, equivalent editions, duplicate names, author confirmation, cancellation and capacity rollback");
    const sources={},candidate={isbn:b.isbn,reviewSource:"TTC Catalog",author:"A, B",genre:"fiction; Mystery",publisher:"Press",edition:"Unknown"};
    const patch=suggestions(b,[candidate],[],sources);
    assert.equal(sources.author,"TTC Catalog");assert(!patch.edition);
    rv.storeChecks(d,[{b,patch,sources}]);
    const decide=(field,action,merged)=>rv.decideField(d,{b:{...b},field,value:patch[field]},action,merged);
    decide("author","merge","A; a, B | B");
    assert.equal(b.author,"A, B");
    assert.throws(()=>decide("genre","merge"," ".repeat(2)));
    assert.throws(()=>decide("genre","merge","x".repeat(101)));
    decide("genre","merge","Fiction, Mystery, fiction");
    assert.deepEqual(b.genres,["Fiction","Mystery"]);
    assert(b.genreManual);
    decide("publisher","dismiss");
    assert.deepEqual(suggestions(b,[candidate],d.settings.metadataDismissals),{});
    assert.equal(suggestions(b,[candidate,{...candidate,publisher:"Other"}]).publisher,undefined);
    console.log("PASS metadata evidence, author and genre merges, editable validation and dismissal after rescan");
    const {health,healthPage,COVER_HEALTH_PAGE_SIZE}=load("health.js");
    const sample={books:Array.from({length:101},(_,i)=>({id:String(i),title:"Sample",isbn:i===0?"0-306-40615-2":i===1?"9780306406157":""})),settings:{seriesSets:[{id:"s",kind:"series",name:"Saga",members:[{bookId:"0",volume:2}]}]}};
    rv.storeChecks(sample,[{b:sample.books[0],patch:{edition:"Special"}}]);
    const report=health(sample),field=k=>report.fields.find(f=>f.k===k);
    assert.equal(field("duplicates").missing.length,2);
    assert.equal(field("edition").total,1);
    assert.equal(field("volume").undetermined,100);
    assert.equal(healthPage(field("author"),1).rows.length,50);
    assert.equal(healthPage(field("author"),9).rows[0].id,"100");
    sample.books[0].title="Changed";
    assert.equal(health(sample).fields.find(f=>f.k==="edition").total,0);
    console.log("PASS health score evidence, invalidation, equivalent ISBNs, linked volumes and 50-row paging");
    // A retained, displayed but never explicitly approved Open Library cover
    // must be included in the exact same health field as the review list.
    const retained={title:"Same book",author:"Writer",isbn:"9780306406157",cover:"https://covers.openlibrary.org/b/id/8503012-M.jpg"};
    const many={books:Array.from({length:991},(_,i)=>({...retained,id:String(i),cover:i<400?retained.cover:i===990?"":"file:///personal.jpg"})),settings:{}};
    const coverPolicy={openLibraryCoverDisplay:true,openArt:false};
    const coverField=flags=>health(many,flags).fields.find(f=>f.k==="cover");
    const missingCoverField=coverField(coverPolicy);
    assert.equal(missingCoverField.total,991);assert.equal(missingCoverField.missing.length,401);
    assert.equal(coverField(undefined).missing.length,401);
    const allRows=Array.from({length:healthPage(missingCoverField).pages},(_,i)=>healthPage(missingCoverField,i).rows).flat();
    assert.deepEqual(allRows,missingCoverField.missing);
    assert.equal(COVER_HEALTH_PAGE_SIZE,20);
    assert.equal(healthPage(missingCoverField).rows.length,20);
    assert.equal(healthPage(missingCoverField,999).rows.length,1);
    const queue=missingCoverField.missing.slice();
    for(let applied=0;applied<30;applied++){
      const current=healthPage({...missingCoverField,missing:queue},0);
      assert.equal(current.rows.length,20);
      assert.equal(current.rows[0].id,queue[0].id);
      queue.shift();
    }
    assert.equal(queue.length,371);
    many.books[0]={...many.books[0],cover:"https://covers.openlibrary.org/b/id/8503012-L.jpg?default=false",openLibraryCoverApprovedUrl:"https://covers.openlibrary.org/b/id/8503012-L.jpg?default=false"};
    assert.equal(coverField(coverPolicy).missing.length,400);
    console.log("PASS identical health count and paginated missing-cover review, 991 books and 401 outstanding approvals/missing");

    const backup=load("backup.js");
    d.settings.seriesSets.splice(3);
    d.settings.customCollections=[{id:"c",name:"Favorites",bookIds:[b.id]}];
    d.settings.virtualShelves=["Hall"];d.settings.virtualShelfLayouts=[{name:"Hall",ordered:true,capacity:9,order:[b.id]}];
    d.settings.readingAnswers={"2026-11-22":"read"};
    b.readings=[{started:"2025-01-01",abandoned:true}];
    d.years={2025:{year:2025,state:"locked",rows:[{finished:"2025-11-20",book:{id:b.id,title:b.title}}]}};
    d.settings.milestones=[10,50,100];d.settings.milestoneDates={"10":"2026-12-12","50":"unknown"};d.settings.healthIssuesOnly=true;d.settings.homeAnnualChart=true;d.settings.homeRollingChart=false;
    b.copyMemories=[{id:"gift-1",kind:"gift",note:"A private gift",date:""}];d.settings.showLibraryMemories=false;
    const raw=backup.backupText(d),round=backup.readBackup(raw);
    assert.deepEqual(round.books.find(book=>book.id===b.id).copyMemories,b.copyMemories);
    assert.equal(round.settings.showLibraryMemories,false);
    assert.throws(()=>backup.readBackup(raw.replace('"kind":"gift"','"kind":"invalid"')),/copy memories/);
    assert(load("transfers.js").libraryCsv([b]).includes("A private gift"));
    assert(!load("transfers.js").libraryCsv([b],true).includes("A private gift"));
    for(const k of ["customCollections","seriesSets","virtualShelves","virtualShelfLayouts","readingAnswers","milestones","milestoneDates","healthIssuesOnly","homeAnnualChart","homeRollingChart"])assert.deepEqual(round.settings[k],d.settings[k]);
    assert.equal(round.settings.ownershipGoal,100);
    assert.throws(()=>backup.readBackup(JSON.stringify({version:1,books:[],settings:{milestones:[-1]}})));
    assert.deepEqual(round.years,d.years);
    assert.equal(round.books[0].readings[0].abandoned,true);
    assert.throws(()=>backup.readBackup(raw.replace('"locked"','"bad"')));
    assert.throws(()=>backup.readBackup(raw.replace('"bookIds":["stem"]','"bookIds":[null]')));
    assert.equal(backup.readBackup('{"version":1,"books":[]}').years,undefined);
    console.log("PASS full backup round trip includes checklists, collections, shelf order, calendar and locked years with malformed input rejection");
  }
  const { searchIdentifier, nextStarRating } = load("catalog.js");
  const { findBooks } = load("search.js");
  const owner = require("fs").readFileSync("native/owner.js", "utf8");
  const u = {
    email: owner.match(/normalizedEmail\(user.email\)==='([^']+)'/)[1],
    uid: owner.match(/uid==='([^']+)'/)[1],
    emailVerified: true,
    getIdToken: async () => "fixture",
  };
  let approved = false,
    calls = [];
  global.fetch = async (url, req = {}) => {
    calls.push(url);
    if (url.includes("approvedUsers/")) {
      assert.equal(req.method, "GET");
      return {
        ok: true,
        json: async () => ({ fields: { enabled: { booleanValue: approved } } }),
      };
    }
    if (url.endsWith("/getSubscriptionAccess")) {
      assert.deepEqual(JSON.parse(req.body), { data: {freeVersion:2} });
      return {
        ok: true,
        json: async () => ({
          result: {
            tier: "premium",
            mobileLibrary: "premium",
            canChangeBooks: true,
            paidThroughMs: null,
          },
        }),
      };
    }
    if (url.endsWith("/betaAdministration"))
      return {
        ok: true,
        json: async () => ({
          result: { flags: { emailPassword: true, google: true } },
        }),
      };
    if (url.endsWith("/ttcCatalogLookup"))
      return {
        ok: true,
        json: async () => ({
          result: { books: [{ title: "Example", isbn: "9780593405741" }] },
        }),
      };
    if (url.startsWith("https://openlibrary.org/"))
      return { ok: true, json: async () => ({}) };
    if (url.startsWith("https://www.googleapis.com/"))
      return { ok: true, json: async () => ({ items: [] }) };
    throw Error("Unexpected network operation " + url);
  };
  await assert.rejects(access({ ...u, emailVerified: false }), {
    status: "verify",
  });
  await assert.rejects(access({ ...u, uid: "different" }));
  await assert.rejects(access({ ...u, email: "another@example.invalid" }));
  assert.equal(calls.length, 0);
  await assert.rejects(access(u));
  assert.equal(calls.length, 1);
  const originalFetch = global.fetch;
  for (const status of ["pending", "declined", "unavailable"]) {
    global.fetch = async (url, opts) => {
      assert.equal(opts.method, "GET");
      if (url.includes("/approvedUsers/")) return { ok: false, status: 404 };
      assert(url.includes("/accessRequests/"));
      if (status === "unavailable") return { ok: false, status: 403 };
      return {
        ok: true,
        json: async () => ({ fields: { status: { stringValue: status } } }),
      };
    };
    await assert.rejects(access(u), { status });
  }
  // A verified beta identity may claim exactly one server-approved email.
  // No grant is trusted until the server's actual approvedUsers record exists.
  const member={...u,uid:"new-beta-fixture",email:"new@example.invalid"};
  for(const status of ["accepted","unlisted","closed","suspended","verify","pending","declined"]){
    const seen=[];let claimed=false;
    global.fetch=async(url,opts)=>{
      seen.push(url);
      if(url.includes("/approvedUsers/"))return claimed?{ok:true,json:async()=>({fields:{enabled:{booleanValue:true}}})}:{ok:false,status:404};
      if(url.endsWith("/claimTesterApproval")){
        assert.equal(opts.method,"POST");assert.equal(opts.headers.Authorization,"Bearer fixture");assert.deepEqual(JSON.parse(opts.body),{data:{}});
        claimed=status==="accepted";return {ok:true,json:async()=>({result:{status}})};
      }
      if(url.includes("/accessRequests/"))return {ok:false,status:404};
      if(url.endsWith("/getSubscriptionAccess"))return {ok:true,json:async()=>({result:{tier:"premium",mobileLibrary:"premium",canChangeBooks:true,paidThroughMs:null}})};
      throw Error("Unexpected enrollment endpoint");
    };
    if(status==="accepted"){assert(entitled(await access(member,true)));assert.equal(seen.filter(x=>x.includes("/approvedUsers/")).length,2);}
    else{await assert.rejects(access(member,true),{status});assert(!seen.some(x=>x.endsWith("/getSubscriptionAccess")));}
    seen.length=0;await assert.rejects(access({...member,emailVerified:false},true),{status:"verify"});assert.equal(seen.length,0);
  }
  const {registrationMode}=load("access.js");
  for(const mode of ["invite","closed","open","bad"]){
    global.fetch=async(url,opts)=>{assert(url.endsWith("/appConfig/registration"));assert.equal(opts.method,"GET");return {ok:true,json:async()=>({fields:{mode:{stringValue:mode}}})}};
    if(mode==="bad")await assert.rejects(registrationMode());else assert.equal(await registrationMode(),mode);
  }
  const missingRegistration={code:404,status:"NOT_FOUND",message:'Document "projects/thousandth-chapter-dev/databases/(default)/documents/appConfig/registration" not found.'};
  global.fetch=async()=>({ok:false,status:404,json:async()=>({error:missingRegistration})});assert.equal(await registrationMode(),"invite");
  for(const [status,error] of [[403,{code:403,status:"PERMISSION_DENIED"}],[404,{code:404,status:"NOT_FOUND",message:"Database does not exist."}],[500,{code:500,status:"INTERNAL"}]]){
   global.fetch=async()=>({ok:false,status,json:async()=>({error})});await assert.rejects(registrationMode());
  }
  global.fetch=async()=>{throw Error("offline")};await assert.rejects(registrationMode());
  console.log("PASS exact missing registration document defaults to Invite; permission, unrelated 404 and network failures denied");
  const {requestAccountEmail}=load("access.js");
  let mailCalls=0,mailStatus="sent";
  global.fetch=async(url,opts)=>{
   mailCalls++;assert(url.endsWith("/sendAccountEmail"));assert.equal(opts.method,"POST");
   const data=JSON.parse(opts.body).data;
   if(data.action==="verify"){assert.deepEqual(data,{action:"verify"});assert.equal(opts.headers.Authorization,"Bearer fixture");}
   else{assert.deepEqual(data,{action:"reset",email:"new@example.invalid"});assert(!opts.headers.Authorization);}
   if(mailStatus==="rate")return {ok:false,status:429,json:async()=>({error:{status:"RESOURCE_EXHAUSTED"}})};
   return {ok:true,json:async()=>({result:{status:mailStatus}})};
  };
  assert.equal(await requestAccountEmail("verify",u),"sent");mailStatus="rate";
  await assert.rejects(requestAccountEmail("verify",u),{code:"ttc/email-rate-limited"});mailStatus="requested";
  await assert.rejects(requestAccountEmail("verify",u));assert.equal(await requestAccountEmail("reset"," New@Example.invalid "),"requested");
  await assert.rejects(requestAccountEmail("verify",null));await assert.rejects(requestAccountEmail("reset","bad"));
  assert.equal(mailCalls,4);
  console.log("PASS existing TTC mail service, authenticated verify without recipient override, rate limits, non-confirmed email and private password reset");

  console.log("PASS verified preapproved beta claim, actual grant recheck, rejected unknown/closed/suspended identities and registration availability");
  global.fetch = originalFetch;
  console.log(
    "PASS missing approval, pending, denied and unavailable accounts cannot open a library",
  );
  approved = true;
  assert(entitled(await access(u)));
  assert(await signInAvailable("emailPassword"));
  assert(await signInAvailable("google"));
  assert(
    entitled(
      await access({ ...u, providerData: [{ providerId: "google.com" }] }),
    ),
  );
  assert(
    entitled(
      await access({ ...u, providerData: [{ providerId: "password" }] }),
    ),
  );
  let provider = "",
    googleEmail = u.email;
  const fakeGoogle = {
    configure: (opts) =>
      assert(opts.webClientId.endsWith(".apps.googleusercontent.com")),
    hasPlayServices: async () => true,
    signIn: async () => ({
      type: "success",
      data: { idToken: "simulated", user: { email: googleEmail } },
    }),
    signOut: async () => {},
  };
  mocks["@react-native-google-signin/google-signin"] = {
    GoogleSignin: fakeGoogle,
  };
  mocks["firebase/auth"] = {
    initializeAuth: () => ({}),
    GoogleAuthProvider: { credential: (token) => ({ token }) },
    signInWithCredential: async (_, cred) => {
      assert(cred.token === "simulated");
      provider = "google";
    },
    signInWithEmailAndPassword: async (_, email, password) => {
      assert(email === u.email && password === "fixture");
      provider = "password";
    },
  };
  const { SignedOut: Login } = load("App.jsx");
  let loginUI;
  await act(async () => {
    loginUI = renderer.create(React.createElement(Login));
  });
  assert(loginUI.root.findAllByType("View").some(v=>v.props.style?.backgroundColor===rules.themes.Lavender[4]),"Signed-out screen uses Lavender cards");
  async function pressLogin(title) {
    let n = loginUI.root
      .findAllByType("Text")
      .filter((x) => x.children.join("") === title)
      .at(-1);
    assert(n, title);
    while (!n.props.onPress) n = n.parent;
    await act(async () => {
      await n.props.onPress();
    });
  }
  await pressLogin("Forgot Password?");
  assert.equal(loginUI.root.findAllByType("TextInput").length, 0);
  await pressLogin("Return to Sign In");
  await pressLogin("Create Account");
  assert.equal(loginUI.root.findAllByType("TextInput").length, 0);
  await pressLogin("Return to Sign In");
  await pressLogin("Sign In With Google");
  assert.equal(provider, "google");
  const fields = loginUI.root.findAllByType("TextInput");
  await act(async () => {
    fields[0].props.onChangeText(u.email);
    fields[1].props.onChangeText("fixture");
  });
  await pressLogin("Sign In");
  assert.equal(provider, "password");
  googleEmail = "unrelated@example.invalid";
  const loginText = (text) =>
    loginUI.root
      .findAllByType("Text")
      .some((n) => n.children.join("") === text);
  await pressLogin("Sign In With Google");
  assert(loginText("Select the existing TTC owner account."));
  assert.equal(provider, "password");
  googleEmail = u.email;
  const googleSuccess = fakeGoogle.signIn;
  fakeGoogle.signIn=async()=>{throw Object.assign(Error("registration"),{code:10})};
  await pressLogin("Sign In With Google");
  assert(loginText("Google sign-in is unavailable for this build. Use your existing owner email and password."));
  assert.equal(provider,"password");
  fakeGoogle.signIn = async () => ({ type: "cancelled" });
  await pressLogin("Sign In With Google");
  assert.equal(provider, "password");
  assert(!loginText("Signing In…"));
  const goodFetch = global.fetch;
  global.fetch = async () => {
    throw new TypeError("offline");
  };
  await pressLogin("Sign In With Google");
  assert(loginText("Unable to connect. Check your connection and retry."));
  const { accountRequest } = load("access.js");
  let aborted = false;
  global.fetch = async (url, opts) => ({
    ok: true,
    json: () =>
      new Promise(() => {
        opts.signal.addEventListener("abort", () => {
          aborted = true;
        });
      }),
  });
  await assert.rejects(accountRequest("fixture", {}, 5), /timed out/);
  assert(aborted);
  global.fetch = goodFetch;
  fakeGoogle.signIn = googleSuccess;
  await pressLogin("Sign In With Google");
  assert.equal(provider, "google");
  console.log(
    "PASS Google cancel, connection failure, stalled response abort and successful retry",
  );
  await act(async()=>loginUI.unmount());
  let newAccountCalls=0,verificationCalls=0,mode="invite";
  const newAccountService={registration:async()=>mode,create:async(email,password)=>{assert.equal(email,"new@example.invalid");assert.equal(password,"test-only");newAccountCalls++;return {...u,email,emailVerified:false};},verify:async()=>{verificationCalls++}};
  await act(async()=>{loginUI=renderer.create(React.createElement(Login,{beta:true,registrationService:newAccountService}));});
  assert(loginText("Sign in with your approved TTC beta account."));
  await pressLogin("Create Account");
  const enterRegistration=async(title,value)=>act(async()=>loginUI.root.findAllByType("TextInput").find(x=>x.props.accessibilityLabel===title).props.onChangeText(value));
  await enterRegistration("Email Address","new@example.invalid");await enterRegistration("New Password","test-only");await enterRegistration("Confirm Password","test-only");
  await pressLogin("Create Account");assert.equal(newAccountCalls,1);assert.equal(verificationCalls,1);assert(loginText("Verify Your Email"));
  await act(async()=>loginUI.unmount());
  mode="closed";
  await act(async()=>{loginUI=renderer.create(React.createElement(Login,{beta:true,registrationService:newAccountService}));});
  await pressLogin("Create Account");assert(loginText("Registration is closed. Existing members can sign in."));assert.equal(loginUI.root.findAllByType("TextInput").length,0);
  console.log("PASS actual beta login Create Account screen and verification request; closed registration cannot create an account");
  await act(async () => loginUI.unmount());
  console.log(
    "PASS simulated Google and password entry, wrong-account rejection and owner identity checks",
  );
  const before = calls.length;
  for (const action of [
    "invite",
    "revoke",
    "loanApprove",
    "setAccess",
    "leave",
  ])
    await assert.rejects(readConnection(u, { action }));
  assert.equal(calls.length, before);
  assert.equal(
    loanDraft({ status: "requested" }, "loanApprove", "2026-12-30").status,
    "approved",
  );
  assert.equal(searchIdentifier("B000000001", "asin").field, "amazon");
  const {lookupPage,shoppingEdition} = load("search.js");
  {
    let at=0;
    const {editionCache}=load("editionCache.js"),cache=editionCache(()=>at);
    const owner={uid:"a"},book={title:"Fixture",matchingLinks:[{id:"a"}]};
    cache.put(owner,"0",book);
    const copy=cache.get(owner,"0");copy.matchingLinks[0].id="changed";
    assert.equal(cache.get(owner,"0").matchingLinks[0].id,"a");
    assert.equal(cache.get({uid:"a"},"0"),undefined);
    for(let i=1;i<=100;i++)cache.put(owner,String(i),book);
    assert.equal(cache.get(owner,"0"),undefined);
    at=299999;assert(cache.get(owner,"100"));
    at=300000;assert(!cache.get(owner,"100"));
    const prior=global.fetch;
    const a={uid:"a",getIdToken:async()=>"fixture"};
    let queries=0;
    global.fetch=async url=>{queries++;return {ok:true,json:async()=>({result:{books:[{isbn:"9780306406157",title:"Edition",notes:"private"}]}})}};
    const one=await lookupPage(a,"0306406152","isbn","",{review:true});
    const two=await lookupPage(a,"9780306406157","isbn","",{review:true});
    assert.equal(queries,1);assert.deepEqual(one,two);assert(!two.candidates[0].notes);
    const killed=new AbortController();killed.abort();
    await assert.rejects(lookupPage(a,"0306406152","isbn","",{review:true,signal:killed.signal}),/cancelled/);
    await lookupPage({...a,uid:"b"},"0306406152","isbn","",{review:true});
    assert.equal(queries,2);
    global.fetch=prior;
    try {
      const calls=[];
      global.fetch=async url=>{
        calls.push(String(url));
        return {ok:true,json:async()=>({result:{books:[{isbn:"9780306406157",title:"Edition"}]}})};
      };
      await Promise.all(Array.from({length:100},async(_,i)=>{
        const user={...a,uid:"shop"+i};
        for(const id of ["0306406152","9780306406157"])
          assert.equal((await shoppingEdition(user,id)).title,"Edition");
      }));
      assert.equal(calls.length,100);
      assert(calls.every(url=>url.includes("ttcCatalogLookup")));
      calls.length=0;
      global.fetch=async url=>{
        calls.push(String(url));
        return {ok:true,json:async()=>({result:{books:[]},items:[],totalItems:0})};
      };
      assert.equal(await shoppingEdition({...a},"0306406152"),null);
      assert.equal(calls.length,3);
      assert.equal(new Set(calls).size,3);
      global.fetch=async()=>{throw Error("offline")};
      await assert.rejects(shoppingEdition({...a},"0306406152"),/unavailable/);
      console.log("PASS shopping lookup across 100 simulated accounts, cache reuse, catalog miss and outage");
    } finally {global.fetch=prior}
    console.log("PASS verified edition reuse across ISBN forms, five-minute expiry, 100-entry eviction, cancellation and user isolation");
  }
  const dbCalls = [];
  const okJSON = value => ({ok:true,json:async () => value});
  let unavailable = true;
  global.fetch = async (url) => {
    dbCalls.push(url);
    if (url.includes("ttcCatalogLookup")) return okJSON({result:{books:[{title:"Elsewhere"}]}});
    if (url.includes("openlibrary")) {
      if (unavailable) throw Error("Offline");
      return okJSON({docs:[{title:"Café",author_name:["Alice"]}]});
    }
    const base = Number(new URL(url).searchParams.get("startIndex"));
    return okJSON({items:Array.from({length:base ? 1 : 20},(_,i) => ({
      volumeInfo:{title:"Volume "+(base+i)}
    }))});
  };
  const partial = await lookupPage(u,"Cafe");
  assert.deepEqual(partial.failed, ["open"]);
  assert.equal(partial.rows.length,21);
  unavailable = false;
  const recovered = await lookupPage(u,"Cafe","auto","",{previous:partial,retry:true});
  assert.equal(dbCalls.length,4);
  assert(dbCalls.at(-1).includes("openlibrary"));
  assert.equal(recovered.rows[0].title,"Café");
  const finalPage = await lookupPage(u,"Cafe","auto","",{previous:recovered,visible:20});
  assert(dbCalls.at(-1).endsWith("startIndex=20&maxResults=20"));
  assert.equal(finalPage.rows.length,23);
  assert.equal(finalPage.more,false);
  assert.deepEqual(finalPage.rows.slice(0,20),recovered.rows.slice(0,20));
  const stalled = [];
  global.fetch = async (url,{signal}) => {
    if (url.includes("openlibrary")) return okJSON({docs:[{title:"Saved Result"}]});
    stalled.push(signal);
    return new Promise(() => {});
  };
  const slow = await lookupPage(u,"Saved Result","auto","",{timeout:25});
  assert.equal(slow.rows[0].title,"Saved Result");
  assert.deepEqual(slow.failed,["catalog","google"]);
  assert(stalled.length===2 && stalled.every(signal => signal.aborted));
  const abortLookup = new AbortController();
  const interrupted = lookupPage(u,"Book","auto","",{signal:abortLookup.signal});
  abortLookup.abort();
  await assert.rejects(interrupted,/cancelled/);
  const emptyCatalogs = () => okJSON({
    result:{books:[]},items:[],docs:[],message:{items:[]},
    feed:{"openSearch$totalResults":{$t:"0"},entry:[]}
  });
  {
    const code = "9780306406157", other = "9780593405741";
    const sources = [];
    global.fetch = async url => {
      sources.push(url);
      if (url.includes("api/books")) return okJSON({["ISBN:"+code]:{
        title:"Incorrect Edition",authors:[{name:"Wrong"}],identifiers:{isbn_13:[other]}
      }});
      if (url.includes("crossref")) return okJSON({message:{items:[
        {type:"book-chapter",ISBN:[code],title:["Chapter"],author:[{name:"A"}]},
        {type:"book",ISBN:[other],title:["Unrelated"],author:[{name:"B"}]},
        {type:"monograph",ISBN:["0306406152"],title:["Verified"],author:[{given:"Pat",family:"Lee"}]},
      ]}});
      return emptyCatalogs();
    };
    const fallback = await lookupPage(u,code,"isbn","",{expand:true});
    assert.deepEqual(fallback.failed,[]);
    assert.equal(fallback.rows.length,1);
    assert.equal(fallback.rows[0].title,"Verified");
    assert.equal(fallback.rows[0].author,"Pat Lee");
    assert(sources.some(url=>url.includes("search.json?isbn="+code)));
    assert.equal(fallback.more,false);
    sources.length=0;
    global.fetch = async url => {
      sources.push(url);
      if (url.includes("api/books")) return okJSON({["ISBN:"+code]:{
        title:"Correct Edition",authors:[{name:"Pat Lee"}],identifiers:{isbn_10:["0306406152"]}
      }});
      return emptyCatalogs();
    };
    const strong = await lookupPage(u,code,"isbn","",{expand:true});
    assert.equal(strong.rows[0].title,"Correct Edition");
    assert.equal(sources.length,2);
    console.log("PASS ISBN mismatch rejection, whole-book Crossref fallback and no extra requests after strong match");
    global.fetch = async () => emptyCatalogs();
    const alias = await lookupPage(null,"Dead Med","title","",{expand:true});
    assert.equal(alias.rows[0].isbn,"9798329347371");
    assert.equal(alias.rows[0].referenceSource,"Jackson Public Library catalog");
    const feedCalls = [];
    global.fetch = async url => {
      if (url.includes("/feeds/")) {
        feedCalls.push(url);
        return okJSON({feed:{"openSearch$totalResults":{$t:"2"},entry:[{
          "dc$title":[{$t:"Book "+feedCalls.length}],
          "dc$creator":[{$t:"Jane Doe"}],"dc$format":[{$t:"250 pages"}]
        }]}});
      }
      return emptyCatalogs();
    };
    const feed1 = await lookupPage(u,"Book","title-author","Jane Doe",{expand:true});
    assert.equal(feed1.rows[0].pages,250);
    assert(feed1.more);
    const feed2 = await lookupPage(u,"Book","title-author","Jane Doe",{expand:true,previous:feed1});
    assert.equal(feed2.rows.length,2);
    assert(!feed2.more && feedCalls[1].includes("start-index=2"));
    global.fetch = async url => url.includes("search.json") ? okJSON({
      numFound:2, docs:[{title:"Book",author_name:["Jane Doe"],editions:{docs:[
        {key:"/books/OL1M",title:"Book",isbn:[code,"0306406152"]},
        {key:"/books/OL2M",title:"Book",isbn:[code,other]}
      ]}}]
    }) : emptyCatalogs();
    const editions = await lookupPage(u,"Book","title","",{expand:true});
    assert.deepEqual(editions.rows.map(x=>x.isbn),[code,""]);
    assert.equal(editions.cursors.open,1);
    console.log("PASS supplemental feed pagination, work offsets, edition separation and ambiguous ISBN handling");
  }
  global.fetch = goodFetch;
  console.log("PASS source offsets, exact title ranking, stable pages, selective retry, timeout and cancellation");
  assert.equal(nextStarRating(4, 4), 3.75);
  assert.equal(
    (await findBooks(u, "9780593405741", "isbn"))[0].title,
    "Example",
  );
  assert.equal(
    suggestions({ isbn: "9780593405741" }, [
      { isbn: "9780593405741", title: "Book" },
    ]).title,
    "Book",
  );
  assert.deepEqual(
    suggestions({ isbn: "9780593405741" }, [
      { isbn: "9780593405741", title: "Book" },
      { isbn: "9780593405741", title: "Other" },
    ]),
    {},
  );
  assert.equal(
    dups([
      { id: "a", isbn: "9780593405741" },
      { id: "b", isbn: "9780593405741" },
    ]).length,
    1,
  );
  assert(insuranceCsv(data.books).includes("Sample Title"));
  assert.throws(() => validateInsuranceDocuments([{ title: "invalid" }]));
  const beforeEdit = data.books[0];
  const local = structuredClone(data);
  model.updateBook(local, { ...beforeEdit, replacementValue: 12 }, beforeEdit);
  assert.equal(local.books[0].valuationHistory[0].values.replacementValue, 12);
  const auth = { currentUser: u };
  let storage = JSON.stringify({ uid: u.uid, revision: data.revision, data });
  const disk = {
    read: () => storage,
    write: (key, value) => {
      storage = value;
      Object.assign(data, JSON.parse(value).data);
    },
  };
  const { openReview } = require("../port/review");
  const repo = await openReview(auth, () => true, disk);
  const yrUser = { uid: "year-test" },
    yrAuth = { currentUser: yrUser };
  let simDay = "2026-12-31";
  const yearFixture = {
    books: [
      {
        id: "one",
        title: "Original",
        format: "Paperback",
        pages: 176,
        readings: [{ finished: "2026-03-01" }, { finished: "2026-12-30" }],
      },
      {
        id: "two",
        title: "Audio",
        format: "Audiobook",
        pages: 500,
        readings: [{ finished: "2026-06-06" }],
      },
    ],
    settings: { goals: { 2026: 20 } },
  };
  let yearDisk = JSON.stringify({
    uid: yrUser.uid,
    revision: 1,
    data: yearFixture,
  });
  const yrOpen = () =>
    openReview(
      yrAuth,
      () => true,
      {
        read: () => yearDisk,
        write: (key, value) => {
          yearDisk = value;
        },
      },
      {},
      undefined,
      (d) => model.prepareYear(d, simDay),
    );
  let yrRepo = await yrOpen();
  assert.equal(yrRepo.snapshot().years, undefined);
  simDay = "2027-01-01";
  await yrRepo.edit(1, (d) => {
    d.books.shift();
    d.settings.goals[2026] = 30;
  });
  yrRepo.close();
  yrRepo = await yrOpen();
  const frozen = model.pendingYear(yrRepo.snapshot(), simDay);
  assert.equal(frozen.goal, 20);
  assert.equal(frozen.rows.length, 3);
  assert.equal(model.reportPages(frozen.rows), 352);
  await yrRepo.edit(2, (d) => model.decideYear(d, 2026, "later", simDay));
  yrRepo.close();
  yrRepo = await yrOpen();
  assert.equal(model.pendingYear(yrRepo.snapshot(), simDay), undefined);
  simDay = "2027-01-02";
  assert.equal(model.pendingYear(yrRepo.snapshot(), simDay).year, 2026);
  const editable = yrRepo.snapshot();
  model.decideYear(editable, 2026, "editable", simDay);
  model.prepareYear(editable, simDay);
  assert.equal(model.annual(editable, 2026).rows.length, 1);
  await yrRepo.edit(3, (d) => model.decideYear(d, 2026, "locked", simDay));
  assert.equal(
    model.annual(yrRepo.snapshot(), 2026).rows[0].book.title,
    "Original",
  );
  yrRepo.close();
  console.log(
    "PASS New Year first-edit protection, rereads, audio page exclusion, snooze across restart, lock and editable choices",
  );
  {
    const {sharedSearch} = load("sharedSearch.js");
    const grant = {id:"a".repeat(64),direction:"incoming",status:"accepted",
      collections:["owned","readingStatus"],libraryName:"Shared Fixture"};
    let tick = 1000, views = 0, lists = 0, revoked = false, mismatch = false, loop = false;
    const book = {title:"Connected Title",author:"J Smith",isbn:"0306406152",
      notes:"private",sharedRecordId:"r1",rating:5,readings:[{}]};
    const read = async (_,req) => {
      if (req.action === "list") {
        lists++;
        return {connections:revoked ? [] : [grant,
          {...grant,id:"b",direction:"outgoing"},
          {...grant,id:"c",status:"pending"},
          {...grant,id:"d",collections:["readingStatus"]}]};
      }
      assert.equal(req.action,"view");
      assert.equal(req.id,grant.id);
      views++;
      return req.cursor ? {collections:mismatch?["wishlist"]:["owned"],
        books:[book],nextCursor:loop?"p2":null}
        : {collections:["owned"],books:[{...book,title:"Connected Other",sharedRecordId:"r2"}],nextCursor:"p2"};
    };
    const session = sharedSearch(u,read,()=>tick);
    const local = {books:[{title:"Connected Title Guide"}]};
    const signal = new AbortController().signal;
    const find = (enabled=true) => session.find(local,["Connected Title","title","",""],signal,enabled);
    {
      const pending=sharedSearch(u,read,()=>tick);
      const cancel=new AbortController();
      const a=pending.browse(local,cancel.signal).catch(()=>null);
      const b=pending.browse(local,signal);
      const c=pending.find(local,["Connected","title","",""],signal,true);
      cancel.abort();
      const [aborted,complete,hits]=await Promise.all([a,b,c]);
      assert(!aborted);assert.equal(complete.rows.length,2);assert.equal(hits.length,3);
      assert.deepEqual([lists,views],[1,2]);
      pending.clear();lists=0;views=0;
      let cancelled=false;
      const slow=sharedSearch(u,async(_,req,sig)=>new Promise((ok,fail)=>sig.addEventListener("abort",()=>{cancelled=true;fail(Error("cancelled"))})),()=>tick);
      const hold=slow.browse(local,signal);
      await Promise.resolve();await Promise.resolve();
      slow.clear();await assert.rejects(hold);assert(cancelled);
      console.log("PASS overlapping shared search and browsing share one grant request, independent cancellation and background cleanup");
    }
    assert.equal((await find(false)).length,1);
    assert.equal(lists,0);
    const [hit,own] = await find();
    assert.equal(hit.source,grant.libraryName);
    assert.equal(own.source,"My Personal Library");
    assert.deepEqual(hit.book,{title:book.title,author:book.author,isbn:book.isbn});
    await find();
    assert.deepEqual([lists,views],[1,2]);
    assert.deepEqual(await session.confirm(local,hit,signal),hit.book);
    assert.deepEqual([lists,views],[2,3]);
    revoked = true;
    await assert.rejects(session.confirm(local,hit,signal),/permissions/);
    assert.equal(views,3);
    assert.equal((await find()).length,1);
    revoked = false;
    tick+=91000;
    const [expired] = await find();
    tick+=91000;
    await assert.rejects(session.confirm(local,expired,signal),/Refresh/);
    mismatch=true;
    local.books=[];
    const all = () => session.find(local,["Connected","title","",""],signal,true);
    assert.deepEqual(await all(),[]);
    session.clear();
    mismatch=false;
    loop=true;
    assert.deepEqual(await all(),[]);
    session.clear();
    loop=false;
    const [changed] = await find();
    book.author="Changed";
    await assert.rejects(session.confirm(local,changed,signal),/edition changed/);
    session.clear();
    console.log("PASS shared edition ranking, two-page cache, private field filtering, scope mismatch, expiry, stale cursor, changed book and revocation");
  }
  {
    const {measureCover,applyArt,recoverArt} = load("catalogArt.js");
    const small = "https://covers.openlibrary.org/b/id/31-S.jpg";
    const large = small.replace("-S","-L");
    const original = {id:"a",isbn:"0306406152",cover:small,coverZoom:2,signaturePhoto:"keep"};
    const pixels = new Uint8Array(100*150*4).fill(255);
    for(let y=0;y<150;y++)for(let x=10;x<90;x++)pixels[4*(100*y+x)]=15;
    const image = {data:pixels,width:100,height:150};
    assert.equal(measureCover(large,1,1,image),null);
    const choice = measureCover(large,600,900,image);
    assert.deepEqual(choice.frame,{width:600,height:900,x:54,y:0,w:492,h:900});
    const {straighten}=load("catalogArt.js");
    const skew={width:160,height:220,data:new Uint8ClampedArray(160*220*4).fill(255)};
    for(let y=0;y<220;y++)for(let x=0;x<160;x++)
      if(x>17+y*.07&&x<140-y*.04&&y>24+x*.05&&y<200-x*.06)
        skew.data.fill(40,4*(y*160+x),4*(y*160+x)+3);
    const live=new AbortController();
    let calls=0;
    const source=async()=>{calls++;return skew;};
    const corrected=await straighten(choice,skew,source,live.signal);
    assert.equal(corrected.rectified,true);
    assert.equal(corrected.original,large);
    assert.equal(corrected.frame,null);
    assert(corrected.url.length<400000);
    const decoded=require("jpeg-js").decode(Buffer.from(corrected.url.split(",")[1],"base64"));
    assert(decoded.width<160 && decoded.height<220);
    assert.equal(await straighten(choice,image,source,live.signal),choice);
    assert.equal(calls,1);
    assert.equal(await straighten(choice,skew,async()=>{throw Error("no full size")},live.signal),choice);
    assert.equal(await straighten(choice,skew,async()=>{live.abort();return skew},live.signal),null);
    console.log("PASS perspective correction on skewed cover, untouched straight artwork, decode failure fallback and cancellation");
    const chosen = applyArt({...original,notes:"keep"},original,choice);
    assert.equal(chosen.notes,"keep");
    assert.equal(chosen.cover,large);
    assert.equal(chosen.coverZoom,1);
    assert.equal(chosen.signaturePhoto,"keep");
    assert.equal(original.cover,small);
    for(const change of [{isbn:"9780593405741"},{cover:"data:image/jpeg;base64,photo"},{cover:""},{noISBN:true}]){
      const edited={...original,...change};
      assert.equal(applyArt(edited,original,choice),edited);
    }
    const requests=[];
    const controller=new AbortController();
    // Build 117 routes Open Library to direct, exact-ISBN display. The
    // legacy decoder must never crop, download or rehost that provider.
    const upgraded=await recoverArt(original,controller.signal,async url=>{
      requests.push(url);
      return {...choice,url};
    });
    const publisher="https://images.penguinrandomhouse.com/cover/9780306406157";
    assert.deepEqual(requests,[publisher]);
    assert.equal(upgraded.url,publisher);
    const recovered=await recoverArt({isbn:original.isbn,cover:"https://invalid.example/photo"},controller.signal,async url=>{
      requests.push(url);
      return url.includes("penguinrandomhouse")?{...choice,url}:null;
    });
    assert.equal(recovered.url,"https://images.penguinrandomhouse.com/cover/9780306406157");
    assert.equal(requests.length,2);
    assert(!requests.some(url=>url.includes("invalid.example")||url.includes("openlibrary.org")));
    const late=await recoverArt(original,controller.signal,async ()=>{
      controller.abort();
      return choice;
    });
    assert.equal(late,null);
    console.log("PASS high resolution lookup, missing cover fallback, frame trim, cancellation and changed draft protection");
    const catalog=load("catalog.js");
    const rows=[];
    catalog.mergeSearchBooks(rows,[original,{isbn:"9780306406157",cover:large,title:"Alternate"}].map(b=>({...b,title:"Edition"})));
    assert.equal(rows.length,1);
    assert.deepEqual(catalog.imageChoices(rows[0]),[small,large]);
    assert(!JSON.stringify(rows).includes(large));
    console.log("PASS equivalent ISBN results retain alternate cover choices without storing them on the book");
  }
  {
    const {priorEstimate}=load("Valuation.jsx");
    const {replacementEvidence,insuranceCsv,recordInsuranceValuation}=load("records.js");
    const book={id:"own",owned:true,format:"Paperback",isbn:"0306406152",title:"Fixture"};
    const quote={isbn:"9780306406157",itemCents:1250,shippingCents:345,totalCents:1595,
      currency:"USD",country:"US",condition:"used",grade:"good",source:"BooksRun",
      seller:"Price Fixture",quotedAt:"2025-02-01T00:00:00Z",url:"https://booksrun.com/test"};
    const saved={...book,replacementValue:15.95,replacementQuote:quote};
    assert.deepEqual(priorEstimate(book,[saved]),quote);
    for(const patch of [{signed:true},{firstEdition:true},{edition:"Collector's Edition"},
      {format:"Audiobook"},{isbn:"9780593405741"}])
      assert.equal(priorEstimate({...book,...patch},[saved]),null);
    for(const patch of [{sourceId:"shared"},{demo:true},{replacementValue:10}])
      assert.equal(priorEstimate(book,[{...saved,...patch}]),null);
    for(const patch of [{totalCents:1500},{country:"CA"},{url:"https://booksrun.com.example.org/"},
      {quotedAt:"2098-01-01T00:00:00Z"},{shippingCents:-10},{currency:"EUR"}])
      assert.equal(priorEstimate(book,[{...saved,replacementQuote:{...quote,...patch}}]),null);
    const manual={...saved,replacementValue:22};
    assert.equal(replacementEvidence(manual),null);
    assert(!insuranceCsv([manual]).includes("Price Fixture"));
    recordInsuranceValuation(saved,manual);
    assert.deepEqual(priorEstimate(book,[manual]),quote);
    assert.equal(manual.valuationHistory.at(-1).values.quote,null);
    console.log("PASS historical replacement prices, grade and shipping validation, seller links, mismatched ISBN and CSV evidence");
  }
  {
    const {shareRecord}=load("attachment.js");
    let written,created=0,removed=0;
    const file=uri=>({uri,exists:true,create:()=>created++,
      delete:()=>removed++,write:bytes=>written=Buffer.from(bytes)});
    for(const [mime,ext,signature] of [["image/jpeg","jpg","ffd8ffe0"],["image/png","png","89504e470d0a1a0a"],["application/pdf","pdf","255044462d"]]){
      const body=Buffer.from(signature,"hex");
      const attachment={name:"../../record."+ext,mime,data:"data:"+mime+";base64,"+body.toString("base64")};
      await shareRecord(attachment,async(uri,opts)=>{
        assert(!uri.includes("/") && uri.endsWith("."+ext));
        assert.equal(opts.mimeType,mime);
        assert.deepEqual(written,body);
      },file);
      await assert.rejects(shareRecord(attachment,async()=>{throw Error("cancelled")},file),/cancelled/);
      await assert.rejects(shareRecord({...attachment,data:"data:"+mime+";base64,AAAA"},null,file),/cannot be opened/);
    }
    assert.equal(created,6);
    assert.equal(removed,6);
    console.log("PASS private JPEG, PNG and PDF attachment handoff, invalid file rejection and temporary cleanup");
  }
  {
    const {matchesFor,applyShared,checkShared}=load("sharedLists.js");
    const grant={id:"a".repeat(64),direction:"incoming",status:"accepted",collections:["owned","readingStatus"],borrowingAllowed:true,libraryName:"Fixture"};
    const book={title:"Test",author:"Jane",isbn:"0306406152",owned:true,loanBookId:"b",loanAvailability:"available",notes:"secret",rating:5,sharedOwnerRating:4.75};
    const d={books:[{...book,id:"a",isbn:"9780306406157",wishlist:true,notes:"mine"}]};
    const other={...book,isbn:"9780593405741"};
    assert.equal(matchesFor(d.books,book).wish,"edition");
    assert.equal(matchesFor(d.books,other).wish,"title");
    applyShared(d,grant,other,"wishlist");
    assert.equal(d.books.length,2);
    assert.equal(d.books[1].notes,undefined);
    assert.equal(d.books[1].rating,0);
    assert.equal(d.books[1].sharedOwnerRating,undefined,"Owner rating must never become the viewer’s rating or private metadata");
    assert.equal(d.books[1].owned,false);
    assert.throws(()=>applyShared(d,grant,other,"wishlist"));
    d.books.push({...d.books[0],id:"b"});
    assert.throws(()=>applyShared(d,grant,book,"tbr"));
    applyShared(d,grant,book,"tbr","a");
    assert.equal(d.books[0].notes,"mine");
    assert.equal(d.books[0].tbr,true);
    assert(!d.books[2].tbr);
    let connections=[grant],row=book;
    const read=async(_,req)=>req.action==="list"?{connections}:{books:[row],collections:["owned"]};
    const verify=(context=grant,kind="borrow")=>checkShared({uid:"owner"},d,context,book,kind,new AbortController().signal,read);
    await verify({...grant,kind:"reading"},"wishlist");
    applyShared(d,grant,await verify(),"borrow");
    assert(d.privateLoans[0].local);
    assert.throws(()=>applyShared(d,grant,book,"borrow"));
    row={...book,loanAvailability:"reserved"};
    await assert.rejects(verify(),/available/);
    row=other;
    await assert.rejects(verify(),/edition/);
    connections=[];
    await assert.rejects(verify(),/access/);
    console.log("PASS shared edition matching, private copy selection, shelf access and local borrowing");
  }
  const networkBeforeEdits = calls.length;
  let lookupOnline = false;
  let ui;
  await act(async () => {
    ui = renderer.create(
      React.createElement(Reader, {
        repo,
        account: {
          ...u,
          getIdToken: async () => {
            if (lookupOnline) return "fixture";
            throw Error("offline");
          },
        },
        plan: { plan: "lifetime" },
      }),
    );
  });
  const pressLabel=label=>act(async()=>ui.root.findAllByType("Pressable").find(n=>n.props.accessibilityLabel===label).props.onPress());
  async function selectCalendarDate(prefix,date){
    const year=Number(date.slice(0,4)),month=Number(date.slice(5,7));
    const byId=id=>ui.root.findAllByType("Pressable").find(n=>n.props.testID===id);
    await pressLabel("Choose year");
    for(let i=0;!byId(prefix+"-year-"+year)&&i<900;i++){
      const years=ui.root.findAllByType("Pressable").filter(n=>n.props.testID?.startsWith(prefix+"-year-")).map(n=>Number(n.props.testID.split("-").at(-1)));
      assert(years.length);
      await pressLabel(year<Math.min(...years)?"Previous years":"Next years");
    }
    await act(async()=>byId(prefix+"-year-"+year).props.onPress());
    await act(async()=>byId(prefix+"-month-"+month).props.onPress());
    await act(async()=>byId(prefix+"-day-"+date).props.onPress());
  }
  const challenge=y=>ui.root.findAllByType("Text").some(n=>n.children.join("")===String(y))&&button("Reading Challenge");
  const button = (t) =>
    ui.root.findAllByType("Text").find((n) => n.children.join("").replaceAll("\n"," ") === t) || ui.root.findAllByType("Pressable").find(n=>n.props.accessibilityLabel===t);
  function pinned(...labels) {
    for (const text of labels) {
      let found = false;
      const nodes = ui.root.findAllByType("Text").filter(n => n.children.join("") === text);
      for (let node of nodes) {
        let action = false;
        for (; node; node = node.parent) {
          if (["ScrollView", "List"].includes(node.type)) { action = false; break; }
          if (node.props.testID === "page-actions") action = true;
        }
        if (action) found = true;
      }
      assert(found, text + " must stay outside scrolling content");
    }
  }
  async function tap(t) {
    let x = button(t);
    assert(x, "missing " + t);
    while (x && !x.props.onPress) x = x.parent;
    assert(x, "no action " + t);
    await act(async () => {
      await x.props.onPress();
    });
  }
  async function goManage(name) {
    await tap("Manage");
    const paths={"Profile":["Profile & Membership"],"Notifications & Updates":["Notifications"],"Collection Health":["Catalog Health"],"Field Review & Book Covers":["Catalog Health"],"Duplicates":["Duplicates"],"Series":["Library Organization","Series & Boxed Sets"],"Bookshelves":["Library Organization","Bookshelves"],"Insights":["Collection Insights"],"Valuation":["Insurance Center"],"Icons & Badges":["About","Icons & Badges"]};
    for(const label of paths[name]||[name])await tap(label);
  }
  assert(!button("Create Your Profile"));
  {
    // Actual Reader -> Add tab: the toggle never calls repo.edit, and
    // remains independent of an unresolved library save.
    const previous=ui,fixture=repo.snapshot(),local=new Map();
    fixture.settings.quickAddEnabled=true;
    let edits=0,pending=null;
    const quickAddStorage={read:async k=>local.get(k)??null,write:async(k,v)=>local.set(k,v)};
    const sample={snapshot:()=>structuredClone(fixture),pendingSave:()=>pending,edit:async()=>{edits++;throw Error("Quick Add must not enter the cloud journal")}};
    const props={repo:sample,account:{...u,uid:"quick-add-device-fixture"},plan:{plan:"lifetime"},quickAddStorage};
    await act(async()=>{ui=renderer.create(React.createElement(Reader,props))});
    await tap("Add");
    const toggle=()=>ui.root.findAllByType("Switch").find(n=>n.props.accessibilityLabel==="Quick Add");
    assert(toggle()&&!toggle().props.disabled);assert.equal(toggle().props.value,true);
    for(let i=0;i<20;i++){
      const wanted=i%2===0;
      await act(async()=>toggle().props.onValueChange(wanted));
      assert.equal(toggle().props.value,wanted);
      assert(!button("An earlier save needs review before editing."));
    }
    assert.equal(edits,0);assert.equal(local.get("ttc-device-quick-add-v1-quick-add-device-fixture"),"false");
    await tap("Library");await tap("Add");assert.equal(toggle().props.value,false);
    await act(async()=>ui.unmount());await act(async()=>{ui=renderer.create(React.createElement(Reader,props))});
    await tap("Add");assert.equal(toggle().props.value,false);
    pending={status:"retryable"};await tap("Library");await tap("Add");
    assert(button("An earlier save needs review before editing."));
    assert(!toggle().props.disabled,"real pending cloud save does not block local-only preference");
    await act(async()=>toggle().props.onValueChange(true));
    assert(button("An earlier save needs review before editing."));assert.equal(edits,0);
    await act(async()=>ui.unmount());
    // An ordinary cloud save may have a journal entry while in progress.
    // The global recovery warning must be reserved for unresolved saves.
    pending=null;fixture.books=[];fixture.settings.gettingStartedDismissed=false;
    let finishSave,operation;
    const savingRepo={...sample,edit:async(_,change)=>{
      pending={status:"retryable"};
      await new Promise(resolve=>{finishSave=resolve});
      const next=structuredClone(fixture);change(next);pending=null;return next;
    }};
    await act(async()=>{ui=renderer.create(React.createElement(Reader,{...props,repo:savingRepo}))});
    await tap("Explore Your Library");
    let action=button("Hide Guide From Home");while(action&&!action.props.onPress)action=action.parent;
    assert(action);
    await act(async()=>{operation=action.props.onPress()});
    assert(finishSave);assert(!button("An earlier save needs review before editing."),"normal pending save must not flash a recovery warning");
    await act(async()=>{finishSave();await operation});
    assert(!button("An earlier save needs review before editing."));
    await act(async()=>ui.unmount());ui=previous;
    console.log("PASS actual Add tab Quick Add toggles avoid cloud edit/journal; local state survives navigation and remount; genuine pending cloud warning retained; ordinary cloud save stays quiet");
  }
  // Regression: the actual Catalog Health -> Found Covers -> Choose Cover
  // route (not a mock review row) returns to the same page on phone/tablet.
  {
    const originalUI=ui,originalOS=stub.Platform.OS,originalDimensions=stub.useWindowDimensions;
    const originalBackHandler=stub.BackHandler.addEventListener;
    const initial=repo.snapshot(),books=Array.from({length:45},(_,i)=>({
      id:"cover-fixture-"+i,title:"Cover Fixture "+i,author:"Fixture Author",owned:true,format:"Paperback",
      isbn:"9780306406157",added:"2026-01-01",cover:i%2===0?"https://covers.openlibrary.org/b/id/"+(1000+i)+"-L.jpg?default=false":""
    }));
    const sample={...initial,books};
    const sampleRepo={snapshot:()=>structuredClone(sample),edit:async()=>{throw Error("Navigation must not save or mutate the library");}};
    try{
      for(const [platform,width] of [["android",390],["ios",390],["ios",820]]){
        stub.Platform.OS=platform;stub.useWindowDimensions=()=>({width,height:844});
        let hardwareBack;
        stub.BackHandler.addEventListener=(event,handler)=>{if(event==="hardwareBackPress")hardwareBack=handler;return {remove(){}}};
        await act(async()=>{ui=renderer.create(React.createElement(Reader,{repo:sampleRepo,account:u,plan:{plan:"lifetime"}}))});
        await goManage("Collection Health");
        assert(button("Found Covers to Approve"),platform+" "+width+" found-cover entry");
        await tap("Found Covers to Approve");
        const list=()=>ui.root.findAllByType(stub.FlatList).find(n=>n.props.testID==="missing-covers-list");
        assert(button("Missing & Found Covers"));assert.equal(list().props.data.length,20);
        const first=list().props.data.map(b=>b.id);
        await pressLabel("Next Page");
        assert.equal(list().props.data.length,20);const second=list().props.data.map(b=>b.id);
        assert(second.every(id=>!first.includes(id)));
        // A retained image has the actual FoundCoverReviewRow's Choose Cover.
        await tap("Choose Cover");
        assert(button("Edit Book"));assert(!list());
        await tap("‹ Back");assert(button("Missing & Found Covers"));
        assert.deepEqual(list().props.data.map(b=>b.id),second);
        if(platform==="android"){
          await tap("Choose Cover");assert(button("Edit Book"));
          await act(async()=>assert.equal(hardwareBack(),true));
          assert.deepEqual(list().props.data.map(b=>b.id),second);
        }
        await pressLabel("Next Page");assert.equal(list().props.data.length,5);
        await pressLabel("Previous Page");assert.deepEqual(list().props.data.map(b=>b.id),second);
        await tap("‹ Back");assert(button("Found Covers to Approve"));assert(!list());
        await tap("Missing Covers");assert.equal(list().props.data.length,20);
        await act(async()=>ui.unmount());ui=originalUI;
      }
    }finally{
      if(ui!==originalUI){await act(async()=>ui.unmount());ui=originalUI;}
      stub.Platform.OS=originalOS;stub.useWindowDimensions=originalDimensions;stub.BackHandler.addEventListener=originalBackHandler;
    }
    console.log("PASS retained-cover Choose Cover and back preserve 20-book page; Android hardware Back and iOS phone/tablet navigation");
  }
  {
    const shop=load("shopping.js"),key="9780306406157",trip=shop.newTrip();
    const saved={id:"local",title:"Print",author:"A. Reader",isbn:"0306406152",wishlist:true,owned:false,notes:"keep private",format:"Paperback"};
    const idx=shop.shopIndex([saved,{...saved,id:"borrow",wishlist:false,borrowed:true,owned:true},{...saved,id:"share",sourceId:"other",wishlist:false,owned:true},{id:"ebook",title:"PRINT",author:"a. reader",owned:true,format:"Kindle eBook"}]);
    const entry=shop.recordScan(trip,"0-306-40615-2",idx);
    assert.equal(entry,shop.recordScan(trip,key,idx));
    assert.equal(trip.items.size,1);
    assert.equal(shop.recordScan(trip,"bad"+key,idx),null);
    assert.equal(shop.recordScan(trip,"9780306406156",idx),null);
    assert.equal(entry.book.notes,undefined);
    assert.equal(entry.book.id,undefined);
    const result=shop.checkEdition(idx,entry.book);
    assert.equal(result.owned.length,0);
    assert.equal(result.exact.length,2);
    assert.equal(result.wish.id,"local");
    assert.deepEqual(result.related.map(b=>b.id),["ebook"]);
    assert.equal(shop.seriesGaps(idx,{seriesSets:[{id:"1",name:"Series",kind:"series",members:[{isbn:key,title:"Print"},{bookId:"ebook"}]}]},entry.book)[0].missing.length,1);
    for(const p of ["-1","1.234","Infinity","7e2","", "10000000"])assert.equal(shop.cents(p),null);
    assert.equal(shop.cents("0.09"),9);
    assert.equal(shop.cents("14.5"),1450);
    trip.cart.set(key,entry);
    shop.settle(trip,key,{...saved});assert.equal(trip.cart.size,1);
    shop.settle(trip,key,{...saved,owned:true,wishlist:false});assert.equal(trip.cart.size,0);
    assert.equal(trip.unpriced,1);assert.equal(trip.purchases,1);
    assert.equal(shop.newTrip().items.size,0);
    const snapshot=[saved];
    assert.equal(shop.tripIndex(trip,snapshot),shop.tripIndex(trip,snapshot));
    assert.notEqual(shop.tripIndex(trip,snapshot),shop.tripIndex(trip,snapshot.slice()));
    assert.notEqual(shop.tripIndex(trip,snapshot),shop.tripIndex(shop.newTrip(),snapshot));
    assert.equal(rules.homeTileSelection({}).includes("shop"),rules.SHOPPING_ENABLED);
    assert.deepEqual(rules.homeTileSelection({homeTiles:["read"]}),["read"]);
    if(!rules.SHOPPING_ENABLED){
      assert.deepEqual(rules.homeTileSelection({homeTiles:["physical","shop","wishlist"]}),["physical","wishlist"]);
      assert(!Object.hasOwn(rules.homeTileLabels,"shop"));
      const beforeUI=ui;
      const state={...structuredClone(data),books:[saved]};
      state.settings={...state.settings,hideRecommendations:true,homeRows:[],homeTiles:["physical","shop"],showReadingStreak:false,readingAnswers:{[model.today()]:"skip"}};
      let writes=0;
      const store={snapshot:()=>structuredClone(state),edit:async(_,fn)=>{writes++;fn(state);return structuredClone(state)}};
      await act(async()=>{ui=renderer.create(React.createElement(Reader,{repo:store,account:u,plan:{plan:"lifetime"}}))});
      assert(!button("Before You Buy"));
      await tap("Add");
      assert(!button("Before You Buy")&&!button("Scan History")&&button("Manual Entry"));
      assert.equal(writes,0);
      assert.equal(state.books[0].notes,"keep private");
      assert.deepEqual(state.settings.homeTiles,["physical","shop"]);
      await act(async()=>ui.unmount());ui=beforeUI;
      console.log("PASS Phase 2 shopping hidden; legacy Home settings and library retained");
    }else{
    const beforeUI=ui;
    const state={...structuredClone(data),books:[saved]};
    state.settings={...state.settings,hideRecommendations:true,homeRows:[],homeTiles:["shop"],showReadingStreak:false,readingAnswers:{[model.today()]:"skip"}};
    let writes=0;
    const store={snapshot:()=>structuredClone(state),edit:async(_,fn)=>{writes++;fn(state);return structuredClone(state)}};
    await act(async()=>{ui=renderer.create(React.createElement(Reader,{repo:store,account:u,plan:{plan:"lifetime"}}))});
    const typeField=(name,value)=>act(async()=>{ui.root.findAllByType("TextInput").find(n=>n.props.accessibilityLabel===name).props.onChangeText(value)});
    await tap("Before You Buy");
    assert(button("Scan History")&&!button("Manual Entry"));
    await typeField("Search",key);
    await tap("Search Book Databases");
    assert(button("In your records · no owned ISBN match"));
    await typeField("Store price ($)","8.99");
    await tap("Add to Cart");
    await tap("Home");
    await tap("Before You Buy");
    assert(button("Cart (1) · $8.99"));
    await tap("Cart (1) · $8.99");
    assert(button("$8.99"));
    assert.equal(writes,0);
    await tap("Review Wishlist Purchase");
    const originalAlert=stub.Alert.alert;
    stub.Alert.alert=(title,_,choices)=>{assert.equal(title,"Discard unsaved changes?");choices.find(c=>c.text==="Discard").onPress()};
    try{await tap("‹ Back")}finally{stub.Alert.alert=originalAlert}
    assert.equal(writes,0);
    assert(button("Review Wishlist Purchase"));
    await tap("Review Wishlist Purchase");
    const edit=store.edit;
    store.edit=async()=>{throw Error("offline")};
    let denied=false;
    stub.Alert.alert=title=>{assert.equal(title,"Unable To Save");denied=true};
    try{await tap("Save")}finally{stub.Alert.alert=originalAlert;store.edit=edit}
    assert(denied&&button("Save"));
    assert.equal(state.books[0].wishlist,true);
    assert.equal(writes,0);
    await tap("Save");
    assert.equal(writes,1);
    assert.equal(state.books.length,1);
    assert.equal(state.books[0].owned,true);
    assert.equal(state.books[0].wishlist,false);
    assert.equal(state.books[0].notes,"keep private");
    assert.equal(state.books[0].price,8.99);
    assert(button("Your cart is empty.")&&button("Purchased · 1 · $8.99"));
    await typeField("Trip budget ($)","10.00");
    assert(button("$1.01 remaining before tax"));
    await tap("Scan Next Book");
    await typeField("Search",key);
    await tap("Search Book Databases");
    assert(button("You own this edition"));
    assert.equal(writes,1);
    await act(async()=>ui.unmount());ui=beforeUI;
    console.log("PASS Shop ISBN equivalence, privacy, price validation, trip isolation, cart review and wishlist promotion");
    }
  }
  const {segmentFill}=load("GoalWidgets.jsx");
  assert.deepEqual([[11,10,15],[135,20,250],[750,500,1000],[11,5,10],[11,15,20]].map(args=>segmentFill(...args)),[20,50,50,100,0]);
  const {rankColor}=load("HealthSections.jsx");
  assert.equal(rankColor("Emily Henry"),rankColor("Emily Henry"));
  assert.notEqual(rankColor("Emily Henry"),rankColor("Ayana Gray"));
  const {railPosition}=load("milestones.js");
  assert.equal(railPosition(0,[100,150]),0);
  assert.equal(railPosition(50,[100]),.5);
  assert.equal(railPosition(125,[100,250,500,1000]),(1+25/150)/4);
  assert.equal(railPosition(1000,[100,250]),1);
  const mixed=load("../port/metrics.js").report([
   {book:{id:"p",pages:300,format:"Paperback"},finished:"2026-01-01"},
   {book:{id:"a",durationMinutes:90,format:"Audiobook"},finished:"2026-02-01"},
   {book:{id:"b",durationMinutes:150,format:"Audiobook"},finished:"2026-02-02"},
   {book:{id:"c",format:"Audiobook"},finished:"2026-02-02"},
   {book:{id:"q",format:"Paperback"},finished:"2026-02-02"}
  ],()=>[],b=>b.format==="Audiobook"?"audio":"physical");
  assert.deepEqual([mixed.completed,mixed.pages,mixed.average,mixed.hours,mixed.averageHours,mixed.missing,mixed.missingDuration],[5,300,300,4,2,1,1]);
  console.log("PASS proportional milestones, mixed-format statistics and stable chart colors");
  {
    const {rankMagnitude,rankScaleMax,rankFillPercent,rankValueLabel,RankChart}=load("../port/RankChart.jsx");
    const counts=[28,23,18,13,9,6,3,0],rows=counts.map((count,i)=>({name:"Author "+i,count,percent:Math.floor(100*count/635),color:"#986687"}));
    const max=rankScaleMax(rows);
    assert.equal(max,28);
    assert.deepEqual(rows.map(g=>Math.round(rankFillPercent(g,max))),[100,82,64,46,32,21,11,0]);
    assert.equal(rankValueLabel(rows[0]),"4% (28)");
    assert.equal(rankValueLabel(rows[5]),"<1% (6)");
    assert.equal(rankValueLabel(rows[7]),"0% (0)");
    assert.equal(rankScaleMax([]),0);
    assert.equal(rankFillPercent({count:0},0),0);
    const tags=load("../port/metrics.js").report([
      {book:{id:"a",tags:["A","B","C","D"]},finished:"2026-01-01"},
      {book:{id:"b",tags:["A","B","C","D"]},finished:"2026-01-02"},
      {book:{id:"c",tags:["E"]},finished:"2026-01-03"},
    ],b=>b.tags,()=>"physical").ranked;
    // Weighted genre percentages must use their original fractional weights,
    // not raw occurrence count or rounded percent.
    assert.equal(tags[0].name,"E");
    assert.equal(rankScaleMax(tags),1);
    assert.equal(rankMagnitude(tags[1]),.5);
    assert.equal(rankFillPercent(tags[1],1),50);
    assert.equal(rankValueLabel(tags[1]),"16% (2)");
    const t={ink:"#21172f",line:"#e1dce4"};
    let chartUI;
    await act(async()=>{chartUI=renderer.create(React.createElement(RankChart,{ranked:rows,t}))});
    const fills=chartUI.root.findAllByProps({testID:"genre-fill"});
    assert.equal(fills[0].props.style.width,"100%");
    assert.equal(fills[7].props.style.width,"0%");
    assert.equal(fills[7].props.style.minWidth,0);
    assert.equal(fills[6].props.style.minWidth,2);
    await act(async()=>chartUI.unmount());
    console.log("PASS large-library ranking relative bar widths, accurate shares, positive sub-percent labels, zeros and weighted genres");
  }

  const originalUI = ui;
  {
    // The native picker previously rendered blank labels on Android.
    const {colors}=load("ui.jsx");
    for(const theme of ["Lavender","Midnight"]){
      const state=structuredClone(repo.snapshot());
      state.settings.theme=theme;state.settings.trackReadingLog=true;
      state.books=[
        {...state.books[0],id:"log-first",title:"First Reading",author:"First Author",status:"Reading",format:"Paperback"},
        {id:"log-second",title:"A Very Long Audiobook Title That Must Be Visible In The Book Selector",author:"Second Author",status:"Reading",format:"Audiobook",durationMinutes:240,listeningMinutes:0,listeningPercent:0,owned:true,readings:[]}
      ];
      let saved;
      const fixture={snapshot:()=>structuredClone(state),readingSession:(options,onSaved)=>({...options,books:state.books,save:async(day,answer,book,updated)=>{saved={day,answer,id:book.id,updated};onSaved(state)}})};
      await act(async()=>{ui=renderer.create(React.createElement(Reader,{repo:fixture,account:u,plan:{plan:"lifetime"}}))});
      await tap("Goals");await tap("Log Reading");
      assert.equal(ui.root.findAllByProps({testID:"secondary-page-header"}).length,0);
      assert.equal(ui.root.findAllByType("Text").filter(n=>n.children.join("")==="Daily Reading Log").length,1);
      assert.equal(ui.root.findAllByType("Picker").length,0);
      const selector=()=>ui.root.findByProps({testID:"reading-book-selector"});
      assert.equal(selector().props.accessibilityValue.text,"First Reading");
      assert(button("2 Books Currently Reading")&&button("Also Reading")&&button("✓ Selected for this log"));
      const other=()=>ui.root.findAllByProps({testID:"reading-other-book"});
      assert.equal(other().length,1);
      assert(other()[0].findAllByType("Text").some(n=>n.children.join("")===state.books[1].title&&n.props.style.color===colors(state.settings).ink));
      await pressLabel("Select reading book: "+state.books[1].title);
      assert.equal(selector().props.accessibilityValue.text,state.books[1].title);
      assert(button("2 of 2"));
      assert(other()[0].findAllByType("Text").some(n=>n.children.join("")===state.books[0].title));
      await pressLabel("Select reading book: "+state.books[0].title);
      assert.equal(selector().props.accessibilityValue.text,state.books[0].title);
      await pressLabel("Currently reading");
      const options=ui.root.findAllByProps({testID:"reading-book-option"});
      assert.equal(options.length,2);
      const label=options[1].findAllByType("Text").find(n=>n.children.join("")===state.books[1].title&&n.props.style.color===colors(state.settings).ink);
      assert(label);assert.equal(label.props.numberOfLines,undefined);
      assert.equal(options[0].props.accessibilityState.checked,true);
      await pressLabel("Dismiss popup");assert.equal(selector().props.accessibilityValue.text,"First Reading");
      await pressLabel("Currently reading");
      await pressLabel(state.books[1].title);
      assert.equal(selector().props.accessibilityValue.text,state.books[1].title);
      assert.equal(ui.root.findAllByProps({testID:"reading-book-option"}).length,0);
      const answers=ui.root.findByProps({testID:"reading-answer-buttons"});
      assert(answers.findAllByType("Text").some(n=>n.children.join("")==="Yes"));
      assert(answers.findAllByType("Text").some(n=>n.children.join("")==="No"));
      assert(button("Did you read today?"));
      await tap("Yes");
      assert(ui.root.findAllByType("TextInput").some(x=>x.props.accessibilityLabel==="Percentage (%)"));
      assert(ui.root.findAllByType("TextInput").some(x=>x.props.accessibilityLabel==="Hours"));
      assert(ui.root.findAllByType("TextInput").some(x=>x.props.accessibilityLabel==="Minutes"));
      await act(async()=>ui.root.findAllByType("TextInput").find(x=>x.props.accessibilityLabel==="Percentage (%)").props.onChangeText("50"));
      pinned("Still Reading","Finished","Did Not Finish");
      await tap("Still Reading");assert.equal(saved.id,"log-second");assert.equal(saved.updated.listeningPercent,50);
      await act(async()=>ui.unmount());ui=originalUI;
    }
    console.log("PASS 060 Daily Reading Log visible multiple-book count, inline alternate-book selection, theme-aware popup, long title, selected audiobook progress, answer buttons above selected book, and pinned completion actions in light/dark themes");
  }

  {
    const {rollingMonths,targets,markReached,changeTarget,bookSnapshotsDiffer}=load("milestones.js");
    const largeBooks=Array.from({length:991},(_,i)=>({id:String(i),cover:"data:image/jpeg;base64,"+"a".repeat(2048),notes:"original"}));
    const copy=structuredClone(largeBooks);
    assert.equal(bookSnapshotsDiffer(copy,largeBooks),false);
    copy[990]={...copy[990],cover:"https://covers.openlibrary.org/b/id/123-L.jpg?default=false"};
    assert.equal(bookSnapshotsDiffer(copy,largeBooks),true);
    assert.equal(bookSnapshotsDiffer(largeBooks.slice(0,-1),largeBooks),true);
    assert.equal(bookSnapshotsDiffer([largeBooks[1],largeBooks[0]],largeBooks.slice(0,2)),true);
    const d={books:[{owned:true,format:"Paperback",id:"x",readings:[{finished:"2025-12-01"},{finished:"2026-01-01"},{finished:"2026-12-02"},{finished:"2027-01-02"}]}],settings:{ownershipGoal:2}};
    assert.deepEqual(rollingMonths(d,"2027-01-05"),{start:1,bins:[0,0,0,0,0,0,0,0,0,0,1,1]});
    changeTarget(d,null,4);assert.deepEqual(targets(d.settings),[2,4]);
    const before=structuredClone(d);
    d.books.push({owned:true,format:"Hardcover"});
    markReached(d,before,"2026-12-14");d.books.pop();
    markReached(d,null,"2026-12-15");assert.equal(d.settings.milestoneDates[2],"2026-12-14");
    assert.throws(()=>changeTarget(d,null,4));
    const {loanCover}=load("Connected.jsx");
    d.books[0].cover="https://covers.openlibrary.org/test.jpg";
    assert.equal(loanCover({bookId:"x"},"lending",d).cover,d.books[0].cover);
    assert.equal(loanCover({bookId:"x"},"borrowing",d).cover,undefined);
    assert.equal(loanCover({bookId:"b",connectionId:"c"},"borrowing",d,{loanCover:(c,id)=>c==="c"&&id==="b"?d.books[0]:null}).cover,d.books[0].cover);
    const {groups}=load("organize.js");
    d.settings.virtualShelves=["A","B"];d.settings.shelfDisplayOrder=["B","A"];
    assert.deepEqual(groups(d,"shelves").map(x=>x.name),["B","A"]);
    console.log("PASS rolling year boundary, retained milestones, scoped loan covers and shelf order");
    let backKey;
    const originalBack=stub.BackHandler.addEventListener;
    stub.BackHandler.addEventListener=(_,f)=>{backKey=f;return {remove(){}}};
    const fixture=repo.snapshot();fixture.settings.trackReadingLog=false;fixture.settings.hideRecommendations=true;
    let localFixture=fixture,signoutCalls=0;
    const scrollCommands=[];
    let preferenceSaves=0;
    const restoreRepo={snapshot:()=>localFixture,edit:async(_,change)=>{const next=structuredClone(localFixture);change(next);next.revision=(next.revision||0)+1;localFixture=next;preferenceSaves++;return next}};
    await act(async()=>{ui=renderer.create(React.createElement(Reader,{repo:restoreRepo,account:{...u,providerData:[{providerId:"password"},{providerId:"google.com"}]},plan:{plan:"lifetime"},logout:async()=>{signoutCalls++;if(signoutCalls===1)throw Error("fixture failure")}}),{createNodeMock:el=>el.type==="List"?{scrollToOffset:cmd=>scrollCommands.push({y:cmd.offset,animated:cmd.animated})}:el.props.testID==="page-scroll"?{scrollTo:cmd=>scrollCommands.push(cmd)}:null})});
    const bodyScroll=()=>ui.root.findAllByType("ScrollView").find(n=>n.props.testID==="page-scroll")||ui.root.findAllByType("List").find(n=>typeof n.props.onScroll==="function");
    const scrollEvent=y=>({nativeEvent:{contentOffset:{x:0,y}}});
    const simulateLayout=async (height,initialZero=false)=>{const n=bodyScroll();assert(n);await act(async()=>{
      n.props.onLayout({nativeEvent:{layout:{width:390,height:300}}});
      n.props.onContentSizeChange(390,height);
      if(initialZero)n.props.onScroll(scrollEvent(0));
    })};
    await tap("Manage");
    assert(button("PROFILE & MEMBERSHIP")||button("Profile & Membership"));
    const menuTitles=()=>ui.root.findAllByProps({testID:"manage-menu-row"}).map(n=>n.props.accessibilityLabel);
    const expectedManageOrder=["Profile & Membership","Appearance & Layout","Notifications","Catalog Health","Duplicates","Collection Insights","Library Organization","Insurance Center","Sharing & Invitations","Backup & Data","Offline Drafts","Feedback & Support","Getting Started","About"];
    assert.deepEqual(menuTitles().slice(1),expectedManageOrder);assert(!button("Admin Panel"),"Owner uses private web console, not reader app");
    assert(ui.root.findAllByType("View").filter(v=>v.props.style?.paddingVertical===5&&v.props.style?.padding===12).length>=6,"Manage cards use reduced vertical padding without reducing horizontal margins");
    await tap("Getting Started");assert(button("Your First Chapters")&&(button("○ Add Your First Book")||button("✓ Add Your First Book")));await tap("‹ Back");
    await tap("Library Organization");await tap("Upcoming Releases");assert(button("Wishlist Release Reminders"));
    const prefSwitch=label=>ui.root.findAllByType("Switch").find(n=>n.props.accessibilityLabel===label);
    const initialSaves=preferenceSaves;
    await act(async()=>{prefSwitch("Show upcoming releases on Home").props.onValueChange(true)});
    assert.equal(localFixture.settings.wishlistReleaseReminders,true);assert.equal(preferenceSaves,initialSaves+1);
    await act(async()=>{prefSwitch("Show upcoming releases on Home").props.onValueChange(true)});
    assert.equal(preferenceSaves,initialSaves+1,"unchanged reminder preference does not save");
    await tap("‹ Back");await tap("‹ Back");
    await tap("Goals");await tap("Reading Recap");assert(button("Share Recap"));await tap("‹ Back");
    await tap("Reading Challenges");assert(button("Different Genres")&&button("Different Authors"));
    const challengeSaves=preferenceSaves;
    await act(async()=>prefSwitch("Different Genres").props.onValueChange(true));
    await act(async()=>prefSwitch("Different Authors").props.onValueChange(true));
    assert.equal(preferenceSaves,challengeSaves,"challenge adjustments remain local drafts until saved");
    await tap("Save Challenges");assert.equal(preferenceSaves,challengeSaves+1);
    assert(Object.values(localFixture.settings.readingChallengeTargets).some(v=>v.Genres===5&&v.Authors===5));
    await tap("‹ Back");await tap("Manage");
    console.log("PASS synced reminder preferences skip unchanged saves and multiple challenge selections share one save");
    await tap("Catalog Health");assert(button("Catalog Health")&&button("Collection Score")&&button("Book Covers"));assert(!button("Field Review & Book Covers")&&!button("Duplicates"));
    await tap("‹ Back");assert(button("Catalog Health")&&button("Duplicates"));
    await tap("Duplicates");assert(button("Duplicates")&&ui.root.findAllByType("Text").some(n=>n.children.join("").includes("Needs Review")));assert(!button("Collection Score"));
    await tap("‹ Back");
    const profileMenuRow=ui.root.findAllByProps({testID:"manage-menu-row"})[0];
    const manageBadge=profileMenuRow.findByProps({testID:"manage-membership-accessory"});
    assert(manageBadge.findByProps({testID:"membership-badge"}).props.accessibilityLabel.startsWith("Diamond · "));
    assert.equal(manageBadge.props.style.flexShrink,0);
    assert.equal(manageBadge.props.style.width,56);
    assert.equal(manageBadge.props.style.marginRight,7);
    assert.equal(manageBadge.props.style.alignItems,"center");
    const chevron=profileMenuRow.findByProps({testID:"manage-row-chevron"});
    assert.equal(chevron.props.style.width,16);
    assert.equal(chevron.props.style.flexShrink,0);
    // Shared row gap (7) + accessory right margin (7) + half of each column.
    assert.equal(manageBadge.props.style.width/2+manageBadge.props.style.marginRight+7+chevron.props.style.width/2,50);
    assert.equal(ui.root.findAllByProps({testID:"membership-badge"}).length,1);
    console.log("PASS Manage membership badge is inside profile row beside chevron");
    assert(!button("Icons & Badges")&&!button("Collection Health"));
    await tap("Check for Updates");assert(button("Application Updates"));await tap("Close");
    await simulateLayout(2100);await act(async()=>bodyScroll().props.onScroll(scrollEvent(650)));
    await tap("Profile & Membership");assert(button("My Profile")&&button("Cloud Account"));
    await act(async()=>{backKey()});assert(button("Profile & Membership"));
    scrollCommands.length=0;await simulateLayout(500,true);await simulateLayout(2100);
    assert(scrollCommands.some(c=>c.y===650&&c.animated===false),"restore previous scroll after content loads");
    await act(async()=>bodyScroll().props.onScroll(scrollEvent(650)));
    await tap("Profile & Membership");await enter("First Name","Scroll Test");await tap("Save");
    assert(button("Profile & Membership"));scrollCommands.length=0;await simulateLayout(2100,true);
    assert(scrollCommands.some(c=>c.y===650&&c.animated===false),"save returns to exact prior scroll");
    await tap("Profile & Membership");
    console.log("PASS grouped Manage root, direct update check and return to prior scroll on back and save");
    assert(!button("Private Library Copy")&&!button("Appearance & Themes"));
    await pressLabel("Subscription details");assert(ui.root.findAllByType("Text").some(n=>n.children.join("").includes("Unlimited book storage and ISBN scans")));await pressLabel("Dismiss subscription details");
    assert(button("Book Recommendation Language")&&button("English"));
    const diamond=ui.root.findAllByType("View").find(x=>x.props.accessibilityLabel?.startsWith("Diamond · "));assert(diamond&&diamond.findAllByType("Svg").length===1);
    for(const label of ["Sign Out","Disconnect Email","Disconnect Google","Connect Apple"]){
      const control=ui.root.findAllByType("Pressable").find(p=>p.props.accessibilityLabel===label);
      assert(control,label);assert.equal(control.props.style.width,92);assert.equal(control.props.style.height,26);assert.equal(control.props.style.borderRadius,13);
    }
    await pressLabel("Sign Out");assert.equal(signoutCalls,0);await pressLabel("Cancel Sign Out");assert.equal(signoutCalls,0);
    await pressLabel("Sign Out");await pressLabel("Confirm Sign Out");assert.equal(signoutCalls,1);assert(button("Unable to sign out. Please try again."));
    await pressLabel("Confirm Sign Out");assert.equal(signoutCalls,2);assert(!button("Unable to sign out. Please try again."));
    console.log("PASS cross-platform sign-out confirmation, cancellation, rejected sign-out and retry");
    await act(async()=>{backKey()});assert(button("Profile & Membership"));
    await simulateLayout(2100);await act(async()=>bodyScroll().props.onScroll(scrollEvent(650)));
    scrollCommands.length=0;await tap("Manage");
    assert(scrollCommands.some(c=>c.y===0&&c.animated===false),"active Manage tab must scroll its existing page to top");
    await act(async()=>bodyScroll().props.onScroll(scrollEvent(0)));
    await tap("Goals");await simulateLayout(2100);
    await act(async()=>bodyScroll().props.onScroll(scrollEvent(440)));
    scrollCommands.length=0;await tap("Goals");
    assert(scrollCommands.some(c=>c.y===0&&c.animated===false),"active Goals tab must scroll its existing page to top");
    await act(async()=>ui.unmount());stub.BackHandler.addEventListener=originalBack;ui=originalUI;
    await act(async()=>{ui=renderer.create(React.createElement(Reader,{repo:{snapshot:()=>fixture},account:{...u,uid:"ordinary-member",email:"member@example.invalid"},plan:{plan:"lifetime"}}))});
    await tap("Manage");assert(button("Profile & Membership")&&!button("Admin Panel"));
    assert.deepEqual(menuTitles().slice(1),expectedManageOrder);
    await tap("Notifications");assert(button("Notifications")&&!button("Application Updates"));
    await tap("Manage");assert(button("Profile & Membership"));
    await tap("Home");await tap("Manage");assert(button("Profile & Membership"));
    await act(async()=>ui.unmount());ui=originalUI;
    // A returning owner can tap immediately before sync; protected screens
    // mount only a safe responsive shell until the access fence succeeds.
    let earlyWrites=0;
    const cachedRepo={snapshot:()=>fixture,edit:async()=>{earlyWrites++;throw Error("No pending writes");}};
    const props={repo:cachedRepo,account:u,plan:{plan:"lifetime"},startupPending:true,startupSnapshot:fixture};
    await act(async()=>{ui=renderer.create(React.createElement(Reader,props))});
    await tap("Manage");assert(button("Profile & Membership")&&!button("Application Updates"));
    await tap("Sharing & Invitations");assert(button("Checking account access. Your personal library is available while this finishes."));
    await tap("Library");assert(!button("Checking account access. Your personal library is available while this finishes."));
    await tap("Add");assert(button("Checking account access. Your personal library is available while this finishes.")&&!button("Manual Entry"));
    await act(async()=>ui.update(React.createElement(Reader,{...props,startupPending:false})));
    assert(button("Manual Entry")&&!button("Checking account access. Your personal library is available while this finishes."));
    assert.equal(earlyWrites,0);
    await act(async()=>ui.unmount());ui=originalUI;
    console.log("PASS immediate cached tab navigation, protected route placeholders and verified screen activation without pending writes");
    console.log("PASS no Admin Panel for either owner or standard member, grouped Management and root tab reselection");

  }
  {
    const originalUI=ui, originalFetch=global.fetch, state=repo.snapshot();
    state.settings.hideRecommendations=true;state.settings.trackReadingLog=false;state.adminDraft={};
    const local={snapshot:()=>structuredClone(state),edit:async(rev,change)=>{assert.equal(rev,state.revision);change(state);state.revision++;return structuredClone(state)}};
    const requests=[];
    global.fetch=async(url,options)=>{
      assert.equal(options.method,"POST");
      const q=JSON.parse(options.body).data;requests.push({url,action:q.action,after:q.after});
      assert(["members","list","getFeatureAvailability"].includes(q.action),"Admin must not send writes");
      const result=url.endsWith("/ttcCatalogReview")?{verified:2,items:[{id:"catalog-1",record:{title:"Catalog Fixture",isbn:"9781234567890"},count:2,conflicting:true}]}:
        q.action==="members"?{members:[{uid:q.after?"member-2":"member-1",email:q.after?"next@example.invalid":"member@example.invalid",enabled:true,subscription:{plan:"monthly"},bookCount:42}],next:q.after?"":"page-2"}:
        q.action==="getFeatureAvailability"?{flags:{emailPassword:true,google:false}}:
        {mode:"approval",requests:[{email:"tester@example.invalid",status:"pending"}],roster:[{email:"approved@example.invalid",status:"claimed"}],entries:[{email:"invited@example.invalid",status:"accepted",platforms:["android"],emailStatus:"sent"}]};
      return {ok:true,json:async()=>({result})};
    };
    try{
      const {DraftAdminFixture}=load("adminFixture.jsx");
      const switchAdmin=async section=>{if(ui!==originalUI)await act(async()=>ui.unmount());await act(async()=>{ui=renderer.create(React.createElement(DraftAdminFixture,{section,account:u,repo:local}));});};
      await switchAdmin("App Access");
      assert(button("Accounts")&&button("member@example.invalid")&&button("Approved · 42 Books"));
      assert(!button("Private review. Decisions are local drafts.")&&button("Draft Changes Only · No Changes Sent"));
      assert.equal(ui.root.findAllByProps({testID:"admin-segment"}).length,0);
      const savedBadge=ui.root.findByProps({testID:"membership-badge"});
      assert.equal(savedBadge.props.accessibilityLabel,"Silver · Monthly");
      await pressLabel("Membership for member@example.invalid");
      const segments=ui.root.findAllByProps({testID:"admin-segment"});
      assert.equal(segments.length,4);assert(segments.every(n=>n.props.style.minHeight<=32));
      assert(segments.find(n=>n.props.accessibilityLabel==="Monthly · member@example.invalid").props.accessibilityState.selected);
      const before=requests.length;await pressLabel("Lifetime · member@example.invalid");assert.equal(state.adminDraft["member-1"],"Lifetime");assert.equal(requests.length,before);
      assert(button("Draft: Lifetime"));
      assert.equal(ui.root.findByProps({testID:"membership-badge"}).props.accessibilityLabel,"Silver · Monthly");
      await pressLabel("Membership for member@example.invalid");
      assert(ui.root.findAllByProps({testID:"admin-segment"}).find(n=>n.props.accessibilityLabel==="Lifetime · member@example.invalid").props.accessibilityState.selected);
      await pressLabel("Dismiss popup");
      await tap("Next Page");assert(button("next@example.invalid"));await tap("First Page");assert(button("member@example.invalid"));
      await switchAdmin("Tester Approvals");assert(button("tester@example.invalid")&&button("approved@example.invalid"));
      await pressLabel("Approve · tester@example.invalid");assert.equal(state.adminDraft["tester@example.invalid"],"Approve");
      await switchAdmin("Invitation History");assert(button("invited@example.invalid")&&button("Accepted · Android · Email: Sent"));assert.equal(ui.root.findAllByProps({testID:"admin-segment"}).length,0);
      await switchAdmin("Registration Settings");assert(button("Current: Approval"));await pressLabel("Invite · Registration Mode");assert.equal(state.adminDraft.mode,"invite");
      await switchAdmin("Feature Availability");assert(button("Email / Password"));await pressLabel("Google");assert.equal(state.adminDraft.google,true);
      await switchAdmin("TTC Catalog");assert(button("Catalog Fixture")&&button("9781234567890 · Conflicting Edition"));
      await pressLabel("Verify · Catalog Fixture");assert.equal(state.adminDraft["catalog-1"],"Verify");
      await pressLabel("Refresh Admin Data");assert(button("Catalog Fixture"));
      await switchAdmin("App Access");assert(button("Accounts"));
      const {readAdmin}=load("Admin.jsx");const beforeUnauthorized=requests.length;
      await assert.rejects(readAdmin({uid:"other",email:u.email,emailVerified:true,getIdToken:async()=>{throw Error("unexpected token")}},"App Access"),/Owner access required/);
      assert.equal(requests.length,beforeUnauthorized);
      console.log("PASS private draft Admin fixture, six sections, actual status, segmented plan/approval/catalog drafts, registration, rocker, paging, refresh and no remote writes");
    }finally{await act(async()=>ui.unmount());ui=originalUI;global.fetch=originalFetch;}
  }
  {
    // Exercise live-screen decisions with fake transport only; review build
    // must never reach a production write, even for a valid owner fixture.
    const prior=ui, {AdminFixture,writeAdmin}=load("adminFixture.jsx"),calls=[];
    const levels=Object.fromEntries(["free","betaTester","monthly","annual","founding","lifetime","sandbox","unverified"].map(k=>[k,{paid:0,complimentary:0,review:0,free:0}]));
    levels.founding.paid=1;levels.lifetime.complimentary=2;levels.betaTester.complimentary=3;levels.free.free=26;
    const membershipMembers=[{uid:"founding-1",email:"founding@example.invalid",level:"founding",funding:"paid"},
      ...Array.from({length:2},(_,i)=>({uid:"life-"+i,email:"life-"+i+"@example.invalid",level:"lifetime",funding:"complimentary"})),
      ...Array.from({length:3},(_,i)=>({uid:"beta-"+i,email:"beta-"+i+"@example.invalid",level:"betaTester",funding:"complimentary"})),
      ...Array.from({length:26},(_,i)=>({uid:"free-"+i,email:"free-"+String(i).padStart(2,"0")+"@example.invalid",level:"free",funding:"free"}))];
    const dataBySection={
      "Memberships":{levels,foundingSold:4,asOf:Date.now(),membershipMembersVersion:1,membershipMembers},
      "Registration Settings":{mode:"invite"},
      "Tester Approvals":{mode:"invite",testerInviteDeduplicationVersion:1,requests:[{uid:"pending-1",email:"pending@example.invalid"}],roster:[{email:"roster@example.invalid",status:"approved"}]},
      "App Access":{members:[{uid:"member-1",email:"member@example.invalid",enabled:true,subscription:{plan:"monthly",revision:"a".repeat(64)}}]},
      "Invitation History":{entries:[{email:"invite@example.invalid",status:"pending",platforms:["android"]}]},
      "Feature Availability":{revision:4,flags:{emailPassword:true,google:true,apple:true,facebook:false,replacementLookup:false}},
      "TTC Catalog":{verified:1,items:[{id:"b".repeat(64),record:{title:"Fake Catalog",author:"Example Author",isbn:"9781234567890"}}]}
    };
    const read=async(_a,section)=>structuredClone(dataBySection[section]);
    const send=async(_a,action,values)=>{calls.push({action,values});if(action==="mode")dataBySection["Registration Settings"].mode=values.mode;return {status:action==="approveTesterEmailOnce"?"approved":"fixture"}};
    async function mountAdmin(section,account=u){
      if(ui!==prior)await act(async()=>ui.unmount());
      await act(async()=>{ui=renderer.create(React.createElement(AdminFixture,{section,account,read,send}));});
    }
    try{
      await assert.rejects(writeAdmin(u,"mode",{mode:"open",previous:"invite"}),/Live owner access required/);
      await mountAdmin("Memberships");
      assert(button("Paid · 1")&&button("Complimentary · 5")&&button("4 of 500 issued · 496 remaining"));
      await pressLabel("Show members: All Paid · 1");assert(button("founding@example.invalid")&&!button("beta-0@example.invalid"));await tap("Close");
      await pressLabel("Show members: Beta Tester — Complimentary · 3");assert(button("beta-0@example.invalid")&&button("beta-2@example.invalid")&&!button("life-0@example.invalid"));await tap("Close");
      await pressLabel("Show members: Free · 26");assert(button("free-00@example.invalid")&&button("free-24@example.invalid")&&!button("free-25@example.invalid"));await tap("Next");assert(button("free-25@example.invalid")&&!button("free-00@example.invalid"));await tap("Previous");assert(button("free-00@example.invalid"));await tap("Close");
      await pressLabel("Show members: Annual · 0");assert(button("No members in this group."));await tap("Close");
      assert.equal(calls.length,0);
      console.log("PASS membership report drilldowns reconcile paid, complimentary, empty and 26-member paginated groups without writes.");
      assert.equal(calls.length,0);
      await mountAdmin("Registration Settings");
      assert(button("Current: Invite")&&button("Refresh")&&!button("Approval"));
      const control=ui.root.findAllByProps({testID:"admin-segment"}).find(x=>x.props.accessibilityLabel==="Invite · Registration Mode");
      assert(control.props.accessibilityState.selected);
      await pressLabel("Closed · Registration Mode");assert.equal(calls.length,0);
      await tap("Apply");assert.equal(calls.length,0);await pressLabel("Cancel Admin Change");assert.equal(calls.length,0);
      await tap("Apply");await tap("Confirm");assert.deepEqual(calls.pop(),{action:"mode",values:{mode:"closed",previous:"invite"}});
      assert(button("Current: Closed"));
      await mountAdmin("Tester Approvals");
      await enter("Tester Email Addresses","new@example.invalid, NEW@example.invalid, roster@example.invalid, next@example.invalid");await pressLabel("Review Tester Email Approvals");assert.equal(calls.length,0);await tap("Confirm");
      assert.deepEqual(calls.splice(0),[{action:"approveTesterEmailOnce",values:{email:"new@example.invalid"}},{action:"approveTesterEmailOnce",values:{email:"next@example.invalid"}}]);
      assert(button("2 Approved · 1 Skipped · 0 Unconfirmed"));
      await pressLabel("Approve · pending@example.invalid");await tap("Confirm");assert.deepEqual(calls.pop(),{action:"approve",values:{uid:"pending-1",email:"pending@example.invalid"}});
      await mountAdmin("App Access");await tap("Edit Membership");await pressLabel("Lifetime · member@example.invalid");assert.equal(calls.length,0);await tap("Confirm");
      assert.deepEqual(calls.pop(),{action:"setMemberPlan",values:{uid:"member-1",email:"member@example.invalid",plan:"lifetime",revision:"a".repeat(64)}});
      await mountAdmin("Invitation History");await tap("Revoke Invitation");await tap("Confirm");assert.deepEqual(calls.pop(),{action:"revoke",values:{email:"invite@example.invalid"}});
      await mountAdmin("Feature Availability");await pressLabel("Google");await tap("Apply");await tap("Confirm");
      assert.deepEqual(calls.pop(),{action:"setFeatureAvailability",values:{flags:{emailPassword:true,google:false,apple:true,facebook:false,replacementLookup:false},expectedRevision:4}});
      await mountAdmin("TTC Catalog");await pressLabel("Verify · Fake Catalog");await tap("Confirm");assert.deepEqual(calls.pop(),{action:"verify",values:{id:"b".repeat(64)}});
      await mountAdmin("Registration Settings",{...u,uid:"ordinary-member",email:"member@example.invalid"});assert(!button("Live Owner Controls")&&calls.length===0);
      console.log("PASS live owner Admin confirmations, registration, roster, approvals, membership, invitations, feature flags and catalog; review mode cannot write");
    }finally{if(ui!==prior)await act(async()=>ui.unmount());ui=prior;}
  }
  {
    const rules=load("contributorRules.js");
    const before=global.fetch,previous=stub.AppState.currentState;
    const grant={id:"d".repeat(64),role:"contributor",direction:"incoming",status:"accepted",collections:["owned"],libraryName:"Shared Room"};
    const book={title:"A Shared Volume",author:"Author",owned:true,sharedRecordId:"public",sharedBookId:"b-1",sharedRevision:"v1",notes:"private notes",price:50,signed:true,format:"Paperback",pages:245};
    const state=repo.snapshot();
    state.books=[];state.settings.hideRecommendations=true;state.settings.trackReadingLog=false;
    const local={snapshot:()=>structuredClone(state),edit:async(rev,change)=>{assert.equal(rev,state.revision);change(state);state.revision++;return structuredClone(state)}};
    const calls=[];
    stub.AppState.currentState="active";
    global.fetch=async(url,options)=>{
      const req=JSON.parse(options.body).data;
      calls.push(req.action);
      assert(["list","view"].includes(req.action));
      assert(!options.body.includes("New Pub"));
      return okJSON({result:req.action==="list"?{connections:[grant]}:{collections:["owned"],books:[book]}});
    };
    const signal=new AbortController().signal;
    const ref=rules.reference(book,grant);
    assert.equal(rules.reference(book,{...grant,role:"viewer"}),null);
    assert.deepEqual(rules.changesFor(book,{pages:"300",notes:"forbidden",rating:2,isbn:"not allowed",durationMinutes:40}),{pages:300});
    assert.throws(()=>rules.changesFor(book,{pages:-1}));
    assert.throws(()=>rules.changesFor(book,{title:"  "}));
    assert.deepEqual(rules.changesFor({...book,format:"Audiobook"},{durationMinutes:45,pages:200}),{durationMinutes:45});
    const clean=await rules.readContribution(u,state,ref,signal);
    assert(!clean.notes&&!clean.price&&!clean.owned);
    await act(async()=>{ui=renderer.create(React.createElement(Reader,{repo:local,account:u,plan:{plan:"lifetime"}}))});
    await tap("Library");await pressLabel("Library Source");await tap("All Libraries");
    await tap("A Shared Volume");
    assert(button("Book Details")&&!button("Edit")&&!button("private notes"));
    await tap("‹ Back");
    console.log("PASS shared book details read-only and return to Library");
    await tap("Edit Shared Book Details");
    const field=name=>ui.root.findAllByType("TextInput").find(x=>x.props.accessibilityLabel===name);
    assert(!field("Notes")&&!field("ISBN")&&!field("Replacement Value"));
    assert.equal(field("Page Count").props.value,"245");
    await act(async()=>field("Publisher").props.onChangeText("New Pub"));
    await tap("Save Shared Details");
    assert.deepEqual(rules.localChanges(state,ref),{publisher:"New Pub"});
    assert(button("Publisher · New Pub"));
    assert(!JSON.stringify(state.contributorDrafts).includes("private notes"));
    assert.equal(state.books.length,0);
    await tap("Edit Shared Book Details");
    assert.equal(field("Publisher").props.value,"New Pub");
    await tap("Restore Owner Values");await tap("Save Shared Details");
    assert.deepEqual(rules.localChanges(state,ref),{});
    book.sharedRevision="v2";
    await assert.rejects(rules.readContribution(u,state,ref,signal),/changed/);
    grant.role="viewer";
    await assert.rejects(rules.readContribution(u,state,ref,signal),/access changed/);
    assert(calls.every(x=>x==="list"||x==="view"));
    await act(async()=>ui.unmount());ui=originalUI;stub.AppState.currentState=previous;global.fetch=before;
    console.log("PASS contributor form, permission and revision checks, audio and page validation, local corrections, restore and zero remote edits");
  }
  {
    const {localSuggestions,catalogSuggestions}=load("LibrarySuggest.jsx");
    const rows=[{title:"North Wind",author:"Frank, Nora Bell"},{title:"To the North",author:"Frank"}];
    const other={title:"Noble House",sourceId:"other"};
    const found=localSuggestions("no",rows,[...rows,other]);
    assert.deepEqual(found.rows.map(x=>x.label),["Nora Bell","Noble House","North Wind","To the North"]);
    assert.equal(found.rows[1].inScope,false);
    assert.equal(found.rows[1].source,"other");
    assert.equal(localSuggestions("n",rows,rows).rows.length,0);
    assert.deepEqual(catalogSuggestions([{title:"north wind"},{title:"Northern Tales"},{title:"Northern Tales"}],found.titles).map(b=>b.label),["Northern Tales"]);
    const beforeFetch=global.fetch,beforeState=stub.AppState.currentState;
    const fixture=repo.snapshot();
    // The search fixture has no reading-session adapter. Keep the unrelated
    // 8pm prompt disabled regardless of the test runner's local clock.
    fixture.settings.trackReadingLog=false;
    fixture.settings.hideRecommendations=true;
    fixture.books=rows.map((b,i)=>({...b,id:String(i)}));
    const testRepo={snapshot:()=>structuredClone(fixture)};
    const requests=[];
    let resolveOld;
    stub.AppState.currentState="active";
    global.fetch=async(url,opts)=>{
      if(!url.includes("ttcCatalogLookup"))return okJSON({result:{connections:[]},items:[]});
      const q=JSON.parse(opts.body).data;requests.push(q);
      if(requests.length===1)return new Promise(r=>{resolveOld=r});
      return okJSON({result:{books:[{title:"Winter Birds",author:"Nina",isbn:"9780593405741"}]}});
    };
    await act(async()=>{ui=renderer.create(React.createElement(Reader,{repo:testRepo,account:u,plan:{plan:"lifetime"}}))});
    await tap("Library");
    const list=ui.root.findAllByType(stub.FlatList).find(n=>n.props.stickyHeaderIndices);
    assert.deepEqual(list.props.stickyHeaderIndices,[1]);
    assert(list.props.data[0]._ttcPager);
    assert(ui.root.findByProps({testID:"library-pagination"}));
    const searchBox=()=>ui.root.findAllByType("TextInput").find(n=>n.props.accessibilityLabel==="Search books");
    const shortcuts=ui.root.findByProps({testID:"library-shortcuts"}).findAllByType("Pressable");
    assert.equal(shortcuts.length,4);
    for(const item of shortcuts){
      const style=item.props.style({pressed:false});
      assert.equal(style.flex,1);
      assert.equal(style.minHeight,48);
      assert.equal(style.borderRadius,24);
      assert.equal(style.height,undefined);
      const labels=item.findAllByType("Text");
      assert.equal(labels.length,2);
      for(const label of labels){
        assert.equal(label.props.numberOfLines,1);
        assert(!label.props.adjustsFontSizeToFit);
        assert.equal(label.props.style.fontSize,12);
        assert.equal(label.props.style.textAlign,"center");
      }
      assert.equal(labels.map(label=>label.children.join("").trim()).join(" "),item.props.accessibilityLabel);
    }
    const {libraryShortcutLayout}=load("Books.jsx");
    assert.deepEqual(libraryShortcutLayout(320,1),{twoColumns:true,fontSize:13});
    assert.deepEqual(libraryShortcutLayout(390,1),{twoColumns:false,fontSize:12});
    assert.deepEqual(libraryShortcutLayout(430,1),{twoColumns:false,fontSize:13});
    assert.deepEqual(libraryShortcutLayout(390,1.5),{twoColumns:true,fontSize:13});
    console.log("PASS Library four equal compact buttons with two readable lines, no native shrinking and accessibility reflow");
    assert(button("Borrowing & Lending")&&button("Wishlist Matches")&&button("Collection Health"));
    await tap("Collection Health");
    assert(button("Catalog Health") && button("Collection Score"));
    await tap("‹ Back");
    await tap("Bookshelf & Collections");
    assert(button("Virtual Bookshelf"));
    await tap("Custom Collections");assert(button("Custom Collections"));
    await tap("‹ Back");await tap("‹ Back");
    assert(button("Bookshelf & Collections"));
    console.log("PASS Library shortcuts to bookshelf and custom collections and return to Library");
    const writeQuery=async text=>act(async()=>searchBox().props.onChangeText(text));
    const settle=async ms=>act(async()=>{await new Promise(r=>setTimeout(r,ms))});
    await writeQuery("no");assert(button("Nora Bell · Author"));
    await tap("Nora Bell · Author");assert.equal(searchBox().props.value,"Nora Bell");assert.equal(requests.length,0);
    await writeQuery("nor");await settle(360);assert.equal(requests.length,1);
    await writeQuery("win");await settle(360);
    assert(button("Winter Birds · TTC Catalog"));
    await act(async()=>resolveOld(okJSON({result:{books:[{title:"Late Title",isbn:"9780306406157"}]}})));
    assert(!button("Late Title · TTC Catalog"));
    await tap("Winter Birds · TTC Catalog");await settle(60);
    assert(requests.some(q=>q.isbn==="9780593405741"));
    assert(button("Is This Your Book?"));
    await act(async()=>ui.unmount());ui=originalUI;
    global.fetch=beforeFetch;stub.AppState.currentState=beforeState;
    console.log("PASS Library author and title suggestions, catalog debounce, superseded responses and Add Book ISBN handoff");
  }
  {
    const initial=repo.snapshot(),oldAlert=stub.Alert.alert;
    let local=structuredClone(initial),fileText="",prompted,deleted=[],shared=[],operations=[];
    const sample={snapshot:()=>structuredClone(local),
      edit:async(rev,change,scan,operation)=>{assert.equal(rev,local.revision);const next=structuredClone(local);change(next);operations.push(operation);local={...next,revision:rev+1};return structuredClone(local)}};
    const {readDemo,updateSamples}=load("Transfer.jsx");
    const demo={version:1,demo:true,books:[{id:"demo-test",title:"Fictional Book",demo:true}]};
    assert.throws(()=>readDemo(JSON.stringify({...demo,books:[{id:"real",title:"Real Book",demo:true}]})));
    assert.throws(()=>readDemo(JSON.stringify({...demo,books:[demo.books[0],demo.books[0]]})));
    const fixture={books:[{id:"demo-test",title:"Preserved real record"}]};
    updateSamples(fixture,readDemo(JSON.stringify(demo)));assert.equal(fixture.books.length,1);
    updateSamples(fixture,[],true);assert.equal(fixture.books.length,1);
    const oldMocks={};
    for(const k of ["expo-file-system","expo-document-picker","expo-sharing"])oldMocks[k]=mocks[k];
    mocks["expo-file-system"]={Paths:{cache:{uri:"file:///cache"}},File:class{
      constructor(...parts){this.uri=parts.map(x=>x.uri||x).join("/");this.size=fileText.length;this.exists=true;}
      text(){return fileText}create(){}write(value){this.written=value;shared.push({data:value,uri:this.uri})}delete(){deleted.push(this.uri);}
    }};
    mocks["expo-document-picker"]={getDocumentAsync:async()=>({canceled:false,assets:[{uri:"file:///cache/fixture"}]})};
    mocks["expo-sharing"]={shareAsync:async uri=>{assert(uri.startsWith("file:///cache/"));}};
    stub.Alert.alert=(title,body,opts)=>{if(opts)prompted=opts;};
    const {Reader:TestReader}=load("App.jsx");
    await act(async()=>{ui=renderer.create(React.createElement(TestReader,{repo:sample,account:u,plan:{plan:"lifetime"}}))});
    await goManage("Backup & Data");
    assert(button("Import Sample Books")&&button("Delete Library"));
    const transferAction=label=>{let n=button(label);while(n&&!n.props.onPress)n=n.parent;assert(n,label);return n};
    const exportCell=ui.root.findByProps({testID:"transfer-export-csv-cell"}),restoreCell=ui.root.findByProps({testID:"transfer-restore-cell"});
    assert.deepEqual(exportCell.props.style,restoreCell.props.style);
    assert.equal(exportCell.props.style.flex,1);
    assert.equal(exportCell.parent.props.style.gap,restoreCell.parent.props.style.gap);
    const compactStyle=label=>transferAction(label).props.style({pressed:false});
    assert.deepEqual(compactStyle("Export CSV"),compactStyle("Restore Backup"));
    for(const label of ["Export Full Backup","Export CSV","Restore Backup","Import Sample Books","Remove Sample Books (0)","Delete Library"]){
      const style=compactStyle(label);assert.equal(style.minHeight,26);assert.equal(style.borderRadius,13);
    }
    await tap("Export Full Backup");assert.equal(JSON.parse(shared[0].data).books.length,initial.books.length);
    await tap("Export CSV");assert(shared[1].data.includes("Title"));
    await pressLabel("Source App");await tap("Goodreads");
    assert(ui.root.findAllByType("Pressable").some(n=>n.props.accessibilityLabel==="Look Up Missing Covers"));
    await pressLabel("Source App");await tap("Other App / CSV");
    fileText="Title,Author\nUnique Imported Test Book,Test Author";
    assert.equal(compactStyle("Choose File & Preview").minHeight,26);
    await tap("Choose File & Preview");assert(button("Import Preview"));pinned("Confirm Import","Cancel Preview");
    assert.equal(compactStyle("Confirm Import").minHeight,26);assert.equal(compactStyle("Cancel Preview").minHeight,26);
    assert.equal(local.books.length,initial.books.length);
    await tap("Confirm Import");await act(async()=>{await prompted.find(x=>x.text==="Import").onPress()});
    assert(local.books.some(b=>b.title==="Unique Imported Test Book"));assert.equal(operations.at(-1),"import");
    fileText=JSON.stringify(demo);await tap("Import Sample Books");
    await act(async()=>{await prompted.find(x=>x.text==="Import Sample Books").onPress()});
    assert(local.books.some(b=>b.id==="demo-test"&&b.demo));
    await tap("Remove Sample Books (1)");await act(async()=>{await prompted.find(x=>x.text==="Remove Sample Books").onPress()});
    assert(!local.books.some(b=>b.id==="demo-test"));assert(local.books.length===initial.books.length+1);
    // A protected reset must advance all four steps and enforce exact typed confirmation.
    await tap("Delete Library");assert(button("Delete Library · 1 of 4"));
    await tap("Continue");await tap("Backup Confirmed");assert(button("Delete Library · 3 of 4"));
    const continueButton=()=>{let n=button("Continue");while(n&&!n.props.onPress)n=n.parent;return n};
    assert(continueButton().props.disabled);
    await act(async()=>ui.root.findAllByType("TextInput").find(n=>n.props.accessibilityLabel==="Confirmation").props.onChangeText("DELETE LIBRARY"));
    assert(!continueButton().props.disabled);await tap("Continue");assert(button("Delete Library · 4 of 4"));
    assert(local.books.length>0);
    const modal=ui.root.findAllByType("Modal").at(-1);
    let confirm=modal.findAllByType("Text").find(n=>n.children.join("")==="Delete Library");
    while(!confirm.props.onPress)confirm=confirm.parent;
    await act(async()=>await confirm.props.onPress());
    assert.equal(local.books.length,0);assert.equal(operations.at(-1),"replace");
    fileText=shared[0].data;
    load("backup.js").readBackup(fileText);
    await tap("Restore Backup");assert.equal(local.books.length,0);
    await act(async()=>{await prompted.find(x=>x.text==="Restore Backup").onPress()});
    assert.equal(local.books.length,initial.books.length);assert.equal(operations.at(-1),"replace");
    assert(deleted.includes("file:///cache/fixture"));
    await act(async()=>ui.unmount());ui=originalUI;
    for(const [k,v] of Object.entries(oldMocks)){if(v)mocks[k]=v;else delete mocks[k];}
    stub.Alert.alert=oldAlert;
    console.log("PASS 059 equal Restore/Export CSV cells and compact Backup & Data actions, source selector, pinned import, validated sample import/removal and four-step recoverable library reset");
  }
  {
    const {createFeedbackDelivery}=load("feedbackDelivery.js");
    const initial=repo.snapshot();let local=structuredClone(initial),requests=[],fail=true;
    const sample={snapshot:()=>structuredClone(local),edit:async(rev,change)=>{assert.equal(rev,local.revision);const next=structuredClone(local);change(next);local={...next,revision:rev+1};return structuredClone(local)}};
    const submit=createFeedbackDelivery({getAccount:()=>({...u,emailVerified:true}),platform:"android-dev",callable:async(name,payload)=>{requests.push([name,payload]);if(fail)throw Error("offline");return {data:{status:"sent"}}}});
    await act(async()=>{ui=renderer.create(React.createElement(Reader,{repo:sample,account:u,plan:{plan:"lifetime"},feedbackDelivery:submit}))});
    await goManage("Feedback & Support");
    await pressLabel("Feedback Type");await tap("Feature Request");
    await act(async()=>ui.root.findAllByType("TextInput").find(n=>n.props.accessibilityLabel==="Your Message").props.onChangeText("Mock submission only."));
    pinned("Send Feedback");await tap("Send Feedback");
    assert.equal(local.feedbackDraft,"Mock submission only.");assert.equal(requests.length,1);assert(button("Feedback could not be confirmed. Your message has been kept; try again."));
    fail=false;await tap("Send Feedback");await act(async()=>{});
    assert.equal(requests.length,2);assert.equal(requests[0][1].requestId,requests[1][1].requestId);assert.equal(requests[1][0],"submitFeedback");assert.equal(requests[1][1].platform,"android-dev");
    assert.equal(local.feedbackDraft,undefined);assert(button("Thank you! Your feedback was accepted for email delivery."));
    await act(async()=>ui.unmount());ui=originalUI;
    console.log("PASS 058 feedback delivery adapter, verified payload, draft preservation, stable retry and confirmed receipt using mock only");
  }
  {
    const initial=repo.snapshot(),oldAlert=stub.Alert.alert;
    let prompted,reads=0,recovered=0;
    initial.privateImport={at:Date.now(),books:initial.books.length,readings:0,years:0};
    initial.transferRecovery={at:Date.now(),books:1};
    const sample={snapshot:()=>structuredClone(initial),
      compareCloud:async(revision,signal)=>{assert.equal(revision,initial.revision);assert(!signal.aborted);reads++;return {
        local:{books:2,readings:0,years:0},cloud:{books:1,readings:0,years:0},matched:1,
        changes:[{kind:"Device only",title:"New Local Title"}],years:true,alerts:true,settings:true}},
      edit:async(rev,change,scan,operation)=>{assert.equal(operation,"recover");recovered++;return {...initial,revision:rev+1}}
    };
    stub.Alert.alert=(title,body,opts)=>{if(opts)prompted=opts};
    await act(async()=>{ui=renderer.create(React.createElement(Reader,{repo:sample,account:u,plan:{plan:"lifetime"}}))});
    await tap("Manage");
    assert(!button("Compare With Cloud Library")&&!button("Private Library Copy"));
    assert.equal(reads,0);
    await goManage("Backup & Data");
    await tap("Restore Previous Library");
    assert.equal(recovered,0);
    await act(async()=>{await prompted.find(x=>x.text==="Restore Local Copy").onPress()});
    assert.equal(recovered,1);
    await act(async()=>ui.unmount());
    ui=originalUI;stub.Alert.alert=oldAlert;
    console.log("PASS removed private comparison panel and confirmed transfer recovery through native controls");
  }
  {
    const oldState=stub.AppState.currentState,oldFetch=global.fetch,oldAlert=stub.Alert.alert;
    const oldVibration=stub.Vibration,tones=[],pulses=[];
    const beforeCore=mocks["expo-modules-core"];
    mocks["expo-modules-core"]={requireOptionalNativeModule:name=>name==="TTCScanFeedback"?{play:async ok=>tones.push(ok)}:null};
    stub.Vibration={vibrate:v=>pulses.push(v)};
    const ScanReader=load("App.jsx").Reader;
    const {resolveCodes}=load("../port/camera/feedback.js");
    assert.equal(resolveCodes([{value:"0306406152"}]).isbn,"9780306406157");
    assert.equal(resolveCodes([{value:"0-306-40615-2"}]).isbn,"9780306406157");
    assert.equal(resolveCodes([{value:"ISBN 0306406152"}]).isbn,"");
    assert.equal(resolveCodes([{value:"0306406153"}]).isbn,"");
    assert.equal(resolveCodes([{value:"1111111111111"},{value:"9780306406157"}]).isbn,"9780306406157");
    global.fetch=async(url,opts)=>{
      if(url.includes("libraryProfileConnections"))return {ok:true,json:async()=>({result:{connections:[]}})};
      throw Error("offline");
    };
    let state=structuredClone(data);
    state.settings.trackReadingLog=false;state.settings.hideRecommendations=true;
    state.books=[{id:"original",title:"Test Scan",author:"Writer",format:"Paperback",isbn:"0306406152",owned:true,cover:"https://covers.openlibrary.org/b/isbn/9780306406157-L.jpg",notes:"Original note",rating:4}];
    const localRepo={snapshot:()=>structuredClone(state),edit:async(_,fn)=>{const next=structuredClone(state);fn(next);state=next;return structuredClone(next)}};
    await act(async()=>{ui=renderer.create(React.createElement(ScanReader,{repo:localRepo,account:u,plan:{plan:"lifetime"}}))});
    await tap("Add");
    stub.AppState.currentState="active";
    assert.equal(ui.root.findAllByType("MockCamera").length,1);
    assert.equal(ui.root.findByType("MockCamera").props.torch,"off");
    assert(ui.root.findByType("MockCamera").props.codeScanner.codeTypes.includes("code-39"));
    assert(ui.root.findByType("MockCamera").props.codeScanner.codeTypes.includes("code-128"));
    assert(button("Search Book Databases"));
    for(const kind of ["ASIN","Title","Author"]){
      await tap(kind);
      assert.equal(ui.root.findAllByType("MockCamera").length,0);
      assert(!button("Open Scanner"));
    }
    await tap("ISBN");
    assert(button("Open Scanner"));
    assert.equal(ui.root.findAllByType("MockCamera").length,1);
    await tap("Auto");
    assert.equal(ui.root.findAllByType("MockCamera").length,1);
    console.log("PASS 057 barcode icon and live camera only for Auto and ISBN search modes");
    const cameraEvent=value=>ui.root.findByType("MockCamera").props.codeScanner.onCodeScanned([{value}]);
    const invalid=()=>cameraEvent("1234567890123");
    await act(async()=>{await invalid();await invalid()});
    assert(button("Invalid ISBN · Try Again"));
    assert.deepEqual(tones,[false]);
    let waiting;
    await act(async()=>{waiting=cameraEvent("9780306406157")});
    assert(button("ISBN Scanned: 9780306406157"));
    await tap("Close Scanner");
    await waiting;
    assert(button("Open Scanner")&&!button("Is This Your Book?"));
    await tap("Open Scanner");
    const scan=async()=>{
      await act(async()=>{await cameraEvent("9780306406157")});
      assert(button("Book Already In Your Library"));
      if(state.books.length>1)await pressLabel("Select Copy 1 · Test Scan");
      await tap("Add Another Copy");
      assert(button("Review Scanned Book")&&button("This Is A Boxed Set"));
    };
    await scan();
    assert.deepEqual(tones,[false,true,true]);
    assert.equal(pulses.length,3);
    await tap("Skip");
    assert.equal(state.books.length,1);
    if(rules.SHOPPING_ENABLED){
    const selectedMode=label=>ui.root.findAllByType("Pressable").some(x=>x.props.accessibilityLabel===label&&x.props.accessibilityState.selected);
    assert(selectedMode("Add Book"));
    await act(async()=>{waiting=cameraEvent("9780306406157")});
    await tap("Before You Buy");
    await act(async()=>{await waiting});
    assert(!button("Is This Your Book?")&&!button("Review Scanned Book"));
    assert(selectedMode("Before You Buy")&&button("Scan History")&&!button("Manual Entry"));
    assert.equal(ui.root.findAllByType("MockCamera").length,1);
    const was=global.fetch;let queries=0;
    global.fetch=async()=>{queries++;throw Error("unexpected remote lookup")};
    try{await act(async()=>{await cameraEvent("9780306406157")})}finally{global.fetch=was}
    assert(button("You own this edition")&&!button("Review Scanned Book"));
    assert.equal(state.books.length,1);assert.equal(queries,0);
    await tap("Scan Next Book");
    assert(selectedMode("Before You Buy"));
    await tap("Add Book");
    assert(selectedMode("Add Book")&&button("Manual Entry")&&!button("Scan History"));
    console.log("PASS five-tab shopping selector, one camera, offline check, no automatic save and return to Add");
    }else{
      assert(!button("Before You Buy")&&!button("Scan History")&&button("Manual Entry"));
      assert.equal(ui.root.findAllByType("MockCamera").length,1);
      console.log("PASS normal scanner preserved without shopping mode");
    }
    await scan();
    const toggle=async title=>act(async()=>ui.root.findAllByType("Switch").find(x=>x.props.accessibilityLabel===title).props.onValueChange(true));
    await toggle("I Own This Book");
    await toggle("Signed Copy");
    await toggle("Advance Reader Copy (ARC)");
    let confirmation;
    stub.Alert.alert=(title,message,options)=>{assert.equal(title,"Confirm Book");confirmation={message,options}};
    await tap("Save & Next");
    assert.equal(state.books.length,2);
    assert.equal(confirmation,undefined,"explicit duplicate-copy choice must not trigger a second duplicate prompt");
    const second=state.books[1];
    assert(second.owned&&second.signed&&second.arc&&!second.notes&&second.rating===0&&second.id!=="original");
    await scan();
    await tap("Save & Finish");
    assert(confirmation.message.includes("without an ownership collection"));
    await act(async()=>confirmation.options.find(x=>x.text==="Save").onPress());
    assert(button("Open Scanner")&&!state.books.at(-1).owned);
    assert.equal(state.books.length,3);
    await tap("Open Scanner");
    await scan();
    await toggle("I Own This Book");
    await tap("Full Details");
    assert(button("New Book")&&button("Save & Next"));
    await tap("Collections");
    assert(ui.root.findAllByType("Pressable").some(x=>x.props.accessibilityRole==="switch"&&x.props.accessibilityLabel==="Owned"&&x.props.accessibilityState.checked));
    assert.equal(state.books.length,3);
    await pressLabel("Signed Copy");
    await pressLabel("Signature Type");
    for(const value of ["Personally signed","Personalized inscription","Signed edition","Signed bookplate","Multiple author signatures"])assert(button(value),value);
    await tap("Signed bookplate");
    assert(button("Signed bookplate"));
    await pressLabel("Signature Type");await tap("Choose Signature Type");
    assert(button("Choose Signature Type"));
    await act(async()=>ui.unmount());
    await act(async()=>{ui=renderer.create(React.createElement(ScanReader,{repo:localRepo,account:u,plan:{plan:"lifetime"}}))});
    await tap("Add");await tap("Open Scanner");await scan();await tap("This Is A Boxed Set");
    const input=name=>ui.root.findAllByType("TextInput").find(n=>n.props.accessibilityLabel===name)?.props.value;
    assert.equal(input("Name"),"Test Scan");
    assert.equal(input("Boxed Set ISBN"),"0306406152");
    assert.equal(state.books.length,3);
    await act(async()=>ui.unmount());
    // Exact ISBN-10/13 match must act on the existing wishlist/TBR record
    // before any shared inventory or provider lookup, without duplicating it.
    state.books=[{id:"to-own",title:"Existing TBR",author:"Writer",isbn:"0306406152",format:"Paperback",tbr:true,wishlist:true,owned:false,cover:"https://covers.openlibrary.org/b/isbn/9780306406157-L.jpg",notes:"keep",rating:4,readings:[{started:"2026-12-01"}]}];
    await act(async()=>{ui=renderer.create(React.createElement(ScanReader,{repo:localRepo,account:u,plan:{plan:"lifetime"}}))});
    await tap("Add");await enter("Search","9780306406157");
    let localReads=0;const beforeLocal=global.fetch;
    global.fetch=async()=>{localReads++;throw Error("unexpected remote lookup")};
    try{await tap("Search Book Databases");assert(button("Book Already In Your Library"));assert(button("This book is already in your TBR and Wishlist, but you do not own it."));assert.equal(localReads,0);}
    finally{global.fetch=beforeLocal}
    await tap("Add To Owned");
    assert.equal(state.books.length,1);assert.equal(state.books[0].id,"to-own");
    assert(state.books[0].owned&&state.books[0].tbr&&!state.books[0].wishlist);
    assert.equal(state.books[0].notes,"keep");assert.equal(state.books[0].rating,4);
    assert.deepEqual(state.books[0].readings,[{started:"2026-12-01"}]);
    await act(async()=>ui.unmount());
    ui=originalUI;global.fetch=oldFetch;stub.AppState.currentState=oldState;stub.Vibration=oldVibration;stub.Alert.alert=oldAlert;
    if(beforeCore)mocks["expo-modules-core"]=beforeCore;else delete mocks["expo-modules-core"];
    console.log("PASS scanner feedback, invalid repeat suppression, close during feedback, duplicate confirmation, skip, next, finish, full details and boxed set handoff");
  }
  {
    const {homeCounts}=load("homeStats.js");
    const {palette,contrast,channelHex}=load("palette.js");
    const {colors}=load("ui.jsx");
    const large=Array.from({length:1047},(_,i)=>({id:"s"+i,owned:i%3!==0,borrowed:i%7===0,format:["Hardcover","eBook","Audiobook","Paperback"][i%4],lendable:i%5===0,signed:i%7!==0,firstEdition:i%4===0,arc:i%6===0,tbr:i%10===0,bookClub:i%9===0,wishlist:i%3===0,status:["Reading","Finished","Not started"][i%3],rating:i%6}));
    const settings={virtualShelves:["Main","Main"],seriesSets:[{id:"s",name:"Set",contentsConfirmed:true,members:[{bookId:"s1"},{bookId:"s3"}]},{id:"f",name:"Full",contentsConfirmed:true,members:[{bookId:"s2"}]}]};
    const counts=homeCounts(large,settings);
    for(const k of Object.keys(counts)){
      if(["completeSets","partialSets","missingSetBooks","collections","shelves"].includes(k))continue;
      const f=k==="reading"?{status:"Reading"}:{mode:k};
      assert.equal(counts[k],large.filter(b=>rules.libraryMatches(b,f)).length,k);
    }
    assert.equal(counts.shelves,1);
    assert.deepEqual([counts.completeSets,counts.partialSets,counts.missingSetBooks],[1,1,1]);
    assert.equal(homeCounts([{format:"Audiobook",owned:true,shelf:"Not physical"},{borrowed:true,owned:true,shelf:"Borrowed"}],{}).shelves,0);
    const half={physicalGoalWidth:50,readingGoalWidth:50};
    const rows=[{key:"summary:physical"},{key:"summary:reading"}];
    const {restoreOrder,layoutRows}=load("Layout.jsx");
    assert.deepEqual(layoutRows(restoreOrder(rows.map(r=>r.key),half)).map(r=>r.key),rows.map(r=>r.key));
    const restored=transfers.restore({version:1,books:[],settings:{...half,ownershipGoal:123,goals:{2026:42}}}).settings;
    assert.equal(restored.physicalGoalWidth,100);
    assert.equal(restored.readingGoalWidth,100);
    assert.equal(restored.ownershipGoal,123);
    assert.equal(restored.goals[2026],42);
    const goals={books:[],settings:{}};
    model.setGoal(goals,"physical","100000");
    model.setGoal(goals,2026,"10000");
    assert.throws(()=>model.setGoal(goals,2026,"10001"));
    assert.throws(()=>model.setGoal(goals,"physical","100001"));
    console.log("PASS 1,047-book Home counts compared with Library, shelf eligibility, set totals, full-width legacy goals and goal limits");
    assert.equal(channelHex("#123456",1,300),"#12ff56");
    assert.equal(channelHex("#123456",0,-10),"#003456");
    assert.equal(contrast("#ffffff","#000000"),21);
    assert.deepEqual(palette(["wrong"]),rules.themes.Lavender);
    assert.deepEqual(colors(),colors({theme:"Lavender"}));
    assert.deepEqual(colors({theme:"invalid"}),colors({theme:"Lavender"}));
    assert.equal(colors({theme:"Classic"}).green,rules.themes.Classic[0]);
    for(const [name,original] of Object.entries(rules.themes)){
      const t=colors({theme:name});
      assert.equal(t.green,original[0]); assert.equal(t.headerInk,original[5]);
      if(name!=="Midnight")assert.equal(t.paper,"#ffffff");
      else assert.notEqual(t.paper,"#ffffff");
      assert(contrast(t.ink,t.paper)>=4.5&&contrast(t.ink,t.card)>=4.5,name);
      assert(contrast(t.action,t.actionInk)>=4.5&&contrast(t.secondary,t.secondaryInk)>=4.5,name);
      assert(contrast(t.accentInk,t.card)>=4.5&&contrast(t.accentFill,t.paper)>=3,name);
      assert.notEqual(t.action,t.green);assert.notEqual(t.action,t.card);
    }
    const custom=["#123456","#998866","#fff7ef","#2b2421","#f9edd9","#ffffff"];
    assert.equal(colors({theme:"Custom",customTheme:custom}).paper,custom[2]);
    assert.equal(colors({theme:"Custom",customTheme:custom}).card,custom[4]);
    console.log("PASS all ten theme charts, readable tint/action colors, original brand chrome, and custom surface preservation");
    {
      const fixture=structuredClone(data);
      fixture.settings={...fixture.settings,trackReadingLog:true,showReadingStreak:true,hideRecommendations:true,
        readingAnswers:{[model.today()]:"skip"}, // Home-layout tests are independent of the evening prompt.
        homeLayout:[],homeSummaryOrder:["streak","physical","reading"],homeTiles:["physical","read","tbr"],
        homeRows:[{source:"own",kind:"recent"}],...half};
      fixture.books=[
        {title:"Print",id:"pr",format:"Paperback",status:"Reading",currentPage:42,pages:100,added:"2026-01-01"},
        {title:"Audio",id:"au",format:"Audiobook",status:"Reading",listeningPercent:61,added:"2026-01-02"},
        {title:"Waiting",id:"no",format:"Hardcover",added:"2026-01-03"}];
      const store={snapshot:()=>structuredClone(fixture),edit:async(_,fn)=>{fn(fixture);return structuredClone(fixture)}};
      const mountHome=async()=>act(async()=>{ui=renderer.create(React.createElement(Reader,{repo:store,account:u,plan:{plan:"lifetime"}}),
        {createNodeMock:el=>el.props.testID==="layout-frame"?{measure:fn=>fn(0,0,360,500,0,100)}:null})});
      await mountHome();
      assert(button("Log Reading")&&!button("Reading Streak"));
      assert(!button("Local Edits"));
      assert(!ui.root.findAllByType("View").some(v=>v.props.testID==="secondary-page-header"));
      assert.equal(ui.root.findAllByType("View").filter(v=>v.props.testID==="paired-goals").length,0);
      const goalRows=()=>ui.root.findAllByType("View").filter(v=>v.props.testID?.startsWith("layout-row-")).map(r=>r.findAllByType("View").filter(v=>v.props.testID?.startsWith("home-item-")).map(v=>v.props.testID)).filter(ids=>ids.some(id=>id==="home-item-summary:physical"||id==="home-item-summary:reading"));
      assert.deepEqual(goalRows(),[["home-item-summary:physical"],["home-item-summary:reading"]]);
      const bars=ui.root.findAllByType("View").filter(x=>x.props.accessibilityRole==="progressbar");
      for(const [label,n] of [["Reading · Print",42],["Listening · Audio",61]]) {
        const bar=bars.find(b=>b.props.accessibilityLabel===label);
        assert.equal(bar.props.accessibilityValue.now,n);
        assert.equal(bar.props.style.height,16);
        assert.equal(bar.findAllByType("Svg").length,1);
      }
      const bands=()=>ui.root.findAllByType("View").filter(v=>v.props.testID==="home-slider-progress-band");
      assert.equal(bands().length,3);
      assert(bands().every(v=>v.props.style.height===22));
      assert.equal(bands().filter(v=>v.findAllByType("View").some(x=>x.props.accessibilityRole==="progressbar")).length,2);
      const sliderLayout=()=>ui.root.findByProps({testID:"home-slider-layout"});
      assert(ui.root.findByProps({testID:"home-slider-fixed-heading"}));
      await act(async()=>sliderLayout().props.onLayout({nativeEvent:{layout:{width:400}}}));
      assert(ui.root.findByProps({testID:"home-slider-fixed-heading"}));
      assert.equal(ui.root.findAllByProps({testID:"home-slider-heading-mask"}).length,0);
      await act(async()=>sliderLayout().props.onLayout({nativeEvent:{layout:{width:200}}}));
      const mask=()=>ui.root.findByProps({testID:"home-slider-heading-mask"});
      assert.equal(mask().props.pointerEvents,"none");
      assert.equal(mask().props.style.position,"absolute");
      assert.equal(mask().props.style.backgroundColor,load("ui.jsx").colors(fixture.settings).card);
      assert(mask().props.style.zIndex>0);
      const coverHeights=ui.root.findAllByType("View").filter(v=>v.props.style?.width===87&&typeof v.props.style?.height==="number").map(v=>v.props.style.height);
      assert.equal(coverHeights.filter(h=>Math.abs(h-87*1.46)<0.01).length,3);
      assert.equal(coverHeights.filter(h=>Math.abs(h-(87*1.46-19))<0.01).length,0);
      // A long shared title or larger font takes a taller header band, not
      // a shorter cover. Every slot remains aligned when that band changes.
      await act(async()=>mask().props.onLayout({nativeEvent:{layout:{height:42}}}));
      assert(bands().every(v=>v.props.style.height===42));
      await act(async()=>mask().props.onLayout({nativeEvent:{layout:{height:22}}}));
      assert(bands().every(v=>v.props.style.height===22));
      const frame=()=>ui.root.findByProps({testID:"layout-frame"}).props;
      const event=(pageX,pageY)=>({nativeEvent:{pageX,pageY,touches:[{}]}});
      const start=(key,x,y)=>ui.root.findByProps({testID:"home-item-"+key}).props.onTouchStart(event(x,y));
      const year=new Date().getFullYear();
      const swipe=async(dx,dy=0)=>act(async()=>{
        start("summary:reading",240,245);
        frame().onTouchMove(event(240+dx,245+dy));
        frame().onTouchEnd(event(240+dx,245+dy));
      });
      assert(challenge(year));
      await swipe(60,90);await swipe(62);
      assert(challenge(year));
      await pressLabel("Previous year");assert(challenge(year-1));
      await pressLabel("Next year");assert(challenge(year));
      await pressLabel("Next year");assert(challenge(year+1));
      await pressLabel("Previous year");
      const sliders=ui.root.findAllByType("ScrollView").filter(n=>n.props.horizontal);
      assert(sliders.length>0 && sliders.every(v=>v.props.showsHorizontalScrollIndicator===false && v.props.showsVerticalScrollIndicator===false));
      const pencil=label=>ui.root.findAllByType("Pressable").find(x=>x.props.accessibilityLabel==="Edit "+label);
      const editHome=async(label,value)=>{
        await act(async()=>{
          start(label==="Book Goal"?"summary:reading":"summary:physical",220,165);
          frame().onTouchEnd(event(220,165));
          pencil(label).props.onPress();
        });
        await enter(label,value);
        assert(!button("Arrange") && !button("Select Year"));
      };
      await editHome("Book Goal","73");
      await swipe(65);
      assert(challenge(year));
      await tap("Save");
      assert.equal(fixture.settings.goals[year],73);
      const prior=fixture.settings.ownershipGoal;
      await editHome("Physical Library Goal","456");
      await tap("Cancel");
      assert.equal(fixture.settings.ownershipGoal,prior);
      await editHome("Physical Library Goal","457");
      await tap("Save");
      assert.equal(fixture.settings.ownershipGoal,457);
      assert(!button("Arrange"));
      console.log("PASS Home inline goal saves, cancel, gesture isolation and hidden slider indicators");
      const waitHold=()=>new Promise(resolve=>setTimeout(resolve,530));
      const boxes=ui.root.findAllByType("View").filter(v=>v.props.testID?.startsWith("layout-row-"));
      assert.equal(boxes.length,5);
      boxes.forEach((box,i)=>box.props.onLayout({nativeEvent:{layout:{x:0,y:i*60,width:360,height:60}}}));
      await act(async()=>{start("row:own:recent",22,372);frame().onTouchMove(event(110,370));await waitHold()});
      assert(!button("Arrange"));
      await act(async()=>{start("row:own:recent",22,372);await waitHold()});
      assert(button("Done"));
      async function drop(x,y){
        await act(async()=>frame().onTouchMove(event(x,y)));
        await act(async()=>frame().onTouchEnd(event(x,y)));
      }
      await drop(80,110);
      await tap("Undo");
      await act(async()=>start("summary:physical",45,185));
      await drop(312,272);
      assert.deepEqual(goalRows(),[["home-item-summary:reading"],["home-item-summary:physical"]]);
      await tap("Undo");
      await act(async()=>start("tile:physical",40,305));
      await drop(278,305);
      await act(async()=>start("row:own:recent",22,372));
      await drop(80,110);
      await tap("Done");
      assert.equal(fixture.settings.homeLayout[0].key,"row:own:recent");
      assert.equal(fixture.settings.homeLayout.find(x=>x.key==="tile:physical").column,3);
      await act(async()=>ui.unmount());await mountHome();
      await act(async()=>{start("row:own:recent",20,120);await waitHold()});
      await act(async()=>frame().onTouchEnd(event(20,120)));
      const firstRow=ui.root.findAllByType("View").find(v=>v.props.testID==="layout-row-0");
      assert(firstRow.findAllByType("Text").some(x=>x.children.join("")==="Recently Added"));
      await act(async()=>start("row:own:recent",20,120));await drop(20,120);await tap("↓");await tap("Cancel");
      assert.equal(fixture.settings.homeLayout[0].key,"row:own:recent");
      await act(async()=>ui.unmount());
      {
        const old=global.fetch, oldState=stub.AppState.currentState;
        const calls=[], id="e".repeat(64);
        const before=fixture.settings.homeRows;
        fixture.settings.homeRows=[{source:id,kind:"recent"},...before];
        let release;
        stub.AppState.currentState="active";
        global.fetch=async(url,opts)=>{
          if(!url.includes("libraryProfileConnections")) return okJSON({result:{}});
          const payload=JSON.parse(opts.body).data;
          const {action}=payload;
          calls.push(action);
          if(action==="list") return okJSON({result:{connections:[{id,direction:"incoming",status:"accepted",collections:["recent"],libraryName:"Friend"}]}});
          assert.equal(payload.preview,true);
          assert.equal(payload.all,true);
          return new Promise(done=>{release=()=>done(okJSON({result:{books:[{id:"x",added:"2026-01-01",title:"Visit"}]}}))});
        };
        try {
          await mountHome();
          const own=()=>ui.root.findByProps({testID:"home-item-row:own:recent"}).findByType("ScrollView");
          const original=own();
          assert.deepEqual(calls,["list","homeRow"]);
          await act(async()=>release());
          assert(button("Friend · Recently Added"));
          assert.equal(original,own());
          await editHome("Book Goal","74");
          await tap("Save");
          assert.equal(original,own());
          assert.deepEqual(calls,["list","homeRow"]);
          console.log("PASS delayed shared row preserves personal slider and goal save adds zero shared requests");
        } finally {
          await act(async()=>ui.unmount());
          global.fetch=old; stub.AppState.currentState=oldState;
          fixture.settings.homeRows=before;
        }
      }
      // A Reading grant exposes only a server-projected rounded percentage.
      // Raw page positions must never appear without the explicit projection.
      {
        const old=global.fetch, oldState=stub.AppState.currentState;
        const calls=[],id="f".repeat(64),before=fixture.settings.homeRows;
        let projected=false;
        fixture.settings.homeRows=[{source:id,kind:"reading"},{source:"own",kind:"recent"}];
        stub.AppState.currentState="active";
        global.fetch=async(url,opts)=>{
          if(!url.includes("libraryProfileConnections"))return okJSON({result:{}});
          const payload=JSON.parse(opts.body).data;
          calls.push(payload.action);
          if(payload.action==="list")return okJSON({result:{connections:[{id,direction:"incoming",status:"accepted",collections:["readingStatus"],libraryName:"Reading Friend"}]}});
          assert.equal(payload.kind,"reading");assert.equal(payload.preview,true);
          return okJSON({result:{books:Array.from({length:5},(_,i)=>({id:"shared-reading-"+i,title:"Shared Read "+i,sharedReading:true,format:"Paperback",...(i===0?{status:"Reading",currentPage:44,pages:100,...(projected?{sharedProgressPercent:43}:{})}:{})}))}});
        };
        try{
          await mountHome();
          const shared=()=>ui.root.findByProps({testID:"home-item-row:"+id+":reading"});
          const layout=()=>shared().findByProps({testID:"home-slider-layout"});
          const verify=()=>{
            assert.equal(shared().findAllByProps({testID:"home-slider-progress-band"}).length,0);
            assert.equal(shared().findAllByProps({testID:"home-slider-heading-mask"}).length,0);
            assert.equal(shared().findAllByProps({accessibilityRole:"progressbar"}).length,0);
            assert(shared().findByProps({testID:"home-slider-fixed-heading"}));
            assert(shared().findAllByType("View").some(v=>v.props.style?.width===87&&Math.abs(v.props.style?.height-87*1.46)<0.01));
            const own=ui.root.findByProps({testID:"home-item-row:own:recent"});
            assert(own.findAllByProps({testID:"home-slider-progress-band"}).length>0);
            assert(own.findAllByProps({accessibilityRole:"progressbar"}).length>=2);
          };
          verify();await act(async()=>layout().props.onLayout({nativeEvent:{layout:{width:200}}}));verify();
          await act(async()=>layout().props.onLayout({nativeEvent:{layout:{width:768}}}));verify();
          assert.equal(calls.filter(x=>x==="homeRow").length,1);
          console.log("PASS shared Reading slider without an authorized percentage: no empty band or private progress, no extra request");
          await act(async()=>ui.unmount());
          load("sharing.js").invalidateConnections(u);
          projected=true;
          await mountHome();
          const bar=shared().findAllByProps({accessibilityRole:"progressbar"});
          assert(bar.length===1&&bar[0].props.accessibilityValue.now===43,"Only authorized rounded shared progress is visible");
          console.log("PASS shared Reading slider displays projected percentage, not raw page position");
        }finally{
          await act(async()=>ui.unmount());global.fetch=old;stub.AppState.currentState=oldState;fixture.settings.homeRows=before;
        }
      }
      fixture.years={[year-1]:{state:"locked",goal:37,rows:[]}};
      await mountHome();
      await pressLabel("Previous year");
      assert(button("0 / 37"));
      assert(!pencil("Book Goal") && pencil("Physical Library Goal"));
      await act(async()=>start("summary:reading",230,170));
      await act(async()=>frame().onTouchEnd(event(230,170)));
      await pressLabel((year-1)+" Reading Challenge");
      assert(button("Unlock Year"));
      await act(async()=>ui.unmount());
      console.log("PASS Home challenge year arrows, short and vertical gestures, preserved goal and year-specific tap");
      fixture.settings.theme="Lavender";
      fixture.settings.hideRecommendations=false;
      fixture.books=Array.from({length:18},(_,i)=>({title:"Story "+i,author:"A. Reader",id:"b"+i,status:"Finished",owned:true}));
      await mountHome();
      const tile=ui.root.findByProps({testID:"home-item-tile:physical"});
      const tileStyle=tile.findByType("Pressable").props.style({pressed:false});
      assert.equal(tileStyle.backgroundColor,rules.themes.Lavender[4]);
      assert.equal(tileStyle.minHeight,72);
      const artwork=require("./guide.json").find(g=>g.title==="Home & Organization").items;
      for(const key of ["physical","read","tbr"]){
        const tile=ui.root.findByProps({testID:"home-item-tile:"+key});
        const svg=artwork.find(([name])=>name===rules.homeTileLabels[key])[2].svg;
        assert.equal(tile.findByType("Svg").props.xml,svg.replaceAll("currentColor",load("ui.jsx").colors({theme:"Lavender"}).accentInk));
      }
      const tabIcons=ui.root.findAllByType("Pressable").filter(n=>n.props.accessibilityRole==="tab");
      assert.deepEqual(tabIcons.map(t=>t.props.accessibilityLabel),["Home","Library","Add","Goals","Manage"]);
      for(const tab of tabIcons) assert.equal(tab.findAllByType("Svg").length,1);
      console.log("PASS published guide Home artwork, five vector tabs and compact streak circles");
      const days=ui.root.findAllByType("Pressable").filter(n=>n.props.accessibilityLabel?.startsWith("Log reading for "));
      assert.equal(days.length,7);
      for(const day of days){
        assert(day.props.style.minHeight>=44);
        assert(day.findAllByType("View").some(n=>n.props.style?.width===18&&n.props.style?.height===18));
      }
      assert(tile.findByType("Svg").props.xml.includes(load("ui.jsx").colors({theme:"Lavender"}).accentInk));
      assert(tile.findAllByType("Text").every(x=>[x.props.style].flat().some(style=>style?.color===rules.themes.Lavender[3])));
      assert(button("Show Now"));
      await tap("Show Now");
      assert(fixture.settings.earlyRecommendations);
      assert(button("Recommended for You") && !button("Show Now"));
      console.log("PASS compact theme tile colors and early recommendations for 18 finished titles");
      await act(async()=>ui.unmount());ui=originalUI;
      console.log("PASS Home swipe cancellation, hold and drag, full-width goal reorder, full-size aligned covers, stationary heading mask, audio and print icons, tile and slider drags, undo, save, restart and cancel");
    }
    {
      // Native cache fixture: previously loaded covers must be present on the
      // first Home paint after a tab change, without another async disk scan.
      const oldMocks={fs:mocks["expo-file-system"],crypto:mocks["expo-crypto"]};
      const {createHash}=require("node:crypto");
      const files=new Map();let hashes=0,downloads=0,blockHashes=false;
      const hash=url=>createHash("sha256").update(url).digest("hex");
      const path=(...parts)=>parts.map(p=>p?.uri||p).join("/");
      class File {
        constructor(...parts){this.uri=path(...parts)}
        get name(){return this.uri.split("/").at(-1)}
        get exists(){return files.has(this.uri)}
        get size(){return files.get(this.uri)||0}
        get modificationTime(){return 1}
        delete(){files.delete(this.uri)}
        move(target){files.set(target.uri,this.size);files.delete(this.uri);this.uri=target.uri}
        static async downloadFileAsync(url,target){downloads++;files.set(target.uri,1000);return target}
      }
      class Directory{
        constructor(...parts){this.uri=path(...parts)}
        create(){}
        list(){return [...files.keys()].filter(x=>x.startsWith(this.uri+"/")).map(x=>new File(x))}
      }
      mocks["expo-file-system"]={File,Directory,Paths:{document:{uri:"file:///test-documents"}}};
      mocks["expo-crypto"]={CryptoDigestAlgorithm:{SHA256:"SHA-256"},digestStringAsync:async(_,url)=>{
        hashes++;if(blockHashes)return new Promise(()=>{});return hash(url);
      }};
      const fixture=structuredClone(data);
      fixture.settings={...fixture.settings,trackReadingLog:false,hideRecommendations:true,homeRows:[{source:"own",kind:"recent"},{source:"own",kind:"reading"}]};
      fixture.books=Array.from({length:8},(_,i)=>({id:"warm-cover-"+i,title:"Warm Cover "+i,cover:"https://example.invalid/warm-cover-"+i+".jpg",format:"Paperback",added:"2026-01-01",status:"Reading",currentPage:2,pages:100}));
      const user={...u,uid:"warm-cover-fixture"};
      const local=b=>"file:///test-documents/ttc-cover-cache-v1/"+user.uid+"/"+hash(b.cover)+".img";
      for(const b of fixture.books.slice(0,4))files.set(local(b),1000);
      const store={snapshot:()=>structuredClone(fixture)};
      const original=ui, oldPlatform=stub.Platform.OS;
      try{
        stub.Platform.OS="ios";
        await act(async()=>{ui=renderer.create(React.createElement(Reader,{repo:store,account:user,plan:{plan:"lifetime"}}))});
        const covers=()=>ui.root.findAllByType("Image").filter(n=>n.props.accessibilityLabel?.startsWith("Warm Cover "));
        const expected=()=>fixture.books.map(local).sort();
        assert.equal(hashes,8);assert.equal(downloads,4); // two shelves share the same files
        assert.equal(covers().length,16);
        assert.deepEqual([...new Set(covers().map(n=>n.props.source.uri))].sort(),expected());
        assert(covers().every(n=>n.props.fadeDuration===0));
        const {existingCoverForEdit}=load("persistentCovers.js");
        assert.equal(await existingCoverForEdit(user,fixture,fixture.books[0]),local(fixture.books[0]));
        assert.equal(await existingCoverForEdit(user,fixture,{...fixture.books[0],id:"unowned"}),null);
        assert.equal(await existingCoverForEdit({...user,uid:"other-account"},fixture,fixture.books[0]),null);
        // These explicit editor disk probes are separate from Home remounts.
        assert.equal(hashes,10);
        const afterEditorProbes=hashes;
        blockHashes=true;
        for(const other of ["Library","Goals","Manage","Library"]){
          await tap(other);await tap("Home");
          assert.equal(covers().length,16,other);
          assert.deepEqual([...new Set(covers().map(n=>n.props.source.uri))].sort(),expected(),other);
        }
        assert.equal(hashes,afterEditorProbes);assert.equal(downloads,4);
        // A deleted/corrupt cached file falls back to the URL without making
        // every remount re-fetch it through the download queue.
        const bad=covers().find(n=>n.props.accessibilityLabel==="Warm Cover 0");
        await act(async()=>bad.props.onError());
        assert(covers().some(n=>n.props.source.uri===fixture.books[0].cover));
        assert(!files.has(local(fixture.books[0])));
        await tap("Library");await tap("Home");
        assert(covers().filter(n=>n.props.accessibilityLabel==="Warm Cover 0").every(n=>n.props.source.uri===fixture.books[0].cover));
        assert.equal(hashes,afterEditorProbes);assert.equal(downloads,4);
        // A remote cache error can recover with one bounded reload; a stale
        // callback from the superseded native image must not hide the result.
        const remote=covers().find(n=>n.props.accessibilityLabel==="Warm Cover 0");
        const stale=remote.props.onError;
        await act(async()=>stale());
        const retry=covers().find(n=>n.props.accessibilityLabel==="Warm Cover 0");
        assert.equal(retry.props.source.cache,"reload");
        await act(async()=>stale());
        assert(covers().some(n=>n.props.accessibilityLabel==="Warm Cover 0"&&n.props.source.cache==="reload"));
        assert.equal(hashes,afterEditorProbes);assert.equal(downloads,4);
        await pressLabel("Open Warm Cover 2");
        assert(button("Book Details") && button("Warm Cover 2"));
        assert.equal(ui.root.findAllByProps({testID:"ios-shelf-viewport"}).length,0);
      }finally{await act(async()=>ui.unmount());ui=original;stub.Platform.OS=oldPlatform;mocks["expo-file-system"]=oldMocks.fs;mocks["expo-crypto"]=oldMocks.crypto}
      console.log("PASS warm Home slider covers across Library, Goals and Manage navigation, overlapping sliders deduplicate files, zero repeat disk lookups/downloads, no image fade and corrupt-file fallback");
    }
    let saved=structuredClone(data);
    saved.settings.hideRecommendations=true;
    saved.settings.trackReadingLog=false;
    saved.books[0].readings=[{finished:new Date().getFullYear()+"-01-01"}];
    const testRepo={snapshot:()=>structuredClone(saved),edit:async(_,fn)=>{const next=structuredClone(saved);fn(next);saved=next;return structuredClone(saved)}};
    const layoutAccount={...u};
    const mount=async()=>act(async()=>{ui=renderer.create(React.createElement(Reader,{repo:testRepo,account:layoutAccount,plan:{plan:"lifetime"}}))});
    await mount();
    await goManage("Appearance & Layout");
  pinned("Save");
    await pressLabel("Theme");
    await tap("Custom");
    const checkSafePopup=async()=>{
      const modal=ui.root.findByType("Modal");
      assert.equal(modal.props.navigationBarTranslucent,true);
      assert.equal(modal.props.statusBarTranslucent,true);
      const area=modal.findByType("Safe");
      assert.deepEqual(area.props.edges,["top","left","right","bottom"]);
      assert.equal(area.props.mode,"padding");
      assert.equal(area.props.style[0].flex,1);
      const panel=modal.findByProps({testID:"popup-panel"});
      assert.equal(panel.props.style.minHeight,0);
      assert.equal(panel.props.style.flexShrink,1);
      const scroll=panel.findByType("ScrollView");
      assert.equal(scroll.props.style.flexShrink,1);
      assert.equal(scroll.props.style.minHeight,0);
      const footer=panel.findByProps({testID:"page-actions"});
      assert.equal(footer.props.style.flexShrink,0);
      pinned("Apply","Cancel");
      await act(async()=>modal.findByProps({testID:"popup-available-window"}).props.onLayout({nativeEvent:{layout:{height:220}}}));
      assert(modal.findByProps({testID:"popup-header-clearance"}).props.style.height<=20,"short screen gives space to footer and scroll");
    };
    await pressLabel("Customize Home Page Tiles");assert(button("Display Order"));
    await checkSafePopup();
    await tap("Restore Defaults");await tap("Cancel");assert(!button("Display Order"));
    await pressLabel("Customize Home Page Tiles");await tap("Restore Defaults");await tap("Apply");assert(!button("Display Order"));
    // Slider selection now has one short library list and one global
    // applied-order list. The individual toggles appear only in a library's
    // own popup, replacing rather than stacking the native modal on iOS.
    const previousFetch=global.fetch,friendId="c".repeat(64);let grantQueries=0;
    global.fetch=async(url,opts)=>{
      if(!url.includes("libraryProfileConnections"))return previousFetch(url,opts);
      assert.deepEqual(JSON.parse(opts.body).data,{action:"list",sharedSync:1});grantQueries++;
      return okJSON({result:{connections:[{id:friendId,direction:"incoming",status:"accepted",collections:["owned","tbr","wishlist"],libraryName:"Friend Library"}]}});
    };
    try{
      await pressLabel("Customize Home Page Book Sliders");assert(button("Applied Sliders"));
      await checkSafePopup();
      assert(button("My Library")&&button("Friend Library"));assert.equal(grantQueries,1);
      assert(!button("Connected Libraries")&&!button("Library Source")&&!button("Display Order"));
      assert(!ui.root.findAllByType("Pressable").some(n=>n.props.accessibilityLabel==="Inventory"&&n.props.accessibilityRole==="switch"));
      await pressLabel("Choose sliders for Friend Library");
      assert.equal(ui.root.findAllByType("Modal").length,1);pinned("Done","Cancel");
      const switches=()=>ui.root.findByType("Modal").findAllByType("Pressable").filter(n=>n.props.accessibilityRole==="switch").map(n=>n.props.accessibilityLabel);
      assert.deepEqual(switches(),["Inventory","To Be Read","Wishlist"]);
      await pressLabel("Inventory");await pressLabel("Wishlist");await tap("Done");
      const applied=()=>ui.root.findAllByType("View").filter(n=>n.props.testID?.startsWith("applied-slider-")).map(n=>n.props.testID);
      assert.deepEqual(applied(),["applied-slider-own:recent","applied-slider-"+friendId+":owned","applied-slider-"+friendId+":wishlist"]);
      await pressLabel("Move Friend Library · Inventory up");
      assert.equal(applied()[0],"applied-slider-"+friendId+":owned");
      await pressLabel("Choose sliders for My Library");assert(switches().includes("Inventory"));await pressLabel("Inventory");await tap("Cancel");
      assert(!applied().includes("applied-slider-own:owned"));
      await tap("Cancel");assert(!button("Applied Sliders"));
      await pressLabel("Customize Home Page Book Sliders");assert.deepEqual(applied(),["applied-slider-own:recent"]);await tap("Apply");assert(!button("Applied Sliders"));
      assert.equal(grantQueries,1,"reopening picker reuses accepted grant");
    }finally{global.fetch=previousFetch}
    console.log("PASS both Home customization dialogs use modal-window safe-area padding, scrollable content and pinned Apply/Cancel, including short screens");
    await enter("Hex Color","#123456");
    assert.equal(saved.settings.theme,"Lavender");
    assert(!button("Goal Width")&&!button("50%")&&!button("100%"));
    for(const label of ["Current Calendar Year","Rolling 12 Months"]){
      const sw=ui.root.findAllByType("Pressable").find(x=>x.props.accessibilityLabel===label);
      assert(sw&&!sw.props.accessibilityState.checked);
      await pressLabel(label);
    }
    await tap("Save");
    assert.equal(saved.settings.theme,"Custom");
    assert.equal(saved.settings.customTheme[0],"#123456");
    assert(!Object.hasOwn(saved.settings,"physicalGoalWidth"));
    await tap("Home");
    assert(button("Library Milestones")&&challenge(new Date().getFullYear()));
    assert(saved.settings.homeAnnualChart&&saved.settings.homeRollingChart);
    assert(button(new Date().getFullYear()+" Monthly Reading")&&button("Rolling 12 Months Reading"));
    assert.equal(ui.root.findAllByProps({testID:"monthly-bar"}).length,24);
    console.log("PASS opt-in Annual and Rolling home charts persist and render independently");
    await act(async()=>ui.unmount());
    await mount();
    await goManage("Appearance & Layout");
    assert(button("#123456")&&button("Reset Colors To Classic"));
    await tap("Reset Colors To Classic");
    assert(!button("Goal Width")&&!button("50%")&&!button("100%"));
    await tap("Save");
    assert.deepEqual(saved.settings.customTheme,rules.themes.Classic);

    await tap("Goals");
    assert(button("Completed Books")&&button("Sample Title"));
    assert(!button("+ Add Milestone"));
    await tap("Library Milestones");assert(button("+ Add Milestone"));
    await tap("Library Milestones");assert(!button("+ Add Milestone"));
    const thisYear=new Date().getFullYear();
    const reportSwipe=(dx,dy=0,cancel=false,id="year-in-books")=>act(async()=>{
      const panel=ui.root.findByProps({testID:id}).props;
      const event=(x,y,end=false)=>({nativeEvent:{pageX:x,pageY:y,touches:end?[]:[{}]}});
      panel.onTouchStart(event(150,80));
      panel.onTouchMove(event(150+dx,80+dy));
      if(cancel) panel.onTouchCancel();
      panel.onTouchEnd(event(150+dx,80+dy,true));
    });
    assert(challenge(thisYear));
    await pressLabel("Previous year");
    assert(challenge(thisYear-1)&&button((thisYear-1)+" Year in Books"));
    await pressLabel("Next year");
    assert(challenge(thisYear)&&button(thisYear+" Year in Books"));
    console.log("PASS Goals challenge opens this year and steps in sync with Year In Books");
    await reportSwipe(60,100);
    await reportSwipe(15);
    await reportSwipe(80,0,true);
    assert(button(thisYear+" Year in Books"));
    await reportSwipe(70);
    assert(button((thisYear-1)+" Year in Books")&&!button("Sample Title"));
    await reportSwipe(-70);
    assert(button(thisYear+" Year in Books")&&button("Sample Title"));
    const byLabel=label=>ui.root.findAll(n=>n.props.accessibilityLabel===label&&typeof n.props.onPress==="function").at(-1);
    const goalInput=()=>ui.root.findAllByType("TextInput").find(n=>n.props.accessibilityLabel==="Book Goal");
    assert(!goalInput());
    await act(async()=>byLabel("Edit Book Goal").props.onPress());
    assert(goalInput());
    assert.equal(goalInput().props.keyboardType,"number-pad");
    assert.equal(goalInput().props.selectTextOnFocus,true);
    assert.equal(typeof ui.root.findByType("Modal").props.onShow,"function");
    assert(ui.root.findByType("Modal").props.visible && button("Save") && button("Cancel"));
    await act(async()=>goalInput().props.onChangeText("10001"));
    assert(button("Enter a whole number from 1 to 10,000."));
    await tap("Cancel");
    assert(!goalInput());
    await act(async()=>byLabel("Edit Book Goal").props.onPress());
    await act(async()=>goalInput().props.onChangeText("123"));
    const oldAlert=stub.Alert.alert;
    let prompt;
    stub.Alert.alert=(title,msg,actions)=>{prompt={title,actions}};
    try { await reportSwipe(-62); } finally { stub.Alert.alert=oldAlert; }
    assert.equal(prompt.title,"Discard unsaved goal?");
    assert.equal(goalInput().props.value,"123");
    assert(button(thisYear+" Year in Books"));
    console.log("PASS Year In Books swipe directions, completed list, scroll, cancellation and dirty goal protection");
    await tap("Save");
    assert(!goalInput());
    assert.equal(saved.settings.goals[new Date().getFullYear()],123);
    await act(async()=>byLabel("Edit Physical Library Goal").props.onPress());
    const physical=ui.root.findAllByType("TextInput").find(n=>n.props.accessibilityLabel==="Physical Library Goal");
    assert.equal(physical.props.keyboardType,"number-pad");
    assert(ui.root.findByType("Modal").props.visible && button("Save") && button("Cancel"));
    await act(async()=>physical.props.onChangeText("700"));
    await tap("Save");
    assert.equal(saved.settings.ownershipGoal,700);
    console.log("PASS compact pencil goal controls, invalid values, cancel, annual and physical goal edits");
    await act(async()=>ui.unmount());
    saved.books=Array.from({length:12},(_,i)=>({id:"genre"+i,title:"Title "+i,genre:"Genre "+i,
      status:"Finished",readings:[{finished:thisYear+"-01-01"}]}));
    await mount();
    await tap("Goals");
    const chart=()=>ui.root.findAllByProps({testID:"genre-fill"}).map(n=>n.props.style);
    const monthly=ui.root.findAllByProps({testID:"monthly-bar"});
    assert.deepEqual(monthly.map(b=>b.props.style.height),[54,...Array(11).fill(2)]);
    assert(ui.root.findByProps({accessibilityLabel:"February 0"}));
    console.log("PASS Monthly Reading zero months have a 2-point baseline and retain zero counts");
    const top=chart();
    assert.equal(top.length,10);
    assert(top.every(style=>style.width==="100%"));
    assert(button("Bars Relative To Top Result"));
    assert(button("8% (1)"));
    await tap("Show More");
    assert.equal(chart().length,12);
    assert.deepEqual(chart().slice(0,10),top);
    assert(button("8% (1)"));
    await tap("Show Less");assert.equal(chart().length,10);
    console.log("PASS Goals genre percentages and counts with identical compact bars on Show More / Show Less");
    await act(async()=>ui.unmount());
    ui=originalUI;
    console.log("PASS native profile preview, custom colors, goal width, save, restart, reset and Completed Books");
  }
  {
    const {badgeRows}=load("Badges.jsx");
    const {publicRow,matchIndex,recordKey}=load("libraryIndex.js");
    const {changeLink,candidatesFor}=load("matching.js");
    const sample={id:"a",title:"The Last Page",author:"Zoë Blue, M Red",format:"Hardcover",owned:true,isbn:"0306406152",bookClub:true,signed:true,firstEdition:true,arc:true,lendable:true,status:"Reading",currentPage:5,pages:8,notes:"My thoughts",wishlist:true};
    const [regular,special]=badgeRows(sample);
    assert.deepEqual(special.map(x=>x.label),["Signed Copy","First Edition","ARC"]);
    assert(regular.some(x=>x.label==="Book Club")&&regular.some(x=>x.label==="Lendable"));
    assert.equal(regular.find(x=>x.activity).percent,62);
    assert.equal(badgeRows({...sample,borrowed:true}).length,1);
    const c={id:"d".repeat(64),libraryName:"North Library",status:"accepted",direction:"incoming",collections:["owned","readingStatus"]};
    const remote={...sample,sharedRecordId:"book1",title:"Exact edition",isbn:"9780306406157",author:"M Red",sharedReading:true,notes:"Remote private note",price:100,editionUrl:"https://private.invalid/"};
    const row=publicRow(remote,c,null);
    for(const x of [undefined,null,0,-1,5.25,"4",4.33,0.25,3.75,5]){const projected=publicRow({...remote,rating:4,sharedOwnerRating:x},c,null);assert.equal(projected.sharedOwnerRating,[0.25,3.75,5].includes(x)?x:undefined);assert(!Object.hasOwn(projected,"rating"));}
    assert(!row.notes&&!row.editionUrl&&!row.price&&!row.wishlist&&!row.signed&&!row.currentPage);
    assert.equal(badgeRows(row).flat().find(x=>x.activity).percent,null);
    assert(!publicRow(remote,{...c,collections:["tbr"]},null).sharedReading);
    const other={...row,sharedRecordId:"book2",title:sample.title,author:sample.author,isbn:"9780593405741"};
    const alternative={...row,sharedRecordId:"book3",title:"A related work",author:"C Gray",isbn:""};
    assert.deepEqual(candidatesFor(sample,[other,row,alternative],sample.title),[row,other]);
    assert.deepEqual(candidatesFor(sample,[other,row],"zoe"),[other]);
    assert.deepEqual(candidatesFor(sample,[row],"0-306-40615-2"),[row]);
    const personal={books:[structuredClone(sample)]};
    const ref=rules.matchingReference(alternative);
    changeLink(personal,"a",ref,false);
    const index=matchIndex(personal.books,[row,other,alternative]);
    assert.equal(index.rows(sample,"book").length,3);
    assert.equal(index.rows(sample,"author").length,2);
    assert.equal(index.rows(alternative,"book")[0].id,"a");
    assert.equal(index.lookup(recordKey(row)),row);
    assert.equal(model.library({settings:{},books:[row,other,alternative]},"",{mode:"wishlistMatches"},"title",false,[sample]).length,2);
    changeLink(personal,"a",ref,true);
    assert(!matchIndex(personal.books,[alternative]).has(sample,"book"));
    assert.throws(()=>changeLink(personal,"a",{source:"own",id:"gone"},false));
    console.log("PASS badge symbols, collectible eligibility, whole progress, shared privacy, author, ISBN, manual and wishlist matching");
    const priorListener=stub.AppState.addEventListener,listeners=new Set();
    stub.AppState.addEventListener=(_,fn)=>{listeners.add(fn);return {remove:()=>listeners.delete(fn)}};
    async function visibility(value){await act(async()=>{
      stub.AppState.currentState=value;
      for(const fn of [...listeners])fn(value);
    })}
    const savedFetch=global.fetch,oldState=stub.AppState.currentState;
    const calls=[];
    let revoked=false;
    global.fetch=async(url,opts)=>{
      const req=JSON.parse(opts.body).data;
      if(url.endsWith("/ttcCatalogLookup"))return {ok:true,json:async()=>({result:{books:[]}})};
      calls.push(req.action);
      assert(["list","view"].includes(req.action));
      return {ok:true,json:async()=>({result:req.action==="list"?{connections:revoked?[]:[c]}:{collections:["owned"],books:[remote]}})};
    };
    let saved={...structuredClone(data),books:[sample],settings:{...data.settings,trackReadingLog:false,hideRecommendations:true}};
    const testRepo={snapshot:()=>structuredClone(saved),edit:async(_,fn)=>{const next=structuredClone(saved);fn(next);saved=next;return structuredClone(saved)}};
    await act(async()=>{ui=renderer.create(React.createElement(Reader,{repo:testRepo,account:u,plan:{plan:"lifetime"}}))});
    await tap("Library");
    const bubble=ui.root.findAllByType("Pressable").find(x=>x.props.accessibilityLabel==="View Thoughts And Feelings · The Last Page");
    assert(bubble);
    await act(async()=>bubble.props.onPress());
    assert(button("My thoughts")&&button("Thoughts And Feelings"));
    await tap("Close");
    assert(!button("My thoughts")&&ui.root.findAllByType("Pressable").some(p=>p.props.accessibilityLabel==="Library Source"));
    assert.deepEqual(calls,[]);
    stub.AppState.currentState="active";
    await pressLabel("Library Source");await tap("All Libraries");
    assert(button("North Library")&&button("Exact edition")&&!button("Remote private note"));
    const inline=ui.root.findAllByType("Pressable").filter(n=>n.props.accessibilityLabel?.startsWith("Matching "));
    assert(inline.some(n=>n.props.accessibilityLabel==="Matching Books · Exact edition"));
    const authorButton=inline.find(n=>n.props.accessibilityLabel==="Matching Authors · "+sample.author);
    assert(authorButton);
    let stopped=false;
    await act(async()=>authorButton.props.onPress({stopPropagation(){stopped=true}}));
    assert(stopped);
    console.log("PASS inline matching books and authors, author tap isolated from opening details");
    assert(button("Exact edition")&&!button("The Last Page"));
    await tap("‹ Back");
    assert.deepEqual(calls,["list","view"]);
    await tap("The Last Page");
    assert(button("Connected Library Match")&&button("55%")&&button("Verification Required")); // The same ISBN with conflicting title/author is no longer an exact match.
    await tap("Manage Matching Books");
    assert(button("North Library")&&button("Verify & Link")&&button("55% · Verification Required"));
    // Conflicting metadata requires explicit confirmation; merely opening or
    // cancelling the dialog must not create a link or re-query shared access.
    const previousMatchAlert=stub.Alert.alert;
    let matchPrompt;
    stub.Alert.alert=(title,message,actions)=>{matchPrompt={title,message,actions}};
    async function confirmUncertainMatch(){
      matchPrompt=null;
      await tap("Verify & Link");
      assert.equal(matchPrompt?.title,"Verify This Match");
      assert(matchPrompt.actions.some(x=>x.text==="Cancel"));
      assert(matchPrompt.actions.some(x=>x.text==="Confirm Match"));
      await act(async()=>{await matchPrompt.actions.find(x=>x.text==="Confirm Match").onPress()});
    }
    try {
      const beforePrompt=calls.slice();
      await tap("Verify & Link");
      assert.equal(matchPrompt?.title,"Verify This Match");
      const cancel=matchPrompt.actions.find(x=>x.text==="Cancel");
      assert(cancel);
      await act(async()=>{await cancel.onPress?.()});
      assert.deepEqual(saved.books[0].matchingLinks||[],[]);
      assert.deepEqual(calls,beforePrompt);
      await confirmUncertainMatch();
      assert.deepEqual(saved.books[0].matchingLinks,[{source:c.id,id:"book1"}]);
      assert(!JSON.stringify(saved).includes("Remote private note"));
      await tap("Remove Link");
      revoked=true;
      await confirmUncertainMatch();
    } finally {stub.Alert.alert=previousMatchAlert;}
    assert.deepEqual(saved.books[0].matchingLinks,[]);
    assert(!button("Exact edition"));
    assert.deepEqual(calls,["list","view","list","view","list"]);
    revoked=false;
    await tap("Refresh Shared Libraries");
    assert(button("Exact edition"));
    await visibility("background");
    assert(!button("Exact edition")&&!button("North Library"));
    const beforeResume=calls.length;
    await visibility("active");
    assert(!button("Exact edition")&&calls.length===beforeResume);
    revoked=true;
    await tap("Refresh Shared Libraries");
    assert(!button("Exact edition")&&calls.length===beforeResume+1);
    console.log("PASS shared titles expire on background, resume stays private and refresh respects withdrawn access");
    await act(async()=>ui.unmount());
    assert.equal(listeners.size,0);
    stub.AppState.addEventListener=priorListener;
    ui=originalUI;
    global.fetch=savedFetch;
    stub.AppState.currentState=oldState;
    console.log("PASS reader thoughts overlay, combined library, author navigation, reused pages, link, remove and revoke");
  }
  {
    const previous=stub.Linking;
    const opened=[],visits=[];
    stub.Linking={openURL:async url=>opened.push(url)};
    const {DetailFixture}=load("detailFixture.jsx");
    const {updateEdition,editionType}=load("edition.js");
    const book={id:"a",owned:true,title:"Listening",rating:3.74,format:"Audiobook",noISBN:true,pages:123,currentPage:4,readings:[{started:"2026-01-01",note:"First listen"},{started:"2026-04-01"}]};
    const data={books:[book],settings:{trackReadingLog:false,seriesSets:[{id:"box",isbn:"0306406152",name:"Shelf Box",members:[{bookId:"a"}]},{id:"series",name:"Reading Order",kind:"series",members:[{bookId:"a"}]}]}};
    const visit=(...args)=>visits.push(args);
    async function renderDetails(props={}){
      await act(async()=>{ui=renderer.create(React.createElement(DetailFixture,{data,visit,...props}))});
    }
    for (const theme of ["Lavender","Midnight"]) {
      data.settings.theme=theme;
      book.genres=theme==="Lavender"?["Fantasy"]:["Historical Fantasy","Cozy Mystery","Science Fiction"];
      await renderDetails();
      const genre=button(book.genres.join(", "));
      assert(genre,"Book Details displays the selected genres");
      assert.equal(Object.assign({},...[genre.props.style].flat()).textAlign,"right");
      assert.equal(genre.props.testID,"detail-value");
      let valueColumn=genre.parent;
      while(valueColumn && valueColumn.props.style?.alignItems!=="stretch")valueColumn=valueColumn.parent;
      assert(valueColumn && valueColumn.props.style.flex===1 && valueColumn.props.style.minWidth===0,"Genre uses the measured right-aligned value column");
      assert.equal(valueColumn.parent.props.style.flexDirection,"row","Genre remains beside its label even when long");
      const partial=ui.root.findByProps({testID:"rating-portion"});
      assert.equal(partial.props.style.width,44*0.75);
      assert.equal(partial.findAllByType("Path")[0].props.fill,rules.themes[theme][theme==="Midnight"?1:0]);
      await act(async()=>ui.unmount());
    }
    delete data.settings.theme;
    await renderDetails();
    assert(button("Personal Rating · 3.75 / 5.00"));
    assert(button("No ISBN Issued")&&button("First listen")&&!button("Total Pages")&&!button("Current Page")&&!button("Log Reading"));
    assert(button("Boxed Set")&&button("Series Checklist"));
    await tap("Reading Order");
    assert.deepEqual(visits.pop(),["Series / Boxed Set",{id:"series"}]);
    await tap("Shelf Box");
    assert.deepEqual(visits.pop(),["Boxed Set Details",{id:"box"}]); // Read-only viewer, not editor.
  pinned("Edit", "Add Audiobook Link");
    await tap("Add Audiobook Link");
    const field="Paste the HTTPS share link for this edition";
  pinned("Save", "Cancel");
    await enter(field,"https://user:pass@example.org/");
    assert(button("Use a complete HTTPS link without login details."));
    const url="https://example.org/title/123?listen=1";
    await enter(field,url);
    await tap("Save");
    assert.equal(book.editionUrl,url);
    await tap("Open Audiobook");
    assert.deepEqual(opened,[url]);
    await act(async()=>ui.unmount());
    await renderDetails({list:true});
    await act(async()=>ui.root.findByProps({accessibilityLabel:"Open Audiobook · Listening"}).props.onPress());
    assert.deepEqual(opened,[url,url]);
    await act(async()=>ui.unmount());
    await renderDetails();
    await tap("Edit Link");
    await enter(field,"");
    await tap("Save");
    assert(!("editionUrl" in book)&&button("Add Audiobook Link"));
    await act(async()=>ui.unmount());
    for(const invalid of ["http://example.org","https://user@example.org","javascript:hello","https://example.org/"+"a".repeat(2050)])
      assert.throws(()=>updateEdition(data,book,invalid),/HTTPS/);
    assert.throws(()=>updateEdition(data,{...book,editionUrl:url},url),/changed/);
    for(const diff of [{borrowed:true},{owned:false},{format:"Hardcover"},{sourceId:"shared"}])assert(!editionType({...book,...diff}));
    book.format="Kindle eBook";
    await renderDetails();
    assert(button("Add eBook Link"));
    await act(async()=>ui.unmount());
    await renderDetails({limited:true});
    assert(button("Reading Dates")&&!button("First listen")&&!button("Reading Order")&&!button("Add eBook Link"));
    await act(async()=>ui.unmount());
    ui=originalUI;
    stub.Linking=previous;
    console.log("PASS Book Details edition link add, open, remove, library shortcut, set links and limited history");
  }
  {
    const {watchReadingPrompt}=load("readingPrompt.js");
    const seen={current:""},shown=[],days=new Map(),answers={};
    let listener,callback,delay,blocked=false;
    const state={currentState:"active",addEventListener(_,fn){listener=fn;return {remove(){listener=null}}}};
    const change=s=>{state.currentState=s;listener(s)};
    let now=new Date(2026,11,14,19,59,59);
    const close=watchReadingPrompt({state,seen,days,answers,blocked:()=>blocked,
      show:d=>shown.push(d),now:()=>now,schedule:(fn,ms)=>{callback=fn;delay=ms;return 1},cancel:()=>callback=null});
    assert.equal(delay,1000);
    assert(!shown.length);
    change("background");
    assert(!callback);
    now=new Date(2026,11,14,20,5);
    blocked=true;
    change("active");
    assert(!shown.length);
    blocked=false;
    change("active");
    change("active");
    assert.deepEqual(shown,["2026-12-14"]);
    now=new Date(2026,11,15,0);
    callback();
    assert.equal(shown.length,1);
    days.set("2026-12-15",new Set());
    now=new Date(2026,11,15,20);
    callback();
    assert.equal(shown.length,1);
    answers["2026-12-16"]="later";
    now=new Date(2026,11,17,8);
    change("active");
    assert.equal(shown[1],"2026-12-16");
    now=new Date(2026,11,17,20);
    callback();
    assert.equal(shown.length,2);
    answers["2026-12-16"]="no";
    change("active");
    assert.equal(shown[2],"2026-12-17");
    close();
    assert(!listener&&!callback);
    console.log("PASS evening reading prompt, background, resume, missed day, suppression and timer cleanup");
  }
  {
    const {LoanFixture}=load("loanFixture.jsx");
    const {loanPage,mergeLoanPage}=load("loanPages.js");
    const savedFetch=global.fetch;
    const account={uid:"test",getIdToken:async()=>"fixture"};
    const initial={direction:"borrowing",loanId:"older"};
    const data={settings:{},books:[]};
    const reads=[];
    const loan={id:"older",direction:"lending",book:{title:"Older title",format:"Paperback"},status:"requested"};
    global.fetch=async(url,opts)=>{
      assert(url.endsWith("/libraryProfileConnections"));
      const req=JSON.parse(opts.body).data;
      reads.push(req);
      return {ok:true,json:async()=>({result:req.action==="loanGet"?{loan}:{loans:[{...loan,id:"first",book:{title:"First title"}}],next:req.after?"":"next"}})};
    };
    await assert.rejects(readConnection(account,{action:"loanGet",id:"../bad"}));
    await act(async()=>{ui=renderer.create(React.createElement(LoanFixture,{account,initial,data}))});
    assert.deepEqual(reads,[{action:"loanGet",id:"older"}]);
    assert(button("Approve")&&button("Older title")&&!button("Withdraw Request"));
    const loanPills=()=>ui.root.findAllByType("Pressable").filter(n=>["loan-filter","loan-action"].includes(n.props.testID));
    assert.equal(loanPills().length,5);
    assert(loanPills().every(n=>{const s=n.props.style({pressed:false});return s.minHeight===26&&s.borderRadius===13}));
    await tap("History");assert(!button("Older title"));
    await tap("Active");assert(button("Older title"));await tap("All");
    assert.equal(loanPills().filter(n=>n.props.accessibilityState.selected).length,1);
    const loanChoices=ui.root.findAllByProps({testID:"loan-direction"});
    assert.equal(loanChoices.length,2);assert(loanChoices[1].props.accessibilityState.selected);
    await tap("Show All Loans");
    assert(button("First title")&&!button("Older title"));
    await tap("Show More");
    assert.deepEqual(reads.slice(1),["","next"].map(after=>({action:"loanList",direction:"lending",after})));
    assert(!button("Show More"));
    await tap("Borrowing");
    assert(ui.root.findAllByProps({testID:"loan-direction"})[0].props.accessibilityState.selected);
    assert.equal(reads.at(-1).direction,"borrowing");
    await act(async()=>ui.unmount());
    ui=originalUI;
    global.fetch=savedFetch;
    assert.throws(()=>mergeLoanPage([],{next:"x",loans:[]},new Set(["x"])),/Refresh/);
    assert.equal(mergeLoanPage([loan],{loans:[{...loan,status:"approved"}]},new Set())[0].status,"approved");
    for(const rejected of [true,false]){
      const fallback=await loanPage(account,"borrowing","gone","",null,async(_,req)=>{
        if(req.action==="loanGet"){if(rejected)throw Error("gone");return {loan}}
        return {loans:[]};
      });
      assert(!fallback.focused&&!fallback.loans.length);
    }
    const ctl=new AbortController();
    let n=0;
    await assert.rejects(loanPage(account,"borrowing","gone","",ctl.signal,async()=>{n++;ctl.abort();throw Error("cancel")}));
    assert.equal(n,1);
    console.log("PASS compact loan actions and filters, targeted notification, lender role, Show All, paging, cancellation and missing reference fallback");
  }
  {
    const {SharedFixture}=load("sharedFixture.jsx");
    const savedFetch=global.fetch, state=stub.AppState.currentState;
    stub.AppState.currentState="active";
    const account={uid:"test",getIdToken:async()=>"fixture"};
    const context={id:"a".repeat(64),direction:"incoming",status:"accepted",collections:["owned"],cursor:"second"};
    const book={isbn:"0306406152",title:"Test",author:"Author",owned:true};
    const data={books:[{...book,id:"1"},{...book,id:"2"}],settings:{}};
    let expired=false,authorized=true;
    const reads=[];
    global.fetch=async(url,opts)=>{
      const req=JSON.parse(opts.body).data;
      reads.push(req.action);
      if(req.action==="view")assert.equal(req.cursor,"second");
      return {ok:true,json:async()=>({result:{connections:authorized?[context]:[],books:[book],collections:["owned"]}})};
    };
    await act(async()=>{ui=renderer.create(React.createElement(SharedFixture,{account,context,data,book,expire:()=>expired=true}))});
    await tap("Copy 2 · 0306406152");
    await tap("Add to TBR");
    assert(button("Already on TBR"));
    assert(!data.books[0].tbr&&data.books[1].tbr);
    authorized=false;
    await tap("Add to Wishlist");
    assert(expired&&!data.books[1].wishlist);
    assert.deepEqual(reads,["list","view","list"]);
    await act(async()=>ui.unmount());
    ui=originalUI;
    global.fetch=savedFetch;
    stub.AppState.currentState=state;
    console.log("PASS shared list controls, second-page copy choice and permission withdrawal");
  }
  {
    const initialFetch=global.fetch;
    const initialImage=stub.Image;
    const deletes=[];
    const jpg=require("jpeg-js").encode({width:80,height:120,data:Buffer.alloc(80*120*4,100)},92).data;
    const calls=[],sizeCalls=[];
    global.fetch=async (url,opts)=>{
      calls.push(url);
      if(url==="https://openlibrary.org/isbn/9780306406157.json"){
        assert.equal(opts.credentials,"omit");
        return new Response(JSON.stringify({key:"/books/OL12M",isbn_10:["0306406152"],covers:[123,456]}));
      }
      return new Response(jpg);
    };
    stub.Image=Object.assign(props=>React.createElement("Image",props),{getSize:async url=>{sizeCalls.push(url);return {width:640,height:960};}});
    mocks["expo-file-system"]={Paths:{cache:"cache"},File:class{
      constructor(...parts){this.uri=parts.join("/")}
      create(){}
      write(bytes){assert.equal(bytes.length,jpg.length)}
      delete(){deletes.push(this.uri)}
    }};
    mocks["expo-image-manipulator"]={SaveFormat:{JPEG:"jpeg"},manipulateAsync:async()=>({
      uri:"resized",base64:jpg.toString("base64")
    })};
    const art=load("catalogArt.js");
    const ebook={id:"e",title:"Too Wrong",author:"I A Dice",format:"Kindle eBook",noISBN:true,isbn:"",asin:"B0BLG2Q3S4",cover:""};
    const controller=new AbortController();
    const queried=[];
    const coverChoice={url:"https://covers.openlibrary.org/b/id/123-M.jpg",size:100000};
    const result=await art.findOnlineArt(ebook,controller.signal,{
      recover:async b=>b.cover?coverChoice:null,
      lookup:async (_account,query,mode)=>{queried.push([query,mode]);return {rows:[
        {...ebook,asin:"B000000000",title:"Unrelated",cover:coverChoice.url},
        {...ebook,cover:coverChoice.url}
      ]}}
    });
    assert.deepEqual(queried,[[ebook.asin,"asin"]]);
    assert.deepEqual(result,coverChoice);
    assert(art.hasCoverSearchIdentity(ebook));
    assert.equal(art.applyArt(ebook,ebook,coverChoice).isbn,"");
    assert.equal(art.applyArt(ebook,ebook,coverChoice).asin,ebook.asin);
    const changedTitle={...ebook,title:"Other"};
    assert.equal(art.applyArt(changedTitle,ebook,coverChoice),changedTitle);
    controller.abort();
    assert.equal(await art.findOnlineArt(ebook,controller.signal,{recover:async()=>null,lookup:async()=>{throw Error("cancelled should never call provider")}}),null);
    const {CoverFixture}=load("coverFixture.jsx");
    const saved={id:"a",isbn:"0306406152",cover:"data:image/jpeg;base64,custom"};
    let draft=saved;
    await act(async()=>{
      ui=renderer.create(React.createElement(CoverFixture,{book:saved,set:fn=>draft=fn(draft)}));
    });
    assert.equal(calls.length,0);
    assert(button("Choose Cover")&&!button("Find Cover Online"),"Existing artwork must offer Choose Cover");
    await tap("Choose Cover");
    assert(button("Choose Cover"));
    assert(button("Use cover 1")&&button("Use cover 2"));
    assert.equal(saved,draft);
    await tap("Cancel");
    assert.equal(saved,draft);
    await tap("Choose Cover");
    await tap("Use cover 2");
    assert.equal(draft.cover,"https://covers.openlibrary.org/b/id/456-L.jpg?default=false");
    assert.equal(saved.cover,"data:image/jpeg;base64,custom");
    assert.equal(calls.filter(url=>url.includes("openlibrary.org/isbn/")).length,1);
    assert.equal(deletes.length,0,"direct Open Library covers must not be copied into temporary images");
    await act(async()=>ui.unmount());
    draft={...saved,cover:""};
    await act(async()=>{
      ui=renderer.create(React.createElement(CoverFixture,{book:draft,set:fn=>draft=fn(draft),automatic:true}));
    });
    assert.equal(draft.cover,"https://covers.openlibrary.org/b/isbn/9780306406157-L.jpg?default=false");
    assert(sizeCalls.includes(draft.cover));
    await act(async()=>ui.unmount());
    draft={...saved,cover:""};
    const emptyDraft=draft;
    await act(async()=>{
      ui=renderer.create(React.createElement(CoverFixture,{book:draft,set:fn=>draft=fn(draft)}));
    });
    assert(button("Find Cover Online")&&!button("Choose Cover"),"Missing artwork must offer Find Cover Online");
    await tap("Find Cover Online");
    assert(button("Use cover 1")&&button("Use cover 2"));
    assert.equal(draft,emptyDraft,"Finding a cover for an existing book must never save automatically");
    await tap("Cancel");
    assert.equal(draft,emptyDraft);
    // Retain the earlier cleanup regression for the separate legacy provider.
    const legacy=await art.recoverArt({isbn:"0306406152"},new AbortController().signal);
    assert.equal(legacy.url,"https://images.penguinrandomhouse.com/cover/9780306406157");
    assert.equal(deletes.length,2);
    await act(async()=>ui.unmount());
    delete mocks["expo-file-system"];
    delete mocks["expo-image-manipulator"];
    stub.Image=initialImage;
    global.fetch=initialFetch;
    ui=originalUI;
    console.log("PASS simulated direct large cover variants, cancel, explicit choice, no copies, legacy JPEG cleanup and automatic recovery");
  }

  {
    const beforeOS=stub.Platform.OS,oldPicker=mocks["expo-image-picker"],oldDoc=mocks["expo-document-picker"];
    const launches=[],files=[],uri="file:///cache/cover.jpg";
    let answer={canceled:false,assets:[{uri,type:"image",fileSize:1024}]};
    mocks["expo-image-picker"]={launchImageLibraryAsync:async opts=>{launches.push(opts);return answer}};
    mocks["expo-document-picker"]={getDocumentAsync:async opts=>{files.push(opts);return {canceled:false,assets:[{uri:"blob:web",size:1024}]}}};
    try{
      const {choosePhoto}=load("choosePhoto.js");
      const {selectImage}=load("Photos.jsx");
      for(const platform of ["android","ios"]){
        stub.Platform.OS=platform;
        const selected=[];await selectImage(uri=>selected.push(uri));
        assert.deepEqual(selected,[uri]);
        assert.deepEqual(launches.at(-1).mediaTypes,["images"]);
        assert.equal(launches.at(-1).allowsMultipleSelection,false);
        assert.equal(launches.at(-1).allowsEditing,false);
      }
      assert.equal(files.length,0);
      answer={canceled:true,assets:null};assert.equal(await choosePhoto(),null);
      answer={canceled:false,assets:[{uri,fileSize:24*1024*1024}]};await assert.rejects(choosePhoto(),/22.5 MB/);
      answer={canceled:false,assets:[{uri,type:"video",fileSize:1024}]};await assert.rejects(choosePhoto(),/Choose a photo/);
      stub.Platform.OS="web";assert.equal(await choosePhoto(),"blob:web");assert.equal(files[0].type,"image/*");
      console.log("PASS Android and iOS photo-library picker, image-only, crop handoff, cancellation, size guard and browser upload");
    }finally{
      stub.Platform.OS=beforeOS;
      if(oldPicker)mocks["expo-image-picker"]=oldPicker;else delete mocks["expo-image-picker"];
      if(oldDoc)mocks["expo-document-picker"]=oldDoc;else delete mocks["expo-document-picker"];
    }
  }

  const Scanner = load("../port/camera/ISBNScanner.jsx").default;
  stub.AppState.currentState = "active";
  const mountScanner = () => act(async () => {
    ui = renderer.create(React.createElement(Scanner, {onScan: () => assert.fail("unexpected scan")}));
  });
  await mountScanner();
  const preview = () => ui.root.findByType("MockCamera").props;
  const frame = n => act(async () => preview().frameProcessor(new Uint8Array(1296).fill(n)));
  assert.equal(preview().torch,"off");
  assert(!preview().frameProcessor);
  await tap("2× zoom");assert.equal(preview().zoom,2);
  await tap("3× zoom");assert.equal(preview().zoom,3);
  await tap("1× zoom");assert.equal(preview().zoom,1);
  await tap("Flash Off");
  for (const n of [10, 10, 35, 10, 10]) await frame(n);
  assert.equal(preview().torch,"off");
  await frame(34);
  assert.equal(preview().torch,"on");
  await tap("Flash Auto");
  assert.equal(preview().torch,"on");
  await tap("Flash On");
  assert.equal(preview().torch,"off");
  await act(async () => ui.unmount());
  await mountScanner();
  assert(button("Flash Off"));
  await tap("Flash Off");
  await act(async () => preview().onError());
  assert(button("Restarting camera…"));
  await act(async () => new Promise(resolve => setTimeout(resolve,720)));
  assert(!preview().frameProcessor);
  await act(async () => preview().onError());
  await tap("Retry Camera");
  assert.equal(preview().torch,"off");
  await act(async () => ui.unmount());
  const oldManipulator=mocks["expo-image-manipulator"];
  let resumeImage, resumeEdges, savedPhoto, savedActions;
  const raw={width:3000,height:4000,release(){}};
  const resized={width:1440,height:1920,release(){},saveAsync:async()=>({uri:"file:///sharp.jpg",width:1440,height:1920,base64:"test"})};
  mocks["expo-image-manipulator"]={
    SaveFormat:{JPEG:"jpeg"},
    ImageManipulator:{manipulate:()=>({
      small:false,resize(dim){assert.equal(dim.height,1920);this.small=true},
      renderAsync(){return this.small?resized:new Promise(resolve=>{resumeImage=()=>resolve(raw)})},
      release(){}
    })},
    manipulateAsync:async(uri,actions)=>{
      if(actions[0]?.resize?.height===360) return new Promise((resolve,reject)=>{resumeEdges=()=>reject(Error("No edges"))});
      savedActions=actions;
      return {base64:"saved"};
    }
  };
  {
    const {default:PhotoPreview,photoDisplaySources,cropDecodeTooSmall}=load("../port/camera/PhotoPreview.jsx");
    assert(cropDecodeTooSmall({width:5,height:8},{width:300,height:400},{width:1200,height:1600}));
    assert(!cropDecodeTooSmall({width:400,height:300},{width:300,height:400},{width:1200,height:1600}));
    assert(!cropDecodeTooSmall({width:100,height:120},{width:300,height:400},{width:100,height:120}));
    const oldOS=stub.Platform.OS;
    stub.Platform.OS="ios";
    const image={uri:"file:///normalized.jpg",base64:"/9j/fixture",displayUri:"file:///original.jpg",displayTurn:0};
    assert.equal(photoDisplaySources(image)[0],image.displayUri);
    let cropPreview;
    await act(async()=>{cropPreview=renderer.create(React.createElement(PhotoPreview,{image,style:{width:100,height:150}}))});
    assert.equal(cropPreview.root.findByType("Image").props.source.uri,image.displayUri);
    await act(async()=>cropPreview.root.findByType("Image").props.onError());
    assert.equal(cropPreview.root.findByType("Image").props.source.uri,"data:image/jpeg;base64,/9j/fixture");
    await act(async()=>cropPreview.update(React.createElement(PhotoPreview,{image:{...image,displayTurn:90},style:{width:100,height:150}})));
    assert.equal(cropPreview.root.findByType("Image").props.style.width,150);
    assert.deepEqual(cropPreview.root.findByType("Image").props.style.transform,[{rotate:"90deg"}]);
    await act(async()=>cropPreview.unmount());
    stub.Platform.OS=oldOS;
    console.log("PASS iOS crop editor prefers known-visible original photo and rotates its display independently");
  }
  const CoverCamera = load("../port/camera/CoverCamera.jsx").default;
  const exposures = [];
  const fakeCamera = {takePhoto: async ({flash}) => {
    exposures.push(flash);
    throw Error("Simulated shutter failure");
  }};
  const alertBefore = stub.Alert.alert;
  stub.Alert.alert = title => assert.equal(title, "Photo unavailable");
  await act(async () => {
    ui = renderer.create(React.createElement(CoverCamera, {onApply:value=>{savedPhoto=value}}), {
      createNodeMock: node => node.type === "MockCamera" ? fakeCamera : null,
    });
  });
  await act(async () => preview().onStarted());
  await tap("Flash Off");
  await tap("Take Photo");
  await tap("Flash Auto");
  await tap("Take Photo");
  await tap("Light On");
  assert(!button("Flash On"));
  await tap("Take Photo");
  assert.deepEqual(exposures, ["auto","on","off"]);
  fakeCamera.takePhoto=async()=>({path:"/captured.jpg"});
  await act(async()=>{
    let btn=button("Take Photo");
    while(!btn.props.onPress)btn=btn.parent;
    btn.props.onPress();
    await new Promise(r=>setTimeout(r,55));
  });
  assert(button("Photo captured · You can move now"));
  assert.equal(ui.root.findAllByType("MockCamera").length,0);
  assert.equal(ui.root.findByType("Image").props.source.uri,"file:///captured.jpg");
  await act(async()=>resumeImage());
  assert(button("Finding cover edges…"));
  assert.equal(ui.root.findByType("Image").props.source.uri,"file:///sharp.jpg");
  await act(async()=>resumeEdges());
  assert(button("Drag the corners or sides to frame the book"));
  assert.equal(ui.root.findByType("Image").props.source.uri,"file:///sharp.jpg");
  await tap("Use Full Photo");
  assert.equal(ui.root.findByType("Image").props.source.uri,"file:///sharp.jpg");
  await act(async()=>ui.root.findByProps({accessibilityLabel:"Zoom crop preview"}).props.onPress({nativeEvent:{locationX:50,locationY:80}}));
  assert(button("Tap to fit the photo"));
  await tap("Rotate 90°");
  assert.deepEqual(savedActions,[{rotate:90}]);
  assert.equal(ui.root.findByType("Image").props.source.uri,"data:image/jpeg;base64,saved");
  await tap("Adjust Crop");
  await tap("Use Crop");
  assert.equal(savedPhoto,undefined);
  await tap("Use Photo");
  assert.equal(savedActions[0].resize.height,800);
  assert.equal(savedPhoto,"data:image/jpeg;base64,saved");
  await act(async()=>ui.unmount());
  savedPhoto=undefined;savedActions=undefined;
  let edgeScans=0;
  const encodePhoto=mocks["expo-image-manipulator"].manipulateAsync;
  mocks["expo-image-manipulator"].manipulateAsync=async(uri,actions)=>{
    if(actions[0]?.resize?.height===360) edgeScans++;
    assert(!actions.some(action=>action.crop),"Non-cover photo was cropped automatically");
    return encodePhoto(uri,actions);
  };
  await act(async()=>{ui=renderer.create(React.createElement(CoverCamera,{detectEdges:false,onApply:value=>{savedPhoto=value}}),{createNodeMock:node=>node.type==="MockCamera"?fakeCamera:null});});
  assert(!preview().frameProcessor);
  assert(!button("Auto Capture"));
  await act(async()=>preview().onStarted());
  await act(async()=>{let btn=button("Take Photo");while(!btn.props.onPress)btn=btn.parent;btn.props.onPress();await new Promise(r=>setTimeout(r,55));});
  await act(async()=>resumeImage());
  assert(button("Review full photo"));
  assert(button("Adjust Crop"));
  assert(!button("Use Crop"));
  await tap("Use Photo");
  assert.equal(edgeScans,0);
  assert.deepEqual(savedActions,[{resize:{height:800}}]);
  assert.equal(savedPhoto,"data:image/jpeg;base64,saved");
  await tap("Adjust Crop");
  assert(button("Drag the corners or sides to crop manually"));
  console.log("PASS non-cover capture preserves framing, skips edge detection, and offers optional manual crop");
  if(oldManipulator)mocks["expo-image-manipulator"]=oldManipulator;else delete mocks["expo-image-manipulator"];
  console.log("PASS frozen capture before processing, edge failure recovery, high-resolution review, zoom and bounded save");
  await act(async () => ui.unmount());
  stub.Alert.alert = alertBefore;
  console.log("PASS cover shutter auto/on, torch override and failed capture recovery");
  {
    // Reproduce the reported iOS crop error: ImageManipulator cannot read
    // an HTTPS path. The actual editor must stage and reuse a local image.
    const oldOS=stub.Platform.OS,oldFS=mocks["expo-file-system"],oldImage=mocks["expo-image-manipulator"],oldFetch=global.fetch;
    const existing="file:///cache/persistent-cover.img", url="https://covers.openlibrary.org/b/id/8503012-L.jpg";
    const jpg=new Uint8Array([255,216,255,224,10,20,30,255,217]);
    const visibleJpeg=Buffer.from(require("jpeg-js").encode({width:2,height:2,data:Buffer.from([200,0,0,255,0,180,0,255,0,0,190,255,240,220,60,255])},92).data).toString("base64");
    const badJpg=new Uint8Array([255,216,255,224,0,0,0,255,217]);
    const files=new Map(),inputs=[],alerts=[],requests=[];
    const path=(...parts)=>parts.map(part=>part?.uri||part).join("/");
    class File{
      constructor(...parts){this.uri=path(...parts)}
      get exists(){return files.has(this.uri)}
      get size(){return files.get(this.uri)?.length||0}
      async bytes(){if(!this.exists)throw Error("missing");return files.get(this.uri)}
      create(){files.set(this.uri,new Uint8Array())}
      write(bytes){files.set(this.uri,bytes)}
      delete(){files.delete(this.uri)}
    }
    mocks["expo-file-system"]={File,Paths:{cache:"file:///cache"}};
    mocks["expo-image-manipulator"]={
      SaveFormat:{JPEG:"jpeg"},
      ImageManipulator:{manipulate:uri=>{
        inputs.push(uri);
        return {rotate(){},resize(){},async renderAsync(){
          // Same rule as iOS native ImageManipulator.
          if(stub.Platform.OS==="ios"){
            assert(uri.startsWith("file:///cache/ttc-crop-")||uri.startsWith("file:///device/"),"HTTP was incorrectly passed to iOS ImageManipulator");
            if(uri.startsWith("file:///cache/")&&files.get(uri)?.[4]===0)throw Error("Corrupt file");
          }
          return {width:300,height:450,release(){},async saveAsync(){return {uri:"file:///normalized.jpg",width:300,height:450,base64:visibleJpeg}}};
        },release(){}};
      }},
      manipulateAsync:async(uri,actions)=>{
        if(actions[0]?.resize?.height===360)throw Error("No edges");
        return {base64:"cropped",uri:"file:///saved.jpg"};
      }
    };
    let mode="good",applyCount=0,closed=0,aborted=false;
    global.fetch=async(uri,opts)=>{
      requests.push(uri);assert.equal(opts.credentials,"omit");assert.equal(uri,url);
      if(mode==="pending")return new Promise((resolve,reject)=>opts.signal.addEventListener("abort",()=>{aborted=true;reject(Error("aborted"))}));
      if(mode==="error")return {ok:false,headers:{get:()=>null}};
      if(mode==="oversize")return {ok:true,headers:{get:()=>String(30*1024*1024)},arrayBuffer:async()=>assert.fail("oversized photo should not be read")};
      return {ok:true,headers:{get:()=>String(jpg.length)},arrayBuffer:async()=>jpg.buffer};
    };
    const CropEditor=load("../port/camera/CoverCamera.jsx").default;
    const layoutCrop=async(id="cover-crop-viewport")=>{
      const viewport=ui.root.findAllByProps({testID:id}).find(n=>n.type==="View");
      if(viewport)await act(async()=>viewport.props.onLayout({nativeEvent:{layout:{width:320,height:440}}}));
    };
    const mountCrop=async(source,cache)=>{
      await act(async()=>{ui=renderer.create(React.createElement(CropEditor,{
        source,getCachedSource:cache, onApply:()=>applyCount++,onClose:()=>closed++}));});
      if(stub.Platform.OS==="ios"&&ui.root.findAllByProps({testID:"cover-crop-viewport"}).length){
        assert.equal(ui.root.findAllByType("Image").length,0,"do not decode an iOS crop image at a zero-size initial layout");
        await layoutCrop();
      }
    };
    const closeCrop=async()=>act(async()=>ui.unmount());
    const staged=()=>[...files.keys()].filter(uri=>uri.includes("ttc-crop-"));
    try{
      stub.Platform.OS="ios";stub.Alert.alert=(title,detail)=>alerts.push([title,detail]);
      files.set(existing,jpg);
      await mountCrop(url,async()=>existing);
      assert(button("Use Crop"));assert.equal(requests.length,0);assert.equal(staged().length,1);
      assert.equal(inputs.at(-1),staged()[0]);assert(inputs.at(-1).endsWith(".jpg"));
      assert.equal(ui.root.findByType("Image").props.source.uri,"data:image/jpeg;base64,"+visibleJpeg);
      assert.equal(ui.root.findAllByType("Svg").length,0,"iOS editor must not composite an SVG canvas over the photo");
      assert.equal(ui.root.findAllByProps({testID:"native-crop-edge"}).length,4);
      assert.equal(ui.root.findAllByProps({testID:"native-crop-handle"}).length,4);
      assert(ui.root.findByProps({testID:"ios-crop-photo-surface"}).findByType("Image").props.style.width>20);
      await act(async()=>ui.root.findByType("Image").props.onError());
      assert.equal(ui.root.findByType("Image").props.source.uri,"file:///normalized.jpg","iOS preview falls back to the independent file URI");
      await act(async()=>ui.root.findByType("Image").props.onError());
      assert(button("Photo preview unavailable. View the original or retake the photo."));
      await tap("View Original");
      assert.equal(ui.root.findByType("Image").props.source.uri,staged()[0]);
      await tap("Back to Crop");
      await layoutCrop();
      assert.equal(ui.root.findByType("Image").props.source.uri,"data:image/jpeg;base64,"+visibleJpeg,"returning to crop retries the image decoder");
      await tap("Freeform Crop (Angled / Irregular)");
      assert.equal(ui.root.findAllByType("Image").length,0);
      await layoutCrop("freeform-crop-viewport");
      assert.equal(ui.root.findAllByType("Svg").length,0);
      assert.equal(ui.root.findAllByProps({testID:"native-crop-handle"}).length,4);
      assert.equal(ui.root.findByType("Image").props.source.uri,"data:image/jpeg;base64,"+visibleJpeg);
      await tap("Switch to Standard Crop");
      await layoutCrop();
      assert.equal(ui.root.findAllByProps({testID:"native-crop-handle"}).length,4);
      assert(button("Use Crop"));
      console.log("PASS iOS photo preview waits for a measured viewport, native standard/freeform handles have no SVG canvas, file fallback and original photo review");
      await tap("Rotate 90°");assert(button("Use Crop"));assert.equal(requests.length,0);assert.equal(staged().length,1);
      await tap("Use Full Photo");assert(button("Use Photo"));assert.equal(applyCount,0);
      await tap("Use Photo");assert.equal(applyCount,1);
      await closeCrop();assert.equal(staged().length,0);assert(files.has(existing));
      files.set(existing,badJpg);
      await mountCrop(url,async()=>existing);
      assert(button("Use Crop"));assert.equal(requests.length,1);assert.equal(staged().length,1);
      await tap("Rotate 90°");assert.equal(requests.length,1);
      await tap("Cancel");assert.equal(closed,1);await closeCrop();
      assert.equal(staged().length,0);assert(files.has(existing));assert.equal(applyCount,1);
      // Missing cache and invalid/oversize network replies, with real retry.
      mode="error";await mountCrop(url,async()=>null);
      assert(button("Retry Photo"));assert.match(alerts.at(-1)[1],/online cover could not be opened/);
      mode="oversize";await tap("Retry Photo");assert(button("Retry Photo"));
      mode="good";await tap("Retry Photo");assert(button("Use Crop"));assert.equal(requests.length,4);
      await closeCrop();assert.equal(staged().length,0);
      await mountCrop("file:///device/photo.jpg");assert(button("Use Crop"));assert.equal(requests.length,4);await closeCrop();
      stub.Platform.OS="android";
      await mountCrop(url);assert(button("Use Crop"));assert.equal(inputs.at(-1),url);assert.equal(requests.length,4);await closeCrop();
      assert.equal(staged().length,0);assert(files.has(existing));
      // Both automatic and manual camera shutter paths converge on open().
      // Check the captured-photo source in the actual measured crop editor,
      // not merely a standalone PhotoPreview with mocked dimensions.
      stub.Platform.OS="ios";
      const cameraFixture={takePhoto:async()=>({path:"/device/captured.jpg"})};
      await act(async()=>{ui=renderer.create(React.createElement(CropEditor,{onApply:()=>applyCount++}),{createNodeMock:node=>node.type==="MockCamera"?cameraFixture:null})});
      await act(async()=>preview().onStarted());
      await tap("Auto Capture");
      await act(async()=>{
        let take=button("Take Photo");while(!take.props.onPress)take=take.parent;
        take.props.onPress();
        await new Promise(resolve=>setTimeout(resolve,90));
      });
      assert(button("Use Crop"));
      assert.equal(ui.root.findAllByType("Image").length,0);
      await layoutCrop();
      assert.equal(ui.root.findByType("Image").props.source.uri,"file:///device/captured.jpg");
      assert.equal(ui.root.findByType("Image").props.source.cache,"reload");
      // Emulate the user's blurred tiny image being reported as loaded,
      // rather than an error. Force the independent normalized JPEG.
      await act(async()=>ui.root.findByType("Image").props.onLoad({nativeEvent:{source:{width:5,height:8}}}));
      assert.equal(ui.root.findByType("Image").props.source.uri,"data:image/jpeg;base64,"+visibleJpeg);
      await act(async()=>ui.root.findByType("Image").props.onLoad({nativeEvent:{source:{width:300,height:450}}}));
      assert.equal(ui.root.findByType("Image").props.source.uri,"data:image/jpeg;base64,"+visibleJpeg);
      assert.equal(ui.root.findAllByType("Svg").length,0);
      await tap("View Original");assert.equal(ui.root.findByType("Image").props.source.uri,"file:///device/captured.jpg");
      await closeCrop();
      console.log("PASS iOS captured original retained under native crop outline with Auto Capture on; undersized decodes retry using full normalized JPEG");
      mode="pending";
      await mountCrop(url);
      assert(button("Opening Photo…"));await closeCrop();assert(aborted);
      assert.equal(staged().length,0);assert.equal(applyCount,1);
      console.log("PASS iOS online cover crop local staging, cached bytes, no duplicate rotation download, corrupt-cache recovery, network/size validation, retry, draft-only apply and cancellation, Android and local photos unchanged");
    }finally{stub.Platform.OS=oldOS;stub.Alert.alert=alertBefore;mocks["expo-file-system"]=oldFS;mocks["expo-image-manipulator"]=oldImage;global.fetch=oldFetch;}
  }
  stub.AppState.currentState = "background";
  ui = originalUI;
  console.log("PASS scanner default flash off, zoom presets, dark-frame threshold, automatic recovery, manual retry and fallback");
  {
    // Capture can hang indefinitely (particularly on web). Exercise real
    // onboarding buttons and their disabled props, not just handler calls.
    const oldCamera=mocks["expo-camera"], oldImage=mocks["expo-image-manipulator"], beforeUI=ui;
    mocks["expo-image-manipulator"]={SaveFormat:{PNG:"png",JPEG:"jpeg"},manipulateAsync:async(uri,actions)=>actions.length?{uri:"file:///cache/encoded-avatar.jpg",base64:"YWJj"}:{uri:"file:///cache/decoded-avatar.png",width:240,height:240}};
    let resolveCapture,captureOptions;
    mocks["expo-camera"]={
      Camera:{requestCameraPermissionsAsync:async()=>({granted:true})},
      CameraView:React.forwardRef(({onCameraReady,...props},ref)=>{
        React.useImperativeHandle(ref,()=>({takePictureAsync:opts=>new Promise(resolve=>{captureOptions=opts;resolveCapture=resolve})}));
        React.useEffect(()=>{onCameraReady()},[]);
        return React.createElement("View",props);
      })
    };
    const {Reader:NewReader}=load("App.jsx");
    const state={revision:0,books:[],settings:{onboardingComplete:false,goals:{},theme:"Lavender"}};
    const newRepo={snapshot:()=>structuredClone(state),edit:async(rev,change)=>{assert.equal(rev,state.revision);change(state);state.revision++;return structuredClone(state)}};
    const pressable=label=>{let x=button(label);assert(x,label);while(!x.props.onPress)x=x.parent;return x};
    const beginCapture=async()=>{
      await tap("Take Selfie");assert(!pressable("Take Photo").props.disabled);
      const frame=ui.root.findByProps({testID:"selfie-preview-frame"});assert.equal(frame.props.style.aspectRatio,1);
      assert.equal(frame.findByProps({testID:"selfie-face-guide"}).props.pointerEvents,"none");
      const camera=frame.findAllByType("View").find(n=>n.props.testID==="selfie-camera");assert.equal(camera.props.facing,"front");assert.equal(camera.props.mirror,true);
      await act(async()=>{void pressable("Take Photo").props.onPress()});assert.deepEqual(captureOptions,{skipProcessing:false});
      assert(pressable("Take Photo").props.disabled);
      assert(!pressable("Cancel").props.disabled);
    };
    try{
      await act(async()=>{ui=renderer.create(React.createElement(NewReader,{repo:newRepo,account:{uid:"new-profile-fixture",email:"reader@example.invalid",emailVerified:true},plan:{plan:"lifetime"},logout:()=>{}}))});
      assert(pressable("Continue").props.disabled);
      await enter("First Name","New");await enter("Last Name","Reader");
      assert(!pressable("Continue").props.disabled);
      await beginCapture();const firstCapture=resolveCapture;
      assert(!pressable("Continue").props.disabled&&!pressable("Sign Out").props.disabled);
      await tap("Cancel");assert(button("Choose Photo"));
      await beginCapture();const secondCapture=resolveCapture;
      await act(async()=>{firstCapture({uri:"file:///cache/canceled-photo.jpg"})});
      assert(pressable("Take Photo").props.disabled,"late canceled capture cannot unlock a newer capture");
      assert(!pressable("Continue").props.disabled);
      await tap("Continue");
      assert(button("Make It Yours"));
      assert.equal(state.settings.userProfile.firstName,"New");assert.equal(state.settings.userProfile.lastName,"Reader");assert.equal(state.settings.userProfile.photo,"");
      await act(async()=>{secondCapture({uri:"file:///cache/late-photo.jpg"})});
      assert.equal(state.settings.userProfile.photo,"");
      assert(!pressable("Start My Library").props.disabled);
      await tap("Start My Library");assert.equal(state.settings.onboardingComplete,true);assert(button("Library"));
      await act(async()=>ui.unmount());
      // Repeat with an actual completed camera operation; the validated
      // JPEG must be saved with the profile, not discarded on Continue.
      Object.assign(state,{revision:0,books:[],settings:{onboardingComplete:false,goals:{},theme:"Lavender"}});
      await act(async()=>{ui=renderer.create(React.createElement(NewReader,{repo:newRepo,account:{uid:"photo-profile-fixture",email:"photo@example.invalid",emailVerified:true},plan:{plan:"lifetime"},logout:()=>{}}))});
      await enter("First Name","Photo");await enter("Last Name","Reader");
      await beginCapture();
      await act(async()=>{resolveCapture({uri:"file:///cache/selected-avatar.jpg"})});
      assert(button("Remove Photo"));assert(!pressable("Remove Photo").props.disabled);
      const avatar=ui.root.findByProps({testID:"profile-avatar-circle"});assert.equal(avatar.props.style.overflow,"hidden");assert.equal(avatar.findByType("Image").props.resizeMode,"cover");
      assert(!pressable("Continue").props.disabled);
      await tap("Continue");assert.equal(state.settings.userProfile.photo,"data:image/jpeg;base64,YWJj");
      assert(button("Make It Yours"));await tap("Ocean");
      assert(ui.root.findAllByType("Safe").some(v=>v.props.style?.backgroundColor===rules.themes.Ocean[0]),"An explicitly selected theme previews immediately");
      await tap("Start My Library");assert.equal(state.settings.theme,"Ocean");
      assert.equal(state.settings.onboardingComplete,true);assert.equal(state.settings.userProfile.photo,"data:image/jpeg;base64,YWJj");
      await act(async()=>ui.unmount());
    } finally {mocks["expo-camera"]=oldCamera;mocks["expo-image-manipulator"]=oldImage;ui=beforeUI;}
    console.log("PASS new verified reader profile without photo, pending camera capture never blocks Continue or Sign Out, cancellation and late capture isolation, full library setup with and without a saved photo");
  }
  const first = {
    revision: 0,
    books: [],
    settings: { onboardingComplete: false, goals: {}, theme: "Midnight" },
  };
  const upgradeSample = {
    token: "demo:1",
    archive: null,
    record: {
      books: [{ id: "freeA", title: "A Free Book", owned: true }],
      settings: {
        goals: { [new Date().getFullYear()]: 2 },
        virtualShelves: ["Window"],
      },
    },
  };
  const setupRepo = {
    freeSource: async () => structuredClone(upgradeSample),
    snapshot: () => structuredClone(first),
    edit: async (rev, change) => {
      assert.equal(rev, first.revision);
      change(first);
      first.revision++;
      return structuredClone(first);
    },
  };
  await act(async () => {
    ui = renderer.create(
      React.createElement(Reader, {
        repo: setupRepo,
        account: { ...u, displayName: "Test Reader" },
        plan: { plan: "lifetime" },
      }),
    );
  });
  assert(button("Create Your Profile"));
  assert(ui.root.findAllByType("Safe").some(v=>v.props.style?.backgroundColor===rules.themes.Lavender[0]),"Profile onboarding renders Lavender even on a Midnight device");
  assert(!button("Library"));
  await tap("Continue");
  assert.equal(first.settings.userProfile.firstName, "Test");
  assert(button("Make It Yours"));
  assert(ui.root.findAllByType("Safe").some(v=>v.props.style?.backgroundColor===rules.themes.Lavender[0]),"Library onboarding initially renders Lavender");
  pinned("Start My Library", "Skip for Now", "Sign Out");
  await enter("Library Name", "My Books");
  await enter("Annual Reading Goal", "73");
  // No theme interaction: Lavender is the default selection.
  await tap("Start My Library");
  assert.equal(first.settings.libraryName, "My Books");
  assert.equal(first.settings.theme, "Lavender");
  assert.equal(first.settings.goals[new Date().getFullYear()], 73);
  assert(button("Library"));
  await act(async () => ui.unmount());
  await act(async () => {
    ui = renderer.create(
      React.createElement(Reader, {
        repo: setupRepo,
        account: u,
        plan: { plan: "lifetime" },
      }),
    );
  });
  await act(async () => ui.unmount());
  const past = new Date().getFullYear() - 1;
  first.years = {
    [past]: {
      year: past,
      state: "pending",
      goal: 2,
      rows: [
        {
          book: {
            id: "deleted",
            title: "Archived Title",
            pages: 213,
            format: "Paperback",
          },
          finished: past + "-02-01",
        },
      ],
    },
  };
  const mountYear = async () =>
    act(async () => {
      ui = renderer.create(
        React.createElement(Reader, {
          repo: setupRepo,
          account: u,
          plan: { plan: "lifetime" },
        }),
      );
    });
  await mountYear();
  await tap("Remind Me Later");
  assert(!button("Remind Me Later"));
  await act(async () => ui.unmount());
  await mountYear();
  assert(!button("Remind Me Later"));
  await tap("Goals");
  for(let y=new Date().getFullYear();y>past;y--)await pressLabel("Previous year");
  await tap("Preserve My Statistics");
  assert.equal(first.years[past].state, "locked");
  await tap("Archived Title");
  assert(!button("Edit"));
  await act(async () => ui.unmount());
  await act(async () => {
    ui = renderer.create(React.createElement(Reader, {
      repo: { ...setupRepo, mode: "free" }, account: u, plan: { plan: "free" },
    }));
  });
  await tap("Goals");
  assert(button("Year In Books Archive"));
  assert(button("1 / 2 Completed"));
  await tap("Archived Title");
  assert(!button("Edit"));
  await act(async () => ui.unmount());
  console.log("PASS Free archive totals and read-only historical details");
  await mountYear();
  console.log(
    "PASS year prompt deferral across restart, manual lock and read-only deleted book details",
  );
  await tap("Review Books");
  await tap("Close");
  assert.equal(first.books.length, 0);
  await tap("Review Books");
  await tap("Apply");
  await tap("Cancel");
  assert.equal(first.books.length, 0);
  await tap("Apply");
  await tap("Confirm Changes");
  assert.equal(first.books[0].id, "freeA");
  assert.equal(first.settings.goals[new Date().getFullYear()], 73);
  assert(first.settings.virtualShelves.includes("Window"));
  assert(!button("Review Books"));
  await act(async () => ui.unmount());
  console.log(
    "PASS native upgrade review, cancel, apply, goal preservation and completion marker",
  );
  const daily = Object.fromEntries(
    Array.from({ length: 32 }, (_, i) => [
      new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10),
      { audio: true, minutes: 90, progress: 45 },
    ]),
  );
  first.books = [
    {
      id: "audio",
      title: "Listening Fixture",
      durationMinutes: 200,
      format: "Audiobook",
      readings: [{ daily }],
    },
  ];
  first.settings.showReadingStreak = true;
  let openedDay;
  setupRepo.readingSession = (opts) => {
    openedDay = opts;
    return { ...opts, books: first.books };
  };
  await act(async () => {
    ui = renderer.create(
      React.createElement(Reader, {
        repo: setupRepo,
        account: u,
        plan: { plan: "lifetime" },
      }),
    );
  });
  const weekButtons = ui.root
    .findAllByType("Pressable")
    .filter((x) => x.props.accessibilityLabel?.startsWith("Log reading for "));
  assert.equal(weekButtons.length, 7);
  await act(async () => weekButtons[5].props.onPress());
  assert.equal(openedDay.direct, false);
  assert(button("Did you read yesterday?"));
  await tap("Yes");
  assert(button("Scan ISBN"));
  await tap("Cancel");
  await tap("Goals");
  assert(button("Reading Streaks"));
  assert(!button("2020-02-01"));
  await tap("Reading History");
  assert(button("2020-02-01"));
  assert(button("Listening Fixture (1 hr 30 min · 45%)"));
  assert(!button("2020-01-01"));
  await tap("Show Older Days");
  assert(button("2020-01-01"));
  await tap("Reading History");
  assert(!button("2020-01-01"));
  await tap("Library");
  await tap("Listening Fixture");
  assert(button("3 hr 20 min"));
  await tap("Edit");
  const pub = load("publication.js");
  assert.equal(pub.publicationDateValue("full", "", "", "1900-02-29"), null);
  assert.equal(
    pub.publicationDateValue("full", "", "", "2000-02-29"),
    "2000-02-29",
  );
  assert.equal(pub.publicationDateValue("year", "0000"), null);
  assert.equal(pub.publicationDateValue("month", "2026", "13"), null);
  assert.equal(pub.publicationDateLabel("2025-07"), "July 2025");
  assert.equal(pub.publicationDateParts("Spring 1998").mode, "custom");
  assert.equal(model.checkedISBN("0-306-40615-2"), true);
  assert.equal(model.checkedISBN("9780593405741junk"), false);
  assert.throws(
    () =>
      model.updateBook(
        { books: [] },
        { title: "Bad", isbn: "9780593405741junk" },
      ),
    /ISBN/,
  );
  await tap("Select publication date");
  await tap("Year Only");
  await enter("Publication Year", "2023");
  await tap("Cancel");
  await tap("Select publication date");
  await tap("Month and Year");
  await enter("Publication Year", "2024");
  await pressLabel("Publication Month");
  await act(async()=>ui.root.findByProps({testID:"popup-option-02"}).props.onPress());
  await tap("Apply");
  await tap("February 2024");
  await tap("Full Date");
  assert(!ui.root.findAllByType("TextInput").some(n=>n.props.accessibilityLabel==="Full Publication Date"));
  assert(!button("Choose From Calendar"));
  await pressLabel("Full Publication Date");
  // Choose the leap-day date with the same popup, regardless of the OS.
  await selectCalendarDate("publication","2024-02-29");
  await tap("Confirm Full Publication Date");
  await tap("Apply");
  await enter("ISBN", "9780593405741junk");
  assert(button("Invalid ISBN"));
  const isbnLine=()=>ui.root.findByProps({testID:"isbn-line"});
  assert.equal(isbnLine().props.style.flexDirection,"row");
  const editISBNScan=isbnLine().findAllByType("Pressable").find(n=>n.props.accessibilityLabel==="Scan ISBN");
  assert(editISBNScan&&!editISBNScan.props.disabled,"Book editor scanner must be inside ISBN field");
  assert.equal(editISBNScan.props.style.width,44);
  await act(async()=>isbnLine().findByType("TextInput").props.onFocus());
  await enter("ISBN","978");
  assert(!button("Invalid ISBN"));
  await act(async()=>isbnLine().findByType("TextInput").props.onBlur());
  assert(button("Invalid ISBN"));
  await enter("ISBN","");
  assert(!button("Invalid ISBN"));
  await enter("ISBN","0-8044-2957-X");
  assert.equal(isbnLine().findByProps({testID:"isbn-status"}).props.accessibilityLabel,"Valid ISBN-10");
  assert(!button("Valid ISBN-10"));
  await enter("ISBN", "978-0-593-40574-1");
  assert(!button("Valid ISBN-13"));
  const status=isbnLine().findByProps({testID:"isbn-status"});
  assert.equal(status.props.accessibilityLabel,"Valid ISBN-13");
  assert.equal(status.props.style.marginLeft,0);
  assert.equal(isbnLine().findByType("TextInput").props.style.textAlign,"right");
  assert.equal(isbnLine().props.style.borderWidth,1);
  assert.deepEqual(status.findAllByType("Text").map(n=>n.children.join("")),["✓"]);
  console.log("PASS inline ISBN-10, ISBN-13, invalid, partial entry and blank states");
  const asinLine=()=>ui.root.findByProps({testID:"asin-line"});
  const originalASIN=asinLine().findByType("TextInput").props.value;
  await enter("ASIN","B012345678");
  assert.equal(asinLine().findByProps({testID:"asin-status"}).props.accessibilityLabel,"Valid ASIN format");
  assert.equal(asinLine().findByProps({testID:"asin-mark"}).children.join(""),"✓");
  await act(async()=>asinLine().findByType("TextInput").props.onFocus());
  await enter("ASIN","B01");
  assert(!button("Invalid ASIN"));
  await act(async()=>asinLine().findByType("TextInput").props.onBlur());
  assert(button("Invalid ASIN"));
  await enter("ASIN","");
  assert(!button("Invalid ASIN"));
  await enter("ASIN",originalASIN);
  console.log("PASS native ASIN field format-only status and editing states");

  await enter("Listening Position Hours", "1");
  await enter("Listening Position Minutes", "91");
  const audioInput = (title) =>
    ui.root
      .findAllByType("TextInput")
      .find((x) => x.props.accessibilityLabel === title).props;
  await act(async () => audioInput("Listening Position Minutes").onBlur());
  assert.equal(audioInput("Listening Position Hours").value, "1");
  assert.equal(audioInput("Listening Position Minutes").value, "31");
  assert.equal(audioInput("Listening Progress (%)").value, "45");
  await enter("Total Duration Minutes", "180");
  assert.equal(audioInput("Listening Progress (%)").value, "50");
  await tap("Save");
  assert.equal(first.books[0].listeningMinutes, 91);
  assert.equal(first.books[0].published, "2024-02-29");
  assert(button("February 29, 2024"));
  console.log(
    "PASS publication date precision, cancel, leap years and strict ISBN validation",
  );
  assert.equal(first.books[0].durationMinutes, 180);
  assert(button("1 hr 31 min · 50%"));
  await tap("Edit");
  await enter("Listening Progress (%)", "75");
  assert.equal(audioInput("Listening Position Minutes").value, "15");
  await tap("Save");
  assert.equal(first.books[0].listeningMinutes, undefined);
  assert.equal(first.books[0].listeningPercent, 75);
  assert(button("2 hr 15 min · 75%"));
  console.log(
    "PASS audiobook time normalization, precise minutes, duration change, percentage edits and details",
  );
  await act(async () => ui.unmount());
  console.log(
    "PASS missed-day prompt, seven streak controls, cross-year reading history, audiobook progress and older days",
  );
  first.books = Array.from({ length: 52 }, (_, i) => ({
    id: "b" + i,
    title: "Volume " + String(i).padStart(2, "0"),
    format: i === 51 ? "Audiobook" : "Hardcover",
    owned: true,
    signed: i === 0,
    additionalAuthors: i === 0 ? "Ann-Marie" : "",
    notes: "private note",
    price: i,
    volume: i,
    rating: i % 6,
    readings: i < 2 ? [{ finished: "2021-01-0" + (i + 1) }] : [],
  }));
  const reviews = load("reviews.js");
  first.books[4].isbn = "0-306-40615-2";
  first.books[5].isbn = "9780306406157";
  const firstPair = reviews.reviewLists(first).pending[0];
  assert.equal(firstPair.length, 2);
  const fixture = structuredClone(first);
  reviews.markCopies(fixture, firstPair, true, 100);
  assert.equal(reviews.reviewLists(fixture, 101).reviewed.length, 1);
  assert.equal(
    reviews.reviewLists(fixture, 100 + 365 * 86400000).pending.length,
    1,
  );
  fixture.books[5].isbn = "";
  assert.throws(() => reviews.markCopies(fixture, firstPair, true));
  reviews.storeChecks(
    fixture,
    fixture.books.map((b, i) => ({
      b,
      patch: i === 0 ? { publisher: "Fixture Press" } : {},
    })),
  );
  {
    const copy=structuredClone(fixture),b=structuredClone(copy.books[0]);
    copy.metadataReview[b.id].patch.language="English";
    reviews.decideField(copy,{b,field:"language",value:"English"},"defer");
    reviews.decideField(copy,{b,field:"publisher",value:"Fixture Press"},"accept");
    const resumed=JSON.parse(JSON.stringify(copy));
    assert.deepEqual(reviews.metadataQueue(resumed).list[0].patch,{language:"English"});
    assert.deepEqual(resumed.metadataReview[b.id].deferred,["language"]);
    assert.throws(()=>reviews.decideField(resumed,{b,field:"language",value:"English"},"accept"));
    reviews.decideField(resumed,{b:structuredClone(resumed.books[0]),field:"language",value:"English"},"dismiss");
    assert.equal(reviews.metadataQueue(resumed).list.length,0);
    assert.notEqual(resumed.books[0].language,"English");
    console.log("PASS independent metadata decisions survive restart and reject stale edits");
  }
  const restart = JSON.parse(JSON.stringify(fixture));
  assert.equal(reviews.metadataQueue(restart).todo.length, 0);
  assert.equal(reviews.metadataQueue(restart).list.length, 1);
  restart.books[1].notes = "private";
  restart.books[2].digitalPlatform = "Audible";
  restart.books[0].publisher = "Manual correction";
  reviews.storeChecks(restart, [
    { b: fixture.books[0], patch: { publisher: "Outdated" } },
  ]);
  assert.deepEqual(
    reviews.metadataQueue(restart).todo.map((x) => x.id),
    ["b0", "b2"],
  );
  assert.equal(reviews.metadataQueue(restart).list.length, 0);
  console.log(
    "PASS local metadata restart, pending suggestions, selective invalidation and duplicate review expiry",
  );
  await act(async () => {
    ui = renderer.create(
      React.createElement(Reader, {
        repo: setupRepo,
        account: u,
        plan: { plan: "lifetime" },
      }),
    );
  });
  await goManage("Collection Health");
  await goManage("Duplicates");
  assert(button("Needs Review · 1"));
  await tap("Volume 04");
  await tap("‹ Back");
  assert(button("Needs Review · 1"));
  await tap("Mark As Intentional Copies");
  assert(button("Reviewed Intentional Copies · 1"));
  assert(button("No unreviewed duplicate groups."));
  await tap("Reopen Review");
  assert(button("Needs Review · 1"));
  assert.equal(first.books.length, 52);
  const { groups, changeGroup } = load("organize.js");
  const shelfFixture = structuredClone(first);
  shelfFixture.settings.virtualShelves = [];
  const changeShelf = (id, edit, limited = false) =>
    changeGroup(shelfFixture, "shelves", id, edit, limited);
  changeShelf(null, { name: "Office", capacity: 2 });
  assert.throws(() => changeShelf("Office", { ids: ["b51"] }), /physical/);
  assert.throws(
    () => changeShelf("Office", { ids: ["b1", "b2", "b3"] }),
    /capacity/,
  );
  assert.throws(
    () => changeShelf("Office", { ids: ["b1", "b2"] }, true),
    /one book/,
  );
  changeShelf("Office", { ids: ["b2", "b1"], ordered: true });
  assert.throws(
    () =>
      model.updateBook(
        shelfFixture,
        { ...shelfFixture.books[0], shelf: "Office" },
        shelfFixture.books[0],
      ),
    /full/,
  );
  changeShelf("Office", { name: "Study" });
  assert.deepEqual(
    groups(shelfFixture, "shelves").find((x) => x.name === "Study").bookIds,
    ["b2", "b1"],
  );
  const { shelfSearch, moveBooks } = load("organize.js");
  assert.deepEqual(
    shelfSearch(first.books, "978-0-306-40615-7").map((b) => b.id),
    ["b4", "b5"],
  );
  assert.equal(shelfSearch(first.books, "9780306406157", true).length, 0);
  assert.equal(shelfSearch(first.books, "Volume 51").length, 0);
  const moved = structuredClone(shelfFixture);
  const unchanged = JSON.stringify(moved);
  assert.throws(() => moveBooks(moved, ["b3"], "Study"), /capacity/);
  assert.equal(JSON.stringify(moved), unchanged);
  moveBooks(moved, ["b1"], "Study", false, "b2");
  assert.deepEqual(groups(moved, "shelves")[0].bookIds, ["b1", "b2"]);
  moveBooks(moved, ["b1", "b2"], "");
  assert.equal(groups(moved, "shelves")[0].bookIds.length, 0);
  assert.throws(() => moveBooks(moved, ["b1", "b2"], "Study", true));
  console.log(
    "PASS shelf ISBN equivalence, physical books, capacity rollback, ordered move and unassignment",
  );
  assert.throws(() => changeShelf("Study", { remove: true }), /Move/);
  changeShelf("Study", { ids: [] });
  changeShelf("Study", { remove: true });
  assert.equal(shelfFixture.books.length, 52);
  assert.equal(shelfFixture.books[1].shelf, "");
  console.log(
    "PASS shelf capacity, Free move limit, physical eligibility, order, rename and safe removal",
  );
  await goManage("Bookshelves");
  await tap("Virtual Bookshelf");
  await tap("Find and Move Books");
  await tap("Scan ISBN");
  const camera = ui.root.findByType("MockCamera");
  stub.AppState.currentState = "active";
  await act(async () =>
    camera.props.codeScanner.onCodeScanned([{ value: "9780306406157" }]),
  );
  stub.AppState.currentState = "background";
  assert(button("Volume 04") && button("Volume 05") && !button("Volume 03"));
  console.log(
    "PASS simulated EAN-13 camera callback finds ISBN-10 and ISBN-13 copies",
  );
  const selectMove = async (title) =>
    act(async () =>
      ui.root
        .findAllByType("Switch")
        .find((x) => x.props.accessibilityLabel === "Select " + title)
        .props.onValueChange(true),
    );
  await selectMove("Volume 04");
  await enter("Shelf Search", "Volume 05");
  await selectMove("Volume 05");
  await tap("View");
  await tap("‹ Back");
  assert(button("Move 2 Selected Books"));
  await pressLabel("Move To");
  await act(async()=>ui.root.findByProps({testID:"popup-option-Window"}).props.onPress());
  await tap("Move 2 Selected Books");
  assert.equal(first.books[4].shelf, "Window");
  assert.equal(first.books[5].shelf, "Window");
  assert(button("2 books moved to Window"));
  await tap("‹ Back");
  console.log(
    "PASS native shelf search, selection across searches and Details, bulk move",
  );
  await tap("Arrange Shelves");
  const dragHost = () => ui.root.findByProps({ testID: "arrange-list" }).props;
  const dragBook = async (id, start, end, abort = false) => {
    const event = (y) => ({
      nativeEvent: {
        pageX: 22,
        pageY: y,
        locationX: 22,
        locationY: 32,
        touches: [],
      },
    });
    await act(async () =>
      dragHost().onLayout({
        nativeEvent: { layout: { width: 360, height: 470 } },
      }),
    );
    await act(async () =>
      ui.root
        .findByProps({ testID: "drag-" + id })
        .props.onTouchStart(event(start)),
    );
    await act(async () => dragHost().onTouchMove(event(end)));
    await act(async () =>
      abort ? dragHost().onTouchCancel() : dragHost().onTouchEnd(event(end)),
    );
  };
  const originalRevision = first.revision;
  await dragBook("b5", 160, 77, true);
  await dragBook("b5", 160, -20);
  assert.equal(first.revision, originalRevision);
  await dragBook("b5", 160, 77);
  assert.deepEqual(groups(first, "shelves")[0].bookIds, ["b5", "b4"]);
  await dragBook("b5", 96, 177);
  assert.deepEqual(groups(first, "shelves")[0].bookIds, ["b4", "b5"]);
  await dragBook("b5", 160, 224);
  assert.equal(first.books[5].shelf, "");
  await dragBook("b0", 224, 32);
  assert.equal(first.books[0].shelf, "Window");
  assert.equal(first.books.length, 52);
  await tap("‹ Back");
  console.log(
    "PASS simulated shelf drag, cancel, outside release, before, after, unassign and append",
  );
  await tap("Book Covers");
  assert.equal(first.settings.virtualShelfView, "covers");
  await tap("List");
  await tap("Spines");
  await tap("‹ Back");
  await tap("Custom Collections");
  await enter("Collection Name", "Favorites");
  await tap("Add");
  await tap("Manage Books");
  const checkMember = async (title) =>
    act(async () =>
      ui.root
        .findAllByType("Switch")
        .find((x) => x.props.accessibilityLabel.startsWith(title))
        .props.onValueChange(true),
    );
  await checkMember("Volume 01");
  await enter("Find Books", "Volume 45");
  await checkMember("Volume 45");
  await tap("Save");
  assert.deepEqual(first.settings.customCollections.at(-1).bookIds, [
    "b1",
    "b45",
  ]);
  await tap("Rename");
  pinned("Save");
  await enter("Collection Name", "My Favorites");
  await tap("Save");
  assert(button("My Favorites"));
  await tap("View Books");
  assert(button("Volume 01") && button("Volume 45") && !button("Volume 00"));
  await tap("‹ Back");
  await tap("Remove");
  pinned("Confirm Removal", "Cancel");
  await tap("Confirm Removal");
  assert.equal(first.settings.customCollections.length, 0);
  assert.equal(first.books.length, 52);
  await tap("‹ Back");
  console.log(
    "PASS native collection creation, membership across searches, rename, filtered Library and removal",
  );
  await goManage("Field Review & Book Covers");
  first.metadataReview = fixture.metadataReview;
  await act(async () => ui.unmount());
  await act(async () => {
    ui = renderer.create(
      React.createElement(Reader, {
        repo: setupRepo,
        account: u,
        plan: { plan: "lifetime" },
      }),
    );
  });
  await goManage("Collection Health");
  for(const [name,content] of [["Insights","Reading By Year"],["Duplicates","Needs Review"],["Series","Add Series / Boxed Set"],["Bookshelves","Virtual Bookshelf"],["Valuation","Library Valuation"],["Offline Drafts","Sharing & Invitations"],["Field Review & Book Covers","Collection Score"]]){
    await goManage(name);
    if(name==="Duplicates")assert(ui.root.findAllByType("Text").some(n=>n.children.join("").includes("Needs Review")));
    else assert(button(content),name);
  }
  console.log("PASS all seven former health destinations through grouped Manage navigation");
  await pressLabel("Fields Included In Your Score");
  assert(button("Fields Included In Your Score"));
  await pressLabel("Dismiss popup");
  assert(!button("Duplicates")&&!button("Field Review & Book Covers"));
  console.log("PASS native Catalog Health score breakdown, direct navigation and separate duplicates review");
  const listenBefore=stub.AppState.addEventListener;
  let pauseMetadata;
  stub.AppState.addEventListener=(_,listener)=>{pauseMetadata=listener;return {remove(){}}};
  await tap("View Book Metadata");
  stub.AppState.addEventListener=listenBefore;
  assert(button("Accept"));
  await tap("Dismiss");
  await tap("Cancel");
  await tap("Defer");
  assert(!button("Accept"));
  await tap("Deferred · 1");
  await tap("Accept");
  assert.notEqual(first.books[0].publisher,"Fixture Press");
  await tap("Confirm");
  assert.equal(first.books[0].publisher, "Fixture Press");
  assert(!button("Accept"));
  assert.deepEqual(
    reviews.metadataQueue(first).todo.map((b) => b.id),
    ["b5"],
  );
  {
    const beforeFetch=global.fetch;
    let requests=0;
    global.fetch=async()=>{requests++;throw Error("offline")};
    await tap("Scan Metadata");
    assert(requests>0);
    assert.equal(reviews.metadataQueue(first).todo.length,1);
    let aborted=false;
    global.fetch=(_,opt)=>new Promise((_,fail)=>opt.signal.addEventListener("abort",()=>{aborted=true;fail(Error("interrupted"))}));
    let task,trigger=button("Scan Metadata");
    while(!trigger.props.onPress)trigger=trigger.parent;
    await act(async()=>{task=trigger.props.onPress();await new Promise(r=>setTimeout(r,35))});
    await tap("Stop");
    await act(async()=>{await task});
    assert(aborted);
    assert.equal(reviews.metadataQueue(first).todo.length,1);
    global.fetch=async()=>okJSON({result:{books:[]},items:[]});
    delete first.metadataReview.b4;
    await act(async()=>ui.unmount());
    await act(async()=>{ui=renderer.create(React.createElement(Reader,{repo:setupRepo,account:u,plan:{plan:"lifetime"}}))});
    await goManage("Collection Health");
    stub.AppState.addEventListener=(_,listener)=>{pauseMetadata=listener;return {remove(){}}};
    await tap("View Book Metadata");
    stub.AppState.addEventListener=listenBefore;
    trigger=button("Scan Metadata");
    while(!trigger.props.onPress)trigger=trigger.parent;
    await act(async()=>{task=trigger.props.onPress();await new Promise(r=>setTimeout(r,85));pauseMetadata("background");await task});
    assert.deepEqual(reviews.metadataQueue(JSON.parse(JSON.stringify(first))).todo.map(b=>b.id),["b5"]);
    console.log("PASS background interruption saves a partial metadata batch and resumes with the next ISBN");
    await tap("Scan Metadata");
    assert.equal(reviews.metadataQueue(first).todo.length,0);
    global.fetch=beforeFetch;
    console.log("PASS failed and interrupted metadata checks retry and commit only completed results");
  }
  console.log(
    "PASS metadata review recovered and accepted through native controls after restart",
  );
  await act(async () => ui.unmount());
  console.log(
    "PASS duplicate review, details return, mark and reopen without removal",
  );
  const titles = (filters, q = "", limited = false) =>
    model.library(first, q, filters, filters.sort, limited).map((b) => b.id);
  assert.deepEqual(titles({ sort: "finished" }), ["b1", "b0"]);
  assert.equal(titles({ sort: "price" })[0], "b51");
  assert.equal(titles({ sort: "volume" })[0], "b51");
  assert.deepEqual(titles({ feature: "signed", format: "physical" }), ["b0"]);
  assert.deepEqual(titles({}, "ann marie", true), ["b0"]);
  assert.equal(titles({}, "private note", true).length, 0);
  assert.equal(titles({}, "private note").length, 52);
  assert.deepEqual(titles({ mode: "audio" }, "", true), ["b51"]);
  const sortRules = load("rules.js").librarySorts;
  assert.equal(sortRules.length, 11);
  for (const { id } of sortRules)
    assert.equal(titles({ sort: id }).length, id === "finished" ? 2 : 52);
  await act(async () => {
    ui = renderer.create(
      React.createElement(Reader, {
        repo: setupRepo,
        account: u,
        plan: { plan: "lifetime" },
      }),
    );
  });
  await tap("Library");
  await tap("2");
  assert(button("Volume 25") && !button("Volume 00"));
  await tap("Volume 25");
  await tap("‹ Back");
  assert(button("Volume 25") && !button("Volume 00"));
  await pressLabel("Filters");
  const pickFilter = async (label,value)=>{
    await pressLabel(label);
    assert(ui.root.findByProps({testID:"popup-header-clearance"}));
    await act(async()=>ui.root.findByProps({testID:"popup-option-"+value}).props.onPress());
  };
  await pickFilter("Format", "audio");
  pinned("Clear Filters","Show 1 Book");
  assert(button("Volume 25")); // no applied change while drafting
  await pressLabel("Close popup");
  assert(button("Volume 25")&&!button("Volume 51"));
  await pressLabel("Filters");
  await pickFilter("Format", "audio");
  await tap("Show 1 Book");
  assert(button("Volume 51") && !button("Volume 25"));
  await tap("Clear Filters");
  assert(button("Volume 00") && !button("Volume 51"));
  await enter("Search books", "ann marie");
  assert(button("Volume 00") && !button("Volume 01"));
  const { recordNotice, historyFor, destination } = load("notices.js");
  const messages = { books: [{ id: "book", borrowed: true }] };
  const event = { kind: "borrowedDue", recipientUid: u.uid, bookId: "book" };
  assert.equal(recordNotice(messages, "wrong", event), false);
  assert.equal(recordNotice(messages, u.uid, event, "Reminder", 1000), true);
  assert.equal(recordNotice(messages, u.uid, event, "Reminder", 15999), false);
  assert.equal(historyFor(messages, "another", 2000).length, 0);
  assert.equal(historyFor(messages, u.uid, 1000 + 90 * 86400000).length, 0);
  assert.equal(destination(event, "wrong", messages), null);
  assert.equal(destination(event, u.uid, messages)[0], "Book Details");
  assert.equal(
    destination({ ...event, bookId: "bad/id" }, u.uid, messages)[0],
    "Library",
  );
  assert.equal(
    destination({ kind: "testerRequest" }, u.uid, messages, false),
    null,
  );
  assert.equal(
    destination({ kind: "loanRequest", loanId: "abc" }, u.uid, messages)[1]
      .direction,
    "lending",
  );
  const invite = { kind: "bookAdded", connectionId: "abc", bookId: "xyz" };
  const sharedAccess = {
    id: "abc",
    direction: "incoming",
    status: "accepted",
    collections: ["owned"],
  };
  assert.equal(
    destination(invite, u.uid, messages, false, [sharedAccess])[1].noticeBook,
    "xyz",
  );
  assert.equal(
    destination(invite, u.uid, messages, false, [
      { ...sharedAccess, status: "revoked" },
    ])[1].section,
    "sharing",
  );
  for (let i = 0; i < 105; i++)
    recordNotice(messages, u.uid, "readingGoal", "Message " + i, 2000 + i);
  assert.equal(messages.inbox.length, 100);
  console.log(
    "PASS notification recipient isolation, retention, duplicate suppression and permission-aware routing",
  );
  recordNotice(
    first,
    u.uid,
    { kind: "readingGoal", recipientUid: u.uid },
    "Goal reached",
  );
  await act(async () => ui.unmount());
  await act(async () => {
    ui = renderer.create(
      React.createElement(Reader, {
        repo: setupRepo,
        account: u,
        plan: { plan: "lifetime" },
      }),
    );
  });
  await goManage("Notifications & Updates");
  await act(async()=>ui.root.findAllByType("Pressable").find(x=>x.props.accessibilityLabel?.startsWith("Notification history")).props.onPress());
  await tap("Open Record");
  assert(challenge(new Date().getFullYear()));
  assert(first.inbox[0].read);
  await tap("‹ Back");
  await act(async()=>ui.root.findAllByType("Pressable").find(x=>x.props.accessibilityLabel?.startsWith("Notification history")).props.onPress());
  await tap("Clear History");
  await tap("Confirm Clear");await pressLabel("Dismiss popup");
  console.log(
    "PASS saved milestone inbox entry opens Goals and marks only that entry read",
  );
  const beforeHistory = calls.length;
  await goManage("Notifications & Updates");
  await pressLabel("Test notification locally");await tap("Run Local Test");
  assert(button("This is your test notification."));
  await tap("Mark All As Read");
  assert(first.inbox[0].read);
  await tap("Clear History");
  await tap("Cancel");
  assert.equal(first.inbox.length, 1);
  await tap("Clear History");
  await tap("Confirm Clear");
  assert.equal(first.inbox.length, 0);await pressLabel("Dismiss popup");
  assert.equal(calls.length, beforeHistory);
  console.log(
    "PASS local notification test, mark read, cancel and clear without a network request",
  );
  await goManage("Collection Health");
  await goManage("Series");
  await tap("Add Series / Boxed Set");
  await tap("Boxed Set");
  await enter("Name", "Fixture Box");
  await enter("Boxed Set ISBN", "9780593405741");
  const boxInput=()=>ui.root.findAllByType("TextInput").find(n=>n.props.accessibilityLabel==="Boxed Set ISBN");
  const boxLine=()=>ui.root.findByProps({testID:"isbn-line"});
  const boxBg=boxLine().props.style.backgroundColor;
  assert(boxLine().findAllByType("Pressable").some(n=>n.props.accessibilityLabel==="Scan ISBN"));
  assert(!button("Scan Box ISBN"));
  assert.equal(boxLine().findAllByType("Pressable").at(-1).props.style.width,44);
  await act(async()=>boxInput().props.onFocus());assert.equal(boxLine().props.style.borderWidth,1);assert.equal(boxLine().props.style.backgroundColor,boxBg);assert.equal(boxInput().props.style.backgroundColor,"transparent");
  await act(async()=>boxInput().props.onBlur());assert.equal(boxLine().props.style.backgroundColor,boxBg);pinned("Save");
  assert(button("Look Up Boxed Set")&&button("Author"));
  {
    const {isbnSearchStatus}=load("../port/ISBNStatus.jsx");
    assert.deepEqual(isbnSearchStatus("0-8044-2957-X"),{valid:true,text:"Valid ISBN-10"});
    assert.deepEqual(isbnSearchStatus("9780593405741"),{valid:true,text:"Valid ISBN-13"});
    assert.equal(isbnSearchStatus("9780593405742").valid,false);
    for(const term of ["1984","Book 9780593405741","97805",""])assert.equal(isbnSearchStatus(term),null);
    assert.equal(isbnSearchStatus("97805",{explicit:true,focused:false}).valid,false);
    await enter("Find A Book","9780593405741");
    assert.equal(ui.root.findByProps({testID:"search-isbn-status"}).props.accessibilityLabel,"Valid ISBN-13");
    assert.deepEqual(ui.root.findByProps({testID:"search-isbn-status"}).findAllByType("Text").map(n=>n.children.join("")),["✓"]);
    const fieldInput=ui.root.findAllByType("TextInput").find(n=>n.props.accessibilityLabel==="Find A Book");
    assert(fieldInput.props.style.some(s=>s?.textAlign==="right"));
    await enter("Find A Book","9780593405742");
    assert.equal(ui.root.findByProps({testID:"search-isbn-status"}).props.accessibilityLabel,"Invalid ISBN");
    await enter("Find A Book","Historical Fiction");assert(!ui.root.findAllByProps({testID:"search-isbn-status"}).length);
    await enter("Find A Book","");
    const {lookupMemberISBN}=load("memberLookup.js");
    const code="9780306406157",local={id:"local",isbn:"0306406152",title:"Local copy"};
    let calls=0;
    const catalog=async(account,isbn,mode,author,options)=>{calls++;assert.equal(isbn,code);assert.equal(mode,"isbn");assert(options.review&&options.expand);return {candidates:[{title:"Verified Catalog Book",isbn:code}]}};
    assert.equal((await lookupMemberISBN({},code,[local],[],undefined,catalog)).source,"library");
    assert.equal(calls,0);
    assert((await lookupMemberISBN({},code,[local],[{bookId:"local"}],undefined,catalog)).alreadyLinked);
    assert.equal(calls,0);
    assert.equal((await lookupMemberISBN({},code,[],[],undefined,catalog)).source,"catalog");
    assert.equal(calls,1);
    const online=async()=>({rows:[{title:"Online Match",isbn:code},{title:"Wrong Edition",isbn:"9780593405741"}]});
    const found=await lookupMemberISBN({},code,[],[],undefined,online);
    assert.equal(found.source,"online");assert.deepEqual(found.rows.map(b=>b.title),["Online Match"]);
    await assert.rejects(lookupMemberISBN({}, "9780306406158",[],[],undefined,catalog),/valid individual ISBN/);
    console.log("PASS search ISBN validation and member lookup order, exact matching and duplicate prevention");
  }
  await tap("Add Member");
  const memberLine=()=>ui.root.findByProps({testID:"isbn-line"});
  assert(memberLine().findAllByType("Pressable").some(n=>n.props.accessibilityLabel==="Scan ISBN"));
  await pressLabel("Scan ISBN");assert(ui.root.findByType("MockCamera"));
  await tap("Close Scanner");assert(memberLine().findByType("TextInput").props.accessibilityLabel==="Individual ISBN");
  await enter("Member Title", "Wanted copy");
  await tap("Add to Wishlist");
  await tap("Add Member");
  await enter("Member Title", "Owned copy");
  await tap("Mark Owned");
  await tap("Paperback");
  pinned("Confirm Owned Copy", "Cancel");
  await tap("Confirm Owned Copy");
  assert.equal(first.books.length, 52);
  await tap("Save");
  assert.equal(first.books.length, 54);
  assert(first.books[52].wishlist);
  assert.equal(first.books[53].format, "Paperback");
  assert.equal(first.books[53].boxedSet, "Fixture Box");
  await tap("Edit Checklist");
  await tap("Edit Member 1");
  pinned("Apply", "Cancel", "Remove Member");
  await tap("Mark Owned");
  await tap("Confirm Owned Copy");
  await tap("Save");
  assert.equal(first.books.length, 54);
  assert(first.books[52].owned && !first.books[52].wishlist);
  await tap("Edit Checklist");
  await tap("Remove Checklist");
  pinned("Confirm Removal", "Cancel");
  await tap("Confirm Removal");
  assert.equal(first.books.length, 54);
  assert.equal(first.settings.seriesSets.length, 0);
  await tap("Create Checklist");
  await tap("Save");
  assert.equal(first.settings.seriesSets[0].members.length, 2);
  assert.equal(first.books.length, 54);
  console.log(
    "PASS boxed set staging, Wishlist conversion, checklist removal and reconstruction from book records",
  );
  await tap("Add Series / Boxed Set");
  await tap("Boxed Set");await enter("Name","Full Editor Box");
  await enter("Boxed Set ISBN","9780804429573");
  await tap("Add Member");
  await enter("Member Title","Full Editor Book One");
  await tap("Add Book to Library");
  pinned("Save & Finish","Save & Add Next");
  await enter("Publisher","Fixture Publisher");
  await tap("Save & Add Next");
  assert.equal(first.books.length,55);
  assert.equal(first.books.at(-1).publisher,"Fixture Publisher");
  assert(first.books.at(-1).owned&&first.books.at(-1).boxedSet==="Full Editor Box");
  await tap("Close Scanner");
  await enter("Member Title","Full Editor Book Two");
  await tap("Add Book to Library");
  await tap("Save & Finish");
  assert.equal(first.books.length,56);
  const fullBox=first.settings.seriesSets.find(s=>s.name==="Full Editor Box");
  assert.deepEqual(fullBox.members.map(m=>m.bookId),first.books.slice(-2).map(b=>b.id));
  assert(first.books.slice(-2).every(b=>b.owned&&b.boxedSet===fullBox.name));
  console.log("PASS full Book Editor adds library books and set links together; save next continues the scanner");
  {
    const {matchingBoxedSets}=load("boxSearch.js");
    assert.deepEqual(matchingBoxedSets(first.settings,"full editor").map(s=>s.id),[fullBox.id]);
    assert.deepEqual(matchingBoxedSets(first.settings,"0-8044-2957-X").map(s=>s.id),[fullBox.id]);
    assert.equal(matchingBoxedSets(first.settings,"nothing like this").length,0);
    const ids=new Set(fullBox.members.map(m=>m.bookId));
    assert.deepEqual(new Set(model.library(first,"9780804429573").map(b=>b.id)),ids);
    assert.deepEqual(new Set(model.library(first,"Full Editor Box").map(b=>b.id)),ids);
    assert.equal(model.library(first,"9780804429573",{},"title",true).length,0);
    assert.equal(model.library(first,"9780804429573",{mode:"wishlist"}).length,0);
    const sample={settings:first.settings,books:[{...first.books.at(-1),sourceId:"remote"}]};
    assert.equal(model.library(sample,"9780804429573").length,0);
    await tap("Library");
    await enter("Search books","9780804429573");
    assert(button("Full Editor Book One")&&button("Full Editor Book Two"));
    assert(button("Full Editor Box · Boxed Set"));
    await act(async()=>ui.root.findAllByType("TextInput").find(n=>n.props.accessibilityLabel==="Search books").props.onSubmitEditing());
    await tap("Full Editor Box · Boxed Set");
    assert(button("Books in This Set")&&button("9780804429573")&&button("Edit Boxed Set"));
    assert(button("Full Editor Book One")&&button("Full Editor Book Two"));
    assert(!ui.root.findAllByType("TextInput").some(n=>n.props.accessibilityLabel==="Boxed Set ISBN"),"Set search opens read-only details first");
    await tap("Edit Boxed Set");
    assert(ui.root.findAllByType("TextInput").some(n=>n.props.accessibilityLabel==="Boxed Set ISBN"&&n.props.value==="9780804429573"));
    await tap("‹ Back");
    assert(button("Books in This Set")&&button("Edit Boxed Set"));
    await tap("‹ Back");
    assert(button("Full Editor Book One")&&button("Full Editor Book Two"));
    console.log("PASS Library boxed set title and ISBN searches, linked books, source isolation, filters and set navigation");
  }
  await act(async () => ui.unmount());
  console.log(
    "PASS 11 Library sorts, restricted search, edition and format filters, page return and reset across 52 books",
  );
  ui = originalUI;
  console.log(
    "PASS first launch, profile prefill, theme and annual goal, existing owner bypass",
  );
  await verifyLocalRecovery();
  await verifyEnrollment();
  await verifyLimitedLibraries();
  await tap("Library");
  await tap("Sample Title");
  await tap("Edit");
  assert(!ui.root.findAllByType("TextInput").some(x=>x.props.accessibilityLabel==="Subtitle"),"Edit Book must not display Subtitle");
  for(const menu of ["Collections","Format","Genre / Categories"]){
    const selected=ui.root.findAllByType("Pressable").find(x=>x.props.accessibilityLabel===menu);
    assert(selected,menu);
    const value=selected.findByProps({testID:"detail-value"});
    assert.equal(value.props.style.textAlign,"left",menu+" editor choice text must align left");
    const heading=ui.root.findAllByType("Text").find(x=>x.children.join("")===menu);
    assert(heading,menu+" heading");
    assert.equal(Object.assign({},...[heading.props.style].flat()).textAlign,"left",menu+" editor heading must align left");
  }
  console.log("PASS edit book dropdown headings and displayed choices left aligned, read-only metadata alignment unchanged");
  pinned("Save","Delete");
  const signatureToggle=()=>ui.root.findAllByType("Pressable").find(x=>x.props.accessibilityLabel==="Signed Copy"&&x.props.accessibilityRole==="switch");
  const wasSigned=signatureToggle().props.accessibilityState.checked;
  if(!wasSigned)await pressLabel("Signed Copy");
  await pressLabel("Signature Type");
  for(const value of ["Personally signed","Personalized inscription","Signed edition","Signed bookplate","Multiple author signatures"])assert(button(value),value);
  await tap("Personally signed");assert(button("Personally signed"));
  await pressLabel("Signature Type");await tap("Choose Signature Type");
  if(!wasSigned)await pressLabel("Signed Copy");
  const {signatureTypeOptions,signatureTypes}=load("Books.jsx");
  assert.deepEqual(signatureTypeOptions(""),signatureTypes);
  assert.deepEqual(signatureTypeOptions("Vintage custom signature"),[...signatureTypes,"Vintage custom signature"]);
  assert(ui.root.findAllByType("TextInput").some(x=>x.props.accessibilityLabel==="Total Pages"&&x.props.style.minHeight===34));
  await pressLabel("Format");
  assert(ui.root.findAllByType("Pressable").some(x=>x.props.accessibilityState?.selected!==undefined));
  assert(button("Audiobook"));
  await pressLabel("Dismiss popup");
  assert(!ui.root.findAllByType("Pressable").some(x=>x.props.accessibilityLabel==="Format"&&x.props.accessibilityState?.expanded));
  {
    const {genreOptions,typedGenres,addGenres,genrePatch}=load("genreOptions.js");
    const choices=genreOptions([{genres:["Solarpunk","fantasy"]},{genreManual:true,genre:"SOLARPUNK"},{genre:"Uncategorized"}],["Fantasy"]);
    assert(choices.includes("Fantasy")&&choices.includes("Solarpunk")&&choices.includes("Mystery"));
    assert.equal(choices.filter(x=>x.toLowerCase()==="solarpunk").length,1);
    assert(!choices.includes("Uncategorized"));
    assert.deepEqual(addGenres(["Fantasy"],typedGenres("fantasy; Solarpunk, Cozy Mystery"),choices),["Fantasy","Solarpunk","Cozy Mystery"]);
    assert.throws(()=>addGenres([],["x".repeat(101)],choices),/30 genres/);
    assert.deepEqual(genrePatch(["Fantasy","Romantasy"]),{genreManual:true,genre:"Fantasy, Romantasy",genres:["Fantasy","Romantasy"]});
    const field=()=>ui.root.findAllByType("Pressable").find(x=>x.props.accessibilityLabel==="Genre / Categories");
    assert.equal(field().props.accessibilityValue.text,"Fantasy");
    await pressLabel("Genre / Categories");
    assert(ui.root.findAllByType("Pressable").some(x=>x.props.accessibilityLabel==="Fantasy"&&x.props.accessibilityState.checked));
    await enter("Search or enter genres","Myst");
    await pressLabel("Mystery");
    assert(!ui.root.findAllByType("Pressable").some(x=>x.props.accessibilityLabel==="Fantasy"&&x.props.accessibilityRole==="checkbox"));
    await tap("Cancel");assert.equal(field().props.accessibilityValue.text,"Fantasy");
    assert.equal(data.books.find(b=>b.id==="a").genre,"Fantasy");
    await pressLabel("Genre / Categories");await tap("Clear All");await tap("Cancel");
    assert.equal(field().props.accessibilityValue.text,"Fantasy");
    console.log("PASS existing genre selection, search, library and standard vocabulary, case-insensitive deduplication, custom entries, limits and cancel");
  }


  {
    const books=()=>ui.root.findAllByType("Pressable").filter(x=>x.props.accessibilityLabel?.startsWith("Set rating to "));
    const tapLast=()=>act(async()=>books()[4].props.onPress());
    for(let n=0;n<5 && !books()[4].props.accessibilityLabel.startsWith("Set rating to 5 ");n++) await tapLast();
    for(const fraction of [1,.75,.5,.25,0]){
      await tapLast();
      const last=books()[4];
      const parts=last.findAllByProps({testID:"rating-portion"});
      if(fraction>0 && fraction<1) assert.equal(parts[0].props.style.width,46*fraction);
      else {
        assert.equal(parts.length,0);
        assert.equal(last.findAllByType("Path")[0].props.fill==="none",fraction===0);
      }
      assert(ui.root.findAllByType("Text").some(x=>x.children.join("").includes((4+fraction).toFixed(2)+" / 5.00")));
    }
    const startRating=Number(data.books.find(b=>b.title==="Sample Title").rating)||0;
    const index=Math.max(0,Math.ceil(startRating)-1);
    for(let n=0;n<5;n++){
      const control=books()[index];
      const target=Number(control.props.accessibilityLabel.split(" ")[3]);
      await act(async()=>control.props.onPress());
      if(target===startRating) break;
    }
    console.log("PASS Edit Book compact fields, pinned actions, theme-aware Format popup, live rating fills 100%, 75%, 50%, 25%, empty and themed Book Details");
  }
  const expanded = () => ui.root.findAllByProps({accessibilityLabel:"Collections"}).some(x=>x.props.accessibilityState?.expanded);
  assert(!expanded());
  await tap("Collections");
  assert(expanded());
  await tap("Collections");
  assert(!expanded());
  await tap("Add Supporting Record");
  await enter("Title","Receipt Test");
  await tap("Take Document Photo");
  assert(button("Take Photo"));
  await tap("Cancel");
  assert(button("Take Document Photo"));
  await tap("Take Document Photo");
  const docCamera=ui.root.find(x=>typeof x.type==="function"&&typeof x.props.onApply==="function"&&typeof x.props.onClose==="function");
  const receipt="data:image/jpeg;base64,"+require("jpeg-js").encode({
    width:60,height:100,data:Buffer.alloc(60*100*4,128)
  },83).data.toString("base64");
  await act(async()=>docCamera.props.onApply(receipt));
  assert(button("Adjust Document Crop"));
  await tap("Apply");
  assert(button("Receipt Test"));
  assert(!data.books[0].insuranceDocuments);
  await tap("Receipt Test");
  await tap("Remove Attachment");
  await tap("Cancel");
  await tap("Receipt Test");
  assert(button("Adjust Document Crop"));
  await tap("Cancel");
  console.log("PASS document camera cancel, receipt attachment, draft-only apply and rollback of removal");
  await act(async () =>
    ui.root
      .findAllByType("TextInput")
      .find((x) => x.props.accessibilityLabel === "Title")
      .props.onChangeText("Edited"),
  );
  await tap("Save");
  assert.equal(data.books[0].insuranceDocuments[0].attachment.data,receipt);
  assert(!data.books[0].cover && !data.books[0].signaturePhoto);
  assert.equal(data.books[0].title, "Edited");
  assert.equal(data.books[0].unknown.test, true);
  await tap("Goals");
  await tap("Log Reading");
  assert(button("Did you read today?"));
  await tap("Yes");
  await act(async () =>
    ui.root
      .findAllByType("TextInput")
      .find((x) => x.props.accessibilityLabel === "Current Page")
      .props.onChangeText("80"),
  );
  {
    const originalAlert=stub.Alert.alert;
    let asked=false;
    stub.Alert.alert=(title,msg,buttons)=>{
      assert.equal(title,"Discard unsaved changes?");
      assert(buttons.some(x=>x.text==="Cancel"));
      asked=true;
    };
    await tap("Cancel");
    assert(asked && button("Still Reading"));
    stub.Alert.alert=originalAlert;
    console.log("PASS reading log protects edited progress on cancellation");
  }
  await tap("Still Reading");
  assert.equal(data.books[0].currentPage, 80);
  await tap("Log Reading");
  await tap("Yes");
  await tap("Finished");
  await act(async () =>
    ui.root
      .findAllByType("TextInput")
      .find((x) => x.props.multiline)
      .props.onChangeText("Saved notes"),
  );
  await act(async () =>
    ui.root
      .findAllByType("Pressable")
      .find((x) => x.props.accessibilityLabel === "Set rating to 5 out of 5")
      .props.onPress(),
  );
  await tap("Save");
  assert.equal(data.books[0].status, "Finished");
  assert.equal(data.books[0].rating, 5);
  assert.equal(data.books[0].notes, "Saved notes");
  assert.equal(data.books[0].readings.length, 1);
  await tap("Log Reading");
  assert(button("Scan ISBN"));
  await enter("Search my books", "Unlisted Title");
  await tap("Add Book");
  assert.equal(
    ui.root
      .findAllByType("TextInput")
      .find((x) => x.props.accessibilityLabel === "Search").props.value,
    "Unlisted Title",
  );
  console.log(
    "PASS five-book rating saved with thoughts and failed log search carried into Add",
  );
  await tap("Goals");
  await tap("Add");
  assert(button("Open Scanner"));
  lookupOnline = true;
  const priorSearch = global.fetch;
  const {bookSeed} = load("search.js");
  const safeSeed = bookSeed({
    title:"Review", isbn:"9780593405741", notes:"private", rating:5,
    readings:[{}], owner:"someone", cover:"https://untrusted.invalid/photo",
    narrator:"Narrator", durationMinutes:365,
  },true);
  assert.deepEqual(safeSeed,{
    title:"Review",isbn:"9780593405741",narrator:"Narrator",durationMinutes:365,
    matchingLinks:[{source:"catalog",id:"9780593405741"}],
  });
  stub.AppState.currentState = "active";
  let revokedAtTap = false;
  const shareCalls = [];
  global.fetch = async (url, opts) => {
    const request = JSON.parse(opts.body).data;
    shareCalls.push(request.action);
    if (request.action === "list") return okJSON({result:{connections:revokedAtTap ? [] : [{
      id:"f".repeat(64),status:"accepted",direction:"incoming",libraryName:"Test Shared Library",
      collections:["owned"]
    }]}});
    if (request.action === "view") return okJSON({result:{
      books:[{sharedRecordId:"edition",title:"Review Shared Copy",author:"Fixture Author"}],
      collections:["owned"]
    }});
    throw Error("Unexpected external search");
  };
  await enter("Search","Review Shared Copy");
  await tap("Search Connected Libraries");
  assert(button("Test Shared Library") && button("Review Shared Copy"));
  revokedAtTap = true;
  await tap("Review Shared Copy");
  assert(!button("Is This Your Book?") && button("Open Scanner"));
  assert(button("This shared edition could not be confirmed. Search again or enter the book manually."));
  assert.deepEqual(shareCalls,["list","view","list"]);
  revokedAtTap = false;
  await tap("Search Connected Libraries");
  const addBefore = ui;
  const lengthBefore = data.books.length;
  await act(async () => {
    ui = renderer.create(React.createElement(Reader,{repo,account:u,plan:{plan:"lifetime"}}));
  });
  await tap("Add");
  await enter("Search","Review Shared Copy");
  await tap("Search Connected Libraries");
  await tap("Review Shared Copy");
  assert(button("Save & Finish"));
  assert(!ui.root.findAllByType("TextInput").some(x=>x.props.accessibilityLabel==="Subtitle"),"New Book must not display Subtitle");
  assert.equal(ui.root.findAllByType("TextInput").find(x=>x.props.accessibilityLabel==="Title").props.value,"Review Shared Copy");
  assert.equal(data.books.length,lengthBefore);
  await act(async () => ui.unmount());
  ui = addBefore;
  await tap("Cancel");
  console.log("PASS authorized shared edition opens a new local draft without automatic save");
  stub.AppState.currentState = "background";
  console.log("PASS Add Book drops withdrawn library match before editing without sending search to other providers");
  const {completeEdition} = load("search.js");
  const metadataCalls = [];
  global.fetch = async url => {
    metadataCalls.push(url);
    if (url.includes("openlibrary")) return okJSON({"ISBN:9780306406157":{
      title:"Provider title",authors:[{name:"Provider Author"}],number_of_pages:444,
      publishers:[{name:"Example Press"}],cover:{large:"https://invalid.example/book.jpg"}
    }});
    return okJSON({items:[{volumeInfo:{title:"Wrong edition",pageCount:12,
      industryIdentifiers:[{type:"ISBN_13",identifier:"9780593405741"}]}}]});
  };
  const chosen = {title:"Personal Title",author:"Personal Author",isbn:"0306406152"};
  const stopLookup = new AbortController();
  const filled = await completeEdition(chosen,stopLookup.signal);
  assert.deepEqual(filled,{...chosen,pages:444,publisher:"Example Press"});
  assert.equal(chosen.pages,undefined);
  await completeEdition(safeSeed,stopLookup.signal);
  assert.equal(metadataCalls.length,2);
  assert(metadataCalls.every(url=>!url.includes("Personal")));
  console.log("PASS exact ISBN adds missing metadata only, preserves original and skips confirmed catalog editions");
  const reviewCalls = [];
  global.fetch = async url => {
    reviewCalls.push(url);
    if (url.includes("ttcCatalogLookup")) return okJSON({result:{books:[
      {title:"Review Fixture",isbn:"9780593405741",author:"Example"},
    ]}});
    return emptyCatalogs();
  };
  await enter("Search", data.books[0].title);
  await tap("Search Book Databases");
  assert(button("Is This Your Book?") && button("My Personal Library"));
  assert.equal(reviewCalls.length,0);
  await tap("Cancel");
  await enter("Search","Review Fixture");
  await tap("Search Book Databases");
  assert(button("Review Fixture"),"text search shows valid TTC results directly");
  assert(!button("Is This Your Book?"),"ordinary text results do not require a separate server confirmation");
  assert.equal(reviewCalls.filter(url=>url.includes("ttcCatalogLookup")).length,1,"one TTC text request without redundant verified-only lookup");
  console.log("PASS personal-first edition review, private field exclusion, and direct TTC text results");
  // Render the actual Add screen while another provider is still pending.
  let finishProgressive,progressiveSearch;
  global.fetch=async url=>{
    if(url.includes("ttcCatalogLookup"))return okJSON({result:{books:[{title:"Progressive Fixture",isbn:"9780593405741",author:"Example"}]}});
    if(url.includes("openlibrary"))return new Promise(resolve=>{finishProgressive=resolve;});
    return emptyCatalogs();
  };
  await enter("Search","Progressive Fixture");
  await act(async()=>{
    let searchButton=button("Search Book Databases");while(!searchButton.props.onPress)searchButton=searchButton.parent;
    progressiveSearch=searchButton.props.onPress();
    await new Promise(resolve=>setTimeout(resolve,0));
  });
  assert(finishProgressive,"a second provider is still searching");
  assert(button("Progressive Fixture"),"fast TTC row is visible before slow provider resolves");
  assert(button("Searching additional databases…")&&button("Cancel Search"));
  await act(async()=>{finishProgressive(okJSON({docs:[{title:"Progressive Fixture Extra",author_name:["Example"]}]}));await progressiveSearch;});
  assert(button("Progressive Fixture")&&button("Progressive Fixture Extra"));
  assert(!button("Searching additional databases…"));
  console.log("PASS actual Add UI displays results progressively before all databases finish");
  // The first provider can fill more than one page. Browsing already
  // available results must not wait for a slow provider or fetch again.
  let finishMore,ongoingMore,lookupCalls=0;
  global.fetch=async url=>{
    if(url.includes("ttcCatalogLookup")){lookupCalls++;return okJSON({result:{books:Array.from({length:12},(_,i)=>({title:i===0?"Page Fixture":"Page Fixture "+i,author:"Example"}))}});}
    if(url.includes("openlibrary"))return new Promise(resolve=>{finishMore=resolve;});
    return emptyCatalogs();
  };
  await enter("Search","Page Fixture");
  await act(async()=>{
    let searchButton=button("Search Book Databases");while(!searchButton.props.onPress)searchButton=searchButton.parent;
    ongoingMore=searchButton.props.onPress();await new Promise(resolve=>setTimeout(resolve,0));
  });
  assert(finishMore);assert(button("Page Fixture")&&button("Page 1 · 12 Results"));
  await tap("Next");assert(button("Page Fixture 10")&&!button("Page Fixture"));
  assert(button("Searching additional databases…"));
  await tap("Previous");assert(button("Page Fixture"));await tap("Next");
  assert.equal(lookupCalls,1,"loaded page navigation is local");
  await act(async()=>{finishMore(okJSON({docs:[{title:"Page Fixture Extra",author_name:["Example"]}]}));await ongoingMore;});
  assert(button("Page Fixture 10")&&button("Page Fixture Extra"));
  assert(button("Page 2 · 13 Results")&&!button("Page Fixture"));
  console.log("PASS already-loaded Add result pages are browsable before slower sources finish; late results append without page reset or extra catalog reads");

  global.fetch = async url => {
    if (url.includes("ttcCatalogLookup")) return okJSON({result:{books:[]}});
    if (url.includes("openlibrary")) return okJSON({docs:Array.from({length:12},(_,i)=>({title:"Found "+i}))});
    throw Error("Offline");
  };
  await enter("Search","Found");
  await tap("Search Book Databases");
  assert(button("Found 0") && !button("Found 10") && !button("Retry Failed Sources") && !button("Some Databases Were Unavailable"));
  await tap("Next");
  assert(button("Found 10") && !button("Found 0"));
  await tap("Previous");
  assert(button("Found 0"));
  await enter("Search","");
  assert(!button("Found 0") && !button("Retry Failed Sources"));
  stub.AppState.currentState = "active";
  let finishLate;
  global.fetch = async (url, req) => {
    if (url.includes("openlibrary")) return new Promise(resolve => { finishLate = resolve; });
    return okJSON({result:{books:[]}, items:[]});
  };
  await tap("Open Scanner");
  let pendingScan;
  await act(async () => {
    pendingScan = ui.root.findByType("MockCamera").props.codeScanner.onCodeScanned([{value:"9780306406157"}]);
    await new Promise(resolve=>setTimeout(resolve,380));
  });
  await tap("Cancel Search");
  await pendingScan;
  await act(async () => finishLate(okJSON({"ISBN:9780306406157":{title:"Late Book"}})));
  assert(button("Open Scanner") && !button("Late Book"));
  assert.equal(ui.root.findAllByType("TextInput").find(x=>x.props.accessibilityLabel==="Search").props.value,"9780306406157");
  global.fetch = async url => {
    if (url.includes("openlibrary")) throw Error("Offline");
    return emptyCatalogs();
  };
  await tap("Search Book Databases");
  assert(button("Search could not be completed. Try again or use Manual Entry.") && !button("Some Databases Were Unavailable") && !button("Retry Failed Sources") && !button("No matching books found."));
  global.fetch = async () => emptyCatalogs();
  await tap("Search Book Databases");
  assert(button("No matching books found."));
  assert(ui.root.findAllByType("Text").some(n=>n.children.join("").includes("1 Unmatched")));
  await tap("Search Book Databases");
  assert(ui.root.findAllByType("Text").some(n=>n.children.join("").includes("1 Unmatched")));
  stub.AppState.currentState = "background";
  await tap("Goals");
  await tap("Add");
  console.log("PASS cancelled scan ignores late results, preserves ISBN and counts unmatched once after ordinary search retry");
  global.fetch = priorSearch;
  lookupOnline = false;
  console.log("PASS Add Book ten-result navigation and removal of stale matches");
  await tap("Enter Book Manually");
  const pageNumberInput=()=>ui.root.findAllByType("TextInput").find(x=>x.props.accessibilityLabel==="Current Page");
  assert.equal(pageNumberInput().props.keyboardType,"number-pad");
  await act(async()=>pageNumberInput().props.onChangeText("47"));
  assert.equal(pageNumberInput().props.value,"47");
  await act(async()=>pageNumberInput().props.onChangeText(""));
  console.log("PASS Add Book Current Page uses a plain numeric entry, not a roller");
  await act(async () =>
    ui.root
      .findAllByType("TextInput")
      .find((x) => x.props.accessibilityLabel === "Title")
      .props.onChangeText("New Entry"),
  );
  // The iOS native inline date picker was observed stuck at Dec 1969 on
  // borrowed books. Exercise the actual Add Book route with no date.
  const returnPlatform=stub.Platform.OS;
  try{
    await tap("Collections");
    const borrowed=()=>ui.root.findAllByType("Pressable").find(n=>n.props.accessibilityRole==="switch"&&n.props.accessibilityLabel==="Borrowed");
    assert(borrowed());
    await act(async()=>borrowed().props.onPress());
    await tap("Collections");
    stub.Platform.OS="ios";
    await tap("Choose Date");
    const selectedDue=()=>ui.root.findAllByType("Pressable").find(n=>n.props.testID?.startsWith("return-due-day-")&&n.props.accessibilityState?.selected);
    assert.equal(selectedDue().props.testID,"return-due-day-"+model.today());
    assert.equal(ui.root.findAllByType("MockDatePicker").length,0,"iOS return date must not open the stuck native picker");
    await tap("Next month");
    const nextDate=selectedDue().props.testID.replace("return-due-day-","");
    assert.notEqual(nextDate,model.today());
    await tap("Cancel Return Due Date");
    assert(button("Choose Date"));
    await tap("Choose Date");
    assert.equal(selectedDue().props.testID,"return-due-day-"+model.today());
    await tap("Next month");
    await tap("Confirm Return Due Date");
    assert(button(nextDate));
    await tap(nextDate);
    assert.equal(selectedDue().props.testID,"return-due-day-"+nextDate);
    await tap("Cancel Return Due Date");
    await tap("Clear");
    stub.Platform.OS="android";
    await tap("Choose Date");
    assert.equal(selectedDue().props.testID,"return-due-day-"+model.today());
    assert.equal(ui.root.findAllByType("MockDatePicker").length,0);
    await selectCalendarDate("return-due","2027-01-05");
    await tap("Confirm Return Due Date");
    assert(button("2027-01-05"));
    await tap("Clear");
    await tap("Collections");
    await act(async()=>borrowed().props.onPress());
    await tap("Collections");
    console.log("PASS actual Add Book borrowed Return Due Date: iOS and Android identical local date popup, month navigation, cancel and confirm");
    // The acquired date used to append an inline calendar below every field.
    // Verify this exact Book Editor route now presents a local Popup in iOS.
    await tap("Collections");
    const ownedSwitch=()=>ui.root.findAllByType("Pressable").find(n=>n.props.accessibilityRole==="switch"&&n.props.accessibilityLabel==="Owned");
    assert(ownedSwitch()&&!ownedSwitch().props.accessibilityState.checked);
    await act(async()=>ownedSwitch().props.onPress());
    await tap("Collections");
    stub.Platform.OS="ios";
    await pressLabel("Choose Date Acquired");
    const selectedAcquired=()=>ui.root.findAllByType("Pressable").find(n=>n.props.testID?.startsWith("acquired-day-")&&n.props.accessibilityState?.selected);
    assert.equal(selectedAcquired().props.testID,"acquired-day-"+model.today());
    assert.equal(ui.root.findAllByType("MockDatePicker").length,0);
    assert(button("Date Acquired"));
    await tap("Previous month");
    const acquiredDate=selectedAcquired().props.testID.replace("acquired-day-","");
    await tap("Cancel Date Acquired");
    assert(!button(acquiredDate));
    await pressLabel("Choose Date Acquired");
    await tap("Previous month");
    await tap("Confirm Date Acquired");
    assert(button(acquiredDate));
    await pressLabel("Choose Date Acquired");
    assert.equal(selectedAcquired().props.testID,"acquired-day-"+acquiredDate);
    await tap("Cancel Date Acquired");
    await tap("Collections");
    await act(async()=>ownedSwitch().props.onPress());
    await tap("Collections");
    console.log("PASS actual Add Book Date Acquired popup at visible modal, cancellation and retained selection");
  }finally{stub.Platform.OS=returnPlatform}
  await tap("Add Reading Session");
  const oldDatePlatform=stub.Platform.OS;
  try{
    stub.Platform.OS="ios";
    await tap("Started · Choose Date");
    assert.equal(ui.root.findAllByType("MockDatePicker").length,0);
    await selectCalendarDate("history-started","2025-02-16");
    assert(button("Started · Choose Date"),"Calendar must not commit intermediate selection");
    await tap("Confirm Started Date");
    assert(button("Started · 2025-02-16"));
    await tap("Finished · Choose Date");
    await selectCalendarDate("history-finished","2025-03-17");
    await tap("Cancel Finished Date");
    assert(button("Finished · Choose Date"),"Cancel must not commit the draft");
    for(const os of ["android","web"]){
      stub.Platform.OS=os;
      await tap("Finished · Choose Date");
      await selectCalendarDate("history-finished","2025-03-17");
      await tap("Cancel Finished Date");
      assert(button("Finished · Choose Date"));
    }
    await tap("Finished · Choose Date");
    await selectCalendarDate("history-finished","2025-03-17");
    await tap("Confirm Finished Date");
    assert(button("Finished · 2025-03-17"));
    assert.equal(ui.root.findAllByType("MockDatePicker").length,0);
    await tap("Cancel"); // discard the unsaved reading-date session
  }finally{stub.Platform.OS=oldDatePlatform}
  await tap("Finished");
  await pressLabel("Genre / Categories");
  await enter("Search or enter genres","fant");
  await pressLabel("Fantasy");
  await enter("Search or enter genres","romantasy");
  await pressLabel("Romantasy");
  await enter("Search or enter genres","Solarpunk; Cozy Mystery, fantasy");
  await pressLabel("Add typed genres");
  await tap("Apply");
  assert.equal(ui.root.findAllByType("Pressable").find(x=>x.props.accessibilityLabel==="Genre / Categories").props.accessibilityValue.text,"Fantasy, Romantasy, Solarpunk, Cozy Mystery");
  await tap("Save & Finish");
  assert.equal(data.books.at(-1).title, "New Entry");
  assert.equal(data.books.at(-1).status,"Finished");
  assert.deepEqual(data.books.at(-1).readings,[],"Finished status without explicitly saved dates must not create a dated session");
  assert.deepEqual(data.books.at(-1).genres,["Fantasy","Romantasy","Solarpunk","Cozy Mystery"]);
  assert.equal(data.books.at(-1).genre,"Fantasy, Romantasy, Solarpunk, Cozy Mystery");
  assert(data.books.at(-1).genreManual);
  console.log("PASS new-book multi-select genre popup, typed list, staged Apply and saved genre arrays");
  await tap("Add Series / Boxed Set");
  assert(button("Members"));
  async function enter(label, value) {
    await act(async () =>
      ui.root
        .findAllByType("TextInput")
        .find((x) => x.props.accessibilityLabel === label)
        .props.onChangeText(value),
    );
  }
  await enter("Name", "Fixture Series");
  await enter("Find A Book", "New Entry");
  await tap("New Entry");
  await enter("Find A Book", "Unowned Volume");
  await tap("Add Missing Title");
  await tap("Save");
  assert.equal(data.books.at(-1).series, "Fixture Series");
  assert.equal(data.settings.seriesSets.at(-1).members.length, 2);
  assert.equal(
    new Set(data.settings.seriesSets.at(-1).members.map((m) => m.id)).size,
    2,
  );
  console.log(
    "PASS manual add through set editor, existing and missing titles",
  );
  await tap("Manage");
  for (const [section, title] of rules.manage) {
    await goManage(title);
    if (section === "about") {
      const original = require("node:fs").readFileSync("original/app.js","utf8").split("function aboutPanel(){")[1].split("function feedbackPanel(){")[0];
      const exactStory = Array.from(original.matchAll(/<(h4|p|blockquote)(?: class="about-tagline")?>([^<]+)<\/(?:h4|p|blockquote)>/g), m => m[2]);
      assert.equal(exactStory.length, 10);
      const aboutLinks=[["User Guide","/user-guide"],["How To Guides","/how-to"],["Screen Demonstrations","/guide-demos"],["Frequently Asked Questions","/faq"],["Contact & Support","/contact"],["Website Privacy Policy","/privacy"],["App & Website Terms Of Use","/terms"]];
      const assertAboutMenu=()=>{for(const label of ["Our Story","Icons & Badges","Visit Our Website",...aboutLinks.map(x=>x[0])])assert(button(label),label+" missing from About");};
      assertAboutMenu();
      const aboutRows=ui.root.findAllByProps({testID:"about-menu-row"});
      assert.deepEqual(aboutRows.map(n=>n.props.accessibilityLabel),["Icons & Badges",...aboutLinks.map(x=>x[0])]);
      assert.equal(aboutRows.length,8);
      aboutRows.forEach((n,i)=>{
        assert.equal(n.props.accessibilityRole,"button");
        const style=n.props.style({pressed:false});
        assert.equal(style.minHeight,44);
        assert.equal(style.borderTopWidth,i===0||i===6?0:1);
        assert.equal(n.props.style({pressed:true}).opacity,.65);
        const chevron=n.findByProps({testID:"about-row-chevron"});
        assert.equal(chevron.props.style.width,16);assert.equal(chevron.props.style.flexShrink,0);
        assert.equal(chevron.props.accessible,false);
      });
      const storyAction=ui.root.findByProps({testID:"about-story-action"});
      assert.equal(storyAction.props.style.alignSelf,"center");
      assert.equal(storyAction.props.style.width,"36%");
      assert.equal(storyAction.props.style.maxWidth,240);
      let url;const priorLinking=stub.Linking;stub.Linking={openURL:async value=>{url=value}};
      for(const [label,path] of aboutLinks){
        await tap(label);
        if(path==="/terms"){
          assert(button("Copyright Reports"));assert(button("Storage And Sharing"));
          await tap("View Online");await tap("Close");
        }
        assert.equal(url,"https://thethousandthchapter.com"+path);
      }
      await tap("Icons & Badges");assert(button("Icons & Badges"));await tap("‹ Back");assertAboutMenu();
      await tap("Our Story");
      for (const text of exactStory) assert(button(text), text);
      const logo = ui.root.findAllByType("Image").find(n=>n.props.accessibilityLabel==="The Thousandth Chapter app icon");
      assert(logo?.props.source.uri.startsWith("data:image/png;base64,"));
      const expo = require("../app.json").expo;
      const version = "Version "+expo.version+" · Build "+String(expo.android.versionCode).padStart(3,"0");
      pinned(version, "Visit Our Website");
      await tap("Visit Our Website");
      assert.equal(url,"https://thethousandthchapter.com");
      await tap("‹ Back");assertAboutMenu();stub.Linking=priorLinking;
      console.log("PASS About all menu items, verified link targets, separate story and icons navigation, fixed version and website action");
    }
    if (section === "guide") {
      const groups = require("./guide.json");
      assert.equal(groups.length, 13);
      assert.equal(groups.flatMap(g => g.items).length, 124);
      assert(groups.flatMap(g=>g.items).some(x=>x[0]==="Library Memories"));
      assert(!groups.flatMap(g=>g.items).some(([name,description])=>/Before You Buy/i.test(name)||/shopping scanner|sample shopping check/i.test(description)));
      const toggleGuide = async title => {
        const get = () => ui.root.findAllByType("Pressable").find(x => x.props.accessibilityLabel === title);
        assert(get(), title);
        await act(async () => get().props.onPress());
      };
      for (const group of groups) {
        await toggleGuide(group.title);
        const expanded = ui.root.findAllByType("Pressable").filter(x => x.props.accessibilityState?.expanded);
        assert.equal(expanded.length, 1);
        const entries=ui.root.findAllByProps({testID:"guide-entry"});
        assert.equal(entries.length,group.items.length);
        assert(ui.root.findAllByProps({testID:"guide-heading-symbol"}).every(n=>n.props.style.alignItems==="flex-start"));
        const widths=new Set();
        for (const [i,[name,desc]] of group.items.entries()) {
          const entry=entries[i],symbol=entry.findByProps({testID:"guide-entry-symbol"}),description=entry.findByProps({testID:"guide-entry-description"});
          assert.equal(symbol.props.style.alignItems,"flex-start");
          assert(entry.children.indexOf(symbol)<entry.children.indexOf(description));
          assert(description.findAllByType("Text").some(n=>n.children.join("")===name),name);
          assert(description.findAllByType("Text").some(n=>n.children.join("")===desc),desc);
          assert(!description.findAllByProps({testID:"guide-entry-symbol"}).length);
          widths.add(symbol.props.style.width);
        }
        assert.equal(widths.size,1,"All examples in a guide section use one left column");
        if(group.title==="Membership"){
          const badges=entries.map(n=>n.findByProps({testID:"membership-badge"}));
          assert.deepEqual(badges.map(n=>n.props.accessibilityLabel.split(" · ")[0]),["Bronze","Silver","Gold","Diamond"]);
          assert.deepEqual(badges.map(n=>n.findAllByType("Text")[0].children.join("")),["Free","Monthly","Annual","Lifetime"]);
          assert(badges.every(n=>n.findAllByType("Svg").length===1&&n.props.style.alignItems==="flex-start"));
        }
        if(group.title==="Reading Streak") {
          assert.equal(widths.values().next().value,70);
          for(const text of ["🔥🔥","🔥🔥🔥"])assert(entries.some(n=>n.findByProps({testID:"guide-entry-symbol"}).findAllByType("Text").some(x=>x.children.join("")===text)));
        }
        assert(!button("undefined"));
        if (group.title === "Reading Progress") assert(button("72%") && button("40%"));
        if (group.title === "Sharing & Cloud Sync") {
          for (const status of ["Pending","Accepted","Connected","Declined","Paused","Revoked","Expired","Disconnected"]) assert(button(status),status);
        }
      }
      const searchGuide = q => enter("Search Icons & Badges", q);
      await searchGuide("  rEvOkEd  ");
      assert(!button("Revoked"));
      await toggleGuide("Sharing & Cloud Sync");
      assert(button("Revoked") && !button("Declined"));
      await toggleGuide("Sharing & Cloud Sync");
      assert(!button("Revoked"));
      await searchGuide("no-such-symbol-999");
      assert(button("No matching icons or badges."));
      await searchGuide("");
      assert(button("Reading Progress") && !button("No matching icons or badges."));
      console.log("PASS compact guide renders all 124 prelaunch entries with left-aligned symbols, consistent section columns, multi-flame streaks, eight sharing states, progress samples, single accordion and trimmed search");
    }
    if (section === "insurance") {
      await tap("Export ⌄");assert(button("Printable PDF")&&button("Spreadsheet (CSV)")&&button("Export Missing Estimates"));await pressLabel("Dismiss popup");
      await pressLabel("Inventory filter");assert(button("All Owned Physical Books"));await pressLabel("Dismiss popup");
      await enter("Search by Title, Author or ISBN","Edited");
      assert(button("1 Supporting Record"));
      await tap("Add Estimate");
      const inputs=ui.root.findAllByType("TextInput").map(x=>x.props.accessibilityLabel);
      assert(inputs.indexOf("Replacement Cost")>=0 && inputs.indexOf("Replacement Cost")<inputs.indexOf("Title"));
      await enter("Replacement Cost","23.45");
      await enter("Valuation Source","Bookshop receipt");
      await tap("Save");
      assert(button("No books match this view."));
      assert.equal(data.books[0].replacementValue,23.45);
      assert.equal(data.books[0].valuationHistory.at(-1).values.source,"Bookshop receipt");
      assert.equal(data.books[0].insuranceDocuments[0].attachment.data,receipt);
      assert.equal(ui.root.findAllByType("TextInput").find(x=>x.props.accessibilityLabel==="Search by Title, Author or ISBN").props.value,"Edited");
      console.log("PASS Insurance Center direct valuation edit, filter return, retained receipt and local history");
    }
    if (section === "account") {
      const controls = () => ui.root.findAllByType("Pressable").filter(n=>n.props.accessibilityRole==="switch");
      assert.equal(controls().length, 28);
      assert.equal(controls().filter(n=>n.props.accessibilityState.checked).length,2);
      const email = ()=>controls().find(n=>n.props.accessibilityLabel==="New Library Invitations by email");
      await act(async () => email().props.onPress());
      pinned("Apply");
      await tap("Apply");
      assert.equal(data.alerts.email_invitation, true);
      assert.equal(data.alerts.email_accepted, undefined);
      await goManage("Notifications & Updates");
      // Master disable is staged; individual settings survive apply and reenable.
      let confirm;
      const oldAlert=stub.Alert.alert;
      stub.Alert.alert=(title,msg,actions)=>{confirm=actions.at(-1).onPress};
      try {
        await pressLabel("Disable notifications");
        await tap("Disable");
        assert(controls().every(n=>n.props.accessibilityState.disabled));
        await tap("Apply");
        assert.equal(data.alerts.notificationsEnabled,false);
        assert.equal(data.alerts.email_invitation,true);
        await goManage("Notifications & Updates");
        await pressLabel("Enable notifications");
        await tap("Enable"); await tap("Apply");
        assert.equal(data.alerts.notificationsEnabled,true);
        await goManage("Notifications & Updates");
        assert(email().props.accessibilityState.checked);
        await pressLabel("Restore notification defaults");
        await tap("Restore");
        assert.equal(controls().filter(n=>n.props.accessibilityState.checked).length,2);
        // Undo staged defaults by tapping back to saved value, test remains unchanged.
        await act(async()=>email().props.onPress());
        assert(!button("Apply"));
      } finally {stub.Alert.alert=oldAlert}
    }
    if (section === "sharing") {
      const sharingPills=ui.root.findAllByType("Pressable").filter(n=>n.props.testID==="sharing-action");
      assert(sharingPills.length>=3);
      assert(sharingPills.every(n=>{const s=n.props.style({pressed:false});return s.minHeight===26&&s.borderRadius===13}));
      await pressLabel("Connect to My Library");
      await enter("Email of the Registered User", "fixture@example.invalid");
      await pressLabel("Wishlist");
      pinned("Save Invitation Draft", "Close");
      await tap("Save Invitation Draft");
      assert.deepEqual(data.privateInvitations[0].collections, [
        "owned",
        "wishlist",
      ]);
      await tap("Borrowing & Lending");
      assert(button("Lending")&&button("Borrowing"));
      await tap("‹ Back");
    }
    if (section === "feedback") {
      await pressLabel("Feedback Type");
      await tap("Bug Report");
      assert(ui.root.findAllByType("TextInput").find(n=>n.props.accessibilityLabel==="Your Message").props.style.minHeight>=120);
      assert(!button("Private review saves a local draft without sending feedback."));
      await enter("Your Message", "Test fixture, no submission.");
      pinned("Save Draft");
      await tap("Save Draft");
      assert.equal(data.feedbackType, "bug");
    }
  }
  await tap("Home");
  await act(async () => ui.unmount());
  repo.close();
  const restored = await openReview(auth, () => true, disk);
  assert.equal(restored.snapshot().books[0].replacementValue,23.45);
  assert.equal(restored.snapshot().books[0].notes, "Saved notes");
  assert.equal(restored.snapshot().privateInvitations.length, 1);
  assert.equal(restored.snapshot().alerts.email_invitation, true);
  assert.equal(restored.snapshot().feedbackType, "bug");
  console.log(
    "PASS account alerts, invitation lists, loan navigation and feedback drafts survive local restart",
  );
  assert.equal(calls.length, networkBeforeEdits);
  restored.close();
  console.log(
    "PASS native host with stub controls, all tabs and nine Manage destinations, book edit, Goals, log, archives, imports, entitlement and audit rules",
  );
}
test().catch((e) => {
  console.error(e);
  process.exit(1);
});

async function verifyAvatar() {
  mocks["expo-image-manipulator"] = {
    SaveFormat: { PNG: "png", JPEG: "jpeg" },
  };
  const { avatarActions, avatarJPEG } = load("Avatar.jsx");
  assert.deepEqual(avatarActions(301, 220), [{resize:{width:160}}]);
  assert.deepEqual(avatarActions(260, 340), [{resize:{height:160}}]);
  assert.deepEqual(avatarActions(301,220,{square:true}),[{crop:{originX:40,originY:0,width:220,height:220}},{resize:{width:160,height:160}}]);
  assert.deepEqual(avatarActions(260,341,{square:true}),[{crop:{originX:0,originY:40,width:260,height:260}},{resize:{width:160,height:160}}]);
  assert.deepEqual(avatarActions(240,240,{square:true}),[{resize:{width:160,height:160}}]);
  assert.throws(()=>avatarActions(0,240,{square:true}),/dimensions/);
  const levels = [];
  const encode = async (uri, actions, opts) => {
    if (!actions.length) return { uri: "local", width: 400, height: 250 };
    assert.deepEqual(actions, [{resize:{width:160}}]);
    levels.push(opts.compress);
    return { base64: opts.compress > 0.5 ? "a".repeat(24000) : "YWJj" };
  };
  assert.equal(await avatarJPEG("file", encode), "data:image/jpeg;base64,YWJj");
  assert.deepEqual(levels, [0.82, 0.65, 0.48]);
  assert.equal(await avatarJPEG("selfie",async(uri,actions)=>{
    if(!actions.length)return {uri:"normalized",width:240,height:320};
    assert.deepEqual(actions,[{crop:{originX:0,originY:40,width:240,height:240}},{resize:{width:160,height:160}}]);return {base64:"YWJj"};
  },()=>{},{square:true}),"data:image/jpeg;base64,YWJj");
  const removed=[];
  await assert.rejects(avatarJPEG("original",async(u,a)=>{if(a.length)throw Error("failed");return {uri:"temp",width:10,height:10}},p=>removed.push(p)));
  assert.deepEqual(removed,["temp"]);
  const {discardCache}=load("cacheFiles.js");
  for(const path of ["file:///cache/ok.jpg","file:///cache/../private","file:///cache-other/image","content://library/book","file:///cache/%2e%2e/doc"])discardCache(path,"file:///cache/",p=>removed.push(p));
  assert.deepEqual(removed,["temp","file:///cache/ok.jpg"]);
  console.log("PASS cache cleanup after failed compression and protection of non-cache files");
  console.log("PASS profile full-frame resizing and compression fallback");
}
verifyAvatar().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
async function verifyLookupNotice(){
 const {createLookupNoticeSession,LOOKUP_NOTICE_KEY}=load("LookupNotice.jsx");
 let value=null,reads=0,writes=0,policyCalls=0,failWrite=false;
 const storage={getItem:async k=>{assert.equal(k,LOOKUP_NOTICE_KEY);reads++;return value},setItem:async(k,v)=>{assert.equal(k,LOOKUP_NOTICE_KEY);writes++;if(failWrite){failWrite=false;throw Error("transient")};value=v}};
 const policy=async()=>{policyCalls++;return {google:false,open:false,googleArt:false,openArt:true,publisherArt:false}};
 let coordinator=createLookupNoticeSession(storage,policy);
 const [one,two]=await Promise.all([coordinator.check(),coordinator.check()]);
 assert(one&&two);assert.equal(reads,1);assert.equal(policyCalls,1);
 const search={},editor={};assert(coordinator.claim(search));assert(!coordinator.claim(editor),"multiple mounted screens cannot open duplicate popups");
 coordinator.release(search);assert(coordinator.claim(editor));await coordinator.dismiss(false);
 assert(!coordinator.claim(search));assert.equal(await coordinator.check(),false);assert.equal(writes,0);
 coordinator=createLookupNoticeSession(storage,policy);assert.equal(await coordinator.check(),true,"Remind Me Later permits a new cold session");
 failWrite=true;await coordinator.dismiss(true);assert.equal(writes,2);assert.equal(value,"seen");
 const next=createLookupNoticeSession(storage,policy);assert.equal(await next.check(),false);assert.equal(policyCalls,2,"persisted acknowledgment bypasses policy query");
 console.log("PASS provider lookup notice single display across screens, session reminder, persistent Don't Show Again, storage retry and retained legacy acknowledgement");
}
verifyLookupNotice().catch(e=>{console.error(e);process.exitCode=1});
const { restoreOrder, layoutRows } = load("Layout.jsx");
const order = restoreOrder(
  ["summary:reading", "tile:a", "tile:b", "row:own:recent"],
  {
    homeLayout: [
      { key: "tile:b", column: 2 },
      { key: "tile:b" },
      { key: "obsolete" },
      { key: "row:own:recent" },
    ],
  },
);
assert.deepEqual(
  order.map((x) => x.key),
  ["tile:b", "row:own:recent", "summary:reading", "tile:a"],
);
assert.deepEqual(layoutRows(order)[0], [null, order[0], null]);
console.log("PASS saved Home layout order, gaps and duplicate suppression");
const { placeTile, hitTile } = load("Layout.jsx");
const slots = ["a", "b", "c", "d"].map((key) => ({
  key: "tile:" + key,
  column: 0,
}));
const swapped = placeTile(slots, "tile:a", 1, 0);
assert.deepEqual(
  swapped.map((x) => x.key),
  ["tile:d", "tile:b", "tile:c", "tile:a"],
);
const gap = placeTile(slots, "tile:c", 1, 2);
const replayed = layoutRows(
  restoreOrder(
    slots.map((x) => x.key),
    { homeLayout: gap },
  ),
);
assert.equal(replayed[0][2], null);
assert.equal(replayed[1][2].key, "tile:c");
assert.equal(placeTile(slots, "tile:b", 0, 1), slots);
const boxes = new Map([[2, { x: 10, y: 50, width: 300, height: 70 }]]);
assert.deepEqual(hitTile(boxes, 210, 90), { index: 2, column: 2 });
assert.equal(hitTile(boxes, 311, 100), null);
assert.equal(hitTile(boxes, 11, 30), null);
console.log(
  "PASS Home tile drop targets, swap, empty column, persistence and outside cancel",
);
const { commitChecklist, stageCopy, candidates } = load("checklist.js");
const missingCopy = { id: "m1", title: "Member", isbn: "0306406152" };
const stagedCopy = stageCopy(missingCopy, null, "owned", "Paperback");
const setFixture = { books: [], settings: {} };
const setDraft = {
  id: "set1",
  name: "Outer",
  kind: "box",
  isbn: "9780306406157",
  members: [{ ...missingCopy, bookId: stagedCopy.id }],
};
const planned = new Map([[stagedCopy.id, { book: stagedCopy }]]);
assert.throws(
  () => commitChecklist(setFixture, setDraft, planned),
  /outer box/,
);
assert.deepEqual(setFixture, { books: [], settings: {} });
assert.throws(
  () => stageCopy(missingCopy, { borrowed: true }, "owned", "Hardcover"),
  /borrowed/,
);
assert.throws(
  () => stageCopy(missingCopy, { owned: true }, "wishlist"),
  /already owned/,
);
assert.equal(candidates(missingCopy, [stagedCopy], []).length, 1);
assert.equal(candidates(missingCopy, [stagedCopy], setDraft.members).length, 0);
assert.throws(
  () =>
    commitChecklist(
      setFixture,
      { ...setDraft, members: [...setDraft.members, ...setDraft.members] },
      planned,
    ),
  /linked once/,
);
assert.equal(setFixture.books.length, 0);
console.log(
  "PASS checklist rollback, ISBN equivalence, borrowed protection and duplicate link prevention",
);
const batch = load("batch.js");
const dup = batch.scanned(
  batch.emptyBatch(),
  [{ isbn: "9780593405741" }],
  "9780593405741",
);
assert.equal(dup.duplicates, 1);
const missed = batch.finishLookup(dup, []);
const stack = [{ name: "Add Book", batch: missed }, { name: "New Book" }];
const again = batch.afterSave(stack, true);
assert.deepEqual(again[0].batch, { added: 1, duplicates: 1, review: 1 });
assert.equal(again[0].scan, true);
const done = batch.afterSave([...again, { name: "New Book" }], false);
assert.equal(done[0].batch.added, 2);
assert.equal(done[0].scan, false);
assert.equal(stack[0].batch.added, 0);
console.log(
  "PASS rapid scan duplicate, unmatched, Save & Next and Save & Finish counters",
);
const {boxedSetMetadata,addBoxContents}=load("boxLookup.js");
const testSetISBN="9780593405741";
const boxMetadata=boxedSetMetadata(testSetISBN,[{isbn:testSetISBN,title:"Fixture Boxed Set",author:"Fixture Author"},{isbn:"9780306406157",title:"Unrelated"}],{isbn_13:[testSetISBN],title:"Fixture Boxed Set",table_of_contents:[{title:"Book One"},{title:"Book Two"},{title:"Chapter 1"},{title:"Book One"},{title:"Outer ISBN",isbn:testSetISBN},{title:"Nested chapter",level:2}]});
assert.equal(boxMetadata.name,"Fixture Boxed Set");assert.equal(boxMetadata.author,"Fixture Author");assert.deepEqual(boxMetadata.contents.map(x=>x.title),["Book One","Book Two"]);
assert.deepEqual(boxedSetMetadata(testSetISBN,[],{isbn_13:["9780306406157"],title:"Wrong Set",table_of_contents:[{title:"Wrong"}]}).contents,[]);
const oldMembers=[{id:"keep",title:"Book One",bookId:"owned-copy"}];const added=addBoxContents(oldMembers,boxMetadata.contents,testSetISBN);assert.equal(added.length,2);assert.equal(added[0].bookId,"owned-copy");assert.equal(added[1].title,"Book Two");assert(!added[1].bookId);
console.log("PASS exact boxed-set metadata, review-only contents, outer ISBN exclusion, duplicate members and existing links");
const { sessionPatch, applyHistory } = load("History.jsx");
const first = {
  id: "a",
  tbr: true,
  readings: [
    {
      id: "1",
      started: "2025-01-01",
      finished: "",
      note: "memo",
      daily: { "2025-01-01": true },
    },
  ],
};
const updated = sessionPatch(
  first,
  0,
  { started: "2025-01-01", finished: "2025-02-01" },
  "2025-02-02",
);
assert.equal(updated.status, "Finished");
assert.equal(updated.tbr, false);
assert.equal(updated.readings[0].note, "memo");
assert.deepEqual(updated.readings[0].daily, first.readings[0].daily);
assert.throws(() =>
  sessionPatch(
    first,
    -1,
    { started: "2025-01-01", finished: "" },
    "2025-02-02",
  ),
);
assert.throws(() =>
  sessionPatch(
    first,
    0,
    { started: "2025-02-02", finished: "2025-02-01" },
    "2025-02-02",
  ),
);
assert.throws(() =>
  sessionPatch(first, 0, { started: "", finished: "2025-02-03" }, "2025-02-02"),
);
assert.deepEqual(sessionPatch({...first,status:"Finished"},0,{started:"",finished:""},"2025-02-02"),{readings:[{...first.readings[0],started:"",finished:""}],status:"Finished"});
assert.equal(sessionPatch({...first,status:"Finished"},0,{started:"2025-01-01",finished:""},"2025-02-02").status,"Finished");
assert.throws(()=>sessionPatch(first,-1,{started:"",finished:""},"2025-02-02"));
assert.equal(sessionPatch(first, 0, null).readings.length, 0);
const localData = { books: [{ ...first }] };
applyHistory(localData, first, updated);
assert.throws(() => applyHistory(localData, first, updated));
assert.equal(first.readings[0].finished, "");
console.log(
  "PASS reading dates, preserved notes and daily records, removal and conflict checks",
);
async function verifyInventory() {
  const records = load("records.js");
  const { createInsurancePdf } = load("insurancePdf.js");
  const books = Array.from({ length: 130 }, (_, i) => ({
    title: "Grâce — " + i,
    author: "Author",
    replacementValue: i ? 12 : null,
    shelf: "North",
  }));
  const report = records.insuranceReportData(
    books,
    "Fixture",
    "2026-01-01T00:00:00.000Z",
  );
  assert(report.summary.includes("129 Valued"));
  assert(report.summary.includes("$1,548.00"));
  const bytes = await createInsurancePdf(
    report,
    require("fs").readFileSync(
      "node_modules/@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf",
    ),
  );
  const doc = await require("pdf-lib").PDFDocument.load(bytes);
  assert(doc.getPageCount() > 2);
  assert.equal(doc.getTitle(), "Insurance Inventory");
  console.log(
    "PASS 130-book insurance PDF, valuation totals, page count and metadata",
  );
}
verifyInventory().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
const fixture = { books: [{ id: "1" }, { id: "2" }], settings: {} };
const series = {
  name: "My Series",
  id: "s",
  kind: "series",
  members: [{ title: "One", bookId: "1" }, { title: "Two" }],
};
model.saveSet(fixture, series);
assert.equal(fixture.books[0].series, "My Series");
model.attachMember(fixture, { setId: "s", index: 1, title: "Two" }, "2");
assert.equal(fixture.books[1].series, "My Series");
model.saveSet(fixture, {
  ...series,
  name: "Updated",
  members: [series.members[1]],
});
assert.equal(fixture.books[0].series, "");
assert.equal(fixture.books[1].series, "Updated");
assert.throws(() =>
  model.saveSet(fixture, {
    ...series,
    isbn: "9780593405741",
    members: [{ isbn: "9780593405741" }],
  }),
);
console.log(
  "PASS set member linking, rename, unlink and box ISBN conflict checks",
);

function verifySharing() {
  const {
    previewChange,
    previewRows,
    requestLoan,
    changePermission,
    invite,
    recordLoan,
    loanPreview,
    loanDraft,
  } = load("sharing.js");
  const base = {
    direction: "outgoing",
    status: "accepted",
    role: "viewer",
    collections: ["owned", "wishlist"],
    id: "1",
    borrowingAllowed: true,
    recipientEmail: "reader@example.invalid",
  };
  const received = {
    ...base,
    direction: "incoming",
    status: "pending",
    id: "2",
  };
  const d = {};
  const rows = () => previewRows([base, received], d);
  const patch = (mode, value) => previewChange(d, rows()[0], mode, value);
  patch("Access", "paused");
  assert.throws(() => patch("Edit", ["owned"]));
  patch("Access", "accepted");
  patch("Contribute", "contributor");
  patch("Edit", ["tbr"]);
  assert.equal(rows()[0].role, "contributor");
  assert.equal(rows()[0].borrowingAllowed, false);
  assert.throws(() => patch("Borrowing", true));
  assert.throws(() => patch("Edit", []));
  patch("Access", "revoke");
  assert.throws(() => patch("Access", "accepted"));
  assert.equal(base.status, "accepted");
  assert.equal(
    previewRows([{ ...base, status: "paused" }], d)[0].status,
    "paused",
  );
  previewChange(d, rows()[1], "accept");
  assert.equal(rows()[1].canOpen, false);
  assert.equal(
    previewRows([{ ...received, status: "accepted" }], d)[0].canOpen,
    true,
  );
  const self = "self@example.invalid";
  assert.throws(() => invite(d, self, ["owned"], self, rows()));
  assert.throws(() => invite(d, "r@example.invalid", [], self, rows()));
  invite(d, "R@example.invalid", ["readingStatus", "owned"], self, rows(), 100);
  assert.throws(() =>
    invite(d, "r@example.invalid", ["owned"], self, previewRows([], d, 101)),
  );
  assert.equal(previewRows([], d, 100 + 7 * 86400000)[0].status, "expired");
  previewChange(d,previewRows([],d,100+7*86400000)[0],"remove");assert.equal(previewRows([],d,100+7*86400000)[0].hidden,true);
  const now = new Date(2026, 11, 14, 12);
  const loan = { id: "a", revision: 1, status: "requested" };
  const route = { id: "a", collections: ["owned"], libraryName: "Shared" };
  const b = {
    title: "One",
    loanBookId: "one",
    loanAvailability: "available",
    notes: "private",
  };
  requestLoan(d, route, b);
  assert.throws(() => requestLoan(d, route, b));
  assert.equal(d.privateLoans[0].book.notes, undefined);
  recordLoan(d, d.privateLoans[0], "borrowing", "loanCancel", "", now);
  assert.equal(d.privateLoans[0].status, "cancelled");
  const record = (action, date) =>
    recordLoan(d, loan, "lending", action, date, now);
  record("loanApprove");
  assert.equal(loanPreview(loan, "lending", d).dueDate, "");
  assert.throws(() => record("loanHandover", "2026-12-13"));
  record("loanHandover", "");
  record("loanChangeDue", "2026-12-16");
  assert.equal(loanPreview(loan, "lending", d).dueDate, "2026-12-16");
  {
    const restarted=JSON.parse(JSON.stringify(d));
    assert.equal(loanPreview(loan,"lending",restarted,"2026-12-16").overdue,false);
    assert.equal(loanPreview(loan,"lending",restarted,"2026-12-17").overdue,true);
    console.log("PASS local loan return date survives serialization and becomes overdue only after the due day");
  }
  assert.throws(() => record("loanReturnRequest"));
  record("loanConfirmReturn");
  assert.equal(loanPreview(loan, "lending", d).status, "returned");
  assert.equal(
    loanPreview({ ...loan, revision: 2 }, "lending", d).status,
    "requested",
  );
  assert.equal(
    loanDraft({ status: "active" }, "loanReturnRequest", "", "borrowing", now)
      .status,
    "returnPending",
  );
  console.log(
    "PASS private sharing, invitation expiry, access boundaries, loan handover, dates, return and stale revisions",
  );
}
verifySharing();
const { stageAlert, defaultChanges, stageMaster, masterEnabled } = load("Preferences.jsx");
const channels = load("transfers.js");
assert.equal(Object.keys(channels.pushCategories).length, 14);
assert.equal(
  Object.values(channels.alertGroups).flatMap((g) => g[2]).length,
  14,
);
const prefs = { email_accepted: true, loanRequest: false, unknown: 77 };
assert.deepEqual(defaultChanges(prefs), {
  email_accepted: false,
});
for(const kind of Object.keys(channels.pushCategories)) for(const c of ["push","email"]) assert.equal(channels.alertPreference({},kind,c),kind==="requiredUpdate");
assert.equal(channels.alertPreference({invitation:true},"invitation","push"),true);
assert.equal(channels.alertPreference({email_requiredUpdate:false},"requiredUpdate","email"),false);
assert.deepEqual(stageMaster(prefs,{},false),{notificationsEnabled:false});
assert.deepEqual(stageMaster(prefs,{notificationsEnabled:false},true),{});
assert.equal(masterEnabled({notificationsEnabled:false}),false);
assert.deepEqual(defaultChanges({notificationsEnabled:false,invitation:true}),{notificationsEnabled:true,invitation:false});
const staged = stageAlert(prefs, {}, "accepted", "email", false);
assert.deepEqual(staged, { email_accepted: false });
assert.deepEqual(stageAlert(prefs, staged, "accepted", "email", true), {});
console.log(
  "PASS independent email and push preferences, restore defaults and undo",
);
async function verifyRecommendations() {
  const r = load("ranking.js"),
    ui = load("Discovery.jsx");
  const books = Array.from({ length: 20 }, (_, i) => ({
    title: "Fixture " + i,
    author: "A. Reader",
    status: "Finished",
    notes: "private words",
    readings: [{ finished: "2026-01-01" }],
  }));
  assert.equal(r.recommendationProfile(books.slice(0, 19)), null);
  const early={earlyRecommendations:true};
  assert(r.recommendationProfile(books.slice(0,18),early));
  assert.equal(r.recommendationProfile([],early),null);
  const profile = r.recommendationProfile(books);
  assert.equal(profile.language, "en");
  assert(!ui.terms(profile).join("").includes("private words"));
  const results = r.searchEditionRows(
    {
      author_name: ["A. Reader"],
      editions: {
        docs: [
          {
            key: "/books/OL101M",
            title: "A New Volume",
            language: ["eng"],
            cover_i: 3,
          },
          {
            key: "/books/OL102M",
            title: "Other",
            language: ["spa"],
            cover_i: 2,
          },
        ],
      },
    },
    "en",
  );
  assert.equal(results.length, 1);
  assert.equal(ui.shortlist(profile, [...results, ...results]).length, 1);
  {
    let raw="",queries=0,covers=0,writes=0;
    const paints=[];
    const cache={exists:false,create(){this.exists=true},async text(){return raw},write(v){writes++;raw=v}};
    const services={cache,query:async()=>{queries++;return [{...results[0],notes:"private",owner:"never cache"}]},cover:async()=>{covers++;return "data:image/jpeg;base64,YWJj"}};
    const paint=rows=>paints.push(rows.map(r=>r.book.title));
    const run=(signal=new AbortController().signal)=>ui.recommend("fixture",profile,paint,signal,services);
    await run();
    assert.deepEqual(paints.at(-1),["A New Volume"]);
    assert.equal(covers,1);assert.equal(writes,1);
    assert(!raw.includes("private")&&!raw.includes("never cache"));
    const initialQueries=queries;
    await run();assert.equal(queries,initialQueries);
    raw=JSON.stringify({...JSON.parse(raw),at:0});
    services.query=async()=>{throw Error("offline")};
    await run();assert.equal(writes,1);assert.deepEqual(paints.at(-1),["A New Volume"]);
    services.query=async()=>[results[0],{...results[0],title:"Fresh Volume",editionKey:"/books/OL999M",workKey:"/works/OL999W"}];
    await run();
    assert.equal(covers,2);assert(paints.at(-1).includes("Fresh Volume"));
    assert.equal(writes,2);
    raw=JSON.stringify({...JSON.parse(raw),at:0});
    const ctl=new AbortController();
    services.query=async()=>{ctl.abort();return results};
    await run(ctl.signal);assert.equal(writes,2);
    console.log("PASS Home recommendation refresh, edition cover reuse, private field exclusion, offline fallback and interrupted request");
  }
  assert.equal(
    ui.shortlist(profile, [
      { ...results[0], title: "Fixture 1: Special Edition" },
    ]).length,
    0,
  );
  const local = {
    books: [...books, { title: "A New Volume", notes: "keep", id: "x" }],
    settings: {},
  };
  ui.addSuggestion(local, results[0], true, true);
  assert.equal(local.books.length, 21);
  assert(local.books.at(-1).wishlist && local.books.at(-1).tbr);
  assert.equal(local.books.at(-1).notes, "keep");
  assert.throws(() => ui.addSuggestion(local, results[0], true, false));
  const shared = { id: "1", canOpen: true, collections: ["readHistory"] };
  const sharedId="a".repeat(64),ownedRow={source:sharedId,kind:"owned"};
  assert.deepEqual(rules.homeRowSelection({homeRows:[ownedRow],hideRecommendations:true}),[ownedRow]);
  assert.equal(ui.approvedRows([ownedRow],[{id:sharedId,canOpen:true,collections:["owned","tbr","wishlist"]}]).length,1);
  assert.equal(ui.approvedRows([ownedRow],[{id:sharedId,canOpen:true,collections:["tbr","wishlist"]}]).length,0);
  assert.equal(
    ui.approvedRows(
      [
        { source: "1", kind: "reading" },
        { source: "1", kind: "finished" },
      ],
      [shared],
    ).length,
    1,
  );
  assert.equal(
    ui.approvedRows(
      [{ source: "1", kind: "finished" }],
      [{ ...shared, canOpen: false }],
    ).length,
    0,
  );
  console.log(
    "PASS recommendation threshold, language filters, deduplication, preserved library fields and shared shelf permissions",
  );
}
verifyRecommendations().catch(e=>{console.error(e);process.exitCode=1});
function verifyPlans() {
  const { mobileMode, checkEdit, planName, connectedMethods } =
    load("plans.js");
  const { freeMobileLimits } = load("planRules.js");
  const free = {
    mobileLibrary: "free",
    tier: "free",
    canChangeBooks: true,
    limits: freeMobileLimits,
  };
  assert.equal(mobileMode(free), "free");
  const {limitedPayload}=load("plans.js");
  const oldFree={...free,limits:{...freeMobileLimits,books:20,savedIsbnScans:5}};
  assert.equal(mobileMode(oldFree),"free");
  const receipt="a".repeat(32);
  assert.deepEqual(limitedPayload(oldFree,{receipt}),{receipt});
  assert.deepEqual(limitedPayload(free,{receipt}),{receipt,freeVersion:2});
  for(const mismatch of [{books:20},{savedIsbnScans:5},{customCollections:2}]){
    const mixed={...free,limits:{...free.limits,...mismatch}};
    assert.equal(mobileMode(mixed),"locked");
    assert.throws(()=>limitedPayload(mixed,{receipt}));
  }
  const oldFull={books:Array.from({length:20},(_,i)=>({id:String(i)})),settings:{},used:5};
  checkEdit(oldFree,oldFull,oldFull,false);
  assert.throws(()=>checkEdit(oldFree,oldFull,{...oldFull,used:6},true));
  assert.throws(()=>checkEdit(oldFree,oldFull,{...oldFull,books:[...oldFull.books,{id:"21"}]}));
  checkEdit(free,oldFull,{...oldFull,used:6},true);
  assert.deepEqual(limitedPayload(oldFree,{purpose:"view"}),{purpose:"view"});
  console.log("PASS exact legacy and current limits, fail-closed mixed profiles, receipt and archive formats");
  assert.equal(
    mobileMode({ ...free, limits: { ...freeMobileLimits, books: 21 } }),
    "locked",
  );
  assert.equal(
    mobileMode({
      ...free,
      archive: { plan: "monthly", endedAtMs: 1 },
      canExportFullCollectionCsv: true,
    }),
    "free",
  );
  const annual = {
    tier: "free",
    mobileLibrary: "annual-read-only",
    archive: { plan: "annual", endedAtMs: 123 },
    canChangeBooks: false,
    canExportFullCollectionCsv: true,
  };
  assert.equal(mobileMode(annual), "annual-read-only");
  assert.deepEqual(limitedPayload(annual,{purpose:"view"}),{purpose:"view"});
  assert.equal(mobileMode({ ...annual, canChangeBooks: true }), "locked");
  const first = { settings: {}, used: 9, books: [] };
  const last = {
    ...first,
    used: 10,
    books: Array.from({ length: 25 }, (_, i) => ({ id: String(i) })),
  };
  checkEdit(free, first, last, true);
  assert.throws(() => checkEdit(free, last, { ...last, used: 11 }, true));
  assert.throws(() =>
    checkEdit(free, last, { ...last, books: [...last.books, { id: "extra" }] }),
  );
  assert.throws(() =>
    checkEdit(free, first, {
      ...first,
      settings: { virtualShelves: ["a", "b"] },
    }),
  );
  assert.throws(() =>
    checkEdit(free, first, { ...first, settings: { theme: "Invalid" } }),
  );
  assert.throws(() => checkEdit(annual, first, last));
  assert.equal(
    planName({ betaTester: true }),
    "Beta Tester",
  );
  assert.deepEqual(
    connectedMethods({
      providerData: [
        { providerId: "password" },
        { providerId: "google.com" },
        { providerId: "google.com" },
      ],
    }),
    ["Email", "Google"],
  );
  console.log(
    "PASS free limits, monthly and annual expiry, invalid plan denial, linked accounts and beta status",
  );
}
verifyPlans();
function verifyPhotoIsolation() {
  const { BookCoverEditor } = load("../port/camera/CoverCamera.jsx");
  const saved = { cover: "original", signaturePhoto: "old", coverZoom: 2 };
  let draft = saved;
  const make = (signature) =>
    BookCoverEditor({
      signature,
      setDraft: (f) => (draft = f(draft)),
      onClose: () => {},
    });
  assert.equal(make(true).props.detectEdges,false);
  assert.equal(make(false).props.detectEdges,true);
  make(true).props.onApply("signature");
  assert.deepEqual(draft, {
    cover: "original",
    signaturePhoto: "signature",
    coverZoom: 2,
  });
  make(false).props.onApply("cover");
  assert.equal(draft.signaturePhoto, "signature");
  assert.equal(draft.coverZoom, 1);
  assert.equal(saved.signaturePhoto, "old");
  const { insuranceFilteredBooks } = load("records.js");
  const scanned=[{title:"ISBN Edition",isbn:"0-306-40615-2"}];
  assert.equal(insuranceFilteredBooks(scanned,"9780306406157","all").length,1);
  assert.equal(insuranceFilteredBooks(scanned,"9780306406158","all").length,0);
  console.log("PASS ISBN camera searches match hyphenated ISBN-10 and ISBN-13 editions");
  const inventory = [
    { title: "One", signed: true, replacementValue: 0 },
    {
      title: "Two",
      isbn: "123",
      insuranceDocuments: [{ id: "doc", kind: "receipt", title: "Receipt" }],
    },
    { title: "Three", demo: true },
  ];
  assert.equal(
    insuranceFilteredBooks(inventory, "", "collectible")[0].title,
    "One",
  );
  assert.equal(
    insuranceFilteredBooks(inventory, "12", "documents")[0].title,
    "Two",
  );
  assert.equal(insuranceFilteredBooks(inventory).length, 1);
  console.log(
    "PASS independent cover and signature drafts, inventory scopes and zero-valued copies",
  );
}
verifyPhotoIsolation();
const onboarding = load("Onboarding.jsx");
const start = {
  onboardingComplete: false,
  goals: { 2024: 3 },
  userProfile: { firstName: "Test", lastName: "Reader" },
};
assert.throws(() =>
  onboarding.setupLibrary(
    start,
    { libraryName: "A", ownershipGoal: 1, readingGoal: 0, theme: "Classic" },
    false,
    2026,
  ),
);
onboarding.setupLibrary(start, {}, true, 2026);
assert.deepEqual(start.goals, { 2024: 3, 2026: 50 });
assert.equal(start.ownershipGoal, 1000);
assert.equal(start.theme,"Lavender");
assert.throws(() => onboarding.setupLibrary(start, {}, true));
assert.throws(() =>
  onboarding.cleanProfile({ firstName: " ", lastName: "Reader" }, "en"),
);
const imported = { books: [], settings: start };
load("Transfer.jsx").applyBackup(imported, {
  books: [{ title: "Imported" }],
  settings: { userProfile: { firstName: "Wrong" }, onboardingComplete: false },
});
assert.equal(imported.settings.userProfile.firstName, "Test");
assert.equal(onboarding.setupStage(imported.settings), null);
console.log(
  "PASS skip defaults, setup validation and account identity retained on backup restore",
);

async function verifyEnrollment() {
  const { Enrollment, enrollmentStatus, passwordHint } = load(
    "enrollmentFixture.jsx",
  );
  const user = {
    uid: "fixture",
    email: "test@example.invalid",
    emailVerified: true,
  };
  const service = {
    approval: async () => null,
    registration: async () => "approval",
    claim: async () => "unlisted",
    request: async () => "pending",
    joinOpen: async () => ({ enabled: true }),
  };
  assert.equal(await enrollmentStatus(service, user), "pending");
  assert.equal(
    await enrollmentStatus({}, { ...user, emailVerified: false }),
    "verify",
  );
  assert.equal(
    await enrollmentStatus(
      { ...service, registration: async () => "invite" },
      user,
    ),
    "unlisted",
  );
  assert.equal(
    await enrollmentStatus(
      { ...service, registration: async () => "closed" },
      user,
    ),
    "closed",
  );
  assert.equal(
    await enrollmentStatus(
      { ...service, registration: async () => "open" },
      user,
    ),
    "accepted",
  );
  assert.equal(
    await enrollmentStatus(
      { ...service, approval: async () => ({ enabled: false }) },
      user,
    ),
    "suspended",
  );
  assert.equal(
    await enrollmentStatus({ ...service, approval: async () => ({}) }, user),
    "unavailable",
  );
  assert.equal(passwordHint("short", "short"), "Use at least 8 characters.");
  assert.equal(
    passwordHint("password1", "password2"),
    "Passwords do not match.",
  );
  const log = [];
  const gateway = {
    ...service,
    create: async (email) => {
      assert.equal(email, user.email);
      log.push("create");
      return { ...user, emailVerified: false };
    },
    verify: async () => log.push("verify"),
    refresh: async () => user,
    verifyReset: async () => log.push("check"),
    reset: async () => log.push("reset"),
    recover: async () => log.push("recover"),
  };
  let ui;
  const mount = async (initial) =>
    act(async () => {
      ui = renderer.create(
        React.createElement(Enrollment, {
          service: gateway,
          initial,
          code: "sample",
          accepted: () => log.push("accepted"),
        }),
      );
    });
  const field = async (key, value) =>
    act(async () =>
      ui.root
        .findAllByType("TextInput")
        .find((x) => x.props.accessibilityLabel === key)
        .props.onChangeText(value),
    );
  const tap = async (title) => {
    let n = ui.root
      .findAllByType("Text")
      .filter((x) => x.children.join("") === title)
      .at(-1);
    assert(n, title);
    while (!n.props.onPress) n = n.parent;
    assert(!n.props.disabled);
    await act(async () => {
      await n.props.onPress();
    });
  };
  const setPassword = async () => {
    await field("New Password", "test-only");
    await field("Confirm Password", "test-only");
  };
  await mount("register");
  await field("Email Address", " Test@Example.invalid ");
  await setPassword();
  await tap("Create Account");
  await tap("I’ve verified my email");
  gateway.approval = async () => ({ enabled: true });
  await tap("Check Approval Status");
  await act(async () => ui.unmount());
  await mount("recover");
  await field("Email Address", user.email);
  await tap("Request Password Reset");
  await act(async () => ui.unmount());
  await mount("reset");
  await setPassword();
  await tap("Reset Password");
  await act(async () => ui.unmount());
  assert.deepEqual(log, [
    "create",
    "verify",
    "accepted",
    "recover",
    "check",
    "reset",
  ]);
  console.log(
    "PASS simulated enrollment, email verification, approval recheck, password recovery and reset",
  );
}

async function verifyLimitedLibraries() {
  const { openLimited, readRetained } = load("limitedStore.js");
  const { freeMobileLimits } = load("planRules.js");
  const account = { uid: "owner", email: "sample@example.invalid" };
  const free = {
    tier: "free",
    mobileLibrary: "free",
    canChangeBooks: true,
    limits: freeMobileLimits,
    savedIsbnScans: 9,
  };
  const monthly = {
    ...free,
    archive: { plan: "monthly", endedAtMs: 1234 },
    canExportFullCollectionCsv: true,
  };
  const annual = {
    tier: "free",
    mobileLibrary: "annual-read-only",
    canChangeBooks: false,
    archive: { plan: "annual", endedAtMs: 3456 },
    canExportFullCollectionCsv: true,
  };
  const records = new Map();
  let active = true,
    downloads = 0,
    fail = false;
  const files = {
    read: (k) => records.get(k) ?? null,
    write: (k, v) => {
      if (fail) throw Error("disk full");
      records.set(k, v);
    },
  };
  const rows = Array.from({ length: 31 }, (_, i) => ({
    id: "book" + i,
    title: "Copy " + i,
    owned: true,
    format: "Paperback",
    condition: "old",
    priority: 1,
    isbn: "9780593405741",
    replacementValue: 23,
  }));
  const page = async (params) => {
    downloads++;
    const { plan, purpose, endedAtMs, cursor } = params;
    const filtered =
      purpose === "view" && plan === "monthly" ? rows.slice(0, 25) : rows;
    const start = cursor ? filtered.findIndex((x) => x.id === cursor) + 1 : 0;
    const books = filtered.slice(start, start + 11);
    return {
      plan,
      purpose,
      endedAtMs,
      books,
      next: start + books.length < filtered.length ? books.at(-1).id : null,
    };
  };
  const open = (plan, overrides = {}) =>
    openLimited({
      account,
      plan,
      valid: () => active,
      page,
      files,
      ...overrides,
    });
  const rotating = JSON.parse(JSON.stringify(annual));
  await assert.rejects(
    open(rotating, {
      page: async (p) => {
        rotating.archive.endedAtMs++;
        return page(p);
      },
    }),
    /access ended/,
  );
  assert.throws(
    () =>
      load("limitedStore.js").openLimitedOwner(
        { currentUser: account },
        free,
        () => true,
        files,
      ),
    /Owner verification/,
  );
  await assert.rejects(
    open(annual, { page: async (p) => ({ ...(await page(p)), endedAtMs: 2 }) }),
  );
  await assert.rejects(
    open(annual, {
      page: async (p) => ({ ...(await page(p)), next: "wrong" }),
    }),
  );
  await assert.rejects(
    open(annual, {
      page: async (p) => {
        if (p.cursor) active = false;
        return page(p);
      },
    }),
  );
  active = true;
  await assert.rejects(
    open(annual, { page: async (p) => page({ ...p, cursor: null }) }),
  );
  assert.equal(records.size, 0);
  let repo = await open(monthly);
  assert.equal(repo.snapshot().books.length, 25);
  assert.equal(repo.snapshot().books[0].replacementValue, undefined);
  assert.equal(repo.snapshot().books[0].condition, undefined);
  await assert.rejects(repo.edit(0, (d) => d.books.push({ id: "extra" })));
  await repo.edit(0, (d) => {
    d.books[0].title = "Edited monthly";
  });
  await assert.rejects(repo.edit(0, (d) => d.books.pop()));
  assert.deepEqual(repo.snapshot().localChanges[0].keys, ["title"]);
  const csv = await repo.exportCsv();
  assert.equal(csv.split("\r\n").length, 32);
  assert(
    csv.includes("Edited monthly") &&
      csv.includes("Copy 30") &&
      csv.includes('"23"'),
  );
  repo.close();
  const upgrade = load("upgrade.js");
  const memory = new Map(records);
  const storage = {
    read: (k) => memory.get(k) ?? null,
    write: (k, v) => memory.set(k, v),
  };
  await upgrade.rememberSource(storage, account.uid, monthly.archive);
  await upgrade.rememberSource(storage, account.uid, annual.archive);
  assert.equal(await upgrade.readSource(storage, account.uid), null);
  await upgrade.rememberSource(storage, account.uid, monthly.archive);
  const source = await upgrade.readSource(storage, account.uid);
  assert.equal(await upgrade.readSource(storage, "other"), null);
  const draft = { revision: 7, books: structuredClone(rows), settings: {} };
  const preview = upgrade.review(source, draft);
  assert.equal(preview.rows.length, 1);
  assert.equal(preview.rows[0].selected, false);
  const ids = new Set(["book0"]);
  assert.throws(() =>
    upgrade.applyReview(draft, preview, source, 8, ids, true),
  );
  assert.throws(() =>
    upgrade.applyReview(
      draft,
      preview,
      { ...source, token: "changed" },
      7,
      ids,
      true,
    ),
  );
  upgrade.applyReview(draft, preview, source, 7, ids, true);
  assert.equal(draft.books[0].title, "Edited monthly");
  assert.equal(draft.books[0].replacementValue, 23);
  assert.equal(draft.books.length, 31);
  assert.equal(upgrade.review(source, draft), null);
  assert.equal(source.record.books.length, 25);
  const initial = {
    token: "free",
    archive: null,
    record: {
      books: [
        { ...rows[1], id: "another" },
        rows[2],
        { id: "fresh", title: "Fresh" },
      ],
      settings: {
        customCollections: [
          { id: "new", name: "New", bookIds: ["fresh", "another"] },
        ],
      },
    },
  };
  const choices = upgrade.review(initial, draft);
  assert.deepEqual(
    choices.rows.map((r) => r.selected),
    [false, true],
  );
  upgrade.applyReview(draft, choices, initial, 7, new Set(["fresh"]), true);
  assert.deepEqual(draft.settings.customCollections[0].bookIds, ["fresh"]);
  assert.equal(draft.books.length, 32);
  console.log(
    "PASS upgrade source isolation, duplicate ISBN review, stale revisions, collection membership, Monthly field retention",
  );
  const count = downloads;
  repo = await open(monthly);
  assert.equal(downloads, count);
  assert.equal(repo.snapshot().books[0].title, "Edited monthly");
  repo.close();
  repo = await open(free);
  assert.equal(repo.snapshot().books.length, 0);
  const scan = (d) =>
    d.books.push({ id: "saved", title: "Saved", isbn: "9780593405741" });
  fail = true;
  await assert.rejects(repo.edit(0, scan, "saved"));
  fail = false;
  assert.equal(repo.snapshot().used, 9);
  await repo.edit(0, scan, "saved");
  assert.equal(repo.snapshot().used, 10);
  await assert.rejects(
    repo.edit(
      1,
      (d) => d.books.push({ id: "eleventh", isbn: "9780593405741" }),
      "eleventh",
    ),
  );
  await repo.edit(1, (d) => d.books.push({ id: "manual", title: "Typed" }));
  assert.equal(repo.snapshot().used, 10);
  assert(!(await repo.exportCsv()).includes("replacementValue"));
  repo.close();
  assert.equal(records.size, 2);
  console.log(
    "PASS archive pagination, failed-page rollback, local expiry isolation, copy-safe CSV and scan quota persistence",
  );
  let ui;
  const mount = async (plan) => {
    repo = await open(plan);
    await act(async () => {
      ui = renderer.create(
        React.createElement(Reader, {
          repo,
          account,
          plan,
          logout: () => {},
          recheck: () => {},
        }),
      );
    });
  };
  const find = (title) =>
    ui.root.findAllByType("Text").find((n) => n.children.join("") === title) || ui.root.findAllByType("Pressable").find(n=>n.props.accessibilityLabel===title);
  const press = async (title) => {
    let n = find(title);
    assert(n, title);
    while (!n.props.onPress) n = n.parent;
    assert(!n.props.disabled);
    await act(async () => {
      await n.props.onPress();
    });
  };
  const unmount = async () => {
    await act(async () => ui.unmount());
    repo.close();
  };
  await mount(annual);
  assert.equal(repo.snapshot().books.length, 31);
  await assert.rejects(repo.edit(0, (d) => d.books.pop()));
  assert(!find("Add") && !find("Filters") && !find("Scan"));
  assert(find("Export Full CSV"));
  await press("Copy 0");
  assert(!find("Edit") && !find("Log Reading"));
  await press("‹ Back");
  assert(find("Copy 0"));
  assert.equal((await repo.exportCsv()).split("\r\n").length, 32);
  await unmount();
  await mount(free);
  await press("Continue");
  await press("Add");
  if(rules.SHOPPING_ENABLED){
    await press("Before You Buy");
    assert(find("Scan Next Sample")&&!find("Check My Library")&&!find("Add to Cart")&&!find("Open Scanner")&&!find("Search Book Databases"));
    await press("Scan Next Sample");
    assert(find("A Garden of Secrets"));
    assert.equal(repo.snapshot().books.length,2);
    await press("Add Book");
  }else{
    assert(!find("Before You Buy")&&!find("Scan Next Sample")&&!find("Add to Cart"));
    assert.equal(repo.snapshot().books.length,2);
  }
  assert(!find("Add Series / Boxed Set"));
  await press("Enter Book Manually");
  await act(async () =>
    ui.root
      .findAllByType("TextInput")
      .find((x) => x.props.accessibilityLabel === "Title")
      .props.onChangeText("Manual addition"),
  );
  await press("Save & Finish");
  assert.equal(repo.snapshot().books.length, 3);
  await press("Goals");
  assert(!find("Books To Read"));
  await press("✎");
  assert(find("Books To Read"));
  await press("Cancel");
  assert(!find("Books To Read"));
  await press("Manage");
  assert(find("Profile & Appearance"));
  await unmount();
  await mount(monthly);
  await press("Add");
  assert(find("Free Library"));
  await unmount();
  console.log(
    "PASS annual read-only controls, Free setup, manual entry, goals, Manage and Monthly capacity screen",
  );
}
async function verifyLocalRecovery() {
  const memory = new Map();
  let failure = "";
  class LocalFile {
    constructor(root, name) {
      this.name = name;
    }
    get exists() {
      return memory.has(this.name);
    }
    create() {
      memory.set(this.name, "");
    }
    delete() {
      memory.delete(this.name);
    }
    write(value) {
      memory.set(
        this.name,
        failure === "truncate" ? value.slice(0, -1) : value,
      );
    }
    textSync() {
      return memory.get(this.name);
    }
    async text() {
      return this.textSync();
    }
    move(dest) {
      if ((this.name.endsWith(".tmp") && failure === "move") || (this.name.endsWith(".previous") && failure === "restore"))
        throw Error("Interrupted");
      assert(this.exists && !dest.exists);
      memory.set(dest.name, this.textSync());
      this.delete();
      this.name = dest.name;
    }
  }
  const old = mocks["expo-file-system"];
  mocks["expo-file-system"] = {
    File: LocalFile,
    Paths: { document: "private" },
  };
  try {
    const { files } = load("../port/private.jsx");
    files.write("owner", "first");
    files.write("owner", "second");
    for (failure of ["move", "truncate"]) {
      assert.throws(() => files.write("owner", "incomplete"));
      assert.equal(await files.read("owner"), "second");
    }
    memory.set("owner.previous", memory.get("owner.json"));
    memory.delete("owner.json");
    assert.equal(await files.read("owner"), "second");
    assert.equal(await files.read("other"), null);
    failure = "";
    files.write("owner", "third");
    assert.equal(await files.read("owner"), "third");
    console.log(
      "PASS simulated interrupted replacement, truncated write, recovery and next successful save",
    );
    const {openPrivateLibrary}=load("../port/private.jsx");
    const reader={uid:"recoveryOwner"};
    const auth={currentUser:reader};
    let entitled=true;
    const open=()=>openPrivateLibrary(auth,()=>entitled,{});
    const key="ttc-private-v1-"+reader.uid;
    const valid=JSON.stringify({uid:reader.uid,revision:3,data:{settings:{},years:{},books:[{id:"A",title:"Local notes",notes:"Private"}]}});
    const wrong=valid.replace(reader.uid,"other");
    const invalid='{"uid":"recoveryOwner","revision":4,';
    memory.set(key+".json",invalid);
    for(const candidate of [wrong,invalid,valid.replace('"revision":3','"revision":-2')]){
      memory.set(key+".previous",candidate);
      await assert.rejects(open(),e=>!e.recovery);
    }
    memory.set(key+".previous",valid);
    memory.set(key+".json",wrong);
    await assert.rejects(open(),e=>e.wrongOwner&&!e.recovery);
    memory.set(key+".json",invalid);
    const error=await open().catch(e=>e);
    assert.equal(error.recovery.books,1);
    assert.equal(memory.get(key+".json"),invalid);
    const restore=error.recovery.restore;
    auth.currentUser={uid:"someoneElse"};
    assert.throws(restore,/access ended/);
    auth.currentUser=reader;
    entitled=false;
    assert.throws(restore,/access ended/);
    entitled=true;
    memory.set(key+".previous",wrong);
    assert.throws(restore,/files changed/);
    memory.set(key+".previous",valid);
    failure="restore";
    assert.throws(restore,/Interrupted/);
    assert.equal(memory.get(key+".json"),invalid);
    assert.equal(memory.get(key+".previous"),valid);
    failure="";
    restore();
    assert([...memory].some(([name,value])=>name.startsWith(key+".unreadable-")&&value===invalid));
    assert.throws(restore,/files changed/);
    const restored=await open();
    assert.equal(restored.snapshot().books[0].notes,"Private");
    await restored.edit(3,d=>{d.books[0].title="New local edit"});
    restored.close();
    const reopened=await open();
    restored.close();
    await assert.rejects(open(),/already open/);
    assert.equal(reopened.snapshot().books[0].title,"New local edit");
    reopened.close();
    console.log("PASS owner-only previous copy recovery, changed files, interruption rollback, damaged copy retention and restart");
  } finally {
    mocks["expo-file-system"] = old;
  }
}



