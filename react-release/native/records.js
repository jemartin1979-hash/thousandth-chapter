import {known} from './rules'
import {Buffer} from 'buffer'
const clone=x=>JSON.parse(JSON.stringify(x)),atob=s=>Buffer.from(s,'base64').toString('binary')
import {media,validISBN,cleanISBN,normISBN,isbnSearchMatch} from '../port/core'
const replacementGrades=['like new','very good','good','acceptable'];
function replacementRequest(copy){
 const raw=String(copy.isbn||'').trim();
 if(!/^[\dXx\s-]+$/.test(raw)||!validISBN(cleanISBN(raw)))return {message:'Enter a valid ISBN-10 or ISBN-13 for this edition.'};
 if(media(copy)!=='physical')return {message:'Delivered-price lookup is available for physical books. You can enter an estimate for this format manually.'};
 if(copy.signed||copy.firstEdition||copy.arc||/\b(first|1st|special|limited|collector.s?|exclusive|signed|advance|proof|sprayed|deluxe|boxed|box set|numbered)\b/i.test(copy.edition||''))return {message:'This copy has a special edition or collectible feature. Enter a replacement value from a comparable copy.'};
 // The seller may report a grade, but no reader-entered grade is used.
 return {isbn:normISBN(raw),condition:'any',country:'US'};
}
function matchingReplacementQuote(q,request){
 if(!request?.isbn||!q||q.isbn!==request.isbn||q.country!=='US'||q.currency!=='USD'||q.source!=='BooksRun')return false;
 if(!['new','used'].includes(q.condition)||request.condition!=='any'&&q.condition!==request.condition)return false;
 if((q.grade!=null&&(!replacementGrades.includes(q.grade)||q.condition!=='used'))||(request.grade&&request.grade!==q.grade))return false;
 if(![q.itemCents,q.shippingCents,q.totalCents].every(Number.isSafeInteger)||q.itemCents<=0||q.shippingCents<0||q.itemCents+q.shippingCents!==q.totalCents)return false;
 if(typeof q.seller!=='string'||!q.seller.trim()||typeof q.quotedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T/.test(q.quotedAt)||!Number.isFinite(Date.parse(q.quotedAt)))return false;
 try{const url=new URL(q.url);return url.protocol==='https:'&&['booksrun.com','www.booksrun.com'].includes(url.hostname)&&!url.username&&!url.password&&!url.port}catch{return false}
}
function replacementEvidence(copy){
 const q=copy.replacementQuote;
 return q&&Number(copy.replacementValue)===q.totalCents/100&&matchingReplacementQuote(q,replacementRequest(copy))?q:null;
}
function replacementOfferText(q){
 const condition=q.grade?'used, '+q.grade:q.condition==='used'?'used, grade unspecified':'new';
 return q.source+' · '+q.seller+' ('+condition+') · '+q.quotedAt.slice(0,10)+' UTC. '+money(q.itemCents/100)+' book + '+money(q.shippingCents/100)+' US standard shipping = '+money(q.totalCents/100)+' before tax.';
}
const money=v=>Number(v).toLocaleString('en-US',{style:'currency',currency:'USD'}),total=(a,k)=>a.reduce((n,b)=>n+(known(b[k])?Number(b[k]):0),0)
function insuranceReportData(rows,libraryName,preparedAt){
 const valued=rows.filter(b=>known(b.replacementValue));
 return {libraryName,preparedAt,summary:rows.length+' Physical Books · '+valued.length+' Valued · '+(rows.length-valued.length)+' Missing Estimates · '+money(total(valued,'replacementValue'))+' Estimated Replacement Total',books:rows.map(b=>{
 const documents=insuranceDocuments(b),quote=replacementEvidence(b),history=insuranceValuationHistory(b);
 const details=[b.valuationSource&&'Valuation Source: '+b.valuationSource,b.valuationDate&&'Valuation Date: '+b.valuationDate,b.valuationNotes&&'Valuation Notes: '+b.valuationNotes,b.shelf&&'Shelf: '+b.shelf,b.acquired&&'Acquired: '+b.acquired,b.signedBy&&'Signed By: '+b.signedBy,b.signatureType&&'Signature Type: '+b.signatureType,b.signedDate&&'Date Signed: '+b.signedDate,b.signingEvent&&'Signing Event: '+b.signingEvent,b.signatureNotes&&'Signature Notes: '+b.signatureNotes,quote&&replacementOfferText(quote),...documents.map(d=>[insuranceDocumentKinds[d.kind]+': '+d.title,d.issuer,d.date,known(d.amount)?money(d.amount):'',d.notes,insuranceLink(d.url),d.attachment?.name?'Attached File: '+d.attachment.name:''].filter(Boolean).join(' · ')),...history.map(h=>'Value History · '+(h.recordedAt||'Earlier Value (Save Date Not Recorded)')+' · Replacement '+(known(h.values.replacementValue)?money(h.values.replacementValue):'Not Estimated')+' · Market '+(known(h.values.marketValue)?money(h.values.marketValue):'Not Estimated')+' · Retail '+(known(h.values.retailValue)?money(h.values.retailValue):'Not Entered')+' · '+[h.values.source,h.values.date,h.values.notes].filter(Boolean).join(' · '))].filter(Boolean);
 return {title:String(b.title||'Untitled Book'),author:String(b.author||'Unknown Author'),isbn:String(b.isbn||''),edition:String(b.edition||''),features:[b.signed&&'Signed',b.firstEdition&&'First Edition',b.arc&&'ARC'].filter(Boolean).join(', '),price:known(b.price)?Number(b.price):null,replacementValue:known(b.replacementValue)?Number(b.replacementValue):null,details};})};
}
const insuranceDocumentKinds={receipt:'Purchase Receipt',appraisal:'Professional Appraisal',collectible:'Signed Or Collectible Edition',other:'Supporting Record'};
function insuranceDocuments(b){return Array.isArray(b.insuranceDocuments)?b.insuranceDocuments.filter(d=>d&&typeof d.id==='string'&&typeof d.title==='string'&&Object.hasOwn(insuranceDocumentKinds,d.kind)):[]}
function insuranceDate(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return '';const date=new Date(value+'T00:00:00.000Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value?value:''}
function insuranceLink(value){try{const u=new URL(String(value||''));return u.protocol==='https:'&&!u.username&&!u.password&&u.href.length<=2000?u.href:''}catch{return ''}}
function insuranceValuationSnapshot(b){
 const value=k=>known(b[k])?Number(Number(b[k]).toFixed(2)):null;
 return {price:value('price'),retailValue:value('retailValue'),marketValue:value('marketValue'),replacementValue:value('replacementValue'),source:String(b.valuationSource||''),date:insuranceDate(b.valuationDate),notes:String(b.valuationNotes||''),quote:replacementEvidence(b)||null};
}
function insuranceValuationHistory(b){return Array.isArray(b.valuationHistory)?b.valuationHistory.filter(h=>h&&h.values&&typeof h.values==='object'&&typeof h.recordedAt==='string'):[]}
function recordInsuranceValuation(previous,next,recordedAt=new Date().toISOString()){
 const before=insuranceValuationSnapshot(previous||{}),after=insuranceValuationSnapshot(next),history=Array.isArray(previous?.valuationHistory)?clone(previous.valuationHistory):[];
 if(JSON.stringify(before)===JSON.stringify(after)){if(history.length)next.valuationHistory=history;return next;}
 if(!history.length&&[before.price,before.retailValue,before.marketValue,before.replacementValue].some(v=>v!==null))history.push({recordedAt:'',kind:'previous',values:before});
 history.push({recordedAt,kind:'saved',values:after});next.valuationHistory=history;return next;
}
function insuranceFilteredBooks(rows,query='',scope='missing'){
 const q=String(query).trim().toLocaleLowerCase();return rows.filter(b=>!b.demo&&(!q||isbnSearchMatch(q,b.isbn)||[b.title,b.author,b.isbn].some(v=>String(v||'').toLocaleLowerCase().includes(q)))&&(scope==='all'||scope==='missing'&&!known(b.replacementValue)||scope==='documents'&&insuranceDocuments(b).length||scope==='collectible'&&(b.signed||b.firstEdition||b.arc||/limited|collector|special|numbered|exclusive/i.test(b.edition||'')))).sort((a,b)=>String(a.title||'').localeCompare(String(b.title||'')));
}
const insurancePdfMaxBytes=240000,insurancePhotoSourceMaxBytes=22.5*1024*1024;
const insurancePhotoTargetLength=315000,insuranceAttachmentMaxLength=330000,insuranceBookAttachmentsMaxLength=675000;
function insuranceAttachmentValid(file){
 if(!file||typeof file.name!=='string'||file.name.length>150||!['image/jpeg','image/png','application/pdf'].includes(file.mime)||typeof file.data!=='string'||file.data.length>insuranceAttachmentMaxLength)return false;
 const prefix='data:'+file.mime+';base64,';if(!file.data.startsWith(prefix))return false;const body=file.data.slice(prefix.length);if(!body||!/^[A-Za-z0-9+/]+={0,2}$/.test(body))return false;
 if(file.mime==='application/pdf'&&(body.length*3/4-(body.endsWith('==')?2:body.endsWith('=')?1:0))>insurancePdfMaxBytes)return false;
 try{const bytes=atob(body.slice(0,24));return file.mime==='application/pdf'?bytes.startsWith('%PDF-'):file.mime==='image/jpeg'?bytes.startsWith('\xff\xd8\xff'):bytes.startsWith('\x89PNG\r\n\x1a\n');}catch{return false}
}
function validateInsuranceDocuments(list,book){
 if(!Array.isArray(list)||list.length>30)throw Error('Keep up to 30 supporting records per book.');
 const ids=new Set();let totalAttachments=0;
 for(const d of list){if(!d||typeof d.id!=='string'||!d.id||ids.has(d.id)||!Object.hasOwn(insuranceDocumentKinds,d.kind)||typeof d.title!=='string'||!d.title.trim()||d.title.length>120)throw Error('Each supporting record needs a title and type.');ids.add(d.id);
 for(const [key,max]of [['issuer',160],['notes',3000],['url',2000]])if(typeof d[key]!=='string'||d[key].length>max)throw Error('A supporting record is too long.');
 if(d.url&&!insuranceLink(d.url))throw Error('Use an HTTPS link without a username or password.');if(d.date&&!insuranceDate(d.date))throw Error('Enter a valid document date.');if(d.amount!==''&&(!known(d.amount)||Number(d.amount)>100000000))throw Error('Enter a valid USD amount.');
 if(d.attachment){if(!insuranceAttachmentValid(d.attachment))throw Error('Attach a supported JPEG or PNG photo, or a PDF up to 240 KB.');totalAttachments+=d.attachment.data.length;}
 }
 if(totalAttachments>insuranceBookAttachmentsMaxLength)throw Error('Attachments for this book are too large. Use smaller files or a private document link.');
 if(book&&new TextEncoder().encode(JSON.stringify({...book,insuranceDocuments:list})).length>900000)throw Error('This book is at its safe storage limit. Use a smaller document or a private link; your current book is unchanged.');return list;
}
const metadataReviewFields=['title','author','publisher','published','pages','series','volume','boxedSet','genre','language','edition','format'];
function insuranceCsv(books){const physical=()=>books;
 const keys=['title','author','isbn','format','edition','signed','firstEdition','arc','shelf','acquired','price','retailValue','marketValue','replacementValue','valuationSource','valuationDate','valuationNotes','Replacement Quote','Valuation History','Supporting Documents'];
 const rows=physical().map(b=>[...keys.slice(0,keys.indexOf('Replacement Quote')).map(k=>b[k]),replacementEvidence(b)?JSON.stringify(replacementEvidence(b)):'',JSON.stringify(insuranceValuationHistory(b)),JSON.stringify(insuranceDocuments(b).map(({attachment,...d})=>({...d,attachmentName:attachment?.name||''}))) ]);
 const cell=v=>'"'+(/^[\s]*[=+@-]|^[\t\r\n]/.test(String(v??''))?"'":'')+String(v??'').replace(/"/g,'""')+'"';
return [keys.join(','),...rows.map(row=>row.map(cell).join(','))].join('\r\n')}
 const norm=s=>String(s??'').normalize('NFKC').toLocaleLowerCase().replace(/[\p{P}\p{S}]/gu,' ').replace(/\s+/g,' ').trim();
 const id=b=>String(b.id||'');
 const isOwned=b=>b.owned===true&&!b.borrowed;
 function canonicalISBN(raw){
  const clean=String(raw||'').replace(/[^0-9X]/gi,'').toUpperCase();
  if(/^97[89][0-9]{10}$/.test(clean)){
   const sum=[...clean].reduce((n,c,i)=>n+Number(c)*(i%2?3:1),0);
   return sum%10===0?clean:'';
  }
  if(/^[0-9]{9}[0-9X]$/.test(clean)){
   const sum=[...clean].reduce((n,c,i)=>n+(c==='X'?10:Number(c))*(10-i),0);
   if(sum%11!==0)return '';
   const stem='978'+clean.slice(0,9),sum13=[...stem].reduce((n,c,i)=>n+Number(c)*(i%2?3:1),0);
   return stem+String((10-sum13%10)%10);
  }
  return '';
 }
 const dupGroupId=group=>group.map(b=>id(b)).sort().join('|');
 function dups(a){
  const groups=[],parent=new Map(a.map(b=>[id(b),id(b)]));
  const root=k=>{while(parent.get(k)!==k)k=parent.get(k);return k};
  const unite=(x,y)=>{x=root(x);y=root(y);if(x!==y)parent.set(y,x)};
  const byIdentifier=new Map(),byWork=new Map();
  for(const b of a){
   const isbn13=canonicalISBN(b.isbn);
   const asin=String(b.asin||'').trim().toUpperCase();
   const key=isbn13?'isbn:'+isbn13: /^[A-Z0-9]{10}$/.test(asin)?'asin:'+asin:'';
   const work=norm(b.title)+'|'+norm(b.author)+'|'+norm(b.edition)+'|'+norm(b.format);
   for(const [map,k] of [[byIdentifier,key],[byWork,norm(b.title)&&norm(b.author)?work:'']]){
    if(!k)continue;if(map.has(k))unite(id(b),map.get(k));else map.set(k,id(b));
   }
  }
  const buckets=new Map();for(const b of a){const k=root(id(b));if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(b)}
  for(const v of buckets.values())if(v.length>1)groups.push(v);
  return groups.sort((a,b)=>b.length-a.length);
 }
 function seriesGroups(a){
  const map=new Map();for(const b of a){const k=norm(b.series);if(!k)continue;let g=map.get(k);if(!g){g={label:b.series,books:[]};map.set(k,g)}g.books.push(b)}
  return [...map.values()].sort((a,b)=>a.label.localeCompare(b.label));
 }
 function authorEntries(value){return [...new Map(String(value||'').split(',').map(x=>x.trim()).filter(Boolean).map(x=>[norm(x),x])).values()]}
 function frequency(items){const m=new Map();for(const s of items.filter(Boolean)){const key=String(s);m.set(key,(m.get(key)||0)+1)}return [...m].sort((a,b)=>b[1]-a[1])}
export {insuranceLink,replacementRequest,replacementEvidence,replacementOfferText,matchingReplacementQuote,insuranceDate,dups,seriesGroups,dupGroupId,frequency,authorEntries,metadataReviewFields,recordInsuranceValuation,insuranceValuationHistory,insuranceDocuments,insuranceDocumentKinds,insuranceAttachmentValid,insurancePhotoTargetLength,validateInsuranceDocuments,insuranceFilteredBooks,insuranceCsv,insuranceReportData}