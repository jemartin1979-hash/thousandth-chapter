import {LookupNotice,OnlineBookSearch} from "./LookupNotice";
import {ownsCopy} from "./rules";
import React,{useState,useEffect,useRef,useMemo} from "react";
import {View,Alert} from "react-native";
import {Body,Card,Label,Button,Field,ScanSearchField,wrap,row,fill,useApp} from "./ui";
import {SymbolIcon} from "./Symbols";
import {PremiumPreview} from "./PremiumPreview";
import {shoppingEdition} from "./search";
import {today} from "./model";
import {newTrip,recordScan,tripIndex,checkEdition,seriesGaps,edition,isbnKey,cents,dollars,summary} from "./shopping";

export function ShoppingSample(){
  const [sample,next]=useState(0);
  const [compare,change]=useState(false);
  return <Body><Card title="Before You Buy · Premium">
    <Label>Try a sample shopping check. Your library and saved scans stay untouched.</Label>
    <Label big literary>{sample?"A Garden of Secrets":"The Last Lighthouse"}</Label>
    <Label>{sample?"Paperback · You own this edition":"Hardcover · You own the Kindle edition"}</Label>
    {compare&&<Label>{sample?"Your paperback is on Shelf 3. This ISBN matches your copy.":"Your Kindle edition is from 2024. The scanned hardcover is from 2026. You own the preceding three volumes."}</Label>}
    <View style={wrap}><Button onPress={()=>change(!compare)}>{compare?"Hide Comparison":"Compare Editions"}</Button>
    <Button onPress={()=>{next(1-sample);change(false)}}>Scan Next Sample</Button></View>
  </Card><Card title="Shop with your library"><Label>Premium includes live ISBN checks, a shopping cart and shared library searches.</Label><PremiumPreview/></Card></Body>;
}
function Money({title,value,set}){
  return <><Field compact numeric keyboardType="decimal-pad" title={title} value={value} set={set} placeholder="Optional" maxLength={10}/>
    {!!value&&cents(value)===null&&<Label>Enter a dollar amount with up to two decimal places.</Label>}</>;
}
function Totals({trip}){
  const {amount,unknown}=summary(trip.cart),used=amount+trip.spent,limit=cents(trip.budget),saving=summary(trip.skipped);
  return <>
    <View style={row}><Label bold style={fill}>Cart · {trip.cart.size} selected</Label><Label big>{dollars(amount)}</Label></View>
    {!!trip.purchases&&<Label>Purchased · {trip.purchases} · {dollars(trip.spent)}</Label>}
    {!!(unknown+trip.unpriced)&&<Label>Missing or invalid prices excluded · {unknown+trip.unpriced}</Label>}
    {limit!==null&&<Label>{dollars(Math.abs(limit-used))} {limit<used?"over budget":"remaining"} before tax</Label>}
    {!!trip.skipped.size&&<Label>Duplicates skipped · {trip.skipped.size} · {dollars(saving.amount)} in potential savings</Label>}
  </>;
}
function Gaps({index,settings,book}){
  const sets=useMemo(()=>seriesGaps(index,settings,book),[index,settings,book.isbn,book.title,book.author]);
  return sets.slice(0,5).map(s=><Card key={s.id} title={s.name}>
    <Label>{s.listed-s.missing.length} of {s.listed} listed volumes owned</Label>
    {!!s.missing.length&&<Label>Missing · {s.missing.slice(0,5).join(", ")}{s.missing.length>5?" …":""}</Label>}
  </Card>);
}
export function Shop(){
  const {limited,readOnly,startupPending,trip}=useApp();
  if(readOnly||startupPending)return <Body><Label>Waiting for library access.</Label></Body>;
  if(limited||!trip)return <ShoppingSample/>;
  return <Shopping/>;
}
function Shopping(){
  const {trip,account,route,open,remember,data,t,nextShoppingScan}=useApp();
  const {items,cart,skipped}=trip;
  const index=tripIndex(trip,data.books);
  const [text,type]=useState(""),[message,say]=useState(""),[loading,wait]=useState(false);
  const [,tick]=useState(0),refresh=()=>tick(v=>v+1);
  const pending=useRef(null);
  useEffect(()=>()=>{pending.current?.abort();pending.current=null},[account,trip]);
  const key=route.shopISBN,item=items.get(key),book=item?.book;
  function show(code){
    missing("");pending.current?.abort();pending.current=null;wait(false);say("");
    const entry=recordScan(trip,code,index);
    if(!entry)return say(isbnKey(code)?"Trip full. Finish this trip before checking more books.":"Check the ISBN and try again.");
    type("");
    const params={shopISBN:entry.book.isbn};
    if(route.name==="Before You Buy")remember(params);
    else open("Before You Buy",params);
  }
  const [miss,missing]=useState("");
  async function lookup(){
    if(pending.current||!item)return;
    const ctl=pending.current=new AbortController();
    wait(true);say("");missing("");
    try{
      const hit=await shoppingEdition(account,key,ctl.signal);
      if(ctl.signal.aborted||items.get(key)!==item)return;
      if(!hit){missing(key);return say("No confirmed edition. Enter the title and author to compare locally.")}
      item.book=edition(key,hit);refresh();
    }catch{if(!ctl.signal.aborted)say("Lookup unavailable. You can still check your personal library.")}
    finally{if(pending.current===ctl){pending.current=null;wait(false)}}
  }
  const field=<>
    <ScanSearchField scanLabel="Scan a Barcode" title="Scan or enter ISBN" value={text} set={type} onScan={show} onSubmitEditing={()=>show(text)} autoCorrect={false} maxLength={24} placeholder="ISBN-10 or ISBN-13"/>
    <Button disabled={!text.trim()} onPress={()=>show(text)}>Check My Library</Button>
    {!!message&&<Label color={t.negative}>{message}</Label>}
  </>;
  const goCart=()=>open("Shopping Cart");

  const price=(entry,label="Store price ($)")=><Money title={label} value={entry.price} set={v=>{entry.price=v;refresh()}}/>;
  const cartButton=<Button onPress={goCart}>Cart ({cart.size})</Button>;
  const scanNext=<Button onPress={nextShoppingScan}>Scan Next Book</Button>;
  const history=route.name==="Shopping Trip"||route.name==="Shopping History"?[...items.values()].reverse():[];
  const listing=entry=><View key={entry.book.isbn} style={row}><View style={fill}>
      <Label bold>{entry.book.title||entry.book.isbn}</Label><Label>{entry.book.format||"Edition"} · {cart.has(entry.book.isbn)?"In cart":skipped.has(entry.book.isbn)?"Skipped":entry.purchased?"Purchased":"Checked"}</Label>
    </View><Button onPress={()=>show(entry.book.isbn)}>View</Button></View>;
  if(route.name==="Shopping History")return <Body actions={<>{scanNext}{cartButton}</>}>
    <Card title="This shopping trip">{history.length?history.map(listing):<Label>No books checked yet.</Label>}</Card>
  </Body>;
  if(route.name==="Shopping Cart")return <Body actions={scanNext}>
    <Card title="Shopping budget"><Money title="Trip budget ($)" value={trip.budget} set={v=>{trip.budget=v;refresh()}}/><Totals trip={trip}/></Card>
    <Label>{cart.size?"Review and save each purchase. Only a successful library save removes it from the cart.":"Your cart is empty."}</Label>
    {[...cart].map(([code,entry])=>{
      const match=checkEdition(index,entry.book),cost=cents(entry.price);
      const review=()=>{
        const seed={...entry.book,owned:true,wishlist:false,acquired:today(),...(cost===null?{}:{price:cost/100})};
        if(match.wish&&!match.owned.length)return open("Edit Book",{id:match.wish.id,shopPurchase:code});
        const add=()=>open("New Book",{seed,shopPurchase:code});
        if(match.owned.length)return Alert.alert("Already owned","Save an additional copy of this edition?",[{text:"Cancel",style:"cancel"},{text:"Add Another Copy",onPress:add}]);
        add();
      };
      return <Card key={code} title={entry.book.title||"Unidentified edition"}>
        <Label>{code} · {entry.book.format||"Confirm format"}</Label>
        {!!match.owned.length&&<Label bold color={t.negative}>You already own this edition.</Label>}
        {price(entry)}
        <View style={wrap}><Button disabled={!!entry.price&&cost===null} onPress={review}>{match.wish&&!match.owned.length?"Review Wishlist Purchase":"Review Purchase"}</Button>
        <Button tone="mutedDanger" onPress={()=>{cart.delete(code);refresh()}}>Remove</Button></View>
      </Card>
    })}
  </Body>;
  if(route.name==="Before You Buy"){
    if(!book)return <Body actions={cartButton}><Card title="Check a book"><LookupNotice screen="shopping"/>{field}
      <Label>Checking a book never adds it to your library.</Label>
    </Card></Body>;
    const {exact,related,owned,wish}=checkEdition(index,book);
    const local=owned.length?"You own this edition":exact.length?"In your records · no owned ISBN match":related.length?"Possible other edition":"No exact ISBN in your library";
    const matchRow=b=><View key={b.id} style={row}><View style={fill}>
      <Label bold>{b.title}</Label>
      <Label>{[b.format,b.borrowed?"Borrowed":ownsCopy(b)?"Owned":b.wishlist?"Wishlist":"Recorded",b.shelf,b.signed?"Signed":"",b.status==="Finished"?"Read":"",b.rating?b.rating+" / 5":"",typeof b.price==="number"?dollars(Math.round(b.price*100)):""].filter(Boolean).join(" · ")}</Label>
    </View><Button onPress={()=>open("Book Details",{id:b.id})}>Details</Button></View>;
    return <Body actions={<>{scanNext}{cartButton}</>}>
      <Card><View style={row}><SymbolIcon name="Before You Buy" size={30} color={t.accentInk}/><View style={fill}>
        <Label big literary>{book.title||"Scanned edition"}</Label>
        {!!book.author&&<Label>{book.author}</Label>}<Label>{book.format||"Format unconfirmed"} · {key}</Label>
      </View></View>
      <Label bold color={owned.length?t.negative:t.accentInk}>{local}</Label>
      {!book.title&&<><LookupNotice screen="shopping"/><Button disabled={loading} onPress={lookup}>{loading?"Checking…":"Look Up Edition Online"}</Button>
        {miss===key&&<OnlineBookSearch query={key}/>}
        <Label>Online lookup sends this ISBN to book search services. Enter details below to stay offline.</Label></>}
      {(!book.title||item.manual)&&<Field title="Book title" value={book.title||""} editable={!loading} maxLength={300} set={v=>{item.manual=true;book.title=v;refresh()}}/>}
      {(!book.author||item.manual)&&<Field title="Author" value={book.author||""} editable={!loading} maxLength={200} set={v=>{item.manual=true;book.author=v;refresh()}}/>}
      {!!message&&<Label color={t.negative}>{message}</Label>}
      {price(item)}
      <View style={wrap}>
        {cart.has(key)?<Button onPress={goCart}>View Cart</Button>:<Button disabled={loading} onPress={()=>{skipped.delete(key);cart.set(key,item);refresh()}}>Add to Cart</Button>}
        {!!owned.length&&!cart.has(key)&&<Button disabled={!skipped.has(key)&&!(cents(item.price)>0)} onPress={()=>{if(skipped.has(key))skipped.delete(key);else skipped.set(key,{price:item.price});refresh()}}>{skipped.has(key)?"Undo Skip":"Skip Duplicate"}</Button>}
        {!wish&&!owned.length&&<Button disabled={loading} onPress={()=>open("New Book",{seed:{...book,owned:false,wishlist:true}})}>Add to Wishlist</Button>}
      </View>
      {!!owned.length&&!skipped.has(key)&&!cart.has(key)&&<Label>Enter a price to record a duplicate you decided to skip.</Label>}
      </Card>
      {!!exact.length&&<Card title={"This ISBN · "+exact.length}>{exact.slice(0,8).map(matchRow)}</Card>}
      {!!related.length&&<Card title="Compare Editions"><Label>Same title and author. Confirm the edition before purchasing.</Label>{related.slice(0,8).map(matchRow)}</Card>}
      <Gaps index={index} settings={data.settings} book={book}/>
      <Card title="Connected Libraries"><Label>Check shared copies and borrowing options using your current permissions.</Label>
        <Button onPress={()=>open("Library",{filters:{source:"shared",search:book.title||key}})}>Check Shared Libraries</Button>
      </Card>
    </Body>;
  }
  return <Body actions={<>{cartButton}<Button onPress={()=>open("Shopping History")}>History ({items.size})</Button></>}>
    <Card><View style={row}><SymbolIcon name="Before You Buy" size={28} color={t.accentInk}/><View style={fill}><Label big>Before You Buy</Label><Label>Check your collection before buying a copy.</Label></View></View>
      {field}
    </Card>
    <Card title="Shopping trip"><Totals trip={trip}/>
      <Button onPress={goCart}>Cart & Budget</Button>
      {!!(items.size||trip.budget)&&<Button tone="mutedDanger" onPress={()=>Alert.alert("End this trip?","Clear the cart, budget and scan history? Saved books will stay in your library.",[{text:"Cancel",style:"cancel"},{text:"End Trip",onPress:()=>{Object.assign(trip,newTrip());refresh()}}])}>End Trip</Button>}
      <Label>Trip details stay in memory until you close the app, sign out or end the trip.</Label>
    </Card>
    <LookupNotice screen="shopping"/>
    <Card title="Find your next book">
      <View style={wrap}><Button onPress={()=>open("Library",{filters:{mode:"wishlist"}})}>My Wishlist</Button>
      <Button onPress={()=>open("Organization",{kind:"missingSetBooks"})}>Complete My Series</Button></View>
    </Card>
    {!!history.length&&<Card title="Recently checked">{history.slice(0,4).map(listing)}</Card>}
  </Body>;
}
