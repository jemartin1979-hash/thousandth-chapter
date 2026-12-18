// Native attestation registration and native SDK are a separate release gate.
// Do not attempt a web reCAPTCHA provider on Android/iOS or fake a token.
export function configureTtcAppCheck(){return false;}
