import { prepareYear } from "./model";
import { limitedKey, rememberSource } from "./upgrade";
import { isBetaOwner } from "./owner";
import { checkEdit, mobileMode } from "./plans";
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
    state;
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
    if (mode === "free") result.books = result.books.map(freeBookView);
    if (mode === "free") prepareYear(result);
    return result;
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
        if (freeScanCount(state.used) < used)
          await commit({ ...state, used, revision: state.revision + 1 });
      }
    } else {
      const books = archive
        ? await readRetained(archive, "view", page, guard, progress)
        : [];
      await commit({
        books,
        settings: {
          libraryName: "My Personal Library",
          theme: "Classic",
          goals: {},
          recommendationLanguage: "en",
        },
        languageSetupPending: !archive,
        used,
        revision: 0,
      });
    }
    guard();
  } catch (e) {
    close();
    throw e;
  }
  async function edit(revision, change, scanId) {
    guard();
    if (mode !== "free") throw Error("This library is read-only.");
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
      await commit(next);
      return snapshot();
    } finally {
      busy = false;
      if (closed) active.delete(key);
    }
  }
  async function exportCsv(report) {
    guard();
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
  return { snapshot, edit, close, exportCsv, guard, mode };
}
export function openLimitedOwner(auth, plan, valid, files) {
  const account = auth.currentUser;
  const current = () =>
    auth.currentUser === account && isBetaOwner(account) && valid();
  if (!current()) throw Error("Owner verification required.");
  async function page(data) {
    const token = await account.getIdToken();
    if (!current()) throw Error("Account changed.");
    const res = await fetch(
      "https://us-central1-thousandth-chapter-dev.cloudfunctions.net/getExpiredLibraryPage",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ data }),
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
