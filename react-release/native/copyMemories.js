// Copy-level history is derived from the personal library snapshot.  Only
// reader-authored memories are stored; dates/signatures/readings are never copied.
export const memoryTypes = {memory:"Memory",gift:"Gift",purchase:"Purchase",event:"Event",loan:"Loan",care:"Care & Repair"};
export const memoryLimit = 40;
export const memoryNoteLimit = 500;
const localDate = d => [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-");
export function validMemoryDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "0001-01-01") return false;
  const parsed = new Date(value+"T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === value;
}
function storedDate(value) {
  const day = typeof value === "string" ? value.slice(0,10) : "";
  return validMemoryDate(day) && (value.length === 10 || /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value))) ? day : "";
}
export const personalCopy = b => !!b?.id && b.owned === true && !b.borrowed && !b.wishlist && !b.demo && !b.sourceId && !b.shared;
export function validMemoryList(list) {
  if (!Array.isArray(list) || list.length > memoryLimit) return false;
  const ids = new Set();
  return list.every(m => {
    if (!m || typeof m !== "object" || Object.keys(m).length !== 4 || typeof m.id !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(m.id) || ids.has(m.id) || !Object.hasOwn(memoryTypes,m.kind) || typeof m.note !== "string" || !m.note.trim() || m.note.length > memoryNoteLimit || !(m.date === "" || validMemoryDate(m.date))) return false;
    ids.add(m.id); return true;
  });
}
export function memoryEntries(book) {
  return validMemoryList(book?.copyMemories) ? book.copyMemories : [];
}
export function applyCopyMemory(data, book, draft, now = localDate(new Date())) {
  const current = data.books.find(b => b.id === book.id);
  if (!personalCopy(current) || JSON.stringify(current.copyMemories ?? []) !== JSON.stringify(book.copyMemories ?? [])) throw Error("This copy changed. Reopen it before editing memories.");
  const list = current.copyMemories ?? [];
  if (!validMemoryList(list)) throw Error("This copy's memories need review before editing.");
  const index = list.findIndex(m => m.id === draft.id);
  let next = list.slice();
  if (draft.remove) {
    if (index < 0) throw Error("This memory is no longer available.");
    next.splice(index,1);
  } else {
    if (typeof draft.note !== "string" || typeof draft.date !== "string") throw Error("Enter a memory and an optional date.");
    const entry = {id:draft.id,kind:draft.kind,note:draft.note.trim(),date:draft.date};
    if (entry.date && entry.date > now) throw Error("Choose a date on or before today.");
    if (index < 0) next.push(entry); else next[index] = entry;
    if (!validMemoryList(next)) throw Error("Enter a memory up to 500 characters. Keep up to 40 per copy.");
  }
  // Same bounded document size as backup/supporting-record flows.
  if (new TextEncoder().encode(JSON.stringify({...current,copyMemories:next})).length > 900000) throw Error("This copy is at its safe storage limit.");
  if (next.length) current.copyMemories = next; else delete current.copyMemories;
}
export function copyTimeline(book, now = localDate(new Date())) {
  if (!personalCopy(book)) return [];
  const custom = memoryEntries(book).map(m => ({...m, id:"memory:"+m.id, memoryId:m.id, label:memoryTypes[m.kind], custom:true}));
  const out = [...custom];
  function automatic(id, label, value, note="", kind="memory") {
    const date = storedDate(value);
    if (!date || date > now || out.some(m => m.id===id)) return;
    out.push({id,label,date,note,kind,custom:false});
  }
  const acquired = storedDate(book.acquired), added = storedDate(book.added);
  // A gift/purchase memory for that day enriches the existing acquisition rather
  // than presenting two almost identical events. No dates are invented.
  if (acquired && !custom.some(m => m.date===acquired && ["gift","purchase"].includes(m.kind)))
    automatic("acquired","Acquired",acquired,"","purchase");
  if (added && added !== acquired && !custom.some(m => m.date===added && ["gift","purchase"].includes(m.kind)))
    automatic("added","Added to library",added);
  if (book.signed === true) {
    const note=[book.signedBy,book.signingEvent].filter(x=>typeof x==="string"&&x.trim()).join(" · ");
    if (storedDate(book.signedDate)) automatic("signed","Signed",book.signedDate,note,"event");
    else out.push({id:"signed",label:"Signed",date:"",note,kind:"event",custom:false});
  }
  for (const [index,r] of (Array.isArray(book.readings)?book.readings:[]).entries()) {
    if (!r || typeof r !== "object") continue;
    const started=storedDate(r.started), finished=storedDate(r.finished);
    if (started && started !== finished) automatic("reading-start:"+index,"Started reading",started,"","reading");
    if (finished && !r.abandoned) automatic("reading-finish:"+index,"Finished reading",finished,"","reading");
  }
  return out.sort((a,b)=>b.date.localeCompare(a.date) || Number(b.custom)-Number(a.custom) || a.id.localeCompare(b.id));
}
// No shared rows, quotes, remote lookups, or inferred dates. Show one stable
// meaningful entry each day; prefer a true anniversary, then rotate personal
// memories. Hide Home if there is no meaningful entry.
export function libraryMemory(books, now = localDate(new Date())) {
  if (!validMemoryDate(now)) return null;
  const candidates=[], personal=[];
  for (const book of books || []) {
    if (!personalCopy(book)) continue;
    for (const event of copyTimeline(book,now)) {
      const years=Number(now.slice(0,4))-Number(event.date.slice(0,4));
      if (event.custom && (!event.date || event.date<=now)) personal.push({book,event,years:0,anniversary:false});
      if (event.date && event.date.slice(5)===now.slice(5) && years>0)
        candidates.push({book,event,years,anniversary:true});
    }
  }
  const order={gift:5,memory:4,event:4,care:3,purchase:2,loan:2,reading:1};
  const anniversary=candidates.sort((a,b)=>Number(b.event.custom)-Number(a.event.custom) || (order[b.event.kind]||0)-(order[a.event.kind]||0) || b.years-a.years || a.book.id.localeCompare(b.book.id) || a.event.id.localeCompare(b.event.id))[0];
  if (anniversary) return anniversary;
  if (!personal.length) return null;
  personal.sort((a,b)=>a.book.id.localeCompare(b.book.id)||a.event.id.localeCompare(b.event.id));
  const dayIndex=Math.floor(Date.parse(now+"T00:00:00Z")/86400000);
  return personal[((dayIndex%personal.length)+personal.length)%personal.length];
}
export function memoryDateLabel(date) {
  if (!validMemoryDate(date)) return "Date unknown";
  return new Date(date+"T12:00:00Z").toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
}
