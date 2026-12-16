function shelfLayoutState(prefs={}){
 const seen=new Set(),raw=Array.isArray(prefs.virtualShelfLayouts)?prefs.virtualShelfLayouts:[];
 return raw.filter(x=>x&&typeof x.name==='string'&&x.name&&x.name.length<=100&&!seen.has(x.name)&&(seen.add(x.name),true)).map(x=>({name:x.name,capacity:Number.isInteger(x.capacity)&&x.capacity>0?Math.min(x.capacity,10000):0,ordered:x.ordered===true,order:[...new Set((Array.isArray(x.order)?x.order:[]).filter(id=>typeof id==='string'))]}));
}
function shelfOrderedBooks(rows,layout){
 const order=new Map((layout?.order||[]).map((id,i)=>[id,i]));
 return [...rows].sort((a,b)=>(order.get(a.id)??Infinity)-(order.get(b.id)??Infinity)||String(a.title||'').localeCompare(String(b.title||''))||String(a.id).localeCompare(String(b.id)));
}
function shelfSuggestedLocation(book,rows){
 if(book.shelf)return '';
 const counts=new Map(),series=String(book.series||'').trim().toLowerCase(),authors=String(book.author||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
 for(const other of rows){if(!other.shelf||other.id===book.id)continue;const sharedSeries=series&&String(other.series||'').trim().toLowerCase()===series,sharedAuthor=String(other.author||'').split(',').some(a=>authors.includes(a.trim().toLowerCase()));if(sharedSeries||sharedAuthor)counts.set(other.shelf,(counts.get(other.shelf)||0)+(sharedSeries?3:1))}
 return [...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0]?.[0]||'';
}
export {shelfLayoutState,shelfOrderedBooks,shelfSuggestedLocation}
export function spineStyle(book){
 const seed=[...String(book.id||book.title||'')].reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0),colors=['#425c49','#5d415e','#3e5879','#8c523b','#716049','#38434b','#834b55','#4f6f70'];
 const h=96+seed%33,w=32+Math.min(27,Math.floor(Number(book.pages||180)/25));
return {backgroundColor:colors[seed%colors.length],height:h,width:w}}