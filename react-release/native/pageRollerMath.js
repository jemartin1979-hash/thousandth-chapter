// Current page is an integer but blank remains a valid draft. The wheel never
// implicitly rewrites saved progress, even if older data exceeds total pages.
export function pageNumber(raw){
 const n=Number(raw);
 return Number.isFinite(n)&&n>=0?Math.min(Number.MAX_SAFE_INTEGER,Math.floor(n)):0;
}
export function pageLimit(total,current){
 const known=pageNumber(total);
 return known>0?Math.max(known,pageNumber(current)):Number.MAX_SAFE_INTEGER;
}
export function pageDialPosition(start,dy,limit,pitch=44){
 if(!Number.isFinite(dy)||!Number.isFinite(pitch)||pitch<=0)return {page:start,remainder:0};
 const step=Math.round(-dy/pitch);
 const page=Math.min(limit,Math.max(0,start+step));
 return {page,remainder:page===start+step?dy+step*pitch:0};
}
export function pagePercent(value,total){
 const pages=pageNumber(total);
 if(value==null||String(value).trim()===""||!pages||!Number.isFinite(Number(value))||Number(value)<0)return null;
 return Math.min(100,Math.floor(100*pageNumber(value)/pages));
}
