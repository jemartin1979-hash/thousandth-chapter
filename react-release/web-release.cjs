const fs=require('node:fs'),path=require('node:path');
const {expo}=require('./app.json');
const {packageLocalOCR}=require('./port/packageLocalOCR.cjs');
const root=path.resolve('web-dist'),version=expo.version;
if(!/^\d+\.\d+\.\d+$/.test(version||'')||!/^\d+$/.test(expo.ios?.buildNumber||'')||Number(expo.ios.buildNumber)<=0)
 throw Error("Invalid source release identity.");
const build=String(Number(expo.ios.buildNumber)).padStart(3,'0');
const androidCode=process.env.TTC_ANDROID_VERSION_CODE,iosCode=process.env.TTC_IOS_BUILD_NUMBER;
if(!/^\d+$/.test(androidCode||'')||!/^\d+$/.test(iosCode||'')||Number(androidCode)<=0||Number(iosCode)!==Number(build))
 throw Error("Missing or mismatched verified distribution build counters.");
const updateClassification=process.env.TTC_UPDATE_CLASSIFICATION;
if(!["optional","recommended"].includes(updateClassification))
 throw Error("Set TTC_UPDATE_CLASSIFICATION to the explicitly approved optional or recommended policy. Required updates need separately verified enforcement.");
function put(name,value){fs.writeFileSync(path.join(root,name),typeof value==='string'?value:JSON.stringify(value));}
const indexPath=path.join(root,'index.html');
let index=fs.readFileSync(indexPath,'utf8');
if(!index.includes('</head>')||!index.includes('</body>')) throw Error('Unexpected exported HTML');
if(!index.includes('<meta name="ttc-release"')) {
 index=index.replace('</head>','<meta name="ttc-release" content="'+version+'-'+build+'"><meta name="theme-color" content="#8969b6"><link rel="manifest" href="/manifest.json"><link rel="apple-touch-icon" href="/icon-192.png"></head>');
 index=index.replace('</body>','<script>if("serviceWorker" in navigator){window.addEventListener("load",()=>navigator.serviceWorker.register("/sw.js",{updateViaCache:"none"}).catch(()=>{}));}</script></body>');
}else{
 index=index.replace(/<meta name="ttc-release" content="[^"]*">/,'<meta name="ttc-release" content="'+version+'-'+build+'">');
}
// Expo stores bundled fonts inside assets/node_modules. Hosting must include
// those output assets; preload the exact locally bundled Great Vibes font.
const fonts=list(root).filter(p=>/GreatVibes_400Regular(?:\.[a-f0-9]+)?\.ttf$/i.test(p));
if(fonts.length>1)throw Error('Ambiguous TTC brand font asset');
if(fonts.length===1){
 const url='/'+path.relative(root,fonts[0]).split(path.sep).map(encodeURIComponent).join('/');
 index=index.replace(/<link[^>]*data-ttc-brand-font[^>]*>/g,'');
 index=index.replace('</head>','<link rel="preload" as="font" type="font/ttf" crossorigin="anonymous" data-ttc-brand-font href="'+url+'"></head>');
}
fs.writeFileSync(indexPath,index);
put('manifest.json',{"name":"The Thousandth Chapter","short_name":"My Library","start_url":"./","scope":"./","display":"standalone","background_color":"#ffffff","theme_color":"#8969b6","icons":[{"src":"icon-192.png","sizes":"192x192","type":"image/png"},{"src":"icon-512.png","sizes":"512x512","type":"image/png"}]});
put('update-policy.json',{"beta":true,"latest":version,"releaseBuild":build,"updateClassification":updateClassification,"nativeBuilds":{"android":Number(process.env.TTC_ANDROID_VERSION_CODE),"ios":Number(process.env.TTC_IOS_BUILD_NUMBER)},"minimumSupported":{"web":"1.12.4","androidPlay":"1.12.4","androidDev":"1.12.4","ios":"1.12.4"}});
function list(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{const p=path.join(dir,e.name);return e.isDirectory()?list(p):[p]})}
packageLocalOCR(root);
const items=list(root).map(p=>path.relative(root,p)).filter(p=>p!=='sw.js'&&p!=='update-policy.json'&&p!=='metadata.json'&&!p.startsWith('ocr'+path.sep)).map(p=>'/'+p.split(path.sep).map(encodeURIComponent).join('/'));
if(!items.some(p=>p.startsWith('/_expo/static/js/'))||!items.includes('/index.html'))throw Error('Missing React web bundle');
put('sw.js',`const CACHE="ttc-react-web-shell-${build}";const ASSETS=new Set(${JSON.stringify(items)});self.addEventListener("install",e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll([...ASSETS].map(p=>new Request(p,{cache:"reload"})));await self.skipWaiting()})()));self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));self.addEventListener("fetch",e=>{const u=new URL(e.request.url);if(e.request.method!=="GET"||u.origin!==self.location.origin)return;if(u.pathname==="/sw.js"||u.pathname==="/update-policy.json")return;if(e.request.mode==="navigate"){e.respondWith(fetch(e.request,{cache:"no-cache"}).catch(async()=>await (await caches.open(CACHE)).match("/index.html")||Response.error()));return;}if(u.pathname.startsWith("/ocr/tesseract-7.0.0/")){e.respondWith((async()=>{const c=await caches.open("ttc-local-ocr-7.0.0");const previous=await c.match(e.request);if(previous)return previous;const response=await fetch(e.request);if(response.ok)try{await c.put(e.request,response.clone())}catch{}return response})());return;}if(ASSETS.has(u.pathname)){e.respondWith((async()=>{const c=await caches.open(CACHE);return await c.match(u.pathname)||fetch(e.request)})());}});`);
console.log('Packaged React web shell and explicit release marker; old IndexedDB and legacy asset cache untouched.');
