import React,{useEffect,useMemo,useState,useCallback,useRef} from "react";
import {useApp,Label,Body} from "./ui";
import {LibraryPagination} from "./LibraryPagination";
import {health,healthPage,COVER_HEALTH_PAGE_SIZE} from "./health";
import {coverPolicyKnown} from "./missingCoverRecovery";
import {policy,currentProviderPolicy,subscribeProviderPolicy} from "./providerPolicy";
import {usePageScroll,pageScrollKey} from "./pageScroll";
import {MissingCoverReview} from "./MissingCoverReview";

// This is a normal stack destination, not a popup on Collection Health.
// The editor can be pushed without clearing the source route/page.
export function MissingCovers(){
 const {data,route,remember,scrollPositions}=useApp();
 const [flags,setFlags]=useState(()=>currentProviderPolicy());
 const [status,setStatus]=useState(()=>coverPolicyKnown(currentProviderPolicy())?"ready":"checking");
 const live=useRef(true);
 const accept=useCallback(next=>{
  if(!live.current)return;
  if(coverPolicyKnown(next)){setFlags(next);setStatus("ready");}
  else setStatus("unavailable");
 },[]);
 useEffect(()=>{
  live.current=true;
  const unsubscribe=subscribeProviderPolicy(()=>accept(currentProviderPolicy()));
  // This uses the existing coalesced policy cache, never a per-book database query.
  policy().then(accept).catch(()=>accept(null));
  return()=>{live.current=false;unsubscribe();};
 },[accept]);
 const field=useMemo(()=>health(data,flags).fields.find(f=>f.k==="cover")||{k:"cover",missing:[]},[data,flags]);
 const {rows,current,pages}=useMemo(()=>healthPage(field,route.healthPage),[field,route.healthPage]);
 const ready=coverPolicyKnown(flags)||status==="unavailable";
 const scroll=usePageScroll(scrollPositions,pageScrollKey(route),{list:true,ready});
 // Clamp the remembered page if applying covers removes the final page.
 useEffect(()=>{if(ready&&route.healthPage!=null&&route.healthPage!==current)remember({healthPage:current});},[current,route.healthPage,ready]);
 if(!ready)return <Body><Label>Checking cover availability…</Label></Body>;
 const pager=({disabled,onChange})=><LibraryPagination id="missing-covers-pagination" page={current+1} pages={pages} start={rows.length?current*COVER_HEALTH_PAGE_SIZE+1:0} end={current*COVER_HEALTH_PAGE_SIZE+rows.length} total={field.missing.length} disabled={disabled} onChange={n=>{if(n===current+1)return;onChange();scroll.reset();remember({healthPage:n-1});}}/>;
 return <MissingCoverReview field={field} rows={rows} page={current} pager={pager} scrollProps={scroll.props} flags={flags} onPolicy={accept} policyUnavailable={status==="unavailable"}/>;
}
