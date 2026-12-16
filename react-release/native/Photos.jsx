import React from "react";
import {
  View,
  Image,
  Alert,
  Pressable,
  useWindowDimensions,
} from "react-native";
import { getDocumentAsync } from "expo-document-picker";
import { Button, Label, Cover, useApp, fill, row } from "./ui";
import { hasBookCover } from "./rules";
export async function selectImage(set) {
  try {
    const result = await getDocumentAsync({
      type: "image/*",
      multiple: false,
      copyToCacheDirectory: true,
    });
    if (result.canceled) return;
    const image = result.assets[0];
    if (!image?.uri || image.size > 22.5 * 1024 * 1024)
      throw Error("Choose a photo up to 22.5 MB.");
    set(image.uri);
  } catch (e) {
    Alert.alert("Photo unavailable", e.message);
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
  return (
    <View style={compact?{...row,flexWrap:"wrap",gap:4}:{gap:5}}>
      <Button compact={compact} onPress={() => show({ signature })}>
        {signature ? "Take Signature Photo" : "Set Cover Photo"}
      </Button>
      <Button compact={compact}
        tone="soft"
        onPress={() => selectImage((source) => show({ source, signature }))}
      >
        Choose Photo
      </Button>
      {!!book[key] && (
        <>
          <Button compact={compact}
            tone="soft"
            onPress={() => show({ source: book[key], signature })}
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

import {recoverArt,applyArt} from "./catalogArt";
import {cleanISBN,validISBN} from "../port/core";
import {imageChoices,catalogImageChoices,catalogCoverFromProvider} from "./catalog";

export function CoverLookup({book,set,seed,automatic,attempted,correction,compact=false}) {
  const [status,report]=React.useState("");
  const [proposal,offer]=React.useState(null);
  const request=React.useRef(null);
  const valid=validISBN(cleanISBN(book.isbn||"")) && !book.noISBN;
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
  }
  async function find(auto=false){
    stop();
    const controller=request.current=new AbortController();
    const original=book;
    if(seed && seed.cover===book.cover && seed.isbn===book.isbn)
      catalogImageChoices.set(original,imageChoices(seed));
    report("Checking covers…");
    const result=await recoverArt(original,controller.signal).catch(()=>null);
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
    if(automatic && !attempted.current && seed?.isbn===book.isbn &&
        seed?.cover===book.cover && (!book.cover||known) && (valid||known)){
      attempted.current=true;
      find(true);
    }
    return ()=>request.current?.abort();
  },[book.isbn,book.cover,book.noISBN]);
  if(!valid&&!known&&!corrected)return null;
  return (
    <View style={{gap:4}}>
      {corrected && <Button compact={compact} tone="soft" onPress={()=>{
        stop();
        correction.current=null;
        set(current=>applyArt(current,book,{url:undo.source}));
      }}>Use Uncropped Cover</Button>}
      {!!status && <Label>{status}</Label>}
      {proposal ? <>
        <Cover book={applyArt(book,proposal.original,proposal.result)} width={104}/>
        <Button compact={compact} tone="save" onPress={()=>{
          accept(proposal.original,proposal.result);
          stop();
        }}>Use This Cover</Button>
        <Button compact={compact} tone="soft" onPress={stop}>Cancel</Button>
      </> : request.current ?
        <Button compact={compact} tone="soft" onPress={stop}>Cancel Cover Search</Button> :
        <Button compact={compact} tone="soft" onPress={()=>find(false)}>Find Cover Online</Button>}
    </View>
  );
}
