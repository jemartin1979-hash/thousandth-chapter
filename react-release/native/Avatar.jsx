import {userError} from "../port/userError";
import { discardCache } from "./cacheFiles";
import React, { useState, useRef, useEffect } from "react";
import { Image, View, Alert } from "react-native";
import { CameraView, Camera } from "expo-camera";
import { choosePhoto } from "./choosePhoto";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { Button, Label, row, fill } from "./ui";
export function avatarActions(w, h) {
  const size = Math.min(w, h);
  return [
    {
      crop: {
        originX: Math.floor((w - size) / 2),
        originY: Math.floor((h - size) / 2),
        width: size,
        height: size,
      },
    },
    { resize: { width: 160, height: 160 } },
  ];
}
export async function avatarJPEG(
  uri,
  encode = manipulateAsync,
  cleanup = discardCache,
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
        avatarActions(image.width, image.height),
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
        if (!(await Camera.requestCameraPermissionsAsync()).granted)
          throw Error("Camera permission is required for selfies.");
        if (active()) toggle(true);
        return;
      }

      if (kind === "take") {
        uri = (await camera.current.takePictureAsync()).uri;
        if (active()) hideCamera();
      } else {
        uri = await choosePhoto();
        if (!uri) return;
      }
      if (!active()) return;
      const photo = await avatarJPEG(uri);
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
  return show ? (
    <View style={{ gap: 6 }}>
      <CameraView
        style={{ height: 260 }}
        ref={camera}
        facing="front"
        mirror
        onCameraReady={() => setReady(true)}
        onMountError={() => {
          cancel();
          Alert.alert("Camera Unavailable");
        }}
      />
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
          <Image
            source={{ uri: profile.photo }}
            style={{ width: 80, height: 80, borderRadius: 40 }}
          />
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
