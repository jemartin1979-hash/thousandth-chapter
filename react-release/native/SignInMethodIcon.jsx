import React from "react";
import {SvgXml} from "react-native-svg";

const googleMark='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.65l-3.57-2.77c-.98.66-2.24 1.05-3.71 1.05-2.87 0-5.3-1.94-6.17-4.54H2.14v2.85A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.83 14.09A6.6 6.6 0 0 1 5.48 12c0-.73.13-1.43.35-2.09V7.06H2.14A11 11 0 0 0 1 12c0 1.77.42 3.45 1.14 4.94z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.14 7.06l3.69 2.85C6.7 7.31 9.13 5.38 12 5.38z"/></svg>';

export function SignInMethodIcon({method,color,size=20}){
 if(method==="Google")return <SvgXml xml={googleMark} width={size} height={size}/>;
 if(method==="Email")return <SvgXml xml={'<svg viewBox="0 0 24 24" fill="none" stroke="'+color+'" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><rect x="2.5" y="4.5" width="19" height="15" rx="2"/><path d="m3 6 9 7.5 9-7.5"/></svg>'} width={size} height={size}/>;
 if(method==="Apple")return <SvgXml xml={'<svg viewBox="0 0 24 24" fill="'+color+'"><path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.43-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.85 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.97.48 7.12-.57 1.5-1.31 2.99-2.54 4.1zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.57-2.33 4.5-3.74 4.25z"/></svg>'} width={size} height={size}/>;
 return null;
}
