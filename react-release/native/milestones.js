import {ownsCopy} from "./rules";
import {media} from "../port/core";
import {annual,today} from "./model";

export function targets(s){
  return [...new Set((s.milestones ?? [s.ownershipGoal]).map(Number).filter(x=>Number.isInteger(x)&&x>0&&x<=100000))].sort((a,b)=>a-b);
}
// Avoid creating two library-sized serialized strings (including embedded
// photos) on every ordinary save. Snapshot books are JSON data; compare
// their serialized records individually instead, short-circuiting on change.
export function bookSnapshotsDiffer(next,previous){
  return next.length!==previous.length||next.some((book,i)=>
    book!==previous[i]&&JSON.stringify(book)!==JSON.stringify(previous[i]));
}
export function markReached(d,before,date=today()){
  const s=d.settings, goals=targets(s);
  if(!goals.length)return;
  const countOf=data=>data.books.filter(b=>ownsCopy(b)&&media(b)==="physical").length;
  const count=countOf(d), prior=before?countOf(before):0;
  for(const n of goals)if(n<=Math.max(prior,count)&&!s.milestoneDates?.[n]){
    s.milestoneDates={...s.milestoneDates,[n]:prior>=n?"unknown":date};
  }
}
export function changeTarget(d,previous,value){
  const s=d.settings, next=targets(s).filter(n=>n!==previous);
  if(value!=null){
    const n=Number(value);
    if(!Number.isInteger(n)||n<1||n>100000||next.includes(n))throw Error("Choose a unique milestone from 1 to 100,000.");
    next.push(n);
  }
  s.milestones=next.sort((a,b)=>a-b);
  s.ownershipGoal=next.at(-1)||0;
  markReached(d,d);
}
export function rollingMonths(data,date=today()){
  const [y,m]=date.split("-").map(Number);
  const bins=Array(12).fill(0);
  for(const year of (m===12?[y]:[y-1,y])){
    for(const {finished} of annual(data,year).rows){
      const age=(y-year)*12+m-Number(finished.slice(5,7));
      if(age>=0&&age<12)bins[11-age]++;
    }
  }
  return {bins,start:m%12};
}

// Equally spaced ticks, with proportional progress within each interval.
export function railPosition(count,goals){
 if(!goals.length)return 0;
 const points=[0,...goals];
 const i=goals.findIndex(n=>count<n);
 if(i<0)return 1;
 return (i+Math.max(0,(count-points[i])/(points[i+1]-points[i])))/goals.length;
}
