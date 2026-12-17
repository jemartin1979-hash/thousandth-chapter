import React from "react";
import {View,Pressable} from "react-native";
import {Body,Card,Label,Button,Cover,useApp,row,fill} from "./ui";
import {DetailField,DetailValue} from "./DetailField";
import {ISBNLine,ASINLine} from "./ISBNLine";
import {seriesState,setKind,ownsCopy,supportsASIN} from "./rules";
import {durationText,media} from "../port/core";

// The saved checklist is the source of truth. Older books may have only the
// boxedSet name; offer a view only if it resolves to exactly one saved box.
export function setsForBook(settings,book){
  const all=seriesState(settings);
  const linked=all.filter(s=>s.members.some(m=>m?.bookId===book.id));
  const name=String(book.boxedSet||"").trim().toLowerCase();
  if(!name||linked.some(s=>setKind(s)==="box"))return linked;
  const matches=all.filter(s=>setKind(s)==="box"&&s.name.trim().toLowerCase()===name);
  return matches.length===1?[...linked,matches[0]]:linked;
}

export function setDetailRoute(set){
  return setKind(set)==="box"?"Boxed Set Details":"Series / Boxed Set";
}

export function memberRows(set,books){
  const byId=new Map(books.map(b=>[b.id,b]));
  return (set.members||[]).map((member,index)=>{
    const book=member?.bookId?byId.get(member.bookId):null;
    const text=key=>String(book?.[key]||member?.[key]||"");
    const status=book?(ownsCopy(book)?"Owned":book.borrowed?"Borrowed":book.wishlist?"Wishlist":"Linked"):"Missing";
    return {key:String(member?.id||"member")+":"+index,book,
      title:text("title")||"Unknown title",author:text("author"),isbn:text("isbn"),
      volume:text("volume"),status};
  });
}

function Info({title,value}){
  return value!==null&&value!==undefined&&String(value).trim()
    ?<DetailField title={title}><DetailValue value={value}/></DetailField>:null;
}

function MemberInfo({entry}){
  const {open,t}=useApp(),{book,title,author,isbn,volume,status}=entry;
  const info=(
    <View style={{gap:4}}>
      <View style={{...row,alignItems:"flex-start"}}>
        {book&&<Cover book={book} width={62} compactProgress />}
        <View style={{...fill,gap:4}}>
          <View style={{...row,alignItems:"flex-start"}}>
            <Label big literary style={{...fill,fontSize:16}}>{title}</Label>
            {!!book&&<Label color={t.accentInk||t.ink}>›</Label>}
          </View>
          {!!author&&<Label>{author}</Label>}
          <Label bold color={status==="Owned"?t.positive:status==="Missing"?t.negative:t.ink}>{status}</Label>
        </View>
      </View>
      {!!isbn&&<DetailField title="ISBN" identifier><ISBNLine compact detail value={isbn}/></DetailField>}
      {!!book?.asin&&supportsASIN(book)&&<DetailField title="ASIN" identifier><ASINLine compact detail value={book.asin}/></DetailField>}
      <Info title="Volume" value={volume}/>
      <Info title="Format" value={book?.format}/>
      <Info title="Reading Status" value={book?.status}/>
      {book&&media(book)==="audio"
        ?<Info title="Duration" value={Number(book.durationMinutes)>0?durationText(book.durationMinutes):null}/>
        :<Info title="Total Pages" value={Number(book?.pages)>0?book.pages:null}/>}
    </View>
  );
  // Unlinked members remain visible but cannot open a fictitious book record.
  return <Card compact gap={4}>{book?<Pressable testID="boxed-member-open" accessibilityRole="button"
    accessibilityLabel={"View Book Details · "+title} onPress={()=>open("Book Details",{id:book.id})}>{info}</Pressable>:info}</Card>;
}

export function BoxedSetDetails(){
  const {route,data,open,limited,readOnly,startupPending,t}=useApp();
  const set=!limited&&!readOnly&&seriesState(data.settings).find(s=>s.id===route.id&&setKind(s)==="box");
  if(!set)return <Body compact><Card compact><Label>Boxed set no longer available.</Label></Card></Body>;
  const members=memberRows(set,data.books);
  const owned=members.filter(m=>m.status==="Owned").length;
  return <Body compact actions={!startupPending&&<Button compact icon="edit" onPress={()=>open("Edit Boxed Set",{id:set.id,fromBoxedSetDetails:true})}>Edit Boxed Set</Button>}>
    <Card compact gap={5}>
      <Label big literary style={{fontSize:20}}>{set.name}</Label>
      <Info title="Author" value={set.author}/>
      {!!set.isbn&&<DetailField title="ISBN" identifier><ISBNLine compact detail value={set.isbn}/></DetailField>}
      <Info title="Books in Set" value={members.length}/>
      <Info title="Owned" value={owned+" of "+members.length}/>
      {!set.contentsConfirmed&&<Label style={{fontSize:12}}>Contents not confirmed</Label>}
      {set.contentsConfirmed&&members.length>0&&owned===members.length&&<Label bold color={t.positive}>Complete Set ✓</Label>}
    </Card>
    <Label big>Books in This Set</Label>
    {!members.length&&<Card compact><Label>No books listed yet.</Label></Card>}
    {members.map(entry=><MemberInfo key={entry.key} entry={entry}/>)}
  </Body>;
}
