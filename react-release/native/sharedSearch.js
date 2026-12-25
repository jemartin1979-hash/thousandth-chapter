import { publicRow } from "./libraryIndex";
import { previewRows, readConnection, connectionLease, invalidateConnections } from "./sharing";
import { bookSeed, rankedMatches, bounded } from "./search";

function scope(connection) {
  return (connection.collections || [])
    .filter((k) => ["owned", "wishlist", "tbr"].includes(k))
    .sort();
}

function validate(page, grant) {
  if (
    !Array.isArray(page?.books) ||
    !Array.isArray(page.collections) ||
    JSON.stringify([...page.collections].sort()) !==
      JSON.stringify(scope(grant))
  )
    throw Error("Sharing permissions changed.");
}

// Keep only edition fields and an opaque page/record reference in memory.
export function sharedSearch(account, read = readConnection, now = Date.now) {
  const uid = account?.uid;
  let pending,
    cache,
    timer,
    generation = 0;
  function clear() {
    clearTimeout(timer);
    generation++;
    cache = null;
    const job = pending;
    pending = null;
    job?.ctl.abort();
  }
  async function grants(data, signal, fresh=false) {
    const result = await read(account, { action: "list", sharedSync:1 }, signal,{fresh});
    return previewRows(result.connections, data).filter(
      (c) => c.canOpen && c.id && scope(c).length,
    );
  }
  async function inventory(data, signal) {
    if (signal.aborted || account.uid !== uid) return null;
    if (
      cache &&
      cache.until > now() &&
      cache.drafts === JSON.stringify(data.connectionDrafts || {})
    )
      return cache;
    const key = JSON.stringify(data.connectionDrafts || {});
    if (!pending || pending.key !== key) {
      clear();
      const job = { key, ctl: new AbortController(), users: 0 };
      pending = job;
      job.promise = loadPages(data, job.ctl.signal).finally(() => {
        if (pending === job) pending = null;
      });
    }
    const job = pending;
    job.users++;
    let release;
    try {
      const cancelled = new Promise((resolve) => {
        release = () => resolve(null);
        signal.addEventListener("abort", release);
        if (signal.aborted) release();
      });
      const result = await Promise.race([job.promise, cancelled]);
      return !signal.aborted &&
        uid === account.uid &&
        result === cache &&
        result?.until > now()
        ? result
        : null;
    } finally {
      signal.removeEventListener("abort", release);
      if (--job.users === 0 && pending === job) clear();
    }
  }
  async function loadPages(data, signal) {
    const version = generation;
    const entries = [];
    let incomplete = false;
    const authorized=await grants(data,signal);
    const until = read===readConnection?connectionLease(account,true):now()+90000;
    for (const grant of authorized) {
      const books = [],
        seen = new Set(),
        records = new Set();
      let cursor = null;
      try {
        do {
          if (
            signal.aborted ||
            account.uid !== uid ||
            version !== generation ||
            now() >= until
          )
            return null;
          if (seen.has(cursor) || seen.size >= 200)
            throw Error("Invalid shared cursor.");
          seen.add(cursor);
          const page = await read(
            account,
            { action: "view", id: grant.id, cursor },
            signal,
          );
          validate(page, grant);
          for (const b of page.books) {
            if (books.length >= 10000) {
              incomplete = true;
              break;
            }
            if (
              !b?.title ||
              typeof b.sharedRecordId !== "string" ||
              !b.sharedRecordId ||
              b.sharedRecordId.length > 1500
            ) {
              incomplete = true;
              continue;
            }
            if (!records.has(b.sharedRecordId)) {
              records.add(b.sharedRecordId);
              books.push({
                ...bookSeed(b),
                record: b.sharedRecordId,
                cursor,
                row: publicRow(b, grant, cursor),
              });
            }
          }
          cursor = page.nextCursor || null;
        } while (cursor && books.length < 10000);
        if (cursor) incomplete = true;
        entries.push({ grant, books });
      } catch {
        incomplete = true;
        // Discard all pages of a library if a later page fails validation.
        if (signal.aborted) return null;
      }
    }
    if (
      signal.aborted ||
      account.uid !== uid ||
      version !== generation ||
      now() >= until
    )
      return null;
    cache = {
      entries,
      incomplete,
      until,
      drafts: JSON.stringify(data.connectionDrafts || {}),
    };
    timer = setTimeout(clear, Math.max(0, until - now()));
    return cache;
  }
  async function find(data, query, signal, enabled, sharedOnly=false) {
    const hits = (sharedOnly?[]:rankedMatches(data.books, ...query)).map(({ book, score }) => ({
      book: bookSeed(book),
      score,
      source: "My Personal Library",
    }));
    if (enabled && uid && account.uid === uid) {
      const snapshot = await bounded(
        (child) => inventory(data, child),
        signal,
        5500,
      ).catch(() => null);
      for (const { grant, books } of snapshot?.entries || []) {
        for (const { book, score } of rankedMatches(books, ...query)) {
          hits.push({
            book: bookSeed(book),
            score,
            source: grant.libraryName || "Shared Library",
            proof: {
              id: grant.id,
              fingerprint: grant.fingerprint,
              version: generation,
              cursor: book.cursor,
              record: book.record,
              until: snapshot.until,
            },
          });
        }
      }
    }
    if (signal.aborted) throw Error("Search cancelled.");
    return hits
      .sort(
        (a, b) =>
          a.score - b.score ||
          Number(!!a.proof) - Number(!!b.proof) ||
          a.book.title.localeCompare(b.book.title),
      )
      .slice(0, 8);
  }
  async function confirm(data, hit, signal) {
    const p = hit.proof;
    const live = (child) => {
      if (
        child.aborted ||
        signal.aborted ||
        account.uid !== uid ||
        p.version !== generation ||
        now() >= p.until
      )
        throw Error("Refresh to confirm access again.");
    };
    try {
      return await bounded(
        async (child) => {
          live(child);
          const grant = (await grants(data, child,true)).find((c) => c.id === p.id);
          live(child);
          if (!grant || grant.fingerprint !== p.fingerprint)
            throw Error("Sharing permissions changed.");
          const page = await read(
            account,
            { action: "view", id: p.id, cursor: p.cursor },
            child,{fresh:true},
          );
          live(child);
          validate(page, grant);
          const current = page.books.find((b) => b.sharedRecordId === p.record);
          if (
            !current ||
            JSON.stringify(bookSeed(current)) !== JSON.stringify(hit.book)
          )
            throw Error("This edition changed. Search again.");
          return bookSeed(current);
        },
        signal,
        7000,
      );
    } catch (error) {
      if (generation === p.version){clear();if(read===readConnection)invalidateConnections(account);}
      throw error;
    }
  }
  async function browse(data, signal, cacheOnly = false) {
    if (
      cacheOnly &&
      (!cache ||
        cache.until <= now() ||
        cache.drafts !== JSON.stringify(data.connectionDrafts || {}))
    )
      return null;
    if (!uid || uid !== account.uid) throw Error("Sign in again.");
    const snap = cacheOnly
      ? cache
      : await bounded((child) => inventory(data, child), signal, 15000);
    if (!snap || snap !== cache || signal.aborted || account.uid !== uid)
      throw Error("Refresh shared libraries.");
    const rows = snap.entries.flatMap(({ grant, books }) =>
      books.map((b) => ({
        ...b.row,
        proof: {
          id: grant.id,
          fingerprint: grant.fingerprint,
          version: generation,
          cursor: b.cursor,
          record: b.record,
          until: snap.until,
        },
        seed: bookSeed(b),
      })),
    );
    return {
      rows,
      until: snap.until,
      incomplete: snap.incomplete,
      sources: snap.entries.map(({ grant }) => ({
        id: grant.id,
        name: grant.libraryName || "Shared Library",
        collections:scope(grant),
      })),
    };
  }
  function loanCover(connection,id){
    if(!connection||!id||!cache||now()>=cache.until)return;
    return cache.entries.find(e=>e.grant.id===connection)?.books.find(b=>b.row.loanBookId===id)?.row;
  }
  return { find, confirm, clear, browse, loanCover, invalidate:()=>{clear();if(read===readConnection)invalidateConnections(account)} };
}

