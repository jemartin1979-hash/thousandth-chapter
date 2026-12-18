// Adapted from TTC 1.24.3 app.js, using RGBA instead of HTML canvas.
function validQuad(q) {
  if (
    q.length !== 4 ||
    q.some((p) => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y))
  )
    return false;
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i],
      b = q[(i + 1) % 4],
      c = q[(i + 2) % 4];
    if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) <= 0.0001)
      return false;
    area += a.x * b.y - a.y * b.x;
  }
  return area > 0.025;
}
function detectCoverQuad(data, width, height) {
  const points = photoEdgeQuad(data, width, height);
  return { points: points || fullPhotoFrame(), detected: Boolean(points) };
}
function quadMap(q, u, v) {
  const [a, b, c, d] = q,
    dx1 = b.x - c.x,
    dx2 = d.x - c.x,
    dy1 = b.y - c.y,
    dy2 = d.y - c.y,
    dx3 = a.x - b.x + c.x - d.x,
    dy3 = a.y - b.y + c.y - d.y,
    det = dx1 * dy2 - dx2 * dy1;
  const g = Math.abs(det) > 1e-10 ? (dx3 * dy2 - dx2 * dy3) / det : 0,
    h = Math.abs(det) > 1e-10 ? (dx1 * dy3 - dx3 * dy1) / det : 0,
    den = 1 + g * u + h * v;
  return {
    x: (a.x + (b.x - a.x + g * b.x) * u + (d.x - a.x + h * d.x) * v) / den,
    y: (a.y + (b.y - a.y + g * b.y) * u + (d.y - a.y + h * d.y) * v) / den,
  };
}
function fullPhotoFrame() {
  return [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
}

// Score a change of material separately from a change in illumination. The
// outside of a cast shadow often has the same hue as the surrounding table.
function coverEdgeMaps(data, width, height) {
  const size = width * height;
  const rgb = new Float32Array(3 * size);
  const palette = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const left = x ? p - 1 : p,
        right = x + 1 < width ? p + 1 : p;
      const top = y ? p - width : p,
        bottom = y + 1 < height ? p + width : p;
      for (let c = 0; c < 3; c++) {
        rgb[3 * p + c] =
          (4 * data[4 * p + c] +
            data[4 * left + c] +
            data[4 * right + c] +
            data[4 * top + c] +
            data[4 * bottom + c]) /
          8;
      }
      if (
        ((!x || x === width - 1) && y % 6 === 0) ||
        ((!y || y === height - 1) && x % 6 === 0)
      ) {
        const r = rgb[3 * p],
          g = rgb[3 * p + 1],
          b = rgb[3 * p + 2];
        if (
          !palette.some(
            (a) =>
              Math.abs(r - a[0]) + Math.abs(g - a[1]) + Math.abs(b - a[2]) < 35,
          )
        )
          palette.push([r, g, b]);
      }
    }
  }
  const background = new Float32Array(size);
  for (let p = 0; p < size; p++) {
    const r = rgb[3 * p],
      g = rgb[3 * p + 1],
      b = rgb[3 * p + 2];
    let best = 100;
    for (const [pr, pg, pb] of palette) {
      const dr = r - pr,
        dg = g - pg,
        db = b - pb;
      const light = (dr + dg + db) / 3,
        ratio = (r + g + b + 25) / (pr + pg + pb + 25);
      const additive =
        (Math.abs(dr - light) + Math.abs(dg - light) + Math.abs(db - light)) /
        3;
      const scaled =
        (Math.abs(r - pr * ratio) +
          Math.abs(g - pg * ratio) +
          Math.abs(b - pb * ratio)) /
        3;
      const distance = Math.min(additive, scaled) + Math.abs(light) * 0.13;
      if (distance < best) best = distance;
    }
    background[p] = best;
  }
  function axisMaps(vertical) {
    const across = vertical ? width : height,
      along = vertical ? height : width,
      stride = vertical ? 1 : width;
    const radius = Math.max(2, Math.min(5, Math.round(across * 0.025)));
    const maps = [new Float32Array(size), new Float32Array(size)];
    for (let u = 0; u < along; u++)
      for (let v = 2; v < across - 2; v++) {
        const p = vertical ? u * width + v : v * width + u,
          wide = Math.min(radius, v, across - 1 - v) * stride;
        const l = 3 * (p - stride),
          r = 3 * (p + stride),
          wl = 3 * (p - wide),
          wr = 3 * (p + wide);
        let narrow = 0,
          broad = 0,
          consistency = 0;
        for (let c = 0; c < 3; c++) {
          const step = rgb[r + c] - rgb[l + c],
            sustained = rgb[wr + c] - rgb[wl + c];
          narrow += Math.abs(step);
          broad += Math.abs(sustained);
          if (step * sustained > 0)
            consistency += Math.min(Math.abs(step), Math.abs(sustained));
        }
        narrow /= 3;
        broad /= 3;
        consistency /= 3;
        // A thin printed rule has opposite transitions nearby. A penumbra
        // changes brightness over several pixels. Reward a sustained sharp step.
        const sharp = Math.min(1, (narrow / (broad + 1)) * 1.35);
        const edge =
          Math.min(45, consistency) * (0.3 + 0.7 * sharp) +
          Math.min(20, narrow) * 0.24;
        const far = Math.min(radius * 2, v, across - 1 - v) * stride;
        const material =
          (background[p + wide] -
            background[p - wide] +
            (background[p + far] - background[p - far])) /
          2;
        for (let side = 0; side < 2; side++) {
          const inward = side ? -material : material;
          maps[side][p] = Math.max(
            0,
            edge * (0.72 + Math.max(-0.45, Math.min(0.75, inward / 22))),
          );
        }
      }
    return maps;
  }
  return { vertical: axisMaps(true), horizontal: axisMaps(false) };
}

// Vote for straight boundaries anywhere in the image. Keep distinct lines
// and prefix sums so each candidate can be scored between its actual corners.
function coverLines(map, width, height, vertical) {
  const across = vertical ? width : height,
    along = vertical ? height : width,
    mid = (along - 1) / 2;
  const edges = [];
  for (let u = 0; u < along; u++)
    for (let v = 2; v < across - 2; v++) {
      const p = vertical ? u * width + v : v * width + u,
        stride = vertical ? 1 : width,
        strength = map[p];
      if (
        strength >= 5 &&
        strength >= map[p - stride] &&
        strength > map[p + stride]
      )
        edges.push([u - mid, v, strength]);
    }
  const peaks = [];
  for (let angle = -16; angle <= 16; angle++) {
    const slope = angle / 20,
      votes = new Float32Array(across);
    for (const [u, v, strength] of edges) {
      const center = Math.round(v - u * slope);
      if (center > 0 && center < across - 1)
        votes[center] += Math.min(32, strength);
    }
    for (let v = 2; v < across - 2; v++) {
      if (votes[v] >= votes[v - 1] && votes[v] > votes[v + 1]) {
        const score = votes[v] + (votes[v - 1] + votes[v + 1]) * 0.7;
        if (score > along * 0.7) peaks.push({ center: v, slope, score });
      }
    }
  }
  peaks.sort((a, b) => b.score - a.score);
  const lines = [];
  for (const peak of peaks) {
    if (
      lines.some(
        (l) =>
          Math.abs(l.center - peak.center) < 3.3 &&
          Math.abs(l.slope - peak.slope) * along < 9,
      )
    )
      continue;
    const { center, slope } = peak,
      prefix = new Float32Array(along + 1),
      hits = new Float32Array(along + 1);
    const intercept = center - slope * mid;
    for (let u = 0; u < along; u++) {
      const v = Math.round(intercept + slope * u),
        p = vertical ? u * width + v : v * width + u,
        stride = vertical ? 1 : width;
      const strength =
        v < 2 || v >= across - 2
          ? 0
          : Math.max(map[p], map[p - stride] * 0.84, map[p + stride] * 0.84);
      prefix[u + 1] = prefix[u] + Math.min(34, strength);
      hits[u + 1] = hits[u] + Number(strength >= 5.5);
    }
    lines.push({ center, slope, intercept, prefix, hits });
    if (lines.length === 11) break;
  }
  return lines;
}

function coverSideScore(line, start, end) {
  const clamp = (n) =>
    Math.max(0, Math.min(line.prefix.length - 1, Math.round(n)));
  const a = clamp(start),
    b = clamp(end),
    len = b - a;
  if (len < 12) return 0;
  const slice = (arr, i, j) => (arr[j] - arr[i]) / (j - i);
  const coverage = slice(line.hits, a, b);
  if (coverage < 0.56) return 0;
  const inset = Math.max(3, Math.round(len * 0.17));
  const corners = Math.min(
    slice(line.prefix, a, a + inset),
    slice(line.prefix, b - inset, b),
  );
  // A seam on a countertop continues well past the alleged book corners.
  const lo = clamp(a - inset),
    hi = clamp(b + inset);
  const extension =
    ((a > lo ? slice(line.prefix, lo, a) : 0) +
      (hi > b ? slice(line.prefix, b, hi) : 0)) /
    2;
  return (
    (0.62 * slice(line.prefix, a, b) + 0.38 * corners) * coverage -
    0.23 * extension
  );
}

function photoEdgeQuad(data, width, height) {
  if (Math.min(width, height) < 20) return null;
  const maps = coverEdgeMaps(data, width, height);
  const [left, right] = maps.vertical.map((m) =>
    coverLines(m, width, height, true),
  );
  const [top, bottom] = maps.horizontal.map((m) =>
    coverLines(m, width, height, false),
  );
  const intersect = (v, h) => {
    const x = (v.intercept + v.slope * h.intercept) / (1 - v.slope * h.slope);
    return { x, y: h.intercept + h.slope * x };
  };
  let best = null;
  const candidates = [];
  for (const l of left)
    for (const r of right) {
      if (
        r.center - l.center < width * 0.19 ||
        Math.abs(r.slope - l.slope) > 0.65
      )
        continue;
      for (const t of top)
        for (const b of bottom) {
          if (
            b.center - t.center < height * 0.19 ||
            Math.abs(t.slope - b.slope) > 0.65
          )
            continue;
          const q = [
            intersect(l, t),
            intersect(r, t),
            intersect(r, b),
            intersect(l, b),
          ];
          if (
            q.some(
              (p) =>
                p.x < 0.5 ||
                p.y < 0.5 ||
                p.x > width - 1.5 ||
                p.y > height - 1.5,
            )
          )
            continue;
          const [tl, tr, br, bl] = q;
          const area =
            ((br.x - tl.x) * (bl.y - tr.y) - (br.y - tl.y) * (bl.x - tr.x)) /
            (2 * width * height);
          if (area < 0.125 || area > 0.96) continue;
          const scores = [
            coverSideScore(l, tl.y, bl.y),
            coverSideScore(r, tr.y, br.y),
            coverSideScore(t, tl.x, tr.x),
            coverSideScore(b, bl.x, br.x),
          ];
          const weakest = Math.min(...scores);
          if (weakest < 4.5) continue;
          const mean = scores.reduce((sum, n) => sum + n, 0) / 4;
          const score = (0.58 * mean + 0.42 * weakest) * Math.pow(area, 0.42);
          if (score < 5.5) continue;
          const candidate = { q, score, weakest, area };
          candidates.push(candidate);
          if (!best || score > best.score) best = candidate;
        }
    }
  if (!best) return null;
  // An inset title panel can have stronger edges than the book itself.
  // Prefer an independently supported outer cover when all four of its
  // sides surround the panel by a visible margin.
  const inner = best;
  const margin = Math.max(2, Math.min(width, height) * 0.025);
  function surroundsPanel(candidate) {
    if (
      candidate.area < inner.area * 1.55 ||
      candidate.weakest < 7 ||
      candidate.score < inner.score * 0.48
    )
      return false;
    return candidate.q.every((a, i) => {
      const b = candidate.q[(i + 1) % 4],
        dx = b.x - a.x,
        dy = b.y - a.y;
      const required = margin * Math.hypot(dx, dy);
      return inner.q.every(
        (p) => dx * (p.y - a.y) - dy * (p.x - a.x) > required,
      );
    });
  }
  let outer = null;
  for (const candidate of candidates) {
    if ((!outer || candidate.score > outer.score) && surroundsPanel(candidate))
      outer = candidate;
  }
  if (outer) best = outer;
  // Refine the coarse 0.05 slope steps on the winning edges only. Ignore
  // interior print and isolated highlights by requiring support along the side.
  function refine(a,b,map,vertical) {
    const u=p=>vertical?p.y:p.x, v=p=>vertical?p.x:p.y;
    const across=vertical?width:height;
    const slope=(v(b)-v(a))/(u(b)-u(a)), intercept=v(a)-slope*u(a);
    const base={slope,intercept};
    const length=u(b)-u(a);
    if(length<24) return base;
    let sum=0,sx=0,sy=0,sxx=0,sxy=0,hits=0;
    for(let x=Math.ceil(u(a)+length*.06);x<u(b)-length*.06;x++){
      const y=slope*x+intercept;
      let peak=5,pos=0;
      for(let n=Math.max(2,Math.round(y)-6);n<=Math.min(across-3,Math.round(y)+6);n++){
        const value=map[vertical?x*width+n:n*width+x]/(1+.04*(n-y)**2);
        if(value>peak){peak=value;pos=n;}
      }
      if(!pos) continue;
      const w=Math.min(peak,24);
      hits++;sum+=w;sx+=x*w;sy+=pos*w;sxx+=x*x*w;sxy+=x*pos*w;
    }
    if(hits<length*.55) return base;
    const m=(sum*sxy-sx*sy)/(sum*sxx-sx*sx), k=(sy-m*sx)/sum;
    if(!Number.isFinite(m+k)||[a,b].some(p=>Math.abs(m*u(p)+k-v(p))>6)) return base;
    return {slope:m,intercept:k};
  }
  const [a,b,c,d]=best.q;
  const l=refine(a,d,maps.vertical[0],true),r=refine(b,c,maps.vertical[1],true);
  const t=refine(a,b,maps.horizontal[0],false),bt=refine(d,c,maps.horizontal[1],false);
  const refined=[intersect(l,t),intersect(r,t),intersect(r,bt),intersect(l,bt)];
  const chosen=refined.every((p,i)=>p.x>=0&&p.y>=0&&p.x<width&&p.y<height&&
    Math.hypot(p.x-best.q[i].x,p.y-best.q[i].y)<7) ? refined : best.q;
  const points = chosen.map((p) => ({
    x: p.x / (width - 1),
    y: p.y / (height - 1),
  }));
  return validQuad(points) ? points : null;
}
function softenPhotoShadows(image) {
  const { data, width, height } = image;
  const grid = 8,
    cells = Array.from({ length: grid * grid }, () => new Uint32Array(32));
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const i = (y * width + x) * 4,
        lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      cells[
        Math.floor((y * grid) / height) * grid + Math.floor((x * grid) / width)
      ][Math.floor(lum / 8)]++;
    }
  }
  const lights = cells.map((counts) => {
    const target = counts.reduce((sum, n) => sum + n, 0) * 0.85;
    let sum = 0;
    for (let i = 0; i < counts.length; i++) {
      sum += counts[i];
      if (sum >= target) return i * 8 + 4;
    }
    return 255;
  });
  const white = lights.slice().sort((a, b) => b - a)[
    Math.floor(lights.length * 0.1)
  ];
  // Change only locally dim paper or artwork. Preserve uniformly dark material.
  const gain = lights.map((lum) =>
    lum < 70
      ? 1
      : Math.min(1.27, 1 + 0.75 * Math.max(0, white / Math.max(1, lum) - 1)),
  );
  for (let y = 0; y < height; y++) {
    const gy = Math.max(
        0,
        Math.min(grid - 1, ((y + 0.5) * grid) / height - 0.5),
      ),
      row = Math.floor(gy),
      fy = gy - row;
    for (let x = 0; x < width; x++) {
      const gx = Math.max(
          0,
          Math.min(grid - 1, ((x + 0.5) * grid) / width - 0.5),
        ),
        col = Math.floor(gx),
        fx = gx - col;
      const nextRow = Math.min(grid - 1, row + 1),
        nextCol = Math.min(grid - 1, col + 1);
      const g =
        (1 - fy) *
          ((1 - fx) * gain[row * grid + col] +
            fx * gain[row * grid + nextCol]) +
        fy *
          ((1 - fx) * gain[nextRow * grid + col] +
            fx * gain[nextRow * grid + nextCol]);
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) data[i + c] = Math.min(255, data[i + c] * g);
    }
  }
}

// Shrink in rectified-cover coordinates, rather than raw image x/y.
// This trims all four visible edges evenly, even on tilted covers. Express
// the requested margin in pixels of the final (up to 800px) saved image.
function insetCoverQuad(q,width,height,pixels=3,maxDimension=800){
  if(!validQuad(q)||!Number.isFinite(width)||!Number.isFinite(height)||width<1||height<1||!Number.isFinite(pixels)||pixels<=0)return q;
  if(q.every((p,i)=>p.x===fullPhotoFrame()[i].x&&p.y===fullPhotoFrame()[i].y))return q;
  const [a,b,c,d]=q;
  const dist=(p,r)=>Math.hypot((p.x-r.x)*width,(p.y-r.y)*height);
  const w=Math.max(dist(a,b),dist(c,d)),h=Math.max(dist(a,d),dist(b,c));
  const scale=Math.min(1,maxDimension/Math.max(w,h));
  // Leave small details and unusual thin shapes alone rather than erasing them.
  if(w*scale<40||h*scale<40)return q;
  const u=Math.min(.045,pixels/(w*scale)),v=Math.min(.045,pixels/(h*scale));
  const dx1=b.x-c.x,dx2=d.x-c.x,dy1=b.y-c.y,dy2=d.y-c.y;
  const dx3=a.x-b.x+c.x-d.x,dy3=a.y-b.y+c.y-d.y,det=dx1*dy2-dx2*dy1;
  const g=Math.abs(det)>1e-10?(dx3*dy2-dx2*dy3)/det:0,k=Math.abs(det)>1e-10?(dx1*dy3-dx3*dy1)/det:0;
  const ax=b.x-a.x+g*b.x,ay=b.y-a.y+g*b.y,bx=d.x-a.x+k*d.x,by=d.y-a.y+k*d.y;
  const inner=[[u,v],[1-u,v],[1-u,1-v],[u,1-v]].map(([x,y])=>{
    const z=1+g*x+k*y;return {x:(a.x+ax*x+bx*y)/z,y:(a.y+ay*x+by*y)/z};
  });
  return validQuad(inner)?inner:q;
}
function rectifyCover(source, q, reduceShadows = false, maxDimension = 800) {
  if (!validQuad(q)) throw Error("Move the corners to outline the photo.");
  const dist = (a, b) =>
    Math.hypot((a.x - b.x) * source.width, (a.y - b.y) * source.height);
  const w = Math.max(dist(q[0], q[1]), dist(q[2], q[3])),
    h = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  const scale = Math.min(1, maxDimension / Math.max(w, h)),
    out = {};
  out.width = Math.max(1, Math.round(w * scale));
  out.height = Math.max(1, Math.round(h * scale));
  const [a, b, c, d] = q,
    dx1 = b.x - c.x,
    dx2 = d.x - c.x,
    dy1 = b.y - c.y,
    dy2 = d.y - c.y;
  const dx3 = a.x - b.x + c.x - d.x,
    dy3 = a.y - b.y + c.y - d.y,
    det = dx1 * dy2 - dx2 * dy1;
  const g = Math.abs(det) > 1e-10 ? (dx3 * dy2 - dx2 * dy3) / det : 0,
    k = Math.abs(det) > 1e-10 ? (dx1 * dy3 - dx3 * dy1) / det : 0;
  const ax = b.x - a.x + g * b.x,
    ay = b.y - a.y + g * b.y,
    bx = d.x - a.x + k * d.x,
    by = d.y - a.y + k * d.y;
  const src = source.data;
  const image = {
    ...out,
    data: new Uint8ClampedArray(out.width * out.height * 4),
  };
  for (let y = 0; y < out.height; y++) {
    const v = y / Math.max(1, out.height - 1);
    for (let x = 0; x < out.width; x++) {
      const u = x / Math.max(1, out.width - 1),
        denominator = 1 + g * u + k * v;
      const px = Math.max(
        0,
        Math.min(
          source.width - 1,
          ((a.x + ax * u + bx * v) * (source.width - 1)) / denominator,
        ),
      );
      const py = Math.max(
        0,
        Math.min(
          source.height - 1,
          ((a.y + ay * u + by * v) * (source.height - 1)) / denominator,
        ),
      );
      const l = Math.floor(px),
        t = Math.floor(py),
        r = Math.min(source.width - 1, l + 1),
        bot = Math.min(source.height - 1, t + 1),
        fx = px - l,
        fy = py - t;
      const i = (y * out.width + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const top =
          (1 - fx) * src[4 * (t * source.width + l) + ch] +
          fx * src[4 * (t * source.width + r) + ch];
        const bottom =
          (1 - fx) * src[4 * (bot * source.width + l) + ch] +
          fx * src[4 * (bot * source.width + r) + ch];
        image.data[i + ch] = (1 - fy) * top + fy * bottom;
      }
      image.data[i + 3] = 255;
    }
  }
  if (reduceShadows) softenPhotoShadows(image);

  return image;
}
function rotatePhotoOutline(points) {
  // Clockwise rotation puts the previous bottom-left corner at the top left.
  return [points[3], points[0], points[1], points[2]].map((p) => ({
    x: 1 - p.y,
    y: p.x,
  }));
}

function movePhotoOutline(points, index, edge, dx, dy) {
  const nextIndex = (index + 1) % 4,
    moving = edge ? [index, nextIndex] : [index];
  // Move an edge as a unit; keep it parallel and stop both endpoints at the image border.
  const xs = moving.map((i) => points[i].x),
    ys = moving.map((i) => points[i].y);
  dx = Math.max(-Math.min(...xs), Math.min(1 - Math.max(...xs), dx));
  dy = Math.max(-Math.min(...ys), Math.min(1 - Math.max(...ys), dy));
  const next = points.map((p, i) =>
    moving.includes(i) ? { x: p.x + dx, y: p.y + dy } : p,
  );
  return validQuad(next) ? next : null;
}

module.exports = {
  detectCoverQuad,
  fullPhotoFrame,
  validQuad,
  rectifyCover,
  insetCoverQuad,
  rotatePhotoOutline,
  movePhotoOutline,
};
