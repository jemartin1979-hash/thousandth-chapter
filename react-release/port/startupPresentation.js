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
// Arm at native entry, independently of layout, account/cache and cover IO.
function createLaunchRelease({hide,schedule=setTimeout,cancel=clearTimeout,delay=STARTUP_FALLBACK_MS,retryDelay=100,maxAttempts=4}){
 let timer,pending=false,released=false,attempts=0;
 function release(){
  if(released||pending||attempts>=maxAttempts)return;
  if(timer!=null){cancel(timer);timer=null;}
  pending=true;attempts++;
  Promise.resolve().then(hide).then(()=>{pending=false;released=true;},()=>{
   pending=false;
   if(attempts<maxAttempts)timer=schedule(release,retryDelay);
  });
 }
 timer=schedule(release,delay);
 return release;
}
module.exports={STARTUP_FALLBACK_MS,canRevealStartup,afterVisibleFrame,createLaunchRelease};
