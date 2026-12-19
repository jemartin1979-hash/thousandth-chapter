'use strict';
// A short native launch hold covers ordinary local restoration. Never turn
// an unavailable/slow cache into an indefinitely retained native splash.
const STARTUP_FALLBACK_MS=1200;
function canRevealStartup({loading,repo,fallback}){return !!repo||!loading||!!fallback;}
// onLayout alone may be reported before a native frame is composited. Give
// React Native two animation frames, then release the launch surface/start
// network reconciliation. Cancel on unmount or a changed account/render.
function afterVisibleFrame(callback,request,cancel){
 let active=true,first,second;
 first=request(()=>{if(active)second=request(()=>{if(active){active=false;callback();}});});
 return ()=>{active=false;if(first!=null)cancel(first);if(second!=null)cancel(second);};
}
module.exports={STARTUP_FALLBACK_MS,canRevealStartup,afterVisibleFrame};
