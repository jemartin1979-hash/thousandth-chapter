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
