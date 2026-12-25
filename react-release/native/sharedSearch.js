import { publicRow } from "./libraryIndex";
import { previewRows, readConnection, connectionLease, invalidateConnections } from "./sharing";
import { bookSeed, rankedMatches, bounded } from "./search";

const syncKey=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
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
    throw Object.assign(Error("Sharing permissions changed."), {code:"SHARED_ACCESS"});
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
  async function inventory(data, signal, more=false, source="", renew=false) {
    if (signal.aborted || account.uid !== uid) return null;
    const key = JSON.stringify(data.connectionDrafts || {});
    const previous=cache?.retainedUntil>now()&&cache.drafts===key?cache:null;
    if(previous&&previous.until>now()&&!more&&!renew&&(read!==readConnection||connectionLease(account,true)===previous.until))return previous;
    if (!pending || pending.key !== key) {
      if(!previous)clear();
      const job = { key, ctl: new AbortController(), users: 0 };
      pending = job;
      job.promise = loadPages(data, job.ctl.signal, previous, source, more, renew).finally(() => {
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
      if (--job.users === 0 && pending === job) { pending=null;job.ctl.abort(); }
    }
  }
  // Open large libraries with at most two pages each, never a complete
  // catalog scan. Continue from saved cursors only on an explicit request.
  // A valid page remains visible if a subsequent transient request fails;
  // authorization/scope errors discard that entire grant immediately.
  async function loadPages(data, signal, previous, source, more, renew) {
    const version = generation, deadline=Date.now()+12500;
    const authorized=await bounded(child=>grants(data,child,renew),signal,4500);
    const until = read===readConnection?connectionLease(account,true):now()+90000;
    const valid=()=>!signal.aborted&&account.uid===uid&&version===generation&&now()<until&&
      (read!==readConnection||connectionLease(account,true)===until);
    const entries=[];
    const prior=previous;
    async function load(grant){
      const previousEntry=prior?.entries.find(e=>e.grant.id===grant.id&&e.grant.fingerprint===grant.fingerprint);
      const sameVersion=previousEntry&&JSON.stringify(previousEntry.grant.sync||null)===JSON.stringify(grant.sync||null)&&
        (prior.until===until||syncKey(grant.sync?.grant)&&typeof grant.sync?.head==="string");
      const old=sameVersion?previousEntry:null;
      let entry={grant,books:[...(old?.books||[])],cursor:old?.cursor||null,
        done:old?.done===true,seen:new Set(old?.seen||[]),bad:old?.bad===true,failed:false};
      const selected=!source||source==="all"||source==="shared"||grant.id===source;
      const canDelta=!sameVersion&&previousEntry&&syncKey(grant.sync?.grant)&&
        grant.sync.grant===previousEntry.grant.sync?.grant&&Number.isSafeInteger(previousEntry.grant.sync?.at)&&
        previousEntry.seen?.size>0&&previousEntry.books.every(b=>syncKey(b.syncKey));
      try {
        if(canDelta){
          if(!valid())return null;
          const left=deadline-Date.now();
          if(left<=0)return {...entry,failed:true};
          const delta=await bounded(child=>read(account,{action:"view",id:grant.id,grant:grant.sync.grant,after:Math.max(0,previousEntry.grant.sync.at-1)},child),signal,Math.min(5000,left));
          if(!valid())return null;
          if(delta?.reset!==true){
            validate(delta,grant);
            if(delta.delta!==true||delta.grant!==grant.sync.grant||!Array.isArray(delta.removed)||
              delta.removed.some(k=>!syncKey(k))||delta.books.some(b=>!syncKey(b.sharedSyncKey)||typeof b.sharedRecordId!=="string"||!b.title))
              throw Object.assign(Error("Invalid shared change response."),{code:"SHARED_ACCESS"});
            const removed=new Set(delta.removed),known=new Map(previousEntry.books.filter(b=>!removed.has(b.syncKey)).map(b=>[b.syncKey,b]));
            const cursorFor=id=>[...previousEntry.seen].filter(c=>typeof c==="string"&&c<id).sort().at(-1)||null;
            for(const b of delta.books){
              const oldRow=known.get(b.sharedSyncKey);
              if(oldRow&&oldRow.record!==b.sharedRecordId)throw Object.assign(Error("Shared record changed."),{code:"SHARED_ACCESS"});
              if(!oldRow&&!previousEntry.done&&previousEntry.cursor&&b.sharedRecordId>previousEntry.cursor)continue;
              const cursor=oldRow?.cursor??cursorFor(b.sharedRecordId);
              known.set(b.sharedSyncKey,{...bookSeed(b),record:b.sharedRecordId,syncKey:b.sharedSyncKey,cursor,row:publicRow(b,grant,cursor)});
            }
            entry={grant,books:[...known.values()],cursor:previousEntry.cursor,done:previousEntry.done,
              seen:new Set(previousEntry.seen),bad:previousEntry.bad,failed:false};
            if(!more||entry.done||!selected)return entry;
          }
          // Too many changes: discard the older snapshot, then page from
          // the beginning rather than replaying or displaying stale content.
        }
        if(entry.done||(!more&&old&&!old.failed)||!selected)return entry;
        const records=new Set(entry.books.map(b=>b.record));
        for(let pageNumber=0;pageNumber<2&&!entry.done;pageNumber++){
          if(!valid())return null;
          const left=deadline-Date.now();
          if(left<=0){entry.failed=true;break;}
          const cursor=entry.cursor;
          if(entry.seen.has(cursor)||entry.seen.size>=400)
            throw Object.assign(Error("Invalid shared cursor."),{code:"SHARED_ACCESS"});
          const page=await bounded(child=>read(account,{action:"view",id:grant.id,cursor},child),signal,Math.min(5000,left));
          if(!valid())return null;
          validate(page,grant);
          const next=page.nextCursor||null;
          if(next&&(typeof next!=="string"||next===cursor||entry.seen.has(next)))
            throw Object.assign(Error("Invalid shared cursor."),{code:"SHARED_ACCESS"});
          entry.seen.add(cursor);
          for(const b of page.books){
            if(!b?.title||typeof b.sharedRecordId!=="string"||!b.sharedRecordId||b.sharedRecordId.length>1500){entry.bad=true;continue;}
            if(records.has(b.sharedRecordId))continue;
            if(entry.books.length>=10000){entry.bad=true;entry.done=true;break;}
            records.add(b.sharedRecordId);
            entry.books.push({...bookSeed(b),record:b.sharedRecordId,syncKey:syncKey(b.sharedSyncKey)?b.sharedSyncKey:null,cursor,row:publicRow(b,grant,cursor)});
          }
          entry.cursor=next;
          if(!next)entry.done=true;
        }
        return entry;
      }catch(error){
        if(!valid())return null;
        if(error?.code==="SHARED_ACCESS")return {denied:true,grant,books:[],done:true,bad:true};
        entry.failed=true;
        return entry;
      }
    }
    // Limit parallel transport/decoding. Do not start more work after the
    // deadline. Unloaded sources still appear with their loadable cursor.
    for(let i=0;i<authorized.length;i+=4){
      const batch=await Promise.all(authorized.slice(i,i+4).map(load));
      if(!valid()||batch.some(x=>!x))return null;
      entries.push(...batch);
    }
    if(!valid())return null;
    cache={entries:entries.filter(e=>!e.denied),incomplete:entries.some(e=>e.bad||e.failed),until,retainedUntil:now()+30*60*1000,
      drafts:JSON.stringify(data.connectionDrafts||{})};
    clearTimeout(timer);
    timer=setTimeout(clear,Math.max(0,cache.retainedUntil-now()));
    return cache;
  }
  async function find(data, query, signal, enabled, sharedOnly=false) {
    const hits = (sharedOnly?[]:rankedMatches(data.books, ...query)).map(({ book, score }) => ({
      book: bookSeed(book),
      score,
      source: "My Personal Library",
    }));
    let incomplete=false;
    if (enabled && uid && account.uid === uid) {
      let snapshot;
      await bounded(async child=>{
        snapshot=await inventory(data,child);
        // This is an explicit book search, not a background or navigation
        // scan. Reuse pages already loaded, and cap further search work.
        if(snapshot&&!snapshot.incomplete&&snapshot.entries.some(e=>!e.done)&&
          !snapshot.entries.some(e=>rankedMatches(e.books,...query).length))
          snapshot=await inventory(data,child,true)||snapshot;
      },signal,5500).catch(()=>null);
      if(!snapshot||snapshot!==cache||snapshot.until<=now())snapshot=null;
      incomplete=!snapshot||snapshot.incomplete||snapshot.entries.some(e=>!e.done);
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
    const results=hits
      .sort(
        (a, b) =>
          a.score - b.score ||
          Number(!!a.proof) - Number(!!b.proof) ||
          a.book.title.localeCompare(b.book.title),
      )
      .slice(0, 8);
    if(incomplete)Object.defineProperty(results,"incomplete",{value:true});
    return results;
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
  async function browse(data, signal, cacheOnly = false, more=false, source="", renew=false) {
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
      : await bounded((child) => inventory(data, child, more, source, renew), signal, 15000);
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
      hasMore: snap.entries.some(e=>!e.done&&(!source||source==="shared"||source==="all"||e.grant.id===source)),
      pendingSources: snap.entries.filter(e=>!e.done).map(e=>e.grant.id),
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

