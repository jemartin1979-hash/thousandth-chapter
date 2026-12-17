import {ScanSearchField} from "./ui";
import {AppearanceLayout} from "./AppearanceLayout";
import {ScoreRing,IssueCount} from "./HealthIndicators";
import {MembershipBadge,membershipStyle} from "./MembershipBadge";
import {SignInMethodIcon} from "./SignInMethodIcon";
import {Rocker} from "./Preferences";
import {recoverArt,applyArt} from "./catalogArt";
import {cleanISBN,validISBN,normISBN} from "../port/core";
import {lookupPage} from "./search";
import {priorEstimate,Offer} from "./Valuation";
import {Band} from "./ui";
import {Popup,PopupChoice} from "./Popup";
import {ApplicationUpdates} from "./ApplicationUpdates";
import {Modal,ScrollView} from "react-native";
import {useBackOverlay} from "./ui";
import {HealthSections,healthSections} from "./HealthSections";
import { FreeHealth } from "./Limited";
import { Compare } from "./Compare";
import { health, healthPage } from "./health";
import { Groups } from "./Groups";
import { FreeOffer } from "./UpgradeScreen";
import { cleanProfile } from "./Onboarding";
import { insuranceDocuments, insuranceFilteredBooks } from "./records";
import { connectedMethods, planName } from "./plans";
import { catalogLanguage } from "./ranking";
import { Select } from "./Books";
import { Avatar } from "./Avatar";
import { Admin,adminSections } from "./Admin";
import { isBetaOwner } from "./owner";
import { exportInsurance, exportPDF } from "./Collection";
import { Transfer } from "./Transfer";
import { Connections, Feedback, Alerts } from "./Connected";
import React, { useState, useMemo, useEffect } from "react";
import { View, Alert, Pressable } from "react-native";
import { About } from "./About";
import {
  useApp,
  Label,
  Field,
  Toggle,
  Card,
  Button,
  Choices,
  Body,
  row,
  wrap,
  fill,
  BookRow, Cover,
} from "./ui";
import * as R from "./rules";
import { valuation } from "./model";
import { Guide } from "./Guide";
function Profile({children}) {
  const [photoBusy, lock] = useState(false);
  const { data, saveSettings,save:rawSave, guard, busy,t } = useApp(),
    s = data.settings,save=saveSettings||rawSave;
  const [draft, set] = useState(s);
  React.useEffect(() => set(s), [s]);
  const patch = (x) => set((old) => ({ ...old, ...x }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(s);
  guard.current = dirty ? "dirty" : null;
  const profile = draft.userProfile || {};
  const inputStyle={color:t.ink,borderWidth:1,borderColor:t.border,borderRadius:8,backgroundColor:t.card,minHeight:37,paddingHorizontal:8,fontSize:14};
  return (
    <Body
      actions={
        <Button
          tone="save"
          disabled={busy || photoBusy || !dirty}
          onPress={() =>
            save((d) => {
              const libraryName = String(draft.libraryName || "").trim();
              if (!libraryName || libraryName.length > 100)
                throw Error("Choose a library name up to 100 characters.");
              d.settings = {
                ...draft,
                libraryName,
                ...cleanProfile(draft.userProfile, "en"),
              };
            })
          }
        >
          Save
        </Button>
      }
    >
      <Card gap={5}><Label bold>My Profile</Label>
        <Avatar
          profile={profile}
          lock={lock}
          change={(photo) =>
            set((old) => ({
              ...old,
              userProfile: { ...old.userProfile, photo },
            }))
          }
        />
        <View style={row}>
          {["firstName", "lastName"].map((k, i) => (
            <View key={k} style={fill}>
              <Field
                title={i ? "Last Name" : "First Name"} style={inputStyle}
                value={profile[k]}
                set={(v) => patch({ userProfile: { ...profile, [k]: v } })}
              />
            </View>
          ))}
        </View>
        <Field
          title="Library Name" style={inputStyle}
          value={draft.libraryName}
          set={(libraryName) => patch({ libraryName })}
        />
        <View style={{...row,paddingVertical:5,borderTopWidth:1,borderColor:t.line}}><Label style={{...fill,fontSize:14}}>Book Recommendation Language</Label><Label bold style={{fontSize:13}}>English</Label></View>
      </Card>
      {children}
    </Body>
  );
}
function CoverAudit({field,review}){
 const {t,data,save,busy,account}=useApp();
 const [running,setRunning]=useState(false),[status,setStatus]=useState(null);
 const active=React.useRef(null),live=React.useRef(true),attempted=React.useRef(new Set());
 React.useEffect(()=>{live.current=true;return()=>{live.current=false;active.current?.abort()}},[]);
 const missing=field?.missing||[],eligible=missing.filter(b=>!b.noISBN&&validISBN(cleanISBN(b.isbn||"")));
 const done=(field?.total||0)-missing.length;
 async function scan(){
   if(running||busy||!eligible.length)return;
   const rest=eligible.filter(b=>!attempted.current.has(b.id));
   if(!rest.length)attempted.current.clear();
   const queue=rest.length?rest:eligible;
   const ctl=new AbortController();active.current=ctl;setRunning(true);
   const found=[];let checked=0;
   try{
    for(const b of queue){
     if(ctl.signal.aborted)break;
     setStatus({checked,total:queue.length,found:found.length});
     let choice=await recoverArt(b,ctl.signal).catch(()=>null);
     if(!choice&&!ctl.signal.aborted){
      const page=await lookupPage(account,b.isbn,"isbn","",{signal:ctl.signal,timeout:6000}).catch(()=>null);
      const match=page?.rows.find(r=>validISBN(cleanISBN(r.isbn||""))&&normISBN(r.isbn)===normISBN(b.isbn));
      if(match&&!ctl.signal.aborted)choice=await recoverArt(match,ctl.signal).catch(()=>null);
     }
     if(ctl.signal.aborted)break;
     attempted.current.add(b.id);checked++;
     if(choice)found.push({b,choice});
    }
    if(live.current&&found.length){const ok=await save(d=>{
     for(const {b,choice} of found){
      const i=d.books.findIndex(x=>x.id===b.id);
      if(i>=0)d.books[i]=applyArt(d.books[i],b,choice);
     }
    });if(!ok){for(const {b} of found)attempted.current.delete(b.id);found.length=0;}}
   } finally {if(live.current){setStatus({checked,total:queue.length,found:found.length,stopped:ctl.signal.aborted});setRunning(false)}active.current=null;}
 }
 return <Card gap={5}>
  <View style={row}><Label bold style={{...fill,fontSize:18}}>Book Covers</Label><Label bold color={missing.length?t.ink:t.positive}>{missing.length?"":"✓ "}{done} of {field?.total||0}</Label></View>
  <View style={{height:6,borderRadius:4,backgroundColor:t.line}}><View style={{height:6,borderRadius:4,width:(field?.total?100*done/field.total:0)+"%",backgroundColor:t.positive}}/></View>
  {!missing.length?<Label style={{fontSize:12}}>All book covers present.</Label>:<>
   <Pressable style={row} onPress={review}><Label style={fill}>Missing Covers</Label><Label bold>{missing.length} ›</Label></Pressable>
   <View style={row}><Label style={{...fill,fontSize:12}}>Eligible for ISBN Lookup</Label><Label bold>{eligible.length}</Label></View>
   <View style={row}><Label style={{...fill,fontSize:12}}>Require Manual Cover</Label><Label bold>{missing.length-eligible.length}</Label></View>
   {status&&<Label style={{fontSize:12}}>{status.stopped?"Paused · ":""}{status.checked}/{status.total} checked · {status.found} covers found</Label>}
   <Button small tone="soft" disabled={!running&&(busy||!eligible.length)} onPress={running?()=>active.current?.abort():scan}>{running?"Cancel Scan":status?.stopped?"Continue Scan":"Scan Missing Covers"}</Button>
  </>}
 </Card>
}
function Health() {
 const {t,data,open,route,remember,save,busy}=useApp();
 const {healthField="",healthScore=false}=route;
 const healthHide=data.settings.healthIssuesOnly===true;
 const {groups,fields,core,total,missing,score}=useMemo(()=>health(data),[data]);
 const consolidated=[...new Map(fields.filter(f=>["cover","isbn","author","genre","format"].includes(f.k)).flatMap(f=>f.missing).map(b=>[b.id,b])).values()];
 const selected=healthField==="review"?{l:"Books Needing Review",missing:consolidated}:fields.find(f=>f.k===healthField);
 const {rows,current,pages}=selected?healthPage(selected,route.healthPage):{};
 const close=()=>remember({healthField:"",healthPage:0});
 const issue=(key)=>remember({healthField:key,healthPage:0});

 const pager=pages>1&&<View style={{...row,justifyContent:"space-between"}}><Button small tone="soft" disabled={!current} onPress={()=>remember({healthPage:current-1})}>‹</Button><Label>Page {current+1} of {pages}</Label><Button small tone="soft" disabled={current+1===pages} onPress={()=>remember({healthPage:current+1})}>›</Button></View>;
 return <>
  <CoverAudit field={fields.find(f=>f.k==="cover")} review={()=>issue("cover")}/>
  <Card gap={5}>
   <View style={row}><Label bold style={{...fill,fontSize:18}}>Collection Score</Label><Pressable accessibilityRole="button" accessibilityLabel="Fields Included In Your Score" hitSlop={8} onPress={()=>remember({healthScore:true})}><Label bold color={t.ink}>ⓘ</Label></Pressable></View>
   <View style={{...row,gap:9}}>
    <ScoreRing score={score} available={!!total}/>
    <View style={{...fill,gap:2}}>
      <Label bold style={{fontSize:13}}>{data.books.length} Books Reviewed</Label>
      <Label style={{fontSize:12}}>{total-missing} / {total} Applicable Core Fields</Label>
      <Label color={missing?t.negative:t.positive} style={{fontSize:12,fontStyle:missing?"italic":"normal"}}>{missing} Missing or Invalid</Label>
      <View style={{...row,gap:3}}><Label style={{...fill,fontSize:12}}>Show Issues Only</Label><Rocker label="Show Issues Only" on={healthHide} disabled={busy} set={healthHide=>save(d=>{d.settings.healthIssuesOnly=healthHide})}/></View>
    </View>
   </View>
   <Button small tone="soft" onPress={()=>open("View Book Metadata")}>View Book Metadata</Button>
  </Card>
  {healthScore&&<Popup title="Fields Included In Your Score" close={()=>remember({healthScore:false})}><Label style={{fontSize:13}}>The score measures applicable core fields. Format determines which identifiers and details apply.</Label>{core.map(f=><View style={row} key={f.k}><Label style={fill}>{f.l}</Label><Label bold>{f.total?(f.total-f.missing.length)+" / "+f.total:"N/A"}</Label></View>)}<Label style={{fontSize:12}}>For audiobooks and Kindle eBooks, use an applicable ISBN or 10-character ASIN. Select a format to determine which details are required.</Label></Popup>}
  {selected&&<Modal visible transparent onRequestClose={close}><View style={{flex:1,backgroundColor:"#23193566",padding:10,justifyContent:"center"}}><ScrollView style={{maxHeight:"75%",flexGrow:0}}><Card gap={4} title={selected.l+" · "+selected.missing.length+" Books"}><Button small tone="soft" onPress={close}>Close List</Button>{pager}{!rows.length&&<Label>No matching records need attention.</Label>}{rows.map(b=><BookRow small compact key={b.id} book={b} action={()=>{close();open("Edit Book",{id:b.id})}}/>)}{rows.length>10&&pager}</Card></ScrollView></View></Modal>}
  <Card gap={3}>
   <View style={row}><Label bold style={{...fill,fontSize:18}}>Field Review</Label><Button small tone="soft" onPress={()=>issue("review")}>Review Books ({consolidated.length})</Button></View>
   <View style={{...row,paddingVertical:2}}><Label bold style={fill}>Field</Label><Label bold style={{width:66,fontSize:11,textAlign:"center"}}>Applicable</Label><Label bold style={{width:68,fontSize:11,textAlign:"center"}}>Missing</Label></View>
   {groups.map(g=>{
    const visible=g.fields.filter(f=>(f.total||f.undetermined)&&(!healthHide||f.missing.length));
    if(!visible.length)return null;
    return <View key={g.title} style={{gap:1}}>
     <View style={{backgroundColor:t.line,borderRadius:5,paddingVertical:4,paddingHorizontal:4}}><Label bold style={{fontSize:12,textAlign:"center"}}>{g.title==="Core Bibliographic Details"?"Core Details":g.title}</Label></View>
     {visible.map(f=>{const n=f.missing.length,required=!f.optional;return <Pressable key={f.k} disabled={!n} accessibilityRole="button" accessibilityLabel={f.l+" · "+n+" "+f.issue} onPress={()=>issue(f.k)} style={{...row,minHeight:27,paddingVertical:2,paddingHorizontal:2,backgroundColor:n?(required?"#be35452a":"#e6a33b25"):"transparent",borderBottomWidth:1,borderColor:t.line}}>
       <View style={fill}><Label style={{fontSize:12}}>{f.l}</Label>{!!f.undetermined&&<Label style={{fontSize:10}}>{f.undetermined} undetermined</Label>}{n>0&&f.issue!=="missing"&&<Label style={{fontSize:10}}>{f.issue}</Label>}</View>
       <Label style={{width:66,textAlign:"center",fontSize:12}}>{f.total}</Label>
       <View style={{...row,width:68,justifyContent:"flex-end",gap:2}}><View style={{width:48,alignItems:"stretch"}}><IssueCount count={n} required={required}/></View><View style={{width:16,alignItems:"center"}}>{!!n&&<Label bold>›</Label>}</View></View>
      </Pressable>})}
    </View>
   })}
  </Card>
 </>
}
function Insurance() {
 const {data,open,route,remember,t}=useApp(),{copies,totals}=valuation(data.books);
 const [working,wait]=useState(false),[dialog,show]=useState("");
 const live=React.useRef(true);
 React.useEffect(()=>{live.current=true;return()=>{live.current=false}},[]);
 const query=route.insuranceQuery||"",scope=route.insuranceScope||"missing";
 const matches=insuranceFilteredBooks(copies,query,scope),missing=copies.length-totals.replacementValue.count;
 const pages=Math.max(1,Math.ceil(matches.length/25)),page=Math.min(pages,route.insurancePage||1);
 const missingQuotes=copies.filter(b=>!R.known(b.replacementValue)).slice(0,5);
 const value=totals.replacementValue,percent=copies.length?Math.floor(100*value.count/copies.length):0;
 const money=n=>Number(n).toLocaleString("en-US",{style:"currency",currency:"USD"});
 const valued=copies.filter(b=>R.known(b.replacementValue));
 const options=[{id:"missing",name:"Missing Replacement Values"},{id:"all",name:"All Owned Physical Books"},{id:"collectible",name:"Signed And Collectible Copies"},{id:"documents",name:"Books With Supporting Records"}];
 async function download(kind){
  show("");if(data.books.some(b=>b.demo&&R.canValueCopy(b)))return Alert.alert("Remove sample books before generating an insurance inventory.");
  wait(kind);try{if(kind==="PDF")await exportPDF(copies,data.settings.libraryName,()=>live.current);else await exportInsurance(kind==="Missing CSV"?copies.filter(b=>!R.known(b.replacementValue)):copies)}finally{if(live.current)wait(false)}
 }
 return <>
  <Card gap={5}>
   <View style={row}><Label bold style={fill}>Library Valuation</Label><Button small tone="soft" disabled={!!working||!copies.length} onPress={()=>show("export")}>{working?"Preparing…":"Export ⌄"}</Button></View>
   <View style={{...row,alignItems:"flex-end"}}><Label bold style={{...fill,fontSize:27}}>{money(value.total)}</Label><Label color={t.ink} style={{fontSize:12}}>Replacement Estimate</Label></View>
   <View style={{height:6,backgroundColor:t.line,borderRadius:4,overflow:"hidden"}}><View style={{height:6,width:percent+"%",backgroundColor:t.positive}}/></View>
   <View style={row}><Label style={{...fill,fontSize:12}}>{value.count} of {copies.length} Physical Books Valued</Label><Label color={missing?t.negative:t.positive} style={{fontSize:12,fontStyle:missing?"italic":"normal"}}>{missing} Missing</Label></View>
   <View style={{...row,gap:4,borderTopWidth:1,borderColor:t.line,paddingTop:5}}>
    {[["Original Retail",money(totals.retailValue.total)],["Market Value",money(totals.marketValue.total)],["Average Estimate",value.count?money(value.total/value.count):"—"]].map(([label,n])=><View key={label} style={{flex:1,alignItems:"center",gap:2}}><Label bold style={{fontSize:15,textAlign:"center"}}>{n}</Label><Label style={{fontSize:11,textAlign:"center"}}>{label}</Label></View>)}
   </View>
   <View style={{...row,gap:4}}><Label style={{...fill,fontSize:12}}>Signed Copies</Label><Label bold style={{fontSize:12}}>{money(valued.filter(b=>b.signed).reduce((n,b)=>n+Number(b.replacementValue),0))}</Label></View>
   {<View style={row}><Label style={{...fill,fontSize:12}}>Purchase Total</Label><Label bold style={{fontSize:12}}>{money(copies.reduce((n,b)=>n+(Number.isFinite(Number(b.price))?Number(b.price):0),0))}</Label></View>}
   <Label style={{fontSize:11}}>Estimates include shipping when available, exclude missing values, and are not appraisals. Coverage depends on your policy.</Label>
  </Card>
  <Card gap={5}>
   <View style={row}><Label bold style={fill}>Review Inventory</Label>{!!missingQuotes.length&&<Button small tone="soft" onPress={()=>show("quotes")}>Review Estimates</Button>}</View>
   <ScanSearchField title="Search by Title, Author or ISBN" value={query} set={v=>remember({insuranceQuery:v,insurancePage:1})} placeholder="Title, author or ISBN" style={{color:t.ink,borderWidth:1,borderColor:t.border,borderRadius:8,minHeight:36,paddingHorizontal:9,fontSize:14}}/>
   <Pressable accessibilityRole="button" accessibilityLabel="Inventory filter" onPress={()=>show("filter")} style={{...row,paddingHorizontal:8,minHeight:36,borderRadius:7,backgroundColor:t.line}}><Label bold style={{...fill,fontSize:13}}>{options.find(x=>x.id===scope)?.name}</Label><Label bold>⌄</Label></Pressable>
   <View style={{...row,justifyContent:"space-between"}}><Label style={{...fill,fontSize:12}}>{matches.length} Books · Page {page} Of {pages}</Label><Button small tone="soft" accessibilityLabel="Previous" disabled={page<=1} onPress={()=>remember({insurancePage:page-1})}>‹</Button><Button small tone="soft" accessibilityLabel="Next" disabled={page>=pages} onPress={()=>remember({insurancePage:page+1})}>›</Button></View>
   {!matches.length&&<Label>No books match this view.</Label>}
   {matches.slice((page-1)*25,page*25).map(b=>{const count=insuranceDocuments(b).length,edit=()=>open("Edit Book",{id:b.id,insurance:true}),known=R.known(b.replacementValue);return <View key={b.id} style={{...row,gap:7,paddingVertical:5,borderTopWidth:1,borderColor:t.line}}>
    <Pressable accessibilityRole="button" onPress={edit} style={{...row,...fill,gap:7}}><Cover book={b} width={39}/><View style={fill}><Label bold numberOfLines={2} style={{fontSize:14}}>{b.title}</Label><Label numberOfLines={1} style={{fontSize:12}}>{b.author||"Unknown author"}</Label></View></Pressable>
    <View style={{alignItems:"flex-end",gap:3}}><Button small tone="soft" onPress={edit}>{known?money(b.replacementValue):"Add Estimate"}</Button><Label style={{fontSize:11}}>{count+" Supporting Record"+(count===1?"":"s")}</Label></View>
   </View>})}
  </Card>
  {dialog==="export"&&<Popup title="Export Insurance Inventory" close={()=>show("")}>{[["PDF","Printable PDF"],["CSV","Spreadsheet (CSV)"],["Missing CSV","Export Missing Estimates"]].map(([k,label])=><Button key={k} small tone="soft" onPress={()=>download(k)}>{label}</Button>)}</Popup>}
  {dialog==="filter"&&<PopupChoice label="Inventory Filter" options={options} value={scope} choose={v=>remember({insuranceScope:v,insurancePage:1})} close={()=>show("")}/>}
  {dialog==="quotes"&&<Popup title="Replacement Estimates" close={()=>show("")}>
   {missingQuotes.map(b=>{const quote=priorEstimate(b,data.books);return <View key={b.id} style={{gap:4,paddingVertical:4,borderBottomWidth:1,borderColor:t.line}}><View style={row}><Label bold style={fill}>{b.title}</Label>{quote&&<Label bold>{money(quote.totalCents/100)}</Label>}</View>{quote?<Offer quote={quote}/>:<Label style={{fontSize:12}}>No saved matching estimate.</Label>}<Button small tone="soft" onPress={()=>{show("");open("Edit Book",{id:b.id,insurance:true})}}>Review / Enter Estimate</Button></View>})}
   <Label style={{fontSize:12}}>Live pricing unavailable. Saved estimates may have changed.</Label>
  </Popup>}
 </>
}
export function Organization() {
  const { data, open, route } = useApp(),
    kind = route.kind,
    books = data.books,
    sets = R.seriesState(data.settings);
  if (kind === "health")
    return (
      <Body>
        <FreeHealth />
      </Body>
    );
  if (["collections", "shelves"].includes(kind)) return <Groups />;
  return (
    <Body>
      {sets
        .filter(
          (s) => R.setProgress(s, books).complete === (kind === "completeSets"),
        )
        .map((s) => (
          <Card title={s.name} key={s.id}>
            <Button onPress={() => open(R.setKind(s)==="box"?"Edit Boxed Set":"Series / Boxed Set", { id: s.id })}>
              Edit
            </Button>
            {s.members.map((x, i) => {
              const b = books.find((b) => b.id === x.bookId);
              if (kind === "missingSetBooks" && b && R.ownsCopy(b)) return null;
              return b ? (
                <BookRow key={i} small book={b} />
              ) : (
                <Button
                  key={i}
                  onPress={() =>
                    open("New Book", {
                      memberLink: {
                        setId: s.id,
                        index: i,
                        title: x.title,
                        memberId: x.id,
                      },
                      seed: {
                        title: x.title,
                        author: x.author,
                        isbn: x.isbn,
                      },
                    })
                  }
                >
                  {x.title} · Add
                </Button>
              );
            })}
          </Card>
        ))}
    </Body>
  );
}
export const DEFAULT_MANAGE_SECTION="menu";
const menuGroups=[
 ["Account", [["profile","Profile & Membership","Profile, linked accounts and subscription"]]],
 ["Personalization", [["appearance","Appearance & Layout","Themes, home layout and ranked charts"],["account","Notifications","Manage notification preferences"]]],
 ["Library Management", [["catalog","Catalog Health","Review missing fields and book covers"],["duplicates","Duplicates","Review potential duplicate book records"],["insights","Collection Insights","Collection statistics and breakdowns"],["organization","Library Organization","Series, bookshelves and collections"],["insurance","Insurance Center","Valuation and supporting records"],["sharing","Sharing & Invitations","Connected libraries and access"]]],
 ["Data & Maintenance", [["backup","Backup & Data","Export, backup and restore"],["drafts","Offline Drafts","Review saved changes"]]],
 ["Help & Information", [["feedback","Feedback & Support","Get help or send feedback"],["about","About","Our Story, version, help and legal links"]]]
];
function MenuRow({label,description,press,first=false,accessory}){
 const {t}=useApp();
 return <Pressable testID="manage-menu-row" accessibilityRole="button" accessibilityLabel={label} onPress={press} style={({pressed})=>({...row,minHeight:48,paddingVertical:6,borderTopWidth:first?0:1,borderColor:t.line,opacity:pressed?.65:1})}>
  <View style={{...fill,gap:1}}><Label bold style={{fontSize:15}}>{label}</Label>{description&&<Label style={{fontSize:12}}>{description}</Label>}</View>{accessory&&<View testID="manage-membership-accessory" style={{flexShrink:0,width:56,marginRight:7,alignItems:"center",justifyContent:"center"}}>{accessory}</View>}<View testID="manage-row-chevron" style={{width:16,flexShrink:0,alignItems:"center",justifyContent:"center"}}><Label bold color={t.accentInk} style={{fontSize:21}}>›</Label></View>
 </Pressable>
}
export function Manage(){
 const {route,account,logout,plan,open,back,t,data,stackDepth}=useApp();
 const section=route.section||"menu",owner=isBetaOwner(account);
 const go=(section,params={})=>open("Manage",{section,...params,manageChild:true});
 const health=name=>go("health",{healthSection:name});
 const active=healthSections.includes(route.healthSection)?route.healthSection:healthSections[0];
 const adminActive=adminSections.includes(route.adminSection)?route.adminSection:null;
 const title=section==="health"?active:section==="beta"?adminActive||"Admin Panel":section==="guide"?"Icons & Badges":section==="story"?"Our Story":menuGroups.flatMap(g=>g[1]).find(r=>r[0]===section)?.[1]||"Manage";
 const tier=plan.betaTester||plan.store==="ttc-beta"||plan.plan==="lifetime"?"lifetime":plan.tier==="free"?"free":plan.plan||"premium";
 if(section==="menu")return <Body>
  <Card gap={0} paddingVertical={5}><MenuRow first label={data.settings.userProfile?.firstName||account?.displayName||"My Profile"} description={planName(plan)} press={()=>go("profile")} accessory={<MembershipBadge tier={tier} name={planName(plan).split(" · ")[0]}/>}/></Card>
  {menuGroups.map(([label,items])=><View key={label} style={{gap:3}}>
   <Label bold color={t.accentInk} style={{fontSize:12,marginHorizontal:4,textTransform:"uppercase"}}>{label}</Label>
   <Card gap={0} paddingVertical={5}>{items.map(([key,name,description],i)=><MenuRow key={key} first={!i} label={name} description={description} press={()=>go(key)}/>)}
    {label==="Data & Maintenance"&&<ApplicationUpdates direct/>}
   </Card>
  </View>)}
  {owner&&<Card gap={0} paddingVertical={5}><MenuRow first label="Admin Panel" press={()=>go("beta")}/></Card>}
 </Body>;
 if(section==="beta"&&!owner)return <Body><Label>Owner access required.</Label><Button onPress={()=>back()}>Back</Button></Body>;
 const list=(entries)=><Body><Card gap={0} paddingVertical={5}>{entries.map(([name,action],i)=><MenuRow key={name} first={!i} label={name} press={action}/>)}</Card></Body>;
 return <View style={fill}>
 <View style={{...row,paddingHorizontal:10,minHeight:43}}>
  {stackDepth>1&&<Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={()=>back()} style={{padding:5}}><Label bold>‹ Back</Label></Pressable>}
  <Label big style={fill}>{title}</Label>
 </View>
 {section==="catalog"?<HealthSections section={healthSections[0]} Audit={Health} Insurance={Insurance}/>:
  section==="duplicates"?<HealthSections section="Duplicates" Audit={Health} Insurance={Insurance}/>:
  section==="organization"?list([["Series & Boxed Sets",()=>health("Series")],["Bookshelves",()=>health("Bookshelves")],["Custom Collections",()=>open("Organization",{kind:"collections"})]]):
  section==="insights"?<HealthSections section="Insights" Audit={Health} Insurance={Insurance}/>:
  section==="drafts"?<HealthSections section="Offline Drafts" Audit={Health} Insurance={Insurance}/>:
  section==="health"?<HealthSections section={active} Audit={Health} Insurance={Insurance}/>:
  section==="beta"?(adminActive?<Admin key={adminActive} section={adminActive}/>:list(adminSections.map(name=>[name,()=>go("beta",{adminSection:name})]))):
  section==="profile"?<Profile><Card gap={4}><AccountPanel account={account} plan={plan} logout={logout}/>{Number.isSafeInteger(plan.paidThroughMs)&&<Label>Paid through {new Date(plan.paidThroughMs).toLocaleDateString()}</Label>}{!!plan.graceStore&&<Label>Review payment details in {plan.graceStore==="app-store"?"the App Store":"Google Play"}.</Label>}</Card></Profile>:
  section==="appearance"?<AppearanceLayout/>:section==="sharing"?<Connections/>:section==="feedback"?<Feedback/>:section==="account"?<Alerts/>:
  section==="about"||section==="story"?<About showStory={section==="story"}/>:section==="backup"?<Transfer/>:<Body>{section==="insurance"?<Insurance/>:section==="guide"?<Guide/>:<Label>Section unavailable.</Label>}</Body>}
 </View>
}

function AccountPanel({account,plan,logout}){
 const {t}=useApp(), linked=connectedMethods(account);
 const [details,showDetails]=useState(false),[signout,setSignout]=useState(false),[signoutBusy,setSignoutBusy]=useState(false),[signoutError,setSignoutError]=useState("");
 const signingOut=React.useRef(false);
 async function confirmSignout(){
  if(signingOut.current)return;
  signingOut.current=true;setSignoutBusy(true);setSignoutError("");
  try{await logout();setSignout(false);}catch{setSignoutError("Unable to sign out. Please try again.");}
  finally{signingOut.current=false;setSignoutBusy(false);}
 }
 const name=planName(plan).split(" · ")[0];
 const tier=plan.betaTester||plan.store==="ttc-beta"||plan.plan==="lifetime"?"lifetime":plan.tier==="free"?"free":plan.plan||"premium";
 const premium=tier!=="free", badge=membershipStyle(tier).badge;

 const features=premium?["Unlimited book storage and ISBN scans","Cloud sync and multi-device access","Connected libraries and borrowing & lending","Reading streaks, collection health and insights","Insurance Center, advanced filters, backup and export"]:["Local book collection","20 initial book slots","5 saved ISBN scans","Basic search and organization"];
 function action(label,color,onPress,provider){
   return <Pressable accessibilityRole="button" accessibilityLabel={provider?label+" "+provider:label}
    style={{width:92,height:26,alignItems:"center",justifyContent:"center",backgroundColor:color,borderRadius:13}}
    onPress={onPress}><Label bold color="#fff" style={{fontSize:14}}>{label}</Label></Pressable>
 }
 return <>
 <View style={{...row,paddingVertical:2}}>
 <Label bold style={fill}>Cloud Account</Label>
 <Pressable accessibilityRole="button" accessibilityLabel="Subscription details" onPress={()=>showDetails(true)} ><MembershipBadge tier={tier} name={name}/></Pressable></View>
 <View style={{...row,justifyContent:"space-between"}}>
 <Label bold color={t.positive}>Signed in</Label>
 {action("Sign Out","#a32631",()=>{setSignoutError("");setSignout(true)})}
 </View>
 {signout&&<Popup title="Sign Out?" close={()=>{if(!signoutBusy)setSignout(false)}} actions={<><Button accessibilityLabel="Cancel Sign Out" tone="soft" disabled={signoutBusy} onPress={()=>setSignout(false)}>Cancel</Button><Button accessibilityLabel="Confirm Sign Out" tone="danger" disabled={signoutBusy} onPress={confirmSignout}>{signoutBusy?"Signing Out…":"Sign Out"}</Button></>}><Label>Your changes will remain on this device.</Label>{!!signoutError&&<Label color={t.negative}>{signoutError}</Label>}</Popup>}
 {details&&<Popup title={badge+" · "+name} close={()=>showDetails(false)} dismissAnywhere>
   {features.map(f=><Label key={f} style={{fontSize:14}}>✓ {f}</Label>)}
   {plan.plan==="monthly"&&<Label>Monthly subscription access through the paid period.</Label>}
   {plan.plan==="annual"&&<Label>Annual subscription access through the paid period.</Label>}
   {(tier==="lifetime")&&<Label>Lifetime access for the life of the app.</Label>}
 </Popup>}
 <Label style={{fontSize:13}}>{account.email}</Label>
 <Label bold style={{fontSize:14}}>Linked Sign-In Methods</Label>
 {["Email","Google","Apple"].map(method=>{
 const connected=linked.includes(method);
 return <View key={method} style={{...row,borderTopWidth:1,borderColor:t.line,paddingTop:4}}>
 <View accessible={false} importantForAccessibility="no-hide-descendants" style={{width:24,alignItems:"center",justifyContent:"center"}}><SignInMethodIcon method={method} color={t.ink}/></View>
 <Label style={fill}>{method}</Label>
 {action(connected?"Disconnect":"Connect",connected?"#a32631":"#21763d",()=>Alert.alert("Sign-in methods",connected&&linked.length===1?"Keep at least one sign-in method available.":"Sign-in changes are currently unavailable. Your account has not changed."),method)}
 </View>
 })}
 </>
}
