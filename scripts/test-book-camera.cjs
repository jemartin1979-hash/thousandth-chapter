const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const src = fs.readFileSync('app.js','utf8');
function section(start, end) {
  const a = src.indexOf(start), b = src.indexOf(end,a);
  assert.ok(a >= 0 && b > a, 'camera integration missing: '+start);
  return src.slice(a,b);
}
function page(getPhoto) {
  const inputs = new Map(), alerts = [], edited = [], nativeQueries=[];
  function $(id) {
    if (!inputs.has(id)) inputs.set(id,{clicks:0,files:[],click(){this.clicks++}});
    return inputs.get(id);
  }
  const instance = {
    limited:false, $, stopScan(){}, modal:{open:true}, form:{isConnected:true}, resetCrop(){},
    signaturePhotoImage:photo=>photo, alert:message=>alerts.push(message),
    editBookPhoto: async(file,form,signature)=>{edited.push({file,signature});return 'jpeg'},
    Capacitor: {
      isNativePlatform:()=>Boolean(getPhoto),
      isPluginAvailable:name=>{nativeQueries.push(name);return Boolean(getPhoto)}
    },
    TTCNativeCamera:getPhoto?{getPhoto}:null,
    fetch:async path=>{
      assert.equal(path,'capacitor://localhost/_capacitor_file_/cover.jpg');
      return {ok:true,blob:async()=>({type:'image/jpeg',source:'native'})};
    }
  };
  vm.createContext(instance);
  vm.runInContext("let currentCover='before',signaturePhoto='before',dirty=false,catalog=false,allowAutomaticCover=false;"+
    section('function nativeBookCamera()', 'function signaturePhotoImage(')+
    section('let coverPending=false, signaturePending=false;', "if(!limited)$('#removeSignature').onclick"),instance);
  return {$, alerts, edited, nativeQueries, state:()=>vm.runInContext('({coverPending,signaturePending,currentCover,signaturePhoto,dirty})',instance)};
}
const tick = ()=>new Promise(r=>setImmediate(r));

(async()=>{
  for (const [button,input,label] of [['photoCamera','coverCameraFile','Cover'],['signatureCamera','signatureCameraFile','Signature']]) {
    assert.match(src,new RegExp('<button type="button" id="'+button+'" class="primary action-button"[^>]*>Take '+label+' Photo</button>'));
    assert.match(src,new RegExp('<input id="'+input+'" type="file" accept="image/\\*" capture="environment" hidden>'));
  }
  assert.match(src,/<button type="button" id="chooseCoverPhoto" class="primary action-button">Choose Cover Photo<\/button>/);
  assert.match(src,/<input id="photo" type="file" accept="image\/\*" hidden>/);
  const browser=page();
  browser.$('#chooseCoverPhoto').onclick();
  assert.equal(browser.$('#photo').clicks,1);
  assert.equal(browser.$('#coverCameraFile').clicks,0);
  for (const [button,capture,signature] of [['#photoCamera','#coverCameraFile',false],['#signatureCamera','#signatureCameraFile',true]]) {
    browser.$(button).onclick();
    assert.equal(browser.$(capture).clicks,1); // before even one asynchronous tick
    assert.equal(browser.state().coverPending||browser.state().signaturePending,false);
    const image={name:'chosen.png'};
    browser.$(capture).files=[image];browser.$(capture).onchange();await tick();
    assert.equal(browser.edited.at(-1).file,image);
    assert.equal(browser.edited.at(-1).signature,signature);
    assert.equal(browser.$(capture).value,'');
  }
  browser.$('#photo').files=[{name:'gallery.png'}];browser.$('#photo').onchange();await tick();
  assert.equal(browser.edited.at(-1).file.name,'gallery.png');
  let accept, calls=0;
  const native=page(options=>{
    calls++;
    assert.equal(options.source,'CAMERA');assert.equal(options.resultType,'uri');
    assert.equal(options.allowEditing,false);assert.equal(options.saveToGallery,false);
    return new Promise(resolve=>{accept=resolve});
  });
  native.$('#photoCamera').onclick();native.$('#signatureCamera').onclick();
  assert.equal(calls,1);assert.equal(native.$('#coverCameraFile').clicks,0);
  accept({webPath:'capacitor://localhost/_capacitor_file_/cover.jpg'});await tick();
  assert.equal(native.edited[0].file.source,'native');assert.equal(native.edited[0].signature,false);
  assert.equal(native.state().coverPending,false);assert.equal(native.state().currentCover,'jpeg');
  const cancelled=page(async()=>{throw Error('User cancelled photos app')});
  cancelled.$('#signatureCamera').onclick();await tick();
  assert.equal(cancelled.edited.length,0);assert.equal(cancelled.state().signaturePhoto,'before');
  assert.equal(cancelled.state().signaturePending,false);assert.equal(cancelled.alerts.length,0);
  const denied=page(async()=>{throw Error('User denied access to camera')});
  denied.$('#photoCamera').onclick();await tick();
  assert.equal(denied.alerts.length,1);assert.equal(denied.state().coverPending,false);assert.equal(denied.edited.length,0);
  console.log('PASS: direct phone camera, front-end button wiring, browser capture and gallery, cancellation and permissions');
})().catch(err=>{console.error(err);process.exitCode=1});
