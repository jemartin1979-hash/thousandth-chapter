const assert=require('node:assert/strict');
const {STARTUP_FALLBACK_MS,canRevealStartup,afterVisibleFrame}=require('./startupPresentation');
assert(STARTUP_FALLBACK_MS>0&&STARTUP_FALLBACK_MS<=1500);
assert.equal(canRevealStartup({loading:true,repo:null,fallback:false}),false);
assert.equal(canRevealStartup({loading:true,repo:null,fallback:true}),true);
assert.equal(canRevealStartup({loading:false}),true);
assert.equal(canRevealStartup({loading:false,repo:{},fallback:false}),true);
function clock(){let next=0;const callbacks=new Map();return {request(fn){callbacks.set(++next,fn);return next},cancel(id){callbacks.delete(id)},frame(){const scheduled=[...callbacks.values()];callbacks.clear();for(const fn of scheduled)fn()}};}
const c=clock();let revealed=0;
let stop=afterVisibleFrame(()=>revealed++,c.request,c.cancel);
assert.equal(revealed,0);c.frame();assert.equal(revealed,0);c.frame();assert.equal(revealed,1);c.frame();assert.equal(revealed,1);stop();
stop=afterVisibleFrame(()=>revealed++,c.request,c.cancel);stop();c.frame();c.frame();assert.equal(revealed,1);
stop=afterVisibleFrame(()=>revealed++,c.request,c.cancel);c.frame();stop();c.frame();assert.equal(revealed,1);
console.log('PASS launch remains until meaningful layout/two frames, fallback bounded, cancelled/account-changed paint never invokes background callback');
