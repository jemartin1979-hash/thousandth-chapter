'use strict';
// A short native launch hold covers ordinary local restoration. Never turn
// an unavailable/slow cache into an indefinitely retained native splash.
const STARTUP_FALLBACK_MS=1200;
const STARTUP_RECOVERY_MS=8000;
// Retry is user-initiated. Never automatically clear data or loop network calls.
function scheduleStartupRecovery(show,schedule=setTimeout,cancel=clearTimeout){
 let active=true;const timer=schedule(()=>{if(active){active=false;show();}},STARTUP_RECOVERY_MS);
 return ()=>{active=false;cancel(timer);};
}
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
function createLaunchRelease({hide,schedule=setTimeout,cancel=clearTimeout,delay=STARTUP_FALLBACK_MS,retryDelay=100,attemptTimeout=100,maxAttempts=4}){
 let timer,watchdog,pending=false,released=false,attempts=0;
 function stopTimers(){if(timer!=null){cancel(timer);timer=null;}if(watchdog!=null){cancel(watchdog);watchdog=null;}}
 function release(){
  if(released||pending||attempts>=maxAttempts)return;
  stopTimers();pending=true;const token=++attempts;
  function failed(){
   if(released||!pending||token!==attempts)return;
   pending=false;stopTimers();
   if(attempts<maxAttempts)timer=schedule(release,retryDelay);
  }
  // Even a native bridge promise that never settles cannot suppress the
  // remaining bounded hide attempts. Late rejection cannot affect a new attempt.
  watchdog=schedule(failed,attemptTimeout);
  Promise.resolve().then(hide).then(()=>{
   if(released)return;released=true;pending=false;stopTimers();
  },failed);
 }
 timer=schedule(release,delay);
 return release;
}
module.exports={STARTUP_FALLBACK_MS,STARTUP_RECOVERY_MS,canRevealStartup,afterVisibleFrame,createLaunchRelease,scheduleStartupRecovery};
