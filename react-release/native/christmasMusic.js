import {useEffect,useRef,useState} from "react";
import {AppState,Platform} from "react-native";
import {Asset} from "expo-asset";
import {createAudioPlayer,setAudioModeAsync} from "expo-audio";

const song=require("./silent-night.mp3");
const volume=.32;

// The song is part of the app bundle. No streaming, permissions or cloud reads.
export function createChristmasMusic(onPlaying){
  let player,subscription,disposed=false,ended=false,sequence=0,requested=false;
  const web=Platform.OS==="web";
  function report(value){if(!disposed)onPlaying(value)}
  function finished(){ended=true;requested=false;report(false)}
  try {
    if(web){
      player=new Audio(Asset.fromModule(song).uri);
      player.volume=volume;player.loop=false;
      player.addEventListener("ended",finished);
    }else{
      player=createAudioPlayer(song);
      player.volume=volume;player.loop=false;
      subscription=player.addListener("playbackStatusUpdate",status=>{
        if(status.didJustFinish)finished();
      });
    }
  }catch{
    try{player?.remove?.()}catch{}
    return {play:async()=>false,pause(){},toggle(){},close(){}};
  }
  function pause(){
    sequence++;requested=false;
    try{player.pause()}catch{}
    report(false);
  }
  async function play(){
    if(disposed)return false;
    const ticket=++sequence;
    requested=true;
    try{
      if(!web)await setAudioModeAsync({playsInSilentMode:false,interruptionMode:"mixWithOthers",shouldPlayInBackground:false,allowsRecording:false});
      if(disposed||ticket!==sequence)return false;
      if(ended){
        if(web)player.currentTime=0;else await player.seekTo(0);
        if(disposed||ticket!==sequence)return false;
        ended=false;
      }
      if(web)await player.play();else player.play();
      if(disposed||ticket!==sequence){try{if(!disposed&&!requested)player.pause()}catch{}return false}
      report(true);return true;
    }catch{
      if(ticket===sequence){requested=false;report(false)}
      return false; // Browser autoplay denial is normal: the Play button remains usable.
    }
  }
  function close(){
    if(disposed)return;
    disposed=true;pause();
    try{if(web){player.removeEventListener("ended",finished);player.removeAttribute("src");player.load()}else{subscription?.remove();player.remove()}}catch{}
  }
  return {play,pause,close,toggle:()=>requested?pause():play()};
}
export function useChristmasMusic(){
  const [playing,setPlaying]=useState(false),controller=useRef(null);
  useEffect(()=>{
    const music=createChristmasMusic(setPlaying);controller.current=music;
    const pause=()=>music.pause();
    const app=AppState.addEventListener("change",state=>{if(state!=="active")pause()});
    const visibility=()=>{if(document.hidden)pause()};
    if(Platform.OS==="web"&&typeof document!=="undefined")document.addEventListener("visibilitychange",visibility);
    if(AppState.currentState!=="background"&&AppState.currentState!=="inactive")music.play();
    return ()=>{
      controller.current=null;app?.remove();
      if(Platform.OS==="web"&&typeof document!=="undefined")document.removeEventListener("visibilitychange",visibility);
      music.close();
    };
  },[]);
  return {playing,toggle:()=>controller.current?.toggle(),stop:()=>controller.current?.pause()};
}
