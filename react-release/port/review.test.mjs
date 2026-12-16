import comparison from "./compare.js";const reviewCompare=comparison.compare;
import assert from "node:assert/strict";
import review from "./review.js";
const { openReview } = review;
const user = (uid) => ({ uid, getIdToken: async () => uid });
const auth = { currentUser: user("one") },
  disk = new Map();
let calls = 0,
  fail = false;
const files = {
  read: (k) => disk.get(k) ?? null,
  write(k, v) {
    if (fail) throw Error("full");
    disk.set(k, v);
  },
};
const open = () => openReview(auth, () => true, files);
global.fetch = async (url, opts) => {
  calls++;
  assert.equal(opts.method, "GET");
  assert.equal(opts.body, undefined);
  const uid = auth.currentUser.uid;
  assert.equal(opts.headers.Authorization, "Bearer " + uid);
  const root =
    "projects/thousandth-chapter-dev/databases/(default)/documents/users/" +
    uid;
  assert(url.startsWith("https://firestore.googleapis.com/v1/" + root + "/"));
  if (url.endsWith("preferences/notifications"))
    return {
      ok: true,
      json: async () => ({ fields: { bookAdded: { booleanValue: false } } }),
    };
  if (url.includes("/readingYears?"))
    return {
      ok: true,
      json: async () => ({
        documents: [
          {
            name: root + "/readingYears/2025",
            fields: {
              year: { integerValue: "2025" },
              parts: { integerValue: "1" },
              revision: { stringValue: "a" },
              state: { stringValue: "locked" },
            },
          },
        ],
      }),
    };
  if (url.endsWith("/readingYears/2025/pages/0"))
    return {
      ok: true,
      json: async () => ({
        fields: {
          revision: { stringValue: "a" },
          rows: {
            arrayValue: {
              values: [
                {
                  mapValue: {
                    fields: { finished: { stringValue: "2025-02-20" } },
                  },
                },
              ],
            },
          },
        },
      }),
    };
  const page = url.includes("pageToken=a%26b");
  return {
    ok: true,
    json: async () =>
      url.endsWith("preferences/library")
        ? {
            fields: {
              goals: { mapValue: { fields: { 2026: { integerValue: "12" } } } },
            },
          }
        : {
            documents: [
              {
                name: root + "/books/" + (page ? "b" : "a"),
                fields: {
                  title: { stringValue: uid },
                  readings: { arrayValue: {} },
                },
              },
            ],
            nextPageToken: page ? undefined : "a&b",
          },
  };
};
await assert.rejects(openReview(auth, () => false, files));
assert.equal(calls, 0);
let s = await open();
{
 const initial=s.snapshot(),stored=disk.get("ttc-private-v1-one"),fetchBefore=global.fetch;
 assert.equal(calls,6);
 const matches=await s.compareCloud(initial.revision,new AbortController().signal);
 assert.equal(matches.matched,2);assert(matches.settings&&matches.years&&matches.alerts);
 assert.equal(stored,disk.get("ttc-private-v1-one"));
 const controller=new AbortController();
 let started;
 const ready=new Promise(r=>{started=r});
 global.fetch=async(_,options)=>new Promise((_,reject)=>{started();options.signal.addEventListener("abort",()=>reject(Error("aborted")))});
 const pending=s.compareCloud(initial.revision,controller.signal);
 await ready;
 await assert.rejects(s.compareCloud(initial.revision),/already/);
 controller.abort();
 await assert.rejects(pending,/cancelled/);
 global.fetch=fetchBefore;
 assert.deepEqual(s.snapshot(),initial);
 const changed=structuredClone(initial);
 changed.books[0].notes="NEVER INCLUDE ME";
 changed.books.pop();changed.books.push({id:"only-device",title:"Device"});
 const report=reviewCompare(changed,initial);
 assert.deepEqual(report.changes.map(c=>c.kind),["Different","Cloud only","Device only"]);
 assert(!JSON.stringify(report).includes("NEVER INCLUDE ME"));
 console.log("PASS manual read-only comparison, cancellation, no local writes, changed fields without contents and distinct book scopes");
}
assert.equal(s.snapshot().books.length, 2);
assert.equal(s.snapshot().settings.goals[2026], 12);
let result;
const log = s.readingSession({}, (r) => (result = r));
await log.save("2026-12-14", "read", log.books[0], {
  ...log.books[0],
  currentPage: 35,
});
assert.equal(result.settings.readingAnswers["2026-12-14"], "read");
await assert.rejects(log.save("2026-12-14", "no"));
await s.edit(result.revision, (d) => {
  d.settings.goals[2026] = 42;
  d.books.pop();
});
fail = true;
await assert.rejects(
  s.edit(s.snapshot().revision, (d) => {
    d.books = [];
  }),
);
fail = false;
s.close();
auth.currentUser = user("one");
s = await open();
assert.equal(s.snapshot().books.length, 1);
assert.equal(s.snapshot().books[0].currentPage, 35);
assert.equal(s.snapshot().settings.goals[2026], 42);
assert.equal(calls, 12);
assert.equal(s.snapshot().years[2025].rows[0].finished, "2025-02-20");
auth.currentUser = user("two");
assert.throws(s.snapshot);
s.close();
s = await open();
assert.equal(s.snapshot().books[0].title, "two");
assert.equal(s.snapshot().books.length, 2);
assert.equal(calls, 18);
s.close();
auth.currentUser = user("three");
global.fetch = async () => ({ ok: false, status: 403 });
await assert.rejects(open(), /403/);
assert.equal(disk.size, 2);
global.fetch = async () => {
  auth.currentUser = null;
  return { ok: true, json: async () => ({}) };
};
await assert.rejects(open(), /ended/);
assert.equal(disk.size, 2);
console.log(
  "PASS GET-only paginated import, access guards, local log, goal, deletion, rollback, relaunch and account isolation",
);

const largeUser = user("large");
auth.currentUser = largeUser;
const prefix =
  "projects/thousandth-chapter-dev/databases/(default)/documents/users/large/";
const pages = [],
  progress = [];
let fault = "retry";
global.fetch = async (url, options) => {
  assert.equal(options.method, "GET");
  const path = url.split(prefix)[1];
  const reply = (data) => ({ ok: true, json: async () => data });
  if (path.startsWith("preferences/"))
    return reply({ name: prefix + path, fields: {} });
  if (path.startsWith("readingYears?")) {
    if (fault === "archive")
      return reply({
        documents: [
          {
            name: prefix.replace("large", "other") + "readingYears/2025",
            fields: {},
          },
        ],
      });
    return reply({});
  }
  const page = Number(new URL(url).searchParams.get("pageToken") || 0);
  pages.push(page);
  if (page === 2 && fault === "retry") {
    fault = "";
    return { ok: false, status: 503 };
  }
  const documents = Array.from({ length: page === 4 ? 47 : 250 }, (_, i) => ({
    name: prefix + "books/" + (page * 250 + i),
    fields: {
      title: { stringValue: "Book " + (page * 250 + i) },
      readings: {
        arrayValue: {
          values: [
            {
              mapValue: { fields: { started: { stringValue: "2026-01-01" } } },
            },
          ],
        },
      },
    },
  }));
  if (page === 1 && fault === "duplicate")
    documents[0].name = prefix + "books/0";
  if (page === 1 && fault === "nested")
    documents[0].name = prefix + "books/0/notes/extra";
  if (page === 1 && fault === "switch") auth.currentUser = user("other");
  return reply({
    documents,
    nextPageToken:
      page === 4 ? undefined : fault === "cursor" ? {} : String(page + 1),
  });
};
const large = () =>
  openReview(
    auth,
    () => true,
    files,
    {},
    (p) => progress.push(p),
  );
s = await large();
assert.deepEqual(pages, [0, 1, 2, 2, 3, 4]);
assert(progress.includes("1047 books loaded"));
const snapshot = s.snapshot();
assert.equal(snapshot.privateImport.books, 1047);
assert.equal(snapshot.privateImport.readings, 1047);
await s.edit(snapshot.revision, (d) => {
  d.books[1046].title = "Local correction";
});
s.close();
s = await large();
assert.equal(s.snapshot().books[1046].title, "Local correction");
assert.equal(pages.length, 6);
{
 const expected=s.snapshot().revision;
 const result=await s.compareCloud(expected,new AbortController().signal);
 assert.equal(result.matched,1046);
 assert.deepEqual(result.changes,[{title:"Local correction",kind:"Different",fields:["title"]}]);
 assert.deepEqual(pages.slice(6),[0,1,2,3,4]);
 assert.equal(s.snapshot().books[1046].title,"Local correction");
 await s.edit(expected,d=>{d.books=d.books.slice(0,1)},undefined,"replace");
 await assert.rejects(s.compareCloud(expected),/changed/);
 s.close();s=await large();
 const recovered=await s.edit(s.snapshot().revision,()=>{},undefined,"recover");
 assert.equal(recovered.books.length,1047);
 assert.equal(recovered.books[1046].title,"Local correction");
 assert.equal(pages.length,11);
 fault="switch";
 await assert.rejects(s.compareCloud(recovered.revision,new AbortController().signal),/access ended/);
 auth.currentUser=largeUser;fault="";
 assert.equal(s.snapshot().revision,recovered.revision);
 console.log("PASS 1,047-book comparison finds one correction, rejects stale and switched users and restores offline");
}
s.close();
console.log(
  "PASS simulated 1,047-book import, failed page retry, session count and local restart without book reads",
);
disk.delete("ttc-private-v1-large");
for (fault of ["duplicate", "nested", "archive", "cursor", "switch"]) {
  auth.currentUser = largeUser;
  await assert.rejects(large());
  assert.equal(disk.has("ttc-private-v1-large"), false);
}
console.log(
  "PASS no partial cache after duplicate, nested document, wrong archive, invalid cursor or account switch",
);

{
  const timer = global.setTimeout;
  const savedFetch = global.fetch;
  const key = "ttc-private-v1-resume";
  let lateToken,lateBody,signal,reads=0;
  try {
    global.setTimeout=(fn,ms)=>timer(fn,Math.min(ms,15));
    auth.currentUser={uid:"resume",getIdToken:()=>new Promise(r=>lateToken=r)};
    global.fetch=async(url,opts)=>{
      reads++;
      assert.equal(opts.method,"GET");
      signal=opts.signal;
      return {ok:true,json:()=>new Promise(r=>lateBody=r)};
    };
    await assert.rejects(open(),/timed out/);
    assert(!disk.has(key)&&reads===0);
    auth.currentUser=user("resume");
    await assert.rejects(open(),/timed out/);
    assert(signal.aborted&&!disk.has(key));
    global.fetch=async(url,opts)=>{
      reads++;
      assert.equal(opts.method,"GET");
      return {ok:true,json:async()=>({})};
    };
    const retry=await open();
    const committed=disk.get(key);
    assert(committed);
    lateToken("old");
    lateBody({fields:{name:{stringValue:"Old result"}}});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(reads,5);
    assert.equal(disk.get(key),committed);
    retry.close();
    console.log("PASS stalled token and unresponsive import body, clean retry and discarded late responses");
  } finally {
    global.fetch=savedFetch;
    global.setTimeout=timer;
  }
}

{
 const uid="undo",key="ttc-private-v1-"+uid,cache=new Map();
 const who={currentUser:user(uid)};
 cache.set(key,JSON.stringify({uid,revision:1,data:{books:[{id:"a",title:"Original"}],settings:{libraryName:"Before"},years:{},alerts:{}}}));
 let broken="";
 const io={read:k=>cache.get(k)??null,write(k,raw){if(broken===k)throw Error("disk full");cache.set(k,raw)}};
 const local=()=>openReview(who,()=>true,io);
 let r=await local();
 const op=(operation,change=()=>{})=>r.edit(r.snapshot().revision,change,undefined,operation);
 const before=calls;
 await op("import",d=>d.books.push({id:"b",title:"Import"}));
 await r.edit(r.snapshot().revision,d=>{d.settings.userProfile={firstName:"New"};d.alerts={a:true}});
 r.close();r=await local();
 broken=key;
 await assert.rejects(op("replace",d=>{d.books=[]}),/disk full/);
 assert.equal(r.snapshot().books.length,2);broken="";
 const slot="ttc-transfer-0-"+uid,raw=cache.get(slot);
 cache.set(slot,raw.replace('"uid":"undo"','"uid":"other"'));
 await assert.rejects(op("recover"),/different account/);
 cache.set(slot,raw);
 const prev=await op("recover");
 assert.equal(prev.books.length,1);
 assert.equal(prev.settings.userProfile.firstName,"New");
 assert(prev.alerts.a);
 assert.equal((await op("recover")).books.length,2);
 assert.equal(calls,before);
 r.close();
 console.log("PASS private transfer recovery across restarts, redo, wrong owner, failed commit and no network calls");
}

{
  const account = { currentUser: user("cancelImport") };
  const original = global.fetch;
  let requests = 0, writes = 0, interrupted = false;
  const store = { read: () => null, write: () => { writes++; } };
  const begin = signal => openReview(account, () => true, store, {}, undefined, undefined, signal);
  const cancel = new AbortController();
  global.fetch = async (url, {signal}) => {
    requests++;
    if (url.endsWith("preferences/library")) return {ok:false,status:404};
    return new Promise(() => {
      signal.addEventListener("abort", () => { interrupted = true; });
      cancel.abort();
    });
  };
  try {
    await assert.rejects(begin(cancel.signal), /Library import cancelled/);
    assert.equal(requests, 2);
    assert.equal(interrupted, true);
    assert.equal(writes, 0);
    global.fetch = async url => url.includes("preferences/")
      ? {ok:false,status:404}
      : {ok:true,json:async()=>({documents:[]})};
    const next = new AbortController();
    const library = await begin(next.signal);
    next.abort();
    assert.equal(library.snapshot().books.length, 0);
    assert.equal(writes, 1);
    library.close();
    console.log("PASS interrupted owner import aborts a pending page, saves nothing and allows immediate retry");
  } finally {
    global.fetch = original;
  }
}
