// Pinned OCR code/model; no CDN and no third-party image processor.
// Do not include in the startup service-worker precache. Load and cache on demand.
const fs=require('node:fs'),path=require('node:path');
const packageDir=name=>path.dirname(require.resolve(name+'/package.json'));
function packageLocalOCR(root){
 const engine=packageDir('tesseract.js'),core=packageDir('tesseract.js-core'),lang=packageDir('@tesseract.js-data/eng');
 if(require(path.join(engine,'package.json')).version!=='7.0.0'||require(path.join(core,'package.json')).version!=='7.0.0'||require(path.join(lang,'package.json')).version!=='1.0.0')throw Error('Unexpected local OCR dependency version');
 const target=path.join(root,'ocr','tesseract-7.0.0');fs.mkdirSync(target,{recursive:true});
 for(const [source,name] of [
  [path.join(engine,'dist/tesseract.min.js'),'tesseract.min.js'],
  [path.join(engine,'dist/worker.min.js'),'worker.min.js'],
  [path.join(engine,'dist/tesseract.min.js.LICENSE.txt'),'tesseract.min.js.LICENSE.txt'],
  [path.join(engine,'dist/worker.min.js.LICENSE.txt'),'worker.min.js.LICENSE.txt'],
  [path.join(engine,'LICENSE.md'),'Tesseract.js-LICENSE.md'],
  [path.join(core,'tesseract-core-lstm.wasm.js'),'tesseract-core-lstm.wasm.js'],
  [path.join(core,'LICENSE'),'Tesseract-core-LICENSE.txt'],
  [path.join(lang,'4.0.0_best_int/eng.traineddata.gz'),'eng.traineddata.gz'],
  [path.join(lang,'package.json'),'traineddata-package.json']
 ])fs.copyFileSync(source,path.join(target,name));
}
module.exports={packageLocalOCR};
