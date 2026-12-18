import React,{useEffect,useRef,useState} from "react";
import {View,Text,Pressable} from "react-native";
import {CameraIcon} from "./Controls";
import {resolveCodes} from "./feedback";
export default function ISBNScanner({onScan,onClose,continuous=false,accent="#6e538e"}){
 const video=useRef(null),busy=useRef(false),last=useRef(""),[message,setMessage]=useState("Starting camera…");
 useEffect(()=>{
  let active=true,stream,timer;
  async function start(){
   if(!navigator.mediaDevices?.getUserMedia||!window.BarcodeDetector){setMessage("Barcode scanning is not supported in this browser. Enter the ISBN manually.");return}
   try{
    const supported=typeof window.BarcodeDetector.getSupportedFormats==="function"?await window.BarcodeDetector.getSupportedFormats():["ean_13"];
    const formats=["ean_13","code_39","code_128"].filter(x=>supported.includes(x));
    if(!formats.length)throw Error("No supported book barcodes");
    const detector=new window.BarcodeDetector({formats});
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false});
    if(!active){stream.getTracks().forEach(t=>t.stop());return}
    video.current.srcObject=stream;await video.current.play();setMessage("Align ISBN Barcode");
    async function tick(){
     if(!active)return;
     try{
      if(!busy.current&&video.current?.readyState>=2){
       const results=await detector.detect(video.current);
       const {isbn}=resolveCodes(results.map(x=>({value:x.rawValue})));
       if(!active)return;
       if(!isbn)last.current="";
       else if(last.current!==isbn){last.current=isbn;busy.current=true;setMessage("ISBN Scanned: "+isbn);
        try{await onScan(isbn);if(continuous&&active){busy.current=false;setMessage("Align ISBN Barcode")}}
        catch{busy.current=false;last.current="";if(active)setMessage("Could not read book · Try Again")}}
      }
     }catch{if(active)setMessage("Unable to scan. Enter the ISBN manually.")}
     if(active)timer=setTimeout(tick,200);
    }tick();
   }catch{if(active)setMessage("Camera unavailable. Allow access or enter the ISBN manually.")}
  }start();
  return()=>{active=false;clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop())};
 },[]);
 return <View style={{flex:1,minHeight:180,backgroundColor:"#19171c",borderRadius:10,overflow:"hidden"}}>
  <video ref={video} playsInline muted style={{width:"100%",height:"100%",position:"absolute",objectFit:"cover"}}/>
  <View pointerEvents="none" style={{position:"absolute",left:"8%",right:"8%",top:"48%",height:2,backgroundColor:"#ff5353"}}/>
  <View style={{position:"absolute",right:5,top:5}}><CameraIcon name="close" label="Close Scanner" onPress={onClose}/></View>
  <Text style={{position:"absolute",bottom:8,alignSelf:"center",color:"white",textAlign:"center",backgroundColor:"#19171cbd",padding:6,borderRadius:12}}>{message}</Text>
 </View>
}
