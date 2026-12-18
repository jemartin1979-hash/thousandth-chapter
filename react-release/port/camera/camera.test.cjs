const assert = require("node:assert/strict");
const { inspect, tracker, unpack } = require("./guide");
const {
  rectifyCover,
  rotatePhotoOutline,
  movePhotoOutline,
  fullPhotoFrame,
} = require("./geometry");
const jpeg = require("jpeg-js");
function frame(mode) {
  const data = new Uint8ClampedArray(120 * 160 * 4).fill(40);
  for (let y = 15; y < 145; y++)
    for (let x = 15; x < 105; x++) {
      const n =
        mode === "blur"
          ? 180
          : mode === "glare" && x > 70
            ? 255
            : mode === "empty"
              ? 40
              : x % 10 < 2
                ? 150
                : 220;
      const i = (120 * y + x) * 4;
      data.set([n, n, n, 255], i);
    }
  return { data, width: 120, height: 160 };
}
const pic = frame(),
  good = inspect(pic);
assert.equal(good.warning, "");
assert.equal(inspect(frame("empty")).detected, false);
assert.match(inspect(frame("blur")).warning, /focus/);
assert.match(inspect(frame("glare")).warning, /glare/);
const track = tracker();
for (const t of [0, 250, 500, 750, 1000]) assert(!track(good, t));
assert(
  !track(
    { ...good, points: good.points.map((p) => ({ ...p, x: p.x + 0.04 })) },
    1250,
  ),
);
assert(!track(good, 1500));
assert(!track(inspect(frame("glare")), 1750));
for (const t of [2000, 2250, 2500, 2750, 3000]) assert(!track(good, t));
assert(track(good, 3250));
assert(!track(good, 4300));
const q = good.points;
assert.equal(movePhotoOutline(q, 0, false, 1, 1), null);
const moved = movePhotoOutline(q, 0, true, 0, 0.03);
assert.equal(moved[1].y, q[1].y + 0.03);
assert.equal(moved[2], q[2]);
let rotated = q;
for (let i = 0; i < 4; i++) rotated = rotatePhotoOutline(rotated);
assert(rotated.every((p, i) => Math.hypot(p.x - q[i].x, p.y - q[i].y) < 1e-8));
const before = pic.data.slice();
const result = rectifyCover(pic, moved, true);
assert.deepEqual(before, pic.data);
assert(result.height > 118 && result.height < 134);
assert.equal(rectifyCover(pic, fullPhotoFrame()).width, 120);
const tilted = rectifyCover(pic, movePhotoOutline(q, 0, false, 0.08, 0.04));
const roundtrip = jpeg.decode(jpeg.encode(tilted, 83).data, {
  useTArray: true,
});
assert.equal(roundtrip.width, tilted.width);
const pixels = unpack(
  String.fromCharCode(11, 12, 13, 14, 15, 16),
  2,
  1,
  "landscape-right",
);
assert.equal(pixels.height, 2);
assert.equal(pixels.data[4], 14);
console.log(
  "PASS live guide checks, motion and timing, manual adjustments, rotation, perspective, shadows, JPEG and original preservation",
);
const { withCover } = require("./draft");
const saved = {
  id: "abc",
  cover: "original",
  catalogCoverFrame: { x: 1 },
  coverZoom: 2,
  notes: "keep",
};
const draft = withCover(saved, "replacement");
assert.equal(saved.cover, "original");
assert.equal(draft.cover, "replacement");
assert.equal(draft.coverZoom, 1);
assert.equal(draft.notes, saved.notes);
assert(!("catalogCoverFrame" in draft));
console.log("PASS draft cover change leaves saved book intact");

{
  const {detectCoverQuad}=require("./geometry");
  const width=252,height=360,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++){
    const inside=y>=31 && y<=325 && x>=24+.017*y && x<=228-.018*y;
    data.set(inside?[51,32,100,255]:[229,222,201,255],4*(y*width+x));
  }
  const scan=detectCoverQuad(data,width,height);
  assert(scan.detected);
  [[25,31],[227,31],[222,325],[30,325]].forEach(([x,y],i)=>{
    const p=scan.points[i];
    assert(Math.hypot(p.x*(width-1)-x,p.y*(height-1)-y)<3,JSON.stringify(scan));
  });
  assert(!detectCoverQuad(new Uint8ClampedArray(width*height*4),width,height).detected);
  console.log("PASS tilted cover edge refinement and blank frame fallback");
}

{
 const {coverCaptureFormat,coverFocusPoint}=require("./guide");
 const {insetCoverQuad}=require("./geometry");
 const moderate={photoWidth:1920,photoHeight:1440,videoWidth:1280,videoHeight:960};
 const huge={...moderate,photoWidth:4000,photoHeight:3000};
 const widescreen={...moderate,videoHeight:720};
 assert.equal(coverCaptureFormat([huge,widescreen,moderate]),moderate);
 assert.equal(coverCaptureFormat([huge,widescreen]),undefined);
 const box={width:300,height:400};
 assert.deepEqual(coverFocusPoint({detected:false},.75,box,10000,null,0),{x:150,y:200});
 assert.equal(coverFocusPoint({detected:false},.75,box,11000,10000,0),null);
 assert.equal(coverFocusPoint(good,.75,box,15000,10000,0),null);
 assert.equal(coverFocusPoint({detected:false},.75,box,15000,10000,16000),null);
 assert(coverFocusPoint({...good,warning:"Check focus · hold still"},.75,box,15000,10000,0));
 const frame=[{x:.1,y:.1},{x:.9,y:.1},{x:.9,y:.9},{x:.1,y:.9}];
 const inset=insetCoverQuad(frame,1000,1000,3);
 assert(Math.abs(inset[0].x-.103)<1e-8&&Math.abs(inset[0].y-.103)<1e-8);
 assert(Math.abs(inset[2].x-.897)<1e-8&&Math.abs(inset[2].y-.897)<1e-8);
 assert.equal(frame[0].x,.1);
 const full=fullPhotoFrame();
 assert.equal(insetCoverQuad(full,1000,1000),full);
 console.log("PASS supported smaller cover capture, throttled automatic focus and three-output-pixel inward crop");
}
