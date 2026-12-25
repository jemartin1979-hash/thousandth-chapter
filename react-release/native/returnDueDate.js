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

// Bounds are local date-only keys, inclusive. Do not compare time-of-day,
// timezone offsets, or UTC strings when deciding which days to enable.
function dateBoundary(value){
 if(value instanceof Date&&Number.isFinite(value.getTime()))return initialReturnDate(returnDateKey(value));
 if(typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value)){
  const d=initialReturnDate(value);
  if(returnDateKey(d)===value&&value!=="0000-01-01")return d;
 }
 return null;
}
export function calendarBounds(minimumDate,maximumDate){
 const min=dateBoundary(minimumDate)||atNoon(1,0,1),max=dateBoundary(maximumDate)||atNoon(9999,11,31);
 return returnDateKey(min)<=returnDateKey(max)?{min,max}:{min,max:min};
}
export function clampCalendarDate(date,bounds){
 const key=returnDateKey(date);
 return key<returnDateKey(bounds.min)?bounds.min:key>returnDateKey(bounds.max)?bounds.max:date;
}
export function calendarDateAllowed(date,bounds){
 const key=returnDateKey(date);
 return key>=returnDateKey(bounds.min)&&key<=returnDateKey(bounds.max);
}
export function calendarMonthAllowed(date,bounds){
 const month=returnDateKey(date).slice(0,7);
 return month>=returnDateKey(bounds.min).slice(0,7)&&month<=returnDateKey(bounds.max).slice(0,7);
}
