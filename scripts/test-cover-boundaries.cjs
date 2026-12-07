const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(process.argv[2] || 'app.js', 'utf8');
const detector = vm.createContext({});
vm.runInContext(source.slice(source.indexOf('function validQuad('), source.indexOf('function rectifyCover(')), detector);

// Frame coordinates are in the original photograph, clockwise from its top left.
// Render at the app's analysis size, then measure corner displacement on the source.
const fixtures = [
  {name:'Teal cover on quartz with a soft cast shadow', w:1200, h:1500,
    corners:[[210,207],[918,162],[979,1202],[253,1260]],
    surface:[175,157,142], cover:[45,111,106], shadow:[9,13], artwork:true},
  {name:'Burgundy cover with a bright inset border on walnut', w:1440, h:1080,
    corners:[[418,104],[1032,154],[984,958],[357,887]],
    surface:[129,89,66], cover:[92,41,51], shadow:[10,7], artwork:true},
  {name:'Offset blue cover on a flecked stone countertop', w:1500, h:1200,
    corners:[[174,168],[763,99],[857,990],[227,1030]],
    surface:[162,163,157], cover:[80,114,154], shadow:[6,8], artwork:true},
  {name:'Tilted ochre cover with a leftward shadow', w:1200, h:1500,
    corners:[[398,128],[999,357],[676,1267],[89,1034]],
    surface:[117,129,131], cover:[173,118,63], shadow:[-9,5], artwork:true},
  {name:'Plain pale cover on a dark surface', w:1000, h:1500,
    corners:[[168,234],[828,182],[882,1196],[211,1259]],
    surface:[58,60,65], cover:[201,193,176], shadow:[0,0], artwork:false},
  {name:'Bright rectangular title on a low-contrast gray cover', w:1001, h:1001,
    corners:[[70,100],[800,170],[720,930],[15,790]],
    surface:[92,80,66], cover:[77,75,75], shadow:[0,0], titlePanel:true}
];

function raster(scene) {
  const scale = Math.min(1, 210 / Math.max(scene.w, scene.h));
  const width = Math.round(scene.w * scale), height = Math.round(scene.h * scale);
  const points = scene.corners.map(([x,y]) => [x*(width-1)/(scene.w-1), y*(height-1)/(scene.h-1)]);
  const edges = points.map(([x,y],i) => {
    const [endX,endY] = points[(i+1)%4], dx = endX-x, dy = endY-y, length=Math.hypot(dx,dy);
    return {x,y,nx:-dy/length,ny:dx/length};
  });
  const depth = (x,y) => Math.min(...edges.map(edge => (x-edge.x)*edge.nx+(y-edge.y)*edge.ny));
  const data = new Uint8ClampedArray(width*height*4);
  let noiseSeed = 309217;
  for(let y=0;y<height;y++){
    for(let x=0;x<width;x++){
      noiseSeed = (Math.imul(1664525,noiseSeed)+1013904223)>>>0;
      const fleck = noiseSeed/4294967296;
      const grain = 3*Math.sin(.17*x+.12*y) + 4*Math.sin(.22*y+Math.sin(.06*x)) + 7*(fleck-.5);
      const distance = depth(x,y), inside = distance>=0;
      let rgb = inside ? scene.cover : scene.surface;
      let shade = inside ? 2*Math.sin(.1*x) + 3*Math.cos(.06*y) : grain;
      if(!inside && (scene.shadow[0] || scene.shadow[1])) {
        const shadowDepth = depth(x-scene.shadow[0], y-scene.shadow[1]);
        shade -= 52*Math.max(0,Math.min(1,(shadowDepth+2.5)/5));
      }
      if(inside && scene.artwork) {
        // A foil border and central printed art must stay inside the crop.
        if(distance>6 && distance<8) rgb = [216,190,137];
        else if((x-width*.45)**2+(y-height*.52)**2 < (height*.14)**2 && distance>10) rgb=[177,137,86];
      }
      if(scene.titlePanel) {
        const u=x/(width-1), v=y/(height-1);
        shade=inside ? 0 : Math.trunc(3*Math.sin(v*190+u*6) + 2*Math.sin(v*80+u*11));
        if(inside && u>.18 && u<.64 && v>.31 && v<.64) rgb=[180,157,125];
      }
      const index=4*(y*width+x);
      for(let c=0;c<3;c++) data[index+c]=rgb[c]+shade;
      data[index+3]=255;
    }
  }
  return {data,width,height};
}

const failures=[];
for(const scene of fixtures){
  const {data,width,height} = raster(scene);
  const result = detector.suggestPhotoFrame(data,width,height,false);
  const errors = result.points.map((point,index) => {
    const [x,y]=scene.corners[index];
    return Math.hypot(point.x*(scene.w-1)-x,point.y*(scene.h-1)-y);
  });
  const maxError=Math.max(...errors), tolerance=.035*Math.min(scene.w,scene.h);
  console.log(scene.name+' — max corner error '+maxError.toFixed(1)+' source px (limit '+tolerance.toFixed(1)+')');
  if(!result.detected || maxError>tolerance) failures.push(scene.name);
}
assert.deepEqual(failures,[], 'The initial outline should follow all four outer cover corners.');
