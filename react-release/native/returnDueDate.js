// Keep date-only values in local calendar time. Never parse an empty string
// as a timestamp or rely on the native picker's default date.
export const monthNames=["January","February","March","April","May","June","July","August","September","October","November","December"];
function atNoon(year,month,day){
 const d=new Date(0);
 d.setHours(12,0,0,0);
 d.setFullYear(year,month,day);
 return d;
}
export function returnDateKey(date){
 return [String(date.getFullYear()).padStart(4,"0"),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
}
export function initialReturnDate(value,now=new Date()){
 const match=typeof value==="string"&&value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
 if(match){
  const [,y,m,d]=match.map(Number);
  if(y>=1&&y<=9999&&m>=1&&m<=12&&d>=1&&d<=31){
   const parsed=atNoon(y,m-1,d);
   if(parsed.getFullYear()===y&&parsed.getMonth()===m-1&&parsed.getDate()===d)return parsed;
  }
 }
 const current=now instanceof Date&&Number.isFinite(now.getTime())?now:new Date();
 return atNoon(current.getFullYear(),current.getMonth(),current.getDate());
}
export function shiftReturnDate(date,months){
 const offset=date.getFullYear()*12+date.getMonth()+months;
 if(offset<12||offset>=10000*12)return date;
 const year=Math.floor(offset/12),month=offset%12;
 const days=atNoon(year,month+1,0).getDate();
 return atNoon(year,month,Math.min(date.getDate(),days));
}
export function returnMonthCells(date){
 const year=date.getFullYear(),month=date.getMonth();
 const first=atNoon(year,month,1).getDay();
 const days=atNoon(year,month+1,0).getDate();
 const weeks=Math.ceil((first+days)/7);
 return Array.from({length:weeks*7},(_,i)=>{
  const day=i-first+1;return day>=1&&day<=days?atNoon(year,month,day):null;
 });
}
export function returnDateLabel(date){
 return monthNames[date.getMonth()]+" "+date.getDate()+", "+date.getFullYear();
}
