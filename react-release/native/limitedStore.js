import {firebaseFetch} from "../port/firebaseTransport";
import {liveCallable} from "./liveServices";
import { DEFAULT_THEME } from "./palette";
import * as Crypto from "expo-crypto";
import { prepareYear } from "./model";
import { limitedKey, rememberSource } from "./upgrade";
import { isBetaOwner } from "./owner";
import { checkEdit, mobileMode, limitedPayload } from "./plans";
import {
  validArchive,
  sameArchive,
  freeScanCount,
  freeMobileLimits,
  checkFreeBooks,
  recordLocalChanges,
  freeBookView,
  keepPremiumBookFields,
} from "./planRules";
import { libraryCsv } from "./transfers";
const clone = (value) => JSON.parse(JSON.stringify(value));
const active = new Set();
function verifyBooks(books, seen = new Set()) {
  if (!Array.isArray(books)) throw Error("Incomplete archive. Try again.");
  for (const b of books) {
    if (typeof b?.id !== "string" || !b.id || seen.has(b.id))
      throw Error("Missing or duplicate book identifier.");
    seen.add(b.id);
  }
}
export async function readRetained(
  archive,
  purpose,
  page,
  guard,
  progress = () => {},
) {
  if (!validArchive(archive) || !["view", "csv"].includes(purpose))
    throw Error("Invalid archive request.");
  const seen = new Set(),
    rows = [];
  let cursor;
  do {
    guard();
    const result = await page({
      plan: archive.plan,
      endedAtMs: archive.endedAtMs,
      purpose,
      ...(cursor ? { cursor } : {}),
    });
    guard();
    if (!sameArchive(archive, result) || result.purpose !== purpose)
      throw Error("Your archive changed. Reopen your library.");
    verifyBooks(result.books, seen);
    for (const raw of result.books) {
      const { priority, condition, ...book } = raw;
      rows.push(book);
    }
    if (archive.plan === "monthly" && purpose === "view") checkFreeBooks(rows);
    cursor = result.next;
    if (
      cursor !== null &&
      (!cursor ||
        typeof cursor !== "string" ||
        cursor !== result.books.at(-1)?.id)
    )
      throw Error("Incomplete archive page.");
    progress(rows.length);
  } while (cursor !== null);
  guard();
  return rows;
}
export function mergeRetained(retained, local) {
  const all = new Map(retained.map((b) => [b.id, b]));
  for (const b of local) all.set(b.id, { ...all.get(b.id), ...b });
  return [...all.values()];
}
export async function openLimited({
  account,
  plan,
  valid,
  files,
  page,
  progress,
  legacySeed=null,
  scanService=null,cacheOnly=false,
}) {
  const uid = account?.uid,
    mode = mobileMode(plan),
    archive = plan?.archive ? clone(plan.archive) : null;
  if (
    !uid ||
    !/^[a-zA-Z0-9_-]+$/.test(uid) ||
    !["free", "annual-read-only"].includes(mode)
  )
    throw Error("Invalid limited library session.");
  const key = limitedKey(uid, archive);
  if (active.has(key)) throw Error("Library already open.");
  active.add(key);
  let closed = false,
    busy = false,
    state,initializing=cacheOnly;
  function guard() {
    if (
      closed ||
      !valid() ||
      account.uid !== uid ||
      mobileMode(plan) !== mode ||
      !sameArchive(archive, plan.archive)
    )
      throw Error("Library access ended.");
  }
  function close() {
    closed = true;
    if (!busy) active.delete(key);
  }
  async function commit(next) {
    guard();
    const serialized = JSON.stringify({ uid, archive, state: next });
    await files.write(key, serialized);
    guard();
    state = JSON.parse(serialized).state;
  }
  function snapshot() {
    guard();
    const result = clone(state);
    delete result.pendingScan;
    if (mode === "free") result.books = result.books.map(freeBookView);
    if (mode === "free") prepareYear(result);
    return result;
  }
  async function finishScan(){
    guard();
    const pending=state.pendingScan;
    if(!scanService||!pending||!/^[a-f0-9]{32}$/.test(pending.receipt))throw Error("Invalid saved scan recovery.");
    const result=await scanService.claim(pending.receipt,plan);guard();
    const used=freeScanCount(result?.savedIsbnScans);
    if(!Number.isSafeInteger(result?.savedIsbnScans)||used!==result.savedIsbnScans||used<1)throw Error("Scan could not be confirmed. Your saved entry is retained.");
    const next={...pending.next,used:Math.max(state.used,used),revision:state.revision+1};
    delete next.pendingScan;
    verifyBooks(next.books);checkFreeBooks(next.books);
    await commit(next);return snapshot();
  }
  async function resolvePending(choice){
    guard();if(initializing||busy||!state.pendingScan)throw Error("No saved scan pending.");
    busy=true;try{
      if(choice==="retry")return await finishScan();
      if(choice!=="discard")throw Error("Choose a recovery action.");
      // Explicit discard does not delete the device draft. Preserve the exact
      // proposed book changes in an independent account-specific recovery record.
      await files.write(key+"-saved-scan-"+state.pendingScan.receipt,JSON.stringify({uid,archive,pending:state.pendingScan}));
      const next={...state,revision:state.revision+1};delete next.pendingScan;
      await commit(next);return snapshot();
    }finally{busy=false;if(closed)active.delete(key)}
  }
  try {
    guard();
    const saved = await files.read(key);
    guard();
    const used = mode === "free" ? freeScanCount(plan.savedIsbnScans) : 0;
    if (saved !== null) {
      const parsed = JSON.parse(saved);
      if (
        parsed.uid !== uid ||
        !sameArchive(archive, parsed.archive) ||
        !Number.isSafeInteger(parsed.state?.revision) ||
        !parsed.state.settings
      )
        throw Error("Invalid local library.");
      state = parsed.state;
      verifyBooks(state.books);
      if (mode === "free") {
        checkFreeBooks(state.books);
        if (!initializing&&freeScanCount(state.used) < used)
          await commit({ ...state, used, revision: state.revision + 1 });
      }
    } else if(initializing) {throw Error("No safe local library snapshot.");
    } else if(legacySeed) {
      const original=clone(legacySeed);
      verifyBooks(original.books);
      if(!Number.isSafeInteger(original.revision)||original.revision<0||!original.settings)throw Error("Previous local library could not be verified.");
      if(mode==="free")checkFreeBooks(original.books);
      const seed={...original,used:mode==="free"?Math.max(used,freeScanCount(original.used)):0};
      // A legacy save may have reached the server before the local commit. The
      // same receipt is safe to retry; never invent another or drop the staged book.
      if(mode==="free"&&original.staged){
        if(!scanService||!(/^[a-f0-9]{32}$/.test(original.receipt||"")))throw Error("A previous scan needs recovery before opening this library.");
        verifyBooks(original.staged.books);checkFreeBooks(original.staged.books);
        const next={...seed,books:original.staged.books,settings:original.staged.settings};
        delete next.staged;delete next.receipt;
        if(archive)next.localChanges=recordLocalChanges(seed,next);
        seed.pendingScan={receipt:original.receipt,next};
      }
      delete seed.staged;delete seed.receipt;
      await commit(seed);
    } else {
      const books = archive
        ? await readRetained(archive, "view", page, guard, progress)
        : [];
      await commit({
        books,
        settings: {
          libraryName: "My Personal Library",
          theme: DEFAULT_THEME,
          goals: {},
          recommendationLanguage: "en",
        },
        languageSetupPending: !archive,
        used,
        revision: 0,
      });
    }
    if(!initializing&&state.pendingScan&&scanService){try{await finishScan()}catch{guard();/* persisted recovery will be shown to the user */}}
    guard();
  } catch (e) {
    close();
    throw e;
  }
  async function syncStartup(nextPlan){
    guard();
    if(!initializing)return snapshot();
    if(busy||mobileMode(nextPlan)!==mode||!sameArchive(nextPlan.archive,archive))throw Error("Account plan changed.");
    busy=true;try{
      plan=nextPlan;
      if(mode==="free"&&freeScanCount(state.used)<freeScanCount(plan.savedIsbnScans))await commit({...state,used:freeScanCount(plan.savedIsbnScans),revision:state.revision+1});
      if(state.pendingScan&&scanService){try{await finishScan()}catch{guard()}}
      initializing=false;return snapshot();
    }finally{busy=false;if(closed)active.delete(key)}
  }
  async function edit(revision, change, scanId) {
    guard();if(initializing)throw Error("Reconnect to confirm library access before saving.");
    if (mode !== "free") throw Error("This library is read-only.");
    if(state.pendingScan)throw Error("Review the earlier saved scan first.");
    if (busy || revision !== state.revision)
      throw Error("Library changed. Reopen and try again.");
    busy = true;
    try {
      const next = snapshot();
      if (change(next)?.then) throw Error("Local edits must be synchronous.");
      const old = new Map(state.books.map((b) => [b.id, b]));
      for (const b of next.books) keepPremiumBookFields(b, old.get(b.id));
      if (
        scanId &&
        !next.books.some(
          (b) => b.id === scanId && b.isbn && b.isbn !== old.get(b.id)?.isbn,
        )
      )
        throw Error("Scan did not add a new ISBN.");
      next.used = state.used + Number(!!scanId);
      checkEdit(plan, state, next, !!scanId);
      if (archive) next.localChanges = recordLocalChanges(state, next);
      next.revision = state.revision + 1;
      if(scanId&&scanService){
        const receipt=scanService.receipt();
        if(!/^[a-f0-9]{32}$/.test(receipt))throw Error("Unable to create a saved scan receipt.");
        await commit({...state,pendingScan:{receipt,next}});
        return await finishScan();
      }
      await commit(next);
      return snapshot();
    } finally {
      busy = false;
      if (closed) active.delete(key);
    }
  }
  async function exportCsv(report) {
    guard();if(initializing)throw Error("Reconnect to confirm library access before exporting.");
    const revision = state.revision;
    const retained =
      archive?.plan === "monthly"
        ? await readRetained(archive, "csv", page, guard, report)
        : null;
    guard();
    if (revision !== state.revision)
      throw Error("Library changed during export. Try again.");
    return libraryCsv(
      retained ? mergeRetained(retained, state.books) : state.books,
      !archive,
    );
  }
  return { snapshot, edit, close, exportCsv, guard, mode, ...(cacheOnly?{syncStartup}:null), ...(scanService?{pendingSave:()=>state.pendingScan?{status:"retryable",kind:"local-scan"}:null,resolvePending}:{}) };
}
export function openLimitedOwner(auth, plan, valid, files) {
  const account = auth.currentUser;
  const current = () =>
    auth.currentUser === account && isBetaOwner(account) && valid();
  if (!current()) throw Error("Owner verification required.");
  async function page(data) {
    const token = await account.getIdToken();
    if (!current()) throw Error("Account changed.");
    const res = await firebaseFetch(
      "https://us-central1-thousandth-chapter-dev.cloudfunctions.net/getExpiredLibraryPage",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ data:limitedPayload(plan,data) }),
      },
    );
    if (!res.ok) throw Error("Reconnect to load your retained books.");
    return (await res.json()).result;
  }
  return openLimited({ account, plan, valid: current, files, page }).then(
    async (repo) => {
      try {
        repo.guard();
        await rememberSource(files, account.uid, plan.archive);
        repo.guard();
        return repo;
      } catch (error) {
        repo.close();
        throw error;
      }
    },
  );
}

// Beta access was verified by access() before calling. No owner-only check,
// no new cloud library, and no promotion or entitlement changes.
export function openLimitedBeta(auth,plan,valid,files,legacy,cacheOnly=false){
 const account=auth.currentUser;
 const current=()=>auth.currentUser===account&&account?.emailVerified===true&&valid();
 if(!current())throw Error("Verified beta account required.");
 const call=liveCallable(auth,account.uid);
 const archive=plan.archive||null;
 const legacySeed=archive?legacy?.archive:legacy?.free;
 return openLimited({account,plan,valid:current,files,legacySeed,cacheOnly,
  page:async data=>(await call("getExpiredLibraryPage",limitedPayload(plan,data))).data,
  scanService:{
   receipt:()=>Crypto.randomUUID().replace(/-/g,"").toLowerCase(),
   claim:async (receipt,currentPlan)=>(await call("claimFreeIsbnScan",limitedPayload(currentPlan,{receipt}))).data
  }
 });
}
