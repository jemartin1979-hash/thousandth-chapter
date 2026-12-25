"use strict";
function sharedProgressPercent(b){
 if(b?.status!=="Reading")return null;
 const audio=/audio/i.test(String(b.format||"")),timed=audio&&b.listeningMinutes!=null&&b.listeningMinutes!=="";
 const value=timed?b.listeningMinutes:audio?b.listeningPercent:b.currentPage;
 const total=timed?Number(b.durationMinutes):audio?100:Number(b.pages);
 if(value==null||String(value).trim()===""||typeof value==="boolean"||!Number.isFinite(Number(value))||!Number.isFinite(total)||total<=0||Number(value)<0)return null;
 return Math.max(0,Math.min(100,Math.floor(100*Number(value)/total)));
}
module.exports={sharedProgressPercent};
