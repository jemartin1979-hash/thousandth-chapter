const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('app.js','utf8'),block=source.slice(source.indexOf('function exportInsurance()'),source.indexOf('const bar='));
const known=v=>v!==null&&v!==undefined&&String(v).trim()!==''&&Number.isFinite(Number(v))&&Number(v)>=0;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>Number(v).toLocaleString('en-US',{style:'currency',currency:'USD'});
let rows=[],download=null,edited=null;
const ctx=vm.createContext({known,money,esc,clone:structuredClone,URL,TextEncoder,atob,btoa,console,cloudUser:{uid:'owner'},Date,
 replacementEvidence:b=>b.replacementQuote||null,replacementOfferText:q=>q.source+' '+q.quotedAt,
 physical:()=>rows,total:(rows,key)=>rows.reduce((n,b)=>n+(known(b[key])?Number(b[key]):0),0),
 downloadFile:(name,data,type)=>{download={name,data,type}},$:()=>null,alert:message=>{throw Error(message)},
 requestAnimationFrame:callback=>callback(),editBook:(...args)=>{edited=args},settings:{libraryName:'Private Library'},books:[]});
const badges=[source.match(/^const media=.*$/m)[0],
 source.slice(source.indexOf('function bookCompletionPercent('),source.indexOf('function homeBookProgress(')),
 source.slice(source.indexOf('const badgeSymbols='),source.indexOf('function bookCollectionPills('))].join('\n');
vm.runInContext(badges+'\n'+block,ctx);
assert.match(ctx.insuranceBookRows([{id:'reading',status:'Reading',currentPage:90,pages:150}]),/>Reading<small>60%/);
const previous={id:'one',replacementValue:'20',cover:'preserve-cover',signaturePhoto:'preserve-signature'};
const next={...previous,replacementValue:'25'};
ctx.recordInsuranceValuation(previous,next,'2026-12-09T20:00:00Z');
assert.equal(next.valuationHistory.length,2);assert.equal(next.valuationHistory[0].recordedAt,'');assert.equal(next.valuationHistory[0].values.replacementValue,20);
assert.equal(next.valuationHistory[1].values.replacementValue,25);assert.equal(next.cover,previous.cover);assert.equal(next.signaturePhoto,previous.signaturePhoto);assert.equal(previous.valuationHistory,undefined);
const same=structuredClone(next);ctx.recordInsuranceValuation(next,same,'2026-12-10T00:00:00Z');assert.equal(same.valuationHistory.length,2);
const removed={...same,replacementValue:''};ctx.recordInsuranceValuation(same,removed,'2026-12-11T00:00:00Z');assert.equal(removed.valuationHistory.length,3);assert.equal(removed.valuationHistory.at(-1).values.replacementValue,null);
const zero={replacementValue:0};ctx.recordInsuranceValuation(null,zero);assert.equal(zero.valuationHistory.length,1);assert.equal(zero.valuationHistory[0].values.replacementValue,0);
const file={name:'receipt.pdf',mime:'application/pdf',data:'data:application/pdf;base64,'+Buffer.from('%PDF-1.4\nreceipt').toString('base64')};
const doc={id:'record',kind:'receipt',title:'Purchase Receipt',issuer:'Store',date:'2026-12-09',amount:'24.99',url:'',notes:'Private receipt note',attachment:file};
assert.equal(ctx.insuranceAttachmentValid(file),true);assert.equal(ctx.insuranceAttachmentValid({...file,mime:'text/html'}),false);assert.equal(ctx.insuranceAttachmentValid({...file,data:'data:application/pdf;base64,'+Buffer.from('<html>not pdf').toString('base64')}),false);
assert.equal(ctx.validateInsuranceDocuments([doc],previous).length,1);
for(const invalid of [{...doc,url:'javascript:alert(1)'},{...doc,url:'https://name:password@example.com'},{...doc,amount:'-1'},{...doc,kind:'injected'},{...doc,title:''}])assert.throws(()=>ctx.validateInsuranceDocuments([invalid],previous));
assert.throws(()=>ctx.validateInsuranceDocuments([doc,doc],previous));assert.throws(()=>ctx.validateInsuranceDocuments([doc],{...previous,cover:'x'.repeat(900000)}),/safe storage limit/);
assert.equal(ctx.insuranceLink('javascript:alert(1)'), '');assert.equal(ctx.insuranceLink('https://example.com/receipt'),'https://example.com/receipt');
rows=[{id:'one',title:'<script>alert(1)</script>',author:'=Author',replacementValue:'',insuranceDocuments:[doc]},{id:'two',title:'Zero',replacementValue:0},{id:'demo',title:'Sample',demo:true}];
assert.equal(ctx.insuranceFilteredBooks(rows).length,1);assert.equal(ctx.insuranceFilteredBooks(rows,'','all').length,2);assert.equal(ctx.insuranceFilteredBooks(rows,'author','documents').length,1);
assert.ok(!ctx.insuranceCard().includes('<script>alert(1)</script>'));assert.ok(ctx.insuranceCard().includes('&lt;script&gt;'));
ctx.editInsuranceBook('one');assert.equal(edited[0],'one');assert.equal(edited[2],true);
const paged=ctx.insuranceBookRows(Array.from({length:60},(_,i)=>({id:String(i),title:'Book '+i})),1);assert.equal((paged.match(/data-insurance-book=/g)||[]).length,25);assert.match(paged,/Page 2 Of 3/);
const report=ctx.insuranceReportData([next],'Private Library','2026-12-09');assert.equal(report.books[0].replacementValue,25);assert.ok(report.books[0].details.some(x=>x.includes('Value History')));
const {projectBook}=require('../functions/connections.js');
const projected=projectBook({...next,title:'Public Title',owned:true,insuranceDocuments:[doc]},['owned']);assert.equal(projected.title,'Public Title');for(const key of ['insuranceDocuments','valuationHistory','replacementValue','signaturePhoto'])assert.equal(Object.hasOwn(projected,key),false,key+' must stay private');
(async()=>{rows=[{title:' \t=Formula',author:'Safe',isbn:'123',valuationNotes:'@private',insuranceDocuments:[doc]}];await ctx.exportInsurance();assert.match(download.data,/"' \t=Formula"/);assert.ok(!download.data.includes(file.data));assert.ok(download.data.includes('receipt.pdf'));assert.match(download.name,/\.csv$/);const before=download;ctx.cloudUser={uid:'different'};await ctx.deliverInsuranceFile('no.csv','secret','text/csv','owner');assert.equal(download,before);
console.log('PASS: insurance history, clearing/zero amounts, private evidence limits, URL safety, pagination, direct editing, CSV safety and sharing exclusion');})().catch(e=>{console.error(e);process.exitCode=1;});
