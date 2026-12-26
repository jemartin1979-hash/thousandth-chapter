import React from "react";
import {View} from "react-native";
import {Body,Button,Card,Choices,Field,Label,Toggle,Cover,row,fill,useApp} from "./ui";
import {Select,formats} from "./Books";
import {exactISBN,existingISBNBooks} from "./existingISBN";
import {chooseSets,applySets} from "./setLinks";
import {bookSeed} from "./search";
import {updateBook,checkedISBN} from "./model";
export function QuickAdd(){
 const {route,data,save,busy,guard,back,replaceScan}=useApp();
 const [b,set]=React.useState(()=>({...bookSeed(route.seed||{},!!route.seed?.matchingLinks?.some(link=>link.source==="catalog"&&exactISBN(link.id)&&exactISBN(link.id)===exactISBN(route.seed.isbn))),format:formats.includes(route.seed?.format)?route.seed.format:"",owned:false,tbr:false,wishlist:false,status:"Not started",readings:[],rating:0,language:route.seed?.language||"English"}));
 const [dirty,mark]=React.useState(false),locked=React.useRef(false),alive=React.useRef(true);
 React.useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 guard.current=dirty?"dirty":null;
 const change=p=>{mark(true);set(v=>({...v,...p}))};
 const valid=!!b.title?.trim()&&!!b.format&&!!(b.owned||b.tbr||b.wishlist)&&(!b.isbn||checkedISBN(b.isbn));
 async function commit(){
  if(!valid||busy||locked.current)return;
  locked.current=true;
  try{
    const choices=await chooseSets(data,b);if(!choices||!alive.current)return;
    const id=Date.now().toString(36)+"-"+Math.random().toString(36).slice(2);
    const saved=await save(d=>{
      if(existingISBNBooks(d.books,b.isbn).length&&exactISBN(b.isbn)!==route.duplicateApprovedISBN)throw Error("This ISBN already exists. Return to search to review the existing book.");
      updateBook(d,{...b,id,added:new Date().toISOString()});applySets(d,id,choices);
    });
    if(saved&&alive.current)back(true);
  }finally{locked.current=false}
 }
 return <Body actions={<><Button compact tone="soft" onPress={()=>replaceScan("New Book",{...route,seed:b})} disabled={busy}>Full Details</Button><Button compact tone="save" disabled={!valid||busy} onPress={commit}>Save Book</Button></>}>
 <Card gap={6}>
   <View style={row}><Cover book={b} width={68}/><View style={fill}><Field title="Title" value={b.title} set={title=>change({title})}/><Field title="Author" value={b.author} set={author=>change({author})}/></View></View>
   {!!b.isbn&&<Label>ISBN: {b.isbn}</Label>}
   <Select title="Format" options={formats} value={b.format} all="Choose Format" set={format=>change({format})}/>
   <Toggle title="Owned" on={b.owned} set={owned=>change(owned?{owned,wishlist:false}:{owned})}/>
   <Toggle title="To Be Read" on={b.tbr} set={tbr=>change({tbr})}/>
   <Toggle title="Wishlist" on={b.wishlist} set={wishlist=>change(wishlist?{wishlist,owned:false}:{wishlist})}/>
   <Label style={{fontSize:12}}>Choose at least one collection. You can edit additional details later.</Label>
 </Card></Body>
}
