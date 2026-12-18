import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  Pressable,
  AppState,
  Alert,

  Linking,
} from "react-native";
import {
  Camera,
  useCameraDevice,
  useCameraPermission,
  useCodeScanner,
} from "react-native-vision-camera";
import {CameraIcon,ZoomPresets,useCameraZoom,cameraRow} from "./Controls";
import { AutoLight } from "./AutoLight";
import { useRecovery } from "./recovery";
import {scanFeedback,resolveCodes} from "./feedback";
export default function ISBNScanner({
  onScan,
  onClose,
  continuous = false,
  accent = "#6e538e",
}) {
  const device = useCameraDevice("back"),
    { hasPermission, requestPermission } = useCameraPermission();
  const [active, foreground] = useState(AppState.currentState === "active"),
    [torch, light] = useState(false),
    [message, status] = useState("");
  const camera = useRef(),
    busy = useRef(false),
    last = useRef({}),
    alive = useRef(true),generation=useRef(0),blank=useRef(null);
  function cancelFeedback(){
    generation.current++;
    clearTimeout(blank.current);
    busy.current=false;
    last.current={};
  }
  useEffect(() => {
    alive.current = true;
    const sub = AppState.addEventListener("change", (s) =>{
      if(s!=="active"){cancelFeedback();status("")}
      foreground(s === "active");
    });
    return () => {
      alive.current = false;
      cancelFeedback();
      sub.remove();
    };
  }, []);
  const recovery = useRecovery(active);
  const [mode, setMode] = useState("off");
  const [fallback, disableMeter] = useState(false);
  const dark = useRef(0);
  const meter = !!device?.hasTorch && mode === "auto" && !fallback;
  const Preview = meter ? AutoLight : Camera;
  const zoomControl=useCameraZoom(device);
  useEffect(() => {
    dark.current = 0;
    light(false);
  }, [active, mode, recovery.attempt]);
  const sample = React.useCallback(brightness => {
    if (!alive.current || !active || AppState.currentState !== "active" || torch) return;
    dark.current = brightness < 35 ? dark.current + 1 : 0;
    if (dark.current >= 3) light(true);
  }, [active, torch]);
  function cycle() {
    const next = mode === "auto" ? "on" : mode === "on" ? "off" : "auto";
    setMode(next);
    disableMeter(false);
  }
  const codeScanner = useCodeScanner({
    // Bookland EAN-13 is standard; some older labels encode valid ISBN-10 in Code 39/128.
    codeTypes: ["ean-13","code-39","code-128"],
    onCodeScanned: async (codes) => {
      if (
        !alive.current ||
        busy.current ||
        AppState.currentState !== "active" ||
        !codes.length
      )
        return;
      const {isbn,key}=resolveCodes(codes);
      if(!key)return;
      const now=Date.now();
      const repeat=last.current.key===key&&now-last.current.time<1400;
      last.current={key,time:now};
      clearTimeout(blank.current);
      if(!isbn){
        status("Invalid ISBN · Try Again");
        if(!repeat)scanFeedback(false);
        blank.current=setTimeout(()=>{if(alive.current)status("")},900);
        return;
      }
      if(repeat)return;
      busy.current=true;
      status("ISBN Scanned: "+isbn);
      scanFeedback(true);
      const event=++generation.current;
      try{
        await new Promise(resolve=>setTimeout(resolve,350));
        if(!alive.current||generation.current!==event||AppState.currentState!=="active")return;
        await onScan(isbn);
        if (continuous&&event===generation.current){busy.current=false;status("")}
      } catch {
        if(!alive.current||event!==generation.current)return;
        busy.current = false;
        last.current = {};
        if (alive.current) status("Could not read book · Try Again");
      }
    },
  });
  const button = (label, fn) => (
    <Pressable
      accessibilityRole="button"
      onPress={fn} hitSlop={8}
      style={{
        backgroundColor: accent,
        alignSelf:"center",marginTop:55,
        minHeight:26,
        paddingHorizontal:10,paddingVertical:3,
        borderRadius:13,
      }}
    >
      <Text style={{ color:"white",textAlign:"center",fontWeight:"600",fontSize:13 }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ flex: 1, minHeight:0,backgroundColor: "#19171c",borderRadius:10,overflow:"hidden" }}>
      {!hasPermission ? (
        button("Allow Camera Access", async () => {
          try {
            if (!(await requestPermission())&&alive.current)
              Alert.alert("Camera Permission","Allow camera access in Settings or close the scanner and enter the ISBN manually.",[{text:"Cancel"},{text:"Settings",onPress:()=>Linking.openSettings().catch(()=>status("Open your device settings to allow camera access."))}]);
          } catch {if(alive.current)status("Camera unavailable. Enter the ISBN manually.")}
        })
       ) : recovery.phase === "failed" ? (
        button("Retry Camera", recovery.retry)
      ) : recovery.phase === "waiting" ? (
        <Text style={{color:"white"}}>Restarting camera…</Text>
      ) : device ? (
        <Pressable
          style={{ flex: 1 }} {...zoomControl.gestures}
          onPress={(e) => {
            if (zoomControl.canFocus() && device.supportsFocus)
              camera.current
                ?.focus({
                  x: e.nativeEvent.locationX,
                  y: e.nativeEvent.locationY,
                })
                .catch(() => {});
          }}
        >
          <Preview
            key={recovery.attempt}
            {...(meter ? {sample} : {})}
            onStarted={recovery.started}
            ref={camera}
            style={{ flex: 1 }}
            device={device}
            zoom={zoomControl.zoom}
            isActive={active}
            codeScanner={codeScanner}
            torch={active && device.hasTorch && (mode === "on" || (meter && torch)) ? "on" : "off"}
            onError={() => {
              if (!active) return;
              if (meter) disableMeter(true);
              recovery.fail();
            }}
          />
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              left: "7%",
              right: "7%",
              top: "35%",
              bottom: "35%",
              justifyContent:"center",
            }}
          >
            {["Top","Bottom"].flatMap(vertical=>["Left","Right"].map(horizontal=>
              <View key={vertical+horizontal} style={{position:"absolute",
                [vertical.toLowerCase()]:0,[horizontal.toLowerCase()]:0,width:29,height:29,
                ["border"+vertical+"Width"]:4,["border"+horizontal+"Width"]:4,
                borderColor:!message?"white":message.startsWith("ISBN Scanned")?"#71e691":"#ff7070"}}/>
            ))}
            <View style={{height:8,backgroundColor:"#ff535340",justifyContent:"center"}}>
              <View style={{height:2,backgroundColor:"#ff5353"}}/>
            </View>
          </View>
        </Pressable>
      ) : (
        <Text style={{ color: "white" }}>Waiting for the back camera…</Text>
      )}
      <View style={{position:"absolute",top:5,left:5,right:5,...cameraRow,justifyContent:"space-between"}} pointerEvents="box-none">
        {hasPermission&&device?.hasTorch?<CameraIcon name={mode==="off"?"off":"flash"} label={"Flash "+(mode==="off"?"Off":mode==="auto"?"Auto":"On")} badge={mode==="auto"?"A":undefined} active={mode!=="off"} onPress={cycle}/>:<View/>}
        <CameraIcon name="close" label="Close Scanner" onPress={()=>{cancelFeedback();onClose?.()}}/>
      </View>
      <View style={{position:"absolute",bottom:6,left:5,right:5,gap:4}} pointerEvents="box-none">
        {hasPermission&&device&&recovery.phase!=="waiting"&&recovery.phase!=="failed"&&<ZoomPresets control={zoomControl}/>}
        <Text pointerEvents="none" style={{color:"white",fontSize:11,textAlign:"center",alignSelf:"center",backgroundColor:"#16131baa",paddingHorizontal:8,paddingVertical:3,borderRadius:10}}>{message||(fallback?"Auto unavailable · tap flash for manual light":"Align ISBN Barcode · Tap to Focus")}</Text>
      </View>
    </View>
  );
}
