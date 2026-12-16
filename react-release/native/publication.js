const publicationMonths=['January','February','March','April','May','June','July','August','September','October','November','December'];
function publicationDateValue(mode,year='',month='',date='',custom=''){
 if(mode==='unknown')return '';
 if(mode==='custom')return String(custom);
 const y=String(year),m=String(month);
 if(mode==='full'){
  const p=/^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if(!p||Number(p[1])<1||Number(p[2])<1||Number(p[2])>12)return null;
  const n=Number(p[1]),days=[31,n%4===0&&(n%100!==0||n%400===0)?29:28,31,30,31,30,31,31,30,31,30,31];
  return Number(p[3])>=1&&Number(p[3])<=days[Number(p[2])-1]?date:null;
 }
 if(!/^\d{4}$/.test(y)||Number(y)<1)return null;
 if(mode==='year')return y;
 return mode==='month'&&/^(0[1-9]|1[0-2])$/.test(m)?y+'-'+m:null;
}
function publicationDateParts(value){
 const raw=String(value??''),v=raw.trim();
 if(!v)return {mode:'unknown',year:'',month:'',date:'',custom:raw};
 if(publicationDateValue('year',v)!==null)return {mode:'year',year:v,month:'',date:'',custom:raw};
 if(/^\d{4}-\d{2}$/.test(v)&&publicationDateValue('month',v.slice(0,4),v.slice(5))!==null)return {mode:'month',year:v.slice(0,4),month:v.slice(5),date:'',custom:raw};
 if(publicationDateValue('full','','',v)!==null)return {mode:'full',year:v.slice(0,4),month:v.slice(5,7),date:v,custom:raw};
 return {mode:'custom',year:'',month:'',date:'',custom:raw};
}
function publicationDateLabel(value){
 const p=publicationDateParts(value);
 return p.mode==='unknown'?'Select publication date':p.mode==='year'?p.year:p.mode==='month'?publicationMonths[Number(p.month)-1]+' '+p.year:p.mode==='full'?publicationMonths[Number(p.month)-1]+' '+Number(p.date.slice(8))+', '+p.year:p.custom;
}
export {publicationMonths,publicationDateParts,publicationDateValue,publicationDateLabel}