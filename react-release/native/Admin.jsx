import {MaintenanceControl} from "./Maintenance";
import {betaCandidate} from "./releaseChannel";
import {pageReads} from "../port/readCache";
import {usePageScroll,pageScrollKey} from "./pageScroll";
import {userError} from "../port/userError";
import React, { useEffect, useState } from "react";
import { View, Pressable, ScrollView, ActivityIndicator } from "react-native";
import { isBetaOwner } from "./owner";
import { Label, Button, useApp, row, fill } from "./ui";
import { Rocker } from "./Preferences";
import { MembershipBadge } from "./MembershipBadge";
import { Popup } from "./Popup";
const sections = {
  "App Access": "members",
  "Tester Approvals": "list",
  "Invitation History": "list",
  "Registration Settings": "list",
  "Feature Availability": "getFeatureAvailability",
  "TTC Catalog": "catalog",
};
export const adminSections=[...Object.keys(sections),...(betaCandidate?["Database Maintenance"]:[])];
export async function readAdmin(account, section, after = "", fresh=false) {
  if (!isBetaOwner(account) || !Object.hasOwn(sections, section))
    throw Error("Owner access required.");
  const catalog = section === "TTC Catalog",
    action = catalog ? "list" : sections[section];
  const url =
    "https://us-central1-thousandth-chapter-dev.cloudfunctions.net/" +
    (catalog ? "ttcCatalogReview" : "betaAdministration");
  return pageReads.read(account,"admin",[url,action,after],async signal=>{
  const token=await account.getIdToken();
  const r = await fetch(url, {
    signal,
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      data: { action, ...(after && !catalog ? { after } : {}) },
    }),
  });
  if (!r.ok) throw Error("Admin data unavailable.");
  return (await r.json()).result;
  },{ttl:90000,fresh});
}
const planOptions=["Free","Monthly","Annual","Lifetime"];
const registrationOptions=[["open","Open"],["invite","Invite"],["approval","Approval"],["closed","Closed"]];
const labelize=value=>String(value??"").replace(/([a-z0-9])([A-Z])/g,"$1 $2").replace(/[_-]+/g," ").replace(/\b\w/g,c=>c.toUpperCase());
const planLabel=value=>planOptions.find(x=>x.toLowerCase()===String(value??"").toLowerCase())||"";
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
 return section==="Database Maintenance"?<MaintenanceControl/>:<AdminSection section={section}/>;
}
function AdminSection({section}) {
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
      <Pressable accessibilityLabel="Refresh Admin Data" accessibilityRole="button" onPress={refresh} style={{minHeight:28,width:30,justifyContent:"center",alignItems:"center",borderRadius:15,borderWidth:1,borderColor:t.border,backgroundColor:t.card}}>
        <Label bold color={t.green} style={{fontSize:19}}>↻</Label>
      </Pressable>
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
