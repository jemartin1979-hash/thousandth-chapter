const { deadline } = require("./deadline");
const {firebaseFetch}=require("./firebaseTransport");
const {count}=require("./usage");
// Private APK only. No Firestore SDK, sync worker, outbox or write endpoint.
const project = "thousandth-chapter-dev";
function decode(v) {
  if (v.mapValue) return fields(v.mapValue.fields);
  if (v.arrayValue) return (v.arrayValue.values || []).map(decode);
  if ("nullValue" in v) return null;
  if ("integerValue" in v) return Number(v.integerValue);
  for (const key of [
    "stringValue",
    "booleanValue",
    "doubleValue",
    "timestampValue",
    "bytesValue",
    "referenceValue",
    "geoPointValue",
  ])
    if (key in v) return v[key];
  throw Error("Unsupported Firestore value");
}
function fields(obj = {}) {
  return Object.fromEntries(
    Object.entries(obj).map(([k, v]) => [k, decode(v)]),
  );
}
function checkBooks(books) {
  const ids = new Set();
  for (const b of books) {
    if (
      typeof b?.id !== "string" ||
      !b.id ||
      b.id.includes("/") ||
      ids.has(b.id)
    )
      throw Error("Missing or duplicate library record. Retry the import.");
    ids.add(b.id);
  }
}
function pageToken(data) {
  if (data.documents !== undefined && !Array.isArray(data.documents))
    throw Error("Invalid library page.");
  const next = data.nextPageToken;
  if (next != null && typeof next !== "string")
    throw Error("Invalid library cursor.");
  return next || "";
}
async function seed(user, guard, report, parent, comparing = false, observe, optimized) {
  const root =
    "projects/" + project + "/databases/(default)/documents/users/" + user.uid;
  async function get(path) {
    for (let attempt = 0; attempt < 3; attempt++) {
      guard();
      const token = await deadline(() => user.getIdToken(), 20000, parent);
      guard();
      let transient = false;
      try {
        const response = await deadline(
          async (signal) => {
            if(path.startsWith("books?")&&optimized?.meter)optimized.meter.requests++;
            const r = await firebaseFetch(
              "https://firestore.googleapis.com/v1/" + root + "/" + path,
              {
                method: "GET",
                headers: { Authorization: "Bearer " + token },
                signal,
              },
            );
            guard();
            if (!r.ok || signal.aborted) return { ok: false, status: r.status };
            return { ok: true, data: await r.json() };
          },
          30000,
          parent,
        );
        guard();
        if (path.startsWith("preferences/") && response.status === 404)
          return {};
        if (!response.ok) {
          transient = [408, 429, 500, 502, 503, 504].includes(response.status);
          throw Error("Review import failed (" + response.status + ")");
        }
        const data = response.data;
        guard();
        if (
          !data ||
          typeof data !== "object" ||
          Array.isArray(data) ||
          data.error
        )
          throw Error("Invalid import response.");
        if (
          !path.includes("?") &&
          data.name !== undefined &&
          data.name !== root + "/" + path
        )
          throw Error("Wrong library document.");
        if(observe){
          const kind=path.startsWith("books?")?"books.bootstrap":path.startsWith("readingYears")?"years.read":"preferences.read";
          count(kind+".requests");count(kind+".documents",Array.isArray(data.documents)?data.documents.length:data.name?1:0);
        }
        if(path.startsWith("books?")&&optimized?.meter&&Array.isArray(data.documents)){
          optimized.meter.pages++;optimized.meter.books+=data.documents.length;
        }
        if (observe) {
          if (data.name) observe(data);
          for (const doc of data.documents || []) observe(doc);
        }
        return data;
      } catch (e) {
        guard();
        if (
          attempt === 2 ||
          !(transient || e.name === "AbortError" || e instanceof TypeError)
        )
          throw e;
      }
      report("Connection interrupted. Retrying this page…");
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }
  report("Reading library settings…");
  const prefs = await get("preferences/library");
  const settings = fields(prefs.fields);
  const books = [],
    seen = new Set();
  let page = "", bookLimit=250, filled=0;
  report("Loading books…");
  if (optimized?.books) {
    for (const doc of optimized.books) {
      observe?.(doc);
      const b=fields(doc.fields);delete b.priority;delete b.condition;
      books.push({...b,id:doc.name.split("/").pop()});
    }
  } else {
   const meter=optimized?.meter;
   const started=Date.now();
   try{
    do {
    if (seen.has(page)) throw Error("Repeated library page");
    seen.add(page);
    const data = await get(
      "books?pageSize=" + bookLimit +
        (page ? "&pageToken=" + encodeURIComponent(page) : ""),
    );
    page = pageToken(data);
    // A continuation with fewer rows than requested can indicate a byte
    // limit (large covers). Keep the exact token; only pageSize may vary.
    // Probe larger pages again after a run of small, full responses.
    const received=data.documents?.length||0;
    if(page&&received>0&&received<bookLimit){
      bookLimit=Math.max(8,received);filled=0;
      if(observe)count("books.bootstrap.shortPages");
    }else if(page&&received===bookLimit&&bookLimit<250&&++filled>=4){
      bookLimit=Math.min(250,bookLimit*2);filled=0;
    }
    for (const doc of data.documents || []) {
      if (
        typeof doc?.name !== "string" ||
        !doc.name.startsWith(root + "/books/") ||
        doc.name.slice(root.length + 7).includes("/") ||
        !doc.fields
      )
        throw Error("Wrong library");
      const b = fields(doc.fields);
      delete b.priority;
      delete b.condition;
      books.push({ ...b, id: doc.name.split("/").pop() });
    }
    report(books.length + " books loaded");
    } while (page);
    checkBooks(books);
    if(meter)meter.complete=true;
   }finally{
    if(meter?.requests){
     // One best-effort summary per traversal. Never block or retry a library read for telemetry.
     try{Promise.resolve(optimized.onDownload({...meter,durationMs:Math.max(0,Date.now()-started)})).catch(()=>{})}catch{}
    }
   }
  }
  if(optimized?.books)checkBooks(books);
  if (!prefs.name && !prefs.fields && !books.length)
    settings.onboardingComplete = false;
  books.sort((a, b) =>
    String(a.added || "").localeCompare(String(b.added || "")),
  );
  report("Checking reading years…");
  const years = {};
  page = "";
  seen.clear();
  do {
    if (seen.has(page)) throw Error("Repeated archive page");
    seen.add(page);
    const data = await get(
      "readingYears?pageSize=100" +
        (page ? "&pageToken=" + encodeURIComponent(page) : ""),
    );
    page = pageToken(data);
    for (const doc of data.documents || []) {
      if (
        typeof doc?.name !== "string" ||
        !doc.name.startsWith(root + "/readingYears/") ||
        doc.name.slice(root.length + 14).includes("/")
      )
        throw Error("Wrong reading archive.");
      const key = doc.name.split("/").pop(),
        meta = fields(doc.fields);
      if (
        !/^\d{4}$/.test(key) ||
        meta.year !== Number(key) ||
        Object.hasOwn(years, key)
      )
        throw Error("Invalid or repeated reading year.");
      if (!Number.isSafeInteger(meta.parts) || meta.parts < 0)
        throw Error("Invalid archive");
      const rows = [];
      for (let i = 0; i < meta.parts; i++) {
        report("Reading " + key + " · Page " + (i + 1) + " of " + meta.parts);
        const path="readingYears/" + key + "/pages/" + i;
        const saved=optimized?.cachedPages?.get(root+"/"+path);
        const reused=typeof meta.revision==="string" && !!meta.revision && saved?.fields?.revision?.stringValue===meta.revision && typeof saved.updateTime==="string" && Array.isArray(fields(saved.fields).rows);
        if(reused) observe?.(saved);
        const part=fields((reused?saved:await get(path)).fields);
        if (part.revision !== meta.revision || !Array.isArray(part.rows))
          throw Error("Archive changed during import. Retry.");
        rows.push(...part.rows);
      }
      years[key] = { ...meta, rows };
    }
  } while (page);
  const alerts = fields((await get("preferences/notifications")).fields);
  if (comparing) report("Comparing books…");
  else report("Saving the private copy…", false);
  return {
    books,
    settings,
    years,
    alerts,
    privateImport: {
      at: Date.now(),
      books: books.length,
      years: Object.keys(years).length,
      readings: books.reduce(
        (n, b) => n + (Array.isArray(b.readings) ? b.readings.length : 0),
        0,
      ),
    },
  };
}
const copy = (x) => JSON.parse(JSON.stringify(x));
const locks = new Set();
function parseLocal(raw, uid) {
  let record;
  try {
    record = JSON.parse(raw);
  } catch {
    throw Error("Unreadable private library.");
  }
  if (record?.uid !== undefined && record.uid !== uid)
    throw Object.assign(
      Error("Private library belongs to a different account."),
      { wrongOwner: true },
    );
  if (
    record?.uid !== uid ||
    !Number.isSafeInteger(record.revision) ||
    record.revision < 1 ||
    !Array.isArray(record.data?.books) ||
    !record.data.settings ||
    typeof record.data.settings !== "object" ||
    Array.isArray(record.data.settings)
  )
    throw Error("Invalid private library");
  checkBooks(record.data.books);
  return record;
}
async function openReview(
  auth,
  hasPremium,
  files,
  defaults = {},
  report = () => {},
  prepare = () => {},
  importSignal,
) {
  const user = auth.currentUser,
    uid = user?.uid;
  if (!uid || !/^[a-zA-Z0-9_-]+$/.test(uid) || user.isAnonymous)
    throw Error("Sign in to review");
  const key = "ttc-private-v1-" + uid;
  if (locks.has(key)) throw Error("Review already open");
  locks.add(key);
  let closed = false,
    busy = false,
    revision = 0,
    state;
  function checkAccount() {
    if (
      auth.currentUser !== user ||
      user.uid !== uid ||
      hasPremium(uid) !== true
    )
      throw Error("Review access ended");
  }
  function guard() {
    if (importSignal?.aborted) throw Error("Library import cancelled. Retry to load your books.");
    if (closed) throw Error("Review access ended");
    checkAccount();
  }
  function close() {
    if (closed) return;
    closed = true;
    if (!busy) locks.delete(key);
  }
  async function persist(next) {
    guard();
    checkBooks(next.books);
    const data = copy(next);
    await files.write(
      key,
      JSON.stringify({ uid, revision: revision + 1, data }),
    );
    guard();
    revision++;
    state = data;
  }
  try {
    guard();
    const saved = await files.read(key);
    guard();
    if (saved !== null) {
      let record;
      try {
        record = parseLocal(saved, uid);
      } catch (error) {
        if (error.wrongOwner || !files.previous || !files.recover) throw error;
        let backup, prior;
        try {
          backup = await files.previous(key);
          prior = parseLocal(backup, uid);
          prepare(copy(prior.data));
        } catch {
          throw error;
        }
        guard();
        const failure = Error(
          "The latest local copy could not be opened. A previous copy is available on this device.",
        );
        failure.recovery = {
          books: prior.data.books.length,
          restore() {
            checkAccount();
            if (locks.has(key)) throw Error("Library is already open.");
            files.recover(key, saved, backup);
          },
        };
        throw failure;
      }
      revision = record.revision;
      state = record.data;
    } else await persist(await seed(user, guard, report, importSignal));
    guard();
    importSignal = undefined;
  } catch (e) {
    close();
    throw e;
  }
  function snapshot() {
    guard();
    const result = copy({
      ...state,
      settings: { ...defaults, ...state.settings },
      revision,
    });
    prepare(result);
    return result;
  }
  // Two alternating files keep the last committed undo available if the next write fails.
  function slotKey(slot) {
    return "ttc-transfer-" + slot + "-" + uid;
  }
  async function transfer(next, operation) {
    const old = state.transferRecovery;
    if (!["import", "replace", "recover"].includes(operation))
      throw Error("Unknown transfer operation");
    if (operation === "recover") {
      if (!old || ![0, 1].includes(old.slot))
        throw Error("No recovery copy is available.");
      const prior = parseLocal(await files.read(slotKey(old.slot)), uid);
      guard();
      if (
        prior.revision !== old.revision ||
        prior.data.books.length !== old.books
      )
        throw Error("Recovery copy changed. Reopen Backup & Data.");
      for (const k of [
        "books",
        "years",
        "yearReminder",
        "metadataReview",
        "duplicateReviews",
      ]) {
        if (k in prior.data) next[k] = prior.data[k];
        else delete next[k];
      }
      const settings = prior.data.settings;
      for (const k of [
        "userProfile",
        "onboardingComplete",
        "recommendationLanguage",
      ]) {
        if (Object.hasOwn(next.settings, k)) settings[k] = next.settings[k];
        else delete settings[k];
      }
      next.settings = settings;
      prepare(next);
    }
    checkBooks(next.books);
    const slot = old?.slot === 0 ? 1 : 0;
    const {
      books,
      settings,
      years,
      yearReminder,
      metadataReview,
      duplicateReviews,
    } = state;
    const raw = JSON.stringify({
      uid,
      revision,
      data: {
        books,
        settings,
        years,
        yearReminder,
        metadataReview,
        duplicateReviews,
      },
    });
    guard();
    await files.write(slotKey(slot), raw);
    guard();
    if ((await files.read(slotKey(slot))) !== raw)
      throw Error("Recovery copy could not be verified.");
    guard();
    next.transferRecovery = {
      slot,
      revision,
      at: Date.now(),
      books: books.length,
      operation,
    };
  }
  async function edit(expected, change, scanId, operation) {
    guard();
    if (busy || expected !== revision)
      throw Error("Reopen to see the latest local changes");
    busy = true;
    try {
      const next = copy(state);
      prepare(next);
      if (change(next)?.then) throw Error("Local edits must be synchronous");
      if (operation) await transfer(next, operation);
      await persist(next);
      return snapshot();
    } finally {
      busy = false;
      if (closed) locks.delete(key);
    }
  }
  function readingSession(options, onSaved) {
    const current = snapshot();
    return {
      ...options,
      books: current.books,
      async save(day, answer, book, updated) {
        const result = await edit(current.revision, ({ books, settings }) => {
          if (book) {
            const index = current.books.indexOf(book);
            if (index < 0 || updated?.id !== books[index].id)
              throw Error("Reopen the reading log");
            books[index] = updated;
          }
          settings.readingAnswers = {
            ...settings.readingAnswers,
            [day]: answer,
          };
        });
        guard();
        onSaved(result);
      },
    };
  }
  let checking = false;
  async function compareCloud(expected, signal, report = () => {}) {
    function current() {
      guard();
      if (signal?.aborted) throw Error("Comparison cancelled.");
      if (busy || revision !== expected)
        throw Error("Library changed during comparison. Retry.");
    }
    current();
    if (checking) throw Error("A comparison is already in progress.");
    checking = true;
    try {
      const cloud = await seed(user, current, report, signal, true);
      current();
      return require("./compare").compare(state, cloud);
    } finally {
      checking = false;
    }
  }
  return { snapshot, edit, readingSession, close, compareCloud };
}
// Share the established v1.24.3 read paths without using or merging the private cache.
async function readCloudSnapshot(user, guard, report = () => {}, signal, options={}) {
  const {grantCursor,usableCache,getBooks}=require("./bookFeed");
  const root="projects/"+project+"/databases/(default)/documents/users/"+user.uid;
  // A verified server explicitly reported an unavailable fence lookup. Never
  // manufacture a cursor or bypass authorization from the saved snapshot.
  if(options.grant?.version===1&&options.grant.unavailable===true&&options.cache?.uid===user.uid){
    guard();count("books.bootstrap.grantUnavailable");
    throw Object.assign(Error("Library change service temporarily unavailable. Reconnect and retry."),{transient:true});
  }
  let cursor=grantCursor(user.uid,options.grant),incremental=null;
  const compatible=usableCache(user.uid,options.grant,options.cache);
  if(compatible){
    try{incremental=await getBooks(user,guard,root,options.cache,signal,undefined,options.verifyIds);cursor=incremental.cursor;report(incremental.changed+" changed books found");}
    catch(e){
      guard();
      // A temporary outage is not proof that the verified local snapshot
      // needs rebuilding. Keep its cursor unchanged and retry synchronization
      // through the existing startup/activation policy. Never bypass denial.
      if(signal?.aborted||e?.accessDenied===true||["auth/user-disabled","auth/user-token-expired","auth/user-not-found","auth/invalid-user-token"].includes(e?.code)){
        count("books.bootstrap.blocked");throw e;
      }
      if(e?.transient===true||e?.name==="TimeoutError"||e?.name==="AbortError"||e instanceof TypeError||e?.code==="auth/network-request-failed"){
        count("books.bootstrap.deferred");
        throw Object.assign(Error("Library change check temporarily unavailable. Reconnect and retry."),{transient:true});
      }
      count("books.bootstrap.invalidFeed");
      report("Checking full library after change feed could not be confirmed…");
    }
  }else{
    count(!options.cache?"books.bootstrap.noCache":!cursor?"books.bootstrap.noGrant":"books.bootstrap.incompatibleCache");
  }
  const previous=options.cache?.cursor;
  const reason=options.bootstrapCause||(!options.cache?"noCache":!cursor?"noGrant":
    !previous?"noCheckpoint":previous.epoch!==cursor.epoch?"epochChanged":
    compatible?"invalidFeed":"incompatibleCache");
  const meter=!incremental&&options.onDownload?{reason,priorBuild:options.priorBuild||"unknown",requests:0,pages:0,books:0,complete:false}:null;
  const cachedPages=new Map((options.cache?.uid===user.uid&&Array.isArray(options.cache.documents)?options.cache.documents:[]).filter(d=>d?.name?.startsWith(root+"/readingYears/")&&d.name.includes("/pages/")).map(d=>[d.name,d]));
  const documents = new Map();
  const data = await seed(user, guard, message => report(message === "Saving the private copy…" ? "Preparing your library…" : message), signal, false, doc => {
    if (typeof doc?.name !== "string" || typeof doc.updateTime !== "string" || documents.has(doc.name))
      throw Error("Incomplete or conflicting cloud record. Reconnect and retry.");
    documents.set(doc.name, {...doc,fields:doc.fields||{}});
  }, {books:incremental?.documents,cachedPages,meter,onDownload:options.onDownload});
  delete data.privateImport;
  return { data, documents, cursor:cursor?{...cursor,count:data.books.length}:null };
}
module.exports = { openReview, readCloudSnapshot, fields };
