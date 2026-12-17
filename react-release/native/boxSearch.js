import {cleanISBN,isbnSearchMatch} from "../port/core";
import {seriesState,setKind} from "./rules";

export function boxSearchText(value){
  return String(value??"").normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}]/gu," ").replace(/\s+/g," ").trim();
}
export function matchingBoxedSets(settings,query){
  const q=boxSearchText(query);
  if(!q)return [];
  const raw=String(query??"").trim();
  const digits=/^[0-9Xx\s-]+$/.test(raw)?cleanISBN(raw):"";
  return seriesState(settings).filter(set=>setKind(set)==="box"&&(
    boxSearchText(set.name).includes(q)||
    isbnSearchMatch(raw,set.isbn)||
    (digits.length>=3&&cleanISBN(set.isbn||"").includes(digits))
  ));
}
