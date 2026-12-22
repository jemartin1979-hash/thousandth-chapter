import {userError} from "../userError";
import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  Pressable,
  Image,
  AppState,
  Alert,
  Switch,
  Platform,
} from "react-native";
import Svg, { Polygon, Circle, Path } from "react-native-svg";
import {
  Camera,
  useCameraPermission,
  useCameraDevice,
  useFrameProcessor,
  runAtTargetFps,
} from "react-native-vision-camera";
import { useResizePlugin } from "vision-camera-resize-plugin";
import { useRunOnJS } from "react-native-worklets-core";
import {CameraIcon,ZoomPresets,useCameraZoom,cameraRow} from "./Controls";
import { useRecovery } from "./recovery";
import FreeformEditor from "./FreeformEditor";
import PhotoPreview from "./PhotoPreview";
import NativeCropOutline from "./NativeCropOutline";
import { load, crop, freeformCrop, saveCopy, rotatePreview, redetectCover, removeTemp, prepareOnlinePhoto } from "./photo";
import { tracker, inspect, unpack, coverCaptureFormat, coverFocusPoint } from "./guide";
import {
  fullPhotoFrame,
  movePhotoOutline,
  rotatePhotoOutline,
} from "./geometry";
const guide = [
  { x: 0.12, y: 0.1 },
  { x: 0.88, y: 0.1 },
  { x: 0.88, y: 0.9 },
  { x: 0.12, y: 0.9 },
];
const row = {
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "center",
  gap: 6,
  flexWrap: "wrap",
};
function overlay(q, w, h, ok = false, edit = false) {
  return (
    <Svg
      pointerEvents="none"
      width={w}
      height={h}
      style={{ position: "absolute", top: 0, left: 0 }}
    >
      {edit && Platform.OS !== "ios" && <Path fill="#00000080" fillRule="evenodd"
        d={`M0 0H${w}V${h}H0Z M`+q.map(p=>[p.x*w,p.y*h].join(" ")).join("L")+"Z"}/>}
      {edit && q.map((p,i)=>{
        const b=q[(i+1)%4];
        return <Circle key={"edge"+i} cx={(p.x+b.x)*w/2} cy={(p.y+b.y)*h/2} r={5} fill="white" stroke="black"/>;
      })}
      <Polygon
        points={q.map((p) => [p.x * w, p.y * h].join(",")).join(" ")}
        stroke="#0009"
        strokeWidth={5}
        fill="transparent"
      />
      <Polygon
        points={q.map((p) => [p.x * w, p.y * h].join(",")).join(" ")}
        stroke={ok ? "#75ff96" : "#ffd478"}
        strokeWidth={2}
        fill="transparent"
      />
      {edit &&
        q.map((p, i) => (
          <Circle
            key={i}
            cx={p.x * w}
            cy={p.y * h}
            r={8}
            fill="white"
            stroke="black"
          />
        ))}
    </Svg>
  );
}
function Live({ busy, device, camera, auto, capture, torch, ready, active, recovery,zoomControl,controls,detectEdges }) {
  const [box, size] = useState({ width: 1, height: 1 }),
    [result, show] = useState(null);
  const [focusPoint,markFocus]=useState(null);
  const focusState=useRef({last:null,manualUntil:0,pending:false});
  const boxRef=useRef(box);boxRef.current=box;
  const format=React.useMemo(()=>detectEdges?coverCaptureFormat(device.formats):undefined,[device,detectEdges]);
  useEffect(()=>{
    if(!focusPoint) return;
    const timer=setTimeout(()=>markFocus(null),1100);
    return ()=>clearTimeout(timer);
  },[focusPoint]);
  const stable = useRef(tracker()),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    stable.current = tracker();
  }, [auto, active, torch]);
  const { resize } = useResizePlugin();
  const analyze = useRunOnJS(
    (rgb, w, h, orientation, at) => {
      if (!detectEdges || !alive.current || !active || Date.now() - at > 500) return;
      const raw = unpack(rgb, w, h, orientation),
        view = inspect(raw);
      const ratio=raw.width/raw.height;
      show({...view,ratio});
      const state=focusState.current;
      if(Platform.OS==="android"&&!busy&&device.supportsFocus&&camera.current&&!state.pending){
        const point=coverFocusPoint(view,ratio,boxRef.current,at,state.last,state.manualUntil);
        if(point){
          state.last=at;state.pending=true;stable.current=tracker();
          Promise.resolve().then(()=>camera.current?.focus(point)).catch(()=>{}).finally(()=>{state.pending=false;});
        }
      }
      if (auto && stable.current(view, at)) capture();
    },
    [auto, active, capture, detectEdges, busy, device.supportsFocus],
  );
  const processor = useFrameProcessor(
    (frame) => {
      "worklet";
      runAtTargetFps(4, () => {
        "worklet";
        const scale = 160 / Math.max(frame.width, frame.height);
        const width = 2 * Math.round((frame.width * scale) / 2),
          height = 2 * Math.round((frame.height * scale) / 2);
        const rgb = resize(frame, {
          scale: { width, height },
          pixelFormat: "rgb",
          dataType: "uint8",
        });
        // Worklets Core cannot share ArrayBuffers. Pass a small byte string.
        let s = "";
        for (let i = 0; i < rgb.length; i += 1024)
          s += String.fromCharCode(...rgb.subarray(i, i + 1024));
        analyze(s, width, height, frame.orientation, Date.now());
      });
    },
    [resize, analyze],
  );
  const { width: w, height: h } = box;
  const fw = Math.min(w, h * (result?.ratio || 1)),
    fh = fw / (result?.ratio || 1);
  const q = (result?.detected ? result.points : guide).map((p) => ({
    x: (p.x * fw + (w - fw) / 2) / w,
    y: (p.y * fh + (h - fh) / 2) / h,
  }));
  return (
    <>
      <Pressable
        style={{ flex: 1, backgroundColor: "black" }}
        onLayout={(e) => size(e.nativeEvent.layout)} {...zoomControl.gestures}
        onPress={(e) => {
          if (busy || !zoomControl.canFocus()) return;
          stable.current = tracker();
          focusState.current.last=Date.now();focusState.current.manualUntil=Date.now()+2500;
          if (device.supportsFocus) markFocus({x:e.nativeEvent.locationX,y:e.nativeEvent.locationY});
          if (device.supportsFocus)
            camera.current
              ?.focus({
                x: e.nativeEvent.locationX,
                y: e.nativeEvent.locationY,
              })
              .catch(() => {});
        }}
      >
        <Camera
          ref={camera}
          style={{ flex: 1 }}
          device={device}
          format={format}
          zoom={zoomControl.zoom}
          isActive={active}
          photo
          photoQualityBalance="balanced"
          resizeMode="contain"
          torch={torch ? "on" : "off"}
          frameProcessor={detectEdges ? processor : undefined}
          onStarted={() => { ready(true); recovery.started(); }}
          onStopped={() => ready(false)}
          onError={() => {
            ready(false);
            recovery.fail();
          }}
        />
        {detectEdges && overlay(q, w, h, result?.warning === "")}
        {focusPoint && <View pointerEvents="none" style={{position:"absolute",left:focusPoint.x-26,top:focusPoint.y-26,
          width:52,height:52,borderRadius:8,borderColor:"#ffd478",borderWidth:2}}/>}
        {controls}
      </Pressable>
      <Text style={{ textAlign: "center", color: "white", padding: 3,fontSize:12 }}>
        {busy ? "Taking photo…" : result?.warning ||
          (auto
            ? "Hold steady for automatic capture"
            : "Take Photo when ready · Tap to refocus")}
      </Text>
    </>
  );
}
function Editor({ image, q, change, disabled=false }) {
  // On iOS do not request an image decode into a fractional/zero-size
  // initial layout. Wait for the real viewport dimensions.
  const ios=Platform.OS==="ios";
  const [box, size] = useState({ width: ios?0:1, height: ios?0:1 });
  const drag = useRef();
  // Fit the complete captured frame inside the measured editor, including
  // room for corner handles on narrow iPhones.
  const scale = Math.min(Math.max(1,box.width-20) / image.width, Math.max(1,box.height-20) / image.height);
  const w = image.width * scale,
    h = image.height * scale;
  return (
    <View
      style={{ flex:1,minWidth:0,minHeight:0,overflow:"hidden",alignItems:"center",justifyContent:"center" }}
      testID="cover-crop-viewport" onLayout={(e) => size(e.nativeEvent.layout)}
    >
      {(!ios||(box.width>20&&box.height>20))&&<View
        collapsable={false} style={{ width:w,height:h,flexShrink:0 }}
        onStartShouldSetResponder={() => !disabled}
        onResponderGrant={(e) => {
          const { locationX: x, locationY: y, pageX, pageY } = e.nativeEvent;
          let best = Infinity;
          drag.current = null;
          for (let edge of [false, true])
            q.forEach((a, i) => {
              const b = q[(i + 1) % 4],
                dx = (b.x - a.x) * w,
                dy = (b.y - a.y) * h,
                rx = x - a.x * w,
                ry = y - a.y * h;
              const t = edge
                ? Math.max(
                    0,
                    Math.min(1, (rx * dx + ry * dy) / (dx * dx + dy * dy)),
                  )
                : 0;
              const d = Math.hypot(rx - t * dx, ry - t * dy) + (edge ? 20 : 0);
              if (d < best && d < 48) {
                best = d;
                drag.current = { q, i, edge, pageX, pageY };
              }
            });
        }}
        onMoveShouldSetResponder={()=>!disabled}
        onResponderMove={(e) => {
          const d = drag.current;
          if (d && !disabled) {
            const next = movePhotoOutline(
              d.q,
              d.i,
              d.edge,
              (e.nativeEvent.pageX - d.pageX) / w,
              (e.nativeEvent.pageY - d.pageY) / h,
            );
            if (next) change(next);
          }
        }}
      >
        {ios?<View pointerEvents="none" collapsable={false} testID="ios-crop-photo-surface" style={{position:"absolute",left:0,top:0,width:w,height:h}}>
          <PhotoPreview image={image} freshCrop={{width:w,height:h}} style={{flex:1,width:w,height:h}}/>
        </View>:<PhotoPreview image={image} style={{ width: w, height: h }}
          resizeMethod={Platform.OS==="android"?"scale":undefined}/>}
        {ios?<NativeCropOutline points={q} width={w} height={h} edgeHandles/>:overlay(q, w, h, false, true)}
      </View>}
    </View>
  );
}
// Render in the content area below TTC branding. onApply updates the book draft only.
export default function CoverCamera({
  onApply,
  onClose,
  source,
  getCachedSource,
  detectEdges = true,
  startInCrop = false,
  accent = "#6e538e",
}) {
  const camera = useRef(),
    lock = useRef(false),
    mounted = useRef(true),
    original = useRef(source);
  const prepared = useRef(null), opening = useRef(null);
  const clearPrepared = () => {
    if(prepared.current)removeTemp(prepared.current.uri);
    prepared.current=null;
  };
  const [image, set] = useState(),
    [q, change] = useState(guide),
    [busy, wait] = useState(false),
    [shadow, reduce] = useState(false);
  const [auto, toggle] = useState(false),
    [torch, light] = useState(false),
    [started, ready] = useState(false),
    [active, foreground] = useState(AppState.currentState === "active");
  const [still, freeze] = useState(null);
  const [zoom, magnify] = useState(null);
  const recovery = useRecovery(active && !image && !source && !still);
  const [flash, setFlash] = useState("off");
  const [preview, review] = useState(null);
  const [viewOriginal, setViewOriginal] = useState(false);
  const [findingEdges,setFindingEdges]=useState(false);
  const [editingCrop, editCrop] = useState(detectEdges || startInCrop);
  const [freeform,setFreeform]=useState(false),[polygon,setPolygon]=useState(guide);
  // Release only generated editor files. Never delete the caller's source.
  useEffect(()=>()=>{if(image?.uri && image.uri!==original.current) removeTemp(image.uri)},[image?.uri]);
  useEffect(()=>()=>{if(preview?.uri && preview.uri!==image?.uri && preview.uri!==original.current) removeTemp(preview.uri)},[preview?.uri,image?.uri]);
  const device = useCameraDevice("back"),
    { hasPermission, requestPermission } = useCameraPermission();
  const zoomControl=useCameraZoom(device);
  useEffect(() => {
    mounted.current = true;
    const sub = AppState.addEventListener("change", (s) =>
      foreground(s === "active"),
    );
    if (source) run(() => open(source));
    return () => {
      mounted.current = false;
      opening.current?.abort();
      clearPrepared();
      sub.remove();
    };
  }, []);
  async function run(task) {
    if (lock.current || !mounted.current) return;
    lock.current = true;
    wait(true);
    try {
      await task();
    } catch (e) {
      if (mounted.current) {
        toggle(false);
        Alert.alert("Photo unavailable", userError(e,"The photo could not be loaded. Please try again.","TTC-PHOTO-001"));
      }
    } finally {
      lock.current = false;
      if (mounted.current) wait(false);
    }
  }
  async function open(uri, turn = 0, outline, captured=false) {
    let next;
    if(/^https?:/i.test(uri)&&!await require("../../native/providerPolicy").allowedCover(uri))
      throw Error("Online cover access is paused. Choose a photo instead.");
    if(Platform.OS==="ios"&&/^https:\/\//i.test(uri)){
      const controller=new AbortController();
      opening.current=controller;
      try{
        const stage=async cached=>{
          const input=await prepareOnlinePhoto(uri,{getCachedSource:cached?getCachedSource:undefined,signal:controller.signal});
          if(!mounted.current||controller.signal.aborted){removeTemp(input.uri);return null;}
          clearPrepared();
          prepared.current={...input,source:uri};
          return input;
        };
        let input=prepared.current?.source===uri?prepared.current:await stage(true);
        if(!input)return;
        try{next=await load(input.uri,turn,detectEdges);}
        catch(e){
          if(!input.fromCache)throw e;
          // A cached file with valid magic bytes can still be damaged. Try
          // the original URL once; never modify the saved cover or cache.
          input=await stage(false);
          if(!input)return;
          next=await load(input.uri,turn,detectEdges);
        }
      }catch{
        clearPrepared();
        throw Error("This online cover could not be opened. Try again, or choose a photo.");
      }finally{if(opening.current===controller)opening.current=null;}
    }else next=await load(uri,turn,detectEdges,captured&&detectEdges?preparedImage=>{
      if(!mounted.current){removeTemp(preparedImage.uri);return;}
      original.current=uri;freeze(null);setFindingEdges(true);change(fullPhotoFrame());set(Platform.OS==="ios"&&!source?{...preparedImage,displayUri:uri,displayTurn:turn}:preparedImage);
    }:undefined);
    if (!mounted.current) {if(next.uri!==uri) removeTemp(next.uri);return;}
    original.current = uri;
    freeze(null);
    setViewOriginal(false);
    setFindingEdges(false);
    change(outline || next.points);
    // The iPhone original was verified visible by the QA operator. Use that
    // exact source for the edit surface instead of the normalized preview.
    set(Platform.OS==="ios"&&!source?{...next,displayUri:uri,displayTurn:turn}:next);
    light(false);
    ready(false);
  }
  const capture = React.useCallback(() => {
    if (!started || !camera.current || AppState.currentState !== "active")
      return;
    run(async () => {
      const shot = await camera.current.takePhoto({ flash: device.hasFlash && !torch ? flash : "off" });
      if (!mounted.current) return;
      const uri = shot.path.startsWith("file:") ? shot.path : "file://" + shot.path;
      original.current=uri;
      light(false);
      ready(false);
      freeze(uri);
      await new Promise(resolve=>setTimeout(resolve,32));
      if(mounted.current) await open(uri,0,undefined,true);
    });
  }, [started, device, torch, flash]);
  const button = (label, action, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy || disabled}
      onPress={action} hitSlop={7}
      style={({ pressed }) => ({
        minHeight:26,
        justifyContent:"center",
        paddingHorizontal:9,paddingVertical:3,
        borderRadius:13,
        backgroundColor: accent,
        opacity: busy || disabled || pressed ? 0.55 : 1,
      })}
    >
      <Text style={{color:"white",fontWeight:"600",fontSize:13,lineHeight:16}}>{label}</Text>
    </Pressable>
  );
  const rotateSource=()=>run(async()=>{
    const nextOutline=rotatePhotoOutline(q);
    const nextPolygon=polygon.map(point=>({x:1-point.y,y:point.x}));
    await open(original.current,(image.turn+90)%360,nextOutline);
    if(mounted.current&&freeform)setPolygon(nextPolygon);
  });
  const rotateResult=()=>run(async()=>{
    const next=await rotatePreview(preview);
    if(mounted.current){magnify(null);review(next);}
  });
  const text = (s) => (
    <Text style={{ color: "white", textAlign: "center" }}>{s}</Text>
  );
  const apply = (points) =>
    run(async () => {
      await new Promise((r) => setTimeout(r, 40));
      if (!mounted.current) return;
      const result=freeform?await freeformCrop(image,points):await crop(image,points,shadow,detectEdges?3:0);
      if (mounted.current) review(result);
      else if(result.uri!==image.uri) removeTemp(result.uri);
    });
  return (
    <View style={{flex:1,minHeight:0,minWidth:0,backgroundColor:"#19171c",padding:8,gap:5}}>
      {viewOriginal && image ? (
        <>
          {text("Original photo · before crop or rotation")}
          <PhotoPreview image={{uri:prepared.current?.uri || original.current}} style={{flex:1}}/>
          <View style={row}>{button("Back to Crop",()=>setViewOriginal(false))}</View>
        </>
      ) : preview ? (
        <>
          <Pressable accessibilityRole="button" accessibilityLabel="Zoom crop preview"
            style={{flex:1,overflow:"hidden"}} onPress={e=>{
              const {locationX:x,locationY:y}=e.nativeEvent;
              magnify(zoom?null:{x,y});
            }}>
            <PhotoPreview image={preview} resizeMethod={Platform.OS==="android"?"scale":undefined}
              style={{flex:1,...(zoom?{transformOrigin:[zoom.x,zoom.y,0],transform:[{scale:2}]}:{})}}/>
          </Pressable>
          {text(zoom?"Tap to fit the photo":"Tap the photo to check detail at 2×")}
          <View style={row}>
            {button("Rotate 90°", rotateResult)}
            {button("Adjust Crop", () => {magnify(null);review(null)})}
            {button("Use Photo", () => run(async()=>{const copy=await saveCopy(preview);if(mounted.current) await onApply(copy)}))}
          </View>
        </>
      ) : image && !editingCrop ? (
        <>
          {text("Review full photo")}
          <PhotoPreview image={image} style={{flex:1}}/>
          <View style={row}>
            {button("Rotate 90°", () => run(() => open(original.current,(image.turn+90)%360,fullPhotoFrame())))}
            {button("Adjust Crop", () => {change(fullPhotoFrame());editCrop(true)})}
            {button("Use Photo", () => run(async()=>{const copy=await saveCopy(image);if(mounted.current) await onApply(copy)}))}
          </View>
        </>
      ) : image ? (
        <>
          {detectEdges&&<View style={row}>{Platform.OS==="ios"&&original.current&&button("View Original",()=>setViewOriginal(true))}{button(freeform?"Switch to Standard Crop":"Freeform Crop (Angled / Irregular)",()=>{if(!freeform)setPolygon(q.map(p=>({...p})));setFreeform(!freeform)})}</View>}
          {freeform?<><FreeformEditor image={image} points={polygon} change={setPolygon} accent={accent} disabled={busy}/><View style={row}>{button("Rotate 90°",rotateSource)}{button("Reset Outline",()=>setPolygon(fullPhotoFrame()))}{button("Preview Cutout",()=>apply(polygon))}</View></>:<>
          {text(findingEdges?"Finding cover edges…":image.detected ? "Edges found · Drag a corner or side to adjust" : detectEdges ? "Drag the corners or sides to frame the book" : "Drag the corners or sides to crop manually")}
          <Editor image={image} q={q} change={change} disabled={busy||findingEdges} />
          <View style={row}>
            {button("Rotate 90°",rotateSource)}
            {detectEdges&&button("Auto Detect",()=>run(async()=>{const result=await redetectCover(image);if(mounted.current){change(result.points);if(!result.detected)Alert.alert("No reliable outline found","Adjust the full-photo frame manually.");}}))}
            {button("Reset Outline",()=>change(fullPhotoFrame()))}
          </View>
          <View style={row}>
            <Switch
              accessibilityLabel="Reduce Shadows in Crop"
              value={shadow}
              onValueChange={reduce}
            />
            {text("Reduce Shadows in Crop")}
          </View>
          <View style={row}>
            {button("Use Full Photo", () => apply(fullPhotoFrame()))}
            {button("Use Crop", () => apply(q))}
          </View>
          </>}
        </>
      ) : still ? (
        <>
          <Text accessibilityLiveRegion="polite" style={{color:"#94f5ad",textAlign:"center",fontWeight:"700",fontSize:17}}>
            Photo captured · You can move now
          </Text>
          <Image source={{uri:still}} style={{flex:1}} fadeDuration={0} resizeMode="contain"/>
          {busy ? text(detectEdges ? "Finding cover edges…" : "Preparing photo…") : button("Retry Photo",()=>run(()=>open(still)))}
        </>
      ) : source ? (
        busy ? text("Opening Photo…") : button("Retry Photo", () => run(() => open(source)))
      ) : !hasPermission ? (
        button("Allow Camera Access", requestPermission)
      ) : recovery.phase === "failed" ? (
        button("Retry Camera", recovery.retry)
      ) : recovery.phase === "waiting" ? (
        text("Restarting camera…")
      ) : !device ? (
        text("Waiting for the back camera…")
      ) : (
        <>
          <Live busy={busy} key={recovery.attempt} {...{ device, camera, auto, capture, torch, ready, active, recovery,zoomControl,detectEdges }} controls={<>
            <View style={{position:"absolute",left:6,right:6,top:6,...cameraRow}} pointerEvents="box-none">
              {device.hasFlash&&!torch&&<CameraIcon name={flash==="off"?"off":"flash"} label={"Flash "+(flash==="auto"?"Auto":flash==="on"?"On":"Off")} badge={flash==="auto"?"A":undefined} active={flash!=="off"} disabled={busy} onPress={()=>setFlash(flash==="off"?"auto":flash==="auto"?"on":"off")}/>}
              {device.hasTorch&&<CameraIcon name="light" label={torch?"Light Off":"Light On"} active={torch} disabled={busy} onPress={()=>light(!torch)}/>}
              {detectEdges && <CameraIcon name="auto" label="Auto Capture" active={auto} disabled={busy} onPress={()=>toggle(!auto)}/>}
              <View style={{flex:1}}/><CameraIcon name="close" label="Cancel" disabled={busy} onPress={onClose}/>
            </View>
            <View style={{position:"absolute",bottom:12,left:0,right:0,alignItems:"center",gap:7}} pointerEvents="box-none">
              <ZoomPresets control={zoomControl}/>
              <Pressable accessibilityRole="button" accessibilityLabel="Take Photo" disabled={busy||!started||!active} onPress={capture}
                style={{width:54,height:54,borderWidth:3,borderColor:"white",borderRadius:27,backgroundColor:"#16131baa",alignItems:"center",justifyContent:"center",opacity:busy||!started||!active?.5:1}}>
                <View style={{width:40,height:40,borderRadius:20,backgroundColor:"white"}}/>
              </Pressable>
            </View>
          </>}/>
        </>
      )}
      <View style={row}>
        {(image || still) &&
          !source &&
          button("Retake", () => {
            freeze(null);
            setViewOriginal(false);
            setFindingEdges(false);
            magnify(null);
            review(null);
            set(null);
            reduce(false);
            editCrop(detectEdges || startInCrop);
            setFreeform(false);
            toggle(false);
          })}
        {(image||still||source||!hasPermission||!device||recovery.phase==="failed"||recovery.phase==="waiting")&&button("Cancel", onClose)}
        {busy && image && text(preview ? "Preparing photo…" : "Updating preview…")}
      </View>
    </View>
  );
}

import { withCover } from "./draft";
export function BookCoverEditor({
  setDraft,
  onClose,
  signature = false,
  ...props
}) {
  return (
    <CoverCamera
      {...props}
      detectEdges={!signature}
      onClose={onClose}
      onApply={(jpeg) => {
        setDraft((current) =>
          signature
            ? { ...current, signaturePhoto: jpeg }
            : withCover(current, jpeg),
        );
        onClose();
      }}
    />
  );
}
