// Browser-only local OCR fallback. Nothing is loaded until the user selects a screenshot.
// All executable assets and English language data are packaged on the TTC origin.
const ASSET_ROOT="/ocr/tesseract-7.0.0";
let loading;
function loadEngine(){
 if(typeof globalThis.Tesseract?.createWorker==="function")return Promise.resolve(globalThis.Tesseract);
 if(loading)return loading;
 loading=new Promise((resolve,reject)=>{
  const script=document.createElement("script");
  const finish=error=>{clearTimeout(timer);script.onload=script.onerror=null;if(error){script.remove();reject(error);}else resolve(globalThis.Tesseract);};
  const timer=setTimeout(()=>finish(Error("Local OCR could not load.")),30000);
  script.src=ASSET_ROOT+"/tesseract.min.js";
  script.onload=()=>finish(typeof globalThis.Tesseract?.createWorker==="function"?null:Error("Local OCR unavailable."));
  script.onerror=()=>finish(Error("Local OCR could not load."));
  document.head.appendChild(script);
 }).catch(error=>{loading=null;throw error});
 return loading;
}
function browserOCRAvailable(){
 return typeof document!=="undefined"&&typeof globalThis.createImageBitmap==="function"&&
 (typeof globalThis.TextDetector==="function"||(typeof globalThis.Worker==="function"&&typeof globalThis.WebAssembly==="object"));
}
function toRows(data,width,height){
 const rows=[];
 for(const block of data?.blocks||[])for(const paragraph of block.paragraphs||[])for(const line of paragraph.lines||[]){
  if(!line.bbox||!line.text?.trim())continue;
  const {x0,y0,x1,y1}=line.bbox;
  rows.push({text:line.text.trim(),left:x0/width,top:y0/height,right:x1/width,bottom:y1/height});
 }
 return rows;
}
async function recognizeBrowserScreenshot(uri){
 if(!browserOCRAvailable())throw Error("This browser cannot recognize screenshots locally.");
 if(!/^(?:blob:|data:image\/)/i.test(uri))throw Error("Select a local image.");
 const blob=await (await fetch(uri)).blob();
 if(blob.size>22.5*1024*1024)throw Error("Choose a smaller screenshot.");
 const image=await createImageBitmap(blob);
 try{
  if(image.width*image.height>24_000_000)throw Error("Choose a smaller screenshot.");
  if(typeof globalThis.TextDetector==="function"){
   try{
    const hits=await new globalThis.TextDetector().detect(image);
    if(hits.length)return hits.map(({rawValue,boundingBox:b})=>({text:rawValue,left:b.x/image.width,top:b.y/image.height,right:(b.x+b.width)/image.width,bottom:(b.y+b.height)/image.height}));
   }catch{/* Some browsers advertise TextDetector but cannot run it. */}
  }
  const engine=await loadEngine();
  const canvas=document.createElement("canvas");
  const scale=Math.min(1,3200/Math.max(image.width,image.height),Math.sqrt(6_000_000/(image.width*image.height)));
  canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
  const context=canvas.getContext("2d");
  if(!context)throw Error("Cannot open this image.");
  context.fillStyle="#fff";context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
  let worker;let expired=false;let timer;let fail;
  const failed=new Promise((_,reject)=>{fail=reject;timer=setTimeout(()=>reject(Error("Local OCR timed out.")),90000)});
  const starting=engine.createWorker("eng",1,{workerPath:ASSET_ROOT+"/worker.min.js",corePath:ASSET_ROOT+"/tesseract-core-lstm.wasm.js",langPath:ASSET_ROOT,workerBlobURL:false,errorHandler:e=>fail(Error(String(e)))}).then(async w=>{if(expired){await w.terminate();throw Error("Local OCR timed out.");}worker=w;return w;});
  try{
   await Promise.race([starting,failed]);
   // Sparse text recognizes the two-column retailer layout and decorative labels.
   await Promise.race([worker.setParameters({tessedit_pageseg_mode:"11"}),failed]);
   const {data}=await Promise.race([worker.recognize(canvas,{}, {text:true,blocks:true}),failed]);
   return toRows(data,canvas.width,canvas.height);
  }finally{expired=true;clearTimeout(timer);if(worker)await worker.terminate();canvas.width=canvas.height=0;}
 }finally{image.close();}
}
module.exports={ASSET_ROOT,browserOCRAvailable,recognizeBrowserScreenshot,toRows};
