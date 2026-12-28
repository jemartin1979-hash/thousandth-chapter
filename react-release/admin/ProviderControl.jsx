import React,{useEffect,useRef,useState} from "react";
import {View,ActivityIndicator} from "react-native";
import {Body,Button,Card,Label,Field,row,fill,useApp} from "../native/ui";
import {Rocker} from "../native/Preferences";
import {Popup} from "../native/Popup";
import {isBetaOwner} from "../native/owner";
import {adminRequest} from "./transport";
const names={isbnio:"ISBN.io",finna:"Finna",wikidata:"Wikidata",crossref:"Crossref",datacite:"DataCite",dnb:"German National Library",poland:"National Library of Poland"};
const sourceLabels={catalog:"TTC Catalog",open:"Open Library",google:"Google Books",openISBN:"ISBN Router",crossref:"Crossref ISBN",crossrefText:"Crossref",finnaText:"Finna",dataciteText:"DataCite",audioSiloText:"AudioSilo"};
function ProviderStats({value:s}){
 const percent=n=>s.searches?(100*n/s.searches).toFixed(1)+"%":"—";
 return <Card title="Search Statistics" compact>
  <Label>Last 24 hours · Reported first-page searches only. Reports arrive with the next catalog request and may include cached results.</Label>
  {!s?<Label>Choose Show usage to load statistics.</Label>:<>
   <Label bold>Google Books · {s.google.state}</Label>
   <Label>{s.google.remaining==null?"No active request budget":s.google.remaining+" requests available under TTC’s 900 daily cap"} · Daily reset at midnight Pacific</Label>
   {s.unavailable?<Label>Search statistics unavailable.</Label>:<>
    {s.partial&&<Label>Partial results only.</Label>}
    <Label>{s.searches} reported · {percent(s.exact)} exact before Google · {s.fallback} fallbacks ({percent(s.fallback)})</Label>
    {Object.entries(s.sources).map(([key,[checked,hits,exact,errors]])=><View key={key}>
     <Label bold>{sourceLabels[key]||key}</Label>
     <Label>{checked} checked · {hits} with results · {exact} exact ({checked?Math.round(100*exact/checked):0}%) · {errors} failed</Label>
    </View>)}
   </>}
  </>}
 </Card>
}
function Routing({value:r,update,busy,usage,refresh,flags}){
 const [detail,select]=useState("");
 const patch=v=>update({...r,...v});
 function move(i,delta){
  const order=[...r.order],j=i+delta;
  if(j<0||j>=order.length)return;
  [order[i],order[j]]=[order[j],order[i]];patch({order});
 }
 return <Card title="ISBN lookup order" compact>
  <Label>Server lookups only · UTC · No paid plans connected. Provider spend $0. Hosting is separate.</Label>
  <View style={row}><Label style={fill}>Enable fallback</Label><Rocker label="Enable fallback" on={r.enabled} disabled={busy} set={enabled=>patch({enabled})}/></View>
  <View style={row}><Label style={fill}>Free providers only</Label><Rocker label="Free providers only" on={r.freeOnly} disabled={busy} set={freeOnly=>patch({freeOnly})}/></View>
  <Label>Monthly API ceiling · ${r.freeOnly?0:r.budget} · No automatic upgrades</Label>
  {!r.freeOnly&&<Field label="Monthly limit in whole USD" value={String(r.budget)} set={s=>{if(/^\d{0,5}$/.test(s)&&+s<=10000)patch({budget:+s})}}/>}
  <Button small disabled={busy} onPress={refresh}>{usage?"Refresh usage":"Show usage"}</Button>
  <Label>Stops at the first match. Three consecutive errors pause a service for at least 15 minutes. A miss is not an error.</Label>
  {r.order.map((k,i)=>{
   const rule=r.rules[k],s=usage?.[k],paused=!flags.external||!flags.imports||!r.enabled||flags[k]===false||!rule.commercial||!rule.daily;
   const change=v=>patch({rules:{...r.rules,[k]:{...rule,...v}}});
   return <View key={k} style={{gap:4,paddingVertical:5}}>
    <View style={row}><Label bold style={fill}>{i+1}. {names[k]}{paused?" · off":s?.until>Date.now()?" · paused":""}</Label>
     <Button small disabled={busy||i===0} onPress={()=>move(i,-1)}>Up</Button>
     <Button small disabled={busy||i===r.order.length-1} onPress={()=>move(i,1)}>Down</Button>
     <Button small disabled={busy} onPress={()=>select(detail===k?"":k)}>{detail===k?"Close":"Details"}</Button>
    </View>
    {s&&<Label>Today {s.today} · {Math.max(0,Math.min(rule.daily,s.cap??(k==="isbnio"?100:5000))-s.today)} left under TTC cap · Month {s.total} · {s.hits} matches ({s.total?Math.round(s.hits/s.total*100)+"%":"—"}) · {s.errors} errors</Label>}
    {s?.until>Date.now()&&<Label>Resumes after {new Date(s.until).toLocaleString()}</Label>}
    {detail===k&&<>
     <Label>{k==="isbnio"?"100 per day without a key, 5,000 with a free key. Only approved public domain or CC0 claims. No Open Library data or covers.":k==="crossref"?"Bibliographic facts only. No abstracts.":"Catalog facts only."} Stored facts stay separate from verified editions.</Label>
     <View style={row}><Label style={fill}>Commercial use approved</Label><Rocker label={names[k]+" commercial use"} on={rule.commercial} disabled={busy} set={commercial=>change({commercial})}/></View>
     <View style={row}><Label style={fill}>Allow temporary server cache</Label><Rocker label={names[k]+" cache"} on={rule.cache} disabled={busy} set={cache=>change({cache})}/></View>
     <View style={row}><Label style={fill}>Permit long-term title and author storage</Label><Rocker label={names[k]+" storage"} on={!!rule.retain} disabled={busy} set={retain=>change({retain})}/></View>
     <Label>Off stops reuse and new writes. It preserves existing records.</Label>
     <Field label="Daily TTC limit (0–5000)" value={String(rule.daily)} set={v=>{if(/^\d{0,4}$/.test(v)&&+v<=5000)change({daily:+v})}}/>
    </>}
   </View>
  })}
 </Card>
}
const groups=[
 ["Lookup controls",{external:"External services",catalog:"TTC catalog",imports:"External metadata imports",covers:"External cover retrieval",enrich:"Automatic enrichment"}],
 ["Book information",{google:"Google Books",open:"Open Library",crossref:"Crossref",finna:"Finna · Finland",wikidata:"Wikidata",poland:"National Library of Poland",dnb:"German National Library"}],
 ["Cover images",{googleArt:"Google Books",openArt:"Open Library",publisherArt:"Penguin Random House",otherArt:"Other saved cover URLs"}]
];
const held=["google","googleArt","open","openArt","publisherArt"];
const displayKey="openLibraryCoverDisplay";
const keys=groups.flatMap(([,labels])=>Object.keys(labels));
function checked(v){
 if(!Number.isSafeInteger(v?.revision)||v.revision<0||!v.flags||Object.keys(v.flags).length!==keys.length||
  keys.some(k=>typeof v.flags[k]!=="boolean")|| (Object.hasOwn(v,displayKey)&&typeof v[displayKey]!=="boolean"))throw Error("Invalid settings");
 return v;
}
function MissingISBNs({account}){
 const [page,setPage]=useState(null),[busy,working]=useState(false),[error,warn]=useState(false),[all,show]=useState(false);
 async function load(args={}){
  working(true);warn(false);
  try{
   const result=await adminRequest(account,"betaAdministration",{action:"missingISBNs",...args});
   if(args.id){
    if(result.status!==args.status)throw Error();
    setPage(p=>({...p,rows:p.rows.map(r=>r.id===args.id&&r.isbn===args.isbn?{...r,status:result.status}:r)}));
   }else{
    if(!Array.isArray(result.rows))throw Error();
    setPage(result);
   }
  }catch{warn(true)}finally{working(false)}
 }
 const rows=(page?.rows||[]).filter(r=>all||r.status==="open");
 return <Card title="Missing ISBNs" compact>
  <Label>Review ISBNs from search and scan feedback. Each page checks up to 20 feedback reports. Closing a report leaves the catalog unchanged.</Label>
  <Button small disabled={busy} onPress={()=>load()}>{busy?"Working…":page?"Refresh latest":"Show reports"}</Button>
  {error&&<Label>Could not complete the request. Refresh and try again.</Label>}
  {page&&<Button small disabled={busy} onPress={()=>show(!all)}>{all?"Show open only":"Include closed"}</Button>}
  {page&&!rows.length&&<Label>No matching reports on this page.</Label>}
  {rows.map(({id,isbn,at,status})=><View key={id+isbn} style={{gap:5,paddingVertical:6}}>
   <Label bold selectable>{isbn}</Label>
   <Label>{new Date(at).toLocaleDateString()} · {status}</Label>
   {["open","resolved","dismissed"].filter(s=>s!==status).map(s=><Button small key={s} disabled={busy} onPress={()=>load({id,isbn,status:s})}>{s==="open"?"Reopen":s==="resolved"?"Mark resolved":"Dismiss"}</Button>)}
  </View>)}
  {!!page?.cursor&&<Button small disabled={busy} onPress={()=>load({cursor:page.cursor})}>Older feedback</Button>}
 </Card>;
}

export function ProviderControl(){
 const {account,t}=useApp(),lock=useRef(false);
 const [searchStats,setSearchStats]=useState(null);
 const [route,changeRoute]=useState(null),[usage,stats]=useState(null),[displayDraft,setDisplayDraft]=useState(null);
 const [report,show]=useState(null),[history,log]=useState([]),[notice,note]=useState("");
 const [saved,store]=useState(null),[draft,set]=useState(null),[busy,wait]=useState(false),[error,fail]=useState(""),[epoch,retry]=useState(0),[confirm,ask]=useState(false);
 useEffect(()=>{
  const ctl=new AbortController();store(null);setDisplayDraft(null);changeRoute(null);stats(null);set(null);fail("");show(null);log([]);note("");ask(false);
  if(!isBetaOwner(account))return;
  adminRequest(account,"betaAdministration",{action:"getBookProviders"},ctl.signal).then(checked).then(v=>{
   if(!ctl.signal.aborted){store(v);set(v.flags);setDisplayDraft(v[displayKey]??null);changeRoute(v.routing||null)}
  }).catch(()=>{if(!ctl.signal.aborted)fail("Unable to load provider settings.")});
  return ()=>ctl.abort();
 },[account,epoch]);
 if(!isBetaOwner(account))return null;
 async function inspect(action){
  if(lock.current)return;
  lock.current=true;wait(true);note("");
  try{
   const result=await adminRequest(account,"betaAdministration",{action,...(action==="getBookProviders"?{usage:true}:{})});
   if(action==="getBookProviders"){if(!result.usage)throw Error();stats(result.usage);setSearchStats(result.searchStats||null);return}
   if(action==="providerImpact")show(result);
   else{log(result.history);if(!result.history.length)note("No recorded changes yet.")}
  }catch{note("Report unavailable. No settings changed.")}
  finally{lock.current=false;wait(false)}
 }
 async function apply(){
  if(lock.current)return;
  lock.current=true;ask(false);wait(true);
  try{
   const next=checked(await adminRequest(account,"betaAdministration",{action:"setBookProviders",revision:saved.revision,flags:draft,...(route?{routing:route}:{}),...(displayChanged?{[displayKey]:displayDraft}:{})}));
   store(next);changeRoute(next.routing||null);set(next.flags);setDisplayDraft(next[displayKey]??null);log([]);note("Saved revision "+next.revision);
  }catch{fail("Change unconfirmed. Refresh before making further edits.")}
  finally{lock.current=false;wait(false)}
 }
 const routeChanged=!!route&&JSON.stringify(route)!==JSON.stringify(saved?.routing);
 const displaySupported=typeof saved?.[displayKey]==="boolean";
 const displayChanged=displaySupported&&typeof displayDraft==="boolean"&&displayDraft!==saved[displayKey];
 const changed=draft&&keys.filter(k=>draft[k]!==saved.flags[k]).concat(routeChanged?["routing"]:[],displayChanged?[displayKey]:[]);
 const mode=f=>f.external?"External services enabled":f.catalog?"TTC catalog only":"Manual entry only";
 return <Body compact>
  <MissingISBNs key={account.uid} account={account}/>
  <Card title="Book Data & Providers" compact>
   {!!error&&<Label color={t.negative}>{error}</Label>}
   {saved?<Label bold>Saved · {mode(saved.flags)} · Revision {saved.revision}</Label>:!error&&<ActivityIndicator/>}
   <Label>Compatible apps refresh settings on demand. Older versions can still contact providers. Personal libraries and Google sign-in are unaffected.</Label>
   <Button small disabled={busy} onPress={()=>retry(n=>n+1)}>Refresh</Button>
   {draft&&<>
    <Button disabled={busy} onPress={()=>set({...draft,external:false,catalog:true})}>TTC catalog only</Button>
    <Button disabled={busy} onPress={()=>set({...draft,external:false,catalog:false})}>Manual entry only</Button>
    <Label>Turning off imports pauses external metadata searches to prevent new imports. Enrichment controls automatic edition completion, recommendations and catalog verification lookups. Google Books, Open Library and publisher covers start paused. Open ISBN sources supply book details only. Bowker is unconfigured.</Label>
   </>}
  </Card>
  {draft&&<Card title="Provider compliance" compact>
   <Label bold>{held.every(k=>!saved.flags[k])?"Saved · All five lookups paused":"Saved · Review active sources"}</Label>
   <Label>Pause Google Books and Open Library details and artwork, plus publisher covers. No records are removed. Restore individual services below when permitted.</Label>
   {displaySupported&&<Label>Saved direct Open Library covers · {saved[displayKey]?"on":"off"}</Label>}
   <Button disabled={busy} onPress={()=>{set({...draft,...Object.fromEntries(held.map(k=>[k,false]))});if(displaySupported)setDisplayDraft(false)}}>{displaySupported?"Pause held sources and direct covers":"Pause all five"}</Button>
   <Label>Count source labels and cover links in up to 200 shared editions and 200 cloud books. Counts can overlap. Missing labels, local books and embedded images limit detection. Checking costs database reads.</Label>
   <Button disabled={busy} onPress={()=>inspect("providerImpact")}>Preview affected records</Button>
   {report&&<>
    {["catalog","library"].map(k=>{const r=report[k];return <Label key={k}>{k==="catalog"?"Catalog":"Cloud books"} · {r.checked} checked{r.partial?" (partial)":""} · Google {r.google} · Open Library {r.open} · Publisher {r.publisher} · No recognized label {r.unknown}</Label>})}
    <Label>Cloud accounts with a match in this sample · {report.users}</Label>
   </>}
   <Button disabled={busy} onPress={()=>inspect("providerHistory")}>Last 10 changes</Button>
   {!!notice&&<Label>{notice}</Label>}
   {history.map(h=><View key={h.revision}>{h.routing&&JSON.stringify(h.routing)!==JSON.stringify(h.beforeRouting)&&<Label>ISBN routing changed</Label>}<Label>Revision {h.revision} · {h.at?new Date(h.at).toLocaleString():"Time unavailable"}</Label>
    {groups.flatMap(([title,labels])=>Object.entries(labels).filter(([k])=>h.before[k]!==h.flags[k]).map(([k,label])=><Label key={k}>{title} · {label} {h.flags[k]?"on":"off"}</Label>))}
    {displaySupported&&h.beforeOpenLibraryCoverDisplay!==h.openLibraryCoverDisplay&&<Label>Direct Open Library covers {h.openLibraryCoverDisplay?"on":"off"}</Label>}
    <Button disabled={busy} onPress={()=>{set(checked({revision:h.revision,flags:h.before}).flags);changeRoute(h.beforeRouting||saved.routing||null);if(displaySupported)setDisplayDraft(h.beforeOpenLibraryCoverDisplay===true)}}>Preview rollback of revision {h.revision}</Button>
   </View>)}
  </Card>}
  {draft&&route&&<ProviderStats value={searchStats}/>}
  {draft&&route&&<Routing value={route} flags={draft} update={changeRoute} usage={usage} busy={busy} refresh={()=>inspect("getBookProviders")}/>}
  {draft&&groups.map(([title,labels],i)=><Card key={title} title={title} compact>
   {Object.entries(labels).map(([key,label])=>{
    const paused=i===0?!["external","catalog"].includes(key)&&!draft.external:!draft.external||!(i===1?draft.imports:draft.covers);
    return <View key={key} style={row}><Label style={fill}>{label}{paused?" · paused":""}</Label>
     <Rocker on={draft[key]} disabled={busy} label={title+" "+label} set={v=>set(d=>({...d,[key]:v}))}/></View>
   })}
   {i===2&&displaySupported&&<><View style={row}><Label style={fill}>Open Library · Direct covers{!draft.external||!draft.covers?" · paused":""}</Label><Rocker label="Open Library direct covers" on={displayDraft===true} disabled={busy} set={setDisplayDraft}/></View><Label>Large source-hosted images with a link back. Separate from legacy cover imports.</Label></>}
  </Card>)}
  {draft&&<Card title={mode(draft)} compact>
   <Label>{changed.length?changed.length+" unsaved changes":"No pending changes"}</Label>
   <View style={row}><Button disabled={busy||!changed.length} onPress={()=>{set(saved.flags);setDisplayDraft(saved[displayKey]??null);changeRoute(saved.routing||null)}}>Cancel</Button>
   <Button disabled={busy||!!error||!changed.length} onPress={()=>ask(true)}>{busy?"Applying…":"Apply"}</Button></View>
  </Card>}
  {confirm&&draft&&<Popup title="Apply provider settings?" close={()=>ask(false)} actions={<><Button onPress={()=>ask(false)}>Cancel</Button><Button onPress={apply}>Confirm</Button></>}>
   {displayChanged&&<Label>Direct Open Library cover display {displayDraft?"on":"off"}</Label>}
   {routeChanged&&<Label>Update ISBN limits and permissions · {route.order.map(k=>names[k]).join(" → ")} · API ceiling ${route.freeOnly?0:route.budget}</Label>}
   <Label>{mode(draft)}. Changes apply to all supported readers and are recorded in the audit history.</Label>
   {groups.flatMap(([title,labels])=>Object.entries(labels).filter(([key])=>changed.includes(key)).map(([key,label])=><Label key={key}>{title} · {label} {draft[key]?"on":"off"}</Label>))}
  </Popup>}
 </Body>
}
