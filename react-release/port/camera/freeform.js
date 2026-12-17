// A normalized simple polygon, with no perspective transform. Limit editing
// complexity and bound decoded photo / exported RGBA memory.
const MAX_POINTS=40, MAX_DATA_URL=850000;
const clamp=v=>Math.max(0,Math.min(1,v));
const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
function on(a,b,c){return Math.abs(cross(a,b,c))<1e-9&&c.x>=Math.min(a.x,b.x)-1e-9&&c.x<=Math.max(a.x,b.x)+1e-9&&c.y>=Math.min(a.y,b.y)-1e-9&&c.y<=Math.max(a.y,b.y)+1e-9}
function intersects(a,b,c,d){return (cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0)||on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b)}
function validPolygon(q){
 if(!Array.isArray(q)||q.length<3||q.length>MAX_POINTS||q.some(p=>!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<0||p.x>1||p.y<0||p.y>1))return false;
 let area=0;
 for(let i=0;i<q.length;i++){
  const a=q[i],b=q[(i+1)%q.length];if(Math.hypot(b.x-a.x,b.y-a.y)<.002)return false;
  area+=a.x*b.y-a.y*b.x;
  for(let j=i+2;j<q.length;j++){if(j===q.length-1&&i===0)continue;if(intersects(a,b,q[j],q[(j+1)%q.length]))return false}
 }
 return Math.abs(area)>.004;
}
function movePoint(q,i,x,y){const next=q.map((p,j)=>i===j?{x:clamp(x),y:clamp(y)}:p);return validPolygon(next)?next:q}
function insertPoint(q,i){if(q.length>=MAX_POINTS)return q;const a=q[i],b=q[(i+1)%q.length],next=[...q.slice(0,i+1),{x:(a.x+b.x)/2,y:(a.y+b.y)/2},...q.slice(i+1)];return validPolygon(next)?next:q}
function removePoint(q,i){const next=q.filter((_,j)=>j!==i);return validPolygon(next)?next:q}
function contains(q,x,y){let inside=false;for(let i=0,j=q.length-1;i<q.length;j=i++){const a=q[i],b=q[j];if((a.y>y)!==(b.y>y)&&x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)inside=!inside}return inside}
function cutout(source,q,max=800){
 if(!validPolygon(q))throw Error('Outline must not cross itself.');
 if(!Number.isInteger(source.width)||!Number.isInteger(source.height)||source.width<=0||source.height<=0||source.width*source.height>4000000||source.data.length!==source.width*source.height*4)throw Error('Photo size unavailable.');
 const l=Math.floor(Math.min(...q.map(p=>p.x))*source.width),t=Math.floor(Math.min(...q.map(p=>p.y))*source.height),r=Math.ceil(Math.max(...q.map(p=>p.x))*source.width),b=Math.ceil(Math.max(...q.map(p=>p.y))*source.height);
 const scale=Math.min(1,max/Math.max(r-l,b-t)),width=Math.max(1,Math.round((r-l)*scale)),height=Math.max(1,Math.round((b-t)*scale)),data=new Uint8Array(width*height*4);
 // Four sub-pixel samples antialias the border. No projective mapping or stretch.
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  let alpha=0,red=0,green=0,blue=0;
  for(const oy of [.25,.75])for(const ox of [.25,.75]){
   const sx=l+(x+ox)*(r-l)/width,sy=t+(y+oy)*(b-t)/height;
   if(!contains(q,sx/source.width,sy/source.height))continue;
   const i=4*(Math.min(source.height-1,Math.floor(sy))*source.width+Math.min(source.width-1,Math.floor(sx))),a=source.data[i+3]/255;
   alpha+=a;red+=a*source.data[i];green+=a*source.data[i+1];blue+=a*source.data[i+2];
  }
  if(alpha){const i=(y*width+x)*4;data.set([Math.round(red/alpha),Math.round(green/alpha),Math.round(blue/alpha),Math.round(alpha*255/4)],i)}
 }
 return {width,height,data};
}
// Portable, standards-compliant RGBA PNG (stored DEFLATE blocks). Native/web
// image manipulation may subsequently compress it; this fallback retains alpha.
const bytes=n=>Uint8Array.of(n>>>24,(n>>>16)&255,(n>>>8)&255,n&255);
function join(parts){const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let i=0;for(const p of parts){out.set(p,i);i+=p.length}return out}
const table=Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0});
function chunk(type,data){const body=join([Uint8Array.from(type,c=>c.charCodeAt(0)),data]);let crc=0xffffffff;for(const v of body)crc=(crc>>>8)^table[(crc^v)&255];return join([bytes(data.length),body,bytes((crc^0xffffffff)>>>0)])}
function png({width,height,data}){
 const rows=new Uint8Array((width*4+1)*height);for(let y=0;y<height;y++)rows.set(data.subarray(y*width*4,(y+1)*width*4),y*(width*4+1)+1);
 const blocks=[Uint8Array.of(0x78,0x01)];let a=1,b=0;for(const v of rows){a=(a+v)%65521;b=(b+a)%65521}
 for(let i=0;i<rows.length;i+=65535){const n=Math.min(65535,rows.length-i),inv=65535-n;blocks.push(Uint8Array.of(i+n===rows.length?1:0,n&255,n>>>8,inv&255,inv>>>8),rows.subarray(i,i+n))}
 blocks.push(bytes((b*65536+a)>>>0));return join([Uint8Array.of(137,80,78,71,13,10,26,10),chunk('IHDR',join([bytes(width),bytes(height),Uint8Array.of(8,6,0,0,0)])),chunk('IDAT',join(blocks)),chunk('IEND',new Uint8Array())]);
}
function fits(bytes){return 22+4*Math.ceil(bytes.length/3)<=MAX_DATA_URL}
module.exports={MAX_POINTS,MAX_DATA_URL,validPolygon,movePoint,insertPoint,removePoint,cutout,png,fits};
