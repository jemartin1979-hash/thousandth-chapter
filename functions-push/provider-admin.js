'use strict';
const routing=require('./provider-routing');
const {path,displayKey,decode,valid}=require('./provider-policy');
// Caller must have verified the gateway proof and owner identity.
async function providerAdmin({db,fail,timestamp},uid,action,data){
 if(!uid)fail('permission-denied','Owner required.');
 const ref=db.doc(path);
 if(action==='providerImpact'&&!Object.keys(data).length)return preview(db);
 if(action==='providerHistory'&&!Object.keys(data).length){
  const rows=await ref.collection('history').orderBy('revision','desc').limit(10).get();
  return {history:rows.docs.map(doc=>{
   const {revision,at,before,flags,beforeRouting,routing:route,beforeOpenLibraryCoverDisplay,openLibraryCoverDisplay}=doc.data();
   return {revision,at:at?.toMillis?.()||null,before,flags,beforeRouting:beforeRouting||null,routing:route||null,beforeOpenLibraryCoverDisplay:beforeOpenLibraryCoverDisplay===true,openLibraryCoverDisplay:openLibraryCoverDisplay===true};
  })};
 }
 if(action==='getBookProviders'&&data.usage===true&&Object.keys(data).length===1){
  const [usage,searchStats]=await Promise.all([routing.report(db),require('./provider-stats').report()]);
  return {usage,searchStats};
 }
 if(action==='getBookProviders'&&!Object.keys(data).length)return decode(await ref.get());
 if(!uid||action!=='setBookProviders'||Object.keys(data).some(k=>!['revision','flags','routing',displayKey].includes(k))||(Object.hasOwn(data,displayKey)&&typeof data[displayKey]!=='boolean')||(Object.hasOwn(data,'routing')&&!routing.valid(data.routing))||!valid(data.flags)||
    !Number.isSafeInteger(data.revision)||data.revision<0||data.revision>=Number.MAX_SAFE_INTEGER)
  fail('invalid-argument','Invalid book provider settings.');
 if(data.routing&&(data.routing.rules.datacite.commercial||data.routing.rules.datacite.daily>0))
  fail('failed-precondition','DataCite is deferred for this build pending verified ISBN lookup.');
 return db.runTransaction(async tx=>{
  const before=decode(await tx.get(ref));
  if(before.revision!==data.revision)fail('aborted','Provider settings changed. Refresh before editing.');
  const route=data.routing||before.routing;
  // An older admin client omits the new key: preserve the current capability.
  const display=Object.hasOwn(data,displayKey)?data[displayKey]:before[displayKey];
  if(require('node:util').isDeepStrictEqual(route,before.routing)&&Object.keys(before.flags).every(k=>before.flags[k]===data.flags[k])&&display===before[displayKey])return before;
  const next={routing:route,revision:before.revision+1,flags:data.flags,[displayKey]:display};
  tx.create(db.doc(path+'/history/'+next.revision),{beforeRouting:before.routing,before:before.flags,beforeOpenLibraryCoverDisplay:before[displayKey],...next,actor:uid,at:timestamp()});
  tx.set(ref,{...next,reviewVersion:1});
  return next;
 });
}
module.exports={providerAdmin};
// Owner-initiated, bounded projections only. Never send book data or account IDs.
async function preview(db){
 const [catalog,library]=await Promise.all([
  db.collection('ttcCatalogEditionsV1').select('sources','record.cover').limit(201).get(),
  db.collectionGroup('books').select('cover','referenceSource','matchingLinks').limit(201).get()
 ]);
 const accounts=new Set();
 function tally(rows,personal){
  const counts={google:0,open:0,publisher:0,unknown:0,checked:0,partial:rows.docs.length>200};
  for(const doc of rows.docs.slice(0,200)){
   const path=doc.ref.path.split('/');
   if(personal&&(path.length!==4||path[0]!=='users'||path[2]!=='books'))continue;
   const d=doc.data(),hits=new Set();
   counts.checked++;
   const sources=personal?[d.referenceSource,...(Array.isArray(d.matchingLinks)?d.matchingLinks.map(x=>x?.source):[])]:Object.values(d.sources||{});
   for(const source of sources){
    if(/^google( books)?$/i.test(source))hits.add('google');
    if(/^open ?library$/i.test(source))hits.add('open');
   }
   const cover=personal?d.cover:d.record?.cover;
   if(typeof cover==='string'&&/^https?:/i.test(cover))try{
    const host=new URL(cover).hostname.replace(/\.$/,'');
    if(/^books\.google(?:usercontent\.com|\.(?:com|[a-z]{2}|(?:com|co)\.[a-z]{2}))$/.test(host))hits.add('google');
    if(host==='covers.openlibrary.org')hits.add('open');
    if(host==='images.penguinrandomhouse.com')hits.add('publisher');
   }catch{}
   if(!hits.size)counts.unknown++;
   else if(personal)accounts.add(path[1]);
   for(const hit of hits)counts[hit]++;
  }
  return counts;
 }
 return {catalog:tally(catalog,false),library:tally(library,true),users:accounts.size};
}
