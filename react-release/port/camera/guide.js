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
module.exports = { inspect, tracker, unpack };
