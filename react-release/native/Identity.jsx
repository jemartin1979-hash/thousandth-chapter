import React from "react";
import { Platform } from "react-native";
import { GoogleSignin } from "@react-native-google-signin/google-signin";
import * as Apple from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import {
  GoogleAuthProvider,
  OAuthProvider,
  signInWithCredential,
} from "firebase/auth";
import { signInAvailable } from "./access";
import { Button } from "./ui";
import oauth from "./oauth.json";
import { matchesOwnerEmail } from "./owner";
import {betaCandidate} from "./releaseChannel";
const webClientId =
  process.env.EXPO_PUBLIC_TTC_GOOGLE_WEB_ID || oauth.webClientId;
const iosClientId = process.env.EXPO_PUBLIC_TTC_GOOGLE_IOS_ID;
async function google() {
  GoogleSignin.configure({ webClientId, iosClientId, offlineAccess: false });
  if (Platform.OS === "android")
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const response = await GoogleSignin.signIn();
  if (response.type === "cancelled") return;
  if (!response.data?.idToken) throw Error("No Google identity credential.");
  if (!betaCandidate&&!matchesOwnerEmail(response.data.user?.email)) {
    await GoogleSignin.signOut();
    throw Object.assign(Error("Select the existing owner account."), {
      code: "wrong-owner",
    });
  }
  return GoogleAuthProvider.credential(response.data.idToken);
}
async function apple() {
  const raw = Crypto.randomUUID() + Crypto.randomUUID();
  const nonce = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    raw,
  );
  const result = await Apple.signInAsync({
    nonce,
    requestedScopes: [
      Apple.AppleAuthenticationScope.EMAIL,
      Apple.AppleAuthenticationScope.FULL_NAME,
    ],
  });
  if (!result.identityToken) throw Error("No Apple identity credential.");
  return new OAuthProvider("apple.com").credential({
    idToken: result.identityToken,
    rawNonce: raw,
  });
}
export function Providers({ auth, wait, busy, message, inFlight }) {
  async function login(method) {
    if (busy || inFlight.current) return;
    inFlight.current = true;
    message("");
    wait(true);
    try {
      if (!(await signInAvailable(method)))
        return message("This sign-in method is unavailable.");
      const credential = await (method === "google" ? google() : apple());
      if (credential) await signInWithCredential(auth, credential);
    } catch (e) {
      if (!["ERR_REQUEST_CANCELED", "SIGN_IN_CANCELLED"].includes(e.code))
        message(
          method === "google" && ["10","DEVELOPER_ERROR"].includes(String(e.code))
            ? (betaCandidate?"Google sign-in is unavailable for this build. Use your existing email and password.":"Google sign-in is unavailable for this build. Use your existing owner email and password.")
            : e.code === "wrong-owner"
            ? "Select the existing TTC owner account."
            : e.code === "auth/network-request-failed" ||
                e instanceof TypeError ||
                e.message?.includes("timed out")
              ? "Unable to connect. Check your connection and retry."
              : "Sign-in failed. Try again or use your existing email and password.",
        );
    } finally {
      inFlight.current = false;
      wait(false);
    }
  }
  return (
    <>
      {!!webClientId && (Platform.OS !== "ios" || !!iosClientId) && (
        <Button signInMethod="Google" disabled={busy} onPress={() => login("google")}>
          Sign In With Google
        </Button>
      )}
      {Platform.OS === "ios" && (
        <Apple.AppleAuthenticationButton
          buttonType={Apple.AppleAuthenticationButtonType.SIGN_IN}
          buttonStyle={Apple.AppleAuthenticationButtonStyle.BLACK}
          style={{ height: 48 }}
          cornerRadius={10}
          onPress={() => login("apple")}
        />
      )}
    </>
  );
}
