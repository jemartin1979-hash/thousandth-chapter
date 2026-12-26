import {userError} from "../port/userError";
import { discardCache } from "./cacheFiles";
import React, { useState, useRef, useEffect } from "react";
import { Image, View, Alert } from "react-native";
import Svg,{Circle,Path} from "react-native-svg";
import { choosePhoto } from "./choosePhoto";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { Button, Label, row, fill } from "./ui";
export function avatarActions(w, h, {square=false}={}) {
  if(!Number.isFinite(w)||!Number.isFinite(h)||w<1||h<1)throw Error("Invalid photo dimensions.");
  // Imported photos retain their full frame. Selfies use the same centered
  // square as the preview and the circular profile image.
  if(!square)return [{ resize: w > h ? { width: 160 } : { height: 160 } }];
  const size=Math.floor(Math.min(w,h));
  return [...(w===h?[]:[{crop:{originX:Math.floor((w-size)/2),originY:Math.floor((h-size)/2),width:size,height:size}}]),{resize:{width:160,height:160}}];
}
export async function avatarJPEG(
  uri,
  encode = manipulateAsync,
  cleanup = discardCache,
  framing = {},
) {
  const generated = new Set();
  try {
    const image = await encode(uri, [], {
      compress: 1,
      format: SaveFormat.PNG,
    });
    if (image.uri && image.uri !== uri) generated.add(image.uri);
    for (const compress of [0.82, 0.65, 0.48, 0.32]) {
      const out = await encode(
        image.uri,
        avatarActions(image.width, image.height,framing),
        { compress, format: SaveFormat.JPEG, base64: true },
      );
      if (out.uri && out.uri !== uri) generated.add(out.uri);
      if (out.base64 && out.base64.length + 23 <= 24000)
        return "data:image/jpeg;base64," + out.base64;
    }
    throw Error("Photo could not be compressed.");
  } finally {
    for (const path of generated) cleanup(path);
  }
}
export function Avatar({ profile, change, lock }) {
  const [show, toggle] = useState(false),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    camera = useRef(),
    cameraModule = useRef(null),
    live = useRef(false),
    running = useRef(0),
    sequence = useRef(0);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      running.current = 0;
    };
  }, []);
  function hideCamera() {
    toggle(false);
    setReady(false);
  }
  function cancel() {
    running.current = 0;
    hideCamera();
    setBusy(false);
    lock?.(false);
  }
  async function action(kind) {
    if (busy || running.current) return;
    const operation = ++sequence.current;
    running.current = operation;
    const active = () => live.current && running.current === operation;
    let uri;
    setBusy(true);
    lock?.(true);
    try {
      if (kind === "start") {
        // Expo Camera starts its web QR worker on import even though a selfie
        // does not scan QR codes. Keep it off the startup/normal navigation path.
        cameraModule.current = require("expo-camera");
        if (!(await cameraModule.current.Camera.requestCameraPermissionsAsync()).granted)
          throw Error("Camera permission is required for selfies.");
        if (active()) toggle(true);
        return;
      }

      if (kind === "take") {
        uri = (await camera.current.takePictureAsync({skipProcessing:false})).uri;
        if (active()) hideCamera();
      } else {
        uri = await choosePhoto();
        if (!uri) return;
      }
      if (!active()) return;
      const photo = await avatarJPEG(uri,manipulateAsync,discardCache,{square:kind==="take"});
      if (active()) change(photo);
    } catch (e) {
      if (active()) Alert.alert("Profile Photo", userError(e,"The photo could not be loaded. Please try again.","TTC-PHOTO-001"));
    } finally {
      discardCache(uri);
      if (active()) {
        running.current = 0;
        setBusy(false);
        lock?.(false);
      }
    }
  }
  const CameraView=show?cameraModule.current?.CameraView:null;
  return show&&CameraView ? (
    <View style={{ gap: 6 }}>
      <Label style={{textAlign:"center",fontSize:13}}>Center your face inside the outline.</Label>
      <View testID="selfie-preview-frame" style={{width:"100%",maxWidth:340,aspectRatio:1,alignSelf:"center",overflow:"hidden",borderRadius:12,backgroundColor:"#000"}}>
        <CameraView
          testID="selfie-camera"
          style={{position:"absolute",top:0,left:0,right:0,bottom:0}}
          ref={camera}
          facing="front"
          mirror
          onCameraReady={() => setReady(true)}
          onMountError={() => {
            cancel();
            Alert.alert("Camera Unavailable");
          }}
        />
        <View testID="selfie-face-guide" pointerEvents="none" accessible={false} style={{position:"absolute",top:0,left:0,right:0,bottom:0,zIndex:2}}>
          <Svg width="100%" height="100%" viewBox="0 0 100 100">
            <Circle cx={50} cy={50} r={47} stroke="#0008" strokeWidth={1.5} fill="none"/>
            <Circle cx={50} cy={50} r={47} stroke="#fff" strokeWidth={.65} strokeDasharray="2 2" fill="none"/>
            <Path d="M50 15 C36 15 27 28 27 43 C27 63 37 77 50 77 C63 77 73 63 73 43 C73 28 64 15 50 15Z M19 94 Q30 76 41 76 M59 76 Q70 76 81 94" stroke="#0009" strokeWidth={1.9} strokeLinecap="round" fill="none"/>
            <Path d="M50 15 C36 15 27 28 27 43 C27 63 37 77 50 77 C63 77 73 63 73 43 C73 28 64 15 50 15Z M19 94 Q30 76 41 76 M59 76 Q70 76 81 94" stroke="#fff" strokeWidth={.9} strokeLinecap="round" fill="none"/>
          </Svg>
        </View>
      </View>
      <Button disabled={busy || !ready} onPress={() => action("take")}>
        Take Photo
      </Button>
      <Button onPress={cancel}>
        Cancel
      </Button>
    </View>
  ) : (
    <View style={row}>
      <View style={[fill, { alignItems: "center" }]}>
        {profile.photo ? (
          <View testID="profile-avatar-circle" style={{width:80,height:80,borderRadius:40,overflow:"hidden"}}>
            <Image
              accessibilityLabel="Profile photo"
              source={{ uri: profile.photo }}
              resizeMode="cover"
              style={{ width: 80, height: 80, borderRadius: 40 }}
            />
          </View>
        ) : (
          <Label big>
            {[profile.firstName, profile.lastName]
              .map((n) => n?.[0])
              .join("") || "Me"}
          </Label>
        )}
      </View>
      <View style={[fill, { gap: 5 }]}>
        <Button small tone="soft" disabled={busy} onPress={() => action("choose")}>
          Choose Photo
        </Button>
        <Button small tone="soft" disabled={busy} onPress={() => action("start")}>
          Take Selfie
        </Button>
        <Button small tone="soft"
          disabled={busy || !profile.photo}
          onPress={() =>
            Alert.alert(
              "Remove Photo?",
              "Save your profile to keep this change.",
              [
                { text: "Cancel" },
                {
                  text: "Remove",
                  style: "destructive",
                  onPress: () => change(""),
                },
              ],
            )
          }
        >
          Remove Photo
        </Button>
        {busy && <Button small tone="soft" onPress={cancel}>Cancel</Button>}
      </View>
    </View>
  );
}
