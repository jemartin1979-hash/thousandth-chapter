import {Platform} from "react-native";
import {launchImageLibraryAsync} from "expo-image-picker";
import {getDocumentAsync} from "expo-document-picker";

const maxPhotoBytes=22.5*1024*1024;

// Use the platform's selected-photo API on mobile, not the Files browser.
// The web retains its existing image-only browser upload.
export async function choosePhoto() {
  const result=Platform.OS==="web"
    ? await getDocumentAsync({type:"image/*",multiple:false,copyToCacheDirectory:true})
    : await launchImageLibraryAsync({
      mediaTypes:["images"],
      allowsMultipleSelection:false,
      allowsEditing:false, // TTC's own crop editor runs after selection.
      quality:1,
      exif:false,
      base64:false,
    });
  if(result?.canceled)return null;
  const asset=result?.assets?.[0];
  if(!asset?.uri||typeof asset.uri!=="string"||
    (asset.type&&asset.type!=="image")||
    Math.max(asset.fileSize||0,asset.size||0)>maxPhotoBytes)
    throw Error("Choose a photo up to 22.5 MB.");
  return asset.uri;
}
