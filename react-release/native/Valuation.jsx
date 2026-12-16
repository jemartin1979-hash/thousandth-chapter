import React from "react";
import {Alert, Linking, View} from "react-native";
import {Button, Label, useApp} from "./ui";
import {canValueCopy} from "./rules";
import {replacementRequest, replacementEvidence, replacementOfferText,
  matchingReplacementQuote, insuranceValuationHistory} from "./records";

// Only consult the signed-in reader's own snapshot. Never spend a live quote
// allowance in private review, including when the reader requests a refresh.
export function priorEstimate(book,books) {
  const request=replacementRequest(book);
  if(!canValueCopy(book) || !request.isbn)return null;
  let newest=null;
  for(const copy of books){
    if(copy.demo || copy.sourceId || !canValueCopy(copy))continue;
    const current=replacementEvidence(copy);
    const history=insuranceValuationHistory(copy).map(h=>h.values.quote);
    for(const quote of [current,...history]){
      if(!matchingReplacementQuote(quote,request))continue;
      const date=Date.parse(quote.quotedAt);
      if(date>Date.now())continue;
      if(!newest || date>Date.parse(newest.quotedAt))newest=quote;
    }
  }
  return newest;
}
export function Offer({quote}) {
  if(!quote)return null;
  return <View style={{gap:5}}>
    <Label>{replacementOfferText(quote)}</Label>
    <Button small tone="soft" onPress={()=>Alert.alert("Open price source?",quote.url,[
      {text:"Cancel"},{text:"Open",onPress:()=>Linking.openURL(quote.url)
        .catch(()=>Alert.alert("Unable to open this link."))}
    ])}>View Price Source</Button>
  </View>;
}
export function Replacement({book,patch}) {
  const {data}=useApp();
  const request=replacementRequest(book);
  const saved=replacementEvidence(book);
  const key=JSON.stringify([book.id,book.isbn,book.edition,book.format,book.signed,
    book.firstEdition,book.arc,book.title,book.author,book.replacementValue]);
  const [review,set]=React.useState(null);
  React.useEffect(()=>set(null),[key]);
  const hit=review?.key===key ? review.quote : null;
  return <View style={{gap:4}}>
    {saved && <><Label bold>Recorded Estimate</Label><Offer quote={saved}/></>}
    {request.message ? <Label>{request.message}</Label> : <>
      <Label>Live pricing is unavailable. Saved prices may have changed.</Label>
      <Button compact tone="soft" onPress={()=>set({key,quote:priorEstimate(book,data.books)})}>
        Check Saved Estimates
      </Button>
      {review?.key===key && !hit && <Label>No saved offer matches this ISBN. Enter a replacement cost manually.</Label>}
      {hit && <>
        <Label bold>Previous Price for This ISBN</Label>
        <Offer quote={hit}/>
        <Button compact tone="save" onPress={()=>{
          if(review.key!==key || !matchingReplacementQuote(hit,replacementRequest(book)))return;
          patch({replacementQuote:{...hit},replacementValue:(hit.totalCents/100).toFixed(2)});
          set(null);
        }}>{"Use $"+(hit.totalCents/100).toFixed(2)+" Estimate"}</Button>
      </>}
    </>}
  </View>;
}
