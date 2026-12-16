const assert=require("node:assert/strict");
const vm=require("node:vm");
const {buildSync}=require("esbuild");
const {goalMetrics}=require("../port/metrics");
const bundle=buildSync({entryPoints:["native/shelfClock.js"],bundle:true,platform:"node",format:"cjs",write:false}).outputFiles[0].text;
const modOut={exports:{}};
vm.runInNewContext(bundle,{module:modOut,exports:modOut.exports});
const {SHELF_PITCH:p,mod,createShelfClock,rejoinStep}=modOut.exports;
let next=0;
const frames=new Map();
const clock=createShelfClock(fn=>{frames.set(++next,fn);return next},id=>frames.delete(id));
let time=0;
function frame(dt=16){
  assert.equal(frames.size,1,"one shared RAF only");
  const [id,fn]=frames.entries().next().value;
  frames.delete(id);time+=dt;fn(time);
}
function shelf(slots,initial=0){
  let x=initial,holding=false,moving=false,dead=0,joined=false;
  const entry={
    tick(previous,_phase,distance){
      if(holding||time<dead) return;
      let dx=distance;
      if(!moving){dx=rejoinStep(x,previous,distance);if(dx===null)return;moving=joined=true}
      assert(dx>=0 && dx<=distance+1e-8);
      x=mod(x+dx,p*slots);
    },
    release(){if(!holding)dead=0;}
  };
  const remove=clock.add(entry);
  return {
    x:()=>x, joined:()=>joined, remove,
    pause(){holding=true;moving=false;joined=false;},
    manual(offset){x=offset;},
    end(delay=3500){holding=false;dead=time+delay;},
  };
}
const aligned=(x,y)=>Math.min(mod(x-y,p),mod(y-x,p))<1e-6;
const a=shelf(4),b=shelf(11);
for(let i=0;i<1500;i++) {frame();assert(aligned(a.x(),b.x()));}
b.pause(); b.manual(215);b.end();
const before=b.x();
for(let i=0;i<200;i++){frame();assert.equal(b.x(),before);}
for(let i=0;i<260&&!b.joined();i++)frame();
assert(b.joined(),"automatic restart aligns within one slot after timeout");
assert(aligned(a.x(),b.x()));
b.pause(); b.manual(555);b.end();
clock.releaseAll();
for(let i=0;i<260&&!b.joined();i++)frame();
assert(b.joined(),"outside touch requests immediate alignment");
assert(aligned(a.x(),b.x()));
const c=shelf(8,24);
for(let i=0;i<260&&!c.joined();i++)frame();
assert(c.joined());
assert(aligned(a.x(),c.x()));
a.remove();b.remove();c.remove();assert.equal(frames.size,0);
console.log("PASS single shared animation clock, different shelf lengths and wraps, manual scrolling, timed and outside-touch aligned restart, late join and frame cancellation");
const now=new Date(2026,6,2);
assert.equal(goalMetrics(100,100,2026,now).pace,"Completed");
assert.equal(goalMetrics(110,100,2025,now).pace,"Completed");
assert.equal(goalMetrics(60,100,2026,now).pace,"On Pace");
assert.equal(goalMetrics(20,100,2026,now).pace,"Behind Pace");
assert.equal(goalMetrics(20,100,2025,now).pace,"Behind Pace");
assert.equal(goalMetrics(0,100,2027,now).pace,"");
assert.equal(goalMetrics(0,0,2026,now).pace,"");
console.log("PASS reading challenge pace states and completed precedence");

// Reproduce Fabric iOS: every scrollTo(animated:false) finishes by emitting
// onMomentumScrollEnd, even though the user did not drag or decelerate.
(async()=>{
  const React=require("react"),{create,act}=require("react-test-renderer");
  global.IS_REACT_ACT_ENVIRONMENT=true;
  const foreground=new Set(),reduceMotion=new Set();
  let reduced=false;
  const rn={
    ScrollView:"ScrollView",View:"View",Platform:{OS:"ios"},
    AccessibilityInfo:{isReduceMotionEnabled:async()=>reduced,addEventListener:(_,fn)=>{reduceMotion.add(fn);return {remove:()=>reduceMotion.delete(fn)}}},
    AppState:{currentState:"active",addEventListener:(_,fn)=>{foreground.add(fn);return {remove:()=>foreground.delete(fn)}}}
  };
  const compiled=buildSync({entryPoints:["native/Shelf.jsx"],bundle:true,packages:"external",platform:"node",format:"cjs",write:false}).outputFiles[0].text;
  const loaded={exports:{}};
  new Function("require","module","exports",compiled)(n=>n==="react-native"?rn:require(n),loaded,loaded.exports);
  const Shelf=loaded.exports.default;
  const actualClock=createShelfClock(fn=>{frames.set(++next,fn);return next},id=>frames.delete(id));
  const positions=[0,0],pending=[];
  const now=Date.now;
  let ui,index=0,emulateIOSEnds=true;
  const props=i=>ui.root.findAllByType("ScrollView")[i].props;
  const event=x=>({nativeEvent:{contentOffset:{x,y:0}}});
  const run=(count)=>{
    for(let i=0;i<count;i++){
      frame();
      for(const [n,x] of pending.splice(0)){
        positions[n]=x;
        props(n).onScroll(event(x));
        if(emulateIOSEnds)props(n).onMomentumScrollEnd(event(x));
      }
    }
  };
  try{
    Date.now=()=>time;
    await act(async()=>{ui=create(React.createElement(React.Fragment,null,...[6,9].map((n,i)=>
      React.createElement(Shelf,{key:i,clock:actualClock},...Array.from({length:n},(_,j)=>React.createElement("View",{key:j}))))),{
        createNodeMock:el=>{if(el.type!=="ScrollView")return null;const i=index++;return {scrollTo:({x,animated})=>{assert.equal(animated,false);pending.push([i,x])}}}
      })});
    await act(async()=>{for(let i=0;i<2;i++)props(i).onLayout({nativeEvent:{layout:{width:360}}})});
    run(160);
    assert(positions[0]>55&&positions[1]>55,"iOS scroll-end callbacks must not pause automatic scrolling");
    assert(aligned(...positions));
    // During a user drag, neither touch cancellation nor a stray native end
    // may restart the shelf. The other shelf keeps moving.
    props(1).onTouchStart();props(1).onScrollBeginDrag();props(1).onTouchCancel();
    props(1).onMomentumScrollEnd(event(positions[1]));
    positions[1]=215;props(1).onScroll(event(215));
    actualClock.releaseAll();run(260);
    assert.equal(positions[1],215);
    props(1).onScrollEndDrag();props(1).onMomentumScrollBegin();
    positions[1]=239;props(1).onScroll(event(239));
    actualClock.releaseAll();run(260);assert.equal(positions[1],239);
    props(1).onMomentumScrollEnd(event(239));run(200);assert.equal(positions[1],239);
    run(280);assert.notEqual(positions[1],239);assert(aligned(...positions));
    // Outside tap triggers a restart on the same phase, not a jump.
    props(1).onTouchStart();props(1).onTouchEnd();
    const held=positions[1];actualClock.releaseAll();run(260);
    assert.notEqual(positions[1],held);assert(aligned(...positions));
    // Same gesture model on Android, where programmatic scroll end events
    // need not be emitted.
    emulateIOSEnds=false;run(100);assert(aligned(...positions));
    await act(async()=>{rn.AppState.currentState="background";for(const fn of foreground)fn("background")});
    assert.equal(frames.size,0);
    await act(async()=>{rn.AppState.currentState="active";for(const fn of foreground)fn("active")});
    run(260);assert(aligned(...positions));
    await act(async()=>{reduced=true;for(const fn of reduceMotion)fn(true)});
    assert.equal(frames.size,0,"Reduce Motion should still be respected");
    await act(async()=>ui.unmount());ui=null;
    assert.equal(frames.size,0);
    console.log("PASS actual Shelf iOS programmatic momentum-end callbacks, touch/drag/deceleration isolation, timed and outside-tap aligned restarts, Android parity, background and accessibility");
  }finally{
    Date.now=now;
    if(ui)await act(async()=>ui.unmount());
  }
})().catch(e=>{console.error(e);process.exitCode=1});
