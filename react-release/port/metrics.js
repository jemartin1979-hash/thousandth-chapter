const palette=['#986687','#477e73','#c59445','#756eb0','#b45d56','#567e9d','#a4a35a','#b47c48']
function report(rows,genres,media){
 let pages=0,known=0,minutes=0,audioKnown=0
 const missing=new Set(),missingDuration=new Set(),months=Array(12).fill(0),counts=new Map()
 for(const {book,finished} of rows){
   months[Number(finished.slice(5,7))-1]++
   if(media(book)!=='audio'){
    const n=Number(book.pages)
    if(Number.isFinite(n)&&n>0){pages+=n;known++}else missing.add(book.id)
   }else{
    const n=Number(book.durationMinutes)
    if(Number.isFinite(n)&&n>0){minutes+=n;audioKnown++}else missingDuration.add(book.id)
   }
   const tags=genres(book)
   for(const name of tags){
     const c=counts.get(name)||{count:0,weight:0}
     c.count++;c.weight+=1/tags.length;counts.set(name,c)
   }
 }
 const ranked=[...counts].sort((a,b)=>b[1].weight-a[1].weight||a[0].localeCompare(b[0])).map(([name,c],i)=>({name,count:c.count,rankValue:c.weight,percent:Math.floor(100*c.weight/rows.length),color:palette[i%palette.length]}))
 return {completed:rows.length,pages,average:known?Math.round(pages/known):'—',missing:missing.size,missingDuration:missingDuration.size,hours:Math.round(minutes/6)/10,averageHours:audioKnown?Math.round(minutes/audioKnown/6)/10:"—",months,ranked}
}
function goalMetrics(n,target,year=null,now=new Date()){
 const current=now.getFullYear(),start=new Date(current,0,1),end=new Date(current+1,0,1)
 const expected=Math.floor(target*Math.max(0,Math.min(1,(now-start)/(end-start))))
 const pace=year===null||!target?'':n>=target?'Completed':year<current?'Behind Pace':year>current?'':n<expected?'Behind Pace':'On Pace'
 return {percent:target?Math.floor(100*n/target):0,remaining:Math.max(0,target-n),pace}
}
module.exports={report,goalMetrics}
