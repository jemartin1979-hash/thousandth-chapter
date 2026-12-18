const { detectCoverQuad } = require("./geometry");
function inspect({ data, width: w, height: h }) {
  const detected = detectCoverQuad(data, w, h);
  const q = detected.points;
  const inner = (x, y) =>
    q.every((a, i) => {
      const b = q[(i + 1) % 4];
      return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) > 0.022;
    });
  const y = new Float32Array(w * h);
  for (let j = 0; j < y.length; j++)
    y[j] =
      0.299 * data[j * 4] + 0.587 * data[j * 4 + 1] + 0.114 * data[j * 4 + 2];
  let n = 0,
    white = 0,
    energy = 0,
    light = 0;
  for (let i = 1; i < h - 1; i++)
    for (let j = 1; j < w - 1; j++) {
      if (!inner(j / w, i / h)) continue;
      const k = i * w + j;
      n++;
      light += y[k];
      if (y[k] >= 249) white++;
      energy += (4 * y[k] - y[k - 1] - y[k + 1] - y[k - w] - y[k + w]) ** 2;
    }
  const warning = !detected.detected
    ? "Fit all four edges inside the guide"
    : q.some((p) => Math.min(p.x, p.y, 1 - p.x, 1 - p.y) < 0.015)
      ? "Move back slightly"
      : n < w * h * 0.22
        ? "Move closer"
        : light / n < 38
          ? "Add more light"
          : white / n > 0.06
            ? "Possible glare · tilt the book"
            : energy / n < 95
              ? "Check focus · hold still"
              : "";
  return { ...detected, warning };
}
function tracker() {
  let anchor = null,
    start = 0,
    last = 0;
  return (view, time) => {
    if (view.warning || !view.detected) {
      anchor = null;
      return false;
    }
    if (
      !anchor ||
      time - last > 650 ||
      time <= last ||
      anchor.some(
        (p, i) =>
          Math.hypot(p.x - view.points[i].x, p.y - view.points[i].y) > 0.018,
      )
    ) {
      start = time;
      anchor = view.points;
    }
    last = time;
    return time - start >= 1100;
  };
}
function unpack(rgb, w, h, orientation) {
  const turn =
    { "landscape-right": 1, "portrait-upside-down": 2, "landscape-left": 3 }[
      orientation
    ] || 0;
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const x = i % w,
      y = Math.floor(i / w);
    const j =
      4 *
      (turn === 1
        ? x * h + h - 1 - y
        : turn === 2
          ? w * h - 1 - i
          : turn === 3
            ? (w - 1 - x) * h + y
            : i);
    data[j] = rgb.charCodeAt(i * 3);
    data[j + 1] = rgb.charCodeAt(i * 3 + 1);
    data[j + 2] = rgb.charCodeAt(i * 3 + 2);
    data[j + 3] = 255;
  }
  return { data, width: turn % 2 ? h : w, height: turn % 2 ? w : h };
}

/** Choose a moderate 4:3 still format from actual device capabilities. A
 * full-resolution 12/48MP shot is wasteful when the crop editor normalizes
 * the long edge to 1920 and the final cover to 800. Keep the default format
 * if the available choices would be too small or have mismatched framing. */
function coverCaptureFormat(formats) {
  if (!Array.isArray(formats)) return undefined;
  const f = formats.map(format => {
    const {photoWidth,photoHeight,videoWidth,videoHeight}=format;
    const long=Math.max(photoWidth,photoHeight),short=Math.min(photoWidth,photoHeight);
    const videoLong=Math.max(videoWidth,videoHeight),videoShort=Math.min(videoWidth,videoHeight);
    if (![long,short,videoLong,videoShort].every(Number.isFinite) ||
        long<1600 || short<1150 || long>2560 || short>2000 ||
        videoLong<640 || videoShort<480 ||
        Math.abs(long/short-4/3)>.09 || Math.abs(long/short-videoLong/videoShort)>.08) return null;
    return {format,score:Math.abs(long-1920)/1920+Math.abs(short-1440)/1440+Math.abs(videoLong-1280)/1280*.35};
  }).filter(Boolean).sort((a,b)=>a.score-b.score);
  return f[0]?.format;
}
/** Focus only when the live frame needs it; center the detected book in
 * points in the actual contained preview. Do not hunt during green frames,
 * glare, low light or while a manual focus request is still settling. */
function coverFocusPoint(view, ratio, box, now, lastFocus, manualUntil) {
  if (!box || box.width<24 || box.height<24 || !Number.isFinite(ratio)||ratio<=0 || now<manualUntil) return null;
  const noEdges=!view.detected, soft=view.warning==="Check focus · hold still";
  if(!noEdges&&!soft)return null;
  if(lastFocus!==null && now-lastFocus<(noEdges?3500:1800))return null;
  const w=box.width,h=box.height,fw=Math.min(w,h*ratio),fh=fw/ratio;
  const center=view.detected&&view.points?.length===4?
    {x:view.points.reduce((n,p)=>n+p.x,0)/4,y:view.points.reduce((n,p)=>n+p.y,0)/4}:{x:.5,y:.5};
  return {x:Math.max(1,Math.min(w-1,(w-fw)/2+center.x*fw)),y:Math.max(1,Math.min(h-1,(h-fh)/2+center.y*fh))};
}
module.exports = { inspect, tracker, unpack, coverCaptureFormat, coverFocusPoint };
