import { discardCache } from "./cacheFiles";
import React, { useState, useRef, useEffect } from "react";
import { Image, View, Alert } from "react-native";
import { CameraView, Camera } from "expo-camera";
import { getDocumentAsync } from "expo-document-picker";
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
    running = useRef(false);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  function close() {
    toggle(false);
    setReady(false);
  }
  async function action(kind) {
    if (busy || running.current) return;
    running.current = true;
    let uri;
    setBusy(true);
    lock(true);
    try {
      if (kind === "start") {
        if (!(await Camera.requestCameraPermissionsAsync()).granted)
          throw Error("Camera permission is required for selfies.");
        if (live.current) toggle(true);
        return;
      }

      if (kind === "take") {
        uri = (await camera.current.takePictureAsync()).uri;
        if (live.current) close();
      } else {
        const file = await getDocumentAsync({
          type: "image/*",
          copyToCacheDirectory: true,
        });
        if (file.canceled) return;
        uri = file.assets[0].uri;
        if (file.assets[0].size > 22.5 * 1024 * 1024)
          throw Error("Choose a photo up to 22.5 MB.");
      }
      if (!live.current) return;
      const photo = await avatarJPEG(uri);
      if (live.current) change(photo);
    } catch (e) {
      if (live.current) Alert.alert("Profile Photo", e.message);
    } finally {
      discardCache(uri);
      running.current = false;
      if (live.current) {
        setBusy(false);
        lock(false);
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
          close();
          Alert.alert("Camera Unavailable");
        }}
      />
      <Button disabled={busy || !ready} onPress={() => action("take")}>
        Take Photo
      </Button>
      <Button disabled={busy} onPress={close}>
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
      </View>
    </View>
  );
}
