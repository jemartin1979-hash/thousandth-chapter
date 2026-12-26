import {parseTesterEmails,knownTesterInvites,approveTesterEmailBatch,MAX_TESTER_EMAIL_BATCH} from "../admin/testerEmailBatch";
import {CopyrightReview} from "../admin/CopyrightReview";
import {CatalogSubmittedCovers} from "./CatalogSubmittedCovers";
import {adminRequest} from "../admin/transport";
import {ProviderControl} from "../admin/ProviderControl";
import {MaintenanceControl} from "../admin/MaintenanceControl";
import {betaCandidate} from "./releaseChannel";
import {pageReads} from "../port/readCache";
import {usePageScroll,pageScrollKey} from "./pageScroll";
import {userError} from "../port/userError";
import React, { useEffect, useState } from "react";
import { View, Pressable, ScrollView, ActivityIndicator } from "react-native";
import { isBetaOwner } from "./owner";
import { Label, Button, Field, useApp, row, fill } from "./ui";
import { Rocker } from "./Preferences";
import { MembershipBadge } from "./MembershipBadge";
import { Popup } from "./Popup";
import {AdminMemberDetails,memberEmailTemplates} from "./AdminMemberDetails";
import {CatalogReviewCover,useReviewCovers} from "./CatalogReviewCover";
const sections = {
  "App Access": "members",
  ...(betaCandidate?{"Memberships":"membershipReport","Library Downloads":"libraryDownloads"}:{}),
  "Tester Approvals": "list",
  "Invitation History": "list",
  "Registration Settings": "list",
  "Feature Availability": "getFeatureAvailability",
  "TTC Catalog": "catalog",
};
export const adminSections=[...Object.keys(sections),...(betaCandidate?["Database Maintenance","Book Data & Providers"]:[])];
export async function readAdmin(account, section, after = "", fresh=false) {
  if (!isBetaOwner(account) || !Object.hasOwn(sections, section))
    throw Error("Owner access required.");
  const catalog = section === "TTC Catalog",
    action = catalog ? "list" : sections[section];
  const url =
    catalog ? "ttcCatalogReview" : "betaAdministration";
  return pageReads.read(account,"admin",[url,action,after],async signal=>{
  return adminRequest(account,url,{action,...(after&&!catalog?{after}:{})},signal);
  },{ttl:90000,fresh});
}
const planOptions=["Free","Monthly","Annual","Lifetime",...(betaCandidate?["Beta Tester"]:[])];
const planKey=label=>label==="Beta Tester"?"betaTester":label.toLowerCase();
const sourceLabels={free:"Free",paid:"Paid",complimentary:"Complimentary",review:"Needs review"};
const levelLabels={free:"Free",betaTester:"Beta Tester",monthly:"Monthly",annual:"Annual",founding:"Founding Lifetime",lifetime:"Lifetime",sandbox:"Sandbox",unverified:"Unverified"};
const MEMBERS_PER_POPUP_PAGE=25;
function validMembershipMembers(report){
 const members=report.membershipMembers;
 if(report.membershipMembersVersion!==1||!Array.isArray(members))return null;
 const counts=Object.fromEntries(Object.keys(levelLabels).map(k=>[k,Object.fromEntries(Object.keys(sourceLabels).map(f=>[f,0]))])),seen=new Set();
 for(const m of members){
  if(!m||typeof m.uid!=="string"||!m.uid||seen.has(m.uid)||typeof m.email!=="string"||
    !Object.hasOwn(levelLabels,m.level)||!Object.hasOwn(sourceLabels,m.funding))return null;
  seen.add(m.uid);counts[m.level][m.funding]++;
 }
 for(const k of Object.keys(levelLabels))for(const f of Object.keys(sourceLabels)){
  if(counts[k][f]!==report.levels?.[k]?.[f])return null;
 }
 return members;
}
function MembershipReport({report}){
 const {t}=useApp();
 const [group,selectGroup]=useState(null),[page,setPage]=useState(0);
 const keys=Object.keys(sourceLabels), levels=report.levels;
 const members=React.useMemo(()=>validMembershipMembers(report),[report]);
 const shown=React.useMemo(()=>group&&members?members.filter(m=>(!group.level||m.level===group.level)&&(!group.funding||m.funding===group.funding))
  .sort((a,b)=>(a.email||a.uid).localeCompare(b.email||b.uid)||a.uid.localeCompare(b.uid)):[],[group,members]);
 if(!levels||!Number.isSafeInteger(report.asOf)||!Number.isSafeInteger(report.foundingSold)||
   Object.keys(levelLabels).some(k=>keys.some(f=>!Number.isSafeInteger(levels[k]?.[f])||levels[k][f]<0)))
   return <Label>Report unavailable. Refresh to retry.</Label>;
 const total=f=>Object.keys(levelLabels).reduce((n,k)=>n+levels[k][f],0);
 const open=(title,level=null,funding=null)=>{selectGroup({title,level,funding});setPage(0)};
 const close=()=>{selectGroup(null);setPage(0)};
 const countLink=(title,count,level=null,funding=null,bold=false,display=title)=>members?
  <Pressable key={title} accessibilityRole="button" accessibilityLabel={"Show members: "+title+" · "+count}
    onPress={()=>open(title,level,funding)} style={{minHeight:32,justifyContent:"center",alignSelf:"flex-start"}}>
   <Label bold={bold} color={t.ink} style={{textDecorationLine:"underline"}}>{display} · {count}</Label>
  </Pressable>:<Label key={title} bold={bold}>{display} · {count}</Label>;
 const last=Math.max(0,Math.ceil(shown.length/MEMBERS_PER_POPUP_PAGE)-1),current=Math.min(page,last),first=current*MEMBERS_PER_POPUP_PAGE;
 return <>
  <CompactGroup title="Enabled accounts">
   {countLink("All enabled accounts",keys.reduce((n,f)=>n+total(f),0),null,null,true)}
   <Label>As of {new Date(report.asOf).toLocaleString()} • All pages</Label>
   {members?<Label style={{fontSize:12}}>Select a count to view its members.</Label>:<Label style={{fontSize:12}}>Member details unavailable. Refresh to retry.</Label>}
   {keys.map(f=>countLink("All "+sourceLabels[f],total(f),null,f,true,sourceLabels[f]))}
   <Label>Each account appears once under its current access. Sandbox and uncertain records are excluded from paid totals. Local accounts without a server record are not counted.</Label>
  </CompactGroup>
  <CompactGroup title="Membership levels">
   {Object.entries(levelLabels).map(([k,label],i)=><CompactRow key={k} first={!i}>
    {countLink(label,keys.reduce((n,f)=>n+levels[k][f],0),k,null,true)}
    <View style={{flexDirection:"row",flexWrap:"wrap",columnGap:14}}>
     {(k==="free"?["free"]:["paid","complimentary","review"]).map(f=>countLink(label+" — "+sourceLabels[f],levels[k][f],k,f,false,sourceLabels[f]))}
    </View>
   </CompactRow>)}
  </CompactGroup>
  <CompactGroup title="Paid founding memberships">
   <Label bold>{report.foundingSold} of 500 issued · {500-report.foundingSold} remaining</Label>
   <Label>Lifetime sales count once, even after cancellation or refund. Complimentary grants and beta testers do not use a place. Select Founding Lifetime above for current members.</Label>
  </CompactGroup>
  {!!group&&!!members&&<Popup title={group.title+" members"} close={close} actions={<>
   {last>0&&<><Button small disabled={current===0} onPress={()=>setPage(current-1)}>Previous</Button>
    <Label>{current+1} / {last+1}</Label><Button small disabled={current===last} onPress={()=>setPage(current+1)}>Next</Button></>}
   <Button small onPress={close}>Close</Button>
  </>}>
   <Label bold>{shown.length} {shown.length===1?"member":"members"}</Label>
   {shown.length>0?<Label style={{fontSize:12}}>Showing {first+1}–{Math.min(first+MEMBERS_PER_POPUP_PAGE,shown.length)} of {shown.length}</Label>:<Label>No members in this group.</Label>}
   {shown.slice(first,first+MEMBERS_PER_POPUP_PAGE).map((m,i)=><CompactRow key={m.uid} first={!i}>
    <Label bold>{m.email||"Account ID: "+m.uid}</Label>
    <Label style={{fontSize:12}}>{levelLabels[m.level]} · {sourceLabels[m.funding]}</Label>
   </CompactRow>)}
  </Popup>}
 </>;
}
const registrationOptions=[["open","Open"],["invite","Invite"],["approval","Approval"],["closed","Closed"]];
const labelize=value=>String(value??"").replace(/([a-z0-9])([A-Z])/g,"$1 $2").replace(/[_-]+/g," ").replace(/\b\w/g,c=>c.toUpperCase());
const planLabel=value=>value==="betaTester"?"Beta Tester":planOptions.find(x=>x.toLowerCase()===String(value??"").toLowerCase())||"";
const getDraft=(draft,key)=>key!=null&&Object.hasOwn(draft,key)?draft[key]:undefined;
const memberStatus=x=>x.owner?"Owner":typeof x.enabled==="boolean"?(x.enabled?"Approved":"Access Disabled"):labelize(x.status);
function CompactGroup({title, count, children}){
  const {t}=useApp();
  return <View style={{backgroundColor:t.card,borderWidth:1,borderColor:t.line,borderRadius:10,paddingHorizontal:9,paddingVertical:6,gap:4}}>
    {!!title&&<View style={{...row,paddingBottom:3}}><Label bold style={{...fill,fontSize:14}}>{title}</Label>{count!=null&&<Label style={{fontSize:12}}>{count}</Label>}</View>}
    {children}
  </View>;
}
function CompactRow({first=false,children}){
  const {t}=useApp();
  return <View testID="admin-compact-row" style={{paddingVertical:5,gap:3,borderTopWidth:first?0:1,borderColor:t.line}}>{children}</View>;
}
function Segments({options,value,set,subject,disabled}){
  const {t}=useApp();
  return <View testID="admin-segments" style={{flexDirection:"row",alignItems:"stretch",gap:2,borderWidth:1,borderColor:t.line,backgroundColor:t.line,borderRadius:15,padding:2}}>
    {options.map(option=>{
      const [id,label]=Array.isArray(option)?option:[option,option],selected=value===id;
      return <Pressable key={id} testID="admin-segment" accessibilityRole="button" accessibilityLabel={label+" · "+subject}
        accessibilityState={{selected,disabled:!!disabled}} disabled={!!disabled} onPress={()=>set(id)}
        style={{flex:1,minWidth:0,minHeight:26,paddingHorizontal:2,paddingVertical:2,alignItems:"center",justifyContent:"center",borderRadius:13,
          backgroundColor:selected?t.card:"transparent",borderWidth:1,borderColor:selected?t.green:"transparent",opacity:disabled?.45:1}}>
        <Label bold={selected} style={{fontSize:12,textAlign:"center"}}>{label}</Label>
      </Pressable>;
    })}
  </View>;
}
function DraftMark({value}){
  const {t}=useApp();
  return value===undefined?null:<Label color={t.green} bold style={{fontSize:11}}>Draft: {typeof value==="boolean"?(value?"On":"Off"):labelize(value)}</Label>;
}
const flagNames={emailPassword:"Email / Password",google:"Google",apple:"Apple",pushNotifications:"Push Notifications"};
export function Admin({section="App Access"}) {
 return section==="Book Data & Providers"?<ProviderControl/>:section==="Database Maintenance"?<MaintenanceControl/>:betaCandidate?<LiveAdminSection section={section}/>:<AdminSection section={section}/>;
}
export function AdminSection({section}) {
  const { account, data, save, t, busy, route, remember, scrollPositions } = useApp();
  const [after, cursor] = useState(route.adminAfter||""),
    [result, show] = useState(null),
    [error, fail] = useState(""),
    [iteration, retry] = useState(0),
    [membership, chooseMembership] = useState(null);
  const pageScroll=usePageScroll(scrollPositions,pageScrollKey(route),{ready:!!result});
  useEffect(() => {
    let live = true;
    show(null);
    fail("");
    if(!isBetaOwner(account))return;
    readAdmin(account, section, after)
      .then((result) => {
        if (live) show(result);
      })
      .catch((e) => {
        if (live) fail(userError(e));
      });
    return () => {live = false;};
  }, [section, after, iteration, account]);
  if (!isBetaOwner(account)) return null;
  const draft = data.adminDraft || {};
  function stage(key, value) {
    if(busy||key==null||key==="")return;
    return save((d) => {
      d.adminDraft = { ...d.adminDraft, [key]: value };
    });
  }
  function page(next){pageScroll.reset();show(null);fail("");cursor(next);remember({adminAfter:next});}
  const refresh=()=>{pageReads.invalidate(account,"admin");show(null);fail("");retry(n=>n+1);};
  const rows = section==="App Access"?result?.members:section==="Tester Approvals"?result?.requests:section==="Invitation History"?result?.entries:[];
  const items=Array.isArray(rows)?rows:[];
  const isMembers=section==="App Access",isTesters=section==="Tester Approvals";
  return <View style={fill}>
    <View testID="admin-toolbar" style={{...row,marginHorizontal:10,marginBottom:4,minHeight:34}}>
      <Label color={t.ink} style={{...fill,fontSize:11}}>Draft Changes Only · No Changes Sent</Label>
      {!result&&!error&&<ActivityIndicator size="small" color={t.green}/>}
      <Button small tone="soft" accessibilityLabel="Refresh Admin Data" onPress={refresh}>Refresh</Button>
    </View>
    <View testID="admin-body-bounds" style={{...fill,position:"relative",overflow:"hidden"}}>
      <View style={fill}>
        <ScrollView {...pageScroll.props} key={section+":"+after} keyboardShouldPersistTaps="handled" contentContainerStyle={{paddingHorizontal:9,paddingTop:2,paddingBottom:10,gap:6}} style={fill}>
          {!result&&<CompactGroup><Label style={{fontSize:13}}>{error||"Loading…"}</Label>{!!error&&<Button small tone="soft" onPress={refresh}>Retry</Button>}</CompactGroup>}
          {!!result&&<>
            {(isMembers||isTesters||section==="Invitation History")&&<CompactGroup title={isMembers?"Accounts":isTesters?"Pending Approvals":"Invitations"} count={items.length}>
              {!items.length&&<Label style={{fontSize:13}}>{isMembers?"No Accounts On This Page":isTesters?"No Pending Requests":"No Invitations On This Page"}</Label>}
              {items.map((x,i)=>{
                const key=x.uid||x.email, identity=x.email||x.name||x.uid||"Account";
                const savedPlan=planLabel(x.subscription?.plan||x.plan);
                const status=isMembers?memberStatus(x):labelize(x.status)||(isTesters?"Awaiting Approval":"");
                const details=[status,isMembers&&Number.isSafeInteger(x.bookCount)?x.bookCount.toLocaleString()+" "+(x.bookCount===1?"Book":"Books"):"",!isMembers&&Array.isArray(x.platforms)?x.platforms.map(labelize).join(", "):"",section==="Invitation History"&&x.emailStatus?"Email: "+labelize(x.emailStatus):""].filter(Boolean).join(" · ");
                const pending=getDraft(draft,key);
                return <CompactRow first={!i} key={key||i}>
                  <View style={{...row,alignItems:"center"}}>
                    <View style={{...fill,gap:2}}>
                      <Label bold style={{fontSize:14}}>{identity}</Label>{!!pending&&<DraftMark value={pending}/>}
                      {!!details&&<Label style={{fontSize:12}}>{details}</Label>}
                    </View>
                    {isMembers&&<Pressable accessibilityRole="button" accessibilityLabel={"Membership for "+identity} disabled={busy||!key}
                      onPress={()=>chooseMembership({key,identity,savedPlan})} style={{...row,gap:1}}>
                      <MembershipBadge tier={savedPlan.toLowerCase()||"unknown"} name={savedPlan||"Membership unavailable"}/>
                      <Label bold style={{fontSize:12}}>⌄</Label>
                    </Pressable>}
                  </View>
                  {isTesters&&<Segments options={["Approve","Decline"]} subject={identity} value={pending??undefined} disabled={busy||!key} set={v=>stage(key,v)}/>}
                </CompactRow>;
              })}
            </CompactGroup>}
            {section==="Tester Approvals"&&<CompactGroup title="Approved Tester Emails" count={(result.roster||[]).length}>
              {!(result.roster||[]).length&&<Label style={{fontSize:13}}>No Approved Tester Emails</Label>}
              {(result.roster||[]).map((x,i)=><CompactRow key={x.email||i} first={!i}><View style={row}><Label bold style={{...fill,fontSize:13}}>{x.email}</Label>{!!x.status&&<Label style={{fontSize:11}}>{x.status==="claimed"?"Joined":labelize(x.status)}</Label>}</View></CompactRow>)}
            </CompactGroup>}
            {section==="Memberships"&&<MembershipReport report={result}/>}
    {section==="Library Downloads"&&<DownloadHistory events={result.events}/>}
    {section==="Registration Settings"&&<CompactGroup title="Registration Mode">
              <View style={row}><Label style={{...fill,fontSize:12}}>Current: {labelize(result.mode)||"Unknown"}</Label><DraftMark value={getDraft(draft,"mode")}/></View>
              <Segments options={registrationOptions} subject="Registration Mode" value={getDraft(draft,"mode")??result.mode} disabled={busy} set={v=>stage("mode",v)}/>
            </CompactGroup>}
            {section==="Feature Availability"&&<CompactGroup title="Features" count={Object.keys(result.flags||{}).length}>
              {!Object.keys(result.flags||{}).length&&<Label style={{fontSize:13}}>No Features Available</Label>}
              {Object.entries(result.flags||{}).map(([key,on],i)=><CompactRow key={key} first={!i}><View style={row}>
                <View style={fill}><Label bold style={{fontSize:13}}>{flagNames[key]||labelize(key)}</Label><DraftMark value={getDraft(draft,key)}/></View>
                <Rocker label={flagNames[key]||labelize(key)} on={!!(getDraft(draft,key)??on)} disabled={busy} set={value=>stage(key,value)}/>
              </View></CompactRow>)}
            </CompactGroup>}
            {section==="TTC Catalog"&&<CompactGroup title="Verified Editions" count={result.verified??"—"}>
              {!(result.items||[]).length&&<Label style={{fontSize:13}}>No Catalog Items To Review</Label>}
              {(result.items||[]).map((x,i)=>{
                const pending=getDraft(draft,x.id),title=x.record?.title||"Untitled Book";
                return <CompactRow key={x.id||i} first={!i}>
                  <View style={{...row,alignItems:"flex-start"}}><Label bold style={{...fill,fontSize:14}}>{title}</Label><DraftMark value={pending}/></View>
                  <Label color={x.conflicting?t.negative:t.ink} style={{fontSize:12}}>{[x.record?.isbn,x.conflicting?"Conflicting Edition":(x.count||0)+" Of 5"].filter(Boolean).join(" · ")}</Label>
                  <Segments options={["Verify","Reject"]} subject={title} value={pending} disabled={busy||!x.id} set={v=>stage(x.id,v)}/>
                </CompactRow>;
              })}
            </CompactGroup>}
          </>}
        </ScrollView>
        {!!result&&(!!after||!!result.next)&&<View testID="page-actions" style={{...row,justifyContent:"space-between",paddingHorizontal:9,paddingVertical:4,borderTopWidth:1,borderColor:t.line,backgroundColor:t.card}}>
          <Button small tone="soft" disabled={!after} onPress={()=>page("")}>First Page</Button><Button small tone="soft" disabled={!result.next} onPress={()=>page(result.next)}>Next Page</Button>
        </View>}
      </View>
    </View>
    {membership&&<Popup title="Membership" close={()=>chooseMembership(null)}>
      <Label bold>{membership.identity}</Label>
      <View style={{...row,justifyContent:"space-between"}}>
        <Label>Current Membership</Label><MembershipBadge tier={membership.savedPlan.toLowerCase()||"unknown"} name={membership.savedPlan||"Membership unavailable"}/>
      </View>
      <Segments options={planOptions} subject={membership.identity} value={getDraft(draft,membership.key)??membership.savedPlan} disabled={busy} set={v=>{stage(membership.key,v);chooseMembership(null)}}/>
      <Button small tone="soft" onPress={()=>chooseMembership(null)}>Cancel</Button>
    </Popup>}
  </View>;
}

// All mutations go through the existing owner-authorized callable. The
// review build cannot send writes; no local draft is ever submitted implicitly.
const liveActions={
 mode:"betaAdministration",approveTesterEmail:"betaAdministration",approveTesterEmailOnce:"betaAdministration",removeTesterEmail:"betaAdministration",
 approve:"betaAdministration",decline:"betaAdministration",revoke:"betaAdministration",
 setMemberPlan:"betaAdministration",suspendMember:"betaAdministration",restoreMember:"betaAdministration",
 previewMemberEmail:"adminTesterEmail",sendMemberEmail:"adminTesterEmail",
 setFeatureAvailability:"betaAdministration",verify:"ttcCatalogReview",reject:"ttcCatalogReview"
};
export async function writeAdmin(account,action,values){
 if(!betaCandidate||!isBetaOwner(account)||!Object.hasOwn(liveActions,action))throw Error("Live owner access required.");
 const result=await adminRequest(account,liveActions[action],{...values,action});
 if(action!=="previewMemberEmail")pageReads.invalidate(account,"admin");
 return result;
}
const liveRegistrationOptions=registrationOptions.filter(([id])=>id!=="approval");
const validRegistration=value=>liveRegistrationOptions.some(([id])=>id===value);
const liveModeDescription={
 invite:"Approved tester emails and active invitations can join. Unapproved users may request access.",
 open:"Open registration may allow new accounts without an invitation. Use only when you intend to open registration.",
 closed:"New registration and invitation redemption are blocked. Existing approved users retain access."
};
const featureKeys=["emailPassword","google","apple","facebook","replacementLookup"];
const completeFlags=value=>Number.isSafeInteger(value?.revision)&&value.revision>=0&&value.flags&&Object.keys(value.flags).length===featureKeys.length&&featureKeys.every(k=>typeof value.flags[k]==="boolean");
export function LiveAdminSection({section,send=writeAdmin,read=readAdmin}){
 const {account,t,route,remember,scrollPositions,setAdminOperationBusy}=useApp();
 const [after,cursor]=useState(route.adminAfter||""),[result,show]=useState(null),[error,fail]=useState(""),[notice,notify]=useState(""),[iteration,retry]=useState(0);
 const [mode,chooseMode]=useState(null),[flags,setFlags]=useState(null),[email,setEmail]=useState(""),[membership,chooseMembership]=useState(null),[decision,confirm]=useState(null),[writing,wait]=useState(false);
 const [emailMember,chooseEmailMember]=useState(null),[emailPreparing,setEmailPreparing]=useState(false),[batchResult,setBatchResult]=useState([]);
 const lock=React.useRef(false),alive=React.useRef(true),emailLock=React.useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 const scroll=usePageScroll(scrollPositions,pageScrollKey(route),{ready:!!result});
 const catalogReferences=useReviewCovers(result?.items,section==="TTC Catalog"&&isBetaOwner(account));
 useEffect(()=>{
  let current=true;show(null);fail("");chooseMode(null);setFlags(null);
  if(!isBetaOwner(account))return;
  read(account,section,after,iteration>0).then(value=>{if(current){if(!value||typeof value!=="object")throw Error("Invalid admin response.");show(value);}})
   .catch(()=>{if(current)fail("Unable To Load Admin Data. Check your connection and retry.")});
  return()=>{current=false};
 },[account,section,after,iteration,read]);
 if(!isBetaOwner(account))return null;
 const busy=writing||!!decision||emailPreparing;
 const parsedEmails=parseTesterEmails(email),knownInvites=knownTesterInvites(result);
 const newEmails=parsedEmails.emails.filter(address=>!knownInvites.has(address));
 const existingEmails=parsedEmails.emails.filter(address=>knownInvites.has(address));
 const dedupReady=result?.testerInviteDeduplicationVersion===1;
 const canApprove=dedupReady&&!busy&&!parsedEmails.invalid.length&&!parsedEmails.tooMany&&newEmails.length>0;
 function refresh(){pageReads.invalidate(account,"admin");show(null);fail("");retry(n=>n+1);}
 function page(next){if(busy)return;scroll.reset();show(null);cursor(next);remember({adminAfter:next});}
 function propose(action,values,title,detail){if(!lock.current&&!decision&&result){confirm({action,values,title,detail});}}
 async function previewEmail(template){
  if(emailLock.current||!emailMember)return;
  emailLock.current=true;setEmailPreparing(true);notify("");
  const values={uid:emailMember.uid,email:emailMember.email,template};
  try{
    const preview=await send(account,"previewMemberEmail",values);
    if(!alive.current)return;
    if(preview?.email!==values.email.toLowerCase()||typeof preview.subject!=="string"||typeof preview.text!=="string")throw Error("Invalid email preview.");
    chooseEmailMember(null);
    propose("sendMemberEmail",values,"Send Preformatted Email?", "To: "+preview.email+"\n\nSubject: "+preview.subject+"\n\n"+preview.text);
  }catch{if(alive.current)notify("Unable to preview the email. Refresh and try again.");}
  finally{emailLock.current=false;if(alive.current)setEmailPreparing(false)}
 }
 async function apply(){
  if(!decision||lock.current)return;
  lock.current=true;wait(true);notify("");
  const pending=decision;
  const isBatch=pending.action==="approveTesterEmailBatch";
  if(isBatch){setAdminOperationBusy?.(true);setBatchResult([]);}
  try{
   if(isBatch){
    const results=await approveTesterEmailBatch(pending.values.emails,address=>send(account,"approveTesterEmailOnce",{email:address}),{
     canContinue:()=>alive.current,
     onProgress:(done,total)=>{if(alive.current)notify("Checking and approving "+done+" of "+total+" addresses…");}
    });
    if(alive.current){
     const combined=[...pending.values.skipped,...results];
     setBatchResult(combined);setEmail("");
     const count=status=>combined.filter(x=>x.status===status).length;
     notify(count("approved")+" Approved · "+count("skipped")+" Skipped · "+(count("unconfirmed")+count("notAttempted"))+" Unconfirmed");
    }
    return;
   }
   const response=await send(account,pending.action,pending.values);
   if(alive.current){notify(pending.action==="sendMemberEmail"?(response.status==="accepted"?(response.duplicate?"This email was already accepted today.":"Email accepted by delivery provider."):(response.status==="rejected"?"Email rejected by provider.":"Email delivery unconfirmed. Do not retry blindly.")):pending.action==="verify"&&response.status==="conflictReview"?"Conflicting Edition · Not Published":pending.action==="verify"&&response.status==="verified"?(response.coverApproved===true?"Edition and Cover Approved":"Edition Details Verified"):"Change Confirmed By Server");if(pending.action==="approveTesterEmail")setEmail("");}
  }catch(e){if(alive.current)notify("Change Not Confirmed. Review the refreshed server status before trying again.")}
  finally{
   if(isBatch)setAdminOperationBusy?.(false);
   lock.current=false;
   if(alive.current){confirm(null);chooseMembership(null);wait(false);refresh();}
  }
 }
 const selectedMode=mode??result?.mode;
 const selectedFlags=flags??result?.flags;
 const modeChanged=validRegistration(selectedMode)&&selectedMode!==result?.mode;
 const flagsChanged=completeFlags(result)&&featureKeys.some(k=>selectedFlags[k]!==result.flags[k]);
 const applyMode=()=>propose("mode",{mode:selectedMode,previous:result.mode},"Change Registration Mode?", "Set "+labelize(selectedMode)+". "+liveModeDescription[selectedMode]);
 const applyFlags=()=>propose("setFeatureAvailability",{flags:{...selectedFlags},expectedRevision:result.revision},"Apply Feature Availability?", "The server checks each affected sign-in method before saving. Accounts cannot lose their last enabled sign-in method.");
 const footer=(section==="Registration Settings"&&result||section==="Feature Availability"&&result||result&&(after||result.next))?<View testID="page-actions" style={{...row,justifyContent:"space-between",paddingHorizontal:9,paddingVertical:5,borderTopWidth:1,borderColor:t.line,backgroundColor:t.card}}>
   {section==="Registration Settings"?<><Button small tone="soft" disabled={busy||!modeChanged} onPress={()=>chooseMode(null)}>Cancel</Button><Button small tone="save" disabled={busy||!modeChanged} onPress={applyMode}>Apply</Button></>:
    section==="Feature Availability"?<><Button small tone="soft" disabled={busy||!flagsChanged} onPress={()=>setFlags(null)}>Cancel</Button><Button small tone="save" disabled={busy||!flagsChanged} onPress={applyFlags}>Apply</Button></>:
    <><Button small tone="soft" disabled={busy||!after} onPress={()=>page("")}>First Page</Button><Button small tone="soft" disabled={busy||!result.next} onPress={()=>page(result.next)}>Next Page</Button></>}
 </View>:null;
 const content=section==="App Access"?result?.members:section==="Tester Approvals"?result?.requests:section==="Invitation History"?result?.entries:result?.items;
 const items=Array.isArray(content)?content:[];
 return <View style={fill}>
  <View testID="admin-toolbar" style={{...row,marginHorizontal:9,marginBottom:5,minHeight:34}}>
   <Label bold style={{...fill,fontSize:12}}>Live Owner Controls</Label>
   <Button small tone="soft" accessibilityLabel="Refresh Admin Data" disabled={busy} onPress={()=>{notify("");refresh();}}>Refresh</Button>
  </View>
  {!!notice&&<Label style={{marginHorizontal:9,fontSize:12}}>{notice}</Label>}
  <ScrollView {...scroll.props} key={section+":"+after} keyboardShouldPersistTaps="handled" style={fill} contentContainerStyle={{paddingHorizontal:9,paddingTop:2,paddingBottom:14,gap:7}}>
   {!result?<CompactGroup>{error?<><Label color={t.negative}>{error}</Label><Button small onPress={refresh}>Retry</Button></>:<View style={row}><ActivityIndicator color={t.ink}/><Label>Loading Admin Data…</Label></View>}</CompactGroup>:<>
    {section==="Memberships"&&<MembershipReport report={result}/>}
    {section==="Library Downloads"&&<DownloadHistory events={result.events}/>}
    {section==="Registration Settings"&&<CompactGroup title="Registration Mode">
     <Label bold>Current: {labelize(result.mode)||"Unknown"}</Label>
     {validRegistration(result.mode)?<Label>{liveModeDescription[result.mode]}</Label>:<Label color={t.negative}>The saved mode is not supported by the current server. Refresh before choosing a supported mode.</Label>}
     <Segments options={liveRegistrationOptions} subject="Registration Mode" value={selectedMode} disabled={busy} set={chooseMode}/>
     {modeChanged&&<Label>Pending Change: {labelize(selectedMode)}. Tap Apply to confirm.</Label>}
     <Label style={{fontSize:12}}>Changes affect registration, not the Database Maintenance control.</Label>
    </CompactGroup>}
    {section==="Tester Approvals"&&<>
     <CompactGroup title="Preapprove Tester Emails">
       <Field title="Tester Email Addresses" value={email} set={value=>{setEmail(value);setBatchResult([]);}} editable={!busy} multiline autoCapitalize="none" autoCorrect={false} keyboardType="email-address" placeholder="reader@example.com, another@example.com"/>
       <Label style={{fontSize:12}}>Enter up to {MAX_TESTER_EMAIL_BATCH} email addresses, separated by commas or new lines. TTC queues approval emails only for new addresses. TestFlight and Google Play invitations remain separate.</Label>
       {!dedupReady&&<Label color={t.negative}>Safe invitation checks are unavailable. Refresh after the server update; nothing will be sent until duplicate protection is confirmed.</Label>}
       {!!parsedEmails.invalid.length&&<Label color={t.negative}>Invalid email addresses: {parsedEmails.invalid.slice(0,5).join(", ")}{parsedEmails.invalid.length>5?" and more":""}. Correct them before continuing.</Label>}
       {parsedEmails.tooMany&&<Label color={t.negative}>Enter no more than {MAX_TESTER_EMAIL_BATCH} unique email addresses per batch.</Label>}
       {!!parsedEmails.duplicates&&<Label style={{fontSize:12}}>{parsedEmails.duplicates} duplicate {parsedEmails.duplicates===1?"entry":"entries"} removed.</Label>}
       {!!existingEmails.length&&<View style={{gap:3}}><Label bold>{existingEmails.length} Previously Invited — Will Skip</Label>{existingEmails.map(address=><Label key={address} style={{fontSize:12}}>{address} · {labelize(knownInvites.get(address))}</Label>)}</View>}
       <Button accessibilityLabel="Review Tester Email Approvals" disabled={!canApprove} onPress={()=>propose("approveTesterEmailBatch",{emails:newEmails,skipped:existingEmails.map(address=>({email:address,status:"skipped",reason:knownInvites.get(address)}))},"Approve "+newEmails.length+" Tester "+(newEmails.length===1?"Email?":"Emails?"),"Check and approve:\n"+newEmails.join("\n")+"\n\nPreviously invited addresses will be skipped. New TTC approval emails will be queued; mobile store invitations remain separate.")}>Review {newEmails.length||""} Tester {newEmails.length===1?"Email":"Emails"}</Button>
       {!!batchResult.length&&<View style={{gap:4}}><Label bold>Approval Results</Label>{batchResult.map(item=><Label key={item.email} style={{fontSize:12}} color={item.status==="unconfirmed"||item.status==="notAttempted"?t.negative:t.ink}>{item.email} · {item.status==="approved"?"Approved; email queued":item.status==="skipped"?"Skipped — "+labelize(item.reason||"previous invitation"):item.status==="notAttempted"?"Not attempted":"Not confirmed — check roster before retrying"}</Label>)}</View>}
     </CompactGroup>
     <CompactGroup title="Pending Approvals" count={items.length}>
      {!items.length&&<Label>No Pending Requests</Label>}
      {items.map((x,i)=><CompactRow key={x.uid||i} first={!i}>
       <Label bold>{x.email||"Unknown Email"}</Label>
       <Segments options={["Approve","Decline"]} subject={x.email} disabled={busy||!x.uid||!x.email} set={v=>propose(v.toLowerCase(),{uid:x.uid,email:x.email},v+" Tester Request?",v+" the verified request from "+x.email+".")}/>
      </CompactRow>)}
     </CompactGroup>
     <CompactGroup title="Approved Tester Emails" count={(result.roster||[]).length}>
      {!(result.roster||[]).length&&<Label>No Approved Tester Emails</Label>}
      {(result.roster||[]).map((x,i)=><CompactRow key={x.email||i} first={!i}><View style={row}><Label bold style={fill}>{x.email}</Label><Label>{labelize(x.status)}</Label></View>{x.status==="approved"&&<Button small tone="danger" disabled={busy} onPress={()=>propose("removeTesterEmail",{email:x.email},"Remove Tester Approval?","Remove the unused approval for "+x.email+". An already joined account must be managed in App Access.")}>Remove Approval</Button>}</CompactRow>)}
     </CompactGroup>
    </>}
    {section==="App Access"&&<CompactGroup title="Accounts" count={items.length}>
     {!items.length&&<Label>No Accounts On This Page</Label>}
     {items.map((x,i)=>{
      const plan=planLabel(x.subscription?.plan),canEdit=!!x.subscription?.revision&&x.enabled&&!x.owner&&!x.subscription?.storeManaged&&!x.deleting;
      return <CompactRow key={x.uid||i} first={!i}><AdminMemberDetails member={x}/>{betaCandidate&&x.uid&&!x.deleting&&<CopyrightReview key={x.uid} member={x}/>}<View style={row}><View style={fill}><Label>{memberStatus(x)}{Number.isSafeInteger(x.bookCount)?" · "+x.bookCount+" Cloud Books":""}</Label></View>
       <Pressable accessibilityRole="button" accessibilityLabel={"Membership for "+x.email} disabled={busy||!canEdit} onPress={()=>chooseMembership(x)}><MembershipBadge tier={plan==="Beta Tester"?"lifetime":plan.toLowerCase()||"unknown"} name={x.subscription?.level==="founding"?"Founding Lifetime":plan||"Membership Unavailable"}/></Pressable>
      </View>
      <Label>{sourceLabels[x.subscription?.funding]||"Needs review"}{x.subscription?.archive?" · "+labelize(x.subscription.archive)+" archive":""}</Label>
      <View style={{...row,flexWrap:"wrap",gap:4}}>{canEdit&&<Button small tone="soft" disabled={busy} onPress={()=>chooseMembership(x)}>Edit Membership</Button>}
      {!x.owner&&!x.deleting&&x.enabled&&!!x.uid&&!!x.email&&<Button small tone="soft" disabled={busy} icon="email" onPress={()=>chooseEmailMember(x)}>Send Email</Button>}
      </View>
      {!x.owner&&!x.deleting&&x.uid&&x.email&&(x.enabled||x.restorable)&&<Button small tone={x.enabled?"danger":"soft"} disabled={busy} onPress={()=>propose(x.enabled?"suspendMember":"restoreMember",{uid:x.uid,email:x.email},x.enabled?"Suspend Member?":"Restore Member?","Change app access for "+x.email+".")}>{x.enabled?"Suspend Access":"Restore Access"}</Button>}
     </CompactRow>})}
    </CompactGroup>}
    {section==="Invitation History"&&<CompactGroup title="Invitations" count={items.length}>
     {!items.length&&<Label>No Invitations On This Page</Label>}
     {items.map((x,i)=><CompactRow key={x.email||i} first={!i}><Label bold>{x.email}</Label><Label>{[labelize(x.status),...(x.platforms||[]).map(labelize),x.emailStatus?"Email: "+labelize(x.emailStatus):""].filter(Boolean).join(" · ")}</Label>
      {["pending","paused","accepted"].includes(x.status)&&<Button small tone="danger" disabled={busy||!x.email} onPress={()=>propose("revoke",{email:x.email},"Revoke Invitation?",x.status==="accepted"?"This also disables app access for "+x.email+".":"Revoke the invitation for "+x.email+".")}>Revoke Invitation</Button>}
     </CompactRow>)}
    </CompactGroup>}
    {section==="Feature Availability"&&<CompactGroup title="Feature Availability">
     {!completeFlags(result)?<Label color={t.negative}>The server settings could not be verified. Refresh before editing.</Label>:featureKeys.filter(k=>k!=="facebook").map((k,i)=><CompactRow key={k} first={!i}><View style={row}><Label style={fill} bold>{flagNames[k]||labelize(k)}</Label><Rocker label={flagNames[k]||labelize(k)} on={selectedFlags[k]} disabled={busy} set={v=>setFlags({...selectedFlags,[k]:v})}/></View></CompactRow>)}
     {flagsChanged&&<Label>Pending Changes · Tap Apply to confirm.</Label>}
    </CompactGroup>}
    {section==="TTC Catalog"&&<CompactGroup title="Catalog Review" count={result.verified??"—"}>
     {result.coverReviewVersion===2&&<CatalogSubmittedCovers disabled={busy}/>}
     {!items.length&&<Label>No Catalog Items To Review</Label>}
     {!!items.length&&(result.coverReviewVersion===1||result.coverReviewVersion===2)&&<Label style={{fontSize:12}}>Tap a public reference cover to approve it for search. Verify reviews details only.</Label>}
     {items.map((x,i)=><CompactRow key={x.id||i} first={!i}>
      <View style={{...row,alignItems:"flex-start",gap:8}}>
       <CatalogReviewCover record={x.record} references={catalogReferences} disabled={busy}
        approve={(result.coverReviewVersion===1||result.coverReviewVersion===2)&&x.id?coverApproval=>propose("verify",{id:x.id,coverApproval},"Approve Cover & Verify Edition?","Approve the displayed public reference cover for TTC search and verify "+(x.record?.title||"this edition")+". The server rechecks the source and edition before publishing."):undefined}/>
       <View style={{...fill,minWidth:0,gap:3}}>
        <Label bold>{x.record?.title||"Untitled Book"}</Label>
        <Label>{x.record?.author||""}</Label>
        <Label color={x.conflicting?t.negative:t.ink}>{[x.record?.isbn,x.conflicting?"Conflicting Edition":(x.count||0)+" Of 5"].filter(Boolean).join(" · ")}</Label>
        {!!x.record?.format&&<Label style={{fontSize:12}}>{[x.record.format,x.record.edition].filter(Boolean).join(" · ")}</Label>}
       </View>
      </View>
      <Segments options={["Verify","Reject"]} subject={x.record?.title||"Book"} disabled={busy||!x.id} set={v=>propose(v.toLowerCase(),{id:x.id},v==="Verify"?"Verify Catalog Details?":"Reject Catalog Proposal?",v==="Verify"&&(result.coverReviewVersion===1||result.coverReviewVersion===2)?"Verify the edition details only for "+(x.record?.title||"this edition")+". Tap its cover separately to approve a new image.":v+" "+(x.record?.title||"this edition")+". Server validation protects existing verified metadata.")}/>
     </CompactRow>)}
    </CompactGroup>}
   </>}
  </ScrollView>
  {footer}
  {membership&&!decision&&<Popup title="Membership" close={()=>chooseMembership(null)} actions={<Button onPress={()=>chooseMembership(null)}>Cancel</Button>}>
   <Label bold>{membership.email}</Label><Label>Current: {planLabel(membership.subscription?.plan)}</Label>
   <Label>Owner assignments are complimentary. Paid access comes from verified purchases only.</Label>
   <Segments options={planOptions} subject={membership.email} value={planLabel(membership.subscription?.plan)} disabled={busy} set={v=>{if(v!==planLabel(membership.subscription?.plan)){chooseMembership(null);propose("setMemberPlan",{uid:membership.uid,email:membership.email,plan:planKey(v),revision:membership.subscription.revision},"Change Membership?","Assign "+v+" to "+membership.email+". Existing store purchases are protected by the server.");}}}/>
  </Popup>}
  {emailMember&&!decision&&<Popup title="Send Preformatted Email" close={()=>{if(!emailPreparing)chooseEmailMember(null)}} actions={<Button tone="soft" disabled={emailPreparing} onPress={()=>chooseEmailMember(null)}>Cancel</Button>}>
   <Label bold>{emailMember.email}</Label>
   {memberEmailTemplates.map(([id,label])=><Button key={id} tone="soft" disabled={emailPreparing} onPress={()=>previewEmail(id)}>{label}</Button>)}
   {emailPreparing&&<Label>Preparing email preview…</Label>}
  </Popup>}
  {decision&&<Popup title={decision.title} close={()=>{if(!writing)confirm(null)}} actions={<><Button accessibilityLabel="Cancel Admin Change" tone="soft" disabled={writing} onPress={()=>confirm(null)}>Cancel</Button><Button tone="save" disabled={writing} onPress={apply}>{writing?(decision.action==="sendMemberEmail"?"Sending…":"Applying…"):(decision.action==="sendMemberEmail"?"Send Email":"Confirm")}</Button></>}>
   <Label>{decision.detail}</Label>
  </Popup>}
 </View>;
}

const downloadReasons={
 noCache:"No local snapshot",cacheUnreadable:"Local snapshot unreadable",noGrant:"Server supplied no change checkpoint",
 noCheckpoint:"Missing sync checkpoint",epochChanged:"Server reset the change history",
 incompatibleCache:"Checkpoint incompatible",invalidFeed:"Change validation failed",
 pendingSave:"Pending save recovery",forced:"Full refresh requested"
};
function DownloadHistory({events}){
 const [page,setPage]=useState(0);
 const clock=new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",second:"2-digit",timeZoneName:"short"});
 if(!Array.isArray(events))return <Label>Download reporting unavailable.</Label>;
 const start=Math.min(page*20,Math.max(0,Math.floor((events.length-1)/20)*20));
 return <CompactGroup title="Recent full library downloads" count={events.length}>
  <Label>Latest 20 reports per account for the 25 most recently reporting accounts. Times show server receipt in Central time. Book counts exclude incremental sync and are separate from billed reads.</Label>
  {!events.length&&<Label>No downloads reported by participating builds yet.</Label>}
  {events.slice(start,start+20).map((e,i)=><View key={start+i} style={{paddingVertical:9,gap:3}}>
   <Label bold>{clock.format(e.received)} · {e.complete?"Completed":"Interrupted"}</Label>
   <Label>{e.account} · {e.platform} · {e.version} (build {e.build})</Label>
   {e.priorBuild!=="unknown"&&<Label>Previous snapshot build {e.priorBuild}</Label>}
   <Label>{downloadReasons[e.reason]||"Unknown cause"}</Label>
   <Label>{e.books.toLocaleString()} books · {e.pages} pages · {e.requests} requests · {(e.durationMs/1000).toFixed(1)} s</Label>
  </View>)}
  {events.length>20&&<View style={row}><Button small disabled={!start} onPress={()=>setPage(start/20-1)}>Previous</Button><Label>{start+1}–{Math.min(start+20,events.length)} of {events.length}</Label><Button small disabled={start+20>=events.length} onPress={()=>setPage(start/20+1)}>Next</Button></View>}
 </CompactGroup>;
}
