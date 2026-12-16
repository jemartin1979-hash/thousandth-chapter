import { Alert, Linking } from "react-native";
import { media } from "../port/core";
import { editionAddress } from "./rules";

export function editionType(b) {
  if (!b?.id || !b.owned || b.borrowed || b.sourceId || b.demo) return "";
  return { audio: "Audiobook", ebook: "eBook" }[media(b)] || "";
}
export function updateEdition(data, original, value) {
  const b = data.books.find((x) => x.id === original.id);
  if (
    !editionType(b) ||
    editionType(b) !== editionType(original) ||
    b.editionUrl !== original.editionUrl
  )
    throw Error("This edition changed. Reopen Book Details.");
  const url = editionAddress(value);
  if (value.trim() && !url)
    throw Error("Use a complete HTTPS link without login details.");
  if (url) b.editionUrl = url;
  else delete b.editionUrl;
}
export async function launchEdition(b) {
  const url = editionType(b) && editionAddress(b.editionUrl);
  if (!url) return;
  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert(
      "Unable to Open Link",
      "Check the title link in Book Details and try again.",
    );
  }
}
