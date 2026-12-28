'use strict';
// Only a fixed set of bounded numeric counters ever reaches the structured log.
const names=['catalog','open','google','crossref','openISBN','crossrefText','dataciteText','audioSiloText','finnaText'];
function record(v,log=console.log){
 if(!Number.isInteger(v?.searches)||v.searches<1||v.searches>100)return;
 const valid=n=>Number.isInteger(n)&&n>=0&&n<=v.searches;
 if(!valid(v.exact)||!valid(v.fallback)||v.fallback+v.exact>v.searches)return;
 const sources={};
 for(const name of names){
  const a=v.sources?.[name];
  if(Array.isArray(a)&&a.length===4&&a.every(valid)&&a[1]+a[3]<=a[0]&&a[2]<=a[1])sources[name]=a;
 }
 log(JSON.stringify({ttcProviderV1:true,searches:v.searches,exact:v.exact,fallback:v.fallback,sources}));
}
module.exports={record};