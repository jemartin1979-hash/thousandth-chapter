import {Publication} from "./PublicationEditor";
import {publicationDateLabel} from "./publication";
import {Popup,PopupChoice} from "./Popup";
import {Field} from "./ui";
import {Alert} from "react-native";
import {draftFields,draftBase,stageDraft,applyDraft,discardDraft,draftConflicts} from "./metadataDrafts";
import {updateBook} from "./model";
import {RankedSection} from "../port/RankChart";
import {ShelfBody,ShelfItem} from "./ShelfDrag";
import React,{useState} from "react";
import {View,Pressable} from "react-native";
import {Cover,Label,Button,Card,Body,BookRow,useApp,row,fill,wrap} from "./ui";
import {Intelligence} from "./Collection";
import {media} from "../port/core";
import {ownsCopy,seriesState,setProgress,genreLabels} from "./rules";
import {frequency,authorEntries,seriesGroups} from "./records";

export const healthSections=["Catalog Health","Insights","Duplicates","Series","Bookshelves","Valuation","Offline Drafts"];
function Summary({values}){
  const {t}=useApp();
  return <View style={{...wrap,alignItems:"stretch",gap:5}}>
    {Object.entries(values).map(([label,n])=><View key={label} style={{width:"32%",padding:4,backgroundColor:t.card,borderRadius:9,alignItems:"center",justifyContent:"center"}}>
      <Label bold style={{fontSize:16}}>{n}</Label>
      <Label style={{fontSize:12,textAlign:"center"}}>{label}</Label>
    </View>)}
  </View>;
}
const hues=["#00838c","#b64668","#4378b5","#a66813","#7651a5","#28855c","#c35230","#467a9e","#ac428e","#547833"];
export function rankColor(name){
 let hash=0;
 for(const c of name)hash=(hash*31+c.charCodeAt(0))>>>0;
 return hues[hash%hues.length];
}
function Ranked({title,items}){
 const {t,data}=useApp();
 const rows=frequency(items).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
 const total=rows.reduce((sum,r)=>sum+r[1],0);
 const ranked=rows.map(([name,n])=>({name,count:n,percent:Math.floor(100*n/total),color:rankColor(name)}));
 return <View style={{padding:9,borderRadius:12,borderWidth:1,borderColor:t.line,backgroundColor:t.card}}>
 <RankedSection t={t} title={title} ranked={ranked} scale={data.settings.rankScale} total={total}/>
 </View>;
}
function Insights(){
  const {data}=useApp(), books=data.books;
  const owned=books.filter(ownsCopy), physical=owned.filter(b=>media(b)==="physical");
  const authors=owned.flatMap(b=>authorEntries(b.author));
  const finished=books.filter(b=>b.status==="Finished");
  const ratings=finished.map(b=>Number(b.rating)).filter(n=>n>0);
  const months=dates=>dates.map(v=>String(v||"").slice(0,7)).filter(v=>/^\d{4}-(0[1-9]|1[0-2])$/.test(v));
  const sessions=books.flatMap(b=>(b.readings||[]).map(r=>r?.finished).filter(Boolean));
  return <>
    <Summary values={{"Owned Books":owned.length,"Physical Books":physical.length,"Digital Books":owned.length-physical.length,
      Wishlist:books.filter(b=>b.wishlist).length,"To Be Read":books.filter(b=>b.tbr).length,
      "Signed Copies":physical.filter(b=>b.signed).length,"First Editions":physical.filter(b=>b.firstEdition).length,
      Authors:new Set(authors.map(x=>x.trim().toLowerCase())).size,"Finished Books":finished.length,
      "Average Rating":ratings.length?(ratings.reduce((a,b)=>a+b,0)/ratings.length).toFixed(2):"—",
      "Tracked Series":seriesGroups(owned).length,"Complete Sets":seriesState(data.settings).filter(s=>setProgress(s,books).complete).length}}/>
    <Ranked title="Genres" items={owned.flatMap(genreLabels)}/>
    <Ranked title="Most Collected Authors" items={authors}/>
    <Ranked title="Reading By Year" items={sessions.map(x=>String(x).slice(0,4)).filter(x=>/^\d{4}$/.test(x))}/>
    <Ranked title="Reading Sessions By Month" calendar items={months(sessions)}/>
    <Ranked title="Books Added By Month" calendar items={months(books.map(b=>b.added))}/>
    <Ranked title="Formats" items={owned.map(b=>b.format)}/>
    <Ranked title="Publishers" items={owned.map(b=>b.publisher)}/>
  </>;
}
function ShelfSummary(){
  const {data,open,t}=useApp();
  const [sort,order]=useState(""), [list,view]=useState(false),[limit,show]=useState(30),[sortOpen,showSort]=useState(false);
  const groups=new Map();
  const copies=data.books.filter(b=>ownsCopy(b)&&media(b)==="physical");
  for(const b of copies){
    const key=b.shelf||"Unassigned";
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(b);
  }
  const orderMap=new Map((data.settings.shelfDisplayOrder||[]).map((x,i)=>[x,i]));
  let remaining=limit;
  return <>
    <View style={wrap}>
      <Button small tone="soft" onPress={()=>open("Organization",{kind:"shelves"})}>Virtual Bookshelf</Button>
      <Button small tone="soft" onPress={()=>open("Organization",{kind:"collections"})}>Custom Collections</Button>
    </View>
    <View style={{...row,justifyContent:"space-between"}}>
      <Button small tone="soft" onPress={()=>view(!list)}>{list?"Book Covers":"List View"}</Button>
      <Button small tone="soft" onPress={()=>showSort(true)}>Sort: {({"":"Title",author:"Author",series:"Series",recent:"Recently Added"})[sort]} ⌄</Button>
    </View>
    {sortOpen&&<PopupChoice label="Bookshelf Sort" options={[{id:"",name:"Title"},{id:"author",name:"Author"},{id:"series",name:"Series"},{id:"recent",name:"Recently Added"}]} value={sort} choose={order} close={()=>showSort(false)}/>}
    {!copies.length&&<Label>No owned physical books yet.</Label>}
    {[...groups].sort((a,b)=>(orderMap.get(a[0])??Infinity)-(orderMap.get(b[0])??Infinity)||a[0].localeCompare(b[0])).map(([name,books])=>{
      if(remaining<=0)return null;
      const rows=books.sort((a,b)=>sort==="recent"?String(b.added||"").localeCompare(String(a.added||"")):
        String(a[sort||"title"]||"").localeCompare(String(b[sort||"title"]||""))).slice(0,remaining);
      remaining-=rows.length;
      return <ShelfItem key={name} name={name==="Unassigned"?null:name} title={name+" · "+books.length}>
        <View style={list?{gap:5}:wrap}>{rows.map(book=>{
          const action=()=>open("Book Details",{id:book.id});
          return list?<BookRow key={book.id} book={book} small compact action={action}/>:
            <Pressable key={book.id} accessibilityRole="button" accessibilityLabel={book.title} onPress={action}><Cover book={book} width={62}/></Pressable>;
        })}</View>
      </ShelfItem>;
    })}
    {copies.length>limit&&<Button small tone="soft" onPress={()=>show(limit+30)}>Show More</Button>}
  </>;
}
function Drafts(){
 const {data,open,save,busy,t}=useApp();
 const [query,setQuery]=useState(""),[all,setAll]=useState(false),[limit,show]=useState(25),[editor,setEditor]=useState(null),[publication,setPublication]=useState(false);
 const drafts=data.bookMetadataDrafts||[];
 const books=data.books.filter(b=>!b.demo&&!b.sourceId);
 const rows=books.filter(b=>(all||drafts.some(d=>d.id===b.id))&&[b.title,b.author].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
 function edit(b){
  const d=drafts.find(x=>x.id===b.id),base=d?.base||draftBase(b);
  setEditor({id:b.id,title:b.title,base,values:{...base,...d?.changes},existing:d});
 }
 const close=()=>{setPublication(false);setEditor(null)};
 const labels={title:"Title",author:"Author",publisher:"Publisher",published:"Publication Date",genre:"Genres",language:"Language",edition:"Edition"};
 const current=editor&&books.find(b=>b.id===editor.id);
 const conflicts=editor?.existing&&current?draftConflicts(current,editor.existing):[];
 return <>
  <Card gap={5}>
   <View style={row}><Label bold style={{...fill,fontSize:18}}>Offline Book Drafts</Label><Label bold>{drafts.length} Saved</Label></View>
   <View style={row}><Button small tone="soft" onPress={()=>{setAll(!all);show(25)}}>{all?"Saved Drafts":"Create Draft"}</Button><Label style={{...fill,fontSize:12}}>Edits are staged until you apply them.</Label></View>
   <Field title="Find a Book" value={query} set={v=>{setQuery(v);show(25)}}/>
   {!rows.length&&<Label style={{fontSize:13}}>{all?"No matching books.":"No saved drafts."}</Label>}
   {rows.slice(0,limit).map(b=><View key={b.id} style={{...row,borderBottomWidth:1,borderColor:t.line,paddingVertical:3}}>
     <View style={fill}><Label bold style={{fontSize:13}}>{b.title}</Label><Label style={{fontSize:12}}>{b.author}</Label></View>
     <Button small tone="soft" onPress={()=>edit(b)}>{drafts.some(d=>d.id===b.id)?"Review":"Draft"}</Button>
   </View>)}
   {rows.length>limit&&<Button small tone="soft" onPress={()=>show(limit+25)}>Show More</Button>}
  </Card>
  {editor&&<Publication popup active={publication} value={editor.values.published} cancel={()=>setPublication(false)} apply={published=>{setEditor(e=>({...e,values:{...e.values,published}}));setPublication(false)}} fallback={<Popup title={editor.title} close={close}>
   {!!conflicts.length&&<><Label color={t.negative} bold>Changed since you saved: {conflicts.map(k=>labels[k]).join(", ")}</Label><Label style={{fontSize:12}}>Compare these values with the book before applying.</Label><Button small tone="soft" onPress={()=>{const base=draftBase(current);setEditor({...editor,base,values:{...base,...editor.existing.changes},existing:null})}}>Review Against Latest Book</Button></>}
   {draftFields.map(k=>k==="published"?<View key={k} style={row}><Label bold style={fill}>{labels[k]}</Label><Button compact tone="soft" icon="calendar" onPress={()=>setPublication(true)}>{publicationDateLabel(editor.values[k])}</Button></View>:<Field key={k} title={labels[k]} value={editor.values[k]} set={v=>setEditor(e=>({...e,values:{...e.values,[k]:v}}))}/>)}
   <Button small tone="save" disabled={busy} onPress={async()=>{if(await save(d=>stageDraft(d,editor.id,editor.base,editor.values)))close()}}>Save Draft</Button>
   <Button small tone="soft" disabled={busy||!editor.existing||!!conflicts.length||draftFields.some(k=>editor.values[k]!==({...editor.base,...editor.existing.changes})[k])} onPress={()=>Alert.alert("Apply draft?","Apply the saved metadata changes to this book?",[{text:"Cancel"},{text:"Apply",onPress:async()=>{if(await save(d=>applyDraft(d,editor.id,updateBook)))close()}}])}>Apply Draft</Button>
   {editor.existing&&<Button small tone="danger" disabled={busy} onPress={()=>Alert.alert("Discard draft?","Saved draft changes will be removed.",[{text:"Cancel"},{text:"Discard",style:"destructive",onPress:async()=>{if(await save(d=>discardDraft(d,editor.id)))close()}}])}>Discard Draft</Button>}
  </Popup>}/>}
  <Card gap={4}><View style={row}><Label bold style={fill}>Sharing & Invitations</Label><Label>{Object.keys(data.connectionDrafts||{}).length}</Label><Button small tone="soft" onPress={()=>open("Manage",{section:"sharing"})}>Open</Button></View><View style={{...row,borderTopWidth:1,borderColor:t.line,paddingTop:4}}><Label bold style={fill}>Borrowing & Lending</Label><Label>{Object.keys(data.loanDrafts||{}).length}</Label><Button small tone="soft" onPress={()=>open("Borrowing & Lending")}>Open</Button></View></Card>
 </>
}
export function HealthSections({Audit,Insurance,section}){
  const active=healthSections.includes(section)?section:healthSections[0];
  return <View style={fill}>
    {active==="Bookshelves"?<ShelfBody><ShelfSummary/></ShelfBody>:active==="Valuation"?<Insurance/>:<Body key={active}>
      {active===healthSections[0]?<Audit/>:active==="Insights"?<Insights/>:
        active==="Offline Drafts"?<Drafts/>:<Intelligence embeddedMode={active}/>}
    </Body>}
  </View>;
}
