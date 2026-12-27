import {firebaseFetch} from "../port/firebaseTransport";
import {pageReads} from "../port/readCache";
import {scheduledSharedVersion,SIX_HOURS} from "../port/activityPolicy";
const sharedAccessError=message=>Object.assign(Error(message),{code:"SHARED_ACCESS"});
const LEASE=90000, PAYLOAD_TTL=30*60*1000, VERSIONED_PREVIEW_TTL=7*24*60*60*1000;
const refreshSchedules=new WeakMap(),knownGrants=new WeakMap();
const scheduled=r=>r.action==="homeRow"&&r.preview===true&&["wishlist","tbr","finished"].includes(r.kind);
function scheduleFor(account){
 let record=refreshSchedules.get(account);
 if(!record||record.uid!==account.uid){record={uid:account.uid,rows:new Map()};refreshSchedules.set(account,record)}
 return record.rows;
}
function selectVersion(account,request,key,latest){
 if(!latest||!scheduled(request))return latest;
 const previous=scheduleFor(account).get(JSON.stringify(key));
 const cached=!!previous&&pageReads.has(account,"sharedPayload",[key,previous.version]);
 return scheduledSharedVersion({previous,latest,cached,now:Date.now()});
}
function noteVersion(account,request,key,version){
 if(!version||!scheduled(request))return;
 const rows=scheduleFor(account),k=JSON.stringify(key),previous=rows.get(k),now=Date.now();
 if(!previous||JSON.stringify(previous.version)!==JSON.stringify(version)||now<previous.checkedAt||now-previous.checkedAt>=SIX_HOURS){
  rows.delete(k);rows.set(k,{version,checkedAt:now});
  while(rows.size>160)rows.delete(rows.keys().next().value);
 }
}
const scopeFor={recent:"recent",finished:"readHistory",reading:"readingStatus",tbr:"tbr",wishlist:"wishlist"};
const readKey=r=>[r.action,r.id||"",r.kind||"",r.cursor||null,r.direction||"",r.after??"",r.preview===true,r.sharedSync===1];
// Version validation is performed by the authenticated server before any
// previously cached protected data is returned. Only bounded, encrypted Home
// previews can survive a restart. Legacy and full-library reads stay in RAM.
let vault;
export function installPreviewVault(value){vault=value}
export function shelfPosition(uid,id,kind){return uid&&vault?vault.position(uid,id,kind):null}
export async function clearHomePreviews(account){
 if(!account?.uid)return;
 invalidateConnections(account);
 await vault?.clear(account.uid);
}
function preview(account,id,kind,signal,load){
 if(!vault)return load();
 const uid=account.uid;
 const current=()=>{
  if(account.uid!==uid)return null;
  const s=pageReads.peek(account,"sharedGrants",readKey({action:"list",sharedSync:1}));
  return s&&{...s.value,until:s.until};
 };
 return vault.open({uid,id,kind,current,signal},load);
}
function purgeRemovedGrants(account,result){
 const next=new Map((result?.connections||[]).filter(c=>c.direction==="incoming"&&c.status==="accepted").map(c=>[c.id,JSON.stringify([c.sync?.grant||null,c.collections,c.role,c.borrowingAllowed])]));
 const prior=knownGrants.get(account);
 if(prior&&[...prior].some(([id,fingerprint])=>next.get(id)!==fingerprint)){
  pageReads.invalidate(account,"sharedPayload");refreshSchedules.delete(account);
 }
 knownGrants.set(account,next);
}
export function invalidateConnections(account){
 refreshSchedules.delete(account);knownGrants.delete(account);
 for(const group of ["connections","sharedGrants","sharedPayload","loans"])pageReads.invalidate(account,group);
}
export function connectionLease(account,shared=false){
 return pageReads.peek(account,shared?"sharedGrants":"connections",readKey({action:"list",...(shared?{sharedSync:1}:{})}))?.until||Date.now();
}
// Only an unexpired, server-validated grant can authorize a visible cached
// strip while a newer payload is loading; this is an in-memory check only.
export function peekSharedGrants(account){
 if(!account?.uid)return null;
 const cached=pageReads.peek(account,"sharedGrants",readKey({action:"list",sharedSync:1}));
 return cached&&Array.isArray(cached.value?.connections)?{connections:cached.value.connections,until:cached.until}:null;
}
export function peekSharedShelf(account,request){
 if(!account?.uid)return null;
 const cached=pageReads.peek(account,"sharedGrants",readKey({action:"list",sharedSync:1}));
 if(!cached)return null;
 const grant=cached.value?.connections?.find(c=>c.id===request.id&&c.direction==="incoming"&&c.status==="accepted");
 if(!grant||!grant.collections?.includes(scopeFor[request.kind]))return null;
 const sync=cached.value.sharedSync===1&&grant.sync;
 const version=sync&&typeof sync.grant==="string"&&typeof sync.head==="string"?[sync.grant,sync.head]:null;
 const key=readKey(request),selected=selectVersion(account,request,key,version);
 const payload=pageReads.peek(account,"sharedPayload",[key,selected])?.value;
 return payload?{payload,grant}:null;
}
export async function readConnection(account,request,signal,{fresh=false}={}){
 if(!account?.uid||signal?.aborted)throw Error("Search cancelled.");
 const action=request.action;
 if(!["list","view","loanList","loanGet","homeRow"].includes(action))throw Error("Only read operations are enabled in private review.");
 if(action==="homeRow"&&(!/^[a-f0-9]{64}$/.test(request.id)||!scopeFor[request.kind]))throw Error("Invalid shared shelf.");
 if(action==="loanGet"&&(typeof request.id!=="string"||!/^[A-Za-z0-9_-]{1,150}$/.test(request.id)))throw Error("Invalid loan reference.");
 let effective=request;
 const load=child=>fetchConnection(account,effective,child);
 const key=readKey(request);
 if(action==="list"){
  const group=request.sharedSync===1?"sharedGrants":"connections";
  if(fresh&&request.sharedSync!==1)pageReads.invalidate(account,"sharedGrants");
  try{
   const result=await pageReads.read(account,group,key,load,{signal,ttl:LEASE,fresh});
   if(request.sharedSync===1)purgeRemovedGrants(account,result);
   return result;
  }catch(e){if(!signal?.aborted&&request.sharedSync===1){pageReads.invalidate(account,"sharedPayload");refreshSchedules.delete(account);knownGrants.delete(account)}throw e}
 }
 if(action==="loanList"||action==="loanGet")return pageReads.read(account,"loans",key,load,{signal,ttl:LEASE,fresh});
 // A fresh action recheck always reaches the server; it must never be
 // satisfied by the navigation cache (borrow, contribute, copy, matching).
 if(fresh){
  if(scheduled(request)){scheduleFor(account).delete(JSON.stringify(key));pageReads.invalidate(account,"sharedPayload");}
  return load(signal);
 }
 // Use the current cached grant after the awaited permission check. If a
 // simultaneous mutation removed the grant, do not reuse the earlier result.
 await readConnection(account,{action:"list",sharedSync:1},signal);
 const grantSnapshot=()=>pageReads.peek(account,"sharedGrants",readKey({action:"list",sharedSync:1}));
 const initial=grantSnapshot(),grantResult=initial?.value;
 if(!Array.isArray(grantResult?.connections))throw sharedAccessError("Unable to confirm sharing permissions.");
 const grant=grantResult.connections.find(c=>c.id===request.id&&c.direction==="incoming"&&c.status==="accepted");
 if(!grant||!Array.isArray(grant.collections)||action==="homeRow"&&!grant.collections.includes(scopeFor[request.kind])||
 action==="view"&&!grant.collections.some(k=>["owned","tbr","wishlist"].includes(k)))throw sharedAccessError("Access unavailable.");
 const sync=grantResult.sharedSync===1&&grant.sync;
 if(action==="view"){
  const grantKey=typeof sync?.grant==="string"&&/^[a-f0-9]{64}$/.test(sync.grant)?sync.grant:null;
  if(request.after!==undefined&&(!grantKey||request.grant!==grantKey||!Number.isSafeInteger(request.after)||request.after<0||request.cursor!=null))
   throw sharedAccessError("Sharing permissions changed.");
  // Versioned views include the opaque change key used for authorized
  // delta reconciliation. The initial page still shares Home's cache key.
  if(grantKey)effective={...request,grant:grantKey};
 }
 const version=sync&&typeof sync.grant==="string"&&typeof sync.head==="string"?[sync.grant,sync.head]:null;
 const until=initial.until;
 if(until<=Date.now())throw sharedAccessError("Refresh to confirm sharing permissions.");
 const selected=selectVersion(account,request,key,version);
 // Only the current revision can populate a persistent row. A scheduled
 // older version can only be reused from the existing memory cache.
 const loader=action==="homeRow"&&request.preview===true&&version&&JSON.stringify(selected)===JSON.stringify(version)
  ?child=>preview(account,request.id,request.kind,child,()=>load(child)):load;
 // Recent additions and full inventory/loan actions retain immediate freshness.
 const payload=await pageReads.read(account,"sharedPayload",[key,selected],loader,{signal,ttl:version?(scheduled(request)?VERSIONED_PREVIEW_TTL:PAYLOAD_TTL):LEASE,...(!version?{until}:{})});
 // Reconfirm the same lease and grant/version locally after any asynchronous
 // payload work. No extra network query: unchanged versioned payloads stay reusable.
 const current=grantSnapshot();
 const currentGrant=current?.value?.connections?.find(c=>c.id===request.id&&c.direction==="incoming"&&c.status==="accepted");
 if(Date.now()>=until||!currentGrant||current.until!==until||JSON.stringify(currentGrant.collections)!==JSON.stringify(grant.collections)||JSON.stringify(currentGrant.sync||null)!==JSON.stringify(grant.sync||null))throw sharedAccessError("Refresh to confirm sharing permissions.");
 noteVersion(account,request,key,selected);
 return payload;
}
async function fetchConnection(account, request, signal) {
  const { action } = request;
  if (!["list", "view", "loanList", "loanGet", "homeRow"].includes(action))
    throw Error("Only read operations are enabled in private review.");
  if (
    action === "homeRow" &&
    (!/^[a-f0-9]{64}$/.test(request.id) ||
      !["recent", "finished", "reading", "tbr", "wishlist"].includes(
        request.kind,
      ))
  )
    throw Error("Invalid shared shelf.");
  if (
    action === "loanGet" &&
    (typeof request.id !== "string" ||
      !/^[A-Za-z0-9_-]{1,150}$/.test(request.id))
  )
    throw Error("Invalid loan reference.");
  const data =
    action === "loanGet"
      ? { action, id: request.id }
      : action === "homeRow"
        ? { action, id: request.id, kind: request.kind, all: true, ...(request.preview===true?{preview:true}:{}) }
        : action === "list"
          ? { action, ...(request.sharedSync===1?{sharedSync:1}:{}) }
          : action === "view"
            ? { action, id: request.id, cursor: request.cursor || null, ...(typeof request.grant==="string"&&/^[a-f0-9]{64}$/.test(request.grant)?{grant:request.grant}:{}), ...(Number.isSafeInteger(request.after)&&request.after>=0?{after:request.after}:{}) }
            : {
                action,
                direction: request.direction,
                after: request.after || "",
              };
  const token = await account.getIdToken();
  if (signal?.aborted) throw Error("Search cancelled.");
  const endpoint =
    action === "view" ? "libraryConnections" : "libraryProfileConnections";
  const r = await firebaseFetch(
    "https://us-central1-thousandth-chapter-dev.cloudfunctions.net/" + endpoint,
    {
      method: "POST",
      signal,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ data }),
    },
  );
  if (!r.ok) {
    if(r.status===401||r.status===403)throw sharedAccessError("Access unavailable.");
    throw Error("Could not load shared books. Reconnect and retry.");
  }
  return (await r.json()).result;
}
import { loanActions, loanClosed } from "./rules";
import { shareChoices } from "./connectionOptions";
import { today } from "./model";
const lower = (x) =>
  String(x || "")
    .trim()
    .toLowerCase();
export const lists = (values) =>
  shareChoices.map(([k]) => k).filter((k) => values?.includes(k));
export function invite(
  d,
  email,
  collections,
  self,
  connections,
  now = Date.now(),
) {
  const address = lower(email),
    keys = lists(collections);
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ||
    address.length > 254 ||
    address === lower(self)
  )
    throw Error("Enter another registered reader’s email address.");
  if (!keys.length) throw Error("Select at least one collection.");
  if (
    connections.some(
      (c) =>
        c.direction === "outgoing" &&
        lower(c.recipientEmail) === address &&
        ["pending", "accepted", "paused"].includes(c.status),
    )
  )
    throw Error("This reader already has access or a pending invitation.");
  const entry = {
    id: "private-" + now,
    direction: "outgoing",
    recipientEmail: address,
    collections: keys,
    status: "pending",
    role: "viewer",
    borrowingAllowed: false,
    local: true,
    expires: now + 7 * 86400000,
  };
  d.privateInvitations = [...(d.privateInvitations || []), entry];
}
export function changePermission(item, mode, value) {
  const incoming = item.direction === "incoming",
    status = item.status;
  if (incoming) {
    if (status === "pending" && ["accept", "decline"].includes(mode))
      return { status: mode === "accept" ? "accepted" : "declined" };
    if (status === "accepted" && mode === "leave") return { status: "removed" };
  } else if (item.direction === "outgoing") {
    if (mode === "remove" && !["accepted","paused"].includes(status)) return {status:"revoked",hidden:true};
    if (status === "pending" && mode === "resend") return { resend: true };
    if (status === "pending" && mode === "cancel")
      return { status: "cancelled" };
    if (
      mode === "Access" &&
      ["accepted", "paused"].includes(status) &&
      ["accepted", "paused", "revoke"].includes(value)
    )
      return { status: value === "revoke" ? "revoked" : value };
    if (status === "accepted") {
      if (mode === "Edit") {
        const keys = lists(value);
        if (!keys.length) throw Error("Choose at least one shared list.");
        return {
          collections: keys,
          borrowingAllowed: keys.includes("owned") && !!item.borrowingAllowed,
        };
      }
      if (mode === "Contribute" && ["viewer", "contributor"].includes(value))
        return { role: value };
      if (mode === "Borrowing" && typeof value === "boolean") {
        if (value && !item.collections?.includes("owned"))
          throw Error("Share Inventory first.");
        return { borrowingAllowed: value };
      }
    }
  }
  throw Error("This change is unavailable for this connection.");
}
export function previewRows(remote, data, now = Date.now()) {
  const legacy = (data.invitations || []).map((email, i) => ({
    id: "old-" + i,
    local: true,
    recipientEmail: email,
    direction: "outgoing",
    status: "pending",
    collections: ["owned"],
  }));
  return [...remote, ...legacy, ...(data.privateInvitations || [])].map(
    (raw) => {
      const key = raw.direction + ":" + raw.id;
      const fingerprint = JSON.stringify([
        raw.status,
        raw.collections,
        raw.role,
        raw.borrowingAllowed,
        raw.ownerEmail,
        raw.recipientEmail,
      ]);
      const draft = data.connectionDrafts?.[key];
      const patch = draft?.fingerprint === fingerprint ? draft.patch : {};
      const item = { ...raw, ...patch };
      if (raw.local && raw.expires <= now && item.status === "pending")
        item.status = "expired";
      return {
        ...item,
        key,
        fingerprint,
        patch,
        canOpen:
          !raw.local &&
          raw.direction === "incoming" &&
          raw.status === "accepted" &&
          item.status === "accepted",
      };
    },
  );
}
// Keep slider setup on the same limited, authorized incoming-grant read as Home.
// The full list is still required for invitations and outgoing permissions.
export async function sharedSliderSources(account,data,signal,options={}) {
 const result=await readConnection(account,{action:"list",sharedSync:1},signal,options);
 if(!Array.isArray(result?.connections))throw Error("Unable to confirm connected libraries.");
 return previewRows(result.connections,data).filter(r=>r.canOpen);
}
// Inventory is a shared collection, but the existing homeRow callable has no
// owned kind. Use its authorized, paginated view endpoint instead. Never
// download the whole collection merely to populate a 20-book Home preview.
export async function sharedInventoryPreview(account,connection,signal,read=readConnection){
 if(!connection?.canOpen||!connection.collections?.includes("owned"))throw sharedAccessError("Access unavailable.");
 if(vault&&read===readConnection){
  await readConnection(account,{action:"list",sharedSync:1},signal);
  return preview(account,connection.id,"owned",signal,()=>sharedInventoryPreview(account,connection,signal,(...args)=>readConnection(...args)));
 }
 const expected=connection.collections.filter(k=>["owned","tbr","wishlist"].includes(k)).sort();
 const seen=new Set(),records=new Set(),books=[];let cursor=null;
 for(let i=0;i<3;i++){
  if(signal?.aborted)throw Error("Search cancelled.");
  const result=await read(account,{action:"view",id:connection.id,cursor},signal);
  if(signal?.aborted||!Array.isArray(result?.books)||!Array.isArray(result.collections)||JSON.stringify([...result.collections].sort())!==JSON.stringify(expected))throw Error("Sharing permissions changed.");
  for(const book of result.books){
   if(book?.owned!==true||book.borrowed||!book.title)continue;
   const id=book.sharedRecordId||book.loanBookId||book.id;
   if(id&&records.has(id))continue;
   if(id)records.add(id);
   books.push(book);if(books.length===20)break;
  }
  const next=result.nextCursor||null;
  if(next&&(typeof next!=="string"||seen.has(next)))throw Error("Invalid shared cursor.");
  if(next)seen.add(next);
  if(books.length===20||!next)return {books,more:!!next};
  cursor=next;
 }
 return {books,more:!!cursor};
}
export function previewChange(d, item, mode, value) {
  const patch = { ...item.patch, ...changePermission(item, mode, value) };
  d.connectionDrafts = {
    ...d.connectionDrafts,
    [item.key]: { fingerprint: item.fingerprint, patch },
  };
}
export function requestLoan(d, route, book, now = Date.now()) {
  if (
    !route.id ||
    !book.loanBookId ||
    book.loanAvailability !== "available" ||
    !route.collections.includes("owned")
  )
    throw Error("Copy unavailable.");
  const loans = d.privateLoans || [];
  if (
    loans.some(
      (x) =>
        x.connectionId === route.id &&
        x.bookId === book.loanBookId &&
        !loanClosed(x.status),
    )
  )
    throw Error("A request already exists for this copy.");
  d.privateLoans = [
    ...loans,
    {
      id: "local-" + now,
      book: { title: book.title, author: book.author,format:book.format||"",isbn:book.isbn||"",cover:book.cover||"" },
      bookId: book.loanBookId,
      connectionId: route.id,
      otherEmail: route.libraryName,
      requestedAt: new Date(now).toISOString(),
      local: true,
      status: "requested",
    },
  ];
}
export function loanDraft(
  loan,
  action,
  due = "",
  direction = "lending",
  now = new Date(),
) {
  if (!loanActions(direction, loan.status).some(([k]) => k === action))
    throw Error("Unavailable loan change.");
  const status = {
    loanApprove: "approved",
    loanCancel: "cancelled",
    loanDecline: "declined",
    loanHandover: "active",
    loanChangeDue: "active",
    loanConfirmReturn: "returned",
    loanReturnRequest: "returnPending",
  }[action];
  const next = { ...loan, status };
  if (action === "loanHandover" || action === "loanChangeDue") {
    if (due) {
      const date = new Date(due + "T00:00:00Z");
      if (
        !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== due ||
        due < today(now)
      )
        throw Error(
          "Choose today or a future return date, or clear the field.",
        );
    }
    next.dueDate = due || "";
  }
  if (action === "loanHandover") next.handedOverAt = now.toISOString();
  if (action === "loanConfirmReturn") next.returnedAt = now.toISOString();
  return next;
}
export function loanPreview(original, direction, data, day = today()) {
  const patch = data.loanDrafts?.[direction + "-" + original.id];
  if (
    !patch ||
    patch.baseStatus !== original.status ||
    patch.revision !== original.revision
  )
    return original;
  return {
    ...original,
    ...patch,
    preview: true,
    overdue: !!(
      patch.status === "active" &&
      patch.dueDate &&
      patch.dueDate < day
    ),
  };
}
export function recordLoan(
  d,
  original,
  direction,
  action,
  due,
  now = new Date(),
) {
  const current = loanPreview(original, direction, d);
  const next = loanDraft(current, action, due, direction, now);
  if (original.local) {
    const i = d.privateLoans.findIndex((x) => x.id === original.id);
    if (i < 0 || original.status !== d.privateLoans[i].status)
      throw Error("This request has changed.");
    d.privateLoans[i] = next;
  } else {
    d.loanDrafts = {
      ...d.loanDrafts,
      [direction + "-" + original.id]: {
        baseStatus: original.status,
        revision: original.revision,
        status: next.status,
        dueDate: next.dueDate || "",
        handedOverAt: next.handedOverAt || null,
        returnedAt: next.returnedAt || null,
        overdue: !!(
          next.status === "active" &&
          next.dueDate &&
          next.dueDate < today(now)
        ),
      },
    };
  }
}


