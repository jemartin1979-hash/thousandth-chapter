import {File,Paths} from "expo-file-system";
import {Image} from "react-native";
import {manipulateAsync,SaveFormat} from "expo-image-manipulator";
import jpeg from "jpeg-js";
import {rectifyCover} from "../port/camera/geometry";
import {toByteArray,fromByteArray} from "base64-js";
import {validISBN,cleanISBN,normISBN} from "../port/core";
import {withCover} from "../port/camera/draft";
import {bounded} from "./search";
import {catalogPerspectiveQuad,imageChoices,catalogCoverFromProvider,largerCatalogCover,
  catalogCoverFrame,googleCoverPlaceholder,publisherCoverPlaceholder} from "./catalog";

const publisher="https://images.penguinrandomhouse.com/cover/";
const acceptable=url=>catalogCoverFromProvider(url) ||
  (typeof url==="string" && /^https:\/\/images\.penguinrandomhouse\.com\/cover\/97[89]\d{10}$/.test(url)?url:"");

export function measureCover(url,width,height,sample) {
  if (width<32 || height<32 || width>100000 || height>100000) return null;
  const {data,width:w,height:h}=sample;
  if (w<12 || h<16 || data.length!==4*w*h) return null;
  if (url.startsWith(publisher) && publisherCoverPlaceholder(data,w,h)) return null;
  if (/^https:\/\/books\.google(?:usercontent)?\.com\//.test(url) && googleCoverPlaceholder(data,w,h)) return null;
  const bounds=catalogCoverFrame(data,w,h);
  let frame=null;
  if(bounds){
    const x=Math.floor(bounds.x*width/w), y=Math.floor(bounds.y*height/h);
    frame={x,y,width,height,w:Math.ceil((bounds.x+bounds.w)*width/w)-x,
      h:Math.ceil((bounds.y+bounds.h)*height/h)-y};
  }
  return {url,size:width*height,frame};
}

// Correct only an isolated, skewed cover, using the same margins as v1.24.3.
export async function straighten(hit,sample,source,signal) {
  if(!hit || signal.aborted)return null;
  try {
    const points=catalogPerspectiveQuad(sample.data,sample.width,sample.height);
    if(!points)return hit;
    const full=await source();
    if(signal.aborted)return null;
    const corrected=rectifyCover(full,points,false);
    const bytes=jpeg.encode(corrected,83).data;
    if(bytes.length<299980){
      const url="data:image/jpeg;base64,"+fromByteArray(bytes);
      if(url.length<400000)return {...hit,url,original:hit.url,frame:null,rectified:true};
    }
  } catch {
    // An optional correction must never discard a usable original.
  }
  return signal.aborted?null:hit;
}

async function inspect(url,signal) {
  const response=await fetch(url,{signal,credentials:"omit"});
  const limit=8*1024*1024;
  if(!response.ok || Number(response.headers.get("content-length"))>limit) return null;
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(!bytes.length || bytes.length>limit || signal.aborted) return null;
  const ext=bytes[0]===255&&bytes[1]===216?"jpg":bytes[0]===137&&bytes[1]===80?"png":
    bytes[0]===82&&bytes[8]===87?"webp":null;
  if(!ext)return null;
  const file=new File(Paths.cache,"ttc-art-"+Date.now()+"-"+Math.random().toString(36).slice(2)+"."+ext);
  let small,full;
  try {
    file.create();
    file.write(bytes);
    const {width,height}=await Image.getSize(file.uri);
    if(signal.aborted || Math.min(width,height)<32 || width*height>24000000)return null;
    const scale=Math.min(1,240/Math.max(width,height));
    small=await manipulateAsync(file.uri,[{resize:{width:Math.round(width*scale),height:Math.round(height*scale)}}],
      {format:SaveFormat.JPEG,compress:1,base64:true});
    if(signal.aborted)return null;
    const sample=jpeg.decode(toByteArray(small.base64),{useTArray:true,maxResolutionInMP:1,maxMemoryUsageInMB:24});
    const hit=measureCover(url,width,height,sample);
    return await straighten(hit,sample,async()=>{
      if(Math.max(width,height)<=240)return sample;
      const ratio=Math.min(1,1600/Math.max(width,height));
      full=await manipulateAsync(file.uri,[{resize:{
        width:Math.round(width*ratio),height:Math.round(height*ratio)
      }}],{format:SaveFormat.JPEG,compress:0.96,base64:true});
      if(signal.aborted)return null;
      return jpeg.decode(toByteArray(full.base64),{useTArray:true,maxResolutionInMP:4,maxMemoryUsageInMB:100});
    },signal);
  } finally {
    for(const uri of [file.uri,small?.uri,full?.uri]) if(uri)try{new File(uri).delete()}catch{}
  }
}

export async function recoverArt(book,signal,probe=inspect){
  const seen=new Set();
  let best=null;
  async function check(url){
    if(!url || seen.has(url) || signal.aborted || seen.size>=8)return;
    seen.add(url);
    const hit=await bounded(child=>probe(url,child),signal,4000).catch(()=>null);
    if(!signal.aborted && hit && (!best || hit.size>best.size)) best=hit;
  }
  for(const raw of imageChoices(book)){
    const url=acceptable(raw);
    if(!url)continue;
    let large;
    try{large=largerCatalogCover(url)}catch{}
    await check(large);
    if(!best)await check(url);
    if(best?.size>=240000 || signal.aborted)break;
  }
  const isbn=cleanISBN(book.isbn||"");
  if(validISBN(isbn) && !signal.aborted && (!best || best.size<240000)){
    const id=normISBN(isbn);
    await check("https://covers.openlibrary.org/b/isbn/"+id+"-L.jpg?default=false");
    if(!best)await check(publisher+id);
  }
  return signal.aborted?null:best;
}

export function applyArt(current,original,choice){
  if(!choice || current.isbn!==original.isbn || current.cover!==original.cover ||
    current.noISBN!==original.noISBN || current.id!==original.id)return current;
  const next=withCover(current,choice.url);
  if(choice.frame)next.catalogCoverFrame=choice.frame;
  return next;
}
