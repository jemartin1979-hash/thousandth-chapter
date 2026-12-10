const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('app.js', 'utf8');
const quadSource = source.slice(source.indexOf('function validQuad('), source.indexOf('function detectCoverQuad('));
const editorStart = source.indexOf('function rotatePhotoOutline(');
const editorEnd = source.indexOf("finally { URL.revokeObjectURL(url); }", editorStart);
assert.ok(editorStart > 0 && editorEnd > editorStart);
const editorSource = source.slice(editorStart, source.indexOf('\n}', editorEnd) + 2);
const square = [{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];
const initial = [{x:.125,y:.25},{x:.875,y:.125},{x:.75,y:.875},{x:.25,y:.75}];
const copy = value => JSON.parse(JSON.stringify(value));

function element() {
  return {
    attributes:{}, children:[], style:{setProperty(name,value){this[name]=value;}},
    setAttribute(key,value){this.attributes[key]=String(value);},
    append(child){this.children.push(child);},
    prepend(child){this.children.unshift(child);},
    replaceWith(){}, setPointerCapture(){},
    getBoundingClientRect:()=>({left:0,top:0,width:400,height:600}),
    getContext:()=>({fillRect(){},drawImage(){},setTransform(){},resetTransform(){},getImageData:()=>({data:[]})})
  };
}

async function editor(action, signature=false) {
  let resolveDialog;
  const ready = new Promise(resolve=>{resolveDialog=resolve;});
  const controls = Object.fromEntries(['outline','shadows','auto','rotate','full','apply','photo-error'].map(k=>[k,element()]));
  const stage = controls.outline, svg=element(), paths={};
  stage.querySelector = () => svg;
  svg.querySelector = key => (paths[key] ??= element());
  const outputs = [], released=[];let readyCalls=0;
  const context = vm.createContext({
    Image:class { naturalWidth=400; naturalHeight=600; set src(value){queueMicrotask(()=>this.onload());} },
    URL:{createObjectURL:()=>'photo',revokeObjectURL:url=>released.push(url)},
    modal:{open:true}, document:{createElement:element,createElementNS:element},
    suggestPhotoFrame:()=>({detected:true,points:copy(initial)}), fullPhotoFrame:()=>copy(square),
    rectifyCover:(input,q,reduce)=>{outputs.push({size:[input.width,input.height],quad:copy(q),reduce});return 'jpeg';},
    openPhotoDialog:(title,html)=>{
      assert.match(html,/>Use Full Photo</);assert.match(html,/>Use Crop</);
      assert.match(html,/data-outline>/);assert.doesNotMatch(html,/data-result/);
      let finish;
      const result=new Promise(resolve=>{finish=resolve;});
      resolveDialog({finish});
      return {dialog:{querySelector:s=>controls[s.slice(6,-1)]},result,finish};
    }
  });
  vm.runInContext(quadSource+editorSource,context);
  const result = context.editBookPhoto({}, {isConnected:true}, signature, {isCurrent:()=>true,onReady:()=>{
    readyCalls++;
    assert.equal(svg.children.length,4,'Loading ends only after crop controls are ready.');
  }});
  const {finish} = await ready;
  assert.equal(outputs.length,0,'Opening presents the source and outline without rectifying first.');
  assert.match(paths['.crop-mask'].attributes.d,/^M0 0 H1 V1 H0 Z M/);
  assert.equal(svg.children.length,4,'Every outline edge is independently draggable.');
  action({controls,stage,svg,finish});
  const value=await result;
  assert.deepEqual(released,['photo']);
  assert.equal(readyCalls,1);
  return {value,outputs};
}

const loadingSource=source.slice(source.indexOf('function beginBookPhotoLoading('),source.indexOf('function rotatePhotoOutline('));
const clickStart=source.indexOf("const cropExistingButton=$('#cropExistingCover');");
const clickSource=source.slice(clickStart,source.indexOf('\nshowCover();',clickStart));
assert.ok(loadingSource && clickStart>0);
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject};};
const settle=async()=>{for(let i=0;i<5;i++)await Promise.resolve();};

function loadingFixture() {
  function target() {
    const listeners=new Map();
    return {listeners,isConnected:true,open:true,children:[],attributes:{},style:{},
      addEventListener(name,fn){if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);},
      removeEventListener(name,fn){listeners.get(name)?.delete(fn);},
      dispatch(name){for(const fn of [...(listeners.get(name)||[])])fn();},
      append(child){this.children.push(child);child.parentNode=this;},
      remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(child=>child!==this);this.isConnected=false;},
      setAttribute(name,value){this.attributes[name]=value;},removeAttribute(name){delete this.attributes[name];}
    };
  }
  const body=target(),modal=target(),owner=target(),button=target(),form={isConnected:true};
  const viewport=Object.assign(target(),{offsetLeft:4,offsetTop:18,width:360,height:620});
  const window=Object.assign(target(),{visualViewport:viewport});
  button.closest=()=>owner;
  const frames=[],observers=[],image=deferred(),cropDecoded=deferred(),cropped=deferred(),alerts=[];
  let catalogCalls=0,cropCalls=0,encode,resetCalls=0;
  const context=vm.createContext({window,modal,form,document:{body,createElement:name=>name==='canvas'?{
    getContext:()=>({drawImage(){}}),toBlob:callback=>{encode=callback;}
  }:target()},
    MutationObserver:class {constructor(callback){this.callback=callback;observers.push(this);}observe(){}disconnect(){this.disconnected=true;}},
    requestAnimationFrame:callback=>frames.push(callback),
    catalogImagePixels:()=>{catalogCalls++;return image.promise;},
    editBookPhoto:async(file,passedForm,signature,options)=>{
      cropCalls++;assert.equal(passedForm,form);assert.equal(signature,false);
      await cropDecoded.promise;
      if(!options.isCurrent())return null;
      options.onReady();return cropped.promise;
    },
    $:()=>button,currentCover:'original-cover',coverPending:false,signaturePending:false,dirty:false,
    resetCrop:()=>{resetCalls++;},alert:message=>alerts.push(message)
  });
  vm.runInContext(loadingSource+clickSource,context);
  async function paint(){assert.equal(frames.length,1);frames.shift()();assert.equal(frames.length,1);frames.shift()();await settle();}
  const indicator=()=>owner.children.find(child=>child.className==='book-photo-loading');
  const clean=()=>{
    assert.equal(indicator(),undefined);
    assert.equal(button.attributes['aria-busy'],undefined);
    assert.ok(observers.every(observer=>observer.disconnected));
    for(const object of [modal,owner,window,viewport])assert.ok([...object.listeners.values()].every(set=>set.size===0));
  };
  return {context,owner,modal,button,form,viewport,image,cropDecoded,cropped,alerts,observers,indicator,paint,clean,
    encode:value=>encode(value),calls:()=>({catalogCalls,cropCalls,resetCalls})};
}

async function loadingTransitions() {
  const success=loadingFixture(),done=success.button.onclick();
  assert.ok(success.indicator(),'Spinner is added synchronously on tap, before loading begins.');
  assert.equal(success.indicator().attributes.role,'status');
  assert.equal(success.indicator().attributes['aria-live'],'polite');
  assert.match(success.indicator().innerHTML,/Opening Photo Editor/);
  assert.equal(success.indicator().parentNode,success.owner,'Spinner belongs to the visible top-layer dialog.');
  assert.equal(success.indicator().style.left,'184px');assert.equal(success.indicator().style.top,'328px');
  assert.equal(success.button.disabled,true);assert.equal(success.button.attributes['aria-busy'],'true');
  assert.equal(success.calls().catalogCalls,0,'Image work waits for a paint.');
  await success.button.onclick();assert.equal(success.owner.children.length,1,'Repeat taps do not create duplicate loading jobs.');
  await success.paint();assert.equal(success.calls().catalogCalls,1);
  success.viewport.height=400;success.viewport.dispatch('resize');assert.equal(success.indicator().style.top,'218px');
  success.image.resolve({naturalWidth:400,naturalHeight:600});await settle();
  assert.ok(success.indicator(),'Spinner remains while the PNG is prepared.');
  success.encode({});await settle();assert.equal(success.calls().cropCalls,1);
  assert.ok(success.indicator(),'Spinner remains while the crop image is decoded.');
  assert.equal(success.context.currentCover,'original-cover');
  success.cropDecoded.resolve();await settle();success.clean();
  assert.equal(success.button.disabled,true,'The existing photo-operation guard remains until crop completion.');
  success.cropped.resolve('cropped-cover');await done;
  assert.equal(success.context.currentCover,'cropped-cover');assert.equal(success.context.dirty,true);
  assert.equal(success.calls().resetCalls,1);assert.equal(success.button.disabled,false);assert.equal(success.context.coverPending,false);
  assert.deepEqual(success.alerts,[]);

  const failed=loadingFixture(),failure=failed.button.onclick();await failed.paint();
  failed.image.reject(Error('Download failed'));await failure;failed.clean();
  assert.equal(failed.alerts.length,1);assert.equal(failed.context.currentCover,'original-cover');
  assert.equal(failed.context.coverPending,false);assert.equal(failed.button.disabled,false);

  const encodeFailed=loadingFixture(),badBlob=encodeFailed.button.onclick();await encodeFailed.paint();
  encodeFailed.image.resolve({naturalWidth:400,naturalHeight:600});await settle();encodeFailed.encode(null);await badBlob;
  encodeFailed.clean();assert.equal(encodeFailed.alerts.length,1);assert.equal(encodeFailed.calls().cropCalls,0);

  for(const detach of ['owner-close','modal-close','form-replaced','owner-reopened']) {
    const old=loadingFixture(),late=old.button.onclick();await old.paint();
    if(detach==='form-replaced'){old.form.isConnected=false;old.observers.forEach(observer=>observer.callback());}
    else {const parent=detach==='modal-close'?old.modal:old.owner;parent.open=false;parent.dispatch('close');if(detach==='owner-reopened')parent.open=true;}
    old.clean();
    old.image.resolve({naturalWidth:400,naturalHeight:600});await late;
    assert.equal(old.calls().cropCalls,0,detach+' cannot open a stale crop editor');
    assert.equal(old.context.currentCover,'original-cover');assert.deepEqual(old.alerts,[]);
  }
  const cancelled=loadingFixture(),cancel=cancelled.button.onclick();await cancelled.paint();
  cancelled.image.resolve({naturalWidth:400,naturalHeight:600});await settle();cancelled.encode({});await settle();
  cancelled.owner.open=false;cancelled.owner.dispatch('close');cancelled.clean();
  cancelled.cropDecoded.resolve();await cancel;
  assert.equal(cancelled.context.currentCover,'original-cover');assert.equal(cancelled.context.dirty,false);assert.deepEqual(cancelled.alerts,[]);

  let pendingImage,opened=0;const released=[];
  const stale=vm.createContext({Image:class {set src(value){pendingImage=this;}},URL:{createObjectURL:()=> 'old',revokeObjectURL:value=>released.push(value)},
    modal:{open:true},openPhotoDialog:()=>{opened++;throw Error('Must not open');}});
  vm.runInContext(editorSource,stale);
  const obsolete=stale.editBookPhoto({}, {isConnected:true}, false, {isCurrent:()=>false});
  pendingImage.onload();assert.equal(await obsolete,null);assert.equal(opened,0);assert.deepEqual(released,['old']);
  console.log('PASS: immediate centered loading, paint-before-work, duplicate taps, crop readiness, failure, cancellation and stale-dialog cleanup.');
}

(async()=>{
  const moved=await editor(({controls,stage,svg})=>{
    const edge=svg.children[0];
    edge.onpointerdown({button:0,pointerId:7,clientX:120,clientY:60,preventDefault(){}});
    edge.onpointermove({pointerId:7,clientX:120,clientY:135});
    edge.onpointerup({pointerId:7});
    stage.children[1].onkeydown({key:'ArrowRight',preventDefault(){}});
    controls.apply.onclick();
  });
  const q=moved.outputs[0].quad;
  assert.equal(q[0].x,initial[0].x+.005);assert.equal(q[1].x,initial[1].x);
  assert.equal(q[0].y,initial[0].y+.125);assert.equal(q[1].y,initial[1].y+.125);
  assert.deepEqual(q.slice(2),initial.slice(2));
  const rotated=await editor(({controls})=>{controls.rotate.onclick();controls.apply.onclick();},true);
  assert.deepEqual(rotated.outputs[0],{
    size:[600,400],quad:[initial[3],initial[0],initial[1],initial[2]].map(p=>({x:1-p.y,y:p.x})), reduce:true
  });
  const full=await editor(({controls})=>{controls.rotate.onclick();controls.full.onclick();},true);
  assert.deepEqual(full.outputs,[{size:[600,400],quad:square,reduce:false}]);
  const original=await editor(({controls,stage})=>{
    stage.children[1].onkeydown({key:'ArrowRight',preventDefault(){}});
    for(let i=0;i<4;i++)controls.rotate.onclick();
    controls.auto.onclick();controls.apply.onclick();
  });
  assert.deepEqual(original.outputs[0].quad,initial);
  const cancelled=await editor(({finish})=>finish(null));
  assert.equal(cancelled.value,null);assert.equal(cancelled.outputs.length,0);
  await loadingTransitions();
  console.log('PASS: original photo editor, edge/corner dragging, rotation, crop, full photo and cancel.');
})().catch(error=>{console.error(error);process.exitCode=1;});
