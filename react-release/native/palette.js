import { themes } from "./rules";
export const DEFAULT_THEME = "Lavender";
export const names = [
  "Header & Navigation",
  "Accent",
  "Background",
  "Text",
  "Cards",
  "Header Text",
];
export const validColor = (x) =>
  typeof x === "string" && /^#[0-9a-f]{6}$/i.test(x);
export const palette = (x) =>
  Array.isArray(x) && x.length === 6 && x.every(validColor)
    ? x
    : themes[DEFAULT_THEME];
export function channelHex(value, i, amount) {
  if (!validColor(value) || ![0, 1, 2].includes(i) || !Number.isFinite(amount))
    throw Error("Invalid color.");
  const start = 1 + i * 2;
  return (
    value.slice(0, start) +
    Math.max(0, Math.min(255, Math.round(amount)))
      .toString(16)
      .padStart(2, "0") +
    value.slice(start + 2)
  );
}
export function contrast(a, b) {
  function lum(value) {
    const rgb = [1, 3, 5]
      .map((i) => parseInt(value.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  }
  const x = lum(a),
    y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}


// Use each theme's own colors for all ordinary controls; the brand colors remain unchanged.
export function blend(a,b,amount){
  return "#"+[1,3,5].map(i=>Math.round(parseInt(a.slice(i,i+2),16)*(1-amount)+parseInt(b.slice(i,i+2),16)*amount).toString(16).padStart(2,"0")).join("");
}
export function surfaceColors([green,gold,paper,ink,card]){
  const dark=contrast(card,"#ffffff")>contrast(card,"#000000");
  const action=blend(card,dark?ink:green,.22),secondary=blend(card,dark?ink:green,.12);
  const readable=(bg,preferred)=>contrast(bg,preferred)>=4.5?preferred:contrast(bg,"#ffffff")>=contrast(bg,"#000000")?"#ffffff":"#000000";
  const accentInk=[green,gold,ink].find(c=>contrast(c,card)>=4.5&&contrast(c,paper)>=4.5)||readable(card,ink);
  const accentFill=[green,gold,ink].find(c=>contrast(c,card)>=3&&contrast(c,paper)>=3)||accentInk;
  return {dark,action,secondary,actionInk:readable(action,ink),secondaryInk:readable(secondary,ink),accentInk,accentFill};
}
