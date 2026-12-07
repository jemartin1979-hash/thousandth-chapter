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
  const outputs = [], released=[];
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
  const result = context.editBookPhoto({}, {isConnected:true}, signature);
  const {finish} = await ready;
  assert.equal(outputs.length,0,'Opening presents the source and outline without rectifying first.');
  assert.match(paths['.crop-mask'].attributes.d,/^M0 0 H1 V1 H0 Z M/);
  assert.equal(svg.children.length,4,'Every outline edge is independently draggable.');
  action({controls,stage,svg,finish});
  const value=await result;
  assert.deepEqual(released,['photo']);
  return {value,outputs};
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
  console.log('PASS: original photo editor, edge/corner dragging, rotation, crop, full photo and cancel.');
})().catch(error=>{console.error(error);process.exitCode=1;});
