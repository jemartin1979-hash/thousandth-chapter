import {Platform} from "react-native";
import * as Application from "expo-application";
import {expo} from "../app.json";
import {installedRelease} from "../port/updateCheck";
export function releaseIdentity(){
 return installedRelease({platform:Platform.OS,nativeVersion:Application.nativeApplicationVersion,nativeBuild:Application.nativeBuildVersion,config:expo});
}
export function releaseLabel(identity){
 return "Version "+identity.version+(identity.build?" · Build "+identity.build:"");
}
