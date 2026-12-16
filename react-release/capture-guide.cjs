const { chromium }=require("playwright");
const fs=require("fs");
const path=require("path");
const assert=require("assert/strict");
(async()=>{
 const out=path.resolve("guide-captures");
 fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
 const context=await browser.newContext({viewport:{width:430,height:932},deviceScaleFactor:1,isMobile:true,hasTouch:true,recordVideo:{dir:out,size:{width:430,height:932}}});
 // No requests to production Firebase, accounts, lookup services or public networks.
 await context.route("**/*",route=>new URL(route.request().url()).origin==="http://127.0.0.1:8765"?route.continue():route.abort());
 const captures=[];const started=Date.now();const segments=[];
 const page=await context.newPage();
 page.on("pageerror",e=>console.error("Page error:",e.message));
 await page.goto("http://127.0.0.1:8765/");
 await page.getByRole("tab",{name:"Manage",exact:true}).waitFor({timeout:30000});
 await page.evaluate(()=>{document.addEventListener("pointerdown",e=>{const c=document.createElement("div");Object.assign(c.style,{position:"fixed",left:(e.clientX-14)+"px",top:(e.clientY-14)+"px",width:"28px",height:"28px",border:"3px solid #c99e4f",background:"#e4c36555",borderRadius:"50%",pointerEvents:"none",zIndex:999999});document.body.appendChild(c);setTimeout(()=>c.remove(),450);},true);});
 async function capture(name,expected){
  await page.getByText(expected,{exact:true}).first().waitFor({timeout:10000});await page.waitForTimeout(900);
  await page.screenshot({path:path.join(out,name+".png")});captures.push({name,expected});
 }
 async function tab(name){await page.getByRole("tab",{name,exact:true}).click();await page.waitForTimeout(500);}
 async function button(name){await page.getByRole("button",{name,exact:true}).first().click();await page.waitForTimeout(500);}
 async function attempt(name,fn){const begin=(Date.now()-started)/1000;try{await fn();segments.push({name,begin,end:(Date.now()-started)/1000});}catch(e){console.error("Capture failed:",name,e.message);failures.push(name)}}
 const failures=[];
 try {
 await capture("home","Sample Personal Library");
 await attempt("library",async()=>{await tab("Library");await capture("library","The Garden Of Stars");});
 await attempt("goals",async()=>{await tab("Goals");await capture("goals","Annual Reading Challenge");});
 await attempt("add",async()=>{await tab("Add");await capture("add","Add Book");});
 await attempt("manage",async()=>{await tab("Manage");await capture("manage","Profile & Membership");});
 await attempt("appearance",async()=>{await button("Appearance & Layout");await capture("appearance","Appearance & Layout");});
 await attempt("catalog",async()=>{await tab("Home");await tab("Manage");await button("Catalog Health");await capture("catalog-health","Field Review & Book Covers");await button("Field Review & Book Covers");await capture("field-review","Field Review & Book Covers");});
 await attempt("insights",async()=>{await tab("Home");await tab("Manage");await button("Collection Insights");await capture("insights","Collection Insights");});
 await attempt("organization",async()=>{await tab("Home");await tab("Manage");await button("Library Organization");await capture("organization","Series & Boxed Sets");});
 await attempt("profile",async()=>{await tab("Home");await tab("Manage");await button("Profile & Membership");await capture("profile","Cloud Account");});
 await attempt("about",async()=>{await tab("Home");await tab("Manage");await button("About");await capture("about","About");});
 await attempt("backup",async()=>{await tab("Home");await tab("Manage");await button("Backup & Data");await capture("backup","Backup & Data");});
 } finally {
 await context.close(); await browser.close();
 fs.writeFileSync(path.join(out,"capture-manifest.json"),JSON.stringify({source:"1232f6b2fe9eec23ea2d28568501669223e7d657",version:"1.25.3-088",theme:"Lavender",platform:"React Native Web (mobile viewport)",fictional:true,captures,failures,segments},null,2));
 }
 const raw=fs.readdirSync(out).find(f=>f.endsWith('.webm'));if(raw){for(const seg of segments){require('child_process').spawnSync('ffmpeg',['-loglevel','error','-y','-ss',String(Math.max(0,seg.begin-.2)),'-i',path.join(out,raw),'-t',String(Math.max(1,seg.end-seg.begin+.2)),'-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart',path.join(out,seg.name+'.mp4')],{stdio:'inherit'});}}
 assert(captures.length>=5,"Insufficient verified captures");
})();
