const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('app.js', 'utf8');
const context = vm.createContext({});
vm.runInContext(source.slice(source.indexOf('function validQuad('), source.indexOf('function rectifyCover(')), context);

function photo(width, height, pixel) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y=0; y<height; y++) {
    for (let x=0; x<width; x++) {
      const level=pixel(x,y);
      data.set([level,level,level,255],4*(y*width+x));
    }
  }
  return data;
}
const w=120, h=100;
const frame=context.suggestPhotoFrame(photo(w,h,()=>192),w,h,false);
assert.equal(frame.detected,false);
assert.equal(frame.points[2].x,1);
const edges=context.photoEdgeQuad(photo(w,h,(x,y)=>{
  const inside=x>=22+y*.09 && x<=96-y*.06 && y>12+x*.05 && y<88-x*.04;
  return inside?200:30+(y%4)*5;
}),w,h);
assert.ok(edges && context.validQuad(edges));
assert.ok(Math.abs(edges[0].x-.195)<.035 && Math.abs(edges[2].y-.84)<.05);
const ink=photo(w,h,(x,y)=>{
  const y0=53+Math.sin(x/4)*5;
  return x>28 && x<95 && Math.abs(y-y0)<2 ? 37 : 165+Math.round(x*.6);
});
const signature=context.suggestPhotoFrame(ink,w,h,true);
assert.equal(signature.detected,true);
assert.ok(signature.points[0].x<28/w && signature.points[0].x>.1);
assert.ok(signature.points[2].y>58/h && signature.points[2].y<.8);
assert.equal(context.detectSignatureInk(photo(w,h,(x)=>140+x*.7),w,h),null);
const image={data:photo(w,h,x=>x<60?150:224),width:w,height:h};
context.softenPhotoShadows(image);
assert.ok(image.data[(w*45+15)*4]>158);
assert.equal(image.data[(w*45+99)*4],224);
console.log('PASS: perspective edges, full-frame fallback, signature crop, shadow reduction');

const catalog=vm.createContext({TTC_GOOGLE_BOOKS_API_KEY:'fixture',URL,Promise,console,validISBN:s=>s.length===13,cleanISBN:s=>s,normISBN:s=>s});
vm.runInContext(source.slice(source.indexOf('function catalogCoverURL('),source.indexOf('function googleBook(')),catalog);
const url='https://books.google.com/books/content?id=n4r70QEACAAJ&printsec=frontcover&img=1&zoom=5';
assert.equal(catalog.bestGoogleCover({thumbnail:url,large:'http://books.google.com/large'}),'https://books.google.com/large');
const large=new URL(catalog.largerCatalogCover(url));
assert.equal(large.searchParams.get('id'),'n4r70QEACAAJ');
assert.equal(large.searchParams.get('zoom'),'1');
assert.ok(Number(large.searchParams.get('w'))>=600);
const bordered=photo(100,150,(x,y)=>x>=5 && x<92 && y>=6 && y<140 ? 45:255);
const trimmed=catalog.catalogCoverFrame(bordered,100,150);
assert.deepEqual({...trimmed},{x:4,y:5,w:89,h:136,width:100,height:150});
assert.equal(catalog.catalogCoverFrame(photo(100,150,()=>246),100,150),null);
assert.equal(catalog.catalogCoverFrame(photo(100,150,(x,y)=>y===23 && x>40 && x<55 ? 74:255),100,150),null);
assert.equal(catalog.googleCoverPlaceholder(bordered,100,150),false);
(async()=>{
 let best='',queries=[],allow=true;
 const isbn='9781662523298', open='https://covers.openlibrary.org/b/isbn/'+isbn+'-L.jpg?default=false';
 catalog.inspectCatalogCover=async href=>href===large.href?{url:href,size:300*480,frame:null}:href===open?{url:href,size:500*810,frame:null}:null;
 catalog.fetchJSON=async q=>{queries.push(q);throw Error('429')};
 await catalog.improveCatalogCover({cover:url,isbn,googleVolumeId:'n4r70QEACAAJ'},()=>allow,src=>{best=src});
 assert.equal(best,open);
 assert.equal(queries.length,1);
 // Closing the editor, removing a cover, or choosing a replacement during
 // lookup prevents an old result from changing the new choice.
 catalog.inspectCatalogCover=async href=>{allow=false;return {url:href,size:10000,frame:null}};
 best='my-photo';allow=true;
 await catalog.improveCatalogCover({cover:url,isbn},()=>allow,src=>{best=src});
 assert.equal(best,'my-photo');
 console.log('PASS: catalog image sizes, edition fallback, safe borders and manual replacements');
})().catch(error=>{console.error(error);process.exitCode=1});
