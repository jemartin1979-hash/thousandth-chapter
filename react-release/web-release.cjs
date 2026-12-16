const fs=require('node:fs'),path=require('node:path');
const root=path.resolve('web-dist'),version='1.25.3',build='087';
function put(name,value){fs.writeFileSync(path.join(root,name),typeof value==='string'?value:JSON.stringify(value));}
const indexPath=path.join(root,'index.html');
let index=fs.readFileSync(indexPath,'utf8');
if(!index.includes('</head>')||!index.includes('</body>')) throw Error('Unexpected exported HTML');
if(!index.includes('<meta name="ttc-release"')) {
 index=index.replace('</head>','<meta name="ttc-release" content="1.25.3-087"><meta name="theme-color" content="#6b548e"><link rel="manifest" href="/manifest.json"><link rel="apple-touch-icon" href="/icon-192.png"></head>');
 index=index.replace('</body>','<script>if("serviceWorker" in navigator){window.addEventListener("load",()=>navigator.serviceWorker.register("/sw.js",{updateViaCache:"none"}).catch(()=>{}));}</script></body>');
}
fs.writeFileSync(indexPath,index);
put('manifest.json',{"name":"The Thousandth Chapter","short_name":"My Library","start_url":"./","scope":"./","display":"standalone","background_color":"#ffffff","theme_color":"#6b548e","icons":[{"src":"icon-192.png","sizes":"192x192","type":"image/png"},{"src":"icon-512.png","sizes":"512x512","type":"image/png"}]});
if(!/^\d+$/.test(process.env.TTC_ANDROID_VERSION_CODE||"")||!/^\d+$/.test(process.env.TTC_IOS_BUILD_NUMBER||""))throw Error("Missing verified distribution build counters");
put('update-policy.json',{"beta":true,"latest":version,"releaseBuild":build,"nativeBuilds":{"android":Number(process.env.TTC_ANDROID_VERSION_CODE),"ios":Number(process.env.TTC_IOS_BUILD_NUMBER)},"minimumSupported":{"web":"1.12.4","androidPlay":"1.12.4","androidDev":"1.12.4","ios":"1.12.4"}});
function list(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{const p=path.join(dir,e.name);return e.isDirectory()?list(p):[p]})}
const items=list(root).map(p=>path.relative(root,p)).filter(p=>p!=='sw.js'&&p!=='update-policy.json'&&p!=='metadata.json').map(p=>'/'+p.split(path.sep).map(encodeURIComponent).join('/'));
if(!items.some(p=>p.startsWith('/_expo/static/js/'))||!items.includes('/index.html'))throw Error('Missing React web bundle');
put('sw.js',`const CACHE="ttc-react-web-shell-087";const ASSETS=new Set(${JSON.stringify(items)});self.addEventListener("install",e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll([...ASSETS].map(p=>new Request(p,{cache:"reload"})));await self.skipWaiting()})()));self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));self.addEventListener("fetch",e=>{const u=new URL(e.request.url);if(e.request.method!=="GET"||u.origin!==self.location.origin)return;if(u.pathname==="/sw.js"||u.pathname==="/update-policy.json")return;if(e.request.mode==="navigate"){e.respondWith(fetch(e.request,{cache:"no-cache"}).catch(async()=>await (await caches.open(CACHE)).match("/index.html")||Response.error()));return;}if(ASSETS.has(u.pathname)){e.respondWith((async()=>{const c=await caches.open(CACHE);return await c.match(u.pathname)||fetch(e.request)})());}});`);
console.log('Packaged React web shell and explicit release marker; old IndexedDB and legacy asset cache untouched.');
