import {userError} from "../port/userError";
import React from "react";
import {
  View,
  Image,
  Alert,
  Pressable,
  Linking,
  Text,
  useWindowDimensions,
} from "react-native";
import { choosePhoto } from "./choosePhoto";
import { Button, Label, Cover, useApp, fill, row } from "./ui";
import { hasBookCover } from "./rules";
import {Popup} from "./Popup";
import {openLibraryCovers} from "./openLibraryCoverService";
import {applyOpenLibraryCover,coverAttribution,openLibraryCover,canSuggestCover,displayCoverReference,personalBook} from "./openLibraryCovers";
import {decodedRetainedCover,mergeCurrentCoverChoices,markExplicitOpenLibraryChoice} from "./missingCoverRecovery";
import {policy,allowedCover,visibleCover,coverKey,directOpenLibrary} from "./providerPolicy";

export function CoverSourceLink({book}){
  const url=coverAttribution(book),{t}=useApp();
  if(!url)return null;
  return <Pressable accessibilityRole="link" accessibilityLabel="Cover source: Open Library"
    onPress={()=>Linking.openURL(url).catch(()=>Alert.alert("Unable to open Open Library"))}
    style={{minHeight:26,alignSelf:"flex-start",justifyContent:"center"}}>
    <Text style={{fontSize:12,color:t.ink,textDecorationLine:"underline"}}>Cover: Open Library ↗</Text>
  </Pressable>;
}
export async function selectImage(set) {
  try {
    const uri = await choosePhoto();
    if (uri) set(uri);
  } catch (e) {
    Alert.alert("Photo unavailable", userError(e,"The photo could not be loaded. Please try again.","TTC-PHOTO-001"));
  }
}
export function Enlarged() {
  const { route, back } = useApp();
  const { width, height } = useWindowDimensions();
  const [box, measure] = React.useState({ width, height: height * 0.5 });
  const size = Math.max(
    1,
    Math.min(width - 24, box.width - 18, (box.height - 18) / 1.46),
  );
  return (
    <View style={[fill, { padding: 8, gap: 6 }]}>
      <View
        style={[fill, { alignItems: "center", justifyContent: "center" }]}
        onLayout={(e) => measure(e.nativeEvent.layout)}
      >
        {route.signature ? (
          <Image
            source={{ uri: route.book.signaturePhoto }}
            accessibilityLabel="Signature Photo"
            resizeMode="contain"
            style={{ width: "100%", height: "100%" }}
          />
        ) : (
          <Cover book={route.book} width={size} />
        )}
      </View>
      <Button onPress={() => back()}>Close</Button>
    </View>
  );
}
export function Preview({ book, signature = false, compact=false }) {
  const { open } = useApp();
  const title = signature ? "Signature Photo" : "Cover Photo";
  const available = hasBookCover({
    cover: signature ? book.signaturePhoto : book.cover,
  });
  if (signature && !available) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={"View " + title}
      disabled={!available}
      onPress={() => open(title, { book, signature })}
    >
      {signature ? (
        <Image
          source={{ uri: book.signaturePhoto }}
          resizeMode="contain"
          style={{ width: "100%", height: compact?112:155 }}
        />
      ) : (
        <Cover book={book} width={compact?82:108} />
      )}
    </Pressable>
  );
}
export function PhotoButtons({ signature = false, book, patch, show, compact=false }) {
  const key = signature ? "signaturePhoto" : "cover";
  const label = signature ? "Signature Photo" : "Cover Photo";
  const onlineCover=!signature&&coverKey(book[key])==="openArt";
  return (
    <View style={compact?{...row,flexWrap:"wrap",gap:4}:{gap:5}}>
      <Button compact={compact} onPress={() => show({ signature })}>
        {signature ? "Take Signature Photo" : "Set Cover Photo"}
      </Button>
      <Button compact={compact}
        tone="soft"
        onPress={() => selectImage((source) => show({ source, signature, manualCrop: !signature }))}
      >
        {signature ? "Choose Photo" : "Choose Photo / Screenshot"}
      </Button>
      {!!book[key] && (
        <>
          <Button compact={compact}
            tone="soft"
            disabled={onlineCover}
            onPress={() => {if(!onlineCover)show({ source: book[key], signature, manualCrop: true });}}
          >
            Adjust Crop
          </Button>
          <Button compact={compact}
            tone="mutedDanger"
            onPress={() =>
              Alert.alert(
                "Remove " + label + "?",
                "Save this book to keep the change.",
                [
                  { text: "Cancel" },
                  { text: "Remove", onPress: () => patch({ [key]: "" }) },
                ],
              )
            }
          >
            Remove Photo
          </Button>
        </>
      )}
    </View>
  );
}

import {recoverArt,applyArt,findOnlineArt,hasCoverSearchIdentity} from "./catalogArt";
import {cleanISBN,validISBN} from "../port/core";
import {imageChoices,catalogImageChoices,catalogCoverFromProvider} from "./catalog";

export function CoverLookup({book,set,seed,automatic,attempted,correction,compact=false,loadedFoundCover,foundApproval,choosePersonal}) {
  const [status,report]=React.useState("");
  const [proposal,offer]=React.useState(null);
  const [choices,setChoices]=React.useState(null);
  const [choosing,setChoosing]=React.useState(false);
  const {t,data}=useApp();
  const request=React.useRef(null);
  const valid=validISBN(cleanISBN(book.isbn||"")) && !book.noISBN;
  const displayed=decodedRetainedCover(book,personalBook(data?.books,book.id),loadedFoundCover);
  const known=typeof book.cover==="string" && book.cover.startsWith("https:") && catalogCoverFromProvider(book.cover);
  const undo=correction?.current;
  const corrected=undo && undo.url===book.cover && undo.isbn===book.isbn;
  function accept(original,result){
    if(correction)correction.current=result.rectified ?
      {url:result.url,source:result.original,isbn:original.isbn}:null;
    set(current=>applyArt(current,original,result));
  }
  function stop(){
    request.current?.abort();
    request.current=null;
    report("");
    offer(null);
    setChoices(null);
    setChoosing(false);
  }
  async function pickOpenLibrary(original,result,controller,explicit=false){
    if(controller.signal.aborted||!(await policy()).openLibraryCoverDisplay||!await allowedCover(result.url)||controller.signal.aborted)return false;
    if(correction)correction.current=null;
    set(current=>{const next=applyOpenLibraryCover(current,original,result.url);
      return explicit&&next!==current?markExplicitOpenLibraryChoice(next,result.url):next;});
    return true;
  }
  async function find(auto=false){
    stop();
    const controller=request.current=new AbortController();
    const original=book;
    if(seed && seed.cover===book.cover && seed.isbn===book.isbn)
      catalogImageChoices.set(original,imageChoices(seed));
    report("Checking covers…");
    // The cover already visibly decoded for this saved book is a valid
    // current option. Do not make it depend on a fresh ISBN/edition search.
    if(!auto&&displayed){
      const flags=await policy().catch(()=>null);
      if(controller.signal.aborted)return;
      if(!flags?.openLibraryCoverDisplay){request.current=null;report("Cover source unavailable.");return;}
      report("");
      setChoices({original,hits:[displayed],controller});
      if(valid){
        const hits=await openLibraryCovers.findChoices(original,controller.signal).catch(()=>[]);
        if(controller.signal.aborted)return;
        setChoices(old=>old?.controller===controller?{...old,hits:mergeCurrentCoverChoices(displayed,hits)}:old);
      }
      return;
    }
    // The user's existing photo is never replaced automatically. Alternatives
    // within an exact ISBN are discovered only on an explicit cover search.
    if(valid){
      const flags=await policy().catch(()=>null);
      if(controller.signal.aborted)return;
      if(flags?.openLibraryCoverDisplay&&(!auto||canSuggestCover(original,flags))){
        if(auto){
          const hit=await openLibraryCovers.findDefault(original,controller.signal).catch(()=>null);
          if(controller.signal.aborted)return;
          if(hit&&await pickOpenLibrary(original,hit,controller)){
            request.current=null;report("");return;
          }
        }else{
          const hits=await openLibraryCovers.findChoices(original,controller.signal).catch(()=>[]);
          if(controller.signal.aborted)return;
          if(hits.length){report("");setChoices({original,hits,controller});return;}
        }
      }
    }
    const result=await (auto?recoverArt:findOnlineArt)(original,controller.signal).catch(()=>null);
    if(controller.signal.aborted)return;
    request.current=null;
    if(!result){report("No usable cover found.");return;}
    if(result.url===original.cover && !result.frame){
      report(auto?"":"This cover is already in use.");
      return;
    }
    report("");
    if(auto) accept(original,result);
    else offer({original,result});
  }
  React.useEffect(()=>{
    stop();
    if(automatic && attempted && !attempted.current && seed?.isbn===book.isbn &&
        seed?.cover===book.cover && (!book.cover||known) && (valid||known) && !directOpenLibrary(book.cover)){
      attempted.current=true;
      find(true);
    }
    return ()=>request.current?.abort();
  },[book.isbn,book.cover,book.noISBN,book.asin,book.title,book.author,book.format]);
  if(!hasCoverSearchIdentity(book)&&!known&&!corrected&&!displayed)return null;
  return (
    <View style={{gap:4}}>
      {corrected && <Button compact={compact} tone="soft" onPress={()=>{
        stop();
        correction.current=null;
        set(current=>applyArt(current,book,{url:undo.source}));
      }}>Use Uncropped Cover</Button>}
      {!!status && <Label>{status}</Label>}
      {!!choices&&<Popup title="Choose Cover" close={stop} actions={<Button compact tone="soft" onPress={stop}>Cancel</Button>}>
        <Label>{choices.hits.length>1?"Select the cover that matches your copy.":choices.hits[0].current?"Currently displayed cover.":"One cover found for this ISBN."}</Label>
        <View style={{flexDirection:"row",flexWrap:"wrap",justifyContent:"center",gap:8}}>
          {choices.hits.map((hit,i)=><Pressable key={hit.url} accessibilityRole="button"
            accessibilityLabel={(hit.current?"Current cover":"Use cover "+(i+1))+" for "+book.title}
            accessibilityState={{selected:hit.current||hit.url===book.cover,disabled:choosing}} disabled={choosing||(hit.current&&foundApproval?.available&&!foundApproval.canApply)}
            style={{borderWidth:1,borderColor:hit.current||hit.url===book.cover?t.green:t.line,borderRadius:9,padding:6,alignItems:"center",gap:3}}
            onPress={async()=>{
              setChoosing(true);
              try{
                if(hit.current){
                  const accepted=foundApproval?.available?await foundApproval.apply():true;
                  if(accepted)stop();else report("Cover was not applied. Try again.");
                  return;
                }
                const accepted=await pickOpenLibrary(choices.original,hit,choices.controller,true);
                if(!choices.controller.signal.aborted){stop();if(!accepted)report("Cover source unavailable.");}
              }catch{if(!choices.controller.signal.aborted){stop();report("Cover source unavailable.");}}
              finally{setChoosing(false);}
            }}>
            <Cover book={hit.current?book:applyOpenLibraryCover(book,choices.original,hit.url)} width={112}/>
            <Label style={{fontSize:11}}>{hit.current?(foundApproval?.available?"Apply Found Cover":"Current cover"):hit.url===book.cover?"Current cover":"Use cover "+(i+1)}</Label>
          </Pressable>)}
        </View>
        {choosePersonal&&<Button compact tone="soft" disabled={choosing} onPress={()=>{stop();choosePersonal()}}>Choose Photo / Screenshot</Button>}
        <CoverSourceLink book={{...book,cover:choices.hits[0].url}}/>
      </Popup>}
      {proposal ? <>
        <Cover book={applyArt(book,proposal.original,proposal.result)} width={104}/>
        <Button compact={compact} tone="save" onPress={()=>{
          accept(proposal.original,proposal.result);
          stop();
        }}>Use This Cover</Button>
        <Button compact={compact} tone="soft" onPress={stop}>Cancel</Button>
      </> : choices ? null : request.current ?
        <Button compact={compact} tone="soft" onPress={stop}>Cancel Cover Search</Button> :
        <Button compact={compact} tone="soft" onPress={()=>find(false)}>{(displayed||hasBookCover(book)&&visibleCover(displayCoverReference(book,data)))?"Choose Cover":"Find Cover Online"}</Button>}
    </View>
  );
}



