import React from "react";
import {Alert,Share,View,Platform} from "react-native";
import {Body,Button,Card,Choices,Field,Label,Toggle,BookRow,wrap,row,fill,useApp} from "./ui";
import {annual,today} from "./model";
import {genreLabels} from "./rules";
import {media} from "../port/core";
import {challengeKinds,challengeProgress,nearReleases,upcomingReleases,recap,issueMessage} from "./enhancementModel";
import {liveFiles} from "./liveStorage";

const issueTypes=["App Problem","Missing Book","Incorrect Details","Incorrect Cover"];
const id=()=>Date.now().toString(36)+"-"+Math.random().toString(36).slice(2);
const updatePrefs=async (patch,changes)=>patch(changes);

export function HomeEnhancements(){
 const {data,enhancements,open,account,startupPending}=useApp();
 const prefs=enhancements?.prefs,patch=enhancements?.patch,day=today();
 const reminders=React.useMemo(()=>prefs?.releaseReminders?nearReleases(data.books,day):[],[data.books,day,prefs?.releaseReminders]);
 if(!prefs||!account?.uid||startupPending)return null;
 const guide=!prefs.guideDismissed&&data.books.length<3;
 return <>
  {guide&&<Card gap={5}><View style={row}><Label bold style={fill}>Getting Started</Label><Button compact tone="soft" disabled={!enhancements.writable} onPress={()=>updatePrefs(patch,{guideDismissed:true})}>Dismiss</Button></View>
    <Button compact onPress={()=>open("Getting Started")}>Explore Your Library</Button></Card>}
  {!!reminders.length&&prefs.releaseDismissed!==day&&<Card gap={5}>
    <View style={row}><Label bold style={fill}>{reminders.length} Wishlist Release{reminders.length===1?"":"s"} In The Next Week</Label><Button compact tone="soft" disabled={!enhancements.writable} onPress={()=>updatePrefs(patch,{releaseDismissed:day})}>Dismiss</Button></View>
    <Button compact onPress={()=>open("Upcoming Releases")}>View Releases</Button></Card>}
 </>;
}
export function GettingStarted(){
 const {data,open,enhancements}=useApp();
 const books=data.books;
 const steps=[
  ["Add Your First Book",books.length>0,()=>open("Add Book",{scan:false})],
  ["Organize Your Collection",books.some(b=>b.owned||b.tbr||b.wishlist),()=>open("Library")],
  ["Log A Reading Session",books.some(b=>b.readings?.some(r=>r.finished||Object.keys(r.daily||{}).length)),()=>open("Daily Reading Log")],
  ["Set A Reading Goal",Object.values(data.settings.goals||{}).some(v=>Number(v)>0),()=>open("My Goals")],
 ];
 return <Body><Card title="Your First Chapters">
  {steps.map(([name,done,go])=><View key={name} style={row}><Label color={done?"#32945d":undefined} bold style={fill}>{done?"✓ ":"○ "}{name}</Label><Button compact tone="soft" onPress={go}>{done?"View":"Start"}</Button></View>)}
  <Label>{steps.filter(s=>s[1]).length} of {steps.length} completed</Label>
  {enhancements?.prefs&&<Button compact tone="soft" disabled={!enhancements.writable} onPress={()=>updatePrefs(enhancements.patch,{guideDismissed:!enhancements.prefs.guideDismissed})}>{enhancements.prefs.guideDismissed?"Show Guide On Home":"Hide Guide From Home"}</Button>}
 </Card></Body>;
}
export function UpcomingReleases(){
 const {data,enhancements,open}=useApp(),day=today();
 const releases=React.useMemo(()=>upcomingReleases(data.books,day),[data.books,day]);
 const prefs=enhancements?.prefs;
 const [limit,setLimit]=React.useState(20);
 return <Body><Card title="Wishlist Release Reminders">
  <Toggle title="Show upcoming releases on Home" on={prefs?.releaseReminders===true} disabled={!enhancements?.writable} set={value=>prefs&&value!==prefs.releaseReminders&&updatePrefs(enhancements.patch,{releaseReminders:value,releaseDismissed:""})}/>
  <Label style={{fontSize:12}}>Your reminder preference syncs across devices. Reminders appear when you open the app within seven days of a saved release date, without background checks or push notifications.</Label>
 </Card><Card title="Upcoming Releases">
 {releases.slice(0,limit).map(book=><View key={book.id}><Label bold>{book.published}</Label><BookRow small compact book={book} action={()=>open("Book Details",{id:book.id})}/></View>)}
 {!releases.length&&<Label>No future full publication dates in your wishlist.</Label>}
 {releases.length>limit&&<Button compact onPress={()=>setLimit(n=>n+20)}>Show More</Button>}
 <Label style={{fontSize:12}}>Only saved exact publication dates are included. Edit the publication date when a release date is announced.</Label>
 </Card></Body>;
}
export function ReadingRecap(){
 const {data,route}=useApp();
 const year=route.year||Number(today().slice(0,4));
 const stats=React.useMemo(()=>recap(annual(data,year).rows,genreLabels,media),[data,year]);
 const message=["My "+year+" Reading Recap · The Thousandth Chapter",stats.completed+" completed readings",stats.pages.toLocaleString()+" known pages",Math.round(stats.minutes/60*10)/10+" known audiobook hours",stats.author&&"Most-read author: "+stats.author,stats.genre&&"Top genre: "+stats.genre].filter(Boolean).join("\n");
 async function share(){
  try{
    if(Platform.OS==="web"){if(globalThis.navigator?.share)await globalThis.navigator.share({text:message});else if(globalThis.navigator?.clipboard?.writeText){await globalThis.navigator.clipboard.writeText(message);Alert.alert("Recap Copied")}else Alert.alert("Copy the recap text below.")}
    else await Share.share({message});
  }catch(e){if(e?.name!=="AbortError")Alert.alert("Sharing Unavailable","Copy the recap text below instead.")}
 }
 return <Body><Card title={year+" Reading Recap"}>
  <Label big>{stats.completed} Completed Readings</Label>
  <Label>{stats.pages.toLocaleString()} Known Pages · {Math.round(stats.minutes/60*10)/10} Known Audiobook Hours</Label>
  {!!stats.author&&<Label>Most-read Author: {stats.author}</Label>}{!!stats.genre&&<Label>Top Genre: {stats.genre}</Label>}
  <Label style={{fontSize:12}}>Totals include repeat readings and known page counts or audiobook lengths; missing metadata is excluded.</Label>
  <Field title="Share Preview" value={message} editable={false} multiline/>
  <Button compact onPress={share}>Share Recap</Button>
 </Card></Body>;
}
const labels={Genres:"Different Genres",Authors:"Different Authors",Decade:"Books From A Decade","Owned Books":"Owned Books",Series:"Complete Confirmed Series"};
export function ReadingChallenges(){
 const {data,enhancements,guard}=useApp(),year=Number(today().slice(0,4));
 const prefs=enhancements?.prefs,base=prefs?.challenges?.[year]||{},baseDecade=prefs?.challengeDecade||1990;
 const [edits,setEdits]=React.useState({}),[decadeDraft,setDecade]=React.useState(null);
 const chosen={...base,...edits},decade=decadeDraft??baseDecade;
 const dirty=Object.entries(edits).some(([k,v])=>(base[k]||0)!==v)||decade!==baseDecade;
 guard.current=dirty?"dirty":null;
 const progress=React.useMemo(()=>challengeProgress(annual(data,year).rows,data.books,data.settings,genreLabels,decade),[data,year,decade]);
 function pick(kind,value){if(prefs)setEdits(old=>({...old,[kind]:value}))}
 async function apply(){
   if(!dirty||!enhancements?.writable)return;
   const next={...base};
   for(const [kind,value] of Object.entries(edits)){if(value)next[kind]=value;else delete next[kind]}
   const changes={};
   if(Object.entries(edits).some(([k,v])=>(base[k]||0)!==v))changes.challenges={...prefs.challenges,[year]:next};
   if(decade!==baseDecade)changes.challengeDecade=decade;
   if(await enhancements.patch(changes)){setEdits({});setDecade(null)}
 }
 return <Body actions={<><Button compact tone="soft" disabled={!dirty||!enhancements?.writable} onPress={()=>{setEdits({});setDecade(null)}}>Cancel Changes</Button><Button compact tone="save" disabled={!dirty||!enhancements?.writable} onPress={apply}>Save Challenges</Button></>}><Card title={year+" Reading Challenges"}>
 <Label>Choose optional challenges. Save all your targets together; they sync across devices. Progress uses your existing library.</Label>
 {challengeKinds.map(kind=><Card key={kind} gap={4}>
  <Toggle title={labels[kind]} on={!!chosen[kind]} disabled={!enhancements?.writable} set={v=>pick(kind,v?(kind==="Series"?1:5):0)}/>
  {!!chosen[kind]&&<>
    <Label bold>{progress[kind]} / {chosen[kind]}{progress[kind]>=chosen[kind]?" · Complete!":""}</Label>
    <Choices compact disabled={!enhancements?.writable} options={kind==="Series"?["1","2","3","5"]:["3","5","10","20"]} value={String(chosen[kind])} set={v=>pick(kind,Number(v))}/>
    {kind==="Decade"&&<Choices compact disabled={!enhancements?.writable} options={["1950","1960","1970","1980","1990","2000","2010","2020"]} value={String(decade)} set={v=>setDecade(Number(v))}/>}
  </>}
 </Card>)}
 <Label style={{fontSize:12}}>Owned books use current ownership. Series count only confirmed checklists whose members were completed this year. Books with unknown metadata are not counted toward the corresponding challenge.</Label>
 </Card></Body>;
}
export function IssueReport(){
 const {route,account,feedbackDelivery,t,guard}=useApp();
 const context=route.issueContext||{},key=account?.uid?"ttc-issue-draft-v1-"+account.uid:null;
 const [type,setType]=React.useState(context.search?"Missing Book":"App Problem"),[description,setDescription]=React.useState(""),[details,setDetails]=React.useState(""),[status,setStatus]=React.useState(""),[loaded,ready]=React.useState(false),[sending,sendBusy]=React.useState(false);
 const locked=React.useRef(false),alive=React.useRef(true),retry=React.useRef(null);
 React.useEffect(()=>{alive.current=true;let active=true;Promise.resolve().then(()=>key?liveFiles.read(key):null).then(raw=>{if(!active)return;try{const saved=typeof raw==="string"?JSON.parse(raw):raw;if(saved?.contextPage===context.page&&issueTypes.includes(saved.type)&&typeof saved.description==="string"&&typeof saved.details==="string"&&typeof saved.requestId==="string"){setType(saved.type);setDescription(saved.description.slice(0,2150));setDetails(saved.details.slice(0,450));retry.current=saved}}catch{}ready(true)}).catch(()=>{if(active)ready(true)});return()=>{active=false;alive.current=false}},[key]);
 guard.current=description.trim()&&!status.startsWith("Thank you")?"dirty":null;
 const valid=loaded&&description.trim().length>=10&&description.length<=2150&&details.length<=450;
 const device=[Platform.OS!=="web"&&Platform.constants?.Model,Platform.OS!=="web"&&Platform.Version].filter(Boolean).join(" · ");
 const message=issueMessage(type,context,details,description,device);
 async function send(){
   if(!valid||!key||!feedbackDelivery||locked.current)return;
   locked.current=true;sendBusy(true);setStatus("Sending…");
   try{
    const requestId=retry.current?.message===message?retry.current.requestId:id();
    const draft={type,description,details,contextPage:context.page,message,requestId};
    await liveFiles.write(key,JSON.stringify(draft));retry.current=draft;
    const receipt=await feedbackDelivery({category:"bug",message,requestId});
    if(!["sent","saved"].includes(receipt?.status))throw Error("No receipt");
    try{await liveFiles.write(key,"");retry.current=null}catch{}
    if(alive.current){setDescription("");setDetails("");setStatus(receipt.status==="sent"?"Thank you. Your report was accepted for email delivery.":"Thank you. Your report was saved; email delivery was not confirmed.")}
   }catch{if(alive.current)setStatus("Delivery could not be confirmed. Your report remains available here; retry when connected.")}
   finally{locked.current=false;if(alive.current)sendBusy(false)}
 }
 return <Body actions={<Button tone="save" compact disabled={!valid||sending||!feedbackDelivery} onPress={send}>{sending?"Sending…":"Send Issue Report"}</Button>}>
  <Card gap={6}>
   <Label bold>Page: {context.page||"Unknown"}</Label>
   <Choices compact options={issueTypes} value={type} set={v=>{if(!sending){setType(v);setStatus("")}}}/>
   {!!context.suggestedDetails&&<Button compact tone="soft" disabled={sending||!loaded} onPress={()=>{setDetails(context.suggestedDetails);setStatus("")}}>Include Current Search</Button>}
   <Field title="Book Title, ISBN Or Search (Optional)" value={details} set={v=>{setDetails(v);setStatus("")}} editable={loaded&&!sending} maxLength={450} placeholder="Only include information you want to share"/>
   <Field title="What Happened?" value={description} set={v=>{setDescription(v);setStatus("")}} editable={loaded&&!sending} multiline maxLength={2150} placeholder="Describe the problem and what you expected."/>
   <Label style={{fontSize:12}}>Your verified account email, app version, platform, device model/OS version when available, and page are included in the report. Search text is included only when you choose to include it; no library contents are attached automatically. Do not include passwords or private notes.</Label>
   {!feedbackDelivery&&<Label>Sending is unavailable in this account or connection.</Label>}
   {!!status&&<Label>{status}</Label>}
  </Card>
 </Body>;
}
