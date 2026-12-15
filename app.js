'use strict';
const $=s=>document.querySelector(s), esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let yearNow=new Date().getFullYear();const  today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};let db, books=[], settings={ownershipGoal:1000,goals:{},libraryName:"Trista's Personal Library"}, tab='home', stream=null, scanStop=null;
const uid=()=>crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2);
// The state store did not change. Opening the existing version avoids an
// exclusive upgrade that an older open tab cannot acknowledge. Both v1
// and v2 stores may have books saved before Condition was retired.
function openDB(){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('thousandth-chapter');
  request.onupgradeneeded=()=>request.result.createObjectStore('state');
  request.onerror=()=>reject(request.error);
  request.onsuccess=()=>{
   const connection=request.result;
   connection.onversionchange=()=>connection.close();
   // Keep cleanup and its marker in one transaction, including unopened
   // accounts, pending scans and drafts. Concurrent tabs serialize here.
   const key='maintenance:book-fields:without-condition';
   try{
    const tx=connection.transaction('state','readwrite'),store=tx.objectStore('state');
    tx.oncomplete=()=>resolve(connection);
    tx.onabort=()=>{connection.close();reject(tx.error||Error('Unable to update the local library.'))};
    const check=store.get(key);
    check.onsuccess=()=>{
     if(check.result===true)return;
     const cursor=store.openCursor();
     cursor.onsuccess=()=>{
      const row=cursor.result;
      if(!row){store.put(true,key);return}
      const state=row.value;
      if(stripRetiredBookFields(row.key,state))row.update(state);
      row.continue();
     };
    };
   }catch(error){connection.close();reject(error)}
  };
 });
}
function read(){return new Promise((resolve,reject)=>{const r=db.transaction('state').objectStore('state').get('library');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
function save(){return new Promise((resolve,reject)=>{const t=db.transaction('state','readwrite');t.objectStore('state').put({books,settings},'library');t.oncomplete=resolve;t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error)})}
async function commit({refreshView=true,scanBookId=null}={}){try{await cloudSave(scanBookId);if(refreshView)render();return true}catch(e){alert('Unable to save: '+e.message+'. Your changes have not been saved. Retry without closing the editor.');return false}}
function bookSavedMessage(){return pendingAdds.length?'Book saved on device · will sync automatically':'Book saved'}
function toast(s,kind=''){if(kind!=='error'&&/\b(saved|updated|connected|disconnected|synced)\b/i.test(String(s))&&!/Save To Keep Changes|saved on (?:this )?device|waiting to sync|will sync|not saved|unable to save|not synced/i.test(String(s))){s='Changes Saved Successfully';kind='success'}const el=$('#toast');el.className=kind==='success'?'toast-success':kind==='error'?'toast-error':'';if(!globalThis.Capacitor?.isNativePlatform?.()&&el.nextElementSibling!==$('#app'))$('#app').before(el);el.textContent=s;el.style.display='block';clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.style.display='none',2800)}
const owned=()=>books.filter(b=>b.owned&&!b.borrowed), completions=y=>books.flatMap(b=>(b.readings||[]).filter(r=>r.finished?.startsWith(String(y))).map(r=>({...r,book:b}))), goal=y=>Number.isInteger(Number(settings.goals?.[y]))&&Number(settings.goals[y])>0?Number(settings.goals[y]):0;
const media=b=>/audio/i.test(b.format||'')?'audio':/ebook|e-book|kindle|digital/i.test(b.format||'')?'ebook':'physical';
const physical=()=>owned().filter(b=>media(b)==='physical'), money=v=>Number(v).toLocaleString('en-US',{style:'currency',currency:'USD'}), known=v=>v!==null&&v!==undefined&&String(v).trim()!==''&&Number.isFinite(Number(v))&&Number(v)>=0, total=(a,k)=>a.reduce((n,b)=>n+(known(b[k])?Number(b[k]):0),0);
function valueCard(){const a=physical().filter(b=>!b.demo),v=a.filter(b=>known(b.replacementValue)),m=a.filter(b=>known(b.marketValue));return `<div class="card ttc-valuation-compact"><h3>Library Valuation</h3><small>Physical collection · estimated replacement value</small><div class="stat">${money(total(v,'replacementValue'))}</div><p class="muted">${v.length} of ${a.length} physical books valued · ${a.length-v.length} missing replacement estimates</p><div class="grid"><div><strong>${money(total(m,'marketValue'))}</strong><br><small>Market value (${m.length} valued)</small></div><div><strong>${money(total(v.filter(b=>b.signed),'replacementValue'))}</strong><br><small>Signed copies replacement value</small></div><div><strong>${money(total(v.filter(b=>b.arc===true),'replacementValue'))}</strong><br><small>Physical ARC replacement value (included in total)</small></div><div><strong>${v.length?money(total(v,'replacementValue')/v.length):'—'}</strong><br><small>Average valued book</small></div></div><p class="muted">Estimates only; missing values are excluded. Insurance coverage depends on your policy.</p></div>`}
function exportInsurance(){
 if(typeof freeMobile==='function'&&freeMobile())throw Error('Insurance and valuation tools require Premium.');
 if(physical().some(b=>b.demo))return alert('Remove sample books before generating an insurance inventory.');
 const keys=['title','author','isbn','format','edition','signed','firstEdition','arc','shelf','acquired','price','retailValue','marketValue','replacementValue','valuationSource','valuationDate','valuationNotes','Replacement Quote','Valuation History','Supporting Documents'];
 const rows=physical().map(b=>[...keys.slice(0,keys.indexOf('Replacement Quote')).map(k=>b[k]),b.replacementQuote?JSON.stringify(b.replacementQuote):'',JSON.stringify(insuranceValuationHistory(b)),JSON.stringify(insuranceDocuments(b).map(({attachment,...d})=>({...d,attachmentName:attachment?.name||''}))) ]);
 const cell=v=>'"'+(/^[\s]*[=+@-]|^[\t\r\n]/.test(String(v??''))?"'":'')+String(v??'').replace(/"/g,'""')+'"';
 return deliverInsuranceFile('physical-library-insurance.csv',[keys.join(','),...rows.map(row=>row.map(cell).join(','))].join('\r\n'),'text/csv;charset=utf-8');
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
function insuranceHistoryHtml(b){
 const history=insuranceValuationHistory(b);if(!history.length)return '';
 return '<details class="insurance-history"><summary>Valuation History ('+history.length+')</summary>'+history.slice().reverse().map(h=>'<article><strong>'+esc(h.recordedAt?new Date(h.recordedAt).toLocaleString():'Earlier Value · Save Date Not Recorded')+'</strong><p>Replacement: '+(known(h.values.replacementValue)?money(h.values.replacementValue):'Not Estimated')+' · Market: '+(known(h.values.marketValue)?money(h.values.marketValue):'Not Estimated')+' · Retail: '+(known(h.values.retailValue)?money(h.values.retailValue):'Not Entered')+'</p><p>'+esc([h.values.source,h.values.date].filter(Boolean).join(' · '))+'</p>'+(h.values.notes?'<p>'+esc(h.values.notes)+'</p>':'')+'</article>').join('')+'</details>';
}
function insuranceFilteredBooks(rows,query='',scope='missing'){
 const q=String(query).trim().toLocaleLowerCase();return rows.filter(b=>!b.demo&&(!q||[b.title,b.author,b.isbn].some(v=>String(v||'').toLocaleLowerCase().includes(q)))&&(scope==='all'||scope==='missing'&&!known(b.replacementValue)||scope==='documents'&&insuranceDocuments(b).length||scope==='collectible'&&(b.signed||b.firstEdition||b.arc||/limited|collector|special|numbered|exclusive/i.test(b.edition||'')))).sort((a,b)=>String(a.title||'').localeCompare(String(b.title||'')));
}
function insuranceBookRows(rows,page=0){
 const pages=Math.max(1,Math.ceil(rows.length/25)),index=Math.max(0,Math.min(pages-1,page));
 return '<p class="muted" role="status">'+rows.length+' Books · Page '+(index+1)+' Of '+pages+'</p><div class="insurance-book-list">'+rows.slice(index*25,index*25+25).map(b=>'<button type="button" class="secondary insurance-book" data-insurance-book="'+esc(b.id)+'" onclick="editInsuranceBook(this.dataset.insuranceBook)"><span><strong>'+esc(b.title||'Untitled Book')+'</strong><small>'+esc(b.author||'Unknown Author')+'</small>'+compactReadingBadge(b)+'</span><span>'+ (known(b.replacementValue)?esc(money(b.replacementValue)):'Add Estimate')+'<small>'+insuranceDocuments(b).length+' Supporting Records</small></span></button>').join('')+'</div>'+(rows.length?'':'<p>No books match this view.</p>')+(pages>1?'<div class="row insurance-actions"><button type="button" class="secondary" onclick="renderInsuranceBooks('+(index-1)+')" '+(index?'':'disabled')+'>Previous</button><button type="button" class="secondary" onclick="renderInsuranceBooks('+(index+1)+')" '+(index+1<pages?'':'disabled')+'>Next</button></div>':'');
}
function insuranceCard(){
 const rows=physical().filter(b=>!b.demo);
 return '<section class="card insurance-center"><h3>Insurance Center</h3><p class="muted">Your owned physical books, replacement estimates and private supporting records.</p><p class="muted">Replacement estimates include shipping when a matching price is available. Estimates are not appraisals. Coverage depends on your policy.</p><div class="row insurance-actions"><button type="button" class="secondary" onclick="downloadInsuranceReport()">Printable PDF</button><button type="button" class="secondary" onclick="exportInsurance()">Spreadsheet (CSV)</button></div><p id="insuranceExportStatus" role="status" aria-live="polite"></p><h4>Review Your Inventory</h4><label for="insuranceSearch">Find A Book</label><input id="insuranceSearch" type="search" placeholder="Title, author or ISBN" oninput="renderInsuranceBooks()"><label for="insuranceFilter">Show</label><select id="insuranceFilter" onchange="renderInsuranceBooks()"><option value="missing">Missing Replacement Values</option><option value="all">All Owned Physical Books</option><option value="collectible">Signed And Collectible Copies</option><option value="documents">Books With Supporting Records</option></select><div id="insuranceBookRows">'+insuranceBookRows(insuranceFilteredBooks(rows))+'</div></section>';
}
function renderInsuranceBooks(page=0){const out=$('#insuranceBookRows');if(out)out.innerHTML=insuranceBookRows(insuranceFilteredBooks(physical(),$('#insuranceSearch')?.value||'',$('#insuranceFilter')?.value||'missing'),page)}
function editInsuranceBook(id){const b=physical().find(b=>b.id===id&&!b.demo);if(b){editBook(b.id,{},true);requestAnimationFrame(()=>$('#book-replacementValue')?.closest('section')?.scrollIntoView({block:'start'}));}}
function insuranceReportData(rows,libraryName,preparedAt){
 const valued=rows.filter(b=>known(b.replacementValue));
 return {libraryName,preparedAt,summary:rows.length+' Physical Books · '+valued.length+' Valued · '+(rows.length-valued.length)+' Missing Estimates · '+money(total(valued,'replacementValue'))+' Estimated Replacement Total',books:rows.map(b=>{
 const documents=insuranceDocuments(b),quote=replacementEvidence(b),history=insuranceValuationHistory(b);
 const details=[b.valuationSource&&'Valuation Source: '+b.valuationSource,b.valuationDate&&'Valuation Date: '+b.valuationDate,b.valuationNotes&&'Valuation Notes: '+b.valuationNotes,b.shelf&&'Shelf: '+b.shelf,b.acquired&&'Acquired: '+b.acquired,b.signedBy&&'Signed By: '+b.signedBy,b.signatureType&&'Signature Type: '+b.signatureType,b.signedDate&&'Date Signed: '+b.signedDate,b.signingEvent&&'Signing Event: '+b.signingEvent,b.signatureNotes&&'Signature Notes: '+b.signatureNotes,quote&&replacementOfferText(quote),...documents.map(d=>[insuranceDocumentKinds[d.kind]+': '+d.title,d.issuer,d.date,known(d.amount)?money(d.amount):'',d.notes,insuranceLink(d.url),d.attachment?.name?'Attached File: '+d.attachment.name:''].filter(Boolean).join(' · ')),...history.map(h=>'Value History · '+(h.recordedAt||'Earlier Value (Save Date Not Recorded)')+' · Replacement '+(known(h.values.replacementValue)?money(h.values.replacementValue):'Not Estimated')+' · Market '+(known(h.values.marketValue)?money(h.values.marketValue):'Not Estimated')+' · Retail '+(known(h.values.retailValue)?money(h.values.retailValue):'Not Entered')+' · '+[h.values.source,h.values.date,h.values.notes].filter(Boolean).join(' · '))].filter(Boolean);
 return {title:String(b.title||'Untitled Book'),author:String(b.author||'Unknown Author'),isbn:String(b.isbn||''),edition:String(b.edition||''),features:[b.signed&&'Signed',b.firstEdition&&'First Edition',b.arc&&'ARC'].filter(Boolean).join(', '),price:known(b.price)?Number(b.price):null,replacementValue:known(b.replacementValue)?Number(b.replacementValue):null,details};})};
}
async function deliverInsuranceFile(name,data,type,owner=typeof cloudUser==='undefined'?null:cloudUser?.uid){
 const current=()=>(typeof cloudUser==='undefined'?null:cloudUser?.uid)===owner;
 try{if(!current())throw Error('Account changed. Create the report again.');
 if(globalThis.TTCInsuranceExports?.saveFile)await globalThis.TTCInsuranceExports.saveFile(name,data,type,{current});
 else if(!globalThis.Capacitor?.isNativePlatform?.())downloadFile(name,data,type);
 else throw Error('File export is unavailable in this build. Reopen the updated app and retry.');
 }catch(e){if(current()){$('#insuranceExportStatus')?.replaceChildren('Export not completed. '+(e.message||'Please retry.'));if(!$('#insuranceExportStatus'))alert('Export not completed. '+(e.message||'Please retry.'));}return false;}return true;
}
async function downloadInsuranceReport(){
 if(typeof freeMobile==='function'&&freeMobile())throw Error('Insurance and valuation tools require Premium.');
 if(physical().some(b=>b.demo))return alert('Remove sample books before generating an insurance inventory.');
 const owner=cloudUser?.uid,rows=clone(physical()),name=settings.libraryName||'My Personal Library',status=$('#insuranceExportStatus');if(status)status.textContent='Preparing your PDF…';
 try{if(!globalThis.TTCInsuranceExports?.createInsurancePdf)throw Error('Report tools are unavailable. Reopen the updated app and retry.');const data=await globalThis.TTCInsuranceExports.createInsurancePdf(insuranceReportData(rows,name,new Date().toISOString()));if(cloudUser?.uid!==owner)return;
 const ok=await deliverInsuranceFile('physical-library-insurance.pdf',data,'application/pdf',owner);if(ok&&status?.isConnected&&cloudUser?.uid===owner)status.textContent='PDF prepared. Use the download or your device’s Save / Share options.';
 }catch(e){if(cloudUser?.uid===owner){if(status?.isConnected)status.textContent='PDF not created. '+e.message;else alert('PDF not created. '+e.message);}}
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
async function insuranceReadFile(file){
 if(!file||file.size>insurancePhotoSourceMaxBytes)throw Error('Choose an image up to 22.5 MB or a PDF up to 240 KB.');
 const read=blob=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('This file could not be read.'));r.readAsDataURL(blob);});
 if(file.type==='application/pdf'||/\.pdf$/i.test(file.name)){if(file.size>insurancePdfMaxBytes)throw Error('PDF attachments must be 240 KB or smaller. Use a private document link for larger originals.');const data=await read(file);const attachment={name:String(file.name||'document.pdf').slice(0,150),mime:'application/pdf',data:String(data).replace(/^data:[^;]*;base64,/,'data:application/pdf;base64,')};if(!insuranceAttachmentValid(attachment))throw Error('This is not a supported PDF file.');return attachment;}
 if(!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type))throw Error('Choose a photo or PDF.');
 const url=URL.createObjectURL(file);try{const img=await new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error('This image cannot be opened. Choose a JPEG or PNG.'));image.src=url;});if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>100000000)throw Error('Choose a smaller image.');let scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight)),data='';
 for(let n=0;n<5;n++){const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);data=canvas.toDataURL('image/jpeg',.82-n*.06);if(data.length<=insurancePhotoTargetLength)break;scale*=.8;}
 const attachment={name:String(file.name||'document').replace(/\.[^.]+$/,'').slice(0,140)+'.jpg',mime:'image/jpeg',data};if(!insuranceAttachmentValid(attachment))throw Error('This photo is too large. Crop it or choose a smaller image.');return attachment;
 }finally{URL.revokeObjectURL(url);}
}
function insuranceEvidenceSummary(b){
 const docs=insuranceDocuments(b);return '<section class="card insurance-evidence"><h3>Private Supporting Records</h3><p class="muted">Receipts, appraisals and signed or collectible details stay in your personal library.</p>'+docs.map(d=>'<article><strong>'+esc(d.title)+'</strong><p>'+esc([insuranceDocumentKinds[d.kind],d.issuer,d.date,known(d.amount)?money(d.amount):''].filter(Boolean).join(' · '))+'</p>'+(d.notes?'<p>'+esc(d.notes)+'</p>':'')+(insuranceLink(d.url)?'<a href="'+esc(insuranceLink(d.url))+'" target="_blank" rel="noopener noreferrer">Open Document Link</a> ':'')+(insuranceAttachmentValid(d.attachment)?'<button type="button" class="secondary" data-confirm-action data-insurance-document="'+esc(d.id)+'">Save Attached File</button>':'')+'</article>').join('')+(docs.length?'':'<p>No supporting records added.</p>')+'</section>'+insuranceHistoryHtml(b);
}
function bindInsuranceDetails(root,b){const owner=cloudUser?.uid;root.querySelectorAll('[data-insurance-document]').forEach(btn=>btn.onclick=()=>{if(cloudUser?.uid!==owner)return;const document=insuranceDocuments(b).find(d=>d.id===btn.dataset.insuranceDocument);if(document&&books.some(x=>x.id===b.id)&&insuranceAttachmentValid(document.attachment)){const f=document.attachment,body=atob(f.data.split(',')[1]),data=Uint8Array.from(body,c=>c.charCodeAt(0));deliverInsuranceFile(f.name,data,f.mime,owner);}});}
function bindInsuranceEditor(form,b,markDirty){
 let draft=clone(insuranceDocuments(b));const button=form.querySelector('[data-insurance-edit]'),count=form.querySelector('[data-insurance-count]');const update=()=>{count.textContent=draft.length+' Supporting Records';};update();
 button.onclick=async()=>{const owner=cloudUser?.uid,result=await editInsuranceDocuments(draft,b);if(result&&form.isConnected&&modal.open&&cloudUser?.uid===owner){draft=result;markDirty();update();}};
 return ()=>clone(draft);
}
async function editInsuranceDocuments(initial,book){
 if(typeof freeMobile==='function'&&freeMobile())throw Error('Insurance and valuation tools require Premium.');
 const owner=cloudUser?.uid,draft=clone(initial);let selected='',attachment=null,dirty=false,pending=false,editing=false;
 const {dialog,result,finish}=openPhotoDialog('Supporting Records','<div class="insurance-document-body"><div data-document-list></div><button type="button" class="secondary" data-document-new>Add Supporting Record</button><form data-document-form hidden><label>Record Type<select name="kind">'+Object.entries(insuranceDocumentKinds).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+'</select></label><label>Title<input name="title" required maxlength="120"></label><label>Seller Or Appraiser<input name="issuer" maxlength="160"></label><div class="insurance-document-fields"><label>Document Date<input name="date" type="date"></label><label>Amount (USD)<input name="amount" type="number" min="0" max="100000000" step="0.01"></label></div><label>Document Link<input name="url" type="url" maxlength="2000" placeholder="https://…"></label><label>Notes<textarea name="notes" maxlength="3000" rows="3"></textarea></label><div class="insurance-photo-section"><h4>Document Photo Or PDF</h4><img data-document-preview alt="Attached document preview" hidden><div class="row insurance-photo-actions"><button type="button" class="secondary" data-document-camera>Take Document Photo</button><button type="button" class="secondary" data-document-choose>Choose Photo Or PDF</button><button type="button" class="secondary" data-document-crop>Crop Existing Photo</button><button type="button" class="secondary" data-document-remove-file data-destructive-action>Remove Attached File</button></div><input type="file" hidden data-document-camera-file accept="image/*" capture="environment"><input type="file" hidden data-document-file accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"><p data-document-file-name role="status"></p></div><div class="row insurance-actions"><button type="submit" data-confirm-action>Keep Record</button><button type="button" class="secondary" data-document-discard data-destructive-action>Discard Record Edits</button></div></form><p role="alert" data-document-error></p></div><div class="insurance-evidence-footer"><button type="button" data-document-apply data-confirm-action>Apply Supporting Records</button></div>');
 const q=s=>dialog.querySelector(s),form=q('[data-document-form]'),error=q('[data-document-error]'),alive=()=>dialog.open&&cloudUser?.uid===owner&&modal.open;
 function renderDocuments(){q('[data-document-list]').innerHTML=draft.map(d=>'<article><strong>'+esc(d.title)+'</strong><p>'+esc(insuranceDocumentKinds[d.kind])+'</p><div class="row insurance-actions"><button type="button" class="secondary" data-edit-document="'+esc(d.id)+'">Edit</button><button type="button" class="danger" data-remove-document="'+esc(d.id)+'">Remove</button></div></article>').join('')||'<p>No supporting records added.</p>';q('[data-document-list]').querySelectorAll('[data-edit-document]').forEach(btn=>btn.onclick=()=>openRecord(draft.find(d=>d.id===btn.dataset.editDocument)));q('[data-document-list]').querySelectorAll('[data-remove-document]').forEach(btn=>btn.onclick=()=>{if(!alive()||pending)return;if(!form.hidden){error.textContent='Keep or discard the open record before removing a record.';return;}if(!confirm('Remove this supporting record? The change is saved only when you save the book.'))return;const at=draft.findIndex(d=>d.id===btn.dataset.removeDocument);if(at>=0){draft.splice(at,1);dirty=true;renderDocuments();}});}
 function fileName(){const photo=insuranceAttachmentValid(attachment)&&attachment.mime.startsWith('image/'),preview=q('[data-document-preview]');q('[data-document-file-name]').textContent=attachment?attachment.name:'No file attached';preview.hidden=!photo;if(photo)preview.src=attachment.data;else preview.removeAttribute('src');q('[data-document-camera]').disabled=pending;q('[data-document-choose]').disabled=pending;q('[data-document-remove-file]').disabled=pending||!attachment;q('[data-document-crop]').disabled=pending||!photo;}
 function openRecord(d){if(!alive()||pending)return;if(editing&&!confirm('Discard edits to this supporting record?'))return;selected=d?.id||'';for(const key of ['kind','title','issuer','date','amount','url','notes'])form.elements[key].value=d?.[key]??(key==='kind'?'receipt':'');attachment=d?.attachment?clone(d.attachment):null;form.hidden=false;editing=false;error.textContent='';fileName();form.elements.title.focus();}
 form.oninput=e=>{if(e.target.type!=='file')editing=true;};q('[data-document-new]').onclick=()=>openRecord();q('[data-document-discard]').onclick=()=>{if(pending)return;if(editing&&!confirm('Discard edits to this supporting record?'))return;editing=false;form.hidden=true;};
 q('[data-document-remove-file]').onclick=()=>{if(pending)return;attachment=null;editing=true;fileName();};
 // Reuse the cover editor's perspective correction without treating a receipt
 // as a book cover or sharing its pixels with any catalog service.
 async function prepareDocument(file,button,camera=null,existing=null){
  if(!alive()||form.hidden||pending)return;
  pending=true;fileName();error.textContent='';let loading=null;
  const current=()=>alive()&&form.isConnected&&!form.hidden;
  try{
   let input=file;
   if(camera){input=await captureBookPhoto(camera);if(!input||!current())return;}
   if(existing){const body=atob(existing.data.split(',')[1]);input=new File([Uint8Array.from(body,c=>c.charCodeAt(0))],existing.name,{type:existing.mime});}
   if(!input||!current())return;
   if(input.size>insurancePhotoSourceMaxBytes)throw Error('Choose an image up to 22.5 MB or a PDF up to 240 KB.');
   let next;
   if(input.type==='application/pdf'||/\.pdf$/i.test(input.name||'')){
    error.textContent='Preparing attachment…';next=await insuranceReadFile(input);
   }else{
    if(!/^image\/(jpeg|png|webp|heic|heif)$/.test(input.type))throw Error('Choose a photo or PDF.');
    loading=beginBookPhotoLoading(form,button);await loading.ready;if(!current()||!loading.active())return;
    const cropped=await editBookPhoto(input,form,false,{document:true,isCurrent:()=>current()&&loading.active(),onReady:loading.finish});
    if(!cropped||!current()||!loading.active())return;
    const name=(existing?.name||input.name||'document-photo').replace(/\.[^.]+$/,'').slice(0,140)+'.jpg';
    const candidate={name,mime:'image/jpeg',data:cropped};
    if(insuranceAttachmentValid(candidate)&&cropped.length<=insurancePhotoTargetLength)next=candidate;
    else{const bytes=Uint8Array.from(atob(cropped.split(',')[1]),c=>c.charCodeAt(0));next=await insuranceReadFile(new File([bytes],name,{type:'image/jpeg'}));}
   }
   if(!current())return;
   attachment=next;editing=true;error.textContent='';
  }catch(e){if(current())error.textContent=e.message||'Unable to open this document photo.';}
  finally{loading?.finish();pending=false;if(current())fileName();}
 }
 const take=q('[data-document-camera]'),choose=q('[data-document-choose]'),crop=q('[data-document-crop]');
 take.onclick=()=>{if(!alive()||pending||form.hidden)return;const camera=nativeBookCamera();if(camera?.getPhoto)prepareDocument(null,take,camera);else q('[data-document-camera-file]').click();};
 choose.onclick=()=>{if(alive()&&!pending&&!form.hidden)q('[data-document-file]').click();};
 crop.onclick=()=>{if(attachment&&insuranceAttachmentValid(attachment)&&attachment.mime.startsWith('image/'))prepareDocument(null,crop,null,attachment);};
 for(const [input,button] of [[q('[data-document-camera-file]'),take],[q('[data-document-file]'),choose]])input.onchange=e=>{const file=e.target.files?.[0];e.target.value='';if(file)prepareDocument(file,button);};
 form.onsubmit=e=>{e.preventDefault();if(!alive()||pending)return;error.textContent='';try{const d={id:selected||uid(),...Object.fromEntries(new FormData(form))};d.title=d.title.trim();d.url=d.url.trim();if(attachment)d.attachment=attachment;const next=selected?draft.map(x=>x.id===selected?d:x):[...draft,d];validateInsuranceDocuments(next,book);draft.splice(0,draft.length,...next);dirty=true;editing=false;form.hidden=true;renderDocuments();}catch(e){error.textContent=e.message;}};
 const cancel=()=>{if(pending){error.textContent='Wait for the attachment to finish.';return;}if((dirty||editing)&&!confirm('Discard changes to supporting records?'))return;finish();};q('[data-cancel]').onclick=cancel;dialog.oncancel=e=>{e.preventDefault();cancel();};q('[data-document-apply]').onclick=()=>{if(!alive()||pending)return;if(editing||!form.hidden){error.textContent='Keep or discard the open record before applying.';return;}try{validateInsuranceDocuments(draft,book);finish(draft);}catch(e){error.textContent=e.message;}};renderDocuments();return result;
}
const bar=(n,g,kind='')=>`<div class="bar${kind==='goal'?' goal-progress':''}"><i style="width:${Math.min(100,Math.floor(100*n/Math.max(1,g)))}%"></i></div>`;
function coverArt(b,large=false){const title=String(b.title||'Untitled book'),author=String(b.author||''),genre=String(b.genre||'').toLowerCase();let hash=0;for(const c of title+'|'+author)hash=(Math.imul(hash,31)+c.charCodeAt(0))>>>0;const palettes=[['#183f50','#50b5ad','#f6d799'],['#472950','#b883ba','#ffe4cf'],['#823c36','#d99768','#fff0cf'],['#23493a','#83a56b','#f4dfaa'],['#242d53','#7b92d2','#e6e8ff'],['#6e3356','#df8fa6','#ffe6d9'],['#523525','#d9ab54','#fff0c4'],['#29444b','#87c6d5','#f8e8c5'],['#533c70','#bfa3e1','#fff3dc'],['#30343f','#9aa6a8','#f7e8d0']];const [bg,accent,ink]=palettes[hash%palettes.length];const mark=/fantasy|romantasy|magic/.test(genre)?'✧':/romance/.test(genre)?'❦':/mystery|thriller|crime/.test(genre)?'◈':/science|sci.fi/.test(genre)?'✦':/history|historical/.test(genre)?'❖':/biograph|memoir/.test(genre)?'✺':/horror/.test(genre)?'☾':['✧','❦','◈','✺','❖'][hash%5];return '<div class="cover '+(large?'coverlarge ':'')+'art-cover art-'+(hash%4)+'" style="--art-bg:'+bg+';--art-accent:'+accent+';--art-ink:'+ink+'" role="img" aria-label="'+esc((b.demo?'Illustrative sample cover: ':'Placeholder cover: ')+title)+'"><span class="art-mark">'+mark+'</span><span class="art-title">'+esc(title)+'</span><span class="art-author">'+esc(author)+'</span><span class="art-label">'+(b.demo?'DEMO':'NO COVER')+'</span></div>'}
function validCatalogFrame(f) {
 return f && [f.x,f.y,f.w,f.h,f.width,f.height].every(Number.isSafeInteger) &&
  f.x>=0 && f.y>=0 && f.w>0 && f.h>0 && f.width<=100000 && f.height<=100000 &&
  f.x+f.w<=f.width && f.y+f.h<=f.height;
}
function hasBookCover(book){return typeof book?.cover==='string'&&/^(https:\/\/|data:image\/(jpeg|png|webp);base64,)/i.test(book.cover)}
function cover(b,large=false,{preview=false}={}){const fallback=b.demo?coverArt(b,large):'<div class="cover '+(large?'coverlarge ':'')+'missing-cover" role="img" aria-label="No cover available">No cover</div>';if(!hasBookCover(b))return fallback;const crop=coverCrop(b),f=b.catalogCoverFrame;
 const stretch=!preview&&settings.stretchCoverPhotos===true;
 if(validCatalogFrame(f)) {
  const wrapper='<div class="cover-wrap" style="--cover-zoom:'+crop.zoom+';--cover-x:'+crop.x+'%;--cover-y:'+crop.y+'%">';
  const label=esc((b.title||'Book')+' cover');
  return wrapper+'<svg class="cover '+(large?'coverlarge':'')+'" viewBox="0 0 '+f.w+' '+f.h+'"'+(stretch?' preserveAspectRatio="none"':'')+' role="img" aria-label="'+label+'"><svg width="'+f.w+'" height="'+f.h+'" overflow="hidden"><image x="'+(-f.x)+'" y="'+(-f.y)+'" width="'+f.width+'" height="'+f.height+'" preserveAspectRatio="none" href="'+esc(b.cover)+'" onerror="const outer=this.closest(&quot;.cover-wrap&quot;);outer.firstElementChild.style.display=&quot;none&quot;;outer.lastElementChild.hidden=false"/></svg></svg><div class="cover-fallback" hidden>'+fallback+'</div></div>';
 }
 return '<div class="cover-wrap" style="--cover-zoom:'+crop.zoom+';--cover-x:'+crop.x+'%;--cover-y:'+crop.y+'%"><img class="cover '+(large?'coverlarge':'')+'" src="'+esc(b.cover)+'"'+(stretch?' style="object-fit:fill"':'')+' alt="'+esc((b.title||'Book')+' cover')+'" loading="lazy" onerror="this.hidden=true;this.nextElementSibling.hidden=false"><div class="cover-fallback" hidden>'+fallback+'</div></div>'}
function render(){if(typeof yearTick==='function')queueMicrotask(()=>yearTick(tab==='goals'));if(deferVisibleHome())return;if(typeof rankSources==='object'){rankSources.clear();document.querySelectorAll('dialog.rank-all,dialog.rank-full-name').forEach(d=>d.close())}if(typeof readOnlyArchive==='function'&&readOnlyArchive())return renderAnnualArchive();yearNow=new Date().getFullYear();applyTheme();document.querySelector('header small').textContent=settings.libraryName||"Trista's Personal Library";const tabs=[['home','⌂','Home'],['library','▤','Library'],['add','＋','Add'],['goals','☆','Goals'],['more','☰','Manage']];$('#nav').innerHTML=tabs.map(([id,i,t])=>`<button class="${tab===id?'active':''}" data-tab="${id}"><b>${dashIcon(id)}</b>${t}</button>`).join('');$('#nav').querySelectorAll('button').forEach(b=>b.onclick=()=>go(b.dataset.tab));({home,library,add,goals,more}[tab]||home)();if(tab==='more'&&globalThis.Capacitor?.isNativePlatform?.()&&freeMobile()){freeManagePanel();updatePanel();feedbackPanel();aboutPanel();organizeMore();}else if(tab==='more'){cloudPanel();invitationPanel();profileAppearancePanel();importPanel();bulkPanel();coverPanel();healthPanel();updatePanel();pushPanel();connectedLibrariesPanel();feedbackPanel();aboutPanel();globalThis.TTCCollectionIntelligence?.panel?.();organizeMore();}else if(tab==='home'){const p=document.createElement('p');p.id='cloudStatus';p.className='muted sync-footer';p.hidden=true;$('#app').append(p);status()}updateOfflineReview();if(typeof showFreeTransfer==='function')showFreeTransfer();if(typeof showBillingGrace==='function')showBillingGrace()}
// The live model and device cache keep syncing. A visible Home holds one
// pending repaint, never a second copy of the books or an edit replay queue.
// Leaving disposes this view. Returning builds once from the newest model.
function deferVisibleHome(){
 if(tab!=='home')return false;
 const root=document.querySelector('#app > .classic-dashboard'),view=root?._ttcHomeView;
 if(!view||view.owner!==cloudUser?.uid||view.free!==freeMobile()||readOnlyArchive())return false;
 view.pending=true;
 // A language edit on another device invalidates just this row immediately.
 const suggestions=root.querySelector('[data-suggestion-language]');
 if(suggestions&&suggestions.dataset.suggestionLanguage!==preferredBookLanguage(settings)){
  suggestions.hidden=true;
  const shelf=suggestions.querySelector('.dash-shelf');
  shelf._ttcStopGlide?.();shelf.replaceChildren();
  delete shelf._ttcSuggestionsShown;delete suggestions.dataset.suggestionLanguage;
  if(modal.open&&modal.querySelector('.suggestion-list,.suggestion-detail'))closeModal();
 }
 // These controls live outside the dashboard. Keep account actions current
 // without replacing any slider, tile or active review button.
 updateOfflineReview();
 showFreeTransfer();
 showBillingGrace();
 return true;
}
const ttcNavigationStack=[];let ttcNavigationOwner='',ttcRestoringNavigation=false,ttcPageState=null;
function ttcScrollRoot(){return document.getElementById('ios-scroll-shell')||document.getElementById('android-scroll-shell')||document.scrollingElement}
function ttcSnapshot(){return {tab,moreTab,librarySource,libraryFilters:clone(libraryFilters),healthScope,healthCategory,healthField,healthPage,healthSection:globalThis.TTCCollectionIntelligence?.section?.()||'audit',year:document.getElementById('year')?.value||'',scroll:ttcScrollRoot()?.scrollTop||0}}
function ttcRememberNavigation(){const owner=cloudUser?.uid||'';if(ttcNavigationOwner!==owner){ttcNavigationOwner=owner;ttcNavigationStack.length=0;ttcPageState=null}if(ttcRestoringNavigation)return;const snap=ttcSnapshot();if(ttcNavigationStack.length>=75)ttcNavigationStack.shift();ttcNavigationStack.push(snap);if(!isAndroidNative()&&!isIOSNative()&&window.history?.pushState)try{window.history.pushState({ttc:true},'')}catch{}}
function ttcRestoreNavigation(){const owner=cloudUser?.uid||'';if(ttcNavigationOwner!==owner){ttcNavigationStack.length=0;return false}if(!ttcNavigationStack.length)return false;if(!allowProfileNavigation(()=>ttcRestoreNavigation())||!allowNotificationNavigation())return true;const p=ttcNavigationStack.pop();ttcRestoringNavigation=true;try{stopScan();tab=p.tab;moreTab=p.moreTab;librarySource=p.librarySource;libraryFilters=clone(p.libraryFilters);healthScope=p.healthScope;healthCategory=p.healthCategory;healthField=p.healthField;healthPage=p.healthPage;globalThis.TTCCollectionIntelligence?.setSection?.(p.healthSection);render();if(p.year&&document.getElementById('year')){const y=document.getElementById('year');y.value=p.year;y.onchange?.()}requestAnimationFrame(()=>ttcScrollRoot()?.scrollTo({top:p.scroll,behavior:'auto'}));}finally{ttcRestoringNavigation=false}return true}
function ttcHandleBack(){const owner=cloudUser?.uid||'';if(ttcNavigationOwner!==owner){ttcNavigationStack.length=0;ttcNavigationOwner=owner}const dialogs=[...document.querySelectorAll('dialog[open]')];const top=dialogs.at(-1);if(top){if(top.id==='testingNotice'||top.id==='requiredUpdateGate')return true;if(top===modal&&top.dataset.bookEditor==='true'){top.querySelector('#closeEditor')?.click();return true}const event=new Event('cancel',{cancelable:true});if(top.dispatchEvent(event)){if(top===modal)closeModal();else top.close()}return true}const menu=document.getElementById('moreTabList');if(menu&&!menu.hidden){document.querySelector('.manage-menu-heading button')?.click();return true}const expanded=document.activeElement?.closest?.('details[open]');if(expanded){expanded.open=false;return true}return ttcRestoreNavigation()}
globalThis.ttcHandleBack=ttcHandleBack;
function go(t,section){
 if(!allowProfileNavigation(()=>go(t,section))||!allowNotificationNavigation())return;
 const nextSection=section||'account';
 if(t!==tab||t==='more'&&moreTab!==nextSection)ttcRememberNavigation();
 if(t==='more')moreTab=nextSection;
 // A Library tab visit starts fresh in the selected library. Only an explicit
 // shortcut supplies filters. Back and in-place redraws restore the active view.
 if(t==='library'){
  librarySource=section?.source||librarySource;
  libraryFilters=section?.filters||{};
 }
 if(t!=='add'){if(typeof rapidActive!=='undefined'&&rapidActive)endRapid();else stopScan()}
 tab=t;render();
 if(isIOSNative())document.getElementById("ios-scroll-shell")?.scrollTo(0,0);else if(isAndroidNative())document.getElementById("android-scroll-shell")?.scrollTo(0,0);else window.scrollTo(0,0)
}
const dashPaths={
 reading:'<path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14M5 4v9l2-2 2 2V5"/>',
 lendable:'<path d="M15 7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h10v4H5a2 2 0 0 1-2-2M9 12h13m-4-4 4 4-4 4"/>',
 shelves:'<path d="M2 22V2h20v20M2 11h20M2 20h20M5 11V5h3v6m3 0V4m4 1 3 6M6 16h8v4m3 0v-6h2v6"/>',
 collections:'<path d="M2 6h8l2 3h10v12H2zM5 3h7l2 3h6M8 15h8m-4-4v8"/>',
 completeSets:'<path d="M2 4h4v16H2zM9 4h4v16H9zM15 13l3 3 5-7"/>',
 partialSets:'<path d="M2 4h4v16H2zM9 4h4v16H9z"/><rect x="16" y="4" width="5" height="16" stroke-dasharray="2 2"/>',
 missingSetBooks:'<path d="M4 3h11v6M4 3v17h6M4 16h4M7 7h5M19 18l4 4"/><circle cx="15" cy="14" r="5"/>',
"physical":"<rect x=\"3\" y=\"3\" width=\"5\" height=\"18\" rx=\"1\"/><rect x=\"9\" y=\"3\" width=\"5\" height=\"18\" rx=\"1\"/><path d=\"M17 4l4-1 2 17-4 1zM5 7h1m5 0h1\"/>","digital":"<rect x=\"2\" y=\"3\" width=\"15\" height=\"18\" rx=\"2\"/><rect x=\"14\" y=\"8\" width=\"8\" height=\"14\" rx=\"1.5\"/><path d=\"M7 18h3m7 1h2\"/>","ebook":"<path d=\"M12 6C8 3 4 3 2 4v15c4-1 7-1 10 2 3-3 6-3 10-2V4c-3-1-7-1-10 2zm0 0v15M5 8l4 1m-4 3 4 1m6-4 4-1m-4 5 4-1\"/>","audio":"<path d=\"M3 14v-3a9 9 0 0118 0v3M3 13h4v7H5a2 2 0 01-2-2zm18 0h-4v7h2a2 2 0 002-2z\"/>","tbr":"<path d=\"M4 3h13v8M4 3v18h10M4 17h8M8 7h5\"/><circle cx=\"18\" cy=\"17\" r=\"4.5\"/><path d=\"M18 14.5v2.7l1.7 1\"/>","wishlist":"<path d=\"M12 21S2 14 2 7a5 5 0 0110-1 5 5 0 0110 1c0 7-10 14-10 14z\"/>","signed":"<path d=\"M3 19c2-3 4-7 5-6 1 1-1 5 0 6 1 1 3-4 4-3s-1 4 1 4c3 0 4-3 6-3M14 12l5-8 3 2-5 8-4 2zM3 22h18\"/>","firstEdition":"<circle cx=\"12\" cy=\"9\" r=\"6\"/><path d=\"M8 14l-2 8 6-3 6 3-2-8M10.5 7.5l1.5-1v5m-1.5 0h3\"/>","arc":"<path d=\"M5 3h10l4 4v7M15 3v4h4M5 3v18h10M8 10h7m-7 4h5\"/><circle cx=\"18\" cy=\"18\" r=\"3\"/><path d=\"M16.5 20.5l-.5 2 2-1 2 1-.5-2\"/>","favorites":"<path d=\"M12 2l3 7 8 1-6 5 2 7-7-4-7 4 2-7-6-5 8-1z\"/>","borrowed":"<path d=\"M2 8l5-3 5 2 5-2 5 3-3 7-3 3-3-1-2 1-4-3-3-1zM7 5l2 4-2 5m10-9-2 4 3 5M10 9l2-2 4 3M11 13l5 4m-7-2 4 3\"/>","bookClub":"<circle cx=\"12\" cy=\"6\" r=\"3\"/><circle cx=\"5\" cy=\"9\" r=\"2\"/><circle cx=\"19\" cy=\"9\" r=\"2\"/><path d=\"M6 19v-3a6 6 0 0112 0v3H6zM2 18v-3a3 3 0 013-3m17 6v-3a3 3 0 00-3-3\"/>","read":"<path d=\"M4 3h14v8M4 3v18h10M4 17h7M8 7h6\"/><path d=\"M14 16l3 3 5-6\"/>","home":"<path d=\"M2 11L12 2l10 9M5 9v13h5v-8h4v8h5V9\"/>","library":"<path d=\"M3 3h4v19H3zM9 3h4v19H9zM16 4l4-1 4 18-4 1z\"/>","add":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M7 12h10M12 7v10\"/>","goals":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><circle cx=\"12\" cy=\"12\" r=\"5\"/><path d=\"M12 12L22 2\"/>","more":"<path d=\"M3 6h6m4 0h8M3 12h12m4 0h2M3 18h3m4 0h11\"/><circle cx=\"11\" cy=\"6\" r=\"2\"/><circle cx=\"17\" cy=\"12\" r=\"2\"/><circle cx=\"8\" cy=\"18\" r=\"2\"/>"};
function dashIcon(k){return '<svg class="dash-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">'+(dashPaths[k]||dashPaths.tbr)+'</svg>'}

const defaultHomeTiles=['physical','digital','read','tbr','wishlist','bookClub','signed','firstEdition','arc'];
const homeTileLabels={physical:'Owned Physical Books',digital:'Owned Digital Books',read:'Read',tbr:'To Be Read',wishlist:'Wishlist',bookClub:'Book Club',signed:'Signed Copies',firstEdition:'First Editions',arc:'Advanced Reader Copies',ebook:'Owned eBooks',audio:'Owned Audiobooks',favorites:'Favorites',borrowed:'Borrowed',reading:'Currently Reading',lendable:'Lendable Copies',shelves:'Virtual Bookshelf',collections:'Custom Collections',completeSets:'Completed Series',partialSets:'Incomplete Series',missingSetBooks:'Missing Series Books'};
const homeRowLabels={recommended:'Recommended for You',recent:'Recently Added',finished:'Recently Read',reading:'Currently Reading',tbr:'To Be Read',wishlist:'Wishlist',favorites:'Favorites',bookClub:'Book Club',signed:'Signed Copies',firstEdition:'First Editions',arc:'Advanced Reader Copies',borrowed:'Borrowed'};
function homeTileSelection(prefs,includeHidden=false){if(typeof freeMobile==='function'&&freeMobile())return defaultHomeTiles.slice();if(!includeHidden&&prefs.showHomeTiles===false)return [];return Array.isArray(prefs.homeTiles)?[...new Set(prefs.homeTiles.filter(k=>Object.hasOwn(homeTileLabels,k)))]:defaultHomeTiles.slice()}
function homeRowSelection(prefs,includeHidden=false){
 const limited=typeof freeMobile==='function'&&freeMobile();
 const raw=!limited&&Array.isArray(prefs.homeRows)?prefs.homeRows.slice():[{source:'own',kind:'recent'}],seen=new Set();
 // Include established layouts on upgrade, and respect a later explicit opt-out.
 raw.push({source:'own',kind:'recommended'});
 return raw.filter(x=>x&&(includeHidden||(x.kind==='recommended'?prefs.hideRecommendations!==true:limited||prefs.showHomeSliders!==false))&&typeof x.source==='string'&&(x.source==='own'||/^[a-f0-9]{64}$/.test(x.source))&&Object.hasOwn(homeRowLabels,x.kind)&&(x.source==='own'||['recent','finished','reading','tbr','wishlist'].includes(x.kind))).filter(x=>{const k=x.source+':'+x.kind;if(seen.has(k))return false;seen.add(k);return true}).map(x=>({source:x.source,kind:x.kind}));}
function symmetricHomeRows(n,columns=3){if(n<=0)return [];if(columns<=1)return Array(n).fill(1);if(columns===2||n===2||n===4)return [...Array(Math.floor(n/2)).fill(2),...(n%2?[1]:[])];if(n%3===0)return Array(n/3).fill(3);if(n%3===2){const rows=Array(Math.floor(n/3)).fill(3);rows.splice(Math.floor(rows.length/2),0,2);return rows}if(n===1)return [1];const rows=Array(Math.floor(n/3)-1).fill(3);return [2,...rows,2];}
function readDate(b){return (b.readings||[]).map(x=>x.finished||'').concat(b.sharedLastRead||'').sort().at(-1)||''}
function rowBooks(kind,rows){let result=rows.slice();if(kind==='recent')return result.filter(b=>b.added).sort((a,b)=>String(b.added).localeCompare(String(a.added)));if(kind==='finished')return result.filter(b=>readDate(b)).sort((a,b)=>readDate(b).localeCompare(readDate(a)));if(kind==='reading')return result.filter(b=>b.status==='Reading'||b.sharedReading===true).sort((a,b)=>String(a.title||'').localeCompare(String(b.title||'')));return result.filter(b=>libraryMatches(b,{mode:kind})).sort((a,b)=>String(a.title||'').localeCompare(String(b.title||'')))}
function collectionState(prefs=settings){return Array.isArray(prefs.customCollections)?prefs.customCollections.filter(c=>c&&typeof c.id==='string'&&typeof c.name==='string'&&Array.isArray(c.bookIds)):[]}
function seriesState(prefs=settings){if(typeof freeMobile==='function'&&freeMobile())return [];return Array.isArray(prefs.seriesSets)?prefs.seriesSets.filter(c=>c&&typeof c.id==='string'&&typeof c.name==='string'&&Array.isArray(c.members)):[]}
function shelfState(prefs=settings){
 if(typeof freeMobile==='function'&&freeMobile())return [...freeShelfNames({books,settings:prefs})].slice(0,freeMobileLimits.virtualBookshelves);
 return [...new Set([...(Array.isArray(prefs.virtualShelves)?prefs.virtualShelves.filter(x=>typeof x==='string'):[]),...physical().map(b=>b.shelf).filter(Boolean)])].sort((a,b)=>a.localeCompare(b))}
function setProgress(set,rows=books){const members=set.members||[],held=members.filter(m=>rows.some(b=>b.id===m.bookId&&b.owned&&!b.borrowed)).length;return {held,total:members.length,complete:!!set.contentsConfirmed&&members.length>0&&held===members.length}}
function homeTileCount(k){if(k==='shelves')return shelfState().length;if(k==='collections')return collectionState().length;if(k==='completeSets')return seriesState().filter(s=>setProgress(s).complete).length;if(k==='partialSets')return seriesState().filter(s=>!setProgress(s).complete).length;if(k==='missingSetBooks')return seriesState().reduce((n,s)=>{const p=setProgress(s);return n+p.total-p.held},0);if(k==='reading')return books.filter(b=>b.status==='Reading').length;return books.filter(b=>libraryMatches(b,{mode:k})).length}
function openHomeTile(k){if(k==='shelves')return openOrganization('shelves');if(k==='collections')return openOrganization('collections');if(['completeSets','partialSets','missingSetBooks'].includes(k))return openOrganization('series',k);if(k==='reading')return go('library',{source:'own',filters:{status:'Reading'}});showList(k)}
function streakIcon(n){
 return n>=30?'🔥🔥🔥':n>=14?'🔥🔥':n>=7?'🔥':n>=4?'⭐':n>=2?'📖':n===1?'🌱':'☹️';
}
function homeReadingStreak(){
 if(!(settings.showReadingStreak??settings.homeTiles?.includes('streak'))||!readingLogEnabled(cloudUser?.uid))return '';
 const day=today(),days=readingCalendar(books),stats=readingStreak(days,day),logged=days.has(day);
 const dates=[day];while(dates.length<7)dates.unshift(priorReadingDay(dates[0]));
 const label=n=>n+' '+(n===1?'Day':'Days');
 return '<section class="card home-streak" data-summary="streak"><h3>Reading Streak</h3><div class="row spread"><strong><span aria-hidden="true">'+streakIcon(stats.current)+'</span> '+label(stats.current)+'</strong><b>Best: '+label(stats.longest)+'</b></div><div class="streak-week">'+dates.map(d=>{
  const checked=days.has(d);
  const label=new Date(d+'T12:00:00Z').toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});
  return '<button type="button" data-reading-day="'+d+'" aria-label="Log reading for '+esc(label)+(checked?', logged':', not logged')+'" onclick="openReading(this.dataset.readingDay)">'+
   'SMTWTFS'[new Date(d+'T12:00:00Z').getUTCDay()]+'<b aria-hidden="true" class="'+(checked?'done':'')+'">'+(checked?'✓':'–')+'</b></button>';
 }).join('')+'</div><div class="row spread"><span>'+(logged?'✓ Logged Today':'Not Logged Today')+'</span><button type="button" onclick="openReading(today(),true)">'+(logged?'Reading Log':'Log Reading')+'</button></div></section>';
}
function bookCompletionPercent(b){
 const audio=media(b)==='audio',timed=audio&&b.listeningMinutes!=null&&b.listeningMinutes!=='';
 const value=timed?b.listeningMinutes:audio?b.listeningPercent:b.currentPage,total=timed?Number(b.durationMinutes):audio?100:Number(b.pages);
 if(value==null||String(value).trim()===''||!Number.isFinite(Number(value))||!Number.isFinite(total)||total<=0||Number(value)<0)return null;
 return Math.max(0,Math.min(100,Math.floor(100*Number(value)/total)));
}
function homeBookProgress(b){
 const pct=bookCompletionPercent(b);
 if(pct===null)return '';
 return '<i class="home-book-progress" role="img" aria-label="'+pct+'% read"><i style="width:'+pct+'%"></i></i>';
}
function homeTileMarkup(){const keys=homeTileSelection(settings);if(!keys.length)return '';return '<section class="home-tile-grid" data-home-grid>'+keys.map(k=>'<button class="dash-tile" data-home-tile="'+esc(k)+'">'+dashIcon(k)+'<span class="dash-tile-label">'+(homeTileLabels[k].startsWith('Owned ')?'<span class="dash-owned-line">Owned</span><span>'+esc(homeTileLabels[k].slice(6))+'</span>':esc(homeTileLabels[k]))+'</span><strong>'+homeTileCount(k).toLocaleString()+'</strong></button>').join('')+'</section>'}
function layoutHomeTiles(grid){if(!grid?.isConnected)return;const w=grid.clientWidth||320,rem=parseFloat(getComputedStyle(document.documentElement).fontSize)||16;const cols=w<150*(rem/16)?1:w<310*(rem/16)?2:3;grid.style.setProperty('--home-tile-width','calc((100% - '+((cols-1)*8)+'px) / '+cols+')');const tiles=[...grid.children].flatMap(x=>x.classList.contains('home-tile-row')?[...x.children]:[x]);grid.replaceChildren();for(const n of symmetricHomeRows(tiles.length,cols)){const row=document.createElement('div');row.className='home-tile-row';row.append(...tiles.splice(0,n));grid.append(row)}}
function openHomeRow(row){
 if(row.source!=='own')return openSharedHomeRow(row);
 const filters=row.kind==='recent'?{sort:'recent'}:row.kind==='finished'?{sort:'finished'}:row.kind==='reading'?{status:'Reading'}:{mode:row.kind};
 go('library',{source:'own',filters})
}
function homeShelfMarkup(){return homeRowSelection(settings).map((row,i)=>'<section class="dash-panel dash-recent" hidden data-home-row="'+i+'"><div class="row spread"><h2>'+esc(row.source==='own'?homeRowLabels[row.kind]:'Connected Library · '+homeRowLabels[row.kind])+'</h2><button class="link" data-row-view="'+i+'">View all ›</button></div><div class="dash-shelf"></div></section>').join('')}
function sharedRowScope(kind){return ({recent:'recent',finished:'readHistory',reading:'readingStatus',tbr:'tbr',wishlist:'wishlist'})[kind]}
async function openSharedHomeRow(row){
 const owner=cloudUser?.uid;if(!owner)return;if(modal.open)closeModal();
 modal.innerHTML='<div class="row spread book-actions shared-list-heading"><h2>Shared Books</h2><button type="button" class="secondary" onclick="closeModal()">Close</button></div><p class="muted shared-list-status" role="status">Checking access…</p><div data-shared-row></div>';bookDialogLayout();
 modal.querySelector('.book-scroll').classList.add('shared-list-scroll');
 const out=modal.querySelector('[data-shared-row]'),status=modal.querySelector('[role=status]'),cache=startConnectedCache();
 function draw(){if(!out.isConnected||!modal.open||cloudUser?.uid!==owner)return false;const data=cache?.getHome(row);if(!data){out.replaceChildren();status.textContent='This list is not currently available.';return true}
  const connection=cache.snapshot().connections.find(c=>c.id===row.source),shared=rowBooks(row.kind,data.books).map(b=>connectedBookSource({...b,sourceName:data.libraryName},connection)).filter(Boolean);
  modal.querySelector('h2').textContent=data.libraryName+' · '+homeRowLabels[row.kind];out.innerHTML=shared.map(b=>connectedBookRow(b)).join('')||'<p>No books in this shared list.</p>';status.textContent=data.truncated?'Results limited by the shared-list query.':'';return true}
 draw();if(cache){watchConnectedCache(draw);cache.refresh()}
}
function startHomeGlide(shelf){
 if(!shelf||typeof window.matchMedia!=='function'||window.matchMedia('(prefers-reduced-motion: reduce)').matches||shelf.children.length<2)return;
 shelf._ttcStopGlide?.();
 const cards=[...shelf.children],track=document.createElement('div'),first=document.createElement('div'),second=document.createElement('div');
 track.className='ttc-glide-track';first.className=second.className='ttc-glide-group';second.setAttribute('aria-hidden','true');
 cards.forEach(c=>first.append(c));track.append(first);shelf.append(track);
 const distance=first.getBoundingClientRect().width;
 if(distance<=shelf.clientWidth+1){shelf.replaceChildren(...cards);return}
 cards.forEach(c=>{const copy=c.cloneNode(true);copy.tabIndex=-1;copy.onclick=()=>c.click();second.append(copy)});track.append(second);
 let paused=false,frame=0,last=0,position=shelf.scrollLeft%distance;
 shelf.scrollLeft=0;
 function paint(){track.style.transform='translate3d('+(-position)+'px,0,0)'}
 function step(stamp){
  if(!shelf.isConnected){dispose();return}
  if(!paused&&!document.hidden&&!shelf.closest?.(".home-ordering")){
   if(shelf.scrollLeft!==0)stop(null,true);
   if(!paused&&last){
    position=(position+Math.min(50,stamp-last)*25/1000)%distance;
    paint();
   }
  }
  last=stamp;frame=requestAnimationFrame(step)
 }
 function stop(event,preserveScroll=false){
  if(paused)return;
  paused=true;
  if(!preserveScroll&&shelf.scrollLeft===0)shelf.scrollLeft=position;
  track.style.transform='';
  shelf.classList.remove('ttc-gliding');
 }
 function resume(event){
  if(!paused||event&&shelf.contains(event.target)||document.hidden)return;
  position=shelf.scrollLeft%distance;
  shelf.scrollLeft=0;
  paint();
  paused=false;last=0;shelf.classList.add('ttc-gliding');
 }
 function visibility(){last=0;if(!document.hidden)resume()}
 for(const type of ['pointerdown','touchstart','wheel','focusin'])shelf.addEventListener(type,stop,{passive:true});document.addEventListener('pointerdown',resume,true);document.addEventListener('visibilitychange',visibility);
 const observer=new MutationObserver(()=>{if(!shelf.isConnected||!track.isConnected)dispose()});
 function dispose(){cancelAnimationFrame(frame);track.style.transform='';observer.disconnect();document.removeEventListener('pointerdown',resume,true);document.removeEventListener('visibilitychange',visibility);for(const type of ['pointerdown','touchstart','wheel','focusin'])shelf.removeEventListener(type,stop);shelf.classList.remove('ttc-gliding');delete shelf._ttcStopGlide}
 shelf._ttcStopGlide=dispose;observer.observe(document.body,{childList:true,subtree:true});shelf.classList.add('ttc-gliding');paint();frame=requestAnimationFrame(step)
}
function sliderBookMarkup(b,mode,allowProgress,own=false){
 const active=allowProgress&&b.status==='Reading';
 const symbol=media(b)==='audio'?'audiobook':'currently reading';
 const meter=active?bookBadgeIcon(symbol)+(homeBookProgress(b)||'<i class="home-book-progress" aria-label="Progress not recorded"></i>'):'';
 const caption=mode==='cover'?'':mode==='author'?b.author:b.title;
 const label=[b.title,b.author,b.format].filter(Boolean).join(', ');
 return '<button type="button" class="dash-book" data-home-book="'+esc(b.id||'')+'" aria-label="'+esc(label)+'">'+
  '<div class="slider-progress">'+meter+'</div>'+(own&&typeof homeCoverMarkup==='function'?homeCoverMarkup(b):cover(b,true))+
  (mode==='cover'?'':'<span class="slider-caption" title="'+esc(caption)+'">'+esc(caption)+'</span>')+'</button>';
}
function fitSliderCaptions(shelf){
 function shorten(el){
  if(!el.clientWidth)return;
  const chars=Array.from(el.title);el.textContent=el.title;
  if(el.scrollHeight<=el.clientHeight+1)return;
  let lo=0,hi=chars.length;
  const cut=n=>chars.slice(0,n).join('').trimEnd().replace(/[.,…]+$/u,'')+'....';
  while(hi-lo>1){
   const mid=(lo+hi)>>1;el.textContent=cut(mid);
   if(el.scrollHeight>el.clientHeight+1)hi=mid;else lo=mid;
  }
  el.textContent=cut(lo);
 }
 const trim=()=>shelf.querySelectorAll('.slider-caption').forEach(shorten);
 trim();
 if(shelf._sliderSize||typeof ResizeObserver==='undefined')return;
 const observer=new ResizeObserver(trim);shelf._sliderSize=observer;observer.observe(shelf);
}
// Use a title veto even if the catalog, ISBN, author spelling or format differs.
function suggestionKeys(book){
 const keys=[];
 const title=String(book.title||'').normalize('NFKC').replace(/\s*[\[(].*?[\])]/g,' ').split(/:|\s+[–—]\s+/)[0];
 const key=cleanSearchText(title).replace(/\s+(unabridged|abridged|audio ?book|kindle edition|special edition|a novel)$/,'').replace(/\s/g,'');
 if(key)keys.push('title/'+key);
 const isbn=cleanISBN(book.isbn||'');
 if(validISBN(isbn))keys.push('isbn/'+normISBN(isbn));
 if(validASIN(book.asin))keys.push('asin/'+String(book.asin).trim().toUpperCase());
 for(const name of ['workKey','editionKey','googleVolumeId'])if(book[name])keys.push(name+'/'+book[name]);
 for(const link of book.matchingLinks||[])if(link?.source==='catalog'&&validISBN(cleanISBN(link.id)))keys.push('isbn/'+normISBN(link.id));
 return keys;
}
function recommendationProfile(library){
 if(library.length<20)return null;
 const blocked=new Set(),saved=new Map(),completed=new Set(),finished=[],other=[];
 for(const book of library){
  const keys=suggestionKeys(book);
  if(book.sourceId)continue;
  const read=book.status==='Finished'||!!readDate(book);
  for(const key of keys){
   if(book.owned||read||book.wishlist||book.tbr)blocked.add(key);
   else if(!saved.has(key))saved.set(key,book);
  }
  if(book.demo||!keys.some(k=>k.startsWith('title/')))continue;
  if(read){
   if(keys.some(k=>completed.has(k)))continue;
   keys.forEach(k=>completed.add(k));finished.push(book);
  }else if(book.owned)other.push(book);
 }
 if(finished.length<20)return null;
 finished.sort((a,b)=>readDate(b).localeCompare(readDate(a)));
 const authors=new Map(),genres=new Map(),series=new Map();
 function add(map,value,weight,book){
  const text=String(value||'').trim(),key=cleanSearchText(text);
  if(!key||/^(unknown( author)?|author unknown|anonymous|uncategorized|various( authors)?|none|n a|untitled|no author|not available)$/.test(key)||text.length>90||/@|https?:|www\./i.test(text))return;
  const hit=map.get(key)||{text,book,points:0};
  hit.points+=weight;map.set(key,hit);
 }
 for(const [i,book] of [...finished,...other].entries()){
  const weight=i>=finished.length?1:readDate(book)&&i<5?8-i:2;
  add(authors,book.author,weight,book);
  for(const g of bookGenres(book).slice(0,3))add(genres,g,weight,book);
  if(i<finished.length&&book.series&&Number(book.volume)>0){
   const key=cleanSearchText(book.series);
   if(!series.has(key)||Number(series.get(key).volume)<Number(book.volume))series.set(key,book);
  }
 }
 const top=(map,n)=>[...map.values()].sort((a,b)=>b.points-a.points).slice(0,n).map(v=>v.text);
 const topics={authors:top(authors,2),genres:top(genres,1)};
 return {blocked,saved,authors,genres,series,topics,language:preferredBookLanguage(settings)};
}
function matchesSuggestionLanguage(book,language){
 return /^\/books\/OL\d+M$/.test(book?.editionKey)&&editionLanguageCode(book.language)===language;
}
function rankSuggestions(profile,candidates){
 if(!profile)return [];
 const out=[];
 for(const book of candidates){
  if(!matchesSuggestionLanguage(book,profile.language))continue;
  const title=cleanSearchText(book.title),author=cleanSearchText(book.author);
  if(!title||!author||!book.cover||/^(untitled( book)?|unknown( title)?|no title|n a)$/.test(title)||
   /^(unknown( author)?|author unknown|anonymous|various( authors)?|none|n a|no author|not available)$/.test(author)||!/\p{L}/u.test(author))continue;
  const keys=suggestionKeys(book);
  if(!keys.some(k=>k.startsWith('title/'))||keys.some(k=>profile.blocked.has(k)))continue;
  const writer=profile.authors.get(author),series=profile.series.get(cleanSearchText(book.series));
  const genre=bookGenres(book).map(g=>profile.genres.get(cleanSearchText(g))).filter(Boolean).sort((a,b)=>b.points-a.points)[0];
  const next=series&&cleanSearchText(series.author)===author&&Number(book.volume)===Number(series.volume)+1;
  if(!writer&&!genre&&!next)continue;
  const reason=next?'Next in the '+series.series+' series.':writer?
   (writer.book.status==='Finished'?'You read '+writer.book.title+' by '+writer.text+'.':'Also by '+writer.text+'.'):
   'More '+genre.text+' like '+genre.book.title+'.';
  const existing=keys.map(k=>profile.saved.get(k)).find(Boolean);
  out.push({book,keys,reason,existing,score:(next?100:0)+(writer?20+Math.min(20,writer.points):0)+(genre?Math.min(20,genre.points):0)});
 }
 return out.sort((a,b)=>b.score-a.score);
}
// Mark a work as shown only after one edition passes the cover import check.
function uniqueSuggestions(rows,limit=10){
 const seen=new Set(),out=[];
 for(const row of rows){
  if(row.keys.some(k=>seen.has(k)))continue;
  row.keys.forEach(k=>seen.add(k));out.push(row);
  if(out.length===limit)break;
 }
 return out;
}
async function importSuggestionCover(url){
 const src=new URL(url);
 if(src.protocol!=='https:'||src.hostname!=='covers.openlibrary.org'||!/^\/b\/id\/\d+-[SML]\.jpg$/.test(src.pathname))return '';
 const image=await catalogImagePixels(src.href);
 const w=image.naturalWidth,h=image.naturalHeight;
 if(w<64||h<90||w/h>1.35||w/h<.35)return '';
 const canvas=document.createElement('canvas'),scale=Math.min(1,360/Math.max(w,h));
 canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
 const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,canvas.width,canvas.height);
 const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
 let low=255,high=0;
 for(let i=0;i<pixels.length;i+=16){
  if(pixels[i+3]<128)continue;
  const light=(pixels[i]+pixels[i+1]+pixels[i+2])/3;
  low=Math.min(low,light);high=Math.max(high,light);
 }
 if(high-low<20||publisherCoverPlaceholder(pixels,canvas.width,canvas.height)||googleCoverPlaceholder(pixels,canvas.width,canvas.height))return '';
 const data=canvas.toDataURL('image/jpeg',.86);
 if(!data.startsWith('data:image/jpeg;base64,')||data.length>220000)return '';
 await readCatalogImage(data);
 return data;
}
async function findSuggestions(topics,language){
 // Send only public author/genre terms and the requested language. Rank on device.
 const queries=topics.authors.map(author=>({q:author,author,mode:'author'}));
 for(const genre of topics.genres)queries.push({q:'subject:"'+cleanSearchText(genre)+'"',mode:'auto'});
 const results=await Promise.allSettled(queries.map(q=>fetchSearchSource({...q,recommendationLanguage:language},{name:'openlibrary',offset:0})));
 return results.flatMap(r=>r.status==='fulfilled'?r.value.rows:[]);
}
const suggestionRequests=new Map();
async function refreshSuggestions(scope,profile,live,paint){
 // v1 could label a mixed-language work as English. Never reuse those rows.
 const key='suggestions-v2:'+scope,signature=JSON.stringify(profile.topics);
 const cache=await deviceRecord(key).catch(()=>null);
 if(!live())return;
 const cached=Array.isArray(cache?.rows)?cache.rows.filter(b=>matchesSuggestionLanguage(b,profile.language)&&/^data:image\/jpeg;base64,/.test(b.cover)):[];
 if(cached.length)paint(cached);
 if(navigator.onLine===false||cache?.signature===signature&&Date.now()-cache.at<(cached.length?86400000:3600000))return;
 const requestKey=JSON.stringify([scope,signature]);
 if(!suggestionRequests.has(requestKey)){
  const job=(async()=>{
   const candidates=rankSuggestions(profile,await findSuggestions(profile.topics,profile.language)).slice(0,36);
   const rows=[],seen=new Set();let attempts=0;
   for(const item of candidates){
    if(!live()||rows.length>=10||attempts>=16)break;
    if(item.keys.some(k=>seen.has(k)))continue;
    attempts++;
    const cover=await importSuggestionCover(item.book.cover).catch(()=>'');
    if(!cover||!live())continue;
    item.keys.forEach(k=>seen.add(k));
    const {title,author,genre,series,volume,workKey,editionKey,isbn,published,publisher,language}=item.book;
    const record={title,author,cover};
    for(const [k,v] of Object.entries({genre,series,volume,workKey,editionKey,isbn,published,publisher,language}))
     if(v&&(typeof v==='string'||typeof v==='number'))record[k]=v;
    rows.push(record);
    // Paint a complete set once. A partial row would restart the visible glide.
   }
   if(!live())return null;
   const combined=uniqueSuggestions(rankSuggestions(profile,[...rows,...cached])).map(r=>r.book);
   if(rows.length||!cached.length)await deviceRecord(key,()=>({signature,at:Date.now(),rows:combined})).catch(()=>{});
   return combined;
  })().finally(()=>suggestionRequests.delete(requestKey));
  suggestionRequests.set(requestKey,job);
 }
 const rows=await suggestionRequests.get(requestKey);
 if(live()&&rows)paint(rows);
}
function recommendationScope(){
 const owner=cloudUser?.uid;
 return owner&&((freeMobile()?'free/':'account/')+owner+'/'+preferredBookLanguage(settings));
}
function populateRecommendations(el){
 const scope=recommendationScope(),shelf=el.querySelector('.dash-shelf');
 el.dataset.suggestionLanguage=preferredBookLanguage(settings);
 const live=()=>scope===recommendationScope()&&homeRowSelection(settings).some(x=>x.kind==='recommended');
 const profile=recommendationProfile(books);
 function draw(rows,prune=false){
  if(!live()||!el.isConnected)return;
  // A cached row stays mounted while its replacement is saved for next time.
  if(shelf._ttcSuggestionsShown&&!prune)return;
  // A reader's explicit list action updates just this row, including its glide
  // copies. Preserve the rest of Home and leave background refreshes deferred.
  const refresh=()=>draw(rows,true);
  const items=uniqueSuggestions(rankSuggestions(recommendationProfile(books),rows));
  el.hidden=!items.length;
  shelf._ttcStopGlide?.();shelf.replaceChildren();
  if(!items.length)return;
  shelf.innerHTML=items.map(({book:b})=>'<button type="button" class="dash-book" aria-label="'+esc(b.title+' by '+b.author)+'">'+cover(b,true)+'<span class="slider-caption" title="'+esc(b.title)+'">'+esc(b.title)+'</span></button>').join('');
  shelf._ttcSuggestionsShown=true;
  shelf.querySelectorAll('button').forEach((btn,i)=>btn.onclick=()=>openSuggestion(items[i],scope,refresh));
  el.querySelector('[data-row-view]').onclick=()=>{
   if(!live())return;
   const current=uniqueSuggestions(rankSuggestions(recommendationProfile(books),rows));
   if(!current.length)return refresh();
   const box=orgShell('Recommended for You','<div class="suggestion-list">'+current.map(({book:b})=>'<button class="book row">'+cover(b)+'<span><strong>'+esc(b.title)+'</strong><br>'+esc(b.author)+'</span></button>').join('')+'</div>');
   box.querySelectorAll('.suggestion-list button').forEach((b,i)=>b.onclick=()=>openSuggestion(current[i],scope,refresh));
  };
  requestAnimationFrame(()=>{if(live()&&el.isConnected&&!el.hidden){fitSliderCaptions(shelf);if(!shelf._ttcStopGlide)startHomeGlide(shelf)}});
 }
 if(!scope||!profile){draw([]);return}
 refreshSuggestions(scope,profile,live,draw).catch(()=>{});
}
function openSuggestion(item,scope,refresh){
 const book=item.book;
 const current=()=>scope===recommendationScope()&&rankSuggestions(recommendationProfile(books),[book])[0];
 const unavailable=()=>{closeModal();refresh();toast('This recommendation is no longer available.')};
 const match=current();
 if(!match)return unavailable();
 const box=orgShell('Recommended for You','<div class="suggestion-detail">'+cover(book,true)+'<h3>'+esc(book.title)+'</h3><p>'+esc(book.author)+'</p><p>'+esc(match.reason)+'</p>'+
  '<div class="suggestion-actions"><button type="button" data-wish data-confirm-action>Add To Wishlist</button>'+
  '<button type="button" data-tbr data-confirm-action>Add To TBR</button>'+
  '<button type="button" data-both data-confirm-action>Add To Both</button></div></div>');
 const actions=box.querySelector('.suggestion-actions');
 async function add(wishlist,tbr){
  if(cloudBusy||readOnlyArchive())return toast('Library unavailable. Try again shortly.');
  const latest=current();
  if(!latest)return unavailable();
  const existing=latest.existing;
  if(!existing&&freeMobile()&&books.length>=freeMobileLimits.books)return alert(freeBookLimitMessage);
  for(const button of actions.children)button.disabled=true;
  const previous=books;
  // Keep notes, progress and identifiers on an existing unowned library entry.
  const staged=existing?books.map(b=>b===existing?{...b,wishlist,tbr}:b):
   [...books,{...book,id:uid(),added:new Date().toISOString(),status:'Not started',readings:[],rating:0,owned:false,wishlist,tbr,bookClub:false,borrowed:false}];
  books=staged;
  if(!await commit({refreshView:false})){
   if(books===staged)books=previous;
   for(const button of actions.children)button.disabled=false;
   return;
  }
  if(scope!==recommendationScope())return;
  if(actions.isConnected&&box.open)closeModal();
  refresh();
  toast('Added to '+(wishlist&&tbr?'Wishlist and TBR':wishlist?'Wishlist':'TBR'),'success');
 }
 actions.querySelector('[data-wish]').onclick=()=>add(true,false);
 actions.querySelector('[data-tbr]').onclick=()=>add(false,true);
 actions.querySelector('[data-both]').onclick=()=>add(true,true);
}
function populateHomeShelves(){
 const owner=cloudUser?.uid,sections=[...document.querySelectorAll('[data-home-row]')],config=homeRowSelection(settings);const alive=el=>el.isConnected&&cloudUser?.uid===owner;
 function show(el,row,rows,name=''){
  if(!alive(el))return;
  const shelf=el.querySelector('.dash-shelf'),items=rowBooks(row.kind,rows).slice(0,20);
  // Keep the configured position in the DOM, including during shared list refreshes.
  el.hidden=!items.length;
  if(el.hidden){
   shelf._ttcStopGlide?.();delete shelf._ttcMarkup;shelf.replaceChildren();return;
  }
  el.querySelector('h2').textContent=(name?name+' · ':'')+homeRowLabels[row.kind];
  const allowProgress=row.source==='own'&&readingEligible(owner);
  const markup=items.map(b=>sliderBookMarkup(b,settings.bookSliderDisplay,allowProgress,row.source==='own')).join('');
  if(shelf._ttcMarkup===markup)return;
  shelf._ttcMarkup=markup;shelf._ttcStopGlide?.();shelf.innerHTML=markup;
  shelf.querySelectorAll('button').forEach(btn=>btn.onclick=()=>{
   if(row.source!=='own')return openHomeRow(row);
   const id=btn.dataset.homeBook;
   if(!books.some(b=>b.id===id))return toast('This book is no longer in your library.');
   return editBook(id);
  });
  requestAnimationFrame(()=>{
   if(!alive(el)||el.hidden||shelf._ttcMarkup!==markup)return;
   fitSliderCaptions(shelf);
   if(typeof startHomeGlide==='function'&&!shelf._ttcStopGlide)startHomeGlide(shelf);
   if(row.source==='own'&&typeof showHomeThumbs==='function')showHomeThumbs(shelf);
  });
 }
 for(let i=0;i<sections.length;i++){const el=sections[i],row=config[Number(el.dataset?.homeRow??i)];if(row.kind==='recommended')populateRecommendations(el);else if(row.source==='own')show(el,row,books);else el.querySelector('[data-row-view]').disabled=true}
 const shared=sections.map((el,i)=>({el,row:config[Number(el.dataset?.homeRow??i)]})).filter(x=>x.row.source!=='own');if(!shared.length)return;
 for(const {el} of shared)el.dataset.ttcSharedShelf='';
 const cache=owner?startConnectedCache():null;
 const draw=()=>{
  if(!sections.some(alive))return false;
  for(const {el,row} of shared){
   if(!alive(el))continue;
   const data=cache?.getHome(row);
   if(data){
    // Fill the initial placeholder once. Renewals update the cache alone.
    if(el._ttcSharedReady)continue;
    show(el,row,data.books,data.libraryName);el._ttcSharedReady=true;
    el.querySelector('[data-row-view]').disabled=false;
   }else{
    // Never pin a shared shelf after a lost grant or an offline transition.
    const shelf=el.querySelector('.dash-shelf');
    el._ttcSharedReady=false;shelf._ttcStopGlide?.();delete shelf._ttcMarkup;
    shelf.replaceChildren();el.hidden=true;el.querySelector('[data-row-view]').disabled=true;
   }
  }
  return true;
 };
 draw();if(cache){watchConnectedCache(draw);cache.refresh()}
}
function homeCustomizationPanel(){
 const owner=cloudUser?.uid,d=document.createElement('div');d.className='card';d.innerHTML='<h3>Customize Home</h3><p>Choose the tiles and horizontal book rows that appear on Home. Your choices sync across devices.</p><h4>Home Page Tiles</h4><div data-tile-settings></div><button type="button" class="secondary" data-reset-tiles>Restore Default Tiles</button><h4>Home Page Book Sliders</h4><div data-row-settings></div><button type="button" class="secondary" data-reset-rows>Restore Default Sliders</button><p><button type="button" data-save-home data-confirm-action>Save Home Layout</button></p>';$('#app').append(d);
 let tiles=homeTileSelection(settings),rows=homeRowSelection(settings),connections=[];
 const tileArea=d.querySelector('[data-tile-settings]'),rowArea=d.querySelector('[data-row-settings]');
 const order=(list,index,delta)=>{const j=index+delta;if(j>=0&&j<list.length)[list[index],list[j]]=[list[j],list[index]]};
 const arrows=(i,n)=>'<button type="button" class="secondary" data-up aria-label="Move up" '+(!i?'disabled':'')+'>↑</button><button type="button" class="secondary" data-down aria-label="Move down" '+(i===n-1?'disabled':'')+'>↓</button>';
 const tileDraw=()=>{tileArea.innerHTML=tiles.map((k,i)=>'<div class="home-option"><label class="check"><input type="checkbox" checked data-tile="'+k+'">'+esc(homeTileLabels[k])+'</label>'+arrows(i,tiles.length)+'</div>').join('')+Object.keys(homeTileLabels).filter(k=>!tiles.includes(k)).map(k=>'<label class="check"><input type="checkbox" data-tile="'+k+'">'+esc(homeTileLabels[k])+'</label>').join('');tileArea.querySelectorAll('[data-tile]').forEach(e=>e.onchange=()=>{tiles=e.checked?[...tiles,e.dataset.tile]:tiles.filter(k=>k!==e.dataset.tile);tileDraw()});tileArea.querySelectorAll('.home-option').forEach((el,i)=>{el.querySelector('[data-up]').onclick=()=>{order(tiles,i,-1);tileDraw()};el.querySelector('[data-down]').onclick=()=>{order(tiles,i,1);tileDraw()}})};
 const label=row=>row.source==='own'?'My Library':connections.find(c=>c.id===row.source)?.libraryName||'Unavailable connected library';
 const rowDraw=()=>{rowArea.innerHTML=rows.map((row,i)=>'<div class="home-option"><label class="check"><input type="checkbox" checked data-remove-row="'+i+'">'+esc(label(row)+' · '+homeRowLabels[row.kind])+'</label>'+arrows(i,rows.length)+'</div>').join('')+'<label>Library source</label><select data-source><option value="own">My Library</option>'+connections.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.libraryName)+'</option>').join('')+'</select><label>Book row</label><select data-kind></select><button type="button" data-add-row>Add Book Row</button>';
 rowArea.querySelectorAll('.home-option').forEach((el,i)=>{el.querySelector('[data-remove-row]').onchange=()=>{rows.splice(i,1);rowDraw()};el.querySelector('[data-up]').onclick=()=>{order(rows,i,-1);rowDraw()};el.querySelector('[data-down]').onclick=()=>{order(rows,i,1);rowDraw()}});const source=rowArea.querySelector('[data-source]'),kind=rowArea.querySelector('[data-kind]'),add=rowArea.querySelector('[data-add-row]');
 const choices=()=>{const c=connections.find(x=>x.id===source.value);kind.innerHTML=Object.keys(homeRowLabels).filter(k=>(source.value==='own'||c?.collections.includes(sharedRowScope(k)))&&!rows.some(x=>x.source===source.value&&x.kind===k)).map(k=>'<option value="'+k+'">'+esc(homeRowLabels[k])+'</option>').join('');add.disabled=!kind.value};source.onchange=choices;choices();add.onclick=()=>{if(kind.value){rows.push({source:source.value,kind:kind.value});rowDraw()}}};
 tileDraw();rowDraw();d.querySelector('[data-reset-tiles]').onclick=()=>{tiles=defaultHomeTiles.slice();tileDraw()};d.querySelector('[data-reset-rows]').onclick=()=>{rows=homeRowSelection({});rowDraw()};
 d.querySelector('[data-save-home]').onclick=async()=>{if(!owner||cloudUser?.uid!==owner)return;const old=clone(settings);settings.homeTiles=tiles.slice();settings.homeRows=clone(rows);settings.hideRecommendations=!rows.some(r=>r.kind==='recommended');if(await commit())toast('Home layout saved','success');else settings=old};
 if(owner)connectionCall({action:'list'},owner).then(data=>{if(d.isConnected&&cloudUser?.uid===owner){connections=data.connections.filter(c=>c.direction==='incoming'&&c.status==='accepted');rowDraw()}}).catch(()=>{});
}

function goalStats(n,g,year=null){if(!(g>0))return '';const percent=Math.floor(100*n/g),remaining=Math.max(0,g-n),elapsed=year===yearNow?(Date.now()-new Date(year,0,1))/(new Date(year+1,0,1)-new Date(year,0,1)):year<yearNow?1:0,expected=Math.floor(g*Math.max(0,Math.min(1,elapsed)));const pace=year===null?'':year<yearNow?'Year Complete':year>yearNow?'Upcoming Year':n>=g?'Goal Achieved':n<expected?'Behind Pace':n===expected?'On Pace':'Ahead Of Pace';return '<div class="goal-stat-row"><span>'+percent+'% Complete</span>'+(year===null?'':'<span class="goal-pace '+(pace==='Behind Pace'?'pace-behind':pace==='On Pace'||pace==='Ahead Of Pace'||pace==='Goal Achieved'?'pace-positive':'')+'">'+pace+'</span>')+'<span>'+remaining.toLocaleString()+' Remaining</span></div>'}
function bindHomeOrder(root){
 const owner=cloudUser?.uid,grid=root.querySelector('[data-home-grid]');
 const types=['summary','homeTile','homeRow'],selectors=['[data-summary]','[data-home-tile]','[data-home-row]'];
 const list=i=>[...root.querySelectorAll(selectors[i])];
 const originalRows=homeRowSelection(settings);
 const groups=list(0),firstOther=root.querySelector('[data-home-grid],[data-home-row]');
 const preference=Array.isArray(settings.homeSummaryOrder)?settings.homeSummaryOrder:[];
 for(const key of new Set([...preference,'streak','physical','reading'])){
  const item=groups.find(el=>el.dataset.summary===key);if(item)root.insertBefore(item,firstOther);
 }
 // A single stream of direct children lets goals, tiles and sliders mix.
 const all=()=>[...root.querySelectorAll(selectors.join(','))];
 const visible=()=>all().filter(x=>!x.hidden);
 if(grid)grid.replaceWith(...list(1));
 root.classList.add('home-layout');
 const id=el=>{
  const row=originalRows[Number(el.dataset.homeRow)];
  return el.dataset.homeTile?'tile:'+el.dataset.homeTile:el.dataset.summary?'summary:'+el.dataset.summary:'row:'+row.source+':'+row.kind;
 };
 const nodes=new Map(all().map(el=>[id(el),el]));
 const snapshot=()=>all().map(el=>({key:id(el),column:Number(el.dataset.column)||0}));
 const baseline=snapshot(),history=[];
 function restore(entries){
  const left=new Map(nodes);
  for(const record of entries){
   const el=left.get(record?.key);if(!el)continue;
   el.dataset.column=el.dataset.homeTile&&[1,2,3].includes(record.column)?record.column:0;
   root.append(el);left.delete(record.key);
  }
  for(const el of left.values())root.append(el);
 }
 if(Array.isArray(settings.homeLayout))restore(settings.homeLayout);
 const originalLayout=JSON.stringify(snapshot());
 const valid=()=>root.isConnected&&owner&&cloudUser?.uid===owner&&readingEligible(owner);
 const order=i=>list(i).map(el=>el.dataset[types[i]]);
 const initial=types.map((_,i)=>order(i).join(','));
 let timer,drag,active,bar,saving=false,suppress=false;
 function pick(el){
  active?.classList.remove('order-selected');active=el;el.classList.add('order-selected');
  const items=visible();
  bar.querySelector('[data-back]').disabled=el===items[0];
  bar.querySelector('[data-next]').disabled=el===items.at(-1);
  bar.querySelector('[data-undo]').disabled=!history.length;
  bar.querySelector('[data-col]').hidden=!el.dataset.homeTile;
  bar.querySelector('[data-col]').textContent=Number(el.dataset.column)?'Col '+el.dataset.column:'Auto';
 }
 function record(){
  history.push(snapshot());if(history.length>50)history.shift();
 }
 function move(el,to){
  const items=visible(),from=items.indexOf(el);
  if(from<0||to<0||to>=items.length||to===from)return;
  record();
  if(el.dataset.homeTile)el.dataset.column=0;
  if(to<from)items[to].before(el);else items[to].after(el);
  pick(el);
 }
 function end(){
  clearTimeout(timer);
  const d=drag;drag=null;if(!d)return;
  window.removeEventListener('pointermove',pointerMove,true);
  window.removeEventListener('pointerup',pointerUp,true);
  window.removeEventListener('mouseup',mouseUp,true);
  window.removeEventListener('pointercancel',pointerCancel,true);
  window.removeEventListener('blur',end);
  document.removeEventListener('visibilitychange',hide);
  if(d.frame!=null)cancelAnimationFrame(d.frame);
  if(d.id!=null&&root.hasPointerCapture?.(d.id))root.releasePointerCapture(d.id);
  d.el.classList.remove('order-held');
  d.target?.classList.remove('drop-before','drop-after');
  if(d.slot){
   d.slot.remove();d.el.classList.remove('order-moving');
   for(const key of ['x','y','w','h'])d.el.style.removeProperty('--drag-'+key);
  }
 }
 function start(el){
  if(!valid()||saving)return;
  if(!bar){
   root.classList.add('home-ordering');
   bar=document.createElement('div');bar.className='home-order-bar';
   bar.innerHTML='<button type="button" data-undo aria-label="Undo">↶</button><button type="button" data-reset>Reset</button><button type="button" data-col aria-label="Change tile column">Auto</button><button type="button" data-back aria-label="Move earlier">↑</button><button type="button" data-next aria-label="Move later">↓</button><button type="button" class="secondary" data-cancel>Cancel</button><button type="button" data-confirm-action data-save>Save</button>';
   root.prepend(bar);
   bar.querySelector('[data-undo]').onclick=()=>{if(history.length){restore(history.pop());pick(active)}};
   bar.querySelector('[data-reset]').onclick=()=>{record();restore(baseline);pick(active)};
   bar.querySelector('[data-col]').onclick=()=>{record();active.dataset.column=((Number(active.dataset.column)||0)+1)%4;pick(active)};
   for(const [key,step] of [['back',-1],['next',1]])bar.querySelector('[data-'+key+']').onclick=()=>{
    move(active,visible().indexOf(active)+step);active.scrollIntoView({block:'nearest'});
   };
   bar.querySelector('[data-cancel]').onclick=()=>{if(!saving)home()};
   bar.querySelector('[data-save]').onclick=async()=>{
    if(!valid()||saving)return;
    if(cloudBusy)return toast('Sync in progress. Try again shortly.');
    const previous=settings,changed={};
    if(initial[0]!==order(0).join(','))changed.homeSummaryOrder=order(0);
    if(initial[1]!==order(1).join(','))changed.homeTiles=order(1);
    if(initial[2]!==order(2).join(','))changed.homeRows=order(2).map(n=>originalRows[Number(n)]);
    if(originalLayout!==JSON.stringify(snapshot()))changed.homeLayout=snapshot();
    if(!Object.keys(changed).length)return home();
    saving=true;bar.querySelectorAll('button').forEach(b=>b.disabled=true);
    settings={...previous,...changed};
    const staged=settings,ok=await commit({refreshView:false});
    if(!ok&&settings===staged&&cloudUser?.uid===owner)settings=previous;
    if(!valid())return;
    if(ok){home();toast('Home layout saved.');return}
    saving=false;bar.querySelectorAll('button').forEach(b=>b.disabled=false);pick(active);
   };
  }
  pick(el);
 }
 const itemAt=e=>e.target.closest(selectors.join(','));
 const shell=root.closest('#ios-scroll-shell,#android-scroll-shell');
 const scroll=shell||document.scrollingElement;
 const header=document.querySelector('body>header'),nav=document.getElementById('nav');
 function limits(){
  const frame=shell?.getBoundingClientRect(),footer=nav?.getBoundingClientRect();
  const top=Math.max(0,frame?.top||0,header?.getBoundingClientRect().bottom||0,bar.getBoundingClientRect().bottom);
  const bottom=Math.min(innerHeight,frame?.bottom??innerHeight,footer?.height?footer.top:innerHeight);
  return {top,bottom};
 }
 function lift(d){
  // Keep the real item under the finger and reserve its grid cell while scrolling.
  const {el}=d,box=el.getBoundingClientRect(),slot=document.createElement('div');
  slot.className='home-order-slot';slot.setAttribute('aria-hidden','true');
  slot.style.gridColumn=getComputedStyle(el).gridColumn;
  slot.style.height=box.height+'px';
  d.slot=slot;d.width=box.width;d.height=box.height;
  el.style.setProperty('--drag-w',box.width+'px');el.style.setProperty('--drag-h',box.height+'px');
  el.before(slot);el.classList.add('order-moving');
 }
 function aim(d,{top,bottom}){
  // In a gap or over a fixed control, aim at the nearest visible cell.
  const y=Math.max(top+1,Math.min(bottom-1,d.y));
  let best=Infinity,target=null;
  const items=visible();
  for(const item of items){
   const box=(item===d.el?d.slot:item).getBoundingClientRect();
   if(box.bottom<=top||box.top>=bottom||!box.height)continue;
   const dx=Math.max(box.left-d.x,0,d.x-box.right),dy=Math.max(box.top-y,0,y-box.bottom);
   const distance=dx*dx+dy*dy;
   if(distance<best){best=distance;target=item}
  }
  if(target===d.el)target=null;
  if(target===d.target)return;
  d.target?.classList.remove('drop-before','drop-after');
  d.target=target;
  if(target)target.classList.add(items.indexOf(target)<items.indexOf(d.el)?'drop-before':'drop-after');
 }
 function paint(d){
  const x=Math.max(0,Math.min(innerWidth-d.width,d.x-d.grabX));
  const y=Math.max(0,Math.min(innerHeight-d.height,d.y-d.grabY));
  d.el.style.setProperty('--drag-x',x+'px');d.el.style.setProperty('--drag-y',y+'px');
 }
 function follow(time){
  const d=drag;
  if(!d?.slot)return;
  if(!valid()||document.hidden)return end();
  const bounds=limits(),{top,bottom}=bounds;
  const zone=Math.min(76,(bottom-top)/4);
  const elapsed=Math.min(40,Math.max(0,time-d.lastTime));d.lastTime=time;
  if(zone>0){
   // Use elapsed time so a stationary finger also scrolls on 60 and 120 Hz screens.
   const pressure=Math.min(1,Math.max(0,1-Math.min(d.y-top,bottom-d.y)/zone));
   if(pressure){
    const speed=(d.y<(top+bottom)/2?-1:1)*(90+710*pressure*pressure);
    scroll.scrollTop+=speed*elapsed/1000;
   }
  }
  if(d.dirty||scroll.scrollTop!==d.lastScroll){
   d.dirty=false;d.lastScroll=scroll.scrollTop;
   paint(d);aim(d,bounds);
  }
  d.frame=requestAnimationFrame(follow);
 }
 function track(point){
  const d=drag;
  if(!d)return;
  d.x=point.clientX;d.y=point.clientY;d.dirty=true;
  if(d.slot)return;
  const delta=Math.hypot(d.x-d.startX,d.y-d.startY);
  if(!d.held){if(delta>9)end();return}
  if(delta<8)return;
  lift(d);d.lastTime=performance.now();follow(d.lastTime);
 }
 function drop(){
  const d=drag;if(!d)return;
  if(d.slot&&valid())aim(d,limits());
  const target=d.target;
  end();
  if(!target||!valid())return;
  move(d.el,visible().indexOf(target));
  // The item's height and the available space may differ at its destination.
  const box=d.el.getBoundingClientRect(),{top,bottom}=limits();
  if(box.top<top||box.height>bottom-top)scroll.scrollTop+=box.top-top;
  else if(box.bottom>bottom)scroll.scrollTop+=box.bottom-bottom;
 }
 function pointerMove(e){
  if(!drag||drag.id!==e.pointerId||drag.touchId!=null)return;
  if(e.pointerType==='mouse'&&!(e.buttons&1))return end();
  track(e);
 }
 function mouseUp(e){if(e.button===0&&drag&&drag.touchId==null)drop()}
 function pointerUp(e){if(drag?.id===e.pointerId&&drag.touchId==null)drop()}
 function pointerCancel(e){if(drag?.id===e.pointerId&&(!drag.held||drag.touchId==null))end()}
 function hide(){if(document.hidden)end()}
 function begin(el,point,id){
  if(!el||drag||saving||!valid())return;
  const box=el.getBoundingClientRect(),x=point.clientX,y=point.clientY;
  const d=drag={el,id,x,y,startX:x,startY:y,grabX:x-box.left,grabY:y-box.top,startScroll:scroll.scrollTop};
  suppress=false;
  window.addEventListener('pointermove',pointerMove,true);
  window.addEventListener('pointerup',pointerUp,true);
  if(point.pointerType==='mouse')window.addEventListener('mouseup',mouseUp,true);
  window.addEventListener('pointercancel',pointerCancel,true);
  window.addEventListener('blur',end);
  document.addEventListener('visibilitychange',hide);
  const hold=()=>{
   if(drag!==d)return;
   if(!valid()||saving||Math.abs(scroll.scrollTop-d.startScroll)>1)return end();
   start(el);suppress=true;d.held=true;
   el.classList.add('order-held');
   if(id!=null)try{root.setPointerCapture(id)}catch{}
  };
  // Editing persists across gestures. Permission to drag lasts for one hold.
  timer=setTimeout(hold,480);
 }
 root.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0)return;
  const el=itemAt(e);
  if(el&&bar&&e.pointerType==='mouse')e.preventDefault();
  begin(el,e,e.pointerId);
 });
 // A capture change alone is not a release. The window listeners continue
 // tracking the original pointer through transient WebView capture changes.
 root.addEventListener('pointerleave',e=>{if(drag?.id===e.pointerId&&!drag.held&&drag.touchId==null)end()});
 // Keep the original touch as the owner, even if a WebView cancels pointer
 // capture when the finger crosses the scroll shell. Normal swipes stay native.
 root.addEventListener('touchstart',e=>{
  if(e.touches.length!==1)return end();
  const touch=e.changedTouches[0];
  if(!drag)begin(itemAt(e),touch,null);
  if(drag&&drag.touchId==null)drag.touchId=touch.identifier;
 },{passive:true});
 function finger(e){return drag?.touchId!=null&&Array.from(e.changedTouches).find(t=>t.identifier===drag.touchId)}
 root.addEventListener('touchmove',e=>{
  const point=finger(e);if(!point)return;
  if(e.touches.length!==1||!e.cancelable)return end();
  if(drag.held)e.preventDefault();
  track(point);
 },{passive:false,capture:true});
 root.addEventListener('touchend',e=>{
  if(!finger(e))return;
  if(drag.held&&e.cancelable)e.preventDefault();
  drop();
 },{passive:false,capture:true});
 root.addEventListener('touchcancel',e=>{if(finger(e))end()},true);
 root.addEventListener('contextmenu',e=>{if(itemAt(e))e.preventDefault()});
 root.addEventListener('dragstart',e=>{if(itemAt(e))e.preventDefault()});
 root.addEventListener('click',e=>{
  const el=itemAt(e);if(!el||(!bar&&!suppress))return;
  e.preventDefault();e.stopImmediatePropagation();if(bar&&!saving)pick(el);
 },true);
 root.addEventListener('keydown',e=>{
  if(bar&&e.key==='Escape'&&!saving){end();home();return}
  const el=itemAt(e);if(el&&e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)&&valid()&&!saving){
   e.preventDefault();start(el);bar.querySelector(e.key==='ArrowUp'?'[data-back]':'[data-next]').click();el.focus();
  }
 });
}
function sharedGoalWidth(prefs){return prefs.physicalGoalWidth===50&&prefs.readingGoalWidth===50?50:100}
function home(){yearNow=new Date().getFullYear();const limited=typeof freeMobile==='function'&&freeMobile(),half=!limited&&sharedGoalWidth(settings)===50;const n=physical().length,c=completions(yearNow).length,g=goal(yearNow),target=settings.ownershipGoal,a=physical();$('#app').innerHTML='<div class="classic-dashboard">'+(limited?'':homeReadingStreak())+(!limited&&settings.physicalGoalEnabled!==false?'<section data-summary="physical" class="dash-goal dash-panel'+(half?' half-goal':'')+'"><div class="dash-emblem">'+dashIcon('physical')+'</div><div class="dash-content"><h2>Library Milestone</h2><div class="dash-number">'+n.toLocaleString()+' <span>/ '+target.toLocaleString()+'</span></div>'+bar(n,target,'goal')+goalStats(n,target)+'</div></section>':'')+(limited||settings.readingChallengeEnabled!==false?'<button data-summary="reading" class="dash-goal dash-panel dash-goal-button'+(half?' half-goal':'')+'" onclick="go(\'goals\')"><div class="dash-emblem">'+dashIcon('tbr')+'</div><div class="dash-content"><h2>Annual Reading Challenge</h2><div class="dash-number">'+(g?c+' <span>/ '+g+'</span></div>'+bar(c,g,'goal')+goalStats(c,g,limited||half?null:yearNow):'Set Your '+yearNow+' Reading Goal</div><small>'+c+' books completed this year</small>')+'</div></button>':'')+homeTileMarkup()+homeShelfMarkup()+'</div><div class="dash-actions home-page-actions"><button onclick="go(\'add\')">＋ Add Book</button>'+(limited?'':'<button onclick="openCustomizeHome()">⚙ Customize Home</button>')+'</div>';const grid=document.querySelector('[data-home-grid]');if(grid){layoutHomeTiles(grid);grid.querySelectorAll('[data-home-tile]').forEach(btn=>btn.onclick=()=>openHomeTile(btn.dataset.homeTile));if(typeof ResizeObserver!=='undefined'){let prior=grid.clientWidth;const observer=new ResizeObserver(()=>{if(!grid.isConnected){observer.disconnect();return}if(grid.clientWidth!==prior){prior=grid.clientWidth;layoutHomeTiles(grid)}});observer.observe(grid)}}const dashboard=document.querySelector('.classic-dashboard');
 if(dashboard)dashboard._ttcHomeView={owner:cloudUser?.uid,free:limited,pending:false};
 populateHomeShelves();if(!limited&&dashboard)bindHomeOrder(dashboard)}

async function saveOrganization(key,value){const old=clone(settings);settings[key]=clone(value);if(new TextEncoder().encode(JSON.stringify(settings)).length>850000){settings=old;alert('Your organization settings are too large.');return false}if(await commit({refreshView:false})){toast('Changes Saved Successfully','success');return true}settings=old;return false}
function orgShell(title,content){if(modal.open)closeModal();modal.innerHTML='<div class="row spread org-shell-heading"><h2>'+esc(title)+'</h2><button type="button" class="secondary" onclick="closeModal()">Close</button></div>'+content;modal.showModal();return modal}
function organizationBooks(rows,container){container.innerHTML=rows.length?'<div class="organization-books">'+rows.map(b=>'<button type="button" class="dash-book" data-org-book="'+esc(b.id)+'">'+cover(b,true)+'<span>'+esc(b.title)+'</span>'+compactReadingBadge(b)+'</button>').join('')+'</div>':'<p class="muted">No books here yet.</p>';container.querySelectorAll('[data-org-book]').forEach(btn=>btn.onclick=()=>{closeModal();editBook(btn.dataset.orgBook)})}

function shelfLayoutState(prefs=settings){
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
function shelfSpine(book){
 const seed=[...String(book.id||book.title||'')].reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0),colors=['#425c49','#5d415e','#3e5879','#8c523b','#716049','#38434b','#834b55','#4f6f70'];
 const h=96+seed%33,w=32+Math.min(27,Math.floor(Number(book.pages||180)/25));
 return '<span class="ttc-shelf-spine" style="--spine-color:'+colors[seed%colors.length]+';--spine-height:'+h+'px;--spine-width:'+w+'px"><strong>'+esc(book.title||'Untitled')+'</strong><small>'+esc(book.author||'')+'</small></span>';
}
function renderVirtualBookshelf(body){
 const limited=freeMobile();
 const owner=cloudUser?.uid,valid=()=>body.isConnected&&cloudUser?.uid===owner,viewOptions=['spines','covers','list'];let view=viewOptions.includes(settings.virtualShelfView)?settings.virtualShelfView:'spines',busy=false,query='',manage=false,selected=new Set();
 body.innerHTML='<div class="ttc-shelf-toolbar"><label>Bookshelf View<select data-shelf-view aria-label="Bookshelf View"><option value="spines">Spines</option><option value="covers">Book Covers</option><option value="list">Compact List</option></select></label><label>Find My Book<input type="search" data-shelf-find aria-label="Find My Book" placeholder="Title, Author Or ISBN" autocorrect="off" autocapitalize="off" spellcheck="false" autocomplete="off"></label><button type="button" class="secondary" data-shelf-manage>Manage Shelves</button></div><div data-shelf-find-results aria-live="polite"></div><div data-shelf-management hidden><form data-new-shelf><label>Shelf Name<input name="name" required maxlength="100"></label><div class="ttc-shelf-form-grid"><label>Room (Optional)<input name="room" maxlength="100"></label><label>Bookcase (Optional)<input name="bookcase" maxlength="100"></label><label>Capacity (Optional)<input name="capacity" type="number" min="1" max="10000" step="1"></label></div><button data-confirm-action>Add Shelf</button></form><div class="row"><select data-bulk-target aria-label="Move Selected Books To"></select><button type="button" data-bulk-move data-confirm-action disabled>Move Selected Books</button></div></div><div data-shelves></div>';
 const find=body.querySelector('[data-shelf-find]'),findResults=body.querySelector('[data-shelf-find-results]'),list=body.querySelector('[data-shelves]'),management=body.querySelector('[data-shelf-management]'),bulk=body.querySelector('[data-bulk-target]'),bulkMove=body.querySelector('[data-bulk-move]'),viewField=body.querySelector('[data-shelf-view]');viewField.value=view;
 const createShelf=body.querySelector('[data-new-shelf]');
 if(limited){
  bulk.parentElement.remove();
  createShelf.insertAdjacentHTML('afterend','<small class="muted" data-shelf-limit></small>');
  find.placeholder='Title Or Author';
 }
 // Keep dormant Premium locations on the records without presenting extra
 // virtual shelves in the Free bookshelf.
 const shelfName=b=>limited&&!shelfState().includes(b.shelf)?'':String(b.shelf||''),layoutFor=(name,layouts=shelfLayoutState())=>layouts.find(x=>x.name===name),rowsFor=name=>physical().filter(b=>shelfName(b)===name),choices=()=>'<option value="">Unassigned</option>'+shelfState().map(name=>'<option value="'+esc(name)+'">'+esc(name)+'</option>').join('');
 function syncBulk(){bulkMove.disabled=busy||!selected.size;bulkMove.textContent=selected.size?'Move '+selected.size+' Selected Book'+(selected.size===1?'':'s'):'Move Selected Books'}
 async function persist(nextBooks,patch){
  if(busy||!valid())return false;busy=true;syncBulk();const oldBooks=books,oldSettings=settings;const nextSettings={...settings,...patch};if(new TextEncoder().encode(JSON.stringify(nextSettings)).length>850000){busy=false;syncBulk();alert('Bookshelf settings exceed the storage limit.');return false}books=nextBooks;settings=nextSettings;
  const ok=await commit({refreshView:false});if(!ok&&cloudUser?.uid===owner){books=oldBooks;settings=oldSettings}busy=false;if(valid()){draw();if(ok)toast('Changes Saved Successfully','success')}return ok;
 }
 function capacityOkay(name,ids){const capacity=layoutFor(name)?.capacity||0;if(!name||!capacity)return true;const count=rowsFor(name).filter(b=>!ids.includes(b.id)).length+ids.length;return count<=capacity||confirm(name+' will exceed its capacity of '+capacity+' books. Move anyway?')}
 async function move(ids,target,before='',manual=false){
  if(limited&&ids.length>1)return alert('Moving multiple books at once requires Premium.');
  if(!valid()||busy||target&&!shelfState().includes(target))return;const chosen=physical().filter(b=>ids.includes(b.id));ids=chosen.map(b=>b.id);if(!ids.length||!capacityOkay(target,ids))return;
  if(before&&ids.includes(before))return;const layouts=shelfLayoutState().map(x=>({...x,order:x.order.filter(id=>!ids.includes(id))}));if(target){const prior=layoutFor(target),order=shelfOrderedBooks(rowsFor(target).filter(b=>!ids.includes(b.id)),prior).map(b=>b.id);let at=before?order.indexOf(before):-1;if(at<0)at=order.length;order.splice(at,0,...ids);const i=layouts.findIndex(x=>x.name===target),layout={name:target,capacity:prior?.capacity||0,ordered:manual||!!prior?.ordered,order};if(i<0)layouts.push(layout);else layouts[i]=layout}
  const next=books.map(b=>ids.includes(b.id)?{...b,shelf:target}:b);if(await persist(next,{virtualShelfLayouts:layouts})){selected.clear();draw()}
 }
 function drawFind(){
  query=find.value.trim().toLowerCase();findResults.replaceChildren();if(!query)return;const all=physical(),isbn=cleanISBN(query),matches=all.filter(b=>(!limited&&validISBN(isbn)&&normISBN(b.isbn||'')===normISBN(isbn))||[b.title,b.author,limited?'':b.isbn].join(' ').toLowerCase().includes(query)).slice(0,50);
  if(!matches.length){findResults.textContent='No Matching Owned Physical Books';return}
  for(const b of matches){const name=shelfName(b),layout=layoutFor(name),pos=layout?.ordered?(layout.order.indexOf(b.id)):-1,suggested=limited?'':shelfSuggestedLocation(b,all),entry=document.createElement('div');entry.className='ttc-shelf-find-row';entry.innerHTML='<div><strong>'+esc(b.title||'Untitled')+'</strong><small>'+esc(name||'Unassigned')+(pos>=0?' · Position '+(pos+1):'')+(suggested?' · Suggested Shelf: '+esc(suggested):'')+'</small>'+compactReadingBadge(b)+'</div><div class="row"><select aria-label="Shelf For '+esc(b.title)+'">'+choices()+'</select><button type="button" data-confirm-action>Move</button><button type="button" class="secondary" data-view>View</button></div>';const target=entry.querySelector('select');target.value=suggested||name;entry.querySelector('[data-confirm-action]').onclick=()=>move([b.id],target.value);entry.querySelector('[data-view]').onclick=()=>{closeModal();editBook(b.id)};findResults.append(entry)}
 }
 function draw(){
  if(!valid())return;const priorTarget=bulk.value;bulk.innerHTML=choices();if([...bulk.options].some(o=>o.value===priorTarget))bulk.value=priorTarget;syncBulk();management.hidden=!manage;body.querySelector('[data-shelf-manage]').textContent=manage?'Done Managing':'Manage Shelves';list.replaceChildren();
  if(limited){
   const atLimit=shelfState().length>=freeMobileLimits.virtualBookshelves;
   createShelf.hidden=atLimit;
   body.querySelector('[data-shelf-limit]').textContent=atLimit?freeShelfMessage:'Free includes one virtual bookshelf.';
  }
  const layouts=shelfLayoutState();for(const name of [...shelfState(),'']){const layout=layoutFor(name,layouts),rows=shelfOrderedBooks(rowsFor(name),layout),section=document.createElement('section');section.className='card ttc-virtual-shelf';section.innerHTML='<div class="row spread"><h3>'+esc(name||'Unassigned')+'</h3><small>'+rows.length+(layout?.capacity?' / '+layout.capacity:'')+' Books</small></div>'+(layout?.capacity?'<progress max="'+layout.capacity+'" value="'+Math.min(rows.length,layout.capacity)+'" aria-label="Shelf Capacity"></progress>':'')+(layout?.capacity&&rows.length>layout.capacity?'<small class="danger-text">Over Capacity</small>':'')+'<div class="ttc-shelf-books ttc-shelf-'+view+'"></div>';
   const holder=section.querySelector('.ttc-shelf-books');if(!rows.length)holder.innerHTML='<p class="muted">Empty Shelf</p>';
   for(let index=0;index<rows.length;index++){const b=rows[index],item=document.createElement('div');item.className='ttc-shelf-item';item.dataset.shelfBook=b.id;item.draggable=manage;const position=layout?.ordered?layout.order.indexOf(b.id):-1;item.innerHTML='<button type="button" class="ttc-shelf-book" aria-label="'+esc(b.title||'Untitled')+(position>=0?', Position '+(position+1):'')+'">'+(view==='spines'?shelfSpine(b):view==='covers'?cover(b,true)+'<span>'+esc(b.title||'Untitled')+'</span>':'<span><strong>'+esc(b.title||'Untitled')+'</strong><small>'+esc(b.author||'')+(position>=0?' · Position '+(position+1):'')+'</small></span>')+(view==='spines'?'':compactReadingBadge(b))+'</button>'+(manage?'<div class="ttc-shelf-item-actions"><label class="check"><input type="checkbox" aria-label="Select '+esc(b.title)+'" '+(selected.has(b.id)?'checked':'')+'></label>'+(name?'<button type="button" class="secondary" aria-label="Move Earlier" data-up '+(!index?'disabled':'')+'>←</button><button type="button" class="secondary" aria-label="Move Later" data-down '+(index===rows.length-1?'disabled':'')+'>→</button>':'')+'</div>':'');holder.append(item);item.querySelector('.ttc-shelf-book').onclick=()=>{closeModal();editBook(b.id)};
    if(manage&&limited){
     item.querySelector('label').remove();
     const destination=name?'':shelfState()[0];
     if(destination!==undefined){
      const assign=document.createElement('button');assign.type='button';assign.className='secondary';assign.dataset.moveOne='';
      assign.textContent=name?'Unassign':'Assign';
      assign.onclick=()=>move([b.id],destination);
      item.querySelector('.ttc-shelf-item-actions').prepend(assign);
     }
    }
    if(manage){if(!limited)item.querySelector('input').onchange=e=>{if(e.target.checked)selected.add(b.id);else selected.delete(b.id);syncBulk()};if(name){item.querySelector('[data-up]').onclick=()=>move([b.id],name,rows[index-1]?.id,true);item.querySelector('[data-down]').onclick=()=>move([b.id],name,rows[index+2]?.id,true)}item.ondragstart=e=>{e.dataTransfer.setData('text/plain',b.id);e.dataTransfer.effectAllowed='move'};item.ondragover=e=>e.preventDefault();item.ondrop=e=>{e.preventDefault();e.stopPropagation();move([e.dataTransfer.getData('text/plain')],name,b.id,true)}}
   }
   if(manage){section.ondragover=e=>e.preventDefault();section.ondrop=e=>{e.preventDefault();move([e.dataTransfer.getData('text/plain')],name,'',true)};if(name){const controls=document.createElement('details');controls.className='ttc-shelf-controls';controls.innerHTML='<summary>Manage Shelf</summary><label>Shelf Location<input data-rename maxlength="100" value="'+esc(name)+'"></label><label>Capacity<input data-capacity type="number" min="1" max="10000" step="1" value="'+(layout?.capacity||'')+'"></label><div class="row"><button type="button" data-save-shelf data-confirm-action>Save Shelf</button><button type="button" class="secondary" data-assign-shelf>Assign / Bulk Move</button><button type="button" class="danger" data-remove-shelf '+(rows.length?'disabled':'')+'>Remove Empty Shelf</button></div>';section.append(controls);
    if(limited)controls.querySelector('[data-assign-shelf]').remove();
    else controls.querySelector('[data-assign-shelf]').onclick=()=>{bulk.value=name;bulk.scrollIntoView({block:'nearest',behavior:'smooth'});bulk.focus({preventScroll:true})};
    controls.querySelector('[data-save-shelf]').onclick=()=>{const next=controls.querySelector('[data-rename]').value.trim(),raw=controls.querySelector('[data-capacity]').value,capacity=raw?Number(raw):0;if(!next||next.length>100||next!==name&&shelfState().includes(next)||!Number.isInteger(capacity)||capacity<0||capacity>10000)return alert('Enter a unique shelf location and valid capacity.');const metadata=shelfLayoutState().filter(x=>x.name!==name);metadata.push({name:next,capacity,ordered:!!layout?.ordered,order:layout?.order||[]});const names=shelfState().map(x=>x===name?next:x);persist(books.map(b=>shelfName(b)===name?{...b,shelf:next}:b),{virtualShelves:names,virtualShelfLayouts:metadata})};
    controls.querySelector('[data-remove-shelf]').onclick=()=>{if(rowsFor(name).length||!confirm('Remove this empty shelf?'))return;persist(books,{virtualShelves:shelfState().filter(x=>x!==name),virtualShelfLayouts:shelfLayoutState().filter(x=>x.name!==name)})};
   }}
   list.append(section);
  }drawFind();
 }
 body.querySelector('[data-shelf-manage]').onclick=()=>{manage=!manage;selected.clear();draw()};
 body.querySelector('[data-new-shelf]').onsubmit=e=>{e.preventDefault();if(busy)return;if(limited&&shelfState().length>=freeMobileLimits.virtualBookshelves)return alert(freeShelfMessage);const f=e.target.elements,name=[f.room.value.trim(),f.bookcase.value.trim(),f.name.value.trim()].filter(Boolean).join(' / '),capacity=f.capacity.value?Number(f.capacity.value):0;if(!f.name.value.trim()||name.length>100||shelfState().includes(name)||shelfState().length>=250||!Number.isInteger(capacity)||capacity<0||capacity>10000)return alert('Enter a unique shelf location and valid capacity.');persist(books,{virtualShelves:[...shelfState(),name],virtualShelfLayouts:[...shelfLayoutState(),{name,capacity,order:[]}]}).then(ok=>{if(ok)e.target.reset()})};
 bulkMove.onclick=()=>move([...selected],bulk.value);
 viewField.onchange=async()=>{const old=view;view=viewField.value;draw();if(!await persist(books,{virtualShelfView:view})){view=old;viewField.value=old;draw()}};
 find.oninput=drawFind;if(!limited)attachISBNScanIcon(find,drawFind);draw();
}
function openOrganization(kind='shelves',filter=''){
 if(readOnlyArchive())return;
 if(freeMobile()&&!['shelves','collections'].includes(kind))return alert('Series checklists and boxed sets require Premium.');
 const title=kind==='shelves'?'Virtual Bookshelf':kind==='collections'?'Custom Collections':'Series & Boxed Sets',d=orgShell(title,'<div class="row organization-tabs"><button type="button" class="secondary" data-org-kind="shelves">Bookshelf</button><button type="button" class="secondary" data-org-kind="collections">Collections</button><button type="button" class="secondary" data-org-kind="series">Series & Sets</button></div><div data-org-body></div>'),body=d.querySelector('[data-org-body]');d.querySelectorAll('[data-org-kind]').forEach(btn=>btn.onclick=()=>openOrganization(btn.dataset.orgKind));
 if(freeMobile())d.querySelector('[data-org-kind="series"]').remove();
 if(kind==='shelves'){renderVirtualBookshelf(body);return}
 if(kind==='collections'){body.innerHTML='<p>Group books without duplicating them in your library totals.</p><form data-new-collection><label>Collection name</label><input name="name" required maxlength="100"><button data-confirm-action>Create Collection</button></form><div data-collections></div>';const create=body.querySelector('[data-new-collection]');
 if(freeMobile()&&collectionState().length>=freeMobileLimits.customCollections){
  create.hidden=true;body.querySelector('p').textContent=freeCollectionMessage;
 }
 create.onsubmit=async e=>{e.preventDefault();const name=e.target.elements.name.value.trim(),rows=collectionState();
 if(freeMobile()&&rows.length>=freeMobileLimits.customCollections)return alert(freeCollectionMessage);
 if(!name||rows.some(c=>c.name.toLowerCase()===name.toLowerCase()))return alert('Enter a unique name.');if(rows.length>=250)return alert('Collection limit reached.');if(await saveOrganization('customCollections',[...rows,{id:uid(),name,bookIds:[]}]))openOrganization('collections')};for(const c of collectionState()){const section=document.createElement('section');section.className='card';section.innerHTML='<div class="row spread"><h3>'+esc(c.name)+'</h3><small>'+books.filter(b=>c.bookIds.includes(b.id)).length+' books</small></div><div class="row"><button class="secondary" data-assign>Manage Books</button><button class="secondary" data-delete data-destructive-action>Remove Collection</button></div><div data-books></div>';body.querySelector('[data-collections]').append(section);organizationBooks(books.filter(b=>c.bookIds.includes(b.id)),section.querySelector('[data-books]'));section.querySelector('[data-assign]').onclick=()=>organizationAssign('collection',c.id);
 const rename=document.createElement('button');rename.type='button';rename.className='secondary';rename.textContent='Rename';
 section.querySelector('[data-delete]').before(rename);
 rename.onclick=()=>{
  const edit=orgShell('Rename Collection','<form data-rename-collection><label>Collection Name<input name="name" maxlength="100" required value="'+esc(c.name)+'"></label><button data-confirm-action>Save</button></form>');
  edit.querySelector('form').onsubmit=async event=>{
   event.preventDefault();const name=event.target.elements.name.value.trim(),all=collectionState();
   if(!name||all.some(row=>row.id!==c.id&&row.name.toLowerCase()===name.toLowerCase()))return alert('Enter a unique name.');
   if(await saveOrganization('customCollections',all.map(row=>row.id===c.id?{...row,name}:row)))openOrganization('collections');
  };
 };
 section.querySelector('[data-delete]').onclick=async()=>{if(confirm('Remove this collection? Your books will not be deleted.')&&await saveOrganization('customCollections',collectionState().filter(x=>x.id!==c.id)))openOrganization('collections')}}return}
 body.innerHTML='<p>Track books in a series or boxed set. Sets are not counted as owned books; only individual owned copies count.</p><button data-new-set>New Series or Boxed Set</button><label>Existing Series / Boxed Set</label><select data-existing-set><option value="">Select a checklist or existing book series</option></select><div data-set-list></div>';body.querySelector('[data-new-set]').onclick=()=>editSeriesSet();const list=body.querySelector('[data-set-list]'),existingSelect=body.querySelector('[data-existing-set]');const known=seriesState();for(const s of known){const opt=document.createElement('option');opt.value='id:'+s.id;opt.textContent=s.name+' · '+(setKind(s)==='box'?'Boxed Set':'Series');existingSelect.append(opt)}for(const kind of ['series','box'])for(const name of setNames(kind).filter(n=>!known.some(s=>setKind(s)===kind&&s.name===n))){const opt=document.createElement('option');opt.value=kind+':'+name;opt.textContent=name+' · From Book Records';existingSelect.append(opt)}existingSelect.onchange=()=>{const v=existingSelect.value;if(v.startsWith('id:'))editSeriesSet(v.slice(3));else if(v.startsWith('series:'))editSeriesSet('',{title:v.slice(7),kind:'series'});else if(v.startsWith('box:'))editSeriesSet('',{title:v.slice(4),kind:'box'})};const sets=seriesState().filter(s=>filter==='completeSets'?setProgress(s).complete:filter==='partialSets'||filter==='missingSetBooks'?!setProgress(s).complete:true);for(const set of sets){const p=setProgress(set),d=document.createElement('section');d.className='card';d.innerHTML='<h3>'+esc(set.name)+'</h3><p>'+p.held+' of '+p.total+' owned'+(set.contentsConfirmed?'':' · Contents not yet confirmed')+'</p>'+bar(p.held,p.total)+'<small>'+esc(set.members.filter(m=>!books.some(b=>b.id===m.bookId&&b.owned&&!b.borrowed)).map(m=>m.title).join(' · ')||'No known missing books')+'</small><p><button data-edit>Edit Checklist</button></p>';list.append(d);d.querySelector('[data-edit]').onclick=()=>editSeriesSet(set.id)}
}
function organizationAssign(kind,id){
 if(freeMobile()&&kind==='shelf')return alert('Moving multiple books at once requires Premium.');
 const c=kind==='collection'?collectionState().find(c=>c.id===id):null,source=kind==='shelf'?physical():books;if(kind==='collection'&&!c)return;const original=new Set(kind==='shelf'?source.filter(b=>b.shelf===id).map(b=>b.id):c.bookIds),selected=new Set(original);
 const d=orgShell(kind==='shelf'?'Assign books to '+id:'Manage '+c.name,'<input type="search" data-org-search placeholder="Search title, author or ISBN"><div data-org-choices></div><div class="editor-action-bar row" data-edit-actions><button type="button" data-save data-confirm-action>Save Selection</button><button type="button" class="secondary" data-back>Cancel</button></div>'),out=d.querySelector('[data-org-choices]'),search=d.querySelector('[data-org-search]');
 if(freeMobile())search.placeholder='Search title or author';
 const draw=()=>{const q=search.value.toLowerCase(),items=source.filter(b=>[b.title,b.author,freeMobile()?'':b.isbn].join(' ').toLowerCase().includes(q)).slice(0,150);out.innerHTML=items.map(b=>'<label class="check"><input type="checkbox" data-assign-id="'+esc(b.id)+'" '+(selected.has(b.id)?'checked':'')+'> '+esc(b.title)+(b.author?' · '+esc(b.author):'')+'</label>').join('')+'<p class="muted">'+selected.size+' selected · search to find more books</p>';out.querySelectorAll('[data-assign-id]').forEach(el=>el.onchange=()=>{if(el.checked)selected.add(el.dataset.assignId);else selected.delete(el.dataset.assignId);out.lastElementChild.textContent=selected.size+' selected · search to find more books'})};draw();search.oninput=draw;
 const cancelAssign=()=>{const close=()=>openOrganization(kind==='shelf'?'shelves':'collections');if(original.size===selected.size&&[...original].every(id=>selected.has(id)))return close();showUnsavedChangesDialog(()=>d.querySelector('[data-save]').click(),close)};d.querySelector('[data-back]').onclick=cancelAssign;d.querySelector('.row.spread button').onclick=cancelAssign;d.oncancel=e=>{e.preventDefault();cancelAssign()};d.querySelector('[data-save]').onclick=async()=>{if(kind==='collection'){if(await saveOrganization('customCollections',collectionState().map(x=>x.id===id?{...x,bookIds:[...selected]}:x)))openOrganization('collections');return}const old=books;books=books.map(b=>selected.has(b.id)?{...b,shelf:id}:original.has(b.id)?{...b,shelf:''}:b);if(await commit({refreshView:false})){openOrganization('shelves');toast('Changes Saved Successfully','success')}else books=old}
}
function setKind(s){return s.kind==='box'||s.kind!=='series'&&s.isbn?'box':'series'}
function linkedSets(bookId,kind){if(typeof bookId!=='string'||!bookId.trim())return [];return seriesState().filter(s=>(!kind||setKind(s)===kind)&&s.members.some(m=>m.bookId===bookId))}
function setNames(kind){return [...new Set([...seriesState().filter(s=>setKind(s)===kind).map(s=>s.name),...books.map(b=>kind==='series'?b.series:b.boxedSet).filter(v=>typeof v==='string'&&v.trim())])].sort((a,b)=>a.localeCompare(b))}
function setNameOptions(kind){return setNames(kind).map(name=>'<option value="'+esc(name)+'"></option>').join('')}
function memberForBook(b){return {id:uid(),bookId:b.id,title:b.title||'',author:b.author||'',isbn:validISBN(cleanISBN(b.isbn||''))?normISBN(b.isbn):'',volume:b.volume||''}}
function syncBookSetDraft(next,previous){
 const all=clone(seriesState());let changed=false;
 for(const [kind,key] of [['series','series'],['box','boxedSet']]){
  const existing=all.filter(s=>setKind(s)===kind&&s.members.some(m=>m.bookId===next.id)),primary=existing[0],desired=String(next[key]||'').trim();
  next[key]=desired;
  if(primary&&desired===primary.name)continue;
  if(!primary&&!desired)continue;
  let target=null;
  if(desired){
   const matching=all.filter(s=>setKind(s)===kind&&s.name.trim().toLowerCase()===desired.toLowerCase());
   if(matching.length>1){const choice=Number(prompt('Choose the matching '+(kind==='box'?'boxed set':'series')+':\n'+matching.map((s,i)=>(i+1)+'. '+s.name+' ('+(s.isbn||s.members.map(m=>m.author).filter(Boolean)[0]||s.id.slice(0,8))+')').join('\n')));target=matching[choice-1];if(!target)throw Error('Choose an existing checklist before saving.')}
   else target=matching[0]||null;
   if(target&&!target.members.some(m=>m.bookId===next.id)&&target.members.some(m=>m.author&&next.author&&m.author.toLowerCase()!==next.author.toLowerCase())&&!confirm('This checklist contains books by other authors. Link this book to '+target.name+'?'))throw Error('Choose a different checklist before saving.');
   if(!target){target={id:uid(),kind,name:desired,isbn:'',members:[],contentsConfirmed:false};all.push(target);changed=true}
  }
  if(primary&&primary!==target){primary.members=primary.members.map(m=>{if(m.bookId!==next.id)return m;const unlinked={...m};delete unlinked.bookId;return unlinked});changed=true}
  if(target){if(!target.members.some(m=>m.bookId===next.id)){const candidates=target.members.filter(m=>!m.bookId&&seriesMatches(m,[next]).length);if(candidates.length===1)candidates[0].bookId=next.id;else{if(target.members.length>=200)throw Error('Maximum 200 member books per checklist.');target.members.push(memberForBook(next));target.contentsConfirmed=false}changed=true}next[key]=target.name}
 }
 return changed?all:null;
}
function seriesMatches(m,rows=books){const isbn=cleanISBN(m.isbn||'');return rows.filter(b=>validISBN(isbn)?normISBN(b.isbn||'')===normISBN(isbn):String(b.title||'').trim().toLowerCase()===String(m.title||'').trim().toLowerCase()&&(!m.author||String(b.author||'').trim().toLowerCase()===String(m.author).trim().toLowerCase()))}
function editSeriesSet(id='',seed={}){
 if(freeMobile())return alert('Series checklists and boxed sets require Premium.');
 const prior=seriesState().find(s=>s.id===id||seed.isbn&&s.isbn===seed.isbn),draft=clone(prior||{id:uid(),kind:seed.kind||(seed.isbn?'box':'series'),name:seed.title||'',isbn:seed.isbn||'',contentsConfirmed:false,members:[]});
 const d=orgShell('Series / Boxed Set','<form data-series-form><label>Type</label><select name="kind"><option value="series" '+(setKind(draft)==='series'?'selected':'')+'>Series</option><option value="box" '+(setKind(draft)==='box'?'selected':'')+'>Boxed Set</option></select><label>Series or collection name</label><input name="name" list="series-checklist-names" required maxlength="150" value="'+esc(draft.name)+'"><datalist id="series-checklist-names">'+setNameOptions(setKind(draft))+'</datalist><button type="button" class="secondary" data-link-known data-confirm-action>Link Matching Library Books</button><label>Boxed-set ISBN (optional)</label><div class="isbn-scan-row"><input name="isbn" value="'+esc(draft.isbn||'')+'" inputmode="text"><button type="button" class="secondary" data-scan-set>Scan ISBN</button></div><p class="muted set-isbn-helper">(A boxed-set ISBN is separate from the ISBNs of its members.)</p><label class="check"><input name="confirmed" type="checkbox" '+(draft.contentsConfirmed?'checked':'')+'> I have confirmed the complete list of member books</label><div data-member-list></div><button type="button" class="secondary" data-add-member>Add Member Book</button><div class="editor-action-bar row" data-edit-actions><button type="submit" data-confirm-action>Save Checklist</button><button type="button" class="secondary" data-series-cancel>Cancel</button><button type="button" class="danger" data-delete-set>Delete Set</button></div></form>');
 const form=d.querySelector('form'),list=form.querySelector('[data-member-list]');const bookSnapshot=clone(books);let draftBooks=books.slice();form.elements.kind.onchange=()=>{d.querySelector('#series-checklist-names').innerHTML=setNameOptions(form.elements.kind.value)};form.querySelector('[data-link-known]').onclick=()=>{const kind=form.elements.kind.value,key=kind==='box'?'boxedSet':'series',name=form.elements.name.value.trim().toLowerCase(),matches=draftBooks.filter(b=>name&&String(b[key]||'').trim().toLowerCase()===name&&!draft.members.some(m=>m.bookId===b.id));if(!matches.length)return alert('No additional matching books in your library.');if(!confirm('Link '+matches.length+' matching book(s)? Review the author and titles before saving.'))return;for(const b of matches){const possible=draft.members.filter(m=>!m.bookId&&seriesMatches(m,[b]).length);if(possible.length===1)possible[0].bookId=b.id;else if(draft.members.length<200){draft.members.push(memberForBook(b));draft.contentsConfirmed=false}}draw();form.elements.confirmed.checked=draft.contentsConfirmed};form.querySelector('[data-scan-set]').onclick=()=>scanIntoIsbn(form.elements.isbn);
 const draw=()=>{list.replaceChildren();draft.members.forEach((m,i)=>{const linked=draftBooks.find(b=>b.id===m.bookId),block=document.createElement('section');block.className='card';block.innerHTML='<div class="row spread"><strong>Book '+(i+1)+'</strong><button type="button" class="secondary" data-remove-member data-destructive-action>Remove</button></div><label>Title</label><input required data-member-title value="'+esc(m.title||'')+'"><label>Author</label><input data-member-author value="'+esc(m.author||'')+'"><label>Individual ISBN</label><div class="isbn-scan-row"><input data-member-isbn value="'+esc(m.isbn||'')+'"><button type="button" class="secondary" data-scan-member>Scan ISBN</button></div><p data-link-status>'+esc(linked?(linked.owned&&!linked.borrowed?'Owned · ':'Linked · ')+linked.title:'Missing / not linked')+'</p><div class="row"><button type="button" class="secondary" data-link>Match My Library</button><button type="button" class="secondary" data-own data-confirm-action>Mark Owned</button><button type="button" class="secondary" data-wish data-confirm-action>Add to Wishlist</button></div>';list.append(block);
 for(const [key,sel] of [['title','title'],['author','author'],['isbn','isbn']])block.querySelector('[data-member-'+sel+']').oninput=e=>{if(m[key]!==e.target.value&&m.bookId){delete m.bookId;block.querySelector('[data-link-status]').textContent='Details changed · verify match again'}m[key]=e.target.value};
 block.querySelector('[data-scan-member]').onclick=()=>scanIntoIsbn(block.querySelector('[data-member-isbn]'));
 block.querySelector('[data-remove-member]').onclick=()=>{if(confirm('Remove this member from the checklist? The library book will not be deleted.')){draft.members.splice(i,1);draw()}};
 const choose=()=>{if(!m.title.trim())return null;const matches=seriesMatches(m,draftBooks).filter(b=>!draft.members.some(other=>other!==m&&other.bookId===b.id));if(!matches.length)return null;if(matches.length===1)return confirm('Link existing book: '+matches[0].title+'?')?matches[0]:null;const n=Number(prompt(matches.map((b,j)=>(j+1)+'. '+b.title+' · '+(b.isbn||b.format||'')+(b.owned?' · Owned':'')).join('\n')+'\nEnter the number to link:'));return matches[n-1]||null};
 block.querySelector('[data-link]').onclick=()=>{const b=choose();if(b){m.bookId=b.id;draw()}else alert('No book linked. Check the title, author and ISBN.')};
 const ensure=kind=>{if(!m.title.trim())return alert('Enter the member title first.');let b=draftBooks.find(b=>b.id===m.bookId);if(!b&&seriesMatches(m,draftBooks).length){b=choose();if(!b)return}if(kind==='owned'){if(b?.borrowed)return alert('This record is borrowed. Update it in the book editor first.');if(b?.owned){m.bookId=b.id;draw();return}const format=prompt('Format: Hardcover, Paperback, eBook or Audiobook',b?.format||'Hardcover');if(!format||!['Hardcover','Paperback','eBook','Audiobook'].includes(format))return alert('Choose an exact listed format.');if(!confirm('Mark '+m.title+' as an owned '+format+' copy?'))return;b=b?{...b,owned:true,borrowed:false,wishlist:false,format}:{id:uid(),title:m.title.trim(),author:m.author.trim(),isbn:validISBN(cleanISBN(m.isbn))?normISBN(m.isbn):'',format,owned:true,status:'Not started',readings:[],added:new Date().toISOString(),acquired:''}}else{if(b?.owned)return alert('This copy is already owned. Add a separate Wishlist book record if you want another copy or edition.');b=b?{...b,wishlist:true}:{id:uid(),title:m.title.trim(),author:m.author.trim(),isbn:validISBN(cleanISBN(m.isbn))?normISBN(m.isbn):'',owned:false,wishlist:true,status:'Not started',readings:[],added:new Date().toISOString()}}draftBooks=draftBooks.filter(x=>x.id!==b.id).concat(b);m.bookId=b.id;draw()};block.querySelector('[data-own]').onclick=()=>ensure('owned');block.querySelector('[data-wish]').onclick=()=>ensure('wishlist')})};draw();
 form.querySelector('[data-add-member]').onclick=()=>{if(draft.members.length>=200)return alert('Maximum 200 member books per set.');draft.members.push({id:uid(),title:'',author:'',isbn:''});draw()};
 const initialSeriesDraft=JSON.stringify(draft),initialSeriesForm=JSON.stringify([...new FormData(form)]);const cancelSeries=()=>{const close=()=>openOrganization('series');if(initialSeriesDraft===JSON.stringify(draft)&&initialSeriesForm===JSON.stringify([...new FormData(form)]))return close();showUnsavedChangesDialog(()=>form.requestSubmit(),close)};form.querySelector('[data-series-cancel]').onclick=cancelSeries;d.querySelector('.row.spread button').onclick=cancelSeries;d.oncancel=e=>{e.preventDefault();cancelSeries()};
 form.querySelector('[data-delete-set]').onclick=async()=>{if(!prior){openOrganization('series');return}if(confirm('Remove this checklist? Individual books will stay in your library.')&&await saveOrganization('seriesSets',seriesState().filter(s=>s.id!==prior.id)))openOrganization('series')};
 form.onsubmit=async e=>{e.preventDefault();draft.name=form.elements.name.value.trim();draft.kind=form.elements.kind.value;const raw=cleanISBN(form.elements.isbn.value);if(form.elements.isbn.value.trim()&&!validISBN(raw))return alert('Enter a valid boxed-set ISBN.');draft.isbn=raw?normISBN(raw):'';if(draft.isbn)draft.kind='box';if(draft.isbn&&seriesState().some(s=>s.id!==draft.id&&s.isbn===draft.isbn))return alert('This boxed set already exists.');if(draft.members.some(m=>m.isbn&&(!validISBN(cleanISBN(m.isbn))||normISBN(m.isbn)===draft.isbn)))return alert('Each member ISBN must be valid and different from the outer box ISBN.');draft.contentsConfirmed=form.elements.confirmed.checked;if(!equalCanonical(books,bookSnapshot))return alert('The library changed while this checklist was open. Reopen it before saving.');const oldBooks=books,oldSettings=clone(settings);const linked=new Set(draft.members.map(m=>m.bookId).filter(Boolean)),previousLinked=new Set((prior?.members||[]).map(m=>m.bookId).filter(Boolean)),key=setKind(draft)==='box'?'boxedSet':'series';books=draftBooks.map(b=>linked.has(b.id)?{...b,[key]:draft.name}:previousLinked.has(b.id)&&b[key]===prior?.name?{...b,[key]:''}:b);settings.seriesSets=seriesState().filter(s=>s.id!==draft.id).concat(draft);if(await commit({refreshView:false})){closeModal();if(rapidActive&&tab==='add')startScan();else{render();openOrganization('series')}toast('Changes Saved Successfully','success')}else{books=oldBooks;settings=oldSettings}}
}
function showDuplicateReview(){if(freeMobile())return alert('Duplicate review requires Premium.');const index=new Map();for(const b of books){if(b.demo)continue;const k=validISBN(cleanISBN(b.isbn||''))?'isbn:'+normISBN(b.isbn):'title:'+String(b.title||'').trim().toLowerCase()+'|'+String(b.author||'').trim().toLowerCase();if(!index.has(k))index.set(k,[]);index.get(k).push(b)}const groups=[...index.values()].filter(x=>x.length>1);const d=orgShell('Possible Duplicates','<p>Review these groups. Multiple copies may be intentional. No books are deleted automatically.</p><div data-duplicate-groups></div>'),out=d.querySelector('[data-duplicate-groups]');for(const group of groups){const block=document.createElement('div');block.className='card';block.innerHTML='<h3>'+esc(group[0].title)+'</h3><p>'+group.length+' records</p><div data-books></div>';out.append(block);organizationBooks(group,block.querySelector('[data-books]'))}if(!groups.length)out.textContent='No matching ISBN or exact title/author duplicates found.'}
function isKnownBoxedSet(isbn){return seriesState().some(s=>s.isbn&&normISBN(s.isbn)===normISBN(isbn))}

const badgeSymbols={
 "owned": "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M7.5 12l3 3 6-6",
 "wishlist": "M12 21 3.6 12.3C-1 6 7 0 12 6.5 17 0 25 6 20.4 12.3Z",
 "tbr": "M5 3h14v18l-7-5-7 5ZM9 7h6",
 "read": "M4 19V5a2 2 0 0 1 2-2h13v14H6a2 2 0 0 0 0 4h13M8 10l2.5 2.5L16 7",
 "book club": "M15 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM3 21v-2c0-7 15-7 15 0v2M18 4q5 3 0 6m1 4q4 2 3 6",
 "currently reading": "M12 6Q7 3 2 4v15q5-1 10 2 5-3 10-2V4q-5-1-10 2v15",
 "physical": "M2 4h5v16H2zM10 4h4v16h-4zM16 5l4-1 3 15-4 1z",
 "paperback": "M4 2.5h11l5 5v14H4zM15 3v5h5M8 3v18",
 "hardcover": "M4 19V5q0-2 2-2h14v14H6a2 2 0 0 0 0 4h14M18 17v4M8 3v14",
 "mass market paperback": "M5 4h14v17H5zM9 2h8M9 8h6M9 12h6M9 16h3",
 "ebook": "M6 2h12q2 0 2 2v16q0 2-2 2H6q-2 0-2-2V4q0-2 2-2ZM8 7h8M8 11h7M11 18h2",
 "kindle ebook": "M6 2h12q2 0 2 2v16q0 2-2 2H6q-2 0-2-2V4q0-2 2-2ZM8 6v8M14 6l-6 5m3-2 4 5M11 18h2",
 "audiobook": "M3 15v-3a9 9 0 0 1 18 0v3M3 13h4v8H5q-2 0-2-2ZM21 13h-4v8h2q2 0 2-2Z",
 "other": "M3 3h9l10 10-9 9L3 12ZM8 7v1",
 "borrowed": "M10 4h10v16H10M3 12h12m-5-5 5 5-5 5",
 "lendable": "M13 4H3v16h10M8 12h13m-5-5 5 5-5 5",
 "inventory": "M3 3h18v18H3zM7 8h.1M11 8h6M7 12h.1M11 12h6M7 16h.1m4 0H17",
 "recently added": "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v10M7 12h10",
 "recently read": "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 6v6l4 2",
 "signed copy": "M4 16 17 3q1-1 2 0l2 2q1 1 0 2L8 20l-6 2ZM14 6l4 4M4 16l4 4m5 1h8",
 "first edition": "M18 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0ZM8 13l-3 9 7-4 7 4-3-9M11 7l1-1v4",
 "arc": "M4 21V5q0-2 2-2h5M4 19q0-2 2-2h14v4H6q-2 0-2-2M17 2l1.5 4.5L23 8l-4.5 1.5L17 14l-1.5-4.5L11 8l4.5-1.5Z"
};
function bookBadgeIcon(label){
 const path=Object.hasOwn(badgeSymbols,label)?badgeSymbols[label]:badgeSymbols.other;
 return '<svg class="book-symbol" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="'+path+'"/></svg>';
}
function collectionPill(label,kind='',progress=null,audio=false){
 const colors={owned:'#b9e0b1',physical:'#d0d7ec',paperback:'#bacefc',hardcover:'#8edbd3','mass market paperback':'#a3d9fa',audiobook:'#ffc69b',ebook:'#d1bbf5','kindle ebook':'#bfe68a',other:'#dad9cc',read:'#f6c7db','currently reading':'#fff0a1',borrowed:'#ffaead','book club':'#edaafa',tbr:'#9fe9f9',wishlist:'#ffc4ee',lendable:'#a5f2d0',inventory:'#c2dba3','recently added':'#efc6b4','recently read':'#d6ecfc'};
 const key=String(label).trim().toLowerCase().replace(/\s+/g,' ');
 const aliases={'audio book':'audiobook','e-book':'ebook','kindle e-book':'kindle ebook','hardback':'hardcover','to be read':'tbr','finished':'read','reading':'currently reading','currently listening':'currently reading','listening':'currently reading'};
 const name=Object.hasOwn(aliases,key)?aliases[key]:key;
 // Imported format names also keep a stable color in every library and theme.
 const color=Object.hasOwn(colors,name)?colors[name]:'hsl('+Array.from(name).reduce((h,c)=>(h*31+c.codePointAt(0))%360,0)+',65%,83%)';
 const type=kind==='signed'?'signed':kind==='first'?'first-edition':kind;
 const special=type?' '+type+'-pill collectible-pill':'';
 const activity=name==='currently reading',headphones=activity&&(audio||key==='currently listening'||key==='listening');
 const hasProgress=activity&&Number.isFinite(progress);
 const fill=activity?'--book-percent:'+(hasProgress?progress:0)+'%;':'';
 const icon=bookBadgeIcon(headphones?'audiobook':kind==='signed'?'signed copy':name);
 const caption=activity?'Reading':label;
 const description=activity?' role="img" aria-label="Reading '+(headphones?'audiobook':'book')+(hasProgress?', '+progress+'%':'')+'"':'';
 return '<span class="pill book-badge'+special+(activity?' activity-badge':'')+'"'+description+' style="'+fill+(kind?'':'--book-badge:'+color)+'">'+icon+esc(kind==='signed'?'Signed Copy':caption)+(hasProgress?'<small>'+progress+'%</small>':'')+'</span>';
}
function collectionPillRows(items){
 const regular=[],collectible=[];
 for(const [label,show,kind,progress,audio] of items)if(show)(['signed','first','arc'].includes(kind)?collectible:regular).push(collectionPill(label,kind,progress,audio));
 return (regular.length?'<span class="collection-pill-row">'+regular.join('')+'</span>':'')+(collectible.length?'<span class="collection-pill-row collectible-pill-row">'+collectible.join('')+'</span>':'');
}
// One Reading badge for full rows, compact book cards and shared records.
// The shared permission publishes status only. Never substitute this reader's
// progress for the other reader's copy, or show a made-up percentage.
function readingBadgeItem(b,shared=!!b.sourceId){
 const active=shared?b.sharedReading===true||b.readingStatus===true:b.status==='Reading';
 return ['Reading',active,'',active&&!shared?bookCompletionPercent(b):null,media(b)==='audio'];
}
function compactReadingBadge(b){
 if(!b)return '';
 const [label,show,kind,progress,audio]=readingBadgeItem(b);
 return show?'<span class="reading-tag">'+collectionPill(label,kind,progress,audio)+'</span>':'';
}
function bookCollectionPills(b){const held=b.owned&&!b.borrowed;return collectionPillRows([
 ['Owned',b.owned&&!b.borrowed], [b.format,String(b.format||'').trim()], ['Read',b.status==='Finished'], readingBadgeItem(b), ['Borrowed',b.borrowed], ['Book Club',b.bookClub], ['TBR',b.tbr], ['Wishlist',b.wishlist], ['✒ Signed Copy',held&&b.signed,'signed'], ['First Edition',held&&b.firstEdition,'first'], ['ARC',held&&b.arc===true,'arc'], ['Lendable',lendableCopy(b)]
 ])}
function editionAddress(value){
 try{
  const s=String(value||'').trim(),url=new URL(s);
  return /^https:\/\//i.test(s)&&!url.username&&!url.password&&s.length<=2048?url.href:'';
 }catch{return ''}
}
function editionAction(b,details=false){
 if(!b.owned||b.borrowed||!['ebook','audio'].includes(media(b))||!b.id)return '';
 const audio=media(b)==='audio',type=audio?'Audiobook':'eBook',url=editionAddress(b.editionUrl);
 const icon=bookBadgeIcon(audio?'audiobook':'ebook');
 const launch=url?'<a class="edition-launch" aria-label="Open '+type+'" target="_blank" rel="noopener noreferrer" href="'+esc(url)+'" onclick="event.stopPropagation()">'+icon+(details?'Open '+type:'')+'</a>':'';
 if(!details)return launch;
 const edit='<button type="button" class="secondary" data-edition="'+esc(b.id)+'" onclick="editEditionAddress(this.dataset.edition)">'+(url?'Edit Link':icon+'Add '+type+' Link')+'</button>';
 return '<div class="row edition-links">'+launch+edit+'</div>';
}
function editEditionAddress(id){
 const b=books.find(row=>row.id===id),owner=cloudUser?.uid;
 if(!b||!owner||!b.owned||b.borrowed||!['ebook','audio'].includes(media(b))||readOnlyArchive())return;
 const {dialog,finish}=openPhotoDialog('Title Link','<form><label>Paste the HTTPS share link for this edition<input type="url" maxlength="2048" placeholder="https://" autocomplete="off"></label><p>Leave blank to remove the link. Your device may open the provider’s website.</p><p role="alert"></p><div class="row"><button data-confirm-action>Save</button></div></form>');
 const form=dialog.querySelector('form'),input=form.querySelector('input'),info=form.querySelector('[role=alert]');
 input.value=b.editionUrl||'';
 form.onsubmit=async e=>{
  e.preventDefault();const url=editionAddress(input.value);
  if(input.value.trim()&&!url){info.textContent='Use a complete HTTPS link without login details.';return}
  if(owner!==cloudUser?.uid||!books.includes(b))return finish();
  if(cloudBusy||pendingAdds.length){info.textContent='Finish syncing before changing this link.';return}
  const previous=b.editionUrl;form.querySelector('button').disabled=true;
  if(url)b.editionUrl=url;else delete b.editionUrl;
  if(!await commit({refreshView:false})){
   if(previous)b.editionUrl=previous;else delete b.editionUrl;
   form.querySelector('button').disabled=false;return;
  }
  finish();if(owner===cloudUser?.uid){render();if(modal.open&&modal.dataset.bookDetails===id)viewBook(id);toast('Title link saved','success')}
 };
}
function openBookThoughts(event,button){
 event.stopPropagation();
 event.preventDefault();
 const id=button.closest('[data-book]')?.dataset.book;
 const book=books.find(item=>item.id===id);
 if(!book||!String(book.notes??'').trim())return;
 // Keep the current page, including any parent list dialog, in place.
 const dialog=document.createElement('dialog');
 dialog.className='thoughts-dialog';
 dialog.setAttribute('aria-label','Thoughts And Feelings');
 dialog.innerHTML='<div class="thoughts-heading"><h2>Thoughts And Feelings</h2><button type="button" autofocus aria-label="Close Thoughts And Feelings">×</button></div>'+
  '<div class="thoughts-body"><div class="thoughts-summary"><div class="thoughts-art">'+cover(book,true)+'</div>'+
  '<div><h3>'+esc(book.title)+'</h3><p>'+esc(book.author||'Unknown author')+'</p>'+
  '<div class="collection-pill-group">'+bookCollectionPills(book)+'</div></div></div>'+
  '<blockquote data-book-thoughts></blockquote></div>';
 dialog.querySelector('[data-book-thoughts]').textContent=book.notes;
 dialog.querySelector('button').onclick=()=>dialog.close();
 dialog.onclose=()=>{
  dialog.remove();
  if(button.isConnected)button.focus({preventScroll:true});
 };
 document.body.append(dialog);
 dialog.showModal();
}
function bookRow(b,completed){
 const indicators=typeof sharedMatchMarkup==='function'&&typeof sharedOwnershipIndex==='function'?sharedMatchMarkup(b,sharedOwnershipIndex()):{book:'',author:''};
 const thoughts=String(b.notes??'').trim()?'<button type="button" class="thought-bubble" aria-label="View Thoughts And Feelings" aria-haspopup="dialog" onclick="openBookThoughts(event,this)"><svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3C8 3 2 8 2 15c0 4 2 7 6 9l-2 6 9-4h1c8 0 14-5 14-11S24 3 16 3Z"/><path d="M10 15h.5m5.3 0h.5m5.3 0h.5" stroke-width="3"/></svg></button>':'';
 const date=typeof completed==='string'?'<time class="completed-date">'+esc(new Date(completed+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}))+'</time>':'';
 const end=date+'<span class="book-chevron" aria-hidden="true">›</span>';
 const author='<small>'+esc(b.author||'Unknown author')+indicators.author+'</small>';
 // Give the title, review and badges the full text width. Only the rating
 // shares a line with the date and chevron. Unrated copies keep the author there.
 const middle=Number(b.rating)>0?author+'<span class="book-rating-line"><span class="stars">'+ratingStars(b.rating)+'</span>'+end+'</span>':
  '<span class="book-rating-line">'+author+end+'</span>';
 const launch=typeof editionAction==='function'?editionAction(b):'';
 const contents=cover(b)+'<span class="book-info">'+thoughts+launch+'<strong>'+esc(b.title)+indicators.book+'</strong>'+middle+'<span class="collection-pill-group">'+bookCollectionPills(b)+'</span></span>';
 if(!thoughts&&!launch&&!indicators.book&&!indicators.author)return '<button class="book" data-book="'+esc(b.id)+'" onclick="editBook(this.dataset.book)">'+contents+'</button>';
 // Use a focusable container rather than nesting action buttons inside a button.
 return '<div class="book book-has-matches" tabindex="0" role="group" aria-label="'+esc(b.title)+'" data-book="'+esc(b.id)+'" onclick="editBook(this.dataset.book)" onkeydown="if(event.target===this&&(event.key===\'Enter\'||event.key===\' \')){event.preventDefault();editBook(this.dataset.book)}">'+contents+'</div>';
}
function showList(m){go('library',{source:'own',filters:{mode:m}})}
function normalizedGenre(b){const raw=String(b.genre||'').trim();if(!raw)return 'Uncategorized';if(b.genreManual===true)return raw;const s=raw.replace(/nyt:[^,;]+/gi,'').replace(/new york times bestseller/gi,'').toLowerCase();const rules=[[/juvenile fiction|children.s fiction|children.s literature/,'Children’s Fiction'],[/young adult/,'Young Adult'],[/historical/,'Historical Fiction'],[/romantasy|fantasy.*romance|romance.*fantasy/,'Romantasy'],[/contemporary.*romance|romance.*contemporary/,'Contemporary Romance'],[/romance/,'Romance'],[/science fiction|sci-fi/,'Science Fiction'],[/fantasy/,'Fantasy'],[/mystery|detective/,'Mystery'],[/thriller|suspense/,'Thriller'],[/horror/,'Horror'],[/biography|autobiography|memoir/,'Biography & Memoir'],[/nonfiction|non-fiction/,'Nonfiction'],[/history/,'History'],[/poetry/,'Poetry'],[/self.help/,'Self-Help'],[/cook|recipes/,'Cooking'],[/literary|american literature/,'Literary Fiction'],[/fiction/,'Fiction']];for(const [pattern,label] of rules)if(pattern.test(s))return label;return raw.length<=45&&!/[,;:]|bestseller/i.test(raw)?raw:'Other'}
function bookGenres(b){
 const clean=xs=>[...new Map(xs.map(x=>String(x||'').trim()).filter(x=>x&&!/^(nyt:|new york times bestseller|bestseller(?: list)?$)/i.test(x)).map(x=>[x.toLowerCase(),x])).values()];
 if(Array.isArray(b.genres)&&b.genres.length)return clean(b.genres.flatMap(x=>String(x||'').split(/[,;|]/)));
 if(!b.genre)return [];
 if(b.genreManual===true)return clean(String(b.genre).split(/[,;|]/));
 const raw=String(b.genre).replace(/nyt:[^,;|]+/gi,'').replace(/new york times bestseller/gi,'').trim();
 const parts=raw.split(/[,;|]/).map(x=>x.trim()).filter(Boolean),groups=[];let group=[];
 const flush=()=>{if(group.length){groups.push(group.join(', '));group=[]}};
 for(const p of parts){if(/^fiction(?:\s*\/|$)|^nonfiction(?:\s*\/|$)/i.test(p)){flush();group=[p]}else if(group.length)group.push(p);else groups.push(p)}flush();
 return clean(groups.map(g=>{if(/post[- ]apocalyptic/i.test(g))return 'Post-Apocalyptic';if(/family life/i.test(g))return 'Family Fiction';if(/psychological.*thriller|thriller.*psychological/i.test(g))return 'Psychological Thriller';if(/dark romance/i.test(g))return 'Dark Romance';if(/electri(?:c|cal).*wiring/i.test(g))return 'Electrical / Technical';return normalizedGenre({genre:g})})).filter(x=>x!=='Other'||groups.length===1)
}
function genreLabels(b){const tags=bookGenres(b);return tags.length?tags:['Uncategorized']}
function showGenre(g){go('library',{source:'own',filters:{genre:g}})}
let librarySource='own',libraryFilters={};
function discoveryIdentity(b){
 const isbn=validISBN(cleanISBN(b?.isbn||''))?normISBN(b.isbn):'';
 const clean=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}]+/gu,' ').replace(/\s+/g,' ').trim();
 const title=clean(b?.title),author=clean(b?.author);
 return {isbn,work:title&&author?title+'|'+author:'',format:media(b||{})};
}
function discoveryMatch(a,b){const x=discoveryIdentity(a),y=discoveryIdentity(b);if(x.isbn&&x.isbn===y.isbn)return 'edition';return x.work&&x.work===y.work?'title':''}
function sharedAuthorKey(value){return String(value||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()}
function matchingReference(b){
 if(!b)return null;
 if(b.sourceId==='catalog'){const isbn=discoveryIdentity(b).isbn;return isbn?{source:'catalog',id:isbn}:null}
 const id=b.sourceId?b.sharedRecordId:b.id,source=b.sourceId||'own';
 return typeof id==='string'&&id.length>0&&id.length<=1500&&typeof source==='string'&&source.length<=100?{source,id}:null;
}
function sameMatchingReference(a,b){return !!a&&!!b&&a.source===b.source&&a.id===b.id}
const catalogLinkState={owner:null,links:new Map(),reviewer:false};
function localCatalogKey(book){return JSON.stringify([book.id,book.added||''])}
function automaticCatalogLink(book){
 if(!book?.id||book.sourceId||typeof cloudUser==='undefined'||!cloudUser?.uid||catalogLinkState.owner!==cloudUser.uid)return '';
 return catalogLinkState.links.get(localCatalogKey(book))||'';
}
function manualMatchingLinks(b){
 const links=Array.isArray(b?.matchingLinks)?b.matchingLinks.filter(x=>x&&typeof x.source==='string'&&typeof x.id==='string'&&x.source.length<=100&&x.id.length>0&&x.id.length<=1500).slice(0,100):[];
 const id=automaticCatalogLink(b);
 if(id&&b.excludedCatalogId!==id&&!links.some(link=>link.source==='catalog'))links.push({source:'catalog',id});
 return links;
}
function manuallyMatched(a,b){const ar=matchingReference(a),br=matchingReference(b);return !!ar&&!!br&&(manualMatchingLinks(a).some(x=>sameMatchingReference(x,br))||manualMatchingLinks(b).some(x=>sameMatchingReference(x,ar)))}
function authorizedMatchingRows(){
 if(typeof freeMobile==='function'&&freeMobile())return [];
 const snapshot=typeof connectedCache!=='undefined'?connectedCache?.snapshot():null;
 if(!snapshot)return [];
 const permitted=new Set(snapshot.connections.filter(c=>c.status==='accepted'&&c.direction==='incoming').map(c=>c.id));
 return snapshot.entries.filter(e=>permitted.has(e.id)&&Array.isArray(e.rows)).flatMap(e=>e.rows.map(b=>({...b,sourceId:e.id})));
}
function sharedOwnershipIndex(local=books){
 const isbn=new Set(),work=new Set(),authors=new Set();
 for(const b of local){if(b.owned!==true||b.borrowed===true)continue;const key=discoveryIdentity(b);if(key.isbn)isbn.add(key.isbn);if(key.work)work.add(key.work);for(const author of String(b.author||'').split(',').map(sharedAuthorKey).filter(Boolean))authors.add(author)}
 return {isbn,work,authors,local,shared:typeof authorizedMatchingRows==='function'?authorizedMatchingRows():[]};
}
function sharedOwnershipIndicators(b,index){
 if(!b)return {book:false,author:false};
 const key=discoveryIdentity(b),authorKeys=String(b.author||'').split(',').map(sharedAuthorKey).filter(Boolean),local=index.local||[];
 const shared=b.sourceId?[]:index.shared||[];
 const manual=typeof manuallyMatched==='function'&&(b.sourceId?local:shared.concat(local)).some(other=>other!==b&&manuallyMatched(b,other));
 if(!b.sourceId)return {book:!!manual||shared.some(other=>other.owned===true&&discoveryMatch(b,other)),author:authorKeys.some(author=>shared.some(other=>String(other.author||'').split(',').map(sharedAuthorKey).includes(author)))};
 return {book:!!manual||b.owned===true&&b.borrowed!==true&&!!((key.isbn&&index.isbn.has(key.isbn))||(key.work&&index.work.has(key.work))),author:authorKeys.some(author=>index.authors.has(author))};
}
function openMatchingAuthor(author){
 const key=sharedAuthorKey(author);if(!key)return;
 if(modal.open)closeModal();
 go('library',{source:'all',filters:{mode:'all',page:1,matchSharedOnly:true,matchAuthorKey:key}});
}
function openMatchingBook(title,author,isbn,source='',record=''){
 const key=discoveryIdentity({title,author,isbn});
 if(!key.isbn&&!key.work&&!record)return;
 if(modal.open)closeModal();
 go('library',{source:'all',filters:{mode:'all',page:1,matchSharedOnly:!record||source==='own',matchBookIsbn:key.isbn,matchBookWork:key.work,...(record?{matchOrigin:{source:source||'own',id:record}}:{})}});
}
function sharedMatchMarkup(b,index){
 const match=sharedOwnershipIndicators(b,index),svg=(content)=>'<svg width="18" height="18" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:block;flex-shrink:0" aria-hidden="true">'+content+'</svg>';
 const book=match.book?'<button type="button" class="shared-book-match" aria-label="Also In Your Library — View Matching Shared Books" title="Also In Your Library — View Matching Shared Books" data-match-title="'+esc(b.title)+'" data-match-author="'+esc(b.author)+'" data-match-isbn="'+esc(b.isbn||'')+'" data-match-source="'+esc(b.sourceId||'own')+'" data-match-record="'+esc(b.sourceId?b.sharedRecordId||'':b.id||'')+'" onclick="event.preventDefault();event.stopPropagation();openMatchingBook(this.dataset.matchTitle,this.dataset.matchAuthor,this.dataset.matchIsbn,this.dataset.matchSource,this.dataset.matchRecord)" style="display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;margin-inline-start:5px;padding:0;border:0;background:transparent;color:var(--accent,var(--green));box-shadow:none">'+svg('<rect x="2" y="5" width="12" height="23" rx="2"/><rect x="18" y="5" width="12" height="23" rx="2"/><path d="M6 5V28 M22 5V28 M9 12H11 M9 16H11 M25 12H27 M25 16H27"/>')+'</button>':'';
 const author=match.author?'<button type="button" class="shared-author-match" title="View Matching Shared-Library Books By This Author" aria-label="View Matching Shared-Library Books By '+esc(b.author)+'" data-match-author="'+esc(b.author)+'" onclick="event.preventDefault();event.stopPropagation();openMatchingAuthor(this.dataset.matchAuthor)" style="display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;width:28px;height:28px;min-width:0;min-height:0;padding:0;margin:0 0 0 4px;border:0;background:transparent;color:var(--accent,var(--green));box-shadow:none">'+svg('<circle cx="11" cy="8" r="5"/><path d="M2 28V23Q2 17 11 17Q15 17 17 19 M18 23L26 8L30 10L22 25L16 29Z M24 12L28 14"/>')+'</button>':'';
 return {book,author};
}
function discoverySameRecord(a,b){const x=discoveryIdentity(a),y=discoveryIdentity(b);return x.isbn&&y.isbn?x.isbn===y.isbn:!!(x.work&&x.work===y.work&&x.format===y.format)}
function discoveryCopy(b,kind,id,added){
 if(!['tbr','wishlist'].includes(kind)||!String(b.title||'').trim())throw Error('Invalid shared book');
 const out={id,added,owned:false,borrowed:false,bookClub:false,tbr:kind==='tbr',wishlist:kind==='wishlist',status:'Not started',rating:0,readings:[]};
 for(const k of ['title','author','isbn','publisher','published',...(/audio/i.test(b.format||'')?['narrator','durationMinutes']:['pages']),'genre','series','volume','language','edition','format','description']){
  if(typeof b[k]==='string'||typeof b[k]==='number'&&Number.isFinite(b[k]))out[k]=b[k];
 }
 if(typeof b.cover==='string'&&/^https:\/\/(books\.google\.[a-z.]+|covers\.openlibrary\.org)\//i.test(b.cover)&&b.cover.length<=2000)out.cover=b.cover;
 return out;
}
function wishlistMatchesShared(b,local=books){return !!(b.sourceId&&b.owned===true&&local.some(w=>w.wishlist===true&&discoveryMatch(w,b)))}
async function addSharedToList(b,kind,owner){
 if(!['tbr','wishlist'].includes(kind)||!b.sourceId||!owner||cloudUser?.uid!==owner||auth.currentUser?.uid!==owner||!cloudReady||cloudBusy)throw Error('Wait for sync and try again.');
 const matches=books.filter(x=>discoverySameRecord(x,b));
 if(matches.length>1)throw Error('Several copies already exist. Open your own library to choose one.');
 const existing=matches[0];
 if(existing?.[kind])return 'Already on your '+(kind==='tbr'?'TBR':'Wishlist');
 const previous=books,next=existing?books.map(x=>x.id===existing.id?{...x,[kind]:true}:x):[...books,discoveryCopy(b,kind,uid(),new Date().toISOString())];
 books=next;
 try{await cloudSave()}catch(e){if(cloudUser?.uid===owner&&books===next)books=previous;throw e}
 return 'Added to your '+(kind==='tbr'?'TBR':'Wishlist');
}

// Shared records remain view-only; only explicit public bibliographic copies enter personal lists.
const loanStatusLabels={requested:'Awaiting approval',approved:'Approved · awaiting handover',active:'On loan',returnPending:'Return reported · awaiting confirmation',returned:'Returned',declined:'Declined',cancelled:'Cancelled',expired:'Expired'};
const loanClosed=s=>['returned','declined','cancelled','expired'].includes(s);
function lendableCopy(b){return b?.owned===true&&b.borrowed!==true&&media(b)==='physical'&&b.lendable===true}
function loanActions(direction,status){
 const lender=direction==='lending';
 if(status==='requested')return lender?[['loanApprove','Approve'],['loanDecline','Decline']]:[['loanCancel','Withdraw Request']];
 if(status==='approved')return lender?[['loanHandover','Confirm Handover'],['loanCancel','Cancel Loan']]:[['loanCancel','Cancel Request']];
 if(status==='active')return lender?[['loanChangeDue','Save Return Date'],['loanConfirmReturn','Confirm Book Returned']]:[['loanReturnRequest','Report Book Returned']];
 if(status==='returnPending'&&lender)return [['loanConfirmReturn','Confirm Book Returned']];
 return [];
}
async function checkLoanBeforeRemovingCopy(id){
 if(freeMobile())return;
 const owner=cloudUser?.uid;if(!owner)throw Error('Sign in before changing a physical copy.');
 const state=await connectionCall({action:'loanBookStatus',bookId:id},owner);
 if(state.open)throw Error('This copy has an open borrow request or loan. Finish or cancel it in Borrowing & Lending first.');
}
async function requestSharedLoan(b,owner){
 if(!b.sourceId||!b.loanBookId||b.loanAvailability!=='available'||cloudUser?.uid!==owner)throw Error('This copy is not available for borrowing.');
 if(!confirm('Request to borrow “'+b.title+'” from '+b.sourceName+'? The lender must approve before arranging pickup.'))return false;
 await connectionCall({action:'loanRequest',connectionId:b.sourceId,bookId:b.loanBookId,requestId:uid()},owner);
 toast('Borrow request sent','success');return true;
}
function openLending(initial='borrowing',targetLoanId=''){
 const owner=cloudUser?.uid;if(!owner||!cloudReady)return;
 if(modal.open)closeModal();
 modal.dataset.bookEditor='';modal.innerHTML='<div class="book-actions row spread"><h2>Borrowing &amp; Lending</h2><button class="secondary" data-loan-close>Close</button></div><div class="loan-page"><p class="muted">Track physical copies loaned between connected libraries. Books remain owned by their lenders. Personal borrowed-book records remain in your own Library.</p><div class="row loan-tabs"><button type="button" data-loan-role="borrowing">Borrowing</button><button type="button" data-loan-role="lending">Lending</button></div><label>Show<select data-loan-filter><option value="all">All loans and history</option><option value="open">Open requests and loans</option><option value="history">Completed and closed history</option></select></label><p class="muted" role="status" data-loan-status></p><div data-loan-rows></div><div class="row loan-history-more"><button type="button" class="secondary" data-loan-next hidden>More History</button></div><div class="row loan-history-actions"><button type="button" class="secondary" data-loan-refresh>Refresh</button><button type="button" class="danger" data-loan-clear>Clear History</button></div></div>';
 bookDialogLayout();
 const panel=modal.querySelector('.loan-page'),rows=panel.querySelector('[data-loan-rows]'),status=panel.querySelector('[data-loan-status]'),more=panel.querySelector('[data-loan-next]'),filter=panel.querySelector('[data-loan-filter]');
 let direction=initial==='lending'?'lending':'borrowing',generation=0,items=[],next='',busy=false;
 const alive=()=>panel.isConnected&&modal.open&&cloudReady&&cloudUser?.uid===owner&&auth.currentUser?.uid===owner;
 modal.querySelector('[data-loan-close]').onclick=()=>closeModal();
 function button(label,fn,primary=false,decision=''){const b=document.createElement('button');b.type='button';b.textContent=label;b.className=primary?'primary':'secondary';if(decision)b.setAttribute(decision==='affirmative'?'data-confirm-action':'data-destructive-action','');b.onclick=fn;return b}
 function draw(){
  if(!alive())return;rows.replaceChildren();
  panel.querySelectorAll('[data-loan-role]').forEach(b=>{const chosen=b.dataset.loanRole===direction;b.className=chosen?'primary':'secondary';b.setAttribute('aria-pressed',String(chosen))});
  const visible=items.filter(r=>filter.value==='all'||(filter.value==='history'?loanClosed(r.status):!loanClosed(r.status))).sort((a,b)=>Number(loanClosed(a.status))-Number(loanClosed(b.status))||b.updatedAt-a.updatedAt);
  if(!visible.length){const p=document.createElement('p');p.className='muted';p.textContent=next?'No matching loans on this page. Select More History to load additional records.':'No matching requests or loans yet.';rows.append(p)}
  for(const r of visible){
   const card=document.createElement('article');card.className='card loan-card';
   const title=document.createElement('h3');title.textContent=r.book?.title||'Untitled book';
   const detail=document.createElement('p');detail.textContent=[r.book?.author,r.book?.format].filter(Boolean).join(' · ');
   const person=document.createElement('p');person.className='muted';person.textContent=(direction==='lending'?'Borrower: ':'Lender: ')+r.otherEmail;
   const state=document.createElement('strong');state.textContent=(loanStatusLabels[r.status]||'Unknown status')+(r.overdue?' · Overdue':'');state.className=r.overdue?'loan-overdue':'loan-state';
   card.append(title,detail,person,state);
   const dates=document.createElement('p');dates.className='muted';
   const display=v=>new Date(v).toLocaleDateString();
   dates.textContent=['Requested '+display(r.requestedAt),r.handedOverAt?'Handed over '+display(r.handedOverAt):'',r.dueDate?'Return due '+r.dueDate:'',r.returnedAt?'Returned '+display(r.returnedAt):''].filter(Boolean).join(' · ');card.append(dates);
   let due=null;const actions=loanActions(direction,r.status);
   if(actions.some(([k])=>['loanHandover','loanChangeDue'].includes(k))){
    const label=document.createElement('label');label.textContent='Return Date (optional)';due=document.createElement('input');due.type='date';due.min=today();due.value=r.dueDate||'';label.append(due);card.append(label);
   }
   const controls=document.createElement('div');controls.className='loan-action-row';
   for(const [action,label] of actions){
    controls.append(button(label,async()=>{
     if(busy||!alive())return;
     const requiresDue=['loanHandover','loanChangeDue'].includes(action);
     if(requiresDue&&due.value&&due.value<today()){status.textContent='Choose today or a future return date, or clear the field.';return}
     const questions={loanApprove:'Approve this request and reserve the copy?',loanDecline:'Decline this request?',loanCancel:'Cancel this request and release the reservation?',loanHandover:'Confirm the physical book has been handed to the borrower?',loanReturnRequest:'Report that you have returned the physical book? The lender must confirm.',loanConfirmReturn:'Confirm you have received the physical book back?',loanChangeDue:'Update the return date?'};
     if(!confirm(questions[action]))return;
     busy=true;panel.querySelectorAll('button').forEach(b=>b.disabled=true);status.textContent='Saving loan…';
     try{
      await connectionCall({action,id:r.id,revision:r.revision,...(requiresDue?{dueDate:due.value,dueZone:Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'}:{})},owner);
      if(alive()){toast('Loan updated','success');await load(true)}
     }catch(e){if(alive())status.textContent=e.message||'Unable to update loan. Refresh and retry.'}
     finally{busy=false;if(alive())panel.querySelectorAll('button').forEach(b=>b.disabled=false)}
    },['loanApprove','loanHandover','loanConfirmReturn'].includes(action),['loanDecline','loanCancel'].includes(action)?'destructive':'affirmative'));
   }
   if(actions.length)card.append(controls);rows.append(card);
  }
  more.hidden=!next;
 }
 async function load(reset){
  const run=++generation,role=direction;if(reset){items=[];next='';rows.replaceChildren()}
  status.textContent='Loading loans…';more.disabled=true;
  try{let data;if(reset&&targetLoanId){try{const exact=await connectionCall({action:'loanGet',id:targetLoanId},owner);if(!alive()||run!==generation)return;direction=exact.loan.direction;data={loans:[exact.loan],next:''}}catch{targetLoanId='';data=await connectionCall({action:'loanList',direction:role,after:''},owner)}}else data=await connectionCall({action:'loanList',direction:role,after:reset?'':next},owner);if(!alive()||run!==generation)return;items=[...items,...data.loans];next=data.next;status.textContent='';draw()}
  catch(e){if(alive()&&run===generation)status.textContent=e.message||'Loans unavailable. Reconnect and refresh.'}
  finally{if(alive()&&run===generation)more.disabled=false}
 }
 panel.querySelectorAll('[data-loan-role]').forEach(b=>b.onclick=()=>{if(!busy&&direction!==b.dataset.loanRole){direction=b.dataset.loanRole;targetLoanId='';load(true)}});
 panel.querySelector('[data-loan-refresh]').onclick=()=>{if(!busy){targetLoanId='';load(true)}};more.onclick=()=>{if(!busy&&next)load(false)};filter.onchange=draw;
 panel.querySelector('[data-loan-clear]').onclick=async()=>{if(busy||!alive())return;const {dialog,result,finish}=openPhotoDialog('Clear History','<div class="book-action-message clear-history-content"><label class="check"><input type="radio" name="historyScope" value="borrowing"> Borrowing History</label><label class="check"><input type="radio" name="historyScope" value="lending"> Lending History</label><label class="check"><input type="radio" name="historyScope" value="both" checked> Both Borrowing &amp; Lending History</label><p>Only your closed history will be cleared. Active loans and the other reader’s records will remain.</p><div class="row"><button type="button" class="danger" data-confirm-clear>Clear History</button></div></div>');dialog.querySelector('[data-confirm-clear]').onclick=()=>finish(dialog.querySelector('input[name=historyScope]:checked')?.value||false);const scope=await result;if(!scope||busy||!alive())return;busy=true;panel.querySelectorAll('button').forEach(b=>b.disabled=true);status.textContent='Clearing history…';try{await connectionCall({action:'loanClearHistory',direction:scope},owner);if(alive()){await load(true);toast('Borrowing and lending history cleared successfully.','success')}}catch(e){if(alive())status.textContent=e.message||'Unable to clear history. Please retry.'}finally{busy=false;if(alive())panel.querySelectorAll('button').forEach(b=>b.disabled=false)}};
 load(true);
}

function connectedBookRow(b,matchingSources=[],connection,ownershipIndex=null){
 if(connection)b=connectedBookSource(b,connection);if(!b)return '';
 const held=b.owned&&!b.borrowed;
 const indicators=typeof sharedMatchMarkup==='function'?sharedMatchMarkup(b,ownershipIndex||(typeof sharedOwnershipIndex==='function'?sharedOwnershipIndex():{isbn:new Set(),work:new Set(),authors:new Set()})):{book:'',author:''};
 const library=b.sourceName||'Shared Library',reader=b.sourceOwnerName||'Name Not Available';
 const matches=matchingSources.length>1?'<section class="wishlist-match-sources"><h4>Matching Libraries</h4><ul>'+matchingSources.map(s=>'<li><strong>'+esc(s.sourceOwnerName||'Name Not Available')+'</strong> · '+esc(s.sourceName||'Shared Library')+'</li>').join('')+'</ul></section>':'';
 return '<details class="card connected-book"><summary><div class="row">'+cover(b)+'<div><strong>'+esc(b.title||'Untitled')+indicators.book+'</strong><small class="connected-owner">'+esc(b.author||'Unknown author')+indicators.author+'</small><small class="connected-owner">'+esc(b.sourceOwnerName?reader+' · '+library:library)+'</small><div class="collection-pill-group">'+collectionPillRows([...shareChoices.map(([k,label])=>k==='readingStatus'?readingBadgeItem(b,true):[label,b[k]]),[b.format,String(b.format||'').trim()],['✒ Signed Copy',held&&b.signed,'signed'],['First Edition',held&&b.firstEdition,'first'],['ARC',held&&b.arc,'arc']])+'</div></div><span class="book-chevron" aria-hidden="true">›</span></div></summary><div class="connected-book-details"><p><strong>Shared By:</strong> '+esc(reader)+'</p><p><strong>Library:</strong> '+esc(library)+'</p>'+[['edition','Edition'],['genre','Genre'],['isbn','ISBN'],['publisher','Publisher'],['published','Published'],...(media(b)==='audio'?[['narrator','Narrator'],['durationMinutes','Audiobook Duration']]:[['pages','Pages']]),['series','Series']].filter(([k])=>b[k]).map(([k,label])=>'<p>'+label+': '+esc(k==='durationMinutes'?durationText(b[k]):b[k])+(k==='isbn'?(validISBN(cleanISBN(b[k]))?'<span class="isbn-verification valid" role="img" aria-label="Valid ISBN" title="Valid ISBN"> ✓</span>':'<span class="isbn-verification invalid" role="img" aria-label="Invalid ISBN" title="Invalid ISBN"> ✕</span>'):'')+'</p>').join('')+matches+'</div></details>';
}
function connectedBookSource(b,connection){
 // Names come from the current authorized connection, never a persisted book or email.
 if(!connection?.id||connection.direction!=='incoming'||connection.status!=='accepted')return null;
 const profile=connection.profile,first=typeof profile?.firstName==='string'?profile.firstName.trim():'',last=typeof profile?.lastName==='string'?profile.lastName.trim():'';
 const allowed=connection.collections?.includes('readingStatus')===true;
 const sharedReading=allowed&&(b.sharedReading===true||b.readingStatus===true);
 return {...b,readingStatus:sharedReading,sharedReading,sourceId:connection.id,sourceName:b.sourceName||connection.libraryName||'Shared Library',sourceOwnerName:first&&last&&first.length<=60&&last.length<=60?first+' '+last:''};
}
function wishlistMatchSources(rows,connections,local=books){
 const keys=b=>{const identity=discoveryIdentity(b);return [identity.isbn?'isbn:'+identity.isbn:'',identity.work?'work:'+identity.work:''].filter(Boolean)},wishlist=new Map(),matches=new Map(),allowed=new Map(connections.map(c=>[c.id,c]));
 for(const wish of local){if(wish.wishlist!==true)continue;const group=new Map();for(const key of keys(wish)){if(!wishlist.has(key))wishlist.set(key,[]);wishlist.get(key).push(group)}}
 if(!wishlist.size)return ()=>[];
 for(const b of rows){
  if(!b.sourceId||b.owned!==true)continue;
  const attributed=connectedBookSource(b,allowed.get(b.sourceId));if(!attributed)continue;
  const groups=new Set(keys(b).flatMap(key=>wishlist.get(key)||[]));if(!groups.size)continue;
  matches.set(b,groups);const source={sourceId:attributed.sourceId,sourceName:attributed.sourceName,sourceOwnerName:attributed.sourceOwnerName};
  for(const group of groups)group.set(b.sourceId,source);
 }
 return b=>{const sources=new Map();for(const group of matches.get(b)||[])for(const [id,source] of group)sources.set(id,source);return [...sources.values()].sort((a,b)=>(a.sourceOwnerName||a.sourceName||'').localeCompare(b.sourceOwnerName||b.sourceName||'')||String(a.sourceName||'').localeCompare(String(b.sourceName||'')))};
}
// Account-scoped, permission-checked connected library cache. Only server-projected records are stored.
// Local diagnostic counts only. Never include identifiers, tokens or book data.
function ttcCount(key,n=1){
 const counts=globalThis.__ttcUsage;
 if(counts&&typeof counts==='object')counts[key]=(counts[key]||0)+n;
}
const SHARED_CHECK_MS=15000,SHARED_FULL_MS=60000,SHARED_GRANT_MS=90000,SHARED_RENEW_MS=60000;
function createConnectedCache({call,read,write,active,online,homeRows,now=()=>Date.now(),notify=()=>{}}){
 const records=new Map(),valid=new Map(),home=new Map(),failures=new Set();
 let connections=[],ready=false,error=false,pending=null,loaded=false,lastCheck=-Infinity,lastHome='',epoch=0;
 let incremental=false,again=false,expiry=null,dirty=false;
 const scopes=c=>JSON.stringify([...[...new Set(c.collections||[])].sort().map(k=>k==='readingStatus'?'readingStatus:v2':k),c.role||'viewer',!!c.borrowingAllowed,c.sync?.grant||'',c.libraryName||'']);
 const inventory=c=>(c.collections||[]).some(k=>['owned','tbr','wishlist'].includes(k));
 const same=(a,b)=>equalCanonical(a,b);
 const alive=()=>active()&&online();
 const permitted=(c)=>alive()&&valid.get(c.id)>now();
 const rows=c=>permitted(c)?(records.get(c.id)?.rows||[]):null;
 const getHome=row=>{
  if(!alive())return null;
  const c=connections.find(x=>x.id===row.source&&x.collections.includes(sharedRowScope(row.kind)));if(!c)return null;
  const entry=records.get(c.id),data=rows(c);
  if(['tbr','wishlist'].includes(row.kind)&&data&&!entry.partial)return {books:data.filter(b=>b[row.kind]),libraryName:entry.name,truncated:false};
  const item=home.get(row.source+':'+row.kind);
  return item&&item.expires>now()&&item.scope===scopes(c)?item.data:null;
 };
 function snapshot(){const allowed=alive()?connections:[];return {connections:allowed,ready:ready&&alive(),error:error||!online(),pending:!!pending,entries:allowed.map(c=>({id:c.id,rows:rows(c),partial:permitted(c)&&!!records.get(c.id)?.partial,failed:failures.has(c.id)}))}}
 function invalidate(){
  if(expiry!==null)clearTimeout(expiry);expiry=null;
  epoch++;valid.clear();home.clear();connections=[];ready=false;lastCheck=-Infinity;notify();
 }
 function signal(access=false){
  if(access)invalidate();
  if(!alive())return Promise.resolve();
  if(pending){again=true;return pending}
  return refresh(true);
 }
 // A checkpoint is stored with its exact projected rows. A notification
 // never authorizes a read. Every renewal requires a fresh server grant.
 async function syncInventory(c,live,until){
  const proof=c.sync,old=records.get(c.id),scope=scopes(c);
  const expected=c.collections.filter(k=>['owned','tbr','wishlist'].includes(k)).sort();
  const verify=p=>p.grant===proof.grant&&Array.isArray(p.books)&&Array.isArray(p.collections)&&
   same([...p.collections].sort(),expected)&&p.books.every(b=>typeof b.sharedRecordId==='string'&&b.sharedRecordId&&typeof b.sharedSyncKey==='string'&&b.sharedSyncKey);
  const page=params=>call({action:'view',id:c.id,grant:proof.grant,...params});
  const reuse=old&&old.scope===scope&&old.sync?.grant===proof.grant&&Number.isSafeInteger(old.sync.at)&&old.count===old.rows.length;
  if(reuse&&old.sync.head===proof.head&&old.sync.at===proof.at){
   const displayed=permitted(c);valid.set(c.id,until);
   if(!displayed)notify();
   return;
  }
  let data=null,partial=false;
  if(reuse&&!old.partial&&proof.at>old.sync.at){
   const diff=await page({after:old.sync.at});if(!live())return;
   if(!diff.reset){
    if(!verify(diff)||diff.delta!==true||!Array.isArray(diff.removed)||diff.nextCursor)
     throw Error('Unconfirmed shared changes');
    const byKey=new Map(old.rows.map(b=>[b.sharedSyncKey,b]));
    for(const key of diff.removed)byKey.delete(key);
    for(const b of diff.books)byKey.set(b.sharedSyncKey,b);
    if(byKey.size<=10000)data=[...byKey.values()];
   }
  }
  if(!data){
   data=[];let cursor=null;const seen=new Set();
   do{
    if(seen.has(cursor))throw Error('Invalid shared cursor');
    seen.add(cursor);
    const p=await page({cursor});if(!live())return;
    if(!verify(p))throw Object.assign(Error('Shared grant changed'),{code:'permission-denied'});
    data.push(...p.books);cursor=p.nextCursor;
    if(data.length>=10000){partial=data.length>10000||!!cursor;break}
   }while(cursor);
  }
  if(!live()||now()>=until)throw Error('Shared access expired');
  const rows=data.slice(0,10000).map(b=>({...b,sourceId:c.id,sourceName:c.libraryName}));
  records.set(c.id,{scope,sync:proof,count:rows.length,fullAt:now(),name:c.libraryName,partial,rows});
  dirty=true;valid.set(c.id,until);notify();
 }
 function refresh(force=false){
  if(!alive())return Promise.resolve();
  if(pending)return pending;
  const configured=homeRows().filter(r=>r.source!=='own'),homeKey=JSON.stringify(configured);
  // With no incoming shelves, use grant renewal cadence. Hints and explicit
  // refreshes still bypass the timer, including permission changes.
  const period=incremental||!connections.length?SHARED_RENEW_MS:SHARED_CHECK_MS;
  if(!force&&ready&&!error&&!failures.size&&now()-lastCheck<period&&homeKey===lastHome)return Promise.resolve();
  lastCheck=now();lastHome=homeKey;const run=epoch,live=()=>alive()&&epoch===run;
  pending=(async()=>{
   if(!loaded){loaded=true;try{const saved=await read();if(!live())return;for(const [id,entry] of Array.isArray(saved)?saved:[])if(typeof id==='string'&&entry&&Array.isArray(entry.rows)&&typeof entry.scope==='string'&&Number.isFinite(entry.fullAt))records.set(id,entry)}catch{}}
   if(!live())return;
   try{
    const until=now()+SHARED_GRANT_MS;
    const result=await call({action:'list',sharedSync:1});if(!live())return;
    if(!Array.isArray(result.connections))throw Error('Invalid connection response');
    incremental=result.sharedSync===1;
    const previous=connections,wasReady=ready,hadFailures=failures.size>0;
    connections=result.connections.filter(c=>c.direction==='incoming'&&c.status==='accepted'&&Array.isArray(c.collections));
    if(incremental){
     if(now()>=until||connections.some(c=>!c.sync?.grant||!c.sync.head||!Number.isSafeInteger(c.sync.at)||c.sync.at<0))
      throw Error('Unconfirmed shared access');
     if(expiry!==null)clearTimeout(expiry);
     if(typeof setTimeout==='function')expiry=setTimeout(()=>{if(live())invalidate()},Math.max(0,until-now()));
    }
    ready=true;error=false;failures.clear();
    const byId=new Map(connections.map(c=>[c.id,c]));
    for(const [id,e] of records)if(!byId.has(id)||scopes(byId.get(id))!==e.scope){records.delete(id);valid.delete(id);dirty=true}
    for(const id of valid.keys())if(!byId.has(id))valid.delete(id);
    for(const [key,h] of home){const c=byId.get(h.id);if(!c||scopes(c)!==h.scope)home.delete(key)}
    if(!incremental||!wasReady||hadFailures||!same(previous,connections))notify();
    // Sequential prefetch bounds network load, and each first page revalidates the grant.
    for(const c of connections){
     if(!live())return;
     if(!inventory(c)){if(records.delete(c.id))dirty=true;valid.delete(c.id);continue}
     try{
      if(incremental){await syncInventory(c,live,until);continue}
      const first=await call({action:'view',id:c.id,cursor:null});if(!live())return;
      const expected=c.collections.filter(k=>['owned','tbr','wishlist'].includes(k)).sort();
      const verify=p=>Array.isArray(p.books)&&Array.isArray(p.collections)&&same([...p.collections].sort(),expected);
      if(!verify(first))throw Object.assign(Error('Sharing permissions changed'),{code:'permission-denied'});
      const old=records.get(c.id),signature={books:first.books,nextCursor:first.nextCursor||null,name:first.libraryName};
      const unchanged=old&&old.scope===scopes(c)&&same(old.first,signature);
      // Reuse a complete local snapshot when the live grant and first page still match.
      if(unchanged){valid.set(c.id,now()+SHARED_GRANT_MS);notify()}
      if(!force&&unchanged&&now()-old.fullAt<SHARED_FULL_MS)continue;
      if(!unchanged){valid.delete(c.id);notify()}
      const data=first.books.slice();let cursor=first.nextCursor,partial=false,seen=new Set();
      while(cursor){if(data.length>=10000){partial=true;break}if(seen.has(cursor))throw Error('Invalid shared cursor');seen.add(cursor);
       const page=await call({action:'view',id:c.id,cursor});if(!live())return;
       if(!verify(page))throw Object.assign(Error('Sharing permissions changed'),{code:'permission-denied'});
       data.push(...page.books);cursor=page.nextCursor;
      }
      dirty=true;records.set(c.id,{scope:scopes(c),first:signature,fullAt:now(),name:first.libraryName||c.libraryName,partial,rows:data.slice(0,10000).map(b=>({...b,sourceId:c.id,sourceName:first.libraryName||c.libraryName}))});
      valid.set(c.id,now()+SHARED_GRANT_MS);notify();
     }catch(e){if(!live())return;valid.delete(c.id);failures.add(c.id);if(String(e?.code||'').endsWith('permission-denied')){records.delete(c.id);dirty=true}notify()}
    }
    for(const row of configured){
     if(!live())return;const c=byId.get(row.source),key=row.source+':'+row.kind;
     if(!c||!c.collections.includes(sharedRowScope(row.kind))){home.delete(key);continue}
     if(['tbr','wishlist'].includes(row.kind)&&rows(c)&&!records.get(c.id)?.partial)continue;
     const old=home.get(key);
     if(incremental&&old&&old.scope===scopes(c)&&old.head===c.sync.head){old.expires=until;continue}
     try{const data=await call({action:'homeRow',id:c.id,kind:row.kind,all:true});if(!live())return;if(!Array.isArray(data.books))throw Error('Invalid shared list');home.set(key,{id:c.id,scope:scopes(c),head:c.sync?.head,expires:incremental?until:now()+SHARED_GRANT_MS,data});notify()}
     catch{if(!live())return;home.delete(key);notify()}
    }
    if(live()&&dirty)try{await write([...records]);dirty=false}catch{} // Retry on the next renewal.
   }catch(e){if(live()){
    valid.clear();home.clear();connections=[];ready=false;error=true;notify();
    if(String(e?.code||'').endsWith('permission-denied')){records.clear();dirty=true;try{await write([]);dirty=false}catch{}}
   }}
  })().finally(()=>{pending=null;if(active()&&!incremental)notify();if(again){again=false;if(alive())return refresh(true)}});
  return pending;
 }
 return {refresh,snapshot,getHome,invalidate,signal};
}
let connectedCache=null,connectedCacheOwner='',connectedCacheTimer=null;
let stopSharedHints=null;
function watchSharedHints(owner,cache){
 if(!sdk?.onSnapshot||!sdk.doc||!store)return null;
 let stop=null,timer=null,closed=false,seen=null;
 const current=()=>!closed&&connectedCache===cache&&cloudUser?.uid===owner&&auth?.currentUser?.uid===owner;
 try{
  // Only an opaque wake-up lives here. Even the local owner can write this
  // document, so never take book IDs, permissions or checkpoints from it.
  const ref=sdk.doc(store,'users',owner,'syncHints','sharedV1');
  stop=sdk.onSnapshot(ref,{includeMetadataChanges:true},snap=>{
   if(!current()||snap.metadata?.fromCache||snap.metadata?.hasPendingWrites)return;
   const hint=snap.data();
   if(typeof hint?.nonce!=='string'||seen===hint.nonce)return;
   seen=hint.nonce;
   if(hint.kind==='access'){
    clearTimeout(timer);timer=null;
    if(document.hidden||personalHomeOnly())cache.invalidate();else cache.signal(true);
   }else if(!document.hidden&&!timer){
    // Bound wakeups during large imports. Keep an invalidation received
    // during an in-flight fetch for the next pass.
    timer=setTimeout(()=>{timer=null;if(current()&&!document.hidden){if(personalHomeOnly())cache.invalidate();else cache.signal()}},750);
   }
  },err=>{
   if(current()&&String(err?.code||'').endsWith('permission-denied'))cache.signal(true);
   // The periodic verification remains available if the listener fails.
  });
 }catch{}
 return ()=>{closed=true;clearTimeout(timer);stop?.()};
}
const connectedCacheListeners=new Set();
function emitConnectedCache(){for(const fn of connectedCacheListeners)try{if(fn()===false)connectedCacheListeners.delete(fn)}catch(e){console.warn('Shared library display unavailable',e)}}
function watchConnectedCache(fn){connectedCacheListeners.add(fn);fn()}
function connectedCacheDisk(owner,mode,value){
 return new Promise((resolve,reject)=>{
  if(!db){resolve(null);return}
  const tx=db.transaction('state',mode==='read'?'readonly':'readwrite'),os=tx.objectStore('state'),key='shared-library-cache-v1:'+owner;
  const req=mode==='read'?os.get(key):mode==='delete'?os.delete(key):os.put(value,key);
  tx.oncomplete=()=>resolve(req.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Shared cache storage unavailable'));
 });
}
function stopConnectedCache(purge=false){
 stopSharedHints?.();stopSharedHints=null;
 const old=connectedCacheOwner;connectedCache?.invalidate();connectedCache=null;connectedCacheOwner='';clearInterval(connectedCacheTimer);connectedCacheTimer=null;
 window.removeEventListener('focus',resumeConnectedCache);window.removeEventListener('online',resumeConnectedCache);window.removeEventListener('offline',offlineConnectedCache);document.removeEventListener('visibilitychange',resumeConnectedCache);
 if(purge&&old)connectedCacheDisk(old,'delete').catch(()=>{});emitConnectedCache();
}
function offlineConnectedCache(){connectedCache?.invalidate();emitConnectedCache()}
// A personal Home consumes no shared data. Expire old grants normally and
// reauthorize on demand when opening Library, a shared shelf or a dialog.
function personalHomeOnly(){
 // The personal Add screen has no shared shelves. On-demand searches still refresh.
 if(tab==='add'&&!modal.open)return true;
 if(tab!=='home'||modal.open)return false;
 const view=document.querySelector('#app > .classic-dashboard');
 return !!view&&!view.querySelector('[data-ttc-shared-shelf]')&&
  !homeRowSelection(settings).some(row=>row.source!=='own');
}
function resumeConnectedCache(event){
 if(document.visibilityState==='hidden')return;
 if(personalHomeOnly())return;
 const cache=startConnectedCache();
 if(event?.type==='online')cache?.signal(true);
 else cache?.refresh(event?.type==='focus'||event?.type==='visibilitychange');
}
function startConnectedCache(){
 const owner=cloudUser?.uid;if(!owner||!cloudReady||auth?.currentUser?.uid!==owner)return null;
 if(connectedCache&&connectedCacheOwner===owner)return connectedCache;
 if(connectedCache)stopConnectedCache(true);
 connectedCacheOwner=owner;
 connectedCache=createConnectedCache({call:data=>connectionCall(data,owner),read:()=>connectedCacheDisk(owner,'read'),write:value=>connectedCacheDisk(owner,'write',value),active:()=>cloudReady&&cloudUser?.uid===owner&&auth?.currentUser?.uid===owner&&connectedCacheOwner===owner,online:()=>navigator.onLine!==false,homeRows:()=>homeRowSelection(settings),notify:emitConnectedCache});
 const cache=connectedCache;stopSharedHints=watchSharedHints(owner,cache);if(!personalHomeOnly())cache.refresh();
 connectedCacheTimer=setInterval(resumeConnectedCache,SHARED_CHECK_MS);window.addEventListener('focus',resumeConnectedCache);window.addEventListener('online',resumeConnectedCache);window.addEventListener('offline',offlineConnectedCache);document.addEventListener('visibilitychange',resumeConnectedCache);
 return cache;
}

function libraryMatches(b,f){
 const limited=typeof freeMobile==='function'&&freeMobile()||typeof readOnlyArchive==='function'&&readOnlyArchive();
 if(limited){
  if(b.sourceId||!['all','owned','physical','digital','read','borrowed','bookClub','ebook','audio','tbr','wishlist','favorites','signed','firstEdition','arc'].includes(f.mode||'all'))return false;
  f={search:f.search,mode:f.mode};
 }
 function addedInPeriod(value,period,now=new Date()){if(!period)return true;const stamp=typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)?new Date(value+'T00:00:00'):new Date(value);if(!Number.isFinite(stamp.getTime()))return false;const start=new Date(now.getFullYear(),now.getMonth(),now.getDate()),end=new Date(start);end.setDate(end.getDate()+1);if(period==='year')start.setMonth(0,1);else if(period==='lastyear'){start.setFullYear(start.getFullYear()-1,0,1);end.setFullYear(now.getFullYear(),0,1);end.setHours(0,0,0,0)}else if(period!=='today'){const days=Number(period);if(![3,7,30,90].includes(days))return false;start.setDate(start.getDate()-days+1)}return stamp>=start&&stamp<end}
 const v122QueryText=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}]/gu,' ').replace(/\s+/g,' ').trim();
 const mode=f.mode||'all',own=!b.sourceId,held=b.owned&&!b.borrowed;
 const matches=mode==='lendable'?own&&lendableCopy(b):mode==='wishlistMatches'?wishlistMatchesShared(b):mode==='digital'?b.owned&&!b.borrowed&&media(b)!=='physical':mode==='read'?own&&b.status==='Finished':mode==='borrowed'||mode==='bookClub'?own&&b[mode]===true:mode==='owned'?b.owned&&!b.borrowed:mode==='all'||mode==='favorites'&&own&&b.rating===5||mode==='arc'&&b.owned&&!b.borrowed&&b.arc===true||(['physical','ebook','audio'].includes(mode)?b.owned&&!b.borrowed&&media(b)===mode:['signed','firstEdition'].includes(mode)?b.owned&&!b.borrowed&&media(b)==='physical'&&b[mode]===true:b[mode]===true);
 const publication=Number(String(b.published||'').match(/\\b\\d{4}\\b/)?.[0]||0);const replacementKnown=b.replacementValue!==null&&b.replacementValue!==undefined&&b.replacementValue!==''&&Number.isFinite(Number(b.replacementValue));const query=v122QueryText(f.search||'');const haystack=(limited?[b.title,b.author,b.additionalAuthors]:[b.title,b.subtitle,b.author,b.additionalAuthors,b.publisher,b.genre,...bookGenres(b),b.isbn,b.asin,b.series,b.volume,b.edition,b.language,own&&held?b.shelf:'',own&&held?b.signedBy:'',own&&held?b.signingEvent:'',own?b.notes:'',own?b.quotes:'',b.sourceName]).map(v122QueryText).join(' ');return matches&&addedInPeriod(b.added,f.dateAdded)&&(!f.language||b.language===f.language)&&(!f.valuation||own&&held&&media(b)==='physical'&&(f.valuation==='valued'?replacementKnown:!replacementKnown))&&(!f.genre||genreLabels(b).includes(f.genre))&&(!f.status||own&&b.status===f.status)&&(!f.author||String(b.author||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()===String(f.author||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase())&&(!f.series||b.series===f.series)&&(!f.format||media(b)===f.format)&&(!f.year||String(b.published||'').match(/\b\d{4}\b/)?.[0]===f.year)&&(!f.feature||held&&b[f.feature]===true)&&haystack.includes(query);
}
function v122CompareLibrary(x,y,sort){if(sort==='finished')return readDate(y).localeCompare(readDate(x));if(sort==='recent')return String(y.added||'').localeCompare(String(x.added||''));if(sort==='updated')return String(y.updatedAt||y.added||'').localeCompare(String(x.updatedAt||x.added||''));if(sort==='oldest')return String(x.added||'').localeCompare(String(y.added||''));if(['rating','price','replacementValue','volume'].includes(sort)){const a=Number(x[sort]),b=Number(y[sort]),valid=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v));return (valid(x[sort])?0:1)-(valid(y[sort])?0:1)||(valid(x[sort])&&valid(y[sort])?b-a:0)}if(sort==='published')return String(y.published||'').localeCompare(String(x.published||''));return String(x[sort]||'').localeCompare(String(y[sort]||''))}
function libraryPage(rows,requestedPage=1){
 const size=25,total=rows.length,pages=Math.max(1,Math.ceil(total/size)),number=Number(requestedPage);
 const requested=Number.isFinite(number)?Math.max(1,Math.floor(number)):1,page=Math.min(pages,requested),offset=(page-1)*size;
 return {items:rows.slice(offset,offset+size),page,pages,total,start:total?offset+1:0,end:Math.min(total,offset+size),requested};
}
function libraryPageLinks(current,total){
 const pages=Number.isSafeInteger(total)&&total>0?total:1;
 const page=Number.isSafeInteger(current)?Math.max(1,Math.min(pages,current)):1;
 if(pages<=7)return Array.from({length:pages},(_,i)=>i+1);
 if(page<=4)return [1,2,3,4,5,null,pages];
 if(page>=pages-3)return [1,null,pages-4,pages-3,pages-2,pages-1,pages];
 return [1,null,page-1,page,page+1,null,pages];
}
function openContributorEditor(book,owner){
 if(!book?.sharedBookId||!book?.sharedRevision||!book?.sourceId||!owner||cloudUser?.uid!==owner)return;
 const keys=[['title','Title'],['subtitle','Subtitle'],['author','Author'],['publisher','Publisher'],['published','Publication Date'],...(media(book)==='audio'?[['narrator','Narrator'],['durationMinutes','Audiobook Duration']]:[['pages','Page Count']]),['genre','Genres'],['language','Language'],['edition','Edition']];
 if(modal.open)closeModal();
 modal.innerHTML='<div class="row spread"><h2>Edit Shared Book Details</h2><button type="button" class="secondary" data-cancel>Close</button></div><p class="muted">Contributor access allows editing public bibliographic metadata only. Ownership, ratings, lending status, series links, values, notes and photographs are protected.</p><form data-contributor-form>'+keys.map(([k,label])=>k==='durationMinutes'?'<strong>'+label+'</strong>'+durationInputs(book[k]):'<label>'+esc(label)+'<input name="'+k+'" '+(k==='pages'?'type="number" min="0" max="100000"':'maxlength="500"')+' value="'+esc(book[k]??'')+'"></label>').join('')+'<p data-status role="status"></p><button type="submit" data-confirm-action>Save Shared Details</button></form>';
 modal.showModal();
 const duration=modal.querySelector('[data-contributor-form] [data-time]');
 const timer=duration&&bindTimeFields(duration);
 const form=modal.querySelector('[data-contributor-form]'),status=form.querySelector('[data-status]'),save=form.querySelector('[type="submit"]');
 modal.querySelector('[data-cancel]').onclick=()=>closeModal();
 form.onsubmit=async e=>{
  e.preventDefault();if(cloudUser?.uid!==owner||auth.currentUser?.uid!==owner)return;
  const changes={};
  for(const [k] of keys){
   if(k==='durationMinutes'){
    const value=timer.read()||0;
    if(value!==Number(book[k]||0))changes[k]=value;
    continue;
   }
   const input=form.elements[k],value=k==='pages'?Number(input.value||0):String(input.value||'').trim(),original=k==='pages'?Number(book[k]||0):String(book[k]||'').trim();
   if(value!==original)changes[k]=value;
  }
  if(!Object.keys(changes).length)return status.textContent='No changes to save.';
  if(changes.title==='')return status.textContent='Book title cannot be blank.';
  if(navigator.onLine===false)return status.textContent='Connect to save contributor changes.';
  save.disabled=true;status.textContent='Saving shared details…';
  try{
   await connectionCall({action:'editMetadata',id:book.sourceId,bookId:book.sharedBookId,expectedRevision:book.sharedRevision,changes},owner);
   connectedCache?.invalidate();startConnectedCache()?.refresh(true);
   if(form.isConnected){closeModal();toast('Shared book details updated','success')}
  }catch(error){if(form.isConnected)status.textContent=error.message||'Could not update book. Refresh the shared library and retry.'}
  finally{if(form.isConnected)save.disabled=false}
 };
}

function library(){
 const limited=typeof freeMobile==='function'&&freeMobile()||typeof readOnlyArchive==='function'&&readOnlyArchive();
 if(limited){
  librarySource='own';
  libraryFilters={mode:libraryFilters.mode,search:libraryFilters.search||'',page:libraryFilters.page,
   sort:['title','author','recent'].includes(libraryFilters.sort)?libraryFilters.sort:'title'};
 }
 const owner=cloudUser?.uid,app=$('#app');
 app.innerHTML='<h2 class="library-picker-heading"><select id="librarySource" aria-label="Select library"><option value="own">'+esc(settings.libraryName||'My Personal Library')+'</option></select></h2><p id="librarySourceStatus" class="muted" role="status" hidden></p><div class="library-tool-row"><button id="openLending" class="secondary library-tool-tile" type="button" ><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h17m-5-4 5 4-5 4M21 17H4m5-4-5 4 5 4"/></svg><span>Borrowing &amp;<br>Lending</span></button><button id="openBookshelf" class="secondary library-tool-tile" type="button" ><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h4v16H3zM10 4h4v16h-4zM17 4l4-1 3 16-4 1z"/></svg><span>Bookshelf &amp;<br>Collections</span></button><button id="discoverWishlist" class="secondary library-tool-tile" type="button" disabled><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20S2 14 2 7a5 5 0 0110-1 5 5 0 0110 1c0 7-10 13-10 13Z"/></svg><span>Wishlist<br>Matches</span></button><button id="openCollectionIntelligence" class="secondary library-tool-tile" type="button"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 19V11m8 8V4m8 15v-7M2 21h20"/></svg><span>Collection<br>Health</span></button></div><button id="retrySharedBooks" class="secondary" type="button" hidden>Retry Shared Books</button><div id="libraryToolbar" class="toolbar"></div><div id="results"></div>';
 if(limited)app.querySelector('.library-tool-row').classList.add('free-tools');
 if(!cloudReady){$('#openLending').hidden=true;$('#discoverWishlist').hidden=true}
 $('#openLending').onclick=()=>openLending(libraryFilters.mode==='lendable'?'lending':'borrowing');$('#openBookshelf').onclick=()=>openOrganization('shelves');$('#openCollectionIntelligence').onclick=()=>limited?go('more','health'):globalThis.TTCCollectionIntelligence?.open?.();
 const picker=$('#librarySource'),toolbar=$('#libraryToolbar'),status=$('#librarySourceStatus'),results=$('#results');
 let connections=[],rows=[],generation=0,rowsPending=false;
 const alive=()=>picker.isConnected&&cloudUser?.uid===owner;
 const controls=['search','mode','sort','genre','status','series','format','year','feature','language'];
 const options=(items)=>items.map(([v,l])=>'<option value="'+esc(v)+'">'+esc(String(l).replace(/(^|[\s/-])([a-z])/g,(_,p,c)=>p+c.toUpperCase()))+'</option>').join('');
 const unique=(values,selected)=>[...new Set([...values,selected].filter(Boolean))].sort((a,b)=>String(a).localeCompare(String(b))).map(v=>[v,v]);
 const modes=[['all','All Books'],['owned','All Owned Books'],['physical','Owned Physical Books'],['digital','Owned Digital Books'],['read','Finished Books'],['borrowed','Borrowed Books'],['lendable','Lendable Books'],['bookClub','Book Club'],['ebook','Owned eBooks'],['audio','Owned Audiobooks'],['tbr','To Be Read'],['wishlist','Wishlist'],['favorites','Favorites'],['signed','Signed Copies'],['firstEdition','First Editions'],['arc','Advance Reader Copies (ARCs)']];
 function renderFilters(){
  const viewSource=librarySource,privateOnly=viewSource==='own',selected=connections.find(c=>c.id===viewSource),scopes=selected?.collections||['owned','tbr','wishlist'];
  const available=modes.filter(([v])=>limited?v!=='lendable':privateOnly||!['read','borrowed','bookClub','lendable'].includes(v)&&(v==='all'||v==='tbr'&&scopes.includes('tbr')||v==='wishlist'&&scopes.includes('wishlist')||v!=='favorites'&&!['tbr','wishlist'].includes(v)&&scopes.includes('owned')));
  if(!privateOnly)available.push(['wishlistMatches','Wishlist Matches']);
  if(limited){
   toolbar.innerHTML='<input id="search" aria-label="Search books" placeholder="Search title or author"><select id="mode" aria-label="Collection">'+options(available)+'</select>'+
    '<select id="sort" aria-label="Sort">'+options([['title','Title A–Z'],['author','Author A–Z'],['recent','Recently Added']])+'</select>'+
    '<button type="button" class="secondary" id="clearLibraryFilters">Clear Filters</button>';
  }else toolbar.innerHTML='<input id="search" aria-label="Search books" placeholder="Search title, author, genre, ISBN…"><select id="mode" aria-label="Collection">'+options(available)+'</select><select id="sort" aria-label="Sort">'+options([['title','Title A–Z'],['author','Author A–Z'],['published','Publication Date'],['volume','Series Volume'],['recent','Recently Added'],['oldest','Oldest Added'],['updated','Recently Updated'],...(privateOnly?[['finished','Recently Read'],['rating','Highest Rated'],['price','Purchase Price'],['replacementValue','Replacement Value']]:[])])+'</select><select id="genre" aria-label="Genre">'+options([['','All genres'],...unique(rows.flatMap(genreLabels),libraryFilters.genre)])+'</select><select id="series" aria-label="Series">'+options([['','All series'],...unique(rows.map(b=>b.series),libraryFilters.series)])+'</select><select id="format" aria-label="Format">'+options([['','All formats'],['physical','Physical'],['ebook','eBook'],['audio','Audiobook']])+'</select><select id="year" aria-label="Publication year">'+options([['','All Years'],...unique(rows.map(b=>String(b.published||'').match(/\b\d{4}\b/)?.[0]),libraryFilters.year)])+'</select><select id="feature" aria-label="Edition features">'+options([['','All editions'],['signed','Signed copies'],['firstEdition','First editions'],['arc','ARCs']])+'</select>'+(privateOnly?'<select id="status" aria-label="Reading status">'+options([['','All reading statuses'],...['Not started','Reading','Finished','Did not finish'].map(s=>[s,s])])+'</select>':'')+'<select id="language" aria-label="Language">'+options([['','All Languages'],...unique(rows.map(b=>b.language),libraryFilters.language)])+'</select>' + '<button type="button" class="secondary" id="clearLibraryFilters">Clear Filters</button>';
  delete libraryFilters.valuation;delete libraryFilters.dateAdded;
  if(libraryFilters.author){if(!libraryFilters.search)libraryFilters.search=libraryFilters.author;delete libraryFilters.author}
  for(const k of controls){
   const el=toolbar.querySelector('#'+k);if(!el)continue;
   el.value=libraryFilters[k]??el.options?.[0]?.value??'';
   if(el.tagName==='SELECT'&&el.selectedIndex<0)el.selectedIndex=0;
  }
  function update({resetPage=false,page:requestedPage,scroll=false}={}){
   if(!alive()||librarySource!==viewSource)return;
   const f={...libraryFilters};for(const k of controls){const el=toolbar.querySelector('#'+k);if(el)f[k]=el.value}
   const matchOrigin=f.matchOrigin&&rows.find(b=>sameMatchingReference(matchingReference(b),f.matchOrigin));
   const filtered=rows.filter(b=>(!f.notificationBookId||b.sharedRecordId===f.notificationBookId)&&libraryMatches(b,f)&&(f.sort!=='finished'||readDate(b))&&(!f.matchSharedOnly||!!b.sourceId||matchOrigin&&manuallyMatched(matchOrigin,b))&&(!f.matchAuthorKey||String(f.matchAuthorKey).split(',').map(sharedAuthorKey).some(a=>String(b.author||'').split(',').map(sharedAuthorKey).includes(a)))&&(!f.matchBookIsbn&&!f.matchBookWork&&!f.matchOrigin||((f.matchBookIsbn&&discoveryIdentity(b).isbn===f.matchBookIsbn)||(f.matchBookWork&&discoveryIdentity(b).work===f.matchBookWork))||matchOrigin&&manuallyMatched(matchOrigin,b))&&(!matchOrigin||b!==matchOrigin));
   filtered.sort((x,y)=>v122CompareLibrary(x,y,f.sort));
   const page=libraryPage(filtered,resetPage?1:requestedPage??libraryFilters.page),matchSources=wishlistMatchSources(rows,connections),ownershipIndex=sharedOwnershipIndex();
   libraryFilters={...f,page:rowsPending&&!resetPage&&requestedPage==null?page.requested:page.page};
   const draw=++generation,current=()=>alive()&&generation===draw&&librarySource===viewSource;
   const pageLinks=libraryPageLinks(page.page,page.pages).map(number=>number===null?'<span class="library-page-ellipsis" aria-hidden="true">…</span>':'<button type="button" class="secondary" data-library-page="'+number+'" aria-label="Page '+number+' Of '+page.pages+'"'+(number===page.page?' aria-current="page"':'')+'>'+number+'</button>').join('');
   results.innerHTML='<div class="library-pagination" role="navigation" aria-label="Library Results Pages" tabindex="-1"><div class="library-page-actions"><button type="button" class="secondary library-page-direction" data-library-page="previous" aria-label="Previous" '+(page.page===1?'disabled':'')+'><span class="library-page-direction-label">Previous</span><span class="library-page-direction-icon" aria-hidden="true">‹</span></button><div class="library-page-numbers" role="group" aria-label="Choose Page">'+pageLinks+'</div><button type="button" class="secondary library-page-direction" data-library-page="next" aria-label="Next" '+(page.page===page.pages?'disabled':'')+'><span class="library-page-direction-label">Next</span><span class="library-page-direction-icon" aria-hidden="true">›</span></button></div><p class="library-page-range" role="status" aria-live="polite" aria-atomic="true">Showing '+page.start+'–'+page.end+' Of '+page.total+' Books</p></div><div class="library-page-books">'+page.items.map(b=>b.sourceId?connectedBookRow(b,matchSources(b),connections.find(c=>c.id===b.sourceId),ownershipIndex):bookRow(b).replace('</strong>','</strong>'+(viewSource==='all'?'<small class="connected-owner">'+esc(settings.libraryName||'My Personal Library')+' · Your library</small>':''))).join('')+(!page.total?'<div class="empty">'+(rowsPending?'Loading Books…':'No Results Found!')+'</div>':'')+'</div>';
   if(!page.total)results.querySelector('.library-pagination')?.remove?.();
   for(const button of results.querySelectorAll('[data-library-page]'))button.onclick=()=>{
    if(!current()||button.disabled)return;
    const action=button.dataset.libraryPage,target=action==='previous'?page.page-1:action==='next'?page.page+1:Number(action);
    if(Number.isSafeInteger(target)&&target>=1&&target<=page.pages&&target!==page.page)update({page:target,scroll:true});
   };
   const shared=page.items.filter(b=>b.sourceId);
   results.querySelectorAll('.connected-book').forEach((card,i)=>{
    const b=shared[i];if(!b)return;
    if(f.notificationBookId&&b.sharedRecordId===f.notificationBookId)card.open=true;
    const actions=document.createElement('div');actions.className='discovery-actions';
    if(wishlistMatchesShared(b)){const match=document.createElement('p');match.className='muted';match.textContent=books.some(w=>w.wishlist&&discoveryMatch(w,b)==='edition')?'Wishlist match · exact ISBN':'Wishlist match · title and author (edition may differ)';actions.append(match)}
    for(const [kind,label] of [['tbr','Add to My TBR'],['wishlist','Add to My Wishlist']]){
     const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent=label;button.setAttribute('data-confirm-action','');
     button.onclick=async()=>{if(!current())return;button.disabled=true;try{const msg=await addSharedToList(b,kind,owner);if(!current())return;toast(msg,'success');rows=rows.filter(x=>x.sourceId).concat(viewSource==='all'?books:[]);update()}catch(e){if(current())alert(e.message||'Unable to add book.')}finally{if(current())button.disabled=false}};
     actions.append(button);
    }
    if(b.loanBookId){
     const info=document.createElement('p');info.className='muted';info.textContent=b.loanAvailability==='available'?'Available to borrow':'Copy reserved or on loan';actions.prepend(info);
     if(b.loanAvailability==='available'){
      const borrow=document.createElement('button');borrow.type='button';borrow.textContent='Request to Borrow';borrow.setAttribute('data-confirm-action','');
      borrow.onclick=async()=>{if(!current())return;borrow.disabled=true;try{if(await requestSharedLoan(b,owner)&&current()){b.loanAvailability='reserved';update()}}catch(e){if(current())alert(e.message||'Unable to request this copy.')}finally{if(current())borrow.disabled=false}};
      actions.append(borrow);
     }
    }
    if(b.sharedBookId&&b.sharedRevision&&connections.find(c=>c.id===b.sourceId)?.role==='contributor'){
     const edit=document.createElement('button');edit.type='button';edit.className='secondary';edit.textContent='Edit Shared Book Details';
     edit.onclick=()=>openContributorEditor(b,owner);actions.append(edit);
    }
    card.append(actions);
   });
   if(scroll){const pager=results.querySelector('.library-pagination');pager?.focus?.({preventScroll:true});requestAnimationFrame(()=>{if(current())results.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})})}
  }
  for(const k of controls){const el=toolbar.querySelector('#'+k);if(el)el[k==='search'?'oninput':'onchange']=()=>{if(el.isConnected)update({resetPage:true})}}
  const searchField=toolbar.querySelector('#search');
  if(searchField){
   searchField.setAttribute('enterkeyhint','search');
   searchField.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();searchField.blur();update({resetPage:true,scroll:true})}};
   searchField.setAttribute('autocorrect','off');searchField.setAttribute('autocapitalize','off');searchField.setAttribute('autocomplete','off');searchField.spellcheck=false;searchField.onfocus=()=>{if(searchField.value&&!searchField.dataset.ttcRestoreFocus){searchField.value='';searchField.dispatchEvent(new Event('input',{bubbles:true}))}};
    const suggestions=document.createElement('div');suggestions.className='ttc-search-suggestions';suggestions.hidden=true;searchField.after(suggestions);
    let timer=0;
    async function suggest(){if(!alive()||!searchField.isConnected)return;const q=searchField.value.trim().toLowerCase();suggestions.replaceChildren();suggestions.hidden=q.length<2;if(suggestions.hidden)return;
     const candidates=new Map();
     const availableRows=limited?rows:[...rows,...books,...authorizedMatchingRows()];
     for(const b of availableRows){
      for(const [label,kind] of [[b.title,'Book Title'],...String(b.author||'').split(',').map(a=>[a.trim(),'Author'])]){
       if(!label||!label.toLowerCase().includes(q))continue;const key=kind+':'+label.toLowerCase();if(!candidates.has(key))candidates.set(key,{label,kind,source:b.sourceId||'own',inScope:rows.some(x=>x.id===b.id&&x.sourceId===b.sourceId)})
      }
     }
     const matches=[...candidates.values()].sort((a,b)=>Number(!a.label.toLowerCase().startsWith(q))-Number(!b.label.toLowerCase().startsWith(q))||a.kind.localeCompare(b.kind)||a.label.localeCompare(b.label)).slice(0,8);
     for(const m of matches){const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent=m.label+' · '+m.kind;button.onpointerdown=e=>e.preventDefault();button.onclick=()=>{searchField.value=m.label;suggestions.hidden=true;searchField.blur();if(!m.inScope){libraryFilters={search:m.label,mode:'all'};librarySource=m.source||'own';loadBooks(false);requestAnimationFrame(()=>document.getElementById('results')?.scrollIntoView({block:'start',behavior:'smooth'}))}else update({resetPage:true,scroll:true})};suggestions.append(button)}suggestions.hidden=!matches.length;
     if(!limited&&q.length>=3&&navigator.onLine!==false){const found=await ttcCatalogLookup(q,'auto','',null);if(!alive()||!searchField.isConnected||searchField.value.trim().toLowerCase()!==q||document.activeElement!==searchField)return;for(const hit of found.slice(0,4)){const label=hit.book.title;if(!label||candidates.has('Book Title:'+label.toLowerCase()))continue;const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent=label+' · TTC Catalog';button.onpointerdown=e=>e.preventDefault();button.onclick=()=>{go('add');const query=$('#query');if(query){query.value=hit.book.isbn||label;$('#lookupMode').value=hit.book.isbn?'isbn':'title';$('#lookupMode').onchange?.();lookup(query.value,$('#lookupMode').value)}};suggestions.append(button)}suggestions.hidden=!suggestions.children.length}
    }
    searchField._ttcSuggest=()=>{clearTimeout(timer);timer=setTimeout(()=>suggest().catch(()=>{}),300)};searchField.addEventListener('input',searchField._ttcSuggest);searchField.addEventListener('blur',()=>setTimeout(()=>{if(suggestions.isConnected&&!suggestions.contains(document.activeElement))suggestions.hidden=true},150));
    searchField.addEventListener('keydown',e=>{if(e.key==='Escape'||e.key==='Enter'){clearTimeout(timer);suggestions.hidden=true}});
  }
  const clear=toolbar.querySelector('#clearLibraryFilters');clear.onclick=()=>{if(!alive()||!clear.isConnected)return;libraryFilters={};renderFilters()};update();
 }
 function setTitle(){const selected=connections.find(c=>c.id===librarySource);document.querySelector('header small').textContent=librarySource==='all'?'All Accessible Libraries':selected?.libraryName||settings.libraryName||'My Personal Library'}
 const cache=startConnectedCache();
 function loadBooks(reset=false){
  if(!alive())return;
  const state=cache?.snapshot()||{connections:[],entries:[],ready:!cloudReady,error:cloudReady};
  const next=state.connections.filter(c=>c.direction==='incoming'&&c.status==='accepted'&&c.collections.some(k=>['owned','tbr','wishlist'].includes(k)));
  const changed=!equalCanonical(connections,next);connections=next;
  $('#discoverWishlist').disabled=!connections.some(c=>c.collections.includes('owned'));
  const allowed=['own',...(connections.length?['all']:[]),...connections.map(c=>c.id)];
  if(state.ready&&!allowed.includes(librarySource)){librarySource='own';libraryFilters={};reset=true}
  if(changed||reset||picker.options.length===1&&connections.length){picker.innerHTML='<optgroup label="My Library">'+options([['own',settings.libraryName||'My Personal Library']])+'</optgroup>'+(connections.length?'<optgroup label="Connected Libraries">'+options(connections.map(c=>[c.id,c.libraryName]))+'</optgroup>'+options([['all','All Accessible Libraries']]):'');picker.value=librarySource}
  setTitle();
  const source=librarySource,selected=source==='own'?[]:source==='all'?connections:connections.filter(c=>c.id===source),entries=state.entries.filter(e=>selected.some(c=>c.id===e.id));
  const fresh=(source==='own'||source==='all'?[...books]:[]).concat(entries.flatMap(e=>e.rows||[]));
  const waiting=source!=='own'&&(!state.ready||selected.some(c=>!entries.some(e=>e.id===c.id))||entries.some(e=>e.rows===null&&!e.failed));
  const failed=state.error||entries.some(e=>e.failed),partial=entries.some(e=>e.partial),pendingChanged=rowsPending!==waiting;rowsPending=waiting;
  if(libraryFilters.notificationBookId&&state.ready&&!waiting&&!failed&&!fresh.some(b=>b.sharedRecordId===libraryFilters.notificationBookId)){delete libraryFilters.notificationBookId;libraryFilters.sort='recent';reset=true;}
  const activeSearch=toolbar.querySelector('#search'),restoreSearch=activeSearch&&document.activeElement===activeSearch&&!reset&&!changed?{start:activeSearch.selectionStart,end:activeSearch.selectionEnd}:null;const openKeys=new Set([...results.querySelectorAll('details[open]')].map(d=>d.querySelector('summary')?.textContent));
  if(reset||changed||pendingChanged||!equalCanonical(rows,fresh)||!toolbar.children.length){
   // A null shared entry means authorization is pending. Never render prior shared records until access is reverified.
   rows=fresh;renderFilters();if(restoreSearch){const field=toolbar.querySelector('#search');if(field){field.dataset.ttcRestoreFocus='1';field.focus({preventScroll:true});delete field.dataset.ttcRestoreFocus;try{field.setSelectionRange(restoreSearch.start,restoreSearch.end)}catch{}field._ttcSuggest?.()}}results.querySelectorAll('details').forEach(d=>{if(openKeys.has(d.querySelector('summary')?.textContent))d.open=true})
  }
  status.hidden=!(waiting||failed||partial);status.textContent=(source==='own'?'Your own collection':source==='all'?'Your books and connected libraries':shareChoices.filter(([k])=>selected[0]?.collections.includes(k)).map(([,l])=>l).join(', '))+(waiting?' · Loading shared books…':'')+(failed?' · Shared access or books unavailable. Automatic retry pending.':'')+(partial?' · Results limited to 10,000 books per library.':'');
  $('#retrySharedBooks').hidden=!failed;
 }
 $('#discoverWishlist').onclick=()=>{if(!alive()||!connections.length)return;librarySource='all';picker.value='all';libraryFilters={mode:'wishlistMatches'};loadBooks(true)};
 $('#retrySharedBooks').onclick=()=>cache?.refresh(true);
 picker.onchange=()=>{if(!alive())return;librarySource=picker.value;libraryFilters={};loadBooks(true)};
 loadBooks(true);
 if(cache){watchConnectedCache(()=>{if(!alive())return false;loadBooks();return true});cache.refresh()}
}

let rapid={added:0,duplicates:0,review:0},rapidActive=false,lookupSequence=0;
function rapidSummary(){const el=document.getElementById('rapidProgress');if(el){el.hidden=!rapid.added&&!rapid.duplicates&&!rapid.review;el.textContent=rapid.added+' Added · '+rapid.duplicates+' Duplicate · '+rapid.review+' Unmatched'}if(!cloudUser?.uid)return;try{const key='ttc-rapid-progress:'+cloudUser.uid;if(rapidActive)localStorage.setItem(key,JSON.stringify(rapid));else localStorage.removeItem(key)}catch{}}
function endRapid(){if(rapidActive){stopScan();rapidActive=false;rapidSummary()}}
let addBookScanner=null;
function nextRapidScan(){
 if(modal.open)closeModal();
 if(tab==='add'&&rapidActive)addBookScanner?.open();
}
// Keep one toggle outside the viewfinder. Only the viewfinder swaps its contents.
function mountBookScanner(){
 const app=$('#app'),stage=$('#addBookStage'),container=$('#singleBookScan'),out=$('#lookupResults');
 const form=$('#lookup'),query=$('#query'),mode=$('#lookupMode');
 const toggle=$('#rapidToggle'),panel=$('#rapidPanel'),hint=$('#rapidHint');
 const owner=cloudUser?.uid,nav=$('#nav'),header=document.querySelector('body>header');
 const shell=app.closest('#ios-scroll-shell,#android-scroll-shell');
 const current=()=>stage.isConnected&&tab==='add'&&cloudUser?.uid===owner;
 let scanning=false,generation=-1;
 function fit(){
  const space=shell?shell.clientHeight:Math.min(window.innerHeight,nav?.getBoundingClientRect().top||window.innerHeight)-(header?.getBoundingClientRect().height||0);
  app.style.setProperty('--add-height',Math.floor(space)+'px');
 }
 const sizes=new ResizeObserver(fit);
 for(const el of [shell,nav,header])if(el)sizes.observe(el);
 window.addEventListener('resize',fit);fit();
 function stop(){
  if(scanning){scanning=false;if(generation===scanGeneration)stopScan()}
  container.replaceChildren();
 }
 function idle(message=''){
  stop();
  if(!current())return;
  panel.hidden=freeScansFull();
  toggle.textContent='Open Scanner';
  hint.textContent=message||'Camera Off';
  container.innerHTML='<div class="scan-preview rapid-idle" aria-hidden="true"><div class="scan-guide"><span class="isbn-placeholder"></span><i></i></div></div>';
 }
 function close(){
  endRapid();idle();
 }
 function open(){
  if(!current()||scanning||document.hidden||document.querySelector('dialog[open]'))return;
  if(freeScansFull()){panel.hidden=true;return alert(freeScanLimitMessage)}
  if(freeMobile()&&books.length>=freeMobileLimits.books)return alert(freeBookLimitMessage);
  lookupSequence++;out.replaceChildren();
  if(!navigator.mediaDevices?.getUserMedia)return idle('Camera unavailable. Try manual entry.');
  if(!rapidActive)rapid={added:0,duplicates:0,review:0};
  rapidActive=true;rapidSummary();scanning=true;
  toggle.textContent='Close Scanner';hint.textContent='Align The ISBN Barcode';
  startScan({container,inline:true,claim:id=>{generation=id},failed:()=>{if(current()&&scanning&&generation===scanGeneration){endRapid();idle('Camera unavailable. Check camera access.')}},finish:isbn=>{
   if(!current()||!scanning||generation!==scanGeneration)return;
   if(!isbn)return close();
   idle();
   query.value=isbn;query.dataset.scannedIsbn=isbn;mode.value='isbn';mode.onchange?.();
   if(books.some(b=>b.isbn&&normISBN(b.isbn)===isbn))rapid.duplicates++;
   rapidSummary();out.textContent='Looking up ISBN…';
   lookup(isbn,'isbn','',isbn,true);
  }});
 }
 toggle.onclick=()=>scanning?close():open();
 addBookScanner={open,stage};
 const suspend=()=>{if(scanning)close()};
 form.addEventListener('focusin',suspend);
 form.addEventListener('input',suspend);
 form.addEventListener('submit',suspend,true);

 $('.add-book-actions').addEventListener('click',suspend,true);
 document.addEventListener('visibilitychange',suspend);
 window.addEventListener('pagehide',suspend);
 const observer=new MutationObserver(()=>{
  if(!current()){
   if(addBookScanner?.stage===stage)addBookScanner=null;
   observer.disconnect();sizes.disconnect();window.removeEventListener('resize',fit);
   document.removeEventListener('visibilitychange',suspend);window.removeEventListener('pagehide',suspend);
   if(scanning&&generation===scanGeneration){stop();endRapid()}
  }else if(document.querySelector('dialog[open]')||out.childNodes.length)suspend();
 });
 observer.observe(app,{childList:true});observer.observe(out,{childList:true});
 observer.observe(document.body,{attributes:true,subtree:true,attributeFilter:['open']});
 idle();
}
function add(){
 if(readOnlyArchive())return renderAnnualArchive();
 if(freeMobile()&&books.length>=freeMobileLimits.books){
  $('#app').innerHTML='<h2 class="ttc-compact-page-heading">Add A Book</h2><div class="card"><p>'+esc(freeBookLimitMessage)+'</p><button type="button" id="openFullLibrary">View Library</button></div>';
  addFreeScanLabel($('#app .ttc-compact-page-heading'),true);
  $('#openFullLibrary').onclick=()=>showList('all');return;
 }
 $('#app').innerHTML=`<h2 class="ttc-compact-page-heading">Add A Book</h2><div class="card" id="onlineBookLookup"><h3>Find A Book Online</h3><form id="lookup"><select id="lookupMode"><option value="auto">Automatic search</option><option value="isbn">ISBN</option><option value="title">Title</option><option value="title-author">Title and author</option><option value="author">Author</option><option value="asin">ASIN</option></select><div class="isbn-query-wrap"><input id="query" aria-label="Search query" required placeholder="ISBN, title, author, ASIN or link"><span id="queryISBNStatus" class="isbn-query-status" role="status" hidden></span></div><input id="queryAuthor" aria-label="Author" placeholder="Author" hidden><p class="lookup-submit"><button>Search Book Databases</button></p></form><p id="rapidProgress" role="status"></p></div><div class="add-book-actions"><button type="button" class="secondary" onclick="editBook(null)">Enter Book Manually</button><button type="button" class="secondary" onclick="editSeriesSet()">Add Series / Boxed Set</button></div><div id="addBookStage"><div id="lookupResults"></div><section id="rapidPanel" class="card" aria-label="Rapid Scan"><h3>Rapid Scan</h3><p id="rapidHint" class="muted" role="status"></p><div id="singleBookScan"></div><button type="button" class="secondary" id="rapidToggle" aria-controls="singleBookScan">Open Scanner</button></section></div>`;const mode=$('#lookupMode'),author=$('#queryAuthor'),query=$('#query');query.setAttribute('enterkeyhint','search');author.setAttribute('enterkeyhint','search');attachISBNScanIcon(query,null,()=>addBookScanner?.open());
 query.addEventListener('input',endRapid);mode.addEventListener('change',endRapid);
 $('.add-book-actions').addEventListener('click',endRapid,true);
 if(freeMobile()){
  mode.querySelector('[value="asin"]').remove();
  mode.querySelector('[value="isbn"]').hidden=true;
  query.placeholder='Title or author';
  query.addEventListener('input',()=>{if(mode.value==='isbn'&&!query.dataset.scannedIsbn){mode.value='auto';mode.onchange?.()}});
  $('.add-book-actions button:last-child').remove();
 }
 const isbnIndicator=$('#queryISBNStatus');
 function updateQueryISBN(){
  const id=searchIdentifier(query.value.trim(),mode.value);
  const asin=mode.value==='asin'||mode.value==='auto'&&id?.field==='amazon'&&!freeMobile();
  const enabled=mode.value==='isbn'||asin;
  isbnIndicator.hidden=!enabled;
  query.classList.toggle('isbn-query-active',enabled);
  isbnIndicator.classList.remove('isbn-valid');
  isbnIndicator.removeAttribute('aria-label');
  if(asin){
   const code=id?.field==='amazon'?id.value:query.value;
   const search=activeBookSearch;
   const match=search?.out===$('#lookupResults')&&searchCurrent(search)&&search.identifier?.field==='amazon'&&
    search.results.find(b=>b.asin===id?.value&&asinState(b)==='verified');
   isbnIndicator.innerHTML=asinMark(asinState(match||{asin:code}));
   return;
  }
  const valid=/^[0-9Xx\s-]+$/.test(query.value)&&validISBN(cleanISBN(query.value));
  isbnIndicator.textContent=valid?'✓':'✕';
  isbnIndicator.classList.toggle('isbn-valid',valid);
  isbnIndicator.setAttribute('aria-label',valid?'Valid ISBN':'Incomplete or invalid ISBN');
 }
 $('#lookupResults').addEventListener('asinchange',updateQueryISBN);
 query.addEventListener('input',updateQueryISBN);updateQueryISBN();for(const field of [query,author])field.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();field.blur();$('#lookup').requestSubmit()}});mode.onchange=()=>{const both=mode.value==='title-author';author.hidden=!both;author.required=both;query.placeholder=both?'Book title':freeMobile()?(mode.value==='isbn'?'Scanned ISBN':'Title or author'):'ISBN, title, author, ASIN or link';updateQueryISBN()};$('#lookup').onsubmit=e=>{e.preventDefault();if(document.activeElement===query||document.activeElement===author)document.activeElement.blur();lookup(query.value,mode.value,author.hidden?'':author.value,query.dataset.scannedIsbn)};
rapidSummary();mountBookScanner()}
function cleanISBN(s){return String(s).replace(/[^0-9X]/gi,'').toUpperCase()}
function validISBN(s){if(/^97[89]\d{10}$/.test(s))return [...s].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10===0;if(/^\d{9}[\dX]$/.test(s))return [...s].reduce((a,c,i)=>a+(c==='X'?10:Number(c))*(10-i),0)%11===0;return false}
function normISBN(s){s=cleanISBN(s);if(s.length===10&&validISBN(s)){let p='978'+s.slice(0,9);return p+((10-[...p].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10)%10)}return s}
let googleBooksRetryAt=0;
function googleBooksConfigured(){
 return typeof globalThis.TTC_GOOGLE_BOOKS_API_KEY==='string'&&!!globalThis.TTC_GOOGLE_BOOKS_API_KEY.trim();
}
const pendingCatalogRequests=new Map(),catalogRetryAt=new Map();
async function fetchJSON(url){
 const request=new URL(url);
 const googleBooks=request.origin==='https://www.googleapis.com'&&request.pathname.startsWith('/books/v1/');
 if(googleBooks){
  if(!googleBooksConfigured()||Date.now()<googleBooksRetryAt)throw Error('Google Books API unavailable');
  request.searchParams.set('key',globalThis.TTC_GOOGLE_BOOKS_API_KEY.trim());
 }
 if(Date.now()<(catalogRetryAt.get(request.origin)||0))throw Error('Catalog temporarily limited');
 const key=request.href;
 if(pendingCatalogRequests.has(key))return pendingCatalogRequests.get(key);
 const job=(async()=>{
  for(let attempt=0;attempt<2;attempt++){
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),7000);
   try{
    const response=await fetch(key,{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer'});
    if(response.ok)return await response.json();
    if(response.status===429||response.status===503&&response.headers?.get('Retry-After')){
     const after=response.headers?.get('Retry-After');
     const seconds=after&&/^\d+$/.test(after)?Number(after):(Date.parse(after)-Date.now())/1000;
     const until=Date.now()+1000*(Number.isFinite(seconds)?Math.max(1,Math.min(seconds,86400)):300);
     if(googleBooks)googleBooksRetryAt=until;
     else catalogRetryAt.set(request.origin,until);
    }
    throw Object.assign(Error('Catalog unavailable'),{status:response.status});
   }catch(error){
    // One retry for a dropped connection or transient server error. Never
    // retry a quota rejection, a timed-out request or a malformed response.
    if(attempt||controller.signal.aborted||globalThis.navigator?.onLine===false||(googleBooks&&Date.now()<googleBooksRetryAt)||
       Date.now()<(catalogRetryAt.get(request.origin)||0)||
       !(error instanceof TypeError||[502,503,504].includes(error.status)))throw error;
   }finally{clearTimeout(timer)}
   await new Promise(resolve=>setTimeout(resolve,350));
  }
 })();
 pendingCatalogRequests.set(key,job);
 try{return await job}finally{pendingCatalogRequests.delete(key)}
}
const SEARCH_PAGE_SIZE=10,SEARCH_FETCH_SIZE=20;
let activeBookSearch=null;
function cleanSearchText(s){return String(s||'').normalize('NFKD').replace(/\p{M}+/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()}
function mergeSearchBooks(results,rows){
 for(const b of rows){
  if(!b.title)continue;
  const match=results.find(x=>{
   if(x.isbn&&b.isbn)return normISBN(x.isbn)===normISBN(b.isbn);
   if(x.googleVolumeId&&b.googleVolumeId)return x.googleVolumeId===b.googleVolumeId;
   if(x.editionKey&&b.editionKey)return x.editionKey===b.editionKey;
   if(x.workKey&&b.workKey)return x.workKey===b.workKey;
   if(x.isbn||b.isbn||x.editionKey||b.editionKey||x.googleVolumeId||b.googleVolumeId||x.workKey||b.workKey)return false;
   return cleanSearchText(x.title)===cleanSearchText(b.title)&&cleanSearchText(x.author)===cleanSearchText(b.author)
    &&String(x.format||'')===String(b.format||'')&&String(x.published||'')===String(b.published||'');
  });
  if(match){
   if(b.cover)catalogImageChoices.set(match,[...new Set([...imageChoices(match),...imageChoices(b)])]);
   for(const k in b)if(!match[k])match[k]=b[k];
  }else results.push(b);
 }
}
function catalogCoverURL(value) {
 try {
  const url=new URL(value);
  if (url.protocol==='http:') url.protocol='https:';
  return url.protocol==='https:' && !url.username && !url.password ? url.href : '';
 } catch { return ''; }
}

function bestGoogleCover(links={}) {
 for (const key of ['extraLarge','large','medium','small','thumbnail','smallThumbnail']) {
  const url=catalogCoverURL(links?.[key]);
  if (url) return url;
 }
 return '';
}

function largerCatalogCover(value) {
 const safe=catalogCoverURL(value);
 if (!safe) return '';
 const url=new URL(safe);
 if (url.hostname==='covers.openlibrary.org') url.pathname=url.pathname.replace(/-[SM]\.jpg$/i,'-L.jpg');
 if (url.hostname==='books.google.com' && url.pathname==='/books/content' && url.searchParams.get('img')==='1') {
  // Google's zoom selects an asset. Keeping the thumbnail asset and asking for
  // its original width also works when the large-zoom asset is a placeholder.
  if (url.searchParams.get('zoom')==='5') url.searchParams.set('zoom','1');
  url.searchParams.set('w','1000');
 }
 return url.href;
}

// Trim only uninterrupted, nearly white or transparent padding with a visible
// artwork boundary on the inside. Leave pale designs and uncertain edges whole.
function catalogCoverFrame(pixels,width,height) {
 const ink=(x,y)=>{
  const i=4*(y*width+x);
  return pixels[i+3]>12 && Math.min(pixels[i],pixels[i+1],pixels[i+2])<248;
 };
 function margin(vertical,reverse) {
  const across=vertical?height:width, depth=vertical?width:height;
  const limit=Math.floor(depth*.22);
  for (let d=0;d<=limit;d++) {
   let marks=0;
   const at=reverse?depth-1-d:d;
   for (let p=0;p<across;p++) if (vertical?ink(at,p):ink(p,at)) marks++;
   if (marks) return d>=3 && marks>=across*.33 ? d-1 : 0;
  }
  return 0;
 }
 const x=margin(true,false), y=margin(false,false);
 const right=margin(true,true), bottom=margin(false,true);
 if (!(x || y || right || bottom)) return null;
 return {x,y,w:width-x-right,h:height-y-bottom,width,height};
}

function readCatalogImage(src,cors=false) {
 return new Promise((resolve,reject)=>{
  const image=new Image();
  const timer=setTimeout(()=>{image.onload=image.onerror=null;image.removeAttribute('src');reject(Error('Cover timed out'));},5000);
  image.onload=()=>{clearTimeout(timer);resolve(image)};
  image.onerror=()=>{clearTimeout(timer);reject(Error('Cover unavailable'))};
  if (cors) image.crossOrigin='anonymous';
  image.src=src;
 });
}

async function catalogImagePixels(url) {
 const cap=globalThis.Capacitor, http=cap?.Plugins?.CapacitorHttp;
 if (cap?.isNativePlatform?.() && http && /^https:\/\/(?:books\.google\.com|covers\.openlibrary\.org|images\.penguinrandomhouse\.com)\//.test(url)) {
  // These servers can serve images without granting web canvases pixel access.
  // The bundled native HTTP bridge lets the mobile cropper inspect the artwork.
  const response=await http.get({url,responseType:'arraybuffer',connectTimeout:4500,readTimeout:4500});
  const type=Object.entries(response.headers||{}).find(([name])=>name.toLowerCase()==='content-type')?.[1]?.split(';')[0];
  if (response.status!==200 || !/^image\/(?:jpe?g|png|webp|gif)$/i.test(type||'') || typeof response.data!=='string' || response.data.length>8e6) throw Error('Cover unavailable');
  return readCatalogImage('data:'+type+';base64,'+response.data);
 }
 return readCatalogImage(url,true);
}

function catalogPerspectiveQuad(pixels,w,h){
 // Only attempt rectification when the exterior is predominantly white, an
 // actual quadrilateral was detected, and it has meaningful padding/skew.
 const q=detectCoverQuad(pixels,w,h);if(!q.detected||!validQuad(q.points))return null;
 let white=0,count=0;for(let y=0;y<h;y++)for(let x=0;x<w;x++){if(x>=w*.07&&x<w*.93&&y>=h*.07&&y<h*.93)continue;const i=(y*w+x)*4;count++;if(pixels[i+3]<12||Math.min(pixels[i],pixels[i+1],pixels[i+2])>=245)white++}if(white/count<.92)return null;
 const [a,b,c,d]=q.points,area=Math.abs(q.points.reduce((s,p,i)=>s+p.x*q.points[(i+1)%4].y-p.y*q.points[(i+1)%4].x,0))/2;
 if(area<.20||area>.88||Math.max(Math.abs(a.y-b.y),Math.abs(c.y-d.y),Math.abs(a.x-d.x),Math.abs(b.x-c.x))<.035)return null;
 return q.points;
}
// The publisher returns HTTP 200 and a full-sized gray "Cover Coming Soon"
// card for unknown ISBNs. Compare its border, lettering and empty bands.
function publisherCoverPlaceholder(pixels,w,h){
 const pattern='111111111111111000000111110000000011100000000001100000000001100111111001100122221001101112111101101222223201100121110001100132221001100000000001100000000001110000000011111000000111211111111111';
 let error=0;
 for(let y=0;y<16;y++)for(let x=0;x<12;x++){
  let darkness=0,n=0;
  for(let j=Math.floor(y*h/16);j<Math.floor((y+1)*h/16);j++)for(let i=Math.floor(x*w/12);i<Math.floor((x+1)*w/12);i++){
   const k=4*(j*w+i);
   darkness+=255-Math.min(pixels[k],pixels[k+1],pixels[k+2]);n++;
  }
  error+=Math.abs(darkness/n-17*Number(pattern[y*12+x]));
 }
 return error/192<8;
}
async function inspectCatalogCover(url) {
 const publisher=new URL(url).hostname==='images.penguinrandomhouse.com';
 let image, readable=true;
 try { image=/^data:image\/(jpeg|png|webp);base64,/.test(url)?await readCatalogImage(url):await catalogImagePixels(url); }
 catch {
  if(publisher)return null;
  readable=false;image=await readCatalogImage(url);
 }
 const width=image.naturalWidth, height=image.naturalHeight;
 if (width<32 || height<32) return null; // Includes Open Library's 1×1 missing image.
 let frame=null;
 if (readable) {
  try {
   const sample=document.createElement('canvas'), scale=Math.min(1,240/Math.max(width,height));
   sample.width=Math.max(1,Math.round(width*scale));sample.height=Math.max(1,Math.round(height*scale));
   const ctx=sample.getContext('2d',{willReadFrequently:true});
   ctx.drawImage(image,0,0,sample.width,sample.height);
   const pixels=ctx.getImageData(0,0,sample.width,sample.height).data;
   if(publisher&&publisherCoverPlaceholder(pixels,sample.width,sample.height))return null;
   if (['books.google.com','books.googleusercontent.com'].includes(new URL(url).hostname) && googleCoverPlaceholder(pixels,sample.width,sample.height)) return null;
   if(typeof detectCoverQuad==='function'&&typeof rectifyCover==='function'){
    const q=catalogPerspectiveQuad(pixels,sample.width,sample.height);
    if(q){const source=document.createElement('canvas'),s=Math.min(1,1600/Math.max(width,height));source.width=Math.round(width*s);source.height=Math.round(height*s);const c=source.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,source.width,source.height);c.drawImage(image,0,0,source.width,source.height);const cropped=rectifyCover(source,q,false);if(cropped.length<400000)return {url:cropped,frame:null,size:width*height,rectified:true};}
   }
   const bounds=catalogCoverFrame(pixels,sample.width,sample.height);
   if (bounds) {
    const x=Math.floor(bounds.x*width/sample.width),y=Math.floor(bounds.y*height/sample.height);
    const right=Math.ceil((bounds.x+bounds.w)*width/sample.width),bottom=Math.ceil((bounds.y+bounds.h)*height/sample.height);
    frame={x,y,w:right-x,h:bottom-y,width,height};
   }
  } catch { if(publisher)return null; /* No unverified publisher placeholders. */ }
 }
 return {url,frame,size:width*height};
}

// The Google Books gray "image not available" graphic is returned with HTTP 200
// at multiple sizes. Match its low-resolution grayscale pattern, not the book's
// color or aspect ratio alone. Each digit is a block's mean darkness / 4.
function googleCoverPlaceholder(data,w,h) {
 if (Math.abs(w/h-.767)>.012) return false;
 const pattern=['000000000000','000000000000','000000000000','001110000000',
  '004586866400','001222473100','000000010000','000046550000','000024430000',
  '000000000000','044364547460','074466565460','000000000000','000000000000',
  '000000000000','000000000000'].join('');
 let error=0;
 for (let row=0;row<16;row++) for (let col=0;col<12;col++) {
  let sum=0,n=0;
  for (let y=Math.floor(row*h/16);y<Math.floor((row+1)*h/16);y++) {
   for (let x=Math.floor(col*w/12);x<Math.floor((col+1)*w/12);x++) {
    const i=4*(y*w+x);
    sum+=255-Math.min(data[i],data[i+1],data[i+2]);n++;
   }
  }
  error+=Math.abs(sum/(n||1)-4*Number(pattern[row*12+col]));
 }
 return error/192<2;
}

// Keep the second provider's cover available if the first image fails.
const catalogImageChoices=new WeakMap(),catalogCoverJobs=new WeakMap(),catalogChecked=new WeakMap();
function imageChoices(book){return catalogImageChoices.get(book)||[book.cover].filter(Boolean)}
async function improveCatalogCover(book,active,apply) {
 let best=null;
 const seen=new Map();
 function consider(value) {
  const url=catalogCoverURL(value);
  if (!url || !active()) return Promise.resolve();
  if (seen.has(url)) return seen.get(url);
  const job=inspectCatalogCover(url).then(candidate=>{
   if (candidate && active() && (!best || candidate.size>best.size)) {
    best=candidate; apply(candidate.url,candidate.frame);
   }
  }).catch(()=>{});
  seen.set(url,job);
  return job;
 }
 const isbn=validISBN(cleanISBN(book.isbn||''))?normISBN(book.isbn):'';
 async function checkLink(value){
  const url=catalogCoverURL(value);
  if(!url)return;
  await consider(largerCatalogCover(url));
  if(!best&&active())await consider(url);
 }
 await Promise.all(imageChoices(book).map(checkLink));
 if(!active())return;
 const checked=catalogChecked.get(book)||new Set();
 if(best&&book.matchingLinks?.some(link=>link.source==='catalog'&&link.id===isbn))return best;
 async function provider(name,alternate=false){
  if(checked.has(name+(alternate?'2':'')))return;
  const query={q:isbn,mode:'isbn',isbn,title:'',author:''};
  const page=await fetchSearchSource(query,{name,alternate,offset:0});
  for(const row of page.rows){
   if(!active())return;
   if(row.isbn&&normISBN(row.isbn)===isbn&&row.cover)await checkLink(row.cover);
  }
 }
 if(!best||best.size<400*600){
  const jobs=[];
  if(book.googleVolumeId&&globalThis.TTC_GOOGLE_BOOKS_API_KEY?.trim()){
   const id=book.googleVolumeId;
   jobs.push(fetchJSON('https://www.googleapis.com/books/v1/volumes/'+encodeURIComponent(id)+'?fields=id,volumeInfo(imageLinks)').then(data=>{
    if(data.id===id)return checkLink(bestGoogleCover(data.volumeInfo?.imageLinks));
   }));
  }
  if(isbn)jobs.push(consider('https://covers.openlibrary.org/b/isbn/'+isbn+'-L.jpg?default=false'));
  if(isbn&&!best){
   jobs.push(consider('https://images.penguinrandomhouse.com/cover/'+isbn));
   jobs.push(provider('openlibrary'),provider('google'));
   if(checked.has('google')&&!checked.has('supplemental'))jobs.push(provider('supplemental'));
  }
  await Promise.allSettled(jobs);
  if(active()&&isbn&&!best)await provider('openlibrary',true).catch(()=>{});
 }
 if(active()&&!best)apply('',null);
 return best;
}

// The result row and both editors share a single lookup. The first usable
// image unblocks saving. Optional resolution upgrades never delay a save.
function watchCatalogCover(book,active,apply){
 let job=catalogCoverJobs.get(book);
 if(!job){
  let ready;
  job={listeners:[],ready:new Promise(resolve=>{ready=resolve}),pending:true};
  catalogCoverJobs.set(book,job);
  const publish=(url,frame)=>{
   job.image={url,frame};ready();
   for(const listener of job.listeners)if(listener.active())listener.apply(url,frame);
  };
  job.listeners.push({active,apply});
  improveCatalogCover(book,()=>job.listeners.some(l=>l.active()),publish)
   .catch(()=>{}).finally(()=>{
    if(!job.image)publish('',null);
    job.pending=false;job.listeners.length=0;
    if(!job.image.url)catalogCoverJobs.delete(book);
   });
 }else{
  if(job.pending)job.listeners.push({active,apply});
  if(job.image&&active())apply(job.image.url,job.image.frame);
 }
 return job;
}
async function waitForCatalogCover(job){
 if(!job?.pending||job.image)return;
 let timer;
 try{await Promise.race([job.ready,new Promise(resolve=>{timer=setTimeout(resolve,4000)})])}
 finally{clearTimeout(timer)}
}

function googleBook(x){const v=x.volumeInfo||{};return {title:v.title||'',author:(v.authors||[]).join(', '),isbn:v.industryIdentifiers?.find(i=>i.type==='ISBN_13')?.identifier||v.industryIdentifiers?.find(i=>i.type==='ISBN_10')?.identifier||'',publisher:v.publisher||'',published:v.publishedDate||'',pages:v.pageCount||'',series:v.seriesInfo?.bookSeries?.[0]?.seriesName||'',volume:v.seriesInfo?.bookDisplayNumber||'',genre:(v.categories||[]).join(', '),description:v.description||'',googleVolumeId:x.id||'',cover:bestGoogleCover(v.imageLinks),language:v.language==='en'?'English':v.language||'',format:x.saleInfo?.isEbook?'eBook':'',retailValue:x.saleInfo?.listPrice?.currencyCode==='USD'&&known(x.saleInfo.listPrice.amount)?String(x.saleInfo.listPrice.amount):'',retailSource:x.saleInfo?.listPrice?.currencyCode==='USD'?'Google Books listed price':'',retailDate:x.saleInfo?.listPrice?.currencyCode==='USD'?today():''}}
function openLibraryBook(v,isbn){if(isbn)return {title:v.title,author:(v.authors||[]).map(a=>a.name).join(', '),isbn,publisher:(v.publishers||[]).map(a=>a.name).join(', '),published:v.publish_date||'',pages:v.number_of_pages||'',series:Array.isArray(v.series)?v.series.map(x=>typeof x==='string'?x:x.name||'').join(', '):typeof v.series==='string'?v.series:'',description:typeof v.notes==='string'?v.notes:'',genre:(v.subjects||[]).slice(0,3).map(a=>a.name).join(', '),cover:catalogCoverURL(v.cover?.large||v.cover?.medium||v.cover?.small)};
 return {title:v.title,author:(v.author_name||[]).join(', '),published:v.first_publish_year||'',genre:(v.subject||[]).slice(0,5).join(', '),language:v.language?.includes('eng')?'English':v.language?.[0]||'',publisher:(v.publisher||[]).length===1?v.publisher[0]:'',cover:v.cover_i?'https://covers.openlibrary.org/b/id/'+v.cover_i+'-M.jpg':'',isbn:'',pages:v.number_of_pages_median||''};
}
// Shape alone cannot verify an ASIN. Keep the exact identifier confirmation from
// verifiedEdition with the selected edition. Personal notes and ratings are unrelated.
function asinState(book){
 const raw=String(book?.asin??'').trim();
 if(!raw)return '';
 if(!/^[a-z0-9]{10}$/i.test(raw))return 'invalid';
 const proof=book.asinEdition;
 const comparable=value=>String(value||'').trim().replace(/\s+/g,' ').toLowerCase();
 if(!proof||proof.asin!==raw.toUpperCase()||!/^\/books\/OL\d+M$/.test(proof.key)||(book.editionKey&&proof.key!==book.editionKey)||
    !comparable(proof.title)||comparable(proof.title)!==comparable(book.title)||
    !comparable(proof.author)||comparable(proof.author)!==comparable(book.author)||!proof.format||proof.format!==book.format)return 'unverified';
 return 'verified';
}
function asinMark(state,decorative=false){
 if(!state)return '';
 const [glyph,label]={
  verified:['✓','Verified ASIN in Open Library'],
  unverified:['?','Unverified ASIN. Format accepted, edition unconfirmed.'],
  invalid:['✕','Invalid ASIN. Enter 10 letters or digits.']
 }[state];
 const attributes=decorative?'aria-hidden="true"':'role="img" aria-label="'+label+'" title="'+label+'"';
 return '<span class="asin-mark asin-'+state+'" '+attributes+'>'+glyph+'</span>';
}
function searchIdentifier(input,mode) {
 if(mode!=='auto'&&mode!=='asin')return null;
 if(/^(?:https?:\/\/|www\.|(?:goodreads\.com|amazon\.[a-z.]+)\/)/i.test(input)){
  let url;
  try{url=new URL(/^https?:/i.test(input)?input:'https://'+input)}catch{return {invalidLink:true}}
  if(url.username||url.password||url.port)return {invalidLink:true};
  const host=url.hostname.toLowerCase().replace(/^(?:www|m|smile)\./,'');
  if(host==='goodreads.com'){
   const match=url.pathname.match(/^\/book\/show\/(\d{1,16})(?:[.-][^/]*)?\/?$/i);
   if(match)return {field:'goodreads',value:match[1]};
  }
  if(/^amazon\.(?:com|ca|co\.uk|com\.au|de|fr|it|es|co\.jp|co\.in|in|com\.br|com\.mx|nl|se|pl|sg|ae|sa|ie|be|com\.be|co\.za|com\.tr)$/i.test(host)){
   const match=url.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([a-z0-9]{10})(?:\/|$)/i);
   if(match)return {field:'amazon',value:match[1].toUpperCase()};
  }
  return {invalidLink:true};
 }
 if(mode==='asin' ? /^[a-z0-9]{10}$/i.test(input) : /^B\d[A-Z0-9]{8}$/i.test(input))return {field:'amazon',value:input.toUpperCase()};
 return null;
}
function verifiedEdition(details,id,expectedKey,work){
 if(!details||details.key!==expectedKey||typeof details.title!=='string'||!details.title.trim())return null;
 const ids=details.identifiers?.[id.field];
 if(!Array.isArray(ids)||!ids.some(v=>typeof v==='string'&&v.trim().toUpperCase()===id.value))return null;
 const names=value=>(Array.isArray(value)?value:[]).map(v=>typeof v==='string'?v:v?.name||'').filter(v=>typeof v==='string'&&v).join(', ');
 // Many Open Library editions name an author only through a linked work.
 const linkedWork=work&&Array.isArray(details.works)&&details.works.some(w=>w.key===work.key)?work:null;
 const author=names(details.authors)||names(linkedWork?.author_name);
 const isbn=[...(Array.isArray(details.isbn_13)?details.isbn_13:[]),...(Array.isArray(details.isbn_10)?details.isbn_10:[])].find(v=>typeof v==='string'&&/^[\dX\s-]+$/i.test(v)&&validISBN(cleanISBN(v)));
 const language=details.languages?.[0]?.key?.split('/').pop()||'';
 const format=String(details.physical_format||'').toLowerCase();
 const formats={'hardcover':'Hardcover','hardback':'Hardcover','paperback':'Paperback','mass market paperback':'Mass market paperback'};
 const cover=details.covers?.find?.(v=>Number.isSafeInteger(v)&&v>0);
 const asin=details.identifiers.amazon?.find?.(v=>typeof v==='string'&&/^[a-z0-9]{10}$/i.test(v));
 const book={title:details.title,author,isbn:isbn?cleanISBN(isbn):'',
  asin:id.field==='amazon'?id.value:asin?.toUpperCase()||'',publisher:names(details.publishers),published:details.publish_date||'',
  pages:details.number_of_pages||'',series:typeof details.series==='string'?details.series:names(details.series),genre:names(details.subjects?.slice?.(0,5)),
  description:typeof details.description==='string'?details.description:details.description?.value||'',
  language:language==='eng'?'English':language,format:formats[format]||(/kindle/.test(format)?'Kindle eBook':/audio/.test(format)?'Audiobook':/ebook|e-book|electronic resource/.test(format)?'eBook':''),
  cover:cover?'https://covers.openlibrary.org/b/id/'+cover+'-M.jpg':'',editionKey:expectedKey};
 if(id.field==='amazon'&&book.format){
  book.asinEdition={key:expectedKey,asin:book.asin,title:book.title,author:book.author,format:book.format};
 }
 return book;
}
async function fetchIdentifierEditions(identifier,offset){
 // Search finds works. The matching edition subquery identifies the edition records to verify.
 const query='id_'+identifier.field+':"'+identifier.value+'"';
 const search=await fetchJSON('https://openlibrary.org/search.json?fields=key,author_name,editions,editions.key&limit='+SEARCH_FETCH_SIZE+'&offset='+offset+'&q='+encodeURIComponent(query));
 const hits=search.docs||[],total=Number.isFinite(search.numFound)?search.numFound:Number.isFinite(search.num_found)?search.num_found:null;
 const candidates=new Map();
 for(const hit of hits)for(const edition of hit.editions?.docs||[]){
  if(typeof edition.key==='string'&&/^\/books\/OL\d+M$/.test(edition.key))candidates.set(edition.key,hit);
 }
 const editionKeys=[...candidates.keys()];
 const rows=[];
 if(editionKeys.length){
  // The Books API accepts multiple edition IDs in a single request and resolves author names.
  const bibkeys=editionKeys.map(key=>'OLID:'+key.slice(7));
  const books=await fetchJSON('https://openlibrary.org/api/books?jscmd=details&format=json&bibkeys='+encodeURIComponent(bibkeys.join(',')));
  for(let i=0;i<editionKeys.length;i++){
   const book=verifiedEdition(books[bibkeys[i]]?.details,identifier,editionKeys[i],candidates.get(editionKeys[i]));
   if(book)rows.push(book);
  }
 }
 return {rows,count:hits.length,total};
}
// Google also publishes a CORS-enabled Books catalog feed. Its records include edition ISBNs.
function googleFeedBook(entry) {
  const values = key => (entry['dc$' + key] || []).map(field => String(field.$t || '').trim()).filter(Boolean);
  const identifiers = values('identifier');
  const isbns = identifiers.filter(value => /^ISBN:/i.test(value))
    .map(value => cleanISBN(value.slice(5))).filter(validISBN);
  const volumeId = identifiers.find(value => /^[A-Za-z0-9_-]{12}$/.test(value)) || '';
  const image = (entry.link || []).find(link => link.rel === 'http://schemas.google.com/books/2008/thumbnail');
  const pageCount = values('format').map(value => value.match(/^(\d+) pages?$/i)).find(Boolean);
  const language = values('language')[0];
  return {
    title: values('title')[0] || entry.title?.$t || '',
    author: values('creator').join(', '),
    isbn: isbns.find(value => value.length === 13) || isbns[0] || '',
    googleVolumeId: volumeId,
    publisher: values('publisher').join(', '),
    published: values('date')[0] || '',
    pages: Number(pageCount?.[1]) || '',
    genre: values('subject').join(', '),
    description: values('description').join(' '),
    language: language === 'en' ? 'English' : language || '',
    cover: (image?.href || '').replace(/^http:/i, 'https:')
  };
}
async function supplementalBookSearch(search, offset) {
  const phrase = value => '"' + value.replace(/"/g, ' ').trim() + '"';
  let query;
  if (search.isbn) query = 'isbn:' + search.isbn;
  else if (search.title || search.author) {
    query = [search.title && 'intitle:' + phrase(search.title), search.author && 'inauthor:' + phrase(search.author)]
      .filter(Boolean).join(' ');
  } else query = search.q;
  const url = new URL('https://books.google.com/books/feeds/volumes');
  url.search = new URLSearchParams({alt: 'json', q: query, 'start-index': offset + 1, 'max-results': SEARCH_FETCH_SIZE});
  const {feed} = await fetchJSON(url.href);
  if (!feed || !feed['openSearch$totalResults']) throw Error('Google Books catalog feed unavailable');
  const entries = feed.entry || [];
  const total = Number(feed['openSearch$totalResults'].$t);
  return {rows: entries.map(googleFeedBook), count: entries.length, total: Number.isFinite(total) ? total : null};
}
function searchTerms(query,mode,authorInput){
 let title=mode==='title'||mode==='title-author'?query:'';
 let author=mode==='author'?query:mode==='title-author'?authorInput:'';
 if(mode==='auto'){
  const parts=query.match(/^(.+?)\s+by\s+(.+)$/i);
  if(parts){title=parts[1].trim();author=parts[2].trim()}
 }
 return {title,author};
}
function searchEditionRows(work,requiredLanguage){
 const editions=(work.editions?.docs||[]).filter(e=>e&&/^\/books\/OL\d+M$/.test(e.key)&&e.title);
 // A work can contain many translations. Only a specific unambiguous edition
 // can qualify for recommendations, even if the work lists a single language.
 if(!editions.length)return requiredLanguage?[]:[{...openLibraryBook(work),workKey:work.key||''}];
 return editions.filter(e=>!requiredLanguage||editionLanguageCode(e.language)===requiredLanguage).map(e=>{
  const b=openLibraryBook({title:e.title,author_name:work.author_name,subject:work.subject,
   publisher:e.publisher,language:requiredLanguage?undefined:e.language,cover_i:e.cover_i,first_publish_year:e.publish_date?.[0]});
  if(requiredLanguage)b.language=catalogLanguage.get(requiredLanguage).name;
  // Work-level ISBN lists span unrelated editions. Use identifiers from this edition only.
  const isbns=new Set((e.isbn||[]).filter(i=>validISBN(cleanISBN(i))).map(normISBN));
  return {...b,isbn:isbns.size===1?[...isbns][0]:'',editionKey:e.key};
 });
}
async function crossrefEdition(isbn){
 // ISBN lookups also return journal content and individual book chapters.
 // Accept only whole books carrying the exact edition identifier.
 const types=['book','monograph','edited-book','reference-book'];
 const filter='isbn:'+isbn+types.map(type=>',type:'+type).join('');
 const data=await fetchJSON('https://api.crossref.org/works?filter='+filter+'&rows=5&select=title,author,ISBN,publisher,published,type');
 if(!Array.isArray(data?.message?.items))throw Error('Crossref unavailable');
 const rows=[];
 for(const item of data.message.items){
  if(!types.includes(item.type)||!item.ISBN?.some(id=>normISBN(id)===isbn))continue;
  const title=item.title?.[0],author=(item.author||[]).map(a=>a.name||[a.given,a.family].filter(Boolean).join(' ')).filter(Boolean).join(', ');
  if(!title||!author)continue;
  rows.push({isbn,title,author,publisher:item.publisher||'',published:String(item.published?.['date-parts']?.[0]?.[0]||''),referenceSource:'Crossref'});
  break;
 }
 return {rows,count:rows.length,total:rows.length};
}
async function fetchSearchSource(s,p){
 if(s.identifier)return fetchIdentifierEditions(s.identifier,p.offset);
 if(p.name==='crossref')return crossrefEdition(s.isbn);
 if(p.name==='supplemental')return supplementalBookSearch(s,p.offset);
 const {q,isbn,title,author}=s;
 const words=s.mode==='title-author'?title+' '+author:q;
 const phrase=text=>'"'+text.replace(/["\\]/g,' ').trim()+'"';
 if(p.name==='google'){
  // The v1 API needs a project identifier. Use the public feed directly
  // on unconfigured builds, and keep pagination on the same feed.
  if(p.feed||!googleBooksConfigured()||Date.now()<googleBooksRetryAt){
   p.feed=true;
   return supplementalBookSearch(s,p.offset);
  }
  const fields=[title&&'intitle:'+phrase(title),author&&'inauthor:'+phrase(author)].filter(Boolean);
  let gq=isbn?'isbn:'+isbn:fields.join(' ')||words;
  if(p.alternate)gq=isbn||(!fields.length?'intitle:'+phrase(q):words);
  let d;
  try{d=await fetchJSON('https://www.googleapis.com/books/v1/volumes?q='+encodeURIComponent(gq)+'&showPreorders=true&maxResults='+SEARCH_FETCH_SIZE+'&startIndex='+p.offset)}
  catch(error){
   if(p.offset||p.alternate)throw error;
   p.feed=true;
   return supplementalBookSearch(s,0);
  }
  const rows=d.items||[];return {rows:rows.map(googleBook),count:rows.length,total:Number.isFinite(d.totalItems)?d.totalItems:null};
 }
 if(isbn&&!p.alternate){const d=await fetchJSON('https://openlibrary.org/api/books?bibkeys=ISBN:'+isbn+'&jscmd=data&format=json');const v=d['ISBN:'+isbn];
  const ids=[...(v?.identifiers?.isbn_13||[]),...(v?.identifiers?.isbn_10||[])].filter(i=>validISBN(cleanISBN(i)));
  const matched=v&&(!ids.length||ids.some(id=>normISBN(id)===isbn));
  return {rows:matched?[openLibraryBook(v,isbn)]:[],count:matched?1:0,total:matched?1:0};
 }
 const url=new URL('https://openlibrary.org/search.json');
 url.searchParams.set('limit',String(SEARCH_FETCH_SIZE));url.searchParams.set('offset',String(p.offset));
 url.searchParams.set('fields','key,title,author_name,first_publish_year,cover_i,number_of_pages_median,subject,language,publisher,editions,editions.key,editions.title,editions.isbn,editions.cover_i,editions.publish_date,editions.publisher,editions.language');
 const language=s.recommendationLanguage;
 if(language){
  if(!catalogLanguage.has(language))throw Error('Invalid book language.');
  const term=author?'author:'+phrase(author):words;
  url.searchParams.set('q',term+' language:'+catalogLanguage.get(language).bibliographic);
  url.searchParams.set('lang',language);
 }else if(isbn)url.searchParams.set('isbn',isbn);
 else if(p.alternate)url.searchParams.set(title||author?'q':'title',words);
 else if(title||author){
  if(title)url.searchParams.set('title',title);
  if(author)url.searchParams.set('author',author);
 }else url.searchParams.set('q',q);
 const d=await fetchJSON(url.href),rows=d.docs||[];
 return {rows:rows.flatMap(work=>searchEditionRows(work,language)),count:rows.length,total:Number.isFinite(d.numFound)?d.numFound:Number.isFinite(d.num_found)?d.num_found:null};
}
function searchCurrent(s){return activeBookSearch===s&&s.seq===lookupSequence&&s.out.isConnected}
function searchHasMore(s){return s.sources.some(p=>!p.done&&!p.failed)}
function searchRank(book,s){
 const query=cleanSearchText(s.q),author=cleanSearchText(book.author),wantAuthor=cleanSearchText(s.author);
 const wantTitle=cleanSearchText(s.title||s.q),title=cleanSearchText(book.title);
 const core=cleanSearchText(String(book.title||'').split(/[:(]/,1)[0]);
 const titleMatch=title===wantTitle||core===wantTitle;
 const authorMatch=!!wantAuthor&&(' '+author+' ').includes(' '+wantAuthor+' ');
 if(s.mode==='author')return authorMatch?0:4;
 if(s.mode==='auto'&&(title===query||core===query))return 0;
 if(s.title&&wantAuthor)return titleMatch&&authorMatch?0:titleMatch?2:authorMatch?3:4;
 if(titleMatch||query===author||[title,core].some(t=>t&&author&&(query===t+' '+author||query===author+' '+t)))return 0;
 if(title.startsWith(wantTitle+' ')||title.includes(' '+wantTitle+' '))return 2;
 const terms=query.split(' '),metadata=new Set((title+' '+author).split(' '));
 return terms.every(term=>metadata.has(term))?3:4;
}
async function fetchSearchBatch(s,providers=s.sources.filter(p=>!p.done&&!p.failed)){
 const responses=await Promise.allSettled(providers.map(p=>fetchSearchSource(s,p)));
 if(!searchCurrent(s))return;
 const incoming=[];
 responses.forEach((r,i)=>{const p=providers[i];if(r.status==='rejected'){p.failed=true;return}const v=r.value;p.offset+=v.count;p.done=!!s.isbn||v.count===0||(v.total!==null?p.offset>=v.total:v.count<SEARCH_FETCH_SIZE);incoming.push(...v.rows)});
 const rows=s.isbn?incoming.filter(b=>b.isbn&&normISBN(b.isbn)===s.isbn):incoming;
 mergeSearchBooks(s.results,rows);
 if(s.isbn){
  const checked=new Set();
  for(const p of s.sources){
   // Include failed attempts so cover recovery doesn't immediately duplicate them.
   checked.add(p.name+(p.alternate?'2':''));
   if(p.feed)checked.add('supplemental');
  }
  for(const b of s.results)catalogChecked.set(b,checked);
 }
}

/* Candidate review only uses currently authorized connected-library inventory.
   Never disclose private membership or nonshared book records. */
async function sharedLookupCandidates(q,mode,authorInput,isbn){
 const cache=typeof startConnectedCache==='function'?startConnectedCache():null;
 let state=cache?.snapshot()||{entries:[],connections:[],ready:false};
 if(cache&&!state.ready&&navigator.onLine!==false){try{await cache.refresh();state=cache.snapshot()}catch{}}
 const personal=typeof books!=='undefined'&&Array.isArray(books)?books:[];
 const query=cleanSearchText(q),authorQuery=cleanSearchText(authorInput);
 const records=[];
 for(const entry of [{id:'own',rows:personal},...(state.entries||[])]){
  const owner=entry.id==='own'?{libraryName:'My Personal Library'}:state.connections.find(c=>c.id===entry.id&&c.status==='accepted'&&c.direction==='incoming');
  if(!owner||!Array.isArray(entry.rows))continue;
  for(const b of entry.rows){
   if(!b?.title)continue;
   const cleanTitle=cleanSearchText(b.title),cleanAuthor=cleanSearchText(b.author);
   const identity=discoveryIdentity(b);
   const exactIsbn=!!(isbn&&identity.isbn===isbn);
   const exactTitle=!!(query&&cleanTitle===query);
   const titleAuthor=mode==='title-author'&&exactTitle&&(!authorQuery||cleanAuthor===authorQuery);
   const partial=(mode==='author'?cleanAuthor.includes(query):mode==='title-author'?cleanTitle.includes(query)&&(!authorQuery||cleanAuthor.includes(authorQuery)):cleanTitle.includes(query)||cleanAuthor===query);
   const score=exactIsbn?0:titleAuthor?1:exactTitle?2:partial&&query.length>=3?3:99;
   if(score===99||(isbn&&!exactIsbn))continue;
   records.push({book:b,source:owner,score});
  }
 }
 return records.sort((x,y)=>x.score-y.score||Number(y.source.libraryName==='My Personal Library')-Number(x.source.libraryName==='My Personal Library')||String(x.book.title).localeCompare(String(y.book.title))).slice(0,8);
}
async function confirmSharedLookupCandidate(candidates){
 const html='<p class="muted">A matching book was found in an authorized library or the TTC Catalog. Confirm the correct edition or continue searching.</p><div class="shared-lookup-candidates">'+candidates.map(({book:b,source},i)=>'<div class="shared-lookup-option">'+cover(b)+'<div><strong>'+esc(b.title)+'</strong><small>'+esc(b.author||'Unknown Author')+'</small><small>'+esc(b.isbn||'ISBN Not Available')+'</small><small>'+esc(source.libraryName||'Connected Library')+'</small>'+compactReadingBadge(b)+'</div><button type="button" data-shared-yes="'+i+'" data-confirm-action>Yes, This Is My Book</button></div>').join('')+'</div><div class="shared-lookup-actions"><button type="button" class="secondary" data-shared-no>No — Search Online</button></div>';
 const {dialog,result,finish}=openPhotoDialog('Is This Your Book?',html);
 dialog.querySelectorAll('[data-shared-yes]').forEach(b=>b.onclick=()=>finish(Number(b.dataset.sharedYes)));
 dialog.querySelector('[data-shared-no]').onclick=()=>finish(null);
 return result;
}
const ttcCatalogFields=['title','author','isbn','genre','format','publisher','published','pages','narrator','durationMinutes','series','boxedSet','volume','language','edition','cover'];
function catalogFieldPresent(value){return value!==undefined&&value!==null&&String(value).trim()!==''&&value!==0}
function catalogCoverFromProvider(value){
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&((u.hostname==='covers.openlibrary.org'&&/^\/b\/(?:id|isbn)\//.test(u.pathname))||(['books.google.com','books.googleusercontent.com'].includes(u.hostname)&&u.pathname==='/books/content'))?u.href:''}catch{return ''}
}
const verifiedEditionCache=new Map();
async function ttcCatalogLookup(q,mode,authorInput,isbn,strict=false){
 if(typeof cloudUser==='undefined'||!cloudUser?.uid||typeof auth==='undefined'||auth.currentUser?.uid!==cloudUser.uid||typeof firebaseModule!=='function'||navigator.onLine===false){if(strict)throw Error('Offline');return []}
 const uid=cloudUser.uid,terms=searchTerms(q,mode,authorInput);
 const cached=isbn&&verifiedEditionCache.get(isbn);
 if(!strict&&cached?.owner===uid&&cached.until>Date.now()&&!freeMobile())
  return [{book:{...cached.book},source:{libraryName:'TTC Catalog',catalog:true},score:0}];
 try{
  const f=await firebaseModule('functions');
  const reply=await f.httpsCallable(f.getFunctions(sdk.getApp(),'us-central1'),'ttcCatalogLookup',{timeout:7000})({isbn:isbn||'',title:isbn?'':terms.title||(!terms.author?q:''),author:isbn?'':terms.author||''});
  if(cloudUser?.uid!==uid||auth.currentUser?.uid!==uid||!Array.isArray(reply.data?.books))return [];
  const rows=reply.data.books.slice(0,8).filter(x=>x&&typeof x.title==='string'&&x.title&&validISBN(cleanISBN(x.isbn||''))&&(!isbn||normISBN(x.isbn)===isbn)).map(book=>({book,source:{libraryName:'TTC Catalog',catalog:true},score:0}));
  if(isbn&&rows.length&&!freeMobile()){
   if(verifiedEditionCache.size>=100)verifiedEditionCache.delete(verifiedEditionCache.keys().next().value);
   verifiedEditionCache.set(isbn,{owner:uid,book:{...rows[0].book},until:Date.now()+5*60*1000});
  }
  return rows;
 }catch(error){if(strict)throw error;return []}
}
async function sharedBookPrefill(entry){
 const info={};for(const key of ttcCatalogFields)if(catalogFieldPresent(entry.book[key]))info[key]=entry.book[key];
 if(entry.source?.libraryName==='TTC Catalog'&&info.cover&&!catalogCoverFromProvider(info.cover))delete info.cover;
 const identity=discoveryIdentity(info);
 if(entry.source?.catalog&&identity.isbn){
  info.matchingLinks=[{source:'catalog',id:identity.isbn}];
  // Optional fields such as boxed set and volume are often legitimately
  // absent. Never hold a confirmed edition open for a third-party request.
  return info;
 }
 if(navigator.onLine===false||!identity.isbn||ttcCatalogFields.every(key=>catalogFieldPresent(info[key])))return info;
 try{
  const terms={q:identity.isbn,mode:'isbn',title:info.title||'',author:info.author||'',isbn:identity.isbn};
  const responses=await Promise.allSettled(['google','openlibrary'].map(name=>fetchSearchSource(terms,{name,offset:0})));
  const retryEdition=responses[1].status==='rejected'&&!responses[0].value?.rows.some(b=>b.isbn&&normISBN(b.isbn)===identity.isbn);
  if(retryEdition)responses[1]=(await Promise.allSettled([fetchSearchSource(terms,{name:'openlibrary',alternate:true,offset:0})]))[0];
  const matches=responses.flatMap(r=>r.status==='fulfilled'?r.value.rows:[]).filter(candidate=>discoveryIdentity(candidate).isbn===identity.isbn);
  catalogChecked.set(info,new Set(['openlibrary','google',...(retryEdition?['openlibrary2']:[]),...(!googleBooksConfigured()||Date.now()<googleBooksRetryAt?['supplemental']:[])]));
  catalogImageChoices.set(info,[...new Set([info.cover,...matches.map(b=>catalogCoverFromProvider(b.cover))].filter(Boolean))]);
  for(const candidate of matches)for(const key of ttcCatalogFields){
   if(!catalogFieldPresent(info[key])&&catalogFieldPresent(candidate[key])&&(key!=='cover'||catalogCoverFromProvider(candidate[key])))info[key]=candidate[key];
  }
 }catch{/* Verified edition data remains usable if catalogs fail. */}
 return info;
}
async function lookup(q,mode='auto',authorInput='',scannedIsbn='',singleScan=false){
 const out=$('#lookupResults'),seq=++lookupSequence;if(!out)return;q=String(q).trim();const raw=cleanISBN(q),isbn=(mode==='isbn'||mode==='auto'||mode==='asin')&&/^[0-9X\s-]+$/i.test(q)&&validISBN(raw)?normISBN(raw):null;
 if(!q){out.textContent='Enter a book title, author or ISBN.';return}
 scannedIsbn=isbn&&isbn===scannedIsbn?isbn:'';
 if(isbn&&typeof isKnownBoxedSet==='function'&&isKnownBoxedSet(isbn)&&!freeMobile()){editSeriesSet('',{isbn});return}
 const identifier=isbn?null:searchIdentifier(q,mode);
 if(typeof freeMobile==='function'&&freeMobile()){
  if(scannedIsbn&&freeScansFull()){out.textContent=freeScanLimitMessage;return}
  if(!scannedIsbn){
   activeBookSearch=null;
   if(isbn){editBook(null,{isbn});return}
   if(mode==='asin'||mode==='isbn'||searchIdentifier(q,'auto')||/^(?:isbn|asin|oclc|lccn):/i.test(q)||/^[0-9X\s-]+$/i.test(q)&&validISBN(raw)){
    out.textContent='Search by title or author, or enter the book manually. Link and ASIN searches require Premium.';return
   }
  }
 }
 if(identifier?.invalidLink){activeBookSearch=null;out.textContent='Enter a book link, ISBN, title, author or ASIN.';return}
 if(globalThis.navigator?.onLine===false){if(isbn){editBook(null,{isbn},false,false,scannedIsbn);return}if(identifier?.field==='amazon'){editBook(null,{asin:identifier.value,format:'Kindle eBook'});return}out.textContent='Book databases require internet. Enter your book manually; it will sync when connected.';return}
 if(mode==='isbn'&&!isbn){out.textContent='Enter a valid ISBN-10 or ISBN-13 (check all digits).';return}
 if(mode==='asin'&&!isbn&&!identifier){out.textContent='Enter a 10-character ASIN.';return}
 // Prefer explicitly shared inventory over third-party catalogs; pressing No continues below.
 let candidates=await sharedLookupCandidates(q,mode,authorInput,isbn);
 if(!out.isConnected||seq!==lookupSequence)return;
 if(!candidates.length&&!identifier)candidates=await ttcCatalogLookup(q,mode,authorInput,isbn);
 if(out.isConnected&&seq===lookupSequence&&candidates.length){
  const choice=await confirmSharedLookupCandidate(candidates);
  if(!out.isConnected||seq!==lookupSequence)return;
  if(Number.isInteger(choice)&&choice>=0&&candidates[choice]){
   out.textContent='Preparing Book Details…';
   const prefill=await sharedBookPrefill(candidates[choice]);
   if(!out.isConnected||seq!==lookupSequence)return;
   editBook(null,prefill,false,true,scannedIsbn);return;
  }
 }
 const terms=searchTerms(q,mode,String(authorInput).trim());
 const s={q,...terms,mode,isbn,scannedIsbn,singleScan,identifier,out,seq,results:[],sources:(identifier?['openlibrary']:['google','openlibrary']).map(name=>({name,offset:0,done:false,failed:false})),page:1,busy:false,aliasChecked:false};activeBookSearch=s;
 await showSearchPage(s,1);
}
async function showSearchPage(s,page,retry=false){
 if(!searchCurrent(s)||s.busy)return;s.busy=true;
 s.out.textContent=page===1?(s.identifier?'Looking up this edition…':'Searching book catalogs…'):'Loading more results…';
 try{
  if(!s.started){
   s.started=true;
   await fetchSearchBatch(s);
   if(!searchCurrent(s))return;
   const strong=s.results.some(b=>s.isbn?!!b.author:searchRank(b,s)===0);
   if(!s.identifier&&!strong){
    // Open Library's ISBN book endpoint can fail while edition search still
    // works. Both requests use fetchJSON's shared Retry-After protection.
    const alternatives=s.sources.filter(p=>!p.feed&&(!p.failed||(s.isbn&&p.name==='openlibrary'))).map(p=>({name:p.name,alternate:true,offset:0,done:false,failed:false}));
    if(!s.sources.some(p=>p.feed))alternatives.push({name:'supplemental',offset:0,done:false,failed:false});
    if(s.isbn)alternatives.push({name:'crossref',offset:0,done:false,failed:false});
    s.sources.push(...alternatives);
    await fetchSearchBatch(s,alternatives);
    if(!searchCurrent(s))return;
   }
  }
  // Fetch ahead by one match so a full page never promises a nonexistent next page.
  // Limit each click to three provider batches; duplicate-heavy queries can continue.
  for(let n=0;n<3&&(n===0&&retry||s.results.length<page*SEARCH_PAGE_SIZE+1)&&searchCurrent(s)&&searchHasMore(s);n++)await fetchSearchBatch(s);
  if(!searchCurrent(s))return;
  if(!s.identifier&&!s.isbn){
   // Keep visited pages stable when later batches add more editions.
   const firstUnseen=retry&&page===1?0:Math.min(s.visibleThrough||0,s.results.length);
   const remaining=s.results.slice(firstUnseen).sort((a,b)=>searchRank(a,s)-searchRank(b,s));
   s.results.splice(firstUnseen,s.results.length-firstUnseen,...remaining);
  }
  // Known alternate-title case: search the independently verified paperback ISBN
  // when a title-only search does not return the title. Never invent book data.
  if(!s.aliasChecked&&(s.isbn==='9798329347371'||(!s.isbn&&s.mode!=='author'&&s.mode!=='asin'&&/^dead med(?: freida mcfadden)?$/.test(cleanSearchText(s.q))))){
   s.aliasChecked=true;
   if(!s.results.some(b=>cleanSearchText(b.title)==='dead med')){
    const fallback={...s,isbn:'9798329347371'};
    const matches=s.isbn?[]:await Promise.allSettled([{name:'google',offset:0},{name:'openlibrary',offset:0}].map(p=>fetchSearchSource(fallback,p)));
    if(!searchCurrent(s))return;
    const rows=matches.flatMap(r=>r.status==='fulfilled'?r.value.rows:[]).filter(b=>b.isbn&&normISBN(b.isbn)===fallback.isbn);
    // The Jackson Public Library catalog independently confirms this paperback.
    // Use its minimal bibliographic data only if the API catalogs omit it.
    if(!rows.length)rows.push({title:'Dead Med',author:'Freida McFadden',isbn:fallback.isbn,format:'Physical',referenceSource:'Jackson Public Library catalog',referenceURL:'https://jacksonlibrary.org/Record/151629'});
    const preferred=[];mergeSearchBooks(preferred,rows);mergeSearchBooks(preferred,s.results);s.results=preferred
   }
  }
  if(!searchCurrent(s))return;
  s.page=Math.min(page,Math.max(1,Math.ceil(s.results.length/SEARCH_PAGE_SIZE)));
  if(s.page===1&&s.isbn&&s.scannedIsbn&&(rapidActive||s.singleScan)&&!s.results.length&&!s.unmatchedCounted&&s.sources.every(p=>!p.failed)){s.unmatchedCounted=true;rapid.review++;rapidSummary()}
  s.visibleThrough=Math.max(s.visibleThrough||0,s.page*SEARCH_PAGE_SIZE);
  renderSearchPage(s);
  if(searchCurrent(s)){
   if(s.out.closest?.('#addBookStage'))s.out.scrollTop=0;
   else s.out.scrollIntoView?.({block:'start',behavior:page===1?'smooth':'auto'});
   if(s.singleScan&&s.scannedIsbn&&s.results.length===1&&normISBN(s.results[0].isbn||'')===s.scannedIsbn&&!modal.open){
    s.singleScan=false;
    reviewSingleScan(s);
   }
  }
 }finally{s.busy=false}
}
function reviewSingleScan(s){
 if(freeMobile())editBook(null,s.results[0],false,true,s.scannedIsbn);
 else quickReview(s.results[0],true);
}
function renderSearchPage(s){
 if(s.identifier?.field==='amazon'&&s.out.dispatchEvent)s.out.dispatchEvent(new Event('asinchange'));
 const {out,q,mode,isbn,results,page}=s,start=(page-1)*SEARCH_PAGE_SIZE,visible=results.slice(start,start+SEARCH_PAGE_SIZE),pages=Math.max(1,Math.ceil(results.length/SEARCH_PAGE_SIZE)),more=searchHasMore(s),failed=s.sources.some(p=>p.failed);
 const allFailed=s.sources.every(p=>p.failed);
 const incomplete=failed&&!results.some(b=>isbn?normISBN(b.isbn||'')===isbn&&b.title&&b.author:searchRank(b,s)===0);
 out.innerHTML=results.length?'<p class="muted">Choose the correct edition. Verify details before saving.</p>':allFailed?
  '<p>The book catalogs are unavailable. Retry or enter this book manually.</p>':failed?
  '<p>The available catalogs returned no matching edition.</p>':'<p>No matching edition found. Try another title, author or ISBN.</p>';
 if(!results.length&&!s.identifier){
  const web=document.createElement('a');
  web.href='https://www.google.com/search?tbm=bks&q='+encodeURIComponent([q,s.mode==='title-author'?s.author:''].filter(Boolean).join(' '));
  web.target='_blank';web.rel='noopener noreferrer';web.textContent='Search Google Books on the web';out.append(web);
 }
 if(visible.length){
  const count=document.createElement('p');count.className='muted search-count';count.setAttribute('role','status');count.textContent='Showing '+(start+1)+'–'+(start+visible.length)+' of '+results.length+(more||incomplete?' results found so far':' results');out.append(count);
 }
 for(const b of visible){if(b.genre&&!b.importedSubjects){b.importedSubjects=b.genre;b.genre=normalizedGenre(b)}const btn=document.createElement('button');btn.type='button';btn.className='book';btn.innerHTML=cover(b)+`<span><strong>${esc(b.title)}</strong><small>${esc([b.author,b.published,b.publisher,b.format].filter(Boolean).join(' · '))}</small><br><small>${esc(b.isbn)}</small>${b.referenceSource?'<br><small>'+esc(b.referenceSource)+' · confirm edition</small>':''}</span>`;btn.onclick=()=>rapidActive&&isbn&&s.scannedIsbn&&!freeMobile()?quickReview(b,true):editBook(null,b,false,true,s.scannedIsbn);out.append(btn);
  if(isbn&&typeof Image==='function'&&(!b.cover||catalogCoverURL(b.cover))){
   const text=btn.lastElementChild;
   watchCatalogCover(b,()=>searchCurrent(s)&&btn.isConnected,(url,frame)=>{
    b.cover=url;b.catalogCoverFrame=frame;
    btn.innerHTML=cover(b);btn.append(text);
   });
  }
 }
 if(!isbn&&(pages>1||more)){
  const nav=document.createElement('div');nav.className='search-pagination';nav.setAttribute('aria-label','Book search pages');
  const button=(label,target,disabled=false,current=false)=>{const b=document.createElement('button');b.type='button';b.className=current?'':'secondary';b.textContent=label;b.disabled=disabled;if(current)b.setAttribute('aria-current','page');b.onclick=()=>showSearchPage(s,target);nav.append(b)};
  button('Previous',page-1,page===1);const first=Math.max(1,Math.min(page-2,pages-4)),last=Math.min(pages,first+4);for(let n=first;n<=last;n++)button(String(n),n,n===page,n===page);button('Next',page+1,page>=pages&&!more);out.append(nav);
 }
 if(incomplete){
  if(!allFailed){
   const names={google:'Google Books',supplemental:'Google Books',openlibrary:'Open Library',crossref:'Crossref'};
   const missing=[...new Set(s.sources.filter(p=>p.failed).map(p=>names[p.name]))];
   const p=document.createElement('p');p.className='muted';p.textContent='Could not check '+missing.join(' or ')+'. Try again or enter the book manually.';out.append(p);
  }
  const b=document.createElement('button');b.className='secondary';b.textContent='Retry unavailable databases';b.onclick=()=>{for(const p of s.sources)if(p.failed){p.failed=false;if(p.name==='google'&&!p.offset)p.feed=false}return showSearchPage(s,s.page,true)};out.append(b)
 }
 if(isbn&&typeof editSeriesSet==='function'&&!freeMobile()){const setButton=document.createElement('button');setButton.type='button';setButton.className='secondary';setButton.textContent='This ISBN is a boxed set';setButton.onclick=()=>editSeriesSet('',{isbn,title:results[0]?.title||''});out.append(setButton)}
 if(isbn||s.identifier?.field==='amazon'){const btn=document.createElement('button');btn.className='secondary';btn.textContent='Enter '+(isbn?'ISBN':'ASIN')+' manually';btn.onclick=()=>editBook(null,isbn?{isbn}:{asin:s.identifier.value,format:'Kindle eBook'},false,false,s.scannedIsbn);out.append(btn)}
 if(!results.length&&s.identifier?.field==='goodreads'){const manual=document.createElement('button');manual.textContent='Enter Book Manually';manual.onclick=()=>editBook(null);out.append(manual)}
 if(s.identifier?.field==='amazon'){const note=document.createElement('p');note.className='muted';note.textContent='ASIN coverage is limited; verify the edition or search by title and author.';out.append(note)}
}
let scanIdle=null,scanGeneration=0;
function pauseScan(){const track=stream?.getVideoTracks?.()[0];if(track?.getSettings?.().torch)track.applyConstraints({advanced:[{torch:false}]}).catch(()=>{});scanGeneration++;if(scanStop){scanStop();scanStop=null}clearTimeout(scanIdle);if(stream)scanIdle=setTimeout(stopScan,180000)}
function stopScan(){pauseScan();clearTimeout(scanIdle);if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}}
const modal=$('#modal');modal.addEventListener('cancel',()=>{if(modal.querySelector('#camera')&&rapidActive)endRapid();else stopScan()});function closeModal(keepCamera=false){const returnTo=(!keepCamera&&(modal.dataset.bookDetails||modal.dataset.bookEditor==='true'))?globalThis.__ttcReturnToIntelligence:null;delete globalThis.__ttcReturnToIntelligence;delete modal.dataset.bookDetails;modal.oninput=modal.onchange=modal.oncancel=null;modal.dataset.bookEditor='';modal.classList.remove('book-dialog','home-options-dialog');modal.style.maxHeight=modal.style.top=modal.style.bottom=modal.style.margin='';if(keepCamera)pauseScan();else stopScan();modal.close();if(typeof returnTo==='function')returnTo()}
function initializePinnedHeader(){
 const header=document.querySelector('body > header');
 if(!header?.getBoundingClientRect)return;
 const measure=()=>document.documentElement.style.setProperty('--ttc-main-header-height',Math.ceil(header.getBoundingClientRect().height)+'px');
 measure();
 if(typeof ResizeObserver==='function')new ResizeObserver(measure).observe(header,{box:'border-box'});
 window.addEventListener('resize',measure);
}
function initializeIOSLayout(){
 if(!isIOSNative()||document.getElementById('ios-scroll-shell'))return;
 document.documentElement.classList.add('native-ios','native-app');
 const header=document.querySelector('header'),main=$('#app'),shell=document.createElement('div');
 shell.id='ios-scroll-shell';header.after(shell);shell.append(main);
 const viewport=document.querySelector('meta[name="viewport"]');if(viewport)viewport.content='width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover';
 let frame=0;const size=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{const v=window.visualViewport,h=v?.height||window.innerHeight,top=v?.offsetTop||0;if(Number.isFinite(h)&&h>0){document.documentElement.style.setProperty('--ttc-ios-height',Math.round(h)+'px');document.documentElement.style.setProperty('--ttc-ios-top',Math.round(Math.max(0,top))+'px')}const input=document.activeElement;if(!input?.matches?.('input:not([type=checkbox]):not([type=radio]),textarea,select')||!shell.contains(input))return;const a=input.getBoundingClientRect(),b=shell.getBoundingClientRect();if(a.bottom>b.bottom-12)shell.scrollTop+=a.bottom-b.bottom+12;else if(a.top<b.top+10)shell.scrollTop+=a.top-b.top-10})};size();window.visualViewport?.addEventListener('resize',size);window.visualViewport?.addEventListener('scroll',size);window.addEventListener('resize',size);document.addEventListener('focusin',size);document.addEventListener('focusout',size);
}

let androidImeGeometry=null,androidLayoutFrame=0,androidFocusTimer=0;
function androidVisibleGeometry(layoutHeight,viewport,nativeGeometry){
 const valid=n=>Number.isFinite(n)&&n>0;
 const top=Number.isFinite(viewport?.offsetTop)?Math.max(0,viewport.offsetTop):0;
 const height=Math.max(1,Math.min(valid(layoutHeight)?layoutHeight:Infinity,valid(viewport?.height)?viewport.height:Infinity,nativeGeometry?.keyboard&&valid(nativeGeometry.height)?Math.max(1,nativeGeometry.height-top):Infinity));
 return {height,top,keyboard:!!nativeGeometry?.keyboard};
}
function androidLayoutGeometry(){return androidVisibleGeometry(window.innerHeight,window.visualViewport,androidImeGeometry)}
function keepAndroidFieldVisible(){
 if(!isAndroidNative())return;
 const focused=document.activeElement;
 if(!focused?.matches?.('input:not([type=checkbox]):not([type=radio]),textarea,select,[contenteditable=true]'))return;
 const scroller=focused.closest('.book-scroll')||focused.closest('dialog[open]')||document.getElementById('android-scroll-shell');
 if(!scroller)return;
 const field=focused.getBoundingClientRect(),rect=scroller.getBoundingClientRect();
 if(field.bottom>rect.bottom-14||field.top<rect.top+10){
   // Tall textareas align their top so typing can use the textarea's own scroll.
   const delta=field.height>rect.height-24?field.top-rect.top-10:field.bottom>rect.bottom-14?field.bottom-rect.bottom+14:field.top-rect.top-10;
   scroller.scrollTop+=delta;
 }
}
function fitAndroidViewport(){
 const geometry=androidLayoutGeometry();
 if(!Number.isFinite(geometry.height))return;
 const root=document.documentElement;
 root.style.setProperty('--ttc-android-visible-height',geometry.height+'px');
 root.style.setProperty('--ttc-android-viewport-top',geometry.top+'px');
 root.classList.toggle('android-ime-open',geometry.keyboard);
 if(modal.open&&modal.classList.contains('book-dialog'))fitBookDialog();
 keepAndroidFieldVisible();
}
function initializeAndroidLayout(){
 if(!isAndroidNative()||document.getElementById('android-scroll-shell'))return;
 const root=document.documentElement,header=document.querySelector('header'),main=$('#app'),shell=document.createElement('div');
 root.classList.add('native-android','native-app');shell.id='android-scroll-shell';header.after(shell);shell.append(main);
 androidImeGeometry=window.__ttcAndroidIme||null;
 const schedule=()=>{if(androidLayoutFrame)return;androidLayoutFrame=window.requestAnimationFrame(()=>{androidLayoutFrame=0;fitAndroidViewport()})};
 window.addEventListener('ttc-android-ime',e=>{androidImeGeometry=e.detail;schedule()});
 window.addEventListener('resize',schedule);window.visualViewport?.addEventListener('resize',schedule);
 window.visualViewport?.addEventListener('scroll',schedule);
 document.addEventListener('focusin',()=>{schedule();clearTimeout(androidFocusTimer);androidFocusTimer=setTimeout(schedule,250)});
 document.addEventListener('focusout',()=>{clearTimeout(androidFocusTimer);androidFocusTimer=setTimeout(schedule,250)});
 schedule();
}

function bookDialogLayout(){modal.classList.add('book-dialog');const content=document.createElement('div');content.className='book-scroll';while(modal.children.length>1)content.append(modal.children[1]);modal.append(content);if(!modal.open)modal.showModal();content.scrollTop=0;fitBookDialog()}
function fitBookDialog(){if(!modal.open||!modal.classList.contains('book-dialog'))return;if(isAndroidNative()){const g=androidLayoutGeometry();modal.style.maxHeight=Math.max(1,g.height-16)+'px';modal.style.top=(g.top+8)+'px';modal.style.bottom='auto';modal.style.margin='0 auto';keepAndroidFieldVisible();return}const v=window.visualViewport;if(v){const style=isIOSNative()?getComputedStyle(document.body):null,top=style?parseFloat(style.paddingTop)||0:0,bottom=style?parseFloat(style.paddingBottom)||0:0;modal.style.maxHeight=Math.max(0,v.height-top-bottom-24)+'px';modal.style.top=(v.offsetTop+top)+'px';modal.style.bottom='auto';modal.style.margin='12px auto 0'}const focused=document.activeElement;if(focused&&modal.contains(focused)&&/^(INPUT|TEXTAREA|SELECT)$/.test(focused.tagName)){const a=focused.getBoundingClientRect(),m=modal.querySelector('.book-scroll').getBoundingClientRect();if(a.bottom>m.bottom-20||a.top<m.top+10)focused.scrollIntoView({block:'center',behavior:'auto'})}}
window.visualViewport?.addEventListener('resize',fitBookDialog);window.visualViewport?.addEventListener('scroll',fitBookDialog);modal.addEventListener('focusin',()=>setTimeout(fitBookDialog,100));modal.addEventListener('close',()=>{if(modal.open)return;modal.classList.remove('book-dialog');modal.style.maxHeight=modal.style.top=modal.style.bottom=modal.style.margin='';modal.dataset.bookEditor='';modal.oninput=modal.onchange=modal.oncancel=null});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopScan()});window.addEventListener('pagehide',stopScan);function ttcIsSearchField(field){return field?.tagName==='INPUT'&&['text','search'].includes(field.type)&&(field.type==='search'||field.id==='query'||field.id==='queryAuthor'||/search/i.test((field.id||'')+' '+(field.getAttribute('aria-label')||'')+' '+(field.placeholder||'')))}
function ttcPrepareSearchField(field){if(!ttcIsSearchField(field))return;field.setAttribute('autocorrect','off');field.setAttribute('autocapitalize','off');field.setAttribute('autocomplete','off');field.spellcheck=false;field.setAttribute('data-gramm','false')}
function ttcPrepareSearchFields(root){if(root?.matches?.('input'))ttcPrepareSearchField(root);root?.querySelectorAll?.('input').forEach(ttcPrepareSearchField)}
if(typeof MutationObserver==='function'&&document.body){ttcPrepareSearchFields(document.body);new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1)ttcPrepareSearchFields(node)}).observe(document.body,{childList:true,subtree:true})}
document.addEventListener('focusin',e=>{const field=e.target;if(ttcIsSearchField(field)){ttcPrepareSearchField(field);if(field.value&&!field.dataset.ttcRestoreFocus){field.value='';field.dispatchEvent(new Event('input',{bubbles:true}))}}});window.addEventListener('popstate',()=>{if(!isAndroidNative()&&!isIOSNative()&&ttcNavigationStack.length)ttcHandleBack()});
async function tuneCamera(track,mode='continuous',point){
 const c=track?.getCapabilities?.()||{},focus={};
 if(Array.isArray(c.focusMode)&&c.focusMode.includes(mode))focus.focusMode=mode;
 if(point&&c.pointsOfInterest)focus.pointsOfInterest=[point];
 if(Object.keys(focus).length)try{await track.applyConstraints({advanced:[focus]})}catch{}
}
function scanPermissionHelp(){return /iPhone|iPad|iPod/i.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1?' In Safari, open the page menu → Website Settings → Camera → Allow.':' Allow camera access in your browser or device settings.'}
function attachISBNScanIcon(input,onScan,openScanner){
 if(!input||input.dataset.ttcScanner)return;
 input.dataset.ttcScanner='true';const button=document.createElement('button');button.type='button';button.className='secondary ttc-isbn-scan';button.setAttribute('aria-label','Scan ISBN');button.innerHTML='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M7 7v10m3-10v10m4-10v10m3-10v10"/></svg>';button.onclick=openScanner||(()=>scanIntoIsbn(input,onScan));if(!input.parentElement?.matches('.isbn-input-wrap,.isbn-query-wrap')){const wrap=document.createElement('div');wrap.className='isbn-input-wrap';input.before(wrap);wrap.append(input)}input.parentElement.append(button);
 if(typeof addFreeScanLabel==='function')addFreeScanLabel(input.parentElement);
 input.addEventListener('input',()=>{
  if(!input.disabled&&input.dataset.scannedIsbn&&normISBN(input.value)!==input.dataset.scannedIsbn)delete input.dataset.scannedIsbn;
 });
}
function scanIntoIsbn(input,onScan){
 if(!input?.isConnected)return;
 if(freeScansFull())return alert(freeScanLimitMessage);
 const d=document.createElement('dialog');d.setAttribute('aria-label','Scan ISBN');document.body.append(d);d.showModal();const finish=isbn=>{stopScan();d.close();d.remove();if(isbn&&input.isConnected){input.dataset.scannedIsbn=isbn;input.value=isbn;input.dispatchEvent(new Event('input',{bubbles:true}));onScan?.()}};d.oncancel=e=>{e.preventDefault();finish()};startScan({container:d,finish});}
// Use short local tones. Mobile browsers can require a user gesture to
// unlock audio, so prepare on Add navigation / scanner activation.
let isbnAudio=null;
function prepareScanAudio(){
 const Audio=window.AudioContext||window.webkitAudioContext;
 if(!Audio)return;
 try{
  if(!isbnAudio||isbnAudio.state==='closed')isbnAudio=new Audio();
  if(isbnAudio.state==='suspended')isbnAudio.resume().catch(()=>{});
 }catch{/* Colour and vibration still work without audio. */}
}
function scanFeedback(valid){
 try{navigator.vibrate?.(valid?65:[65,40,65])}catch{}
 try{
  const ctx=isbnAudio;
  if(ctx?.state!=='running')return;
  const tone=(type,hz,delay,length,volume)=>{
   const osc=ctx.createOscillator(),gain=ctx.createGain(),at=ctx.currentTime+delay;
   osc.type=type;osc.frequency.value=hz;gain.gain.setValueAtTime(0,at);
   gain.gain.linearRampToValueAtTime(volume,at+.01);
   gain.gain.exponentialRampToValueAtTime(.0001,at+length);
   osc.connect(gain);gain.connect(ctx.destination);
   osc.onended=()=>{osc.disconnect();gain.disconnect()};
   osc.start(at);osc.stop(at+length+.01);
  };
  if(valid){tone('sine',880,0,.22,.17);tone('sine',1318.51,.085,.29,.13)}
  else tone('sawtooth',125,0,.24,.14);
 }catch{/* Audio is optional. */}
}
async function startScan(target=null,attempt=0){
 if(freeScansFull()){target?.finish();return alert(freeScanLimitMessage)}
 if(!target&&freeMobile()&&books.length>=freeMobileLimits.books)return alert(freeBookLimitMessage);
 pauseScan();clearTimeout(scanIdle);const generation=scanGeneration;
 const container=target?.container||modal,scanEl=id=>container.querySelector('#'+id);
 const inline=!!target?.inline;
 target?.claim?.(generation);
 prepareScanAudio();
 const preview='<div class="scan-preview"><video id="camera" autoplay muted playsinline></video><div class="scan-guide" aria-hidden="true"><i></i></div></div>';
 const controls='<p id="scanmsg" role="status">Opening Camera…</p><button type="button" class="secondary ttc-flash" id="scanTorch" aria-label="Flash Unavailable" disabled>⚡̸</button>';
 container.innerHTML=inline?preview+controls:
  '<div class="row spread ttc-scan-heading"><h2>Scan ISBN</h2><button type="button" class="secondary" id="scanCancel">Cancel</button></div>'+preview+controls;
 if(!inline)addFreeScanLabel(container.querySelector('.ttc-scan-heading'));
 if(!inline&&!container.open)container.showModal();
 container.scrollTop=0;
 const video=scanEl('camera'),msg=scanEl('scanmsg'),guide=container.querySelector('.scan-guide'),torch=scanEl('scanTorch');if(!inline)scanEl('scanCancel').onclick=()=>{if(target)return target.finish();endRapid();closeModal()};
 let active=true,accepted=false,torchOn=false,flashMode='auto';try{flashMode=localStorage.getItem('ttc-scanner-flash')||'auto'}catch{}
 scanStop=()=>{active=false;video.srcObject=null};
 const live=()=>active&&generation===scanGeneration&&(inline?container.isConnected&&tab==='add'&&!document.hidden:container.open);
 function recover(error){
  if(!live())return;
  const denied=/NotAllowed|Permission|SecurityError/i.test((error?.name||'')+' '+(error?.message||''));
  if(inline)return target.failed();
  stopScan();const retryGeneration=scanGeneration;
  if(!denied&&attempt<2){
   msg.textContent='Reconnecting Camera…';
   setTimeout(()=>{if(container.open&&retryGeneration===scanGeneration&&!document.hidden)startScan(target,attempt+1)},700*(attempt+1));
  }else msg.textContent='Camera unavailable: '+(error?.message||'Unable to start camera.')+scanPermissionHelp()+' You can enter the ISBN manually.';
 }
 let lastBad='',lastSeen=0,clearInvalid;
 const hint=inline?'':'Align the ISBN barcode inside the guide.';
 function invalid(code){
  const now=Date.now(),repeat=lastBad===code&&now-lastSeen<1400;
  lastBad=code;lastSeen=now;
  if(!repeat)scanFeedback(false);
  guide.classList.add('scan-invalid');msg.textContent='Invalid ISBN';
  clearTimeout(clearInvalid);
  clearInvalid=setTimeout(()=>{if(live()&&!accepted){guide.classList.remove('scan-invalid');msg.textContent=hint}},900);
 }
 const found=s=>{
  if(!live()||accepted||!s)return;
  const code=String(s).trim();
  if(!code)return;
  if(!/^(?:97[89][0-9]{10}|[0-9]{9}[0-9X])$/i.test(code)||!validISBN(code)){invalid(code);return}
  accepted=true;clearTimeout(clearInvalid);const isbn=normISBN(code);
  guide.classList.remove('scan-invalid');guide.classList.add('scan-success');
  msg.textContent='ISBN Scanned: '+isbn;scanFeedback(true);
  setTimeout(()=>{if(!live())return;if(target){target.finish(isbn);return}closeModal(rapidActive);if(tab!=='add')go('add');$('#query').value=isbn;$('#query').dataset.scannedIsbn=isbn;$('#lookupMode').value='isbn';$('#lookupMode').onchange?.();if(rapidActive&&books.some(b=>b.isbn&&normISBN(b.isbn)===isbn)){rapid.duplicates++;rapidSummary()}lookup(isbn,'isbn','',isbn)},350);
 };
 try{
  if(!navigator.mediaDevices?.getUserMedia)throw Error('Camera requires HTTPS.');
  if(!stream?.getVideoTracks().some(t=>t.readyState==='live')){
   const acquired=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false});
   if(!live()){acquired.getTracks().forEach(t=>t.stop());return}stream=acquired;
  }
  const track=stream.getVideoTracks()[0],caps=track.getCapabilities?.()||{};
  video.srcObject=stream;await Promise.race([video.play(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Camera startup timed out.')),12000))]);if(!live())return;
  await tuneCamera(track);if(!live())return;
  if(Array.isArray(caps.focusMode)&&caps.focusMode.includes('single-shot')){
   const refocus=async (point)=>{await tuneCamera(track,'single-shot',point);setTimeout(()=>{if(live())tuneCamera(track)},800)};
   video.onclick=e=>{const r=video.getBoundingClientRect(),x=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y=Math.max(0,Math.min(1,(e.clientY-r.top)/r.height));refocus({x,y});const indicator=document.createElement('span');indicator.className='ttc-focus-indicator';indicator.style.left=x*100+'%';indicator.style.top=y*100+'%';video.parentElement.append(indicator);setTimeout(()=>indicator.remove(),850)};
  }
  if(caps.torch===true||Array.isArray(caps.torch)&&caps.torch.includes(true)||typeof track.getSettings?.().torch==='boolean'){torch.disabled=false;const drawFlash=()=>{torch.setAttribute('aria-label','Flash '+flashMode);torch.textContent=flashMode==='auto'?'⚡ A':flashMode==='on'?'⚡':'⚡̸';torch.classList.toggle('ttc-flash-on',flashMode==='on')};const setLight=async on=>{if(torchOn===on)return;try{await track.applyConstraints({advanced:[{torch:on}]});torchOn=on}catch{msg.textContent='Flashlight unavailable on this camera.'}};drawFlash();await setLight(flashMode==='on');torch.onclick=async()=>{flashMode=flashMode==='auto'?'on':flashMode==='on'?'off':'auto';try{localStorage.setItem('ttc-scanner-flash',flashMode)}catch{}drawFlash();await setLight(flashMode==='on')};}
  track.addEventListener?.('ended',()=>recover(Error('Camera stream interrupted.')),{once:true});let lastFrame=video.currentTime,lastFrameAt=Date.now(),lastLightAt=0,darkFrames=0;const lightProbe=document.createElement('canvas');lightProbe.width=24;lightProbe.height=18;const lightCtx=lightProbe.getContext('2d',{willReadFrequently:true});
  let detector=null,reader=null;if('BarcodeDetector' in window){try{detector=new BarcodeDetector({formats:['ean_13','ean_8','upc_a','upc_e']})}catch{try{detector=new BarcodeDetector({formats:['ean_13']})}catch{}}}
  if(!detector){msg.textContent='Loading barcode reader…';if(!window.ZXingBrowser)await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='zxing-browser.min.js';script.onload=resolve;script.onerror=()=>reject(Error('Barcode reader unavailable'));document.head.append(script);setTimeout(()=>reject(Error('Barcode reader load timed out')),15000)});if(!live())return;reader=new ZXingBrowser.BrowserMultiFormatReader()}
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});msg.textContent=hint;
  const loop=async()=>{if(!live()||accepted)return;if(video.currentTime!==lastFrame){lastFrame=video.currentTime;lastFrameAt=Date.now()}else if(Date.now()-lastFrameAt>6000){recover(Error('Camera preview stopped.'));return}try{if(caps.torch&&flashMode==='auto'&&!torchOn&&lightCtx&&video.videoWidth&&Date.now()-lastLightAt>700){lastLightAt=Date.now();lightCtx.drawImage(video,0,0,24,18);const pixels=lightCtx.getImageData(0,0,24,18).data;let brightness=0;for(let i=0;i<pixels.length;i+=4)brightness+=(pixels[i]+pixels[i+1]+pixels[i+2])/3;darkFrames=brightness/(pixels.length/4)<35?darkFrames+1:0;if(darkFrames>=3){try{await track.applyConstraints({advanced:[{torch:true}]});torchOn=true}catch{}darkFrames=0}}if(detector){const codes=(await detector.detect(video)).map(b=>b.rawValue).filter(Boolean);found(codes.find(v=>/^(?:978|979)\d{10}$/.test(v)&&validISBN(v))||codes[0])}else if(video.videoWidth){canvas.width=video.videoWidth;canvas.height=video.videoHeight;ctx.drawImage(video,0,0);found(reader.decodeFromCanvas(canvas).getText())}}catch{}if(live()&&!accepted)setTimeout(loop,200)};loop();
 }catch(e){recover(e)}
}
const currentReadingService=value=>typeof value==='string'&&/^kindle\s+unlimited$/i.test(value.trim())?'Kindle+':value;
const fields=[['title','Title'],['author','Author(s)'],['isbn','ISBN'],['publisher','Publisher'],['published','Publication Date'],['pages','Total Pages','number'],['genre','Genre / Categories'],['series','Series'],['volume','Volume'],['language','Language'],['shelf','Bookcase / Shelf'],['acquired','Date Acquired','date'],['edition','Edition']];
function validQuad(q){if(q.length!==4||q.some(p=>!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)))return false;let area=0;for(let i=0;i<4;i++){const a=q[i],b=q[(i+1)%4],c=q[(i+2)%4];if((b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x)<=.0001)return false;area+=a.x*b.y-a.y*b.x}return area>.025}
function detectCoverQuad(data, width, height) {
  const points = photoEdgeQuad(data, width, height);
  return {points:points || fullPhotoFrame(), detected:Boolean(points)};
}
function quadMap(q,u,v){const [a,b,c,d]=q,dx1=b.x-c.x,dx2=d.x-c.x,dy1=b.y-c.y,dy2=d.y-c.y,dx3=a.x-b.x+c.x-d.x,dy3=a.y-b.y+c.y-d.y,det=dx1*dy2-dx2*dy1;const g= Math.abs(det)>1e-10?(dx3*dy2-dx2*dy3)/det:0,h=Math.abs(det)>1e-10?(dx1*dy3-dx3*dy1)/det:0,den=1+g*u+h*v;return {x:(a.x+(b.x-a.x+g*b.x)*u+(d.x-a.x+h*d.x)*v)/den,y:(a.y+(b.y-a.y+g*b.y)*u+(d.y-a.y+h*d.y)*v)/den}}
function fullPhotoFrame() {
  return [{x:0, y:0}, {x:1, y:0}, {x:1, y:1}, {x:0, y:1}];
}

// Score a change of material separately from a change in illumination. The
// outside of a cast shadow often has the same hue as the surrounding table.
function coverEdgeMaps(data, width, height) {
  const size = width * height;
  const rgb = new Float32Array(3 * size);
  const palette = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const left = x ? p-1 : p, right = x+1 < width ? p+1 : p;
      const top = y ? p-width : p, bottom = y+1 < height ? p+width : p;
      for (let c=0; c<3; c++) {
        rgb[3*p+c] = (4*data[4*p+c] + data[4*left+c] + data[4*right+c] +
          data[4*top+c] + data[4*bottom+c]) / 8;
      }
      if (((!x || x===width-1) && y%6===0) || ((!y || y===height-1) && x%6===0)) {
        const r=rgb[3*p], g=rgb[3*p+1], b=rgb[3*p+2];
        if (!palette.some(a=>Math.abs(r-a[0])+Math.abs(g-a[1])+Math.abs(b-a[2])<35)) palette.push([r,g,b]);
      }
    }
  }
  const background = new Float32Array(size);
  for (let p=0; p<size; p++) {
    const r=rgb[3*p], g=rgb[3*p+1], b=rgb[3*p+2];
    let best = 100;
    for (const [pr,pg,pb] of palette) {
      const dr=r-pr, dg=g-pg, db=b-pb;
      const light=(dr+dg+db)/3, ratio=(r+g+b+25)/(pr+pg+pb+25);
      const additive=(Math.abs(dr-light)+Math.abs(dg-light)+Math.abs(db-light))/3;
      const scaled=(Math.abs(r-pr*ratio)+Math.abs(g-pg*ratio)+Math.abs(b-pb*ratio))/3;
      const distance=Math.min(additive,scaled) + Math.abs(light)*.13;
      if (distance<best) best=distance;
    }
    background[p]=best;
  }
  function axisMaps(vertical) {
    const across=vertical?width:height, along=vertical?height:width, stride=vertical?1:width;
    const radius=Math.max(2,Math.min(5,Math.round(across*.025)));
    const maps=[new Float32Array(size),new Float32Array(size)];
    for (let u=0; u<along; u++) for (let v=2; v<across-2; v++) {
      const p=vertical?u*width+v:v*width+u, wide=Math.min(radius,v,across-1-v)*stride;
      const l=3*(p-stride), r=3*(p+stride), wl=3*(p-wide), wr=3*(p+wide);
      let narrow=0, broad=0, consistency=0;
      for (let c=0; c<3; c++) {
        const step=rgb[r+c]-rgb[l+c], sustained=rgb[wr+c]-rgb[wl+c];
        narrow+=Math.abs(step); broad+=Math.abs(sustained);
        if (step*sustained>0) consistency+=Math.min(Math.abs(step),Math.abs(sustained));
      }
      narrow/=3; broad/=3; consistency/=3;
      // A thin printed rule has opposite transitions nearby. A penumbra
      // changes brightness over several pixels. Reward a sustained sharp step.
      const sharp=Math.min(1,narrow/(broad+1)*1.35);
      const edge=Math.min(45,consistency)*(.3+.7*sharp) + Math.min(20,narrow)*.24;
      const far=Math.min(radius*2,v,across-1-v)*stride;
      const material=((background[p+wide]-background[p-wide]) + (background[p+far]-background[p-far]))/2;
      for (let side=0; side<2; side++) {
        const inward=side ? -material : material;
        maps[side][p]=Math.max(0,edge*(.72+Math.max(-.45,Math.min(.75,inward/22))));
      }
    }
    return maps;
  }
  return {vertical:axisMaps(true), horizontal:axisMaps(false)};
}

// Vote for straight boundaries anywhere in the image. Keep distinct lines
// and prefix sums so each candidate can be scored between its actual corners.
function coverLines(map,width,height,vertical) {
  const across=vertical?width:height, along=vertical?height:width, mid=(along-1)/2;
  const edges=[];
  for (let u=0; u<along; u++) for (let v=2; v<across-2; v++) {
    const p=vertical?u*width+v:v*width+u, stride=vertical?1:width, strength=map[p];
    if (strength>=5 && strength>=map[p-stride] && strength>map[p+stride]) edges.push([u-mid,v,strength]);
  }
  const peaks=[];
  for (let angle=-16; angle<=16; angle++) {
    const slope=angle/20, votes=new Float32Array(across);
    for (const [u,v,strength] of edges) {
      const center=Math.round(v-u*slope);
      if (center>0 && center<across-1) votes[center]+=Math.min(32,strength);
    }
    for (let v=2; v<across-2; v++) {
      if (votes[v]>=votes[v-1] && votes[v]>votes[v+1]) {
        const score=votes[v]+(votes[v-1]+votes[v+1])*.7;
        if (score>along*.7) peaks.push({center:v,slope,score});
      }
    }
  }
  peaks.sort((a,b)=>b.score-a.score);
  const lines=[];
  for (const peak of peaks) {
    if (lines.some(l=>Math.abs(l.center-peak.center)<3.3 && Math.abs(l.slope-peak.slope)*along<9)) continue;
    const {center,slope}=peak, prefix=new Float32Array(along+1), hits=new Float32Array(along+1);
    const intercept=center-slope*mid;
    for (let u=0; u<along; u++) {
      const v=Math.round(intercept+slope*u), p=vertical?u*width+v:v*width+u, stride=vertical?1:width;
      const strength=v<2 || v>=across-2 ? 0 : Math.max(map[p],map[p-stride]*.84,map[p+stride]*.84);
      prefix[u+1]=prefix[u]+Math.min(34,strength);
      hits[u+1]=hits[u]+Number(strength>=5.5);
    }
    lines.push({center,slope,intercept,prefix,hits});
    if (lines.length===11) break;
  }
  return lines;
}

function coverSideScore(line,start,end) {
  const clamp = n=>Math.max(0,Math.min(line.prefix.length-1,Math.round(n)));
  const a=clamp(start), b=clamp(end), len=b-a;
  if (len<12) return 0;
  const slice=(arr,i,j)=>(arr[j]-arr[i])/(j-i);
  const coverage=slice(line.hits,a,b);
  if (coverage<.56) return 0;
  const inset=Math.max(3,Math.round(len*.17));
  const corners=Math.min(slice(line.prefix,a,a+inset),slice(line.prefix,b-inset,b));
  // A seam on a countertop continues well past the alleged book corners.
  const lo=clamp(a-inset), hi=clamp(b+inset);
  const extension=((a>lo ? slice(line.prefix,lo,a) : 0)+(hi>b ? slice(line.prefix,b,hi) : 0))/2;
  return (.62*slice(line.prefix,a,b)+.38*corners)*coverage - .23*extension;
}

function photoEdgeQuad(data,width,height) {
  if (Math.min(width,height)<20) return null;
  const maps=coverEdgeMaps(data,width,height);
  const [left,right]=maps.vertical.map(m=>coverLines(m,width,height,true));
  const [top,bottom]=maps.horizontal.map(m=>coverLines(m,width,height,false));
  const intersect=(v,h)=>{
    const x=(v.intercept+v.slope*h.intercept)/(1-v.slope*h.slope);
    return {x,y:h.intercept+h.slope*x};
  };
  let best=null;
  const candidates=[];
  for (const l of left) for (const r of right) {
    if (r.center-l.center<width*.19 || Math.abs(r.slope-l.slope)>.65) continue;
    for (const t of top) for (const b of bottom) {
      if (b.center-t.center<height*.19 || Math.abs(t.slope-b.slope)>.65) continue;
      const q=[intersect(l,t),intersect(r,t),intersect(r,b),intersect(l,b)];
      if (q.some(p=>p.x<.5 || p.y<.5 || p.x>width-1.5 || p.y>height-1.5)) continue;
      const [tl,tr,br,bl]=q;
      const area=((br.x-tl.x)*(bl.y-tr.y)-(br.y-tl.y)*(bl.x-tr.x))/(2*width*height);
      if (area<.125 || area>.96) continue;
      const scores=[coverSideScore(l,tl.y,bl.y),coverSideScore(r,tr.y,br.y),
        coverSideScore(t,tl.x,tr.x),coverSideScore(b,bl.x,br.x)];
      const weakest=Math.min(...scores);
      if (weakest<4.5) continue;
      const mean=scores.reduce((sum,n)=>sum+n,0)/4;
      const score=(.58*mean+.42*weakest)*Math.pow(area,.42);
      if (score<5.5) continue;
      const candidate={q,score,weakest,area};
      candidates.push(candidate);
      if (!best || score>best.score) best=candidate;
    }
  }
  if (!best) return null;
  // An inset title panel can have stronger edges than the book itself.
  // Prefer an independently supported outer cover when all four of its
  // sides surround the panel by a visible margin.
  const inner=best;
  const margin=Math.max(2,Math.min(width,height)*.025);
  function surroundsPanel(candidate) {
    if (candidate.area<inner.area*1.55 || candidate.weakest<7 ||
        candidate.score<inner.score*.48) return false;
    return candidate.q.every((a,i)=>{
      const b=candidate.q[(i+1)%4], dx=b.x-a.x, dy=b.y-a.y;
      const required=margin*Math.hypot(dx,dy);
      return inner.q.every(p=>dx*(p.y-a.y)-dy*(p.x-a.x)>required);
    });
  }
  let outer=null;
  for (const candidate of candidates) {
    if ((!outer || candidate.score>outer.score) && surroundsPanel(candidate)) outer=candidate;
  }
  if (outer) best=outer;
  const points=best.q.map(p=>({x:p.x/(width-1),y:p.y/(height-1)}));
  return validQuad(points) ? points : null;
}

// Isolate ink on a mostly light sheet. A local average separates handwriting
// from gradual changes in illumination. Keep uncertain or busy pages intact.
function detectSignatureInk(data, w, h) {
  const pixels = new Uint8Array(w*h), stride = w+1, sums = new Uint32Array(stride*(h+1));
  let light = 0;
  for (let y=0; y<h; y++) {
    let row = 0;
    for (let x=0; x<w; x++) {
      const i=y*w+x, n=i*4;
      const lum=pixels[i]=Math.round(.299*data[n]+.587*data[n+1]+.114*data[n+2]);
      light += Number(lum > 140);
      row += lum;
      sums[(y+1)*stride+x+1] = sums[y*stride+x+1]+row;
    }
  }
  if (light < w*h*.65) return null;
  const radius = Math.max(3, Math.round(Math.min(w,h)*.045));
  const cols=new Uint32Array(w), rows=new Uint32Array(h);
  let ink = 0;
  for (let y=1; y<h-1; y++) {
    for (let x=1; x<w-1; x++) {
      const l=Math.max(0,x-radius), r=Math.min(w,x+radius+1);
      const t=Math.max(0,y-radius), b=Math.min(h,y+radius+1);
      const average=(sums[b*stride+r]-sums[t*stride+r]-sums[b*stride+l]+sums[t*stride+l])/((b-t)*(r-l));
      if (pixels[y*w+x] < average-34) { cols[x]++; rows[y]++; ink++; }
    }
  }
  if (ink < Math.max(18,w*h*.0008) || ink > w*h*.14) return null;
  function limits(hist) {
    const tail = Math.floor(ink*.003);
    let a=0, b=hist.length-1, n=0;
    while (a<b && n+hist[a]<=tail) n+=hist[a++];
    n=0;
    while (b>a && n+hist[b]<=tail) n+=hist[b--];
    return [a/(hist.length-1), b/(hist.length-1)];
  }
  const [x0,x1]=limits(cols), [y0,y1]=limits(rows);
  if (x1-x0 < .08 || y1-y0 < .02 || (x1-x0)*(y1-y0)>.66) return null;
  const padX=Math.max(.035,(x1-x0)*.055), padY=Math.max(.045,(y1-y0)*.18);
  const left=Math.max(0,x0-padX), right=Math.min(1,x1+padX);
  const top=Math.max(0,y0-padY), bottom=Math.min(1,y1+padY);
  return [{x:left,y:top},{x:right,y:top},{x:right,y:bottom},{x:left,y:bottom}];
}

function suggestPhotoFrame(data, w, h, signature) {
  if (signature) {
    const ink = detectSignatureInk(data,w,h);
    if (ink && validQuad(ink)) return {points:ink, detected:true};
  }
  return detectCoverQuad(data,w,h);
}

function softenPhotoShadows(image) {
  const {data, width, height} = image;
  const grid = 8, cells = Array.from({length:grid*grid}, () => new Uint32Array(32));
  for (let y=0; y<height; y+=2) {
    for (let x=0; x<width; x+=2) {
      const i=(y*width+x)*4, lum=.299*data[i]+.587*data[i+1]+.114*data[i+2];
      cells[Math.floor(y*grid/height)*grid+Math.floor(x*grid/width)][Math.floor(lum/8)]++;
    }
  }
  const lights = cells.map(counts => {
    const target=counts.reduce((sum,n)=>sum+n,0)*.85;
    let sum=0;
    for (let i=0; i<counts.length; i++) {
      sum+=counts[i];
      if (sum>=target) return i*8+4;
    }
    return 255;
  });
  const white = lights.slice().sort((a,b)=>b-a)[Math.floor(lights.length*.1)];
  // Change only locally dim paper or artwork. Preserve uniformly dark material.
  const gain=lights.map(lum => lum<70 ? 1 : Math.min(1.27, 1+.75*Math.max(0,white/Math.max(1,lum)-1)));
  for (let y=0; y<height; y++) {
    const gy=Math.max(0,Math.min(grid-1,(y+.5)*grid/height-.5)), row=Math.floor(gy), fy=gy-row;
    for (let x=0; x<width; x++) {
      const gx=Math.max(0,Math.min(grid-1,(x+.5)*grid/width-.5)), col=Math.floor(gx), fx=gx-col;
      const nextRow=Math.min(grid-1,row+1), nextCol=Math.min(grid-1,col+1);
      const g=(1-fy)*((1-fx)*gain[row*grid+col]+fx*gain[row*grid+nextCol])+
        fy*((1-fx)*gain[nextRow*grid+col]+fx*gain[nextRow*grid+nextCol]);
      const i=(y*width+x)*4;
      for (let c=0; c<3; c++) data[i+c]=Math.min(255,data[i+c]*g);
    }
  }
}

function rectifyCover(source, q, reduceShadows=false, maxDimension=800) {
  if (!validQuad(q)) throw Error('Move the corners to outline the photo.');
  const dist=(a,b)=>Math.hypot((a.x-b.x)*source.width,(a.y-b.y)*source.height);
  const w=Math.max(dist(q[0],q[1]),dist(q[2],q[3])), h=Math.max(dist(q[0],q[3]),dist(q[1],q[2]));
  const scale=Math.min(1,maxDimension/Math.max(w,h)), out=document.createElement('canvas');
  out.width=Math.max(1,Math.round(w*scale)); out.height=Math.max(1,Math.round(h*scale));
  const [a,b,c,d]=q, dx1=b.x-c.x, dx2=d.x-c.x, dy1=b.y-c.y, dy2=d.y-c.y;
  const dx3=a.x-b.x+c.x-d.x, dy3=a.y-b.y+c.y-d.y, det=dx1*dy2-dx2*dy1;
  const g=Math.abs(det)>1e-10?(dx3*dy2-dx2*dy3)/det:0, k=Math.abs(det)>1e-10?(dx1*dy3-dx3*dy1)/det:0;
  const ax=b.x-a.x+g*b.x, ay=b.y-a.y+g*b.y, bx=d.x-a.x+k*d.x, by=d.y-a.y+k*d.y;
  const src=source.getContext('2d').getImageData(0,0,source.width,source.height).data;
  const ctx=out.getContext('2d'), image=ctx.createImageData(out.width,out.height);
  for (let y=0; y<out.height; y++) {
    const v=y/Math.max(1,out.height-1);
    for (let x=0; x<out.width; x++) {
      const u=x/Math.max(1,out.width-1), denominator=1+g*u+k*v;
      const px=Math.max(0,Math.min(source.width-1,(a.x+ax*u+bx*v)*(source.width-1)/denominator));
      const py=Math.max(0,Math.min(source.height-1,(a.y+ay*u+by*v)*(source.height-1)/denominator));
      const l=Math.floor(px), t=Math.floor(py), r=Math.min(source.width-1,l+1), bot=Math.min(source.height-1,t+1), fx=px-l, fy=py-t;
      const i=(y*out.width+x)*4;
      for (let ch=0; ch<3; ch++) {
        const top=(1-fx)*src[4*(t*source.width+l)+ch]+fx*src[4*(t*source.width+r)+ch];
        const bottom=(1-fx)*src[4*(bot*source.width+l)+ch]+fx*src[4*(bot*source.width+r)+ch];
        image.data[i+ch]=(1-fy)*top+fy*bottom;
      }
      image.data[i+3]=255;
    }
  }
  if (reduceShadows) softenPhotoShadows(image);
  ctx.putImageData(image,0,0);
  return out.toDataURL('image/jpeg',.83);
}

function openPhotoDialog(title, content) {
  const dialog=document.createElement('dialog');
  dialog.className='book-photo-dialog';
  dialog.setAttribute('aria-label',title);
  dialog.innerHTML='<div class="photo-dialog-heading"><h2></h2><button type="button" class="secondary" data-cancel>Cancel</button></div>'+content;
  dialog.querySelector('h2').textContent=title;
  document.body.append(dialog);
  dialog.showModal();
  let resolveValue;
  const result=new Promise(resolve=>{resolveValue=resolve});
  function finish(value=null) {
    if (!dialog.open) return;
    modal.removeEventListener('close',parentClosed);
    dialog.close();
    dialog.remove();
    resolveValue(value);
  }
  function parentClosed() { finish(); }
  // The previous book dialog can still have a queued close event when a
  // standalone dialog (for example the reading log) opens on the same tick.
  if(modal.open)modal.addEventListener('close',parentClosed);
  dialog.querySelector('[data-cancel]').onclick=()=>finish();
  dialog.oncancel=e=>{e.preventDefault();finish()};
  return {dialog,result,finish};
}

function showUnsavedChangesDialog(onSave,onDiscard){
 const {dialog,finish}=openPhotoDialog('Unsaved Changes','<p class="unsaved-changes-message">You Have Unsaved Changes. Would You Like To Save Before Leaving?</p><div class="profile-leave-actions"><button type="button" data-save-leave data-confirm-action>Save And Close</button><button type="button" data-discard data-destructive-action>Discard Changes</button><button type="button" class="primary theme-cancel" data-stay>Cancel</button></div>');
 dialog.classList.add('unsaved-changes-dialog');
 dialog.querySelector('[data-cancel]')?.remove();
 dialog.querySelector('[data-stay]').onclick=()=>finish();
 dialog.querySelector('[data-discard]').onclick=()=>{finish();onDiscard()};
 dialog.querySelector('[data-save-leave]').onclick=()=>{finish();onSave()};
}
function beginBookPhotoLoading(form, button) {
  // A body overlay sits behind modal dialogs. Keep this status in the active
  // dialog's top layer while positioning it in the center of the phone.
  const owner=button.closest('dialog') || modal, indicator=document.createElement('div');
  indicator.className='book-photo-loading';
  indicator.setAttribute('role','status');
  indicator.setAttribute('aria-live','polite');
  indicator.innerHTML='<span class="book-photo-loading-spinner" aria-hidden="true"></span><span class="book-photo-loading-label">Opening Photo Editor…</span>';
  owner.append(indicator);
  button.setAttribute('aria-busy','true');
  let invalidated=false;
  const active=()=>!invalidated && form.isConnected && button.isConnected && modal.open && owner.isConnected && owner.open;
  const viewport=window.visualViewport;
  function place() {
    if (!viewport) return;
    indicator.style.left=(viewport.offsetLeft+viewport.width/2)+'px';
    indicator.style.top=(viewport.offsetTop+viewport.height/2)+'px';
  }
  let stopped=false;
  const observer=new MutationObserver(()=>{if (!active()) cancel();});
  function cancel() { invalidated=true;finish(); }
  function finish() {
    if (stopped) return;
    stopped=true;
    observer.disconnect();
    owner.removeEventListener('close',cancel);
    modal.removeEventListener('close',cancel);
    viewport?.removeEventListener('resize',place);
    viewport?.removeEventListener('scroll',place);
    window.removeEventListener('resize',place);
    indicator.remove();
    button.removeAttribute('aria-busy');
  }
  owner.addEventListener('close',cancel);
  modal.addEventListener('close',cancel);
  observer.observe(document.body,{childList:true,subtree:true});
  viewport?.addEventListener('resize',place);
  viewport?.addEventListener('scroll',place);
  window.addEventListener('resize',place);
  place();
  // Give the indicator a paint before cached image decoding or canvas work.
  const ready=new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  return {active,finish,ready};
}

async function cropExistingBookPhoto(source, form, button) {
  const loading=beginBookPhotoLoading(form,button);
  try {
    await loading.ready;
    if (!loading.active()) return null;
    const img=await catalogImagePixels(source);
    if (!loading.active()) return null;
    const canvas=document.createElement('canvas'), scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight));
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
    const file=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(Error('Cover unavailable')),'image/png'));
    if (!loading.active()) return null;
    const result=await editBookPhoto(file,form,false,{isCurrent:loading.active,onReady:loading.finish});
    return loading.active() ? result : null;
  } catch (error) {
    if (loading.active()) throw error;
    return null;
  } finally { loading.finish(); }
}

function rotatePhotoOutline(points) {
  // Clockwise rotation puts the previous bottom-left corner at the top left.
  return [points[3], points[0], points[1], points[2]].map(p => ({x:1-p.y, y:p.x}));
}

function movePhotoOutline(points, index, edge, dx, dy) {
  const nextIndex=(index+1)%4, moving=edge ? [index,nextIndex] : [index];
  // Move an edge as a unit; keep it parallel and stop both endpoints at the image border.
  const xs=moving.map(i=>points[i].x), ys=moving.map(i=>points[i].y);
  dx=Math.max(-Math.min(...xs),Math.min(1-Math.max(...xs),dx));
  dy=Math.max(-Math.min(...ys),Math.min(1-Math.max(...ys),dy));
  const next=points.map((p,i)=>moving.includes(i) ? {x:p.x+dx,y:p.y+dy} : p);
  return validQuad(next) ? next : null;
}

async function editBookPhoto(file, form, signature, options={}) {
  const img=new Image(), url=URL.createObjectURL(file);
  try {
    await new Promise((resolve,reject)=>{
      img.onload=resolve;
      img.onerror=()=>reject(Error('This photo format could not be opened. Try a JPEG or PNG image.'));
      img.src=url;
    });
    if (!form.isConnected || !modal.open || options.isCurrent?.()===false) return null;
    // Natural dimensions and drawImage use the same EXIF-aware image decode.
    // All outline points and outputs use this one oriented pixel coordinate space.
    let source=document.createElement('canvas');
    const scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight));
    source.width=Math.max(1,Math.round(img.naturalWidth*scale)); source.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const sc=source.getContext('2d',{willReadFrequently:true});
    sc.fillStyle='#fff'; sc.fillRect(0,0,source.width,source.height);
    sc.drawImage(img,0,0,source.width,source.height);
    const sample=document.createElement('canvas'), small=Math.min(1,280/Math.max(source.width,source.height));
    sample.width=Math.max(2,Math.round(source.width*small)); sample.height=Math.max(2,Math.round(source.height*small));
    const ctx=sample.getContext('2d'); ctx.drawImage(source,0,0,sample.width,sample.height);
    const suggestion=suggestPhotoFrame(ctx.getImageData(0,0,sample.width,sample.height).data,sample.width,sample.height,signature);
    let points=suggestion.points;
    const {dialog,result,finish}=openPhotoDialog(options.document?'Crop Document Photo':signature?'Crop Signature':'Crop Book Cover',
      '<div class="book-photo-body photo-crop-body"><p>Drag the corners or edges to outline the area to keep.</p>'+
      '<div data-outline><svg class="crop-overlay" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">'+
      '<path class="crop-mask" fill-rule="evenodd"/><path class="crop-border" vector-effect="non-scaling-stroke"/>'+
      '<path class="crop-line" vector-effect="non-scaling-stroke"/></svg></div>'+
      '<div class="photo-tools"><button type="button" class="secondary" data-rotate>Rotate 90°</button>'+
      '<button type="button" class="secondary" data-auto>Reset Outline</button></div>'+
      '<label class="check"><input type="checkbox" data-shadows> Reduce Shadows in Crop</label><p data-photo-error role="alert"></p></div>'+
      '<div class="photo-dialog-actions"><button type="button" class="secondary" data-full data-confirm-action>Use Full Photo</button>'+
      '<button type="button" data-apply data-confirm-action>Use Crop</button></div>');
    const el=key=>dialog.querySelector('[data-'+key+']'), stage=el('outline');
    const overlay=stage.querySelector('svg'), mask=overlay.querySelector('.crop-mask');
    const border=overlay.querySelector('.crop-border'), line=overlay.querySelector('.crop-line');
    stage.prepend(source);
    stage.style.setProperty('--image-ratio',String(source.width/source.height));
    el('shadows').checked=signature;

    let activePointer=null;
    function bindDrag(target,index,edge) {
      target.onpointerdown=event=>{
        if (activePointer || event.button!==0) return;
        const rect=source.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        activePointer={id:event.pointerId,target,points,x:event.clientX,y:event.clientY,rect};
        target.setPointerCapture(event.pointerId);
        event.preventDefault();
      };
      target.onpointermove=event=>{
        const drag=activePointer;
        if (!drag || drag.target!==target || event.pointerId!==drag.id) return;
        const next=movePhotoOutline(drag.points,index,edge,(event.clientX-drag.x)/drag.rect.width,(event.clientY-drag.y)/drag.rect.height);
        if (next) {points=next;draw();}
      };
      target.onpointerup=target.onpointercancel=target.onlostpointercapture=event=>{
        if (activePointer?.id===event.pointerId) activePointer=null;
      };
      target.onkeydown=event=>{
        const dir={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
        if (!dir) return;
        event.preventDefault();
        const step=event.shiftKey ? .025 : .005;
        const next=movePhotoOutline(points,index,edge,dir[0]*step,dir[1]*step);
        if (next) {points=next;draw();}
      };
    }
    const cornerNames=['Top left','Top right','Bottom right','Bottom left'], edgeNames=['Top','Right','Bottom','Left'];
    const controls=cornerNames.map((name,i)=>{
      const handle=document.createElement('button');
      handle.type='button'; handle.className='photo-corner';
      handle.setAttribute('aria-label',name+' corner. Drag or use the arrow keys.');
      bindDrag(handle,i,false);
      stage.append(handle);
      const edge=document.createElementNS('http://www.w3.org/2000/svg','line');
      edge.setAttribute('data-edge',edgeNames[i]); edge.setAttribute('vector-effect','non-scaling-stroke');
      overlay.append(edge);
      bindDrag(edge,i,true);
      return {handle,edge};
    });
    function draw() {
      const outline=points.map((p,i)=>(i?'L':'M')+p.x+' '+p.y).join(' ')+' Z';
      mask.setAttribute('d','M0 0 H1 V1 H0 Z '+outline);
      border.setAttribute('d',outline); line.setAttribute('d',outline);
      controls.forEach(({handle,edge},i)=>{
        const from=points[i],to=points[(i+1)%4];
        handle.style.left=from.x*100+'%'; handle.style.top=from.y*100+'%';
        edge.setAttribute('x1',from.x); edge.setAttribute('y1',from.y);
        edge.setAttribute('x2',to.x); edge.setAttribute('y2',to.y);
      });
    }
    el('auto').onclick=()=>{activePointer=null;points=suggestion.points;draw();};
    el('rotate').onclick=()=>{
      activePointer=null;
      const rotated=document.createElement('canvas');
      rotated.width=source.height; rotated.height=source.width;
      const g=rotated.getContext('2d',{willReadFrequently:true});
      g.setTransform(0,1,-1,0,rotated.width,0);g.drawImage(source,0,0);g.resetTransform();
      source.replaceWith(rotated);source=rotated;
      points=rotatePhotoOutline(points);suggestion.points=rotatePhotoOutline(suggestion.points);
      stage.style.setProperty('--image-ratio',String(source.width/source.height));draw();
    };
    function accept(full) {
      try { if(options.isCurrent?.()===false){finish();return;} finish(rectifyCover(source,full ? fullPhotoFrame() : points,!full && el('shadows').checked,options.document?1600:800)); }
      catch { el('photo-error').textContent='Unable to save this photo. Try again or choose a smaller image.'; }
    }
    el('apply').onclick=()=>accept(false);
    el('full').onclick=()=>accept(true);
    draw();
    options.onReady?.();
    return await result;
  } finally { URL.revokeObjectURL(url); }
}

function nativeBookCamera() {
  const cap=globalThis.Capacitor;
  if (!cap?.isNativePlatform?.() || cap.isPluginAvailable?.('Camera')===false) return null;
  return globalThis.TTCNativeCamera || cap.Plugins?.Camera || null;
}

async function captureBookPhoto(camera) {
  let photo;
  try {
    photo=await camera.getPhoto({
      source:'CAMERA', direction:'REAR', resultType:'uri', allowEditing:false,
      correctOrientation:true, saveToGallery:false, quality:95, width:2560, height:2560
    });
  } catch (err) {
    if (/cancel(?:led|ed)|no image picked/i.test(err?.message || '')) return null;
    if (/denied access to camera|camera permission/i.test(err?.message || '')) throw Error('Allow camera access in your phone settings to take a photo.');
    throw err;
  }
  if (!photo?.webPath) throw Error('The camera returned no photo. Please take it again.');
  const response=await fetch(photo.webPath);
  if (!response.ok) throw Error('The captured photo could not be opened. Please take it again.');
  return response.blob();
}

function signaturePhotoImage(src) {
  if (!/^(https:\/\/|data:image\/(jpeg|png|webp);base64,)/i.test(src || '')) return '';
  return '<img class="signature-photo-preview" alt="Signature photo" src="'+esc(src)+'" loading="lazy">';
}

const genreOptions=["Action & Adventure", "Adventure", "African American Fiction", "Alternate History", "Anthologies", "Art", "Autobiography", "Biography & Memoir", "Business", "Chick Lit", "Children’s Fiction", "Classics", "Comedy", "Coming of Age", "Contemporary Fiction", "Contemporary Romance", "Christian Fiction", "Christian Romance", "Cozy Fantasy", "Cozy Mystery", "Crime", "Cyberpunk", "Dark Academia", "Dark Fantasy", "Dark Romance", "Detective Fiction", "Dystopian", "Education", "Epic Fantasy", "Erotic Romance", "Essays", "Fairy Tales", "Family Saga", "Fantasy", "Fiction", "Folklore", "Food & Cooking", "Gothic", "Graphic Novels", "Historical Fantasy", "Historical Fiction", "Historical Mystery", "Historical Romance", "History", "Horror", "Humor", "Indigenous Literature", "LGBTQ+ Fiction", "LGBTQ+ Romance", "Literary Fiction", "LitRPG", "Magical Realism", "Manga", "Middle Grade", "Military Fiction", "Memoir", "Mystery", "Mythology", "Nature", "New Adult", "Nonfiction", "Paranormal", "Paranormal Romance", "Philosophy", "Poetry", "Police Procedural", "Political Thriller", "Popular Science", "Post-Apocalyptic", "Psychological Fiction", "Psychological Thriller", "Religious Fiction", "Religion & Spirituality", "Romance", "Romantic Comedy", "Romantic Suspense", "Romantasy", "Science", "Science Fiction", "Self-Help", "Short Stories", "Small Town Romance", "Space Opera", "Speculative Fiction", "Sports", "Sports Romance", "Steampunk", "Supernatural", "Suspense", "Technology", "Thriller", "Time Travel", "Travel", "True Crime", "Urban Fantasy", "War Fiction", "Western", "Women’s Fiction", "Young Adult", "Young Adult Fantasy", "Young Adult Romance"];
function quarterRating(v){return Math.min(5,Math.max(0,Math.round((Number(v)||0)*4)/4))}
function nextStarRating(rating,index){const fill=Math.max(0,Math.min(1,quarterRating(rating)-(index-1)));return index-1+(fill===0?1:Math.max(0,fill-.25))}
function starShape(fill){const outline='M24 10C17 4 10 4 3 7V33C11 30 18 33 24 38C30 33 37 30 45 33V7C38 4 31 4 24 10Z',pages='M24 10V38M8 13Q15 11 20 16M8 19Q15 17 20 22M8 25Q15 23 20 28M28 16Q34 11 40 13M28 22Q34 17 40 19M28 28Q34 23 40 25',clip='clip-path:inset(0 '+(100-100*Math.max(0,Math.min(1,fill)))+'% 0 0)';return '<span class="star-shape" aria-hidden="true"><svg viewBox="0 0 48 44"><path d="'+outline+'" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="'+outline+'" fill="currentColor" style="'+clip+'"/><path d="'+pages+'" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="'+pages+'" fill="none" stroke="var(--rating-page-ink,var(--card))" stroke-width="1.4" stroke-linecap="round" style="'+clip+'"/></svg></span>'}
function ratingStars(v,editable=false,count=5){const n=quarterRating(v);return '<span class="star-strip'+(editable?' star-edit':'')+'" '+(editable?'role="group"':'role="img"')+' aria-label="'+n+' out of '+Math.max(count,Math.ceil(n))+'">'+Array.from({length:count},(_,i)=>{const fill=Math.max(0,Math.min(1,n-i)),star=starShape(fill);return editable?'<button type="button" data-rating-star="'+(i+1)+'" aria-label="Rating book '+(i+1)+', '+Math.round(fill*100)+' percent filled. Tap to cycle.">'+star+'</button>':star}).join('')+'</span>'}
function coverCrop(b){const clamp=(v,min,max,f)=>Number.isFinite(Number(v))&&v!==''&&v!=null?Math.max(min,Math.min(max,Number(v))):f;return {zoom:clamp(b.coverZoom,1,3,1),x:clamp(b.coverX,0,100,50),y:clamp(b.coverY,0,100,50)}}
function durationText(v){const n=Math.max(0,Math.floor(Number(v)||0));return Math.floor(n/60)+' hr '+n%60+' min'}
function durationInputs(v,prefix='duration'){
 const total=v==null||v===''?null:Math.max(0,Math.round(Number(v)||0));
 return '<div class="duration-fields" data-time="'+prefix+'">'+
  [['Hours','Hours',total===null?'':Math.floor(total/60),9999],['Mins','Minutes',total===null?'':total%60,599999]].map(([key,label,x,max])=>{
   const name=prefix+key;
   return '<div><label for="'+name+'">'+label+'</label><div class="row duration-step"><button type="button" class="secondary" data-step="-1" aria-label="Decrease '+label+'">−</button><input id="'+name+'" name="'+name+'" type="number" inputmode="numeric" min="0" max="'+max+'" step="1" placeholder="0" value="'+x+'"><button type="button" class="secondary" data-step="1" aria-label="Increase '+label+'">+</button></div></div>';
  }).join('')+'</div>';
}
function bindTimeFields(box,changed){
 const [hours,minutes]=box.querySelectorAll('input');
 const read=()=>hours.value===''&&minutes.value===''?null:Number(hours.value)*60+Number(minutes.value);
 const set=n=>{
  hours.value=n==null?'':Math.floor(n/60);
  minutes.value=n==null?'':n%60;
  minutes.setCustomValidity('');
 };
 function input(event){
  // A minute count over 59 is an absolute time, including when replacing
  // progress that already had hours filled in.
  if(event.target===minutes&&Number(minutes.value)>=60&&minutes.validity.stepMismatch===false)hours.value='';
  const n=read();
  minutes.setCustomValidity(n>599999?'Enter a time under 10,000 hours.':'');
  changed?.();
 }
 function normalize(){
  if(Number(minutes.value)>=60&&hours.validity.valid&&minutes.validity.valid)set(read());
 }
 for(const el of [hours,minutes]){
  el.addEventListener('input',input);
  el.addEventListener('change',normalize);
 }
 for(const button of box.querySelectorAll('[data-step]'))button.onclick=()=>{
  const field=button.parentElement.querySelector('input');
  const step=field===minutes?1:60;
  set(Math.min(599999,Math.max(0,(read()||0)+step*Number(button.dataset.step))));
  field.dispatchEvent(new Event('input',{bubbles:true}));
 };
 return {read,set,validate:()=>hours.reportValidity()&&minutes.reportValidity(),error:text=>minutes.setCustomValidity(read()>599999?'Enter a time under 10,000 hours.':text)};
}
function listeningFields(){
 return '<section class="listening-controls"><strong>Reading Progress</strong>'+durationInputs(null,'listening')+
  '<label>Percentage (%)<input name="listeningPercent" type="number" inputmode="numeric" min="0" max="100" step="1" placeholder="0–100"></label><small data-total></small></section>';
}
// Preserve the entered unit. In particular, reopening a long audiobook must
// not round an exact minute position through the displayed percentage.
function listeningPosition(total,minutes,percent){
 const t=Number(total),known=Number.isFinite(t)&&t>0;
 const number=x=>x===''||x==null||!Number.isFinite(Number(x))?null:Number(x);
 const m=number(minutes),p=number(percent);
 if(m!==null)return {minutes:m,percent:known?Math.floor(100*m/t):null};
 return {minutes:known&&p!==null?Math.round(t*p/100):null,percent:p===null?null:Math.floor(p)};
}
function listeningText(total,minutes,percent){
 const pos=listeningPosition(total,minutes,percent);
 return [pos.minutes==null?'':durationText(pos.minutes),pos.percent==null?'':pos.percent+'%'].filter(Boolean).join(' · ');
}
function bindListening(root,getDuration,changed){
 const section=root.querySelector('.listening-controls'),pct=section.querySelector('[name=listeningPercent]');
 const time=bindTimeFields(section.querySelector('[data-time]'),()=>edit(true));
 // Retain a legacy fractional position when saving unrelated edits.
 let byTime=false,originalPercent=null;
 const percentValue=()=>originalPercent??pct.value;
 function refresh(){
  const total=getDuration(),pos=listeningPosition(total,byTime?time.read():null,byTime?null:percentValue());
  if(byTime)pct.value=pos.percent??'';
  else time.set(pos.minutes);
  time.error(byTime&&total>0&&pos.minutes>total?'Reading progress exceeds the total duration.':'');
  section.querySelector('[data-total]').textContent=total>0?'Total Duration · '+durationText(total):'Add the total duration to calculate both values.';
 }
 function edit(source){
  originalPercent=null;byTime=source;
  if(!byTime&&pct.value!==''&&pct.valueAsNumber>=0&&pct.valueAsNumber<=100&&!Number.isInteger(pct.valueAsNumber))
   pct.value=String(Math.floor(pct.valueAsNumber));
  refresh();changed?.()
 }
 pct.addEventListener('input',()=>edit(false));
 return {
  refresh,
  load(minutes,percent){
   byTime=minutes!=null&&minutes!=='';
   originalPercent=byTime||percent==null||percent===''?null:String(percent);
   time.set(byTime?Number(minutes):null);
   pct.value=originalPercent===null?'':Math.floor(Number(originalPercent));refresh();
  },
  validate:()=>time.validate()&&pct.reportValidity(),
  read:()=>({minutes:byTime?time.read():null,percent:percentValue()})
 };
}
function bindBookFormat(form,book){
 const pageRow=form.querySelector('.reading-page-row'),narrator=form.elements.narrator;
 const totalBox=form.querySelector('[data-time="duration"]');
 const durationLabel=totalBox.previousElementSibling;
 // Audio duration and progress stay with the narrator, after the identifiers.
 form.elements.asin.closest('.asin-wrap').after(durationLabel,totalBox,narrator.previousElementSibling,narrator);
 narrator.insertAdjacentHTML('afterend',listeningFields());
 const total=bindTimeFields(totalBox,()=>position.refresh());
 const position=bindListening(form,()=>total.read());
 position.load(book.listeningMinutes,book.listeningPercent);
 function show(el,enabled){
  el.hidden=!enabled;
  if(el.matches('input'))el.disabled=!enabled;
  for(const field of el.querySelectorAll('input,button'))field.disabled=!enabled;
 }
 function sync(){
  const audio=media({format:form.elements.format.value})==='audio';
  show(pageRow,!audio);
  for(const el of [narrator.previousElementSibling,narrator,durationLabel,totalBox,form.querySelector('.listening-controls')])show(el,audio);
 }
 sync();form.elements.format.addEventListener('change',sync);
 return values=>{
  for(const key of ['durationHours','durationMins','listeningHours','listeningMins'])delete values[key];
  if(media(values)!=='audio')return;
  values.durationMinutes=total.read()||'';
  const {minutes,percent}=position.read();
  values.listeningMinutes=minutes;values.listeningPercent=percent===''?null:Number(percent);
 };
}
// A record can remain in the reading log after the reader gives up a copy.
// Keep any existing receipts and appraisal history private and inactive.
const ownershipFields=[
 'shelf','acquired','signed','firstEdition','arc',
 'signaturePhoto','signatureType','signedBy','signedDate','signingEvent','signatureNotes'
];
const valuationFields=[
 'retailValue','retailSource','retailDate','marketValue','replacementValue','replacementQuote',
 'valuationSource','valuationDate','valuationNotes','valuationHistory','insuranceDocuments'
];
function ownsCopy(b){return b.owned===true&&!b.borrowed}
function canValueCopy(b){return ownsCopy(b)&&!b.wishlist&&!!String(b.format||'').trim()&&media(b)==='physical'}
function canRecordPrice(b){return !b.borrowed&&!b.wishlist}
function applyOwnership(book,previous){
 // Do not expose dormant data or overwrite it when an unrelated field is saved.
 function inactive(key){
  if(previous&&Object.hasOwn(previous,key))book[key]=previous[key];
  else delete book[key];
 }
 if(!ownsCopy(book)){
  ownershipFields.forEach(inactive);
  if(book.lendable)book.lendable=false;
 }
 if(!canValueCopy(book))valuationFields.forEach(inactive);
 if(!canRecordPrice(book))inactive('price');
 return book;
}
function editorCopy(form){
 const {owned,borrowed,wishlist,format}=form.elements;
 return {owned:owned.checked,borrowed:borrowed.checked,wishlist:wishlist.checked,format:format.value};
}
function syncOwnership(form,owned){
 const copy=editorCopy(form);
 const show=(el,visible)=>{
  if(!el)return;
  el.hidden=!visible;
  if(el.matches('input,select'))el.disabled=!visible;
  for(const field of el.querySelectorAll('input,select,textarea'))field.disabled=!visible;
 };
 for(const key of ['shelf','acquired','price']){
  const el=form.elements[key],visible=key==='price'?canRecordPrice(copy):owned;
  show(el,visible);show(el.previousElementSibling,visible);
 }
 for(const k of ['signed','firstEdition','arc'])show(form.elements[k].closest('label'),owned);
 show(form.querySelector('#signatureDetails'),owned&&form.elements.signed.checked);
 show(form.querySelector('[data-insurance-edit]')?.closest('section'),canValueCopy(copy));
}
function formatSpecificBook(book){
 delete book.priority;delete book.condition;
 const keys=media(book)==='audio'?['pages','currentPage']:['narrator','durationMinutes','listeningMinutes','listeningPercent'];
 for(const k of keys)delete book[k];
 for(const k of ['listeningMinutes','listeningPercent'])if(book[k]==null)delete book[k];
 return book;
}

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
function replacementEvidenceHtml(b){
 const q=replacementEvidence(b);
 return q?'<div><dt>Replacement price source</dt><dd>'+esc(replacementOfferText(q))+' <a href="'+esc(q.url)+'" target="_blank" rel="noopener noreferrer">View price source</a></dd></div>':'';
}
async function requestReplacementQuote(request){
 if(typeof freeMobile==='function'&&freeMobile())throw Error('Insurance and valuation tools require Premium.');
 const owner=cloudUser?.uid;
 if(!owner||auth?.currentUser?.uid!==owner)throw Error('Sign in to look up a replacement value. You can also enter a value manually.');
 await requireFeatureAvailable('replacementLookup');
 if(cloudUser?.uid!==owner||auth?.currentUser?.uid!==owner)throw Error('Account changed');
 const f=await firebaseModule('functions');
 if(cloudUser?.uid!==owner||auth?.currentUser?.uid!==owner)throw Error('Account changed');
 const result=await f.httpsCallable(f.getFunctions(sdk.getApp(),'us-central1'),'getReplacementQuote')(request);
 if(cloudUser?.uid!==owner||auth?.currentUser?.uid!==owner)throw Error('Account changed');
 return result.data;
}
function bindReplacementQuote(form,b,markDirty,lookup=requestReplacementQuote){
 const fields=form.elements,amount=fields.replacementValue;
 const owner=cloudUser?.uid,disabledMessage='Replacement value lookup is currently turned off. You can still enter values manually and use valuation history, supporting records and reports.';
 const find=form.querySelector('#getReplacementQuote'),apply=form.querySelector('#applyReplacementQuote'),status=form.querySelector('#replacementQuoteStatus');
 const names=['isbn','edition','format','signed','firstEdition','arc','title','author','replacementValue'];
 function copy(){return Object.fromEntries(names.map(name=>{const field=fields[name];return [name,field.type==='checkbox'?field.checked:field.value]}))}
 const snapshot=()=>JSON.stringify(copy());
 let evidence=replacementEvidence(b),candidate=null,candidateState='',generation=0;
 function showOffer(q,notice){
  const link=document.createElement('a');
  link.href=q.url;link.target='_blank';link.rel='noopener noreferrer';link.textContent='View price source';
  status.replaceChildren(notice+' '+replacementOfferText(q)+' ',link);
 }
 function reset(){
  generation++;candidate=null;candidateState='';apply.hidden=true;find.disabled=!featureAvailable('replacementLookup');
  status.textContent=find.disabled?disabledMessage:'';
 }
 function applyQuote(q){
  amount.value=(q.totalCents/100).toFixed(2);evidence=q;candidate=null;apply.hidden=true;markDirty();
  showOffer(q,'Estimate filled. Save the book to keep it.');
 }
 if(featureAvailable('replacementLookup')){if(evidence)showOffer(evidence,'Saved estimate.');}
 else reset();
 let available=featureAvailable('replacementLookup');
 let unsubscribe=()=>{};unsubscribe=subscribeFeatureAvailability(()=>{
  if(!form.isConnected||cloudUser?.uid!==owner){unsubscribe();return;}
  const next=featureAvailable('replacementLookup');if(next===available)return;available=next;reset();
  if(next&&evidence)showOffer(evidence,'Saved estimate.');
 });
 function changed(event){if(!names.includes(event.target.name))return;reset();evidence=null}
 form.addEventListener('input',changed);form.addEventListener('change',changed);
 form.addEventListener('submit',()=>{reset();if(featureAvailable('replacementLookup')&&evidence)showOffer(evidence,'Estimate on this book.')});
 apply.onclick=()=>{
  if(featureAvailable('replacementLookup')&&cloudUser?.uid===owner&&candidate&&candidateState===snapshot())applyQuote(candidate);
  else reset();
 };
 find.onclick=async()=>{
  reset();if(!featureAvailable('replacementLookup')||cloudUser?.uid!==owner)return;
  const request=replacementRequest(copy());
  if(request.message){status.textContent=request.message;return}
  if(globalThis.navigator?.onLine===false){status.textContent='You are offline. Enter a value manually or try again when connected.';return}
  const started=generation,state=snapshot();
  const current=()=>started===generation&&state===snapshot()&&form.isConnected&&modal.open&&cloudUser?.uid===owner&&featureAvailable('replacementLookup');
  find.disabled=true;status.textContent='Looking up a delivered price…';
  try{
   const data=await lookup(request);
   if(!current())return;
   if(data?.quote===null){status.textContent='No matching offer with a known US shipping price was found. You can enter a value manually.';return}
   if(!matchingReplacementQuote(data?.quote,request))throw Error('Invalid offer');
   if(amount.value.trim()===''){applyQuote(data.quote);return}
   candidate=data.quote;candidateState=state;apply.textContent='Use '+money(candidate.totalCents/100)+' estimate';apply.hidden=false;
   showOffer(candidate,'Offer found.');
  }catch(error){
   if(error?.code==='functions/failed-precondition')await refreshFeatureAvailability({force:true});
   if(current())status.textContent=error?.code==='feature/unavailable'?disabledMessage:error?.code==='functions/unauthenticated'||!cloudUser?.uid?'Sign in to look up a replacement value, or enter a value manually.':'Price lookup is unavailable. Your current value is still here. Try again later or enter a value manually.';
  }finally{if(started===generation)find.disabled=!featureAvailable('replacementLookup')}
 };
 return ()=>replacementEvidence({...copy(),replacementQuote:evidence});
}
function bookDetailFields(b){
 if(!String(b.status||'').trim())b={...b,status:'Not started'};
 const audio=/audio/i.test(b.format||'');
 const position=audio?listeningText(b.durationMinutes,b.listeningMinutes,b.listeningPercent):'';
 const audioRows=audio?[
  ['durationMinutes','Audiobook Duration'],['narrator','Narrator'],['listeningPosition','Reading Progress']
 ]:[];
 if(audio)b={...b,durationMinutes:Number(b.durationMinutes)>0?durationText(b.durationMinutes):'',listeningPosition:position};
 const identifiers=[['isbn','ISBN']];
 if(supportsASIN(b))identifiers.push(['asin','ASIN']);
 return [['status','Reading Status'],...identifiers,...fields.filter(([k])=>!['title','author','isbn'].includes(k)),['format','Format'],...audioRows,['digitalPlatform','Digital Platform'],['borrowedSource','Borrowed From'],['returnDueDate','Return Due Date'],['currentPage','Current Page'],['signedBy','Signed By'],['signatureType','Signature Type'],['signedDate','Date Signed'],['signingEvent','Signing Event'],['signatureNotes','Signature Notes'],['price','Purchase Price'],['retailValue','Original Retail Price'],['marketValue','Market Value'],['replacementValue','Replacement Cost'],['valuationSource','Valuation Source'],['valuationDate','Valuation Date'],['valuationNotes','Valuation Notes'],['notes','My Thoughts and Feelings'],['quotes','Favorite Quotes']].filter(([k])=>!audio||!['pages','currentPage'].includes(k)).filter(([k])=>k==='isbn'&&isbnNotIssued(b)||b[k]!=null&&String(b[k]).trim()!=='').map(([k,l])=>'<div'+(k==='notes'?' data-book-thoughts tabindex="-1"':'')+'><dt>'+esc(l)+'</dt><dd>'+esc(k==='isbn'&&isbnNotIssued(b)?'No ISBN Issued':k==='genre'?bookGenres(b).join(', '):['price','retailValue','marketValue','replacementValue'].includes(k)?(String(b[k]).trim()!==''&&Number.isFinite(Number(b[k]))?Number(b[k]).toLocaleString('en-US',{style:'currency',currency:'USD'}):'Not Available'):b[k])+(k==='isbn'&&!isbnNotIssued(b)?((typeof validISBN==='function'&&typeof cleanISBN==='function'&&validISBN(cleanISBN(b[k])))?'<span class="isbn-verification valid" role="img" aria-label="Valid ISBN" title="Valid ISBN"> ✓</span>':'<span class="isbn-verification invalid" role="img" aria-label="Invalid ISBN" title="Invalid ISBN"> ✕</span>'):'')+'</dd></div>').join('')+linkedSets(b.id).map(s=>'<div><dt>'+esc(setKind(s)==='box'?'Boxed Set':'Series Checklist')+'</dt><dd><button type="button" class="secondary" data-open-set="'+esc(s.id)+'">'+esc(s.name)+'</button></dd></div>').join('')+(!linkedSets(b.id,'box').length&&b.boxedSet?'<div><dt>Boxed Set</dt><dd>'+esc(b.boxedSet)+'</dd></div>':'')+replacementEvidenceHtml(b)}
async function openManualBookMatching(id){
 const owner=cloudUser?.uid,original=books.find(b=>b.id===id);
 if(!owner||!original||!cloudReady)return alert('Connect to your cloud account to manage matches.');
 const cache=startConnectedCache();if(cache&&navigator.onLine!==false)try{await cache.refresh()}catch{}
 if(cloudUser?.uid!==owner||!modal.open||modal.dataset.bookDetails!==id)return;
 const {dialog,result,finish}=openPhotoDialog('Book Matching','<label for="manualMatchSearch">Search Title, Author Or ISBN</label><input type="search" id="manualMatchSearch" enterkeyhint="search"><div class="row"><button type="button" class="secondary" data-search-catalog>Search TTC Catalog</button></div><p role="status" data-match-status></p><div data-manual-links></div><div data-manual-matches></div>');
 const search=dialog.querySelector('#manualMatchSearch'),status=dialog.querySelector('[data-match-status]'),out=dialog.querySelector('[data-manual-matches]'),linked=dialog.querySelector('[data-manual-links]');
 search.value=original.title||'';let external=[],busy=false;
 const current=()=>dialog.open&&cloudReady&&cloudUser?.uid===owner&&auth.currentUser?.uid===owner;
 const rows=()=>books.filter(b=>b.id!==id).concat(authorizedMatchingRows(),external);
 const resolve=ref=>rows().find(b=>sameMatchingReference(matchingReference(b),ref));
 async function save(ref,remove){
  if(!current()||busy||cloudBusy)return;
  const base=books.find(b=>b.id===id);if(!base)return;
  if(!remove&&!resolve(ref))return status.textContent='The selected record is no longer available.';
  const prior=books,links=manualMatchingLinks(base).filter(x=>!sameMatchingReference(x,ref));if(!remove){if(links.length>=100)return status.textContent='Matching link limit reached.';links.push(ref)}
  busy=true;dialog.querySelectorAll('button,input').forEach(el=>el.disabled=true);
  books=books.map(b=>b.id===id?{...b,matchingLinks:links,...(ref.source==='catalog'?{excludedCatalogId:remove?ref.id:''}:{})}:b);
  try{await cloudSave();if(current()){status.textContent='Changes Saved Successfully';draw()}}catch(e){if(cloudUser?.uid===owner)books=prior;if(current())status.textContent=e.message||'Unable to save matching link.'}
  finally{busy=false;if(current())dialog.querySelectorAll('button,input').forEach(el=>el.disabled=false)}
 }
 function draw(){
  if(!current())return;
  const own=books.find(b=>b.id===id),links=manualMatchingLinks(own),query=cleanSearchText(search.value),isbn=validISBN(cleanISBN(search.value))?normISBN(search.value):'';
  linked.replaceChildren();out.replaceChildren();
  for(const ref of links){const match=resolve(ref),line=document.createElement('div');line.className='manual-match-row';const text=document.createElement('span');text.textContent=match?match.title+' · '+(match.author||''):ref.source==='catalog'?'TTC Catalog · ISBN '+ref.id:'Linked Record No Longer Available';text.insertAdjacentHTML('beforeend',compactReadingBadge(match));const remove=document.createElement('button');remove.type='button';remove.dataset.destructiveAction='';remove.textContent='Remove Link';remove.onclick=()=>save(ref,true);line.append(text,remove);linked.append(line)}
  const source=rows().filter(b=>{const ref=matchingReference(b);return ref&&!links.some(x=>sameMatchingReference(x,ref))&&(!query||b.sourceId==='catalog'||search.value===original.title&&discoveryMatch(original,b)||cleanSearchText([b.title,b.author,b.isbn].join(' ')).includes(query)||isbn&&discoveryIdentity(b).isbn===isbn)});
  for(const b of source.sort((a,b)=>Number(discoveryMatch(original,b)==='edition')-Number(discoveryMatch(original,a)==='edition')||Number(!!discoveryMatch(original,b))-Number(!!discoveryMatch(original,a))).slice(0,40)){const row=document.createElement('div');row.className='manual-match-row';const label=document.createElement('span');label.textContent=[b.title,b.author,b.format,b.isbn,b.sourceId==='catalog'?'TTC Catalog':b.sourceName||'My Personal Library'].filter(Boolean).join(' · ');label.insertAdjacentHTML('beforeend',compactReadingBadge(b));const button=document.createElement('button');button.type='button';button.dataset.confirmAction='';button.textContent='Link';button.onclick=()=>save(matchingReference(b),false);row.append(label,button);out.append(row)}
  if(!source.length)out.textContent='No Results Found!';
 }
 let sequence=0;
 const searchCatalog=async(initial=false)=>{
  if(!current()||busy)return;
  const q=initial&&discoveryIdentity(original).isbn||search.value.trim(),isbn=validISBN(cleanISBN(q))?normISBN(q):null;
  if(!isbn&&q.length<3){status.textContent='Enter at least three characters.';return}
  const token=++sequence;
  status.textContent='Searching TTC Catalog…';
  try{
   const found=await ttcCatalogLookup(q,isbn?'isbn':'auto','',isbn,true);
   if(!current()||token!==sequence)return;
   external=found.map(x=>({...x.book,sourceId:'catalog'}));
   status.textContent=external.length?'':'No TTC Catalog Match Found';draw();
  }catch{if(current()&&token===sequence)status.textContent='TTC Catalog unavailable. Your library matches are still shown.'}
 };
 search.addEventListener('input',()=>{sequence++;external=[];status.textContent='';draw()});
 search.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();search.blur();draw();searchCatalog()}});
 dialog.querySelector('[data-search-catalog]').onclick=()=>searchCatalog();
 const edition=discoveryIdentity(original).isbn;
 draw();if(edition&&navigator.onLine!==false)searchCatalog(true);
 await result;if(cloudUser?.uid===owner&&modal.open&&modal.dataset.bookDetails===id)viewBook(id);
}
function bindManualBookMatching(root,b){
 const box=document.createElement('section');box.className='card manual-match-card';const title=document.createElement('h3');title.textContent='Book Matching';const status=document.createElement('p');const linked=manualMatchingLinks(b).length,automatic=books.filter(x=>x.id!==b.id).concat(authorizedMatchingRows()).filter(x=>discoveryMatch(b,x)||manuallyMatched(b,x)).length;
 status.textContent=[automatic?automatic+' Library Match'+(automatic===1?'':'es'):'',linked?'Linked · '+linked:''].filter(Boolean).join(' · ')||'No Library Matches Yet';const button=document.createElement('button');button.type='button';button.dataset.confirmAction='';button.textContent='Manage Matching Books';button.onclick=()=>openManualBookMatching(b.id);box.append(title,status,button);root.append(box);
}
function bookDetailsCover(book){
 const thumbnail=cover(book,true);
 if(!hasBookCover(book))return thumbnail;
 return '<div class="detail-cover"><button type="button" class="cover-preview-button" aria-label="Enlarge Book Cover" aria-haspopup="dialog" data-enlarge-cover>'+thumbnail+'</button></div>';
}
function openBookCoverPreview(book){
 const {dialog}=openPhotoDialog('Book Cover','<div class="book-photo-body book-cover-viewer">'+cover(book,true,{preview:true})+'</div>');
 const image=dialog.querySelector('.book-cover-viewer .cover-wrap > .cover');
 if(image){
  const fit=()=>{
   const frame=image.viewBox?.baseVal;
   const ratio=frame?frame.width/frame.height:image.naturalWidth/image.naturalHeight;
   if(Number.isFinite(ratio)&&ratio>0)image.parentElement.style.setProperty('--preview-ratio',String(ratio));
  };
  if(image.tagName==='IMG')image.loading='eager';
  if(image.tagName==='IMG'&&!image.complete)image.addEventListener('load',fit,{once:true});
  else fit();
 }
 dialog.querySelector('[data-cancel]').textContent='Close';
}
function viewBook(id){
 const original=books.find(x=>x.id===id);if(!original)return;
 const archived=typeof readOnlyArchive==='function'&&readOnlyArchive();
 const limited=archived||typeof freeMobile==='function'&&freeMobile(),b=applyOwnership(limited?freeBookView(original):{...original});
 modal.dataset.bookDetails=id;modal.dataset.bookEditor='';modal.oninput=modal.onchange=modal.oncancel=null;modal.style.maxHeight=modal.style.top=modal.style.bottom=modal.style.margin='';modal.innerHTML='<div class="book-actions row spread"><h2>Book Details</h2><div class="row"><button id="editDetails">Edit</button><button class="secondary" onclick="closeModal()">Close</button></div></div><div class="row detail-hero">'+bookDetailsCover(b)+'<div class="detail-identity"><div class="detail-identity-label">Title:</div><h2>'+esc(b.title||'Untitled')+'</h2><div class="detail-identity-label">Author:</div><p>'+esc(b.author||'Unknown author')+'</p></div></div><div class="collection-pill-group detail-badges">'+bookCollectionPills(b)+'</div>'+(!limited&&typeof editionAction==='function'?editionAction(b,true):'')+'<div class="detail-rating"><h3>Personal Rating: <span class="personal-rating-number">'+quarterRating(b.rating).toFixed(2)+' / 5.00</span></h3>'+ratingStars(b.rating)+'</div><section class="community-rating"><h3>Community Rating: Not Available Yet</h3><p class="muted">Community ratings are coming soon. An average will appear after at least 5 different readers contribute a rating.</p></section><dl class="book-detail-list">'+bookDetailFields(b)+'</dl>'+(b.signaturePhoto?'<h3>Signature Photo</h3>'+signaturePhotoImage(b.signaturePhoto):'')+(limited?'<h3>Reading Dates</h3>':(canValueCopy(b)?insuranceEvidenceSummary(b):'')+'<section class="card reading-history-card"><h3>Reading History</h3>')+((limited?(b.readings||[]).slice(-1):b.readings||[]).map(x=>'<p>'+esc(x.started||'Unknown start')+' → '+esc(x.finished||'In progress')+(!limited&&x.note?' · '+esc(x.note):'')+'</p>').join('')||'<p class="muted">No reading dates recorded.</p>')+(limited?'':'</section>');if(archived)$('#editDetails').remove();else $('#editDetails').onclick=()=>editBook(id,{},true);const coverButton=modal.querySelector('[data-enlarge-cover]');if(coverButton)coverButton.onclick=()=>openBookCoverPreview(b);if(!limited){if(canValueCopy(b))bindInsuranceDetails(modal,b);if(typeof bindManualBookMatching==='function')bindManualBookMatching(modal,b);}modal.querySelectorAll('[data-open-set]').forEach(btn=>btn.onclick=()=>editSeriesSet(btn.dataset.openSet));bookDialogLayout()}
async function bookActionConfirm(title,message){const {dialog,result,finish}=openPhotoDialog(title,'<div class="book-action-message"><p></p><div class="row"><button type="button" class="secondary" data-no>No</button><button type="button" class="danger" data-yes>Yes</button></div></div>');dialog.querySelector('[data-cancel]').hidden=true;dialog.querySelector('p').textContent=message;dialog.querySelector('[data-no]').onclick=()=>finish(false);dialog.querySelector('[data-yes]').onclick=()=>finish(true);return await result===true}
function readingRecordedPopup(){const {dialog,finish,result}=openPhotoDialog('Success','<div class="reading-success"><p>Reading session was successfully recorded.</p><button type="button" data-ok data-confirm-action>OK</button></div>');dialog.querySelector('[data-cancel]').hidden=true;dialog.querySelector('[data-ok]').onclick=()=>finish(true);dialog.classList.add('reading-success-dialog');bindReadingDialog(dialog,result)}
function withoutRetiredBookFields(book){const {wishNotes,priority,condition,...rest}=book;return rest}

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
function bindPublicationDate(form){
 const field=form.elements.published;if(!field)return;
 const trigger=document.createElement('input');trigger.type='button';trigger.id=field.id;trigger.className='publication-date-trigger';trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-expanded','false');trigger.value=publicationDateLabel(field.value);
 const wrap=document.createElement('div');wrap.className='publication-date-field';
 field.removeAttribute('id');field.type='hidden';field.before(wrap);wrap.append(trigger);
 const icon=document.createElement('span');icon.className='publication-date-icon';icon.setAttribute('aria-hidden','true');icon.innerHTML='<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/></svg>';wrap.append(icon);
 trigger.onclick=()=>{
  if(!trigger.isConnected||!modal.open||trigger.getAttribute('aria-expanded')==='true')return;
  const p=publicationDateParts(field.value),d=document.createElement('dialog');d.className='publication-date-popup';d.setAttribute('aria-labelledby','publication-date-heading');
  d.innerHTML='<div class="publication-date-panel"><div class="publication-date-heading row spread"><h3 id="publication-date-heading">Publication Date</h3><button type="button" class="secondary" data-date-close aria-label="Close publication date">×</button></div><div class="publication-date-options" role="radiogroup" aria-label="Publication date precision">'+[['year','Year only'],['month','Month and year'],['full','Full date'],['unknown','Unknown'],...(p.mode==='custom'?[['custom','Original / custom date']]:[])].map(([k,l])=>'<label class="check"><input type="radio" name="publication-precision" value="'+k+'" '+(k===p.mode?'checked':'')+'> '+l+'</label>').join('')+'</div><div class="publication-date-parts"><div data-date-month><label for="publication-month">Month</label><select id="publication-month"><option value="">Select month</option>'+publicationMonths.map((m,i)=>'<option value="'+String(i+1).padStart(2,'0')+'">'+m+'</option>').join('')+'</select></div><div data-date-year><label for="publication-year">Year</label><input id="publication-year" inputmode="numeric" maxlength="4" placeholder="YYYY" autocomplete="off"></div></div><div data-date-full><label for="publication-full">Full date</label><input id="publication-full" type="date"></div><div data-date-custom><label for="publication-custom">Original / custom date</label><input id="publication-custom" type="text"></div><div class="publication-date-actions"><button type="button" class="primary" data-date-apply data-confirm-action>Apply Date</button><div class="publication-date-secondary row"><button type="button" class="secondary" data-date-clear data-destructive-action>Clear Date</button><button type="button" class="secondary" data-date-cancel>Cancel</button></div></div></div>';
  const q=s=>d.querySelector(s),year=q('#publication-year'),month=q('#publication-month'),date=q('#publication-full'),custom=q('#publication-custom'),apply=q('[data-date-apply]'),parts=q('.publication-date-parts'),monthWrap=q('[data-date-month]'),yearWrap=q('[data-date-year]'),fullWrap=q('[data-date-full]'),customWrap=q('[data-date-custom]');
  year.value=p.year;month.value=p.month;date.value=p.date;custom.value=p.custom;
  const mode=()=>q('input[name="publication-precision"]:checked')?.value||'unknown';
  const value=()=>publicationDateValue(mode(),year.value,month.value,date.value,custom.value);
  let closed=false,frame=0;const vv=window.visualViewport,scroller=trigger.closest('.book-scroll');
  function place(){
   if(closed||!trigger.isConnected||!d.open)return;
   const r=trigger.getBoundingClientRect(),parent=modal.getBoundingClientRect(),leftEdge=Math.max(6,(vv?.offsetLeft||0)+6,parent.left+2),rightEdge=Math.min(window.innerWidth-6,(vv?.offsetLeft||0)+(vv?.width||window.innerWidth)-6,parent.right-2),topEdge=Math.max(6,(vv?.offsetTop||0)+6,parent.top+2),bottomEdge=Math.min(window.innerHeight-6,(vv?.offsetTop||0)+(vv?.height||window.innerHeight)-6,parent.bottom-2);
   const width=Math.max(1,Math.min(r.width,rightEdge-leftEdge)),left=Math.max(leftEdge,Math.min(r.left,rightEdge-width)),available=Math.max(40,bottomEdge-topEdge);
   Object.assign(d.style,{position:'fixed',inset:'auto',margin:'0',left:left+'px',width:width+'px',maxHeight:available+'px',top:topEdge+'px'});
   const desired=d.getBoundingClientRect().height,below=Math.max(0,bottomEdge-r.bottom-4),above=Math.max(0,r.top-topEdge-4);
   const useBelow=below>=desired||below>=above,space=useBelow?below:above;
   // If neither side can hold usable controls (e.g. keyboard), keep the dialog scrollable within the editor viewport.
   const limit=space>=96?space:available;d.style.maxHeight=limit+'px';
   const h=d.getBoundingClientRect().height,top=space>=96?(useBelow?r.bottom+4:r.top-4-h):Math.max(topEdge,Math.min(r.bottom+4,bottomEdge-h));
   d.style.top=Math.max(topEdge,Math.min(top,bottomEdge-h))+'px';
  }
  function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(place)}
  function sync(reposition=true){
   const m=mode();parts.hidden=m!=='year'&&m!=='month';monthWrap.hidden=m!=='month';yearWrap.hidden=parts.hidden;fullWrap.hidden=m!=='full';customWrap.hidden=m!=='custom';apply.disabled=value()===null;
   if(reposition)schedule();
  }
  function finish(commit=false){
   if(closed)return;const next=value();if(commit&&next===null)return;closed=true;cancelAnimationFrame(frame);
   window.removeEventListener('resize',schedule);vv?.removeEventListener('resize',schedule);vv?.removeEventListener('scroll',schedule);scroller?.removeEventListener('scroll',schedule);
   if(commit&&field.value!==next){field.value=next;trigger.value=publicationDateLabel(next);field.dispatchEvent(new Event('change',{bubbles:true}))}
   trigger.setAttribute('aria-expanded','false');if(d.open)d.close();d.remove();if(trigger.isConnected)trigger.focus({preventScroll:true});
  }
  q('[data-date-close]').onclick=q('[data-date-cancel]').onclick=()=>finish();
  q('[data-date-clear]').onclick=()=>{q('input[value="unknown"]').checked=true;sync()};
  apply.onclick=()=>finish(true);
  d.addEventListener('cancel',e=>{e.preventDefault();finish()});d.addEventListener('close',()=>finish());
  d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)finish()}});
  d.addEventListener('input',()=>sync(false));d.addEventListener('change',()=>sync());
  // A full date can be entered with the platform calendar; unsupported showPicker falls back to the native input.
  date.addEventListener('click',()=>{try{date.showPicker?.()}catch{}});
  document.body.append(d);trigger.setAttribute('aria-expanded','true');sync(false);
  try{d.showModal()}catch(e){finish();return}
  place();q('[data-date-close]').focus({preventScroll:true});
  window.addEventListener('resize',schedule);vv?.addEventListener('resize',schedule);vv?.addEventListener('scroll',schedule);scroller?.addEventListener('scroll',schedule,{passive:true});
 };
}

function isbnNotIssued(b){return b?.noISBN===true&&!String(b.isbn||'').trim()}
// Optional for completeness does not mean "No ISBN Issued". Only the reader
// can make that assertion. Keep identifiers available for lookups and linking.
function amazonReadingPlatform(b){
 return /\b(?:kindle|amazon|audible|kdp)\b|\bprime reading\b/i.test((b.format||'')+' '+(b.digitalPlatform||''));
}
function supportsASIN(b){return /^(?:Audiobook|Kindle eBook)$/i.test(String(b.format||'').trim())}
function validASIN(value){return /^[a-z0-9]{10}$/i.test(String(value??'').trim())}
function isbnOptionalForFormat(b){
 const kind=media(b);
 // Keep the ISBN exemption on older eBook records that already have an Amazon identifier.
 return kind==='audio'||kind==='ebook'&&(amazonReadingPlatform(b)||validASIN(b.asin));
}
// Collection Health must wait for a format before assuming print-only fields apply.
function hasBookFormat(b){return typeof b.format==='string'&&b.format.trim().length>0}
function isbnAuditApplies(b){
 return !!String(b.isbn??'').trim()||(hasBookFormat(b)&&!isbnNotIssued(b)&&!isbnOptionalForFormat(b));
}
function enteredASIN(b){return supportsASIN(b)&&!!String(b.asin??'').trim()}
function identifierAuditApplies(b){return isbnAuditApplies(b)||enteredASIN(b)}
function validBookIdentifier(b){
 const isbn=String(b.isbn??'').trim();
 return (/^[0-9X\s-]+$/i.test(isbn)&&validISBN(cleanISBN(isbn)))||(supportsASIN(b)&&validASIN(b.asin));
}
function editionAuditApplies(b,evidence){
 // A format, an identifier or a work-level match alone says nothing about
 // whether the publisher gave this copy a particular edition designation.
 if(String(b.edition??'').trim())return true;
 if(b.firstEdition===true&&b.owned===true&&!b.borrowed&&media(b)==='physical')return true;
 return hasEditionEvidence(evidence);
}
function hasEditionEvidence(evidence){
 if(evidence?.editionMatched!==true&&evidence?.edition!==true)return false;
 const value=String(evidence.values?.edition??'').trim();
 return !!value&&!/^(?:n\/?a|none|unknown|not (?:applicable|available|specified)|[-–—]+)$/i.test(value);
}
// No network on page load or while typing. Only a changed ASIN can trigger
// a lookup on blur. Send the identifier alone and compare edition details locally.
function bindAsinIndicator(form,book){
 const {asin,title,author,format}=form.elements;
 const wrap=asin.closest('.asin-wrap'),mark=wrap.querySelector('[role=status]');
 let proofs=book.asinEdition?[book.asinEdition]:[],last='',edited=false;
 const current=()=>({title:title.value,author:author.value,format:format.value,asin:asin.value,editionKey:book.editionKey});
 const proofFor=copy=>proofs.find(asinEdition=>asinState({...copy,asinEdition})==='verified');
 function update(){
  const copy=current(),visible=supportsASIN(copy);
  wrap.hidden=!visible;
  const state=visible?asinState({...copy,asinEdition:proofFor(copy)}):'';
  if(mark.dataset.state!==state){mark.dataset.state=state;mark.innerHTML=asinMark(state)}
  asin.setAttribute('aria-invalid',String(state==='invalid'));
 }
 async function check(){
  const code=asin.value.trim().toUpperCase();
  if(!edited||last===code||!validASIN(code)||asin.disabled||freeMobile()||navigator.onLine===false||proofFor(current()))return;
  last=code;
  try{
   const result=await fetchIdentifierEditions({field:'amazon',value:code},0);
   if(!form.isConnected||!modal.open||last!==code||asin.value.trim().toUpperCase()!==code)return;
   proofs=[book.asinEdition,...result.rows.map(x=>x.asinEdition)].filter(Boolean);
   update();
  }catch{if(last===code)last=''}
 }
 asin.addEventListener('input',()=>{edited=true;last=''});
 for(const field of [asin,title,author,format]){
  field.addEventListener('input',update);field.addEventListener('change',update);
 }
 asin.addEventListener('blur',check);update();
 return next=>{
  if(!supportsASIN(next))return;
  if(validASIN(next.asin))next.asin=next.asin.trim().toUpperCase();
  const proof=proofFor(next);
  if(proof)next.asinEdition=proof;else delete next.asinEdition;
 };
}
function bindISBNIndicator(field){
 if(!field||field.closest('.isbn-input-wrap'))return;
 const wrap=document.createElement('div');wrap.className='isbn-input-wrap';field.before(wrap);wrap.append(field);
 const mark=document.createElement('span');mark.className='isbn-input-mark';mark.setAttribute('role','status');mark.setAttribute('aria-live','polite');wrap.append(mark);
 const update=()=>{const value=field.value.trim(),valid=/^[0-9X\s-]+$/i.test(value)&&validISBN(cleanISBN(value));mark.textContent=value?(valid?'✓':'✕'):'';mark.classList.toggle('isbn-valid',!!value&&valid);mark.classList.toggle('isbn-invalid',!!value&&!valid);mark.setAttribute('aria-label',value?(valid?'Valid ISBN':'Invalid ISBN'):'');};
 field.addEventListener('input',update);field.addEventListener('change',update);update();
}
function editBook(id,prefill={},forceEdit=false,catalog=false,scannedIsbn=''){
 if(readOnlyArchive()){
  if(id&&!forceEdit)return viewBook(id);
  return alert('Your annual library is read-only. Renew Premium to change books.');
 }
 const editorOwner=cloudUser?.uid,limited=freeMobile();
 if(freeMobile()&&!id&&books.length>=freeMobileLimits.books)return alert(freeBookLimitMessage);
 const coverSource=prefill;
 prefill=withoutRetiredBookFields(prefill);if(tab==='more'&&moreTab==='health'&&healthField)healthScroll=true;const existing=books.find(b=>b.id===id);if(existing&&!forceEdit){viewBook(id);return}const initial=existing||{owned:false,tbr:false,wishlist:false,borrowed:false,bookClub:false,status:'Not started',rating:0,readings:[],...prefill,language:['en','eng'].includes(prefill.language)?'English':prefill.language||'English'};const b=limited?freeBookView(initial):initial;delete modal.dataset.bookDetails;modal.dataset.bookEditor='true';let currentCover=b.cover||'',signaturePhoto=b.signaturePhoto||'',rating=quarterRating(b.rating),lastStar=0,crop=coverCrop(b),readings=JSON.parse(JSON.stringify(b.readings||[]));const dup=books.find(x=>x.id!==id&&b.isbn&&normISBN(x.isbn)===normISBN(b.isbn));modal.innerHTML=`<div class="book-actions row spread"><h2>${existing?'Edit Book':'Add Book'}</h2><div class="row"><button type="submit" form="bookform" data-confirm-action>${rapidActive&&!existing?'Save &amp; Next':'Save'}</button><button type="button" class="secondary" id="closeEditor">Close</button>${existing?'<button type="button" class="danger" id="deleteBook">Delete</button>':''}${rapidActive&&!existing?'<button type="submit" form="bookform" class="primary" id="saveFinish" data-confirm-action>Save &amp; Finish</button>':''}</div></div>${dup?`<div class="card">An edition with this ISBN is already logged: ${esc(dup.title)}. <button data-id="${esc(dup.id)}" onclick="editBook(this.dataset.id)">Open Existing Record</button></div>`:''}<div id="coverPopupStorage" hidden><div class="cover-popup-top"><div id="coverPopupPreview">${cover(b,true)}</div><div class="book-cover-controls"><div class="cover-photo-actions" role="group" aria-label="Cover Photo Actions"><button type="button" id="photoCamera" class="primary action-button" aria-label="Take Cover Photo">Take Cover Photo</button><button type="button" id="chooseCoverPhoto" class="primary action-button">Choose Cover Photo</button><button type="button" class="primary action-button" id="cropExistingCover">Crop Existing Photo</button><button type="button" class="primary action-button" id="removeCover" data-destructive-action>Remove Cover Photo</button></div><input id="coverCameraFile" type="file" accept="image/*" capture="environment" hidden><input id="photo" type="file" accept="image/*" hidden></div></div><div class="cover-popup-more"><label for="coverURL">Or Paste a Cover Image URL</label><input id="coverURL" type="url" placeholder="https://…"><div class="cover-url-actions"><button type="button" class="secondary" id="useCoverURL" data-confirm-action>Use Image URL</button><button type="button" class="secondary" id="findCoverWeb">Find Cover Online</button></div><p class="muted" id="coverNote">Verify the cover matches your edition.</p></div></div><form id="bookform"><section class="card book-required-fields"><div class="cover-compact"><div id="coverPreview">${cover(b,true)}</div><button type="button" class="primary action-button" id="setCoverPhoto">Set Cover Photo</button></div><label for="bookCollectionsSummary">Collections</label><details class="book-collections-dropdown" id="bookCollections"><summary id="bookCollectionsSummary"><span id="bookCollectionsSelected">Select collections</span></summary><div class="book-collections-options">${[['owned','I Own This Book'],['tbr','To Be Read'],['wishlist','Wishlist'],['currentlyReading','Currently Reading'],['read','Already Read'],['bookClub','Book Club'],['borrowed','Borrowed']].map(([k,l])=>`<label class="check"><input type="checkbox" name="${k}" ${(k==='read'?b.status==='Finished':k==='currentlyReading'?b.status==='Reading':b[k])?'checked':''}> ${l}</label>`).join('')}<div id="lendableWrap"><label class="check"><input type="checkbox" name="lendable" ${b.lendable?'checked':''}> Available for lending to connected readers</label><p class="muted lending-helper">(Physical owned copies only. Requests require your approval.)</p></div></div></details><div class="book-core-fields">
${fields.filter(([k])=>['title','author'].includes(k)).map(([k,l])=>`<label for="f-${k}">${l}</label><input id="f-${k}" name="${k}" type="text" ${k==='title'?'required':''} value="${esc(b[k])}">`).join('')}
<label for="f-format">Format</label><select id="f-format" name="format">${['','Hardcover','Paperback','Mass market paperback','Other','eBook','Kindle eBook','Audiobook'].map(v=>`<option ${b.format===v?'selected':''}>${v}</option>`).join('')}</select>
<label for="f-isbn">ISBN</label><input id="f-isbn" name="isbn" type="text" value="${esc(b.isbn)}">
<label class="check ttc-no-isbn"><input type="checkbox" name="noISBN"> This Edition Does Not Have An ISBN</label>
<label for="f-asin" hidden>ASIN</label><div class="asin-wrap" hidden><input id="f-asin" name="asin" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-describedby="asinStatus" value="${esc(b.asin)}" hidden disabled><span id="asinStatus" role="status" aria-live="polite"></span></div>
</div></section><section class="card book-optional-fields"><label class="personal-rating-label">Personal Rating: <strong class="personal-rating-number" id="personalRatingValue" aria-live="polite"></strong></label><div class="row" id="rating"></div><div class="personal-rating-footer"><button type="button" class="secondary" id="clearPersonalRating" data-destructive-action>Clear Rating</button></div></section>
<section class="card book-journal" aria-labelledby="book-journal-title"><h3 id="book-journal-title">Reading Journal</h3>
<label for="book-reading-status">Reading Status</label><select id="book-reading-status" name="status">${['Not started','Reading','Finished','Did not finish'].map(v=>`<option ${b.status===v?'selected':''}>${v}</option>`).join('')}</select>
<div class="reading-page-row">
<div><label for="f-pages">Total Pages</label><input id="f-pages" name="pages" type="number" inputmode="numeric" min="0" step="1" value="${esc(b.pages)}"></div>
<div><label for="f-current-page">Current Page</label><input id="f-current-page" name="currentPage" type="number" inputmode="numeric" min="0" step="1" value="${esc(b.currentPage)}"></div>
</div>
<div id="readDateWrap" class="reading-date-row"><div><label for="started">Date Started</label><input id="started" type="date"></div><div><label for="finished">Date Finished</label><input id="finished" type="date"></div></div><div class="reading-session-action"><button type="button" class="secondary" id="addReading" data-confirm-action disabled>Enter Reading Session</button></div>
<label for="book-thoughts">My Thoughts &amp; Feelings</label><textarea id="book-thoughts" name="notes" rows="4">${esc(b.notes)}</textarea>
<label for="book-quotes">Favorite Quotes</label><textarea id="book-quotes" name="quotes" rows="3">${esc(b.quotes)}</textarea></section>
<section class="card book-optional-fields"><div id="borrowedWrap" hidden><label>Borrowed From (optional)</label><input name="borrowedSource" placeholder="Library, friend, Kindle+…" value="${esc(currentReadingService(b.borrowedSource))}"><label for="borrowedDueDate">Return Due Date (optional)</label><input type="date" id="borrowedDueDate" name="returnDueDate" value="${esc(b.returnDueDate)}"></div>${fields.filter(([k])=>!['title','author','isbn','pages'].includes(k)).map(([k,l,t])=>`<label for="f-${k}">${l}</label><input id="f-${k}" name="${k}" type="${t||'text'}" ${k==='title'?'required':''} ${t==='number'?'min="0" step="'+(k==='price'?'0.01':'1')+'"':''} value="${esc(b[k])}">`).join('')}<label for="book-price">Purchase Price ($)</label><input id="book-price" name="price" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(b.price)}"><section id="digitalBookFields" hidden><label>Digital Platform</label><input name="digitalPlatform" placeholder="Kindle, Audible, etc." value="${esc(currentReadingService(b.digitalPlatform))}"><label>Narrator</label><input name="narrator" value="${esc(b.narrator)}"><label>Audiobook Duration</label>${durationInputs(b.durationMinutes)}</section>${[['signed','Signed by author'],['firstEdition','First edition'],['arc','Advance Reader Copy (ARC)']].map(([k,l])=>`<label class="check"><input type="checkbox" name="${k}" ${b[k]?'checked':''}>${l}</label>`).join('')}<section id="signatureDetails" class="card" ${b.signed?'':'hidden'}><h3>Signed Copy Details</h3><label>Signature Type</label><select name="signatureType">${['','Personally signed','Personalized inscription','Signed edition','Signed bookplate','Multiple author signatures'].map(v=>`<option ${b.signatureType===v?'selected':''}>${v}</option>`).join('')}</select><label>Signed by</label><input name="signedBy" value="${esc(b.signedBy)}" placeholder="Author name"><label>Date signed (optional)</label><input type="date" name="signedDate" value="${esc(b.signedDate)}"><label>Signing Event or Location</label><input name="signingEvent" value="${esc(b.signingEvent)}"><label>Inscription or Memories</label><textarea name="signatureNotes" rows="3">${esc(b.signatureNotes)}</textarea><label>Photograph of Signed Page</label><div id="signaturePreview">${signaturePhotoImage(signaturePhoto)}</div><button type="button" id="signatureCamera" class="primary action-button" aria-label="Take Signature Photo">Take Signature Photo</button><input id="signatureCameraFile" type="file" accept="image/*" capture="environment" hidden><label for="signatureFile">Choose Existing Signature Image</label><input id="signatureFile" type="file" accept="image/*"><button type="button" class="secondary" id="removeSignature" data-destructive-action>Remove Signature Photo</button></section><section class="card"><h3>Optional Valuation</h3><p class="muted">Enter USD amounts only when known. Physical copies count toward insurance totals.</p>${b.retailSource?`<p class="muted">Suggested retail price: ${esc(b.retailSource)} · ${esc(b.retailDate)}. Verify the format and price before saving.</p>`:""}${[['retailValue','Original retail price'],['marketValue','Estimated market value'],['replacementValue','Estimated replacement cost']].map(([k,l])=>`<label for="book-${k}">${l} ($)</label><input id="book-${k}" name="${k}" type="number" min="0" step="0.01" value="${esc(b[k])}">`).join('')}<button type="button" class="secondary" id="getReplacementQuote" aria-describedby="replacementShippingBasis">Get Estimated Replacement Value</button><small id="replacementShippingBasis">Current book price plus US standard shipping, before tax.</small><p id="replacementQuoteStatus" role="status" aria-live="polite"></p><button type="button" class="secondary" id="applyReplacementQuote" data-confirm-action hidden></button><label>Valuation Source</label><select name="valuationSource">${['','Personal estimate','Publisher retail price','Comparable online sale','Professional appraisal','Purchase receipt'].map(v=>`<option ${b.valuationSource===v?'selected':''}>${v}</option>`).join('')}</select><label>Valuation Date</label><input type="date" name="valuationDate" value="${esc(b.valuationDate)}"><label>Valuation Notes / Evidence Links</label><textarea name="valuationNotes" rows="3">${esc(b.valuationNotes)}</textarea><h4>Private Supporting Records</h4><p class="muted">Keep receipts, appraisals and collectible-edition evidence with this book.</p><button type="button" class="secondary" data-insurance-edit>Manage Supporting Records</button><p data-insurance-count></p>${insuranceHistoryHtml(b)}</section></section>
<section class="card reading-history-panel" aria-labelledby="book-history-title"><h3 id="book-history-title">Reading History</h3><div id="readingHistory"></div></section></form>`;bookDialogLayout();const form=$('#bookform');let dirty=false,saveAndCloseRequested=false,bookBaseline=null;bindPublicationDate(form);bindISBNIndicator(form.elements.isbn);const seriesInput=form.elements.series;if(seriesInput){seriesInput.setAttribute('list','book-series-names');seriesInput.insertAdjacentHTML('afterend','<datalist id="book-series-names">'+setNameOptions('series')+'</datalist><label for="book-boxed-set">Boxed Set</label><input id="book-boxed-set" name="boxedSet" list="book-boxed-set-names" value="'+esc(linkedSets(existing?.id,'box')[0]?.name||b.boxedSet||'')+'"><datalist id="book-boxed-set-names">'+setNameOptions('box')+'</datalist>');if(linkedSets(existing?.id,'series')[0])seriesInput.value=linkedSets(existing?.id,'series')[0].name}for(const k of ['author','publisher','series','boxedSet','volume','edition'])form.elements[k]?.setAttribute('autocapitalize','words');if(limited){
 form.querySelector('[data-insurance-edit]').closest('section').remove();
 form.querySelector('#signatureDetails').remove();
 form.querySelector('label[for="book-boxed-set"]')?.remove();
 form.elements.boxedSet?.remove();form.querySelector('#book-boxed-set-names')?.remove();
 form.querySelector('.reading-history-panel').remove();
 form.querySelector('.reading-session-action').remove();
 const shelf=form.elements.shelf,choices=shelfState();
 if(choices.length){
  const picker=document.createElement('select');picker.id=shelf.id;picker.name=shelf.name;
  picker.add(new Option('Unassigned',''));
  for(const name of new Set([...choices,...(shelf.value?[shelf.value]:[])]))picker.add(new Option(name,name));
  picker.value=shelf.value;shelf.replaceWith(picker);
 }
}
const getReplacementEvidence=limited?()=>null:bindReplacementQuote(form,b,()=>{dirty=true;(typeof refreshBookSave==='function'&&queueMicrotask(refreshBookSave))});const getInsuranceDocuments=limited?()=>[]:bindInsuranceEditor(form,b,()=>{dirty=true;(typeof refreshBookSave==='function'&&queueMicrotask(refreshBookSave))});modal.oninput=modal.onchange=e=>{if(e.target.type!=='file')dirty=true;(typeof refreshBookSave==='function'&&queueMicrotask(refreshBookSave))};const requestBookEditorExit=()=>{if(cloudBusy)return alert('Please wait for saving to finish.');if(!((typeof hasBookEdits==='function'?hasBookEdits():dirty)||coverPending||signaturePending)){closeModal();return}showUnsavedChangesDialog(()=>{saveAndCloseRequested=true;form.requestSubmit()},()=>closeModal())};$('#closeEditor').onclick=requestBookEditorExit;modal.oncancel=e=>{if((typeof hasBookEdits==='function'?hasBookEdits():dirty)||coverPending||signaturePending){e.preventDefault();requestBookEditorExit()}};const read=form.elements.read,ownedBox=form.elements.owned,borrowed=form.elements.borrowed,statusBox=form.elements.status,tbr=form.elements.tbr,currentlyReading=form.elements.currentlyReading;
function syncCollections(){syncOwnership(form,ownedBox.checked&&!borrowed.checked);const canOffer=!(typeof freeMobile==='function'&&freeMobile())&&ownedBox.checked&&!borrowed.checked&&media({format:form.elements.format.value})==='physical';$('#digitalBookFields').hidden=!['eBook','Kindle eBook','Audiobook'].includes(form.elements.format.value);$('#lendableWrap').hidden=!canOffer;form.elements.lendable.disabled=!canOffer;read.checked=statusBox.value==='Finished';currentlyReading.checked=statusBox.value==='Reading';$('#borrowedWrap').hidden=!borrowed.checked;if(read.checked)tbr.checked=false;const selected=[['owned','Owned'],['tbr','To Be Read'],['wishlist','Wishlist'],['currentlyReading','Currently Reading'],['read','Already Read'],['bookClub','Book Club'],['borrowed','Borrowed'],['lendable','Available for lending']].filter(([k])=>form.elements[k].checked&&!form.elements[k].disabled).map(([,label])=>label);$('#bookCollectionsSelected').textContent=selected.length?selected.join(' · '):'Select collections'}
read.onchange=()=>{statusBox.value=read.checked?'Finished':statusBox.value==='Finished'?'Not started':statusBox.value;syncCollections()};currentlyReading.onchange=()=>{statusBox.value=currentlyReading.checked?'Reading':statusBox.value==='Reading'?'Not started':statusBox.value;syncCollections()};statusBox.onchange=syncCollections;tbr.onchange=()=>{if(tbr.checked&&read.checked)statusBox.value='Not started';syncCollections()};ownedBox.onchange=()=>{if(ownedBox.checked)borrowed.checked=false;if(ownedBox.checked)form.elements.wishlist.checked=false;syncCollections()};borrowed.onchange=()=>{if(borrowed.checked)ownedBox.checked=false;syncCollections()};form.elements.format.addEventListener('change',syncCollections);form.elements.wishlist.addEventListener('change',()=>{if(form.elements.wishlist.checked&&ownedBox.checked){if(confirm('This copy is already owned. Move it to your Wishlist instead? If you want another edition or copy, cancel and add a separate book record to your Wishlist.'))ownedBox.checked=false;else form.elements.wishlist.checked=false}syncCollections()});form.elements.bookClub.addEventListener('change',syncCollections);form.elements.lendable.addEventListener('change',syncCollections);syncCollections();
const genreInput=form.elements.genre;attachISBNScanIcon(form.elements.isbn);const isbnField=form.elements.isbn,isbnWrap=isbnField.closest('.isbn-input-wrap'),noISBN=form.querySelector('.ttc-no-isbn');
 if(scannedIsbn)form.elements.isbn.dataset.scannedIsbn=scannedIsbn;
 const noISBNCheck=form.elements.noISBN;noISBNCheck.checked=isbnNotIssued(b);let previousISBN=isbnField.value;const isbnState=()=>{if(noISBNCheck.checked){if(isbnField.value)previousISBN=isbnField.value;isbnField.value=''}else if(isbnField.disabled)isbnField.value=previousISBN;isbnField.disabled=noISBNCheck.checked;isbnField.placeholder=noISBNCheck.checked?'Not Applicable':'Enter ISBN';const scan=isbnWrap.querySelector('.ttc-isbn-scan');if(scan)scan.disabled=noISBNCheck.checked||freeScansFull();isbnField.dispatchEvent(new Event('input',{bubbles:true}))};noISBNCheck.addEventListener('change',isbnState);isbnState();
 const isbnLabel=form.querySelector('label[for="f-isbn"]'),editionLabel=form.querySelector('label[for="f-edition"]');
 function syncIdentifierLabels(){
  const {format,digitalPlatform,asin}=form.elements;
  const showASIN=supportsASIN({format:format.value});
  asin.hidden=asin.disabled=!showASIN;
  form.querySelector('label[for="f-asin"]').hidden=!showASIN;
  const copy={format:format.value,digitalPlatform:digitalPlatform.value,asin:showASIN?asin.value:b.asin};
  const optional=isbnOptionalForFormat(copy);
  isbnLabel.textContent=optional?'ISBN (Optional)':'ISBN';
  editionLabel.textContent=media(copy)==='audio'?'Edition (Optional)':'Edition';
  // Always let a reader undo a previous manual declaration.
  noISBN.hidden=optional&&!showASIN&&!noISBNCheck.checked;
 }
 form.elements.format.addEventListener('change',syncIdentifierLabels);
 for(const field of [form.elements.digitalPlatform,form.elements.asin])field.addEventListener('input',syncIdentifierLabels);
 noISBNCheck.addEventListener('change',syncIdentifierLabels);
 syncIdentifierLabels();
 form.elements.author.placeholder='Separate Multiple Authors With Commas';let selectedGenres=bookGenres(b).slice();genreInput.value='';genreInput.placeholder='Search or add a genre';genreInput.autocomplete='off';
const tags=document.createElement('div');tags.className='genre-tags';genreInput.before(tags);
const actions=document.createElement('div');actions.className='row genre-actions';actions.innerHTML='<button type="button" class="secondary" data-genre-browse>Browse All</button><button type="button" class="secondary" data-genre-add>Add Custom Genre</button>';genreInput.after(actions);
const list=document.createElement('div');list.className='genre-options';list.hidden=true;actions.after(list);
const choices=[...new Set([...genreOptions,...books.flatMap(bookGenres),...selectedGenres])].sort((a,b)=>a.localeCompare(b));
const genreHeader=document.createElement('div');genreHeader.className='genre-menu-header';const genreCount=document.createElement('span');genreCount.setAttribute('aria-live','polite');const genreClose=document.createElement('button');genreClose.type='button';genreClose.className='secondary';genreClose.textContent='Close';genreClose.onclick=()=>{list.hidden=true};genreHeader.append(genreCount,genreClose);const genreRows=document.createElement('div');genreRows.className='genre-menu-rows';list.append(genreHeader,genreRows);
function drawGenres(){tags.replaceChildren();for(const g of selectedGenres){const button=document.createElement('button');button.type='button';button.className='genre-tag';button.textContent=g+' ×';button.setAttribute('aria-label','Remove '+g);button.onclick=()=>{selectedGenres=selectedGenres.filter(x=>x!==g);dirty=true;(typeof refreshBookSave==='function'&&queueMicrotask(refreshBookSave));drawGenres();if(!list.hidden)genreMenu()};tags.append(button)}}
function addGenre(g){if(String(g||'').includes(',')){for(const part of String(g).split(','))if(part.trim())addGenre(part);return}g=String(g||'').trim().slice(0,100);if(g&&!selectedGenres.some(x=>x.toLowerCase()===g.toLowerCase())){if(selectedGenres.length>=30){alert('Choose up to 30 genres.');return}selectedGenres.push(g);dirty=true;(typeof refreshBookSave==='function'&&queueMicrotask(refreshBookSave))}genreInput.value='';drawGenres();genreMenu()}
function genreMenu(){const q=genreInput.value.trim().toLowerCase(),matches=[...new Map([...choices,...selectedGenres].map(g=>[g.toLowerCase(),g])).values()].filter(g=>g.toLowerCase().includes(q));const scroll=genreRows.scrollTop;genreRows.replaceChildren();genreCount.textContent=selectedGenres.length+' Selected';for(const g of matches){const checked=selectedGenres.some(x=>x.toLowerCase()===g.toLowerCase()),button=document.createElement('button');button.type='button';button.className='secondary genre-menu-option';button.setAttribute('role','checkbox');button.setAttribute('aria-checked',String(checked));const mark=document.createElement('span');mark.className='genre-menu-check';mark.textContent=checked?'✓':'□';mark.setAttribute('aria-hidden','true');button.append(mark,document.createTextNode(g));button.onclick=()=>{if(checked){selectedGenres=selectedGenres.filter(x=>x.toLowerCase()!==g.toLowerCase());dirty=true;(typeof refreshBookSave==='function'&&queueMicrotask(refreshBookSave));drawGenres();genreMenu()}else addGenre(g)};genreRows.append(button)}if(q&&!matches.some(g=>g.toLowerCase()===q)){const add=document.createElement('button');add.type='button';add.textContent='Add “'+genreInput.value.trim()+'”';add.onclick=()=>addGenre(genreInput.value);genreRows.append(add)}genreRows.scrollTop=scroll;list.hidden=false}
actions.querySelector('[data-genre-browse]').onclick=()=>{if(!list.hidden){list.hidden=true;return}genreInput.value='';genreMenu()};actions.querySelector('[data-genre-add]').onclick=()=>addGenre(genreInput.value);
function dismissGenre(e){if(!list.isConnected){modal.removeEventListener('pointerdown',dismissGenre,true);return}if(!list.contains(e.target)&&!actions.contains(e.target)&&!tags.contains(e.target)&&e.target!==genreInput)list.hidden=true}modal.addEventListener('pointerdown',dismissGenre,true);modal.addEventListener('close',()=>modal.removeEventListener('pointerdown',dismissGenre,true),{once:true});genreInput.addEventListener('focus',genreMenu);genreInput.addEventListener('click',genreMenu);genreInput.addEventListener('input',genreMenu);genreInput.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();addGenre(genreInput.value)}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();list.hidden=true}else if(e.key==='ArrowDown'&&!list.hidden){e.preventDefault();genreRows.querySelector('button')?.focus()}});drawGenres();
const collectAsin=bindAsinIndicator(form,b);
const collectBookFormat=bindBookFormat(form,b);
let frame=b.catalogCoverFrame||null, allowAutomaticCover=!existing&&(catalog||!currentCover);
if(!existing&&b.isbn){const setBtn=document.createElement('button');setBtn.type='button';setBtn.className='secondary';setBtn.textContent='This is a boxed set';setBtn.onclick=()=>{if(confirm('Open a collection checklist instead of saving this as a single book?'))editSeriesSet('',{isbn:b.isbn,title:form.elements.title.value||b.title})};modal.querySelector('.book-scroll')?.prepend(setBtn)}
function showCover(){ const markup=cover({cover:currentCover,title:b.title,catalogCoverFrame:frame,coverZoom:crop.zoom,coverX:crop.x,coverY:crop.y},true,{preview:true});$('#coverPreview').innerHTML=markup;$('#coverPopupPreview').innerHTML=markup;$('#cropExistingCover').disabled=!currentCover;$('#removeCover').disabled=!currentCover}
function resetCrop(){allowAutomaticCover=false;frame=null;crop={zoom:1,x:50,y:50};showCover()}
const cropExistingButton=$('#cropExistingCover');
cropExistingButton.onclick=async()=>{
 if(!currentCover||coverPending||signaturePending||!form.isConnected||!modal.open||!cropExistingButton.isConnected)return;
 coverPending=true;cropExistingButton.disabled=true;
 try{
  const result=await cropExistingBookPhoto(currentCover,form,cropExistingButton);
  if(result&&form.isConnected&&modal.open){currentCover=result;dirty=true;(typeof refreshBookSave==='function'&&queueMicrotask(refreshBookSave));resetCrop()}
 }catch{
  if(form.isConnected&&modal.open)alert('Unable to open this cover for cropping. Choose a downloaded image instead.');
 }finally{
  coverPending=false;
  if(cropExistingButton.isConnected)cropExistingButton.disabled=!currentCover;
 }
};
showCover();setTimeout(fitBookDialog,0);
if(!limited)form.elements.signed.onchange=syncCollections;let coverPending=false, signaturePending=false;

let activeCoverPopup=null;
$('#setCoverPhoto').onclick=()=>{
 if(activeCoverPopup||coverPending||signaturePending)return;
 const storage=$('#coverPopupStorage'),snapshot={currentCover,frame:clone(frame),crop:clone(crop),dirty,allowAutomaticCover};allowAutomaticCover=false;
 const {dialog,result,finish}=openPhotoDialog('Cover Photo','<div class="book-photo-body cover-popup-body"></div><div class="photo-dialog-heading"><button type="button" data-cover-done data-confirm-action>Apply Cover Photo</button></div>');
 activeCoverPopup=dialog;dialog.classList.add('cover-management-dialog');dialog.querySelector('.cover-popup-body').append(...storage.children);
 const finishSafe=value=>{if(coverPending||signaturePending)return alert('Finish or cancel the photo operation first.');finish(value)};
 dialog.querySelector('[data-cancel]').onclick=()=>finishSafe(null);dialog.oncancel=e=>{e.preventDefault();finishSafe(null)};dialog.querySelector('[data-cover-done]').onclick=()=>finishSafe(true);
 showCover();
 result.then(applied=>{activeCoverPopup=null;if(!form.isConnected)return;storage.append(...dialog.querySelector('.cover-popup-body').children);if(!applied){({currentCover,frame,crop,dirty,allowAutomaticCover}=snapshot);}else if(currentCover!==snapshot.currentCover||!equal(crop,snapshot.crop)||!equal(frame,snapshot.frame))dirty=true;(typeof refreshBookSave==='function'&&queueMicrotask(refreshBookSave));showCover();$('#setCoverPhoto').focus({preventScroll:true})});
};

async function chooseBookPhoto(signature, file, camera) {
  if (coverPending || signaturePending) return;
  if (signature) signaturePending=true; else {allowAutomaticCover=false;coverPending=true;}
  try {
    const selected=file || await captureBookPhoto(camera);
    if (!selected || !form.isConnected || !modal.open) return;
    const result=await editBookPhoto(selected,form,signature);
    if (!result || !form.isConnected || !modal.open) return;
    if (signature) {
      signaturePhoto=result;
      $('#signaturePreview').innerHTML=signaturePhotoImage(result);
    } else {
      currentCover=result;
      resetCrop();
    }
    dirty=true;(typeof refreshBookSave==='function'&&queueMicrotask(refreshBookSave));
  } catch (err) {
    if (form.isConnected && modal.open) alert(err.message || 'The photo could not be opened.');
  } finally {
    if (signature) signaturePending=false; else coverPending=false;
  }
}
$('#chooseCoverPhoto').onclick=()=>{
  if (coverPending || signaturePending) return;
  $('#photo').click();
};
for (const [button,captureInput,galleryInput,signature] of [
  [$('#photoCamera'),$('#coverCameraFile'),$('#photo'),false],
  [$('#signatureCamera'),$('#signatureCameraFile'),$('#signatureFile'),true]
]) {
  if(signature&&limited)continue;
  button.onclick=()=>{
    if (coverPending || signaturePending) return;
    stopScan();
    const camera=nativeBookCamera();
    if (camera?.getPhoto) chooseBookPhoto(signature,null,camera);
    else captureInput.click(); // Keep the mobile browser's original user activation.
  };
  for (const input of [captureInput,galleryInput]) {
    input.onchange=()=>{
      const file=input.files[0];
      input.value='';
      if (file) chooseBookPhoto(signature,file);
    };
  }
}
if(!limited)$('#removeSignature').onclick=()=>{dirty=true;(typeof refreshBookSave==='function'&&queueMicrotask(refreshBookSave));signaturePhoto='';$('#signaturePreview').replaceChildren()};
let coverJob=null,coverTimer,coverVersion=0;
const editorISBN=()=>/^[\dX\s-]+$/i.test(isbnField.value)&&validISBN(cleanISBN(isbnField.value))?normISBN(isbnField.value):'';
let lookupISBN=editorISBN();
function beginEditorCover(source){
 if(!allowAutomaticCover||!form.isConnected||!modal.open||navigator.onLine===false||editorOwner!==cloudUser?.uid)return;
 if(source.cover&&!catalogCoverURL(source.cover))return; // Preserve a reader's own photo.
 const version=++coverVersion,expected=editorISBN(),note=$('#coverNote');
 if(source.isbn&&normISBN(source.isbn)!==expected)return;
 if(!currentCover)note.textContent='Looking for this edition’s cover…';
 coverJob=watchCatalogCover(source,()=>allowAutomaticCover&&version===coverVersion&&editorISBN()===expected&&
   form.isConnected&&modal.open&&editorOwner===cloudUser?.uid,(url,border)=>{
  currentCover=url;frame=border;showCover();
  note.textContent=url?'Verify the cover matches your edition.':'No matching cover found. Add a photo or save without one.';
 });
}
if(!existing){
 const refreshISBN=()=>{
  const isbn=editorISBN();
  if(!allowAutomaticCover||isbn===lookupISBN)return;
  lookupISBN=isbn;coverVersion++;coverJob=null;clearTimeout(coverTimer);coverTimer=null;
  currentCover='';frame=null;showCover();
  if(isbn&&(!limited||isbnField.dataset.scannedIsbn===isbn))
   coverTimer=setTimeout(()=>beginEditorCover({isbn}),350);
 };
 isbnField.addEventListener('input',refreshISBN);
 isbnField.addEventListener('change',refreshISBN);
 if(catalog||lookupISBN&&(!limited||scannedIsbn))beginEditorCover(coverSource);
}
function stars(){const focused=document.activeElement?.dataset.ratingStar;$('#rating').innerHTML=ratingStars(rating,true);$('#personalRatingValue').textContent=rating.toFixed(2)+' / 5.00';$('#rating').querySelectorAll('[data-rating-star]').forEach(btn=>btn.onclick=()=>{const index=Number(btn.dataset.ratingStar);rating=lastStar===index?nextStarRating(rating,index):index;lastStar=index;dirty=true;(typeof refreshBookSave==='function'&&queueMicrotask(refreshBookSave));stars()});if(focused)$('#rating').querySelector('[data-rating-star="'+focused+'"]')?.focus({preventScroll:true})}stars();$('#clearPersonalRating').onclick=()=>{rating=0;lastStar=0;dirty=true;(typeof refreshBookSave==='function'&&queueMicrotask(refreshBookSave));stars()};let readingIndex=-1,readingBusy=false;
function syncReadingAction(){if(limited)return;const a=$('#started').value,b=$('#finished').value;$('#addReading').disabled=readingBusy||!(a||b)||!!(a&&a>today()||b&&b>today()||a&&b&&a>b)}
function loadReading(){const r=readings[readingIndex]||{};$('#started').value=r.started||'';$('#finished').value=r.finished||'';syncReadingAction()}
if(limited)readingIndex=readings.length-1;
loadReading();
function readingDates(){const started=$('#started').value,finished=$('#finished').value;if(!started&&!finished){alert('Enter a start or finish date.');return null}if(started>today()||finished>today()||started&&finished&&started>finished){alert('Use valid reading dates, with the finish on or after the start.');return null}return {started,finished}}
function history(){ $('#readingHistory').innerHTML=readings.map((r,i)=>`<div class="card"><small>${esc(r.started||'Unknown start')} → ${esc(r.finished||'In progress')}</small><p>${esc(r.note)}</p><button type="button" class="secondary" data-edit-reading="${i}">Edit Dates</button> <button type="button" class="secondary" data-remove="${i}" data-destructive-action>Remove</button></div>`).join('')||'<p class="muted">No reading sessions recorded.</p>';$('#readingHistory').querySelectorAll('[data-remove]').forEach(btn=>btn.onclick=async()=>{if(readingBusy||!await bookActionConfirm('Remove Reading Session','Are you sure you want to remove this reading session?'))return;const i=Number(btn.dataset.remove),next=readings.filter((_,j)=>i!==j);await persistReading(next,null,false)});$('#readingHistory').querySelectorAll('[data-edit-reading]').forEach(btn=>btn.onclick=()=>{if(readingBusy)return;readingIndex=Number(btn.dataset.editReading);loadReading();$('#started').focus()})}
async function persistReading(next,dates,notify=true){
 if(readingBusy||cloudBusy)return alert('Library sync is busy. Please try again.');
 if(!existing){readings=next;dirty=true;(typeof refreshBookSave==='function'&&queueMicrotask(refreshBookSave));readingIndex=-1;loadReading();history();if(dates){statusBox.value=dates.finished?'Finished':'Reading';syncCollections()}if(notify)alert('Reading session added. Save the new book to record it.');return}
 const latest=books.find(x=>x.id===id);if(!latest||!equalCanonical(latest.readings||[],readings))return alert('Reading history changed. Reopen this book before editing.');
 const previous=books,updated={...latest,readings:clone(next)};
 if(dates){updated.status=dates.finished?'Finished':'Reading';if(dates.finished)updated.tbr=false}
 readingBusy=true;$('#addReading').disabled=true;try{books=books.map(x=>x.id===id?updated:x);if(!await commit({refreshView:false})){books=previous;return}readings=clone(next);if(!form.isConnected||!modal.open)return;if(dates){statusBox.value=updated.status;syncCollections()}readingIndex=-1;loadReading();history();if(typeof markSavedReadingState==='function')markSavedReadingState();if(notify)readingRecordedPopup()}finally{readingBusy=false;if(form.isConnected)syncReadingAction()}
}
if(!limited){
history();for(const el of [$('#started'),$('#finished')]){el.addEventListener('input',syncReadingAction);el.addEventListener('change',syncReadingAction)}syncReadingAction();$('#addReading').onclick=async()=>{if(readingBusy)return;const dates=readingDates();if(!dates)return;const next=clone(readings);if(readingIndex>=0)next[readingIndex]={...next[readingIndex],...dates};else{if(next.some(r=>r.started===dates.started&&r.finished===dates.finished))return alert('This reading session is already recorded. Use Edit Dates to correct it.');next.push({id:uid(),...dates,note:''})}await persistReading(next,dates)};
}
function bookDraftState(){return {fields:Object.fromEntries([...new FormData(form)].filter(([k,v])=>typeof v==='string'&&k!=='genre')),genres:[...selectedGenres].sort(),cover:currentCover,crop,frame,signaturePhoto,rating,readings,documents:getInsuranceDocuments(),replacement:getReplacementEvidence(),genreDraft:genreInput.value.trim(),started:$('#started').value,finished:$('#finished').value}}
function hasBookEdits(){return bookBaseline?!equalCanonical(bookBaseline,bookDraftState()):dirty}
function refreshBookSave(){if(!form.isConnected||!bookBaseline)return;for(const button of modal.querySelectorAll('button[form="bookform"]'))button.disabled=!!existing&&!hasBookEdits()}
function markSavedReadingState(){if(!bookBaseline)return;const now=bookDraftState();bookBaseline.readings=clone(now.readings);for(const k of ['status','read','currentlyReading','tbr']){if(k in now.fields)bookBaseline.fields[k]=now.fields[k];else delete bookBaseline.fields[k]}bookBaseline.started=now.started;bookBaseline.finished=now.finished;refreshBookSave()}
bookBaseline=clone(bookDraftState());refreshBookSave();
modal.addEventListener('input',refreshBookSave);modal.addEventListener('change',refreshBookSave);const syncAfterClick=()=>setTimeout(refreshBookSave,0);modal.addEventListener('click',syncAfterClick);modal.addEventListener('close',()=>{modal.removeEventListener('input',refreshBookSave);modal.removeEventListener('change',refreshBookSave);modal.removeEventListener('click',syncAfterClick)},{once:true});
$('#findCoverWeb').onclick=()=>window.open('https://www.google.com/search?tbm=isch&q='+encodeURIComponent([form.elements.title.value,form.elements.author.value,form.elements.isbn.value,'book cover'].join(' ')),'_blank','noopener,noreferrer');$('#useCoverURL').onclick=()=>{const url=$('#coverURL').value.trim();if(!/^https:\/\//i.test(url))return alert('Enter a direct HTTPS image URL.');if(coverPending)return alert('Finish or cancel your cover crop first.');allowAutomaticCover=false;coverPending=true;const img=new Image();img.onload=()=>{if(img.naturalWidth<10||img.naturalHeight<10){coverPending=false;return alert('No usable image found.')}currentCover=url;dirty=true;(typeof refreshBookSave==='function'&&queueMicrotask(refreshBookSave));resetCrop();inspectCatalogCover(url).then(result=>{if(result&&form.isConnected&&modal.open&&currentCover===url){currentCover=result.url;frame=result.frame;showCover()}}).catch(()=>{}).finally(()=>{coverPending=false})};img.onerror=()=>{coverPending=false;alert('Image unavailable. Try downloading the cover and choosing the file instead.')};img.src=url};$('#removeCover').onclick=async()=>{if(coverPending||!currentCover)return;if(!await bookActionConfirm('Remove Cover Photo','Are you sure you want to remove this cover photo?'))return;currentCover='';dirty=true;(typeof refreshBookSave==='function'&&queueMicrotask(refreshBookSave));resetCrop()};let waitingForLibraryRefresh=false;
form.onsubmit=async e=>{
 e.preventDefault();
 if(waitingForLibraryRefresh||editorOwner!==cloudUser?.uid||!form.isConnected)return;
 const finish=e.submitter?.id==='saveFinish'||saveAndCloseRequested;
 if(allowAutomaticCover&&coverTimer&&!coverJob&&lookupISBN){clearTimeout(coverTimer);beginEditorCover({isbn:lookupISBN})}
 if(allowAutomaticCover&&coverJob?.pending&&!coverJob.image){
  const pending=coverJob;
  waitingForLibraryRefresh=true;
  const button=e.submitter,caption=button?.textContent;
  if(button)button.textContent='Checking Cover…';
  try{await waitForCatalogCover(pending)}
  finally{waitingForLibraryRefresh=false;if(button)button.textContent=caption}
  if(!form.isConnected||!modal.open||editorOwner!==cloudUser?.uid||activeCoverPopup||pending!==coverJob)return;
  if(allowAutomaticCover&&!pending.image){currentCover='';frame=null;showCover()}
 }
 if(libraryRefreshDone){
  const owner=cloudUser?.uid;
  waitingForLibraryRefresh=true;
  status('Finishing library refresh before saving…',{working:true});
  try{await libraryRefreshDone}finally{waitingForLibraryRefresh=false}
  if(!modal.open||!form.isConnected||cloudUser?.uid!==owner)return;
 }
 if(cloudBusy)return alert('Library sync is busy. Please try saving again in a moment.');if(coverPending)return alert('Please wait for the cover photo to finish processing.');if(signaturePending)return alert('Please wait for the signature photo to finish processing.');if(readingBusy)return alert('Please wait for the reading session to finish saving.');if(!limited&&($('#started').value||$('#finished').value))return alert('Use Enter Reading Session before saving your book.');
 let freeDates=null;
 if(limited){
  const last=b.readings?.at(-1);
  const started=$('#started').value,finished=$('#finished').value;
  if(started!==(last?.started||'')||finished!==(last?.finished||'')){
   freeDates=started||finished?readingDates():{started:'',finished:''};
   if(!freeDates)return;
  }
 }
 const replacementQuote=canValueCopy(editorCopy(form))?getReplacementEvidence():null;const values=Object.fromEntries(new FormData(form));if(limited){
  values.shelf=String(values.shelf||'').trim();
  if(values.shelf.length>100)return alert('Enter a shelf name up to 100 characters.');
  if(freeDates?.finished)values.status='Finished';
  else if(freeDates?.started&&values.status==='Not started')values.status='Reading';
 }
 values.noISBN=form.elements.noISBN?.checked===true;if(values.noISBN)values.isbn='';for(const k of ['owned','tbr','wishlist','signed','firstEdition','arc','borrowed','bookClub'])values[k]=form.elements[k].checked;values.lendable=values.owned&&!values.borrowed&&media(values)==='physical'&&form.elements.lendable.checked;delete values.read;delete values.currentlyReading;if(genreInput.value.trim())addGenre(genreInput.value);values.genres=selectedGenres.slice();values.genre=values.genres.join(', ');collectBookFormat(values);if(values.borrowed){
 values.owned=false;
 values.returnDueZone=values.returnDueDate ? (values.returnDueDate===b.returnDueDate && b.returnDueZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC') : '';
}else {
 values.borrowedSource=''; values.returnDueDate=''; values.returnDueZone='';
}if(values.owned&&values.wishlist){if(!confirm('This record is both Owned and on your Wishlist. Keep it Owned and remove it from the Wishlist? To keep a desired additional copy, add a separate Wishlist record.'))return;values.wishlist=false;}values.title=values.title.trim();values.author=[...new Map(String(values.author||'').split(',').map(a=>a.trim()).filter(Boolean).map(a=>[a.toLowerCase(),a])).values()].join(', ');if(!values.title)return alert('Enter a title.');if(!values.owned&&!values.tbr&&!values.wishlist&&!values.borrowed&&!values.bookClub&&!['Finished','Reading'].includes(values.status)&&!confirm('Save without a collection or read status?'))return;const other=books.find(x=>x.id!==id&&values.isbn&&normISBN(x.isbn)===normISBN(values.isbn));if(other&&!confirm('This ISBN is already logged. Save another copy?'))return;if(values.status==='Finished')values.tbr=false;if(existing&&b.owned&&!b.borrowed&&media(b)==='physical'&&(!values.owned||values.borrowed||media(values)!=='physical')){try{await checkLoanBeforeRemovingCopy(id)}catch(e){return alert(e.message||'Unable to check open loans.')}}const next={...b,...values,genreManual:true,id:id||uid(),cover:currentCover,coverZoom:crop.zoom,coverX:crop.x,coverY:crop.y,signaturePhoto,rating,readings,added:b.added||new Date().toISOString()};if(replacementQuote)next.replacementQuote=replacementQuote;else delete next.replacementQuote;
 if(limited){
  if(freeDates){
   const prior=existing?.readings||[];
   next.readings=[...prior.slice(0,-1),{...prior.at(-1),...freeDates}];
   if(!freeDates.started&&!freeDates.finished&&prior.length<=1&&!prior[0]?.note&&!prior[0]?.id)next.readings=[];
  }
 }else if(canValueCopy(next)){
  try{next.insuranceDocuments=getInsuranceDocuments();recordInsuranceValuation(existing?b:null,next);validateInsuranceDocuments(next.insuranceDocuments,next);}catch(e){return alert(e.message);}
 }
 collectAsin(next);formatSpecificBook(next);applyOwnership(next,existing);
 if(limited)keepPremiumBookFields(next,existing);
 if(!existing&&b.matchingLinks&&normISBN(next.isbn||'')!==normISBN(b.isbn||''))delete next.matchingLinks;
 // Keep a stable edition link when a reader changes the title, genre or
 // other details on their copy. Explicit unlinking uses Book Matching.
 if(existing&&!limited&&automaticCatalogLink(existing))next.matchingLinks=manualMatchingLinks(existing);
 if(frame)next.catalogCoverFrame=frame;else delete next.catalogCoverFrame;delete next.wishNotes;const before=physical().length,previous=books,previousSettings=clone(settings);let nextSets;try{if(!freeMobile()&&(existing||navigator.onLine!==false&&!offlineCached&&!pendingAdds.length))nextSets=syncBookSetDraft(next,existing?b:null)}catch(e){return alert(e.message)}if(nextSets)settings.seriesSets=nextSets;
 if(limited&&ownsCopy(next)&&next.shelf&&next.shelf!==existing?.shelf&&!settings.virtualShelves?.includes(next.shelf)){
  settings.virtualShelves=[...(settings.virtualShelves||[]),next.shelf];
 }
 const scan=isbnField.dataset.scannedIsbn;
 const scanBookId=freeMobile()&&scan&&scan===normISBN(next.isbn||'')&&(!existing||normISBN(existing.isbn||'')!==scan)?next.id:null;
 if(editorOwner!==cloudUser?.uid||!form.isConnected)return;
 books=existing?books.map(x=>x.id===id?next:x):[...books,next];const bulk=rapidActive&&!existing;
 const saved=await commit({scanBookId});
 if(editorOwner!==cloudUser?.uid)return;
 if(saved){const exhausted=bulk&&freeMobile()&&(freeScansFull()||books.length>=freeMobileLimits.books);if(bulk&&!existing){rapid.added++;rapidSummary()}if(existing){modal.oninput=modal.onchange=modal.oncancel=null;if(saveAndCloseRequested)closeModal();else viewBook(id)}else closeModal(bulk&&!finish&&!exhausted);toast(!freeMobile()&&before<settings.ownershipGoal&&physical().length>=settings.ownershipGoal?'Congratulations! Library milestone achieved!':bookSavedMessage(),'success');if(bulk&&(finish||exhausted)){endRapid();if(tab==='add'&&$('#lookupResults'))$('#lookupResults').replaceChildren()}else if(bulk&&tab==='add'){nextRapidScan()}}else{books=previous;settings=previousSettings}};if(dup){const open=modal.querySelector('[data-id]');if(open)open.onclick=()=>{if(!hasBookEdits()||confirm('Discard unsaved changes?'))viewBook(dup.id)}}if(existing)$('#deleteBook').onclick=async()=>{if(cloudBusy||!await bookActionConfirm('Delete Book','Are you sure you want to permanently delete this book?'))return;if(b.owned&&!b.borrowed&&media(b)==='physical'){try{await checkLoanBeforeRemovingCopy(id)}catch(e){return alert(e.message||'Unable to check open loans.')}}if(cloudBusy)return;const previous=books;books=books.filter(x=>x.id!==id);if(await commit()){closeModal();toast('Book deleted','success')}else books=previous}}
function genrePie(reads,all=false){const counts=new Map();for(const x of reads){const gs=genreLabels(x.book);for(const genre of gs){const c=counts.get(genre)||{n:0,weight:0};c.n++;c.weight+=1/gs.length;counts.set(genre,c)}}const entries=[...counts].sort((a,b)=>b[1].weight-a[1].weight||a[0].localeCompare(b[0]));const colors=['#986687','#477e73','#c59445','#756eb0','#b45d56','#567e9d','#a4a35a','#b47c48'];const heading=all?'':'<h3 class="genre-heading">Top 10 Genres Read'+(entries.length>10?'<button type="button" id="moreGenres" aria-haspopup="dialog">Show More</button>':'')+'</h3>';
 return heading+(all?entries:entries.slice(0,10)).map(([g,{weight,n}],i)=>{
 const pct=Math.floor(100*weight/reads.length);
 return '<div class="genre-line"><span>'+esc(g)+'</span><span class="genre-track"><i style="width:'+pct+'%;background:'+colors[i%colors.length]+'"></i></span><strong aria-label="'+n+' ('+pct+'%)">'+pct+'%</strong></div>'
}).join('')}
function showAllGenres(reads){
 const dialog=document.createElement('dialog'),header=document.querySelector('body>header');
 dialog.className='all-genres';
 dialog.setAttribute('aria-labelledby','allGenresTitle');
 dialog.innerHTML='<h3 class="genre-heading" id="allGenresTitle">All Genres Read<button type="button" autofocus>Close</button></h3><div class="genre-scroll" tabindex="0">'+genrePie(reads,true)+'</div>';
 const position=()=>dialog.style.setProperty('--genres-top',Math.max(0,Math.ceil(header?.getBoundingClientRect().bottom||0))+'px');
 const observer=header&&typeof ResizeObserver!=='undefined'?new ResizeObserver(position):null;
 dialog.querySelector('button').onclick=()=>dialog.close();
 dialog.onclose=()=>{
  observer?.disconnect();
  window.removeEventListener('resize',position);
  dialog.remove();
 };
 $('#app').append(dialog);
 position();
 observer?.observe(header);
 window.addEventListener('resize',position);
 dialog.showModal();
}
function bindGoalDirtyState(form,base){const input=form?.querySelector?.('input'),button=form?.querySelector?.('button');if(!input||!button)return;const update=()=>{button.disabled=Number(input.value)===Number(base)||!input.checkValidity()};input.addEventListener('input',update);update()}
// Year In Books: private records, independent of the editable library and shared catalogs.
let yearSession=null;
function yearIdentity(){
 const owner=cloudUser?.uid;
 if(!owner||auth?.currentUser?.uid!==owner||readOnlyArchive())return '';
 return freeMobile()?'local:'+owner:cloudReady?'premium:'+owner:'';
}
function yearSnapshot(year){
 const rows=completions(year).map(({book:b,finished})=>({
  finished,book:{id:b.id,title:b.title||'',author:b.author||'',pages:Number(b.pages)||0,
   format:b.format||'',genres:genreLabels(b),cover:hasBookCover(b)?b.cover:''}
 }));
 return {year,goal:goal(year),rows,captured:today()};
}
function yearPages(rows){
 const pages=[];let page=[],bytes=0;
 for(const row of rows){
  const size=new TextEncoder().encode(JSON.stringify(row)).length+128;
  if(size>800000)throw Error('A reading is too large to archive.');
  if(bytes+size>800000){pages.push(page);page=[];bytes=0}
  page.push(row);bytes+=size;
 }
 if(page.length)pages.push(page);
 return pages;
}
async function yearThumbnails(snapshot){
 const covers=new Map(),rows=[];
 for(const {book,finished} of snapshot.rows){
  let cover=book.cover;
  if(cover.startsWith('data:')&&cover.length>12000){
   if(!covers.has(cover)){
    try{
     const image=await readCatalogImage(cover),canvas=document.createElement('canvas');
     const scale=Math.min(1,160/Math.max(image.naturalWidth,image.naturalHeight));
     canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
     canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
     canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
     covers.set(cover,canvas.toDataURL('image/jpeg',.78));
    }catch{covers.set(cover,cover)}
   }
   cover=covers.get(cover);
  }
  rows.push({finished,book:{...book,cover}});
 }
 return {...snapshot,rows};
}
function yearCurrent(s){return !!s&&s===yearSession&&s.key===yearIdentity()}
function yearCollection(s){return sdk.collection(store,'users',s.owner,'readingYears')}
function yearCache(s){return 'reading-years-v1:'+s.key}
function yearDraftKey(s,y){return yearCache(s)+':checkpoint:'+y}
async function readYears(s){
 const local=await deviceRecord(yearCache(s),null,()=>({}));
 if(!yearCurrent(s))return;
 s.records=local;
 if(!s.free){
  if(navigator.onLine===false)throw Error('Offline');
  const result=await sdk.getDocsFromServer(yearCollection(s)),records={};
  for(const doc of result.docs){
   const meta=doc.data();
   if(!/^\d{4}$/.test(doc.id)||meta.year!==Number(doc.id))continue;
   if(local[doc.id]?.revision===meta.revision){records[doc.id]=local[doc.id];continue}
   const rows=[];
   for(let i=0;i<meta.parts;i++){
    const part=await sdk.getDocFromServer(sdk.doc(doc.ref,'pages',String(i)));
    if(!part.exists()||part.data().revision!==meta.revision)throw Error('Archive changed');
    rows.push(...part.data().rows);
   }
   records[doc.id]={...meta,rows};
  }
  if(!yearCurrent(s))return;
  s.records=records;
  await deviceRecord(yearCache(s),()=>records);
 }
 s.ready=true;
}
async function storeYear(s,snapshot,state){
 if(!yearCurrent(s)||!s.ready||s.writing||(['unlocked','editable'].includes(state)&&snapshot!==s.records[snapshot.year]))throw Error('Archive unavailable');
 s.writing=true;
 const y=snapshot.year,old=s.records[y],revision=uid();
 try{
  const data=state==='editable'?{year:y,rows:[]}:snapshot===old?old:await yearThumbnails(snapshot);
  const {rows,...fields}=data,pages=yearPages(rows);
  const meta={...fields,state,revision,parts:pages.length};
  const check=prior=>{
   if(!yearCurrent(s)||prior?.revision!==old?.revision)throw Error('Archive changed on another device');
  };
  if(!s.free){
   const ref=sdk.doc(yearCollection(s),String(y));
   await sdk.runTransaction(store,async tx=>{
    const current=await tx.get(ref);
    check(current.data());
    tx.set(ref,meta);
    if(snapshot!==old||state==='editable'){
     pages.forEach((part,i)=>tx.set(sdk.doc(ref,'pages',String(i)),{revision,rows:part}));
     for(let i=pages.length;i<(old?.parts||0);i++)tx.delete(sdk.doc(ref,'pages',String(i)));
    }else for(let i=0;i<pages.length;i++)tx.update(sdk.doc(ref,'pages',String(i)),{revision});
   });
  }
  const record={...meta,rows};
  s.records=await deviceRecord(yearCache(s),all=>{
   if(s.free)check(all[y]);
   return {...all,[y]:record};
  },()=>({}));
  await deviceRecord(yearDraftKey(s,y),()=>null);
 }catch(e){s.ready=false;s.retry=Date.now()+5000;throw e}
 finally{s.writing=false}
}
function savedYear(y){
 const s=yearSession;
 return yearCurrent(s)?s.records[y]:null;
}
function yearChoices(){
 return yearCurrent(yearSession)?Object.keys(yearSession.records).map(Number):[];
}
function yearRefresh(s){
 if(!yearCurrent(s)||tab!=='goals'||document.querySelector('dialog[open]'))return;
 const picker=$('#year'),prior=picker?.value,freePrior=Number($('#pastYear')?.value);
 if(document.activeElement?.matches('input,textarea')||document.querySelector('#annualForm button:enabled,#ownershipForm button:enabled'))return;
 if(s.free)freeGoals(freePrior);else goals();
 if(prior&&$('#year')&&Array.from($('#year').options).some(o=>o.value===prior)){
  $('#year').value=prior;$('#year').onchange();
 }
}
function yearCheckpoint(s,y){
 if(s.checkpointing)return;
 const snap=yearSnapshot(y);
 const same=s.last&&s.last.year===y&&s.last.goal===snap.goal&&s.last.rows.length===snap.rows.length&&
  snap.rows.every((row,i)=>{const a=s.last.rows[i];return row.book.cover===a.book.cover&&
   row.finished===a.finished&&equal({...row.book,cover:''},{...a.book,cover:''})});
 if(same&&!s.checkpointFailed)return;
 s.checkpointing=true;
 deviceRecord(yearDraftKey(s,y),()=>snap).then(()=>{s.last=snap;s.checkpointFailed=false}).catch(()=>{s.last=snap;s.checkpointFailed=true}).finally(()=>{s.checkpointing=false});
}
async function yearTick(force=false){
 const key=yearIdentity();
 if(!key||cloudBusy||document.hidden||mobileAccess?.transfer||!db)return;
 const now=new Date(),year=now.getFullYear();
 if(yearSession?.key!==key)yearSession={key,owner:cloudUser.uid,free:freeMobile(),records:{},retry:0};
 const s=yearSession;
 if(s.running||s.writing||s.prompt||Date.now()<s.retry)return;
 s.running=true;
 try{
  if(now.getMonth()===11&&year>=2026)yearCheckpoint(s,year);
  if(year<2027&&!force)return;
  if(s.year&&s.year!==year&&tab==='goals'&&!document.querySelector('dialog[open],input:focus,textarea:focus'))goals();
  if(!s.ready||force||s.year!==year){
   const before=s.records,wasReady=s.ready;
   if(s.year!==year)s.checked=false;
   await readYears(s);
   if(!yearCurrent(s))return;
   s.year=year;
   if(!wasReady||Object.keys({...before,...s.records}).some(y=>before[y]?.revision!==s.records[y]?.revision))yearRefresh(s);
  }
  const y=year-1;
  if(y>=2026&&!s.records[y]&&!s.checked&&!offlineCached&&!pendingAdds.length){
   const draft=s.last?.year===y?s.last:await deviceRecord(yearDraftKey(s,y));
   if(!yearCurrent(s))return;
   const snapshot=draft||yearSnapshot(y);
   if(snapshot.goal||snapshot.rows.length){
    await storeYear(s,snapshot,'pending');
    yearRefresh(s);
   }
   s.checked=true;
  }
  const pending=Object.values(s.records).find(r=>r.state==='pending'&&r.year<year&&s.snooze?.[r.year]!==today());
  if(pending&&yearCurrent(s)&&!cloudBusy&&!document.hidden&&['home','goals'].includes(tab)&&
   !document.querySelector('dialog[open],input:focus,textarea:focus,select:focus')){
   const until=await deviceRecord(yearCache(s)+':later:'+pending.year);
   if(!yearCurrent(s)||cloudBusy||document.hidden||!['home','goals'].includes(tab)||document.querySelector('dialog[open],input:focus,textarea:focus,select:focus'))return;
   if(until===today()){(s.snooze??={})[pending.year]=until;return}
   await yearPrompt(s,pending);
  }
 }catch(e){
  s.retry=Date.now()+60000;s.ready=false;
  if(yearCurrent(s)&&tab==='goals')yearRefresh(s);
 }finally{s.running=false}
}
async function yearPrompt(s,snap){
 const y=snap.year,pages=snap.rows.reduce((n,r)=>n+(media(r.book)==='audio'?0:r.book.pages),0);
 const popup=openPhotoDialog('Preserve Your '+y+' Year In Books?',
  '<div class="year-question"><p>You completed '+snap.rows.length+' books and read '+pages.toLocaleString()+' pages in '+y+'.</p><p>Preserve this report so editing or deleting a book won’t change it? You can unlock it later in My Goals.</p></div>'+
  '<div class="year-actions"><button data-choice="locked">Preserve My Statistics</button><button class="secondary" data-choice="later">Remind Me Later</button><button class="secondary" data-choice="editable">Keep Editable</button></div>');
 s.prompt=popup;
 popup.dialog.classList.add('year-prompt');
 const place=()=>popup.dialog.style.setProperty('--year-top',Math.ceil(document.querySelector('body>header')?.getBoundingClientRect().bottom||0)+'px');
 place();window.addEventListener('resize',place);
 popup.dialog.querySelector('[data-cancel]').hidden=true;
 popup.dialog.querySelectorAll('[data-choice]').forEach(b=>b.onclick=()=>popup.finish(b.dataset.choice));
 const choice=await popup.result;
 window.removeEventListener('resize',place);
 s.prompt=null;
 if(!yearCurrent(s))return;
 if(!choice||choice==='later'){
  (s.snooze??={})[y]=today();
  await deviceRecord(yearCache(s)+':later:'+y,()=>today());
  return;
 }
 await yearChange(y,choice,snap);
}
async function yearChange(y,state,snapshot){
 const s=yearSession;
 if(!yearCurrent(s)||s.writing)return;
 if(!s.ready){toast('Reconnect and reopen My Goals to sync archives.','error');return}
 try{
  await storeYear(s,snapshot,state);
  if(!yearCurrent(s))return;
  if(tab==='goals'){
   if(s.free)freeGoals(y);else{goals();$('#year').value=String(y);$('#year').onchange()}
  }
  toast(state==='locked'?y+' preserved':y+' is editable','success');
 }catch{if(yearCurrent(s))toast('Archive could not be saved. Reopen My Goals to refresh and retry.','error')}
}
function yearBookRow({book,finished}){
 return '<div class="year-book">'+(hasBookCover(book)?'<img loading="lazy" referrerpolicy="no-referrer" alt="" src="'+esc(book.cover)+'">':'<span></span>')+
  '<div><strong>'+esc(book.title)+'</strong><br>'+esc(book.author)+'</div><small>'+esc(finished)+'</small></div>';
}
function yearControls(y,host){
 if(y>=new Date().getFullYear())return;
 const record=savedYear(y),state=record?.state;
 const box=document.createElement('div');box.className='year-actions';
 const action=(label,run)=>{
  const button=document.createElement('button');button.type='button';button.textContent=label;
  button.onclick=run;box.append(button);
 };
 if(!yearCurrent(yearSession)||!yearSession.ready){
  box.textContent='Showing '+(state==='locked'?'cached archive':'available history')+'. Checking archive sync…';
  action('Retry',()=>{if(yearCurrent(yearSession))yearSession.retry=0;yearTick(true)});
 }else if(state==='locked'){
  action('Unlock Year',()=>{
   if(confirm('Show live reading history for '+y+'? The preserved copy will remain available until you replace it.'))yearChange(y,'unlocked',record);
  });
 }else if(state==='pending'){
  action('Preserve My Statistics',()=>yearChange(y,'locked',record));
  action('Keep Editable',()=>yearChange(y,'editable',record));
 }else{
  if(state==='unlocked')action('Restore Saved Year',()=>yearChange(y,'locked',record));
  action(state==='unlocked'?'Update And Lock':'Preserve My Statistics',()=>{
   if(state==='unlocked'&&!confirm('Replace the preserved '+y+' report with the current history? Removed books will no longer be included.'))return;
   yearChange(y,'locked',yearSnapshot(y));
  });
 }
 host.prepend(box);
}
function freeYearHistory(selected){
 const now=new Date().getFullYear();
 const years=[...new Set([...yearChoices(),...Object.keys(settings.goals||{}).map(Number),...books.flatMap(b=>(b.readings||[]).map(r=>Number(r.finished?.slice(0,4))))])].filter(y=>y>0&&y<now).sort((a,b)=>b-a);
 if(!years.length)return;
 const root=document.createElement('section');root.className='card';
 root.innerHTML='<h3>Year In Books Archive</h3><label for="pastYear">Select Year</label><select id="pastYear">'+years.map(y=>'<option value="'+y+'">'+y+yearMark(y)+'</option>').join('')+'</select><div class="past-report"></div>';
 $('#app').append(root);
 const picker=root.querySelector('select'),host=root.querySelector('.past-report');
 if(years.includes(selected))picker.value=String(selected);
 picker.onchange=()=>{
  const y=Number(picker.value),record=savedYear(y),fixed=yearFixed(record);
  const r=fixed?record.rows:completions(y),g=fixed?record.goal:goal(y);
  host.innerHTML='<p>'+r.length+(g?' / '+g:'')+' Completed</p>'+yearReport(y,r,true);
  yearControls(y,host);
  const more=host.querySelector('#moreGenres');if(more)more.onclick=()=>showAllGenres(r);
 };
 picker.onchange();
}
function yearFixed(record){return record?.state==='locked'||record?.state==='pending'}
function yearMark(y){return savedYear(y)?.state==='locked'?' 🔒':''}
function yearReport(y,r,fixed){const months=Array(12).fill(0);r.forEach(x=>months[Number(x.finished.slice(5,7))-1]++);return `<section class="year-books card"><h3>${y} Year In Books${yearMark(y)}</h3><div class="year-books-grid"><div><div class="year-books-total">${r.length.toLocaleString()}</div><strong>Completed</strong></div><div><div class="year-books-total">${r.filter(x=>media(x.book)!=='audio').reduce((s,x)=>s+(Number(x.book.pages)||0),0).toLocaleString()}</div><strong>Pages Read</strong></div><div><div class="year-books-total">${(()=>{const known=r.filter(x=>media(x.book)!=='audio').map(x=>Number(x.book.pages)).filter(n=>n>0);return known.length?Math.round(known.reduce((a,b)=>a+b,0)/known.length):'—'})()}</div><strong>Avg. Pages</strong></div></div>${(()=>{const missing=new Set(r.filter(x=>media(x.book)!=='audio'&&(!known(x.book.pages)||Number(x.book.pages)<=0)).map(x=>x.book.id)).size;return missing?'<small class="year-books-warning">'+missing+' Book'+(missing===1?'':'s')+' Without Page Count!</small>':''})()}</section><section class="card">${genrePie(r)}</section><section class="card"><h3>Monthly Reading</h3><div class="month-bars">${months.map((n,i)=>`<div title="${new Date(2020,i,1).toLocaleString('en',{month:'long'})}"><b>${n}</b><i style="height:${n*54/Math.max(1,...months)}px"></i>${'JFMAMJJASOND'[i]}</div>`).join('')}</div></section><section class="card"><h3>Completed Books</h3>${r.slice().sort((a,b)=>b.finished.localeCompare(a.finished)).map(x=>fixed?yearBookRow(x):bookRow(x.book,x.finished)).join('')||'<p class="muted">Nothing recorded yet.</p>'}</section>`}
function goals(){yearNow=new Date().getFullYear();if(typeof freeMobile==='function'&&freeMobile())return freeGoals();const years=[...new Set([...Array.from({length:11},(_,i)=>yearNow+i),...yearChoices(),...Object.keys(settings.goals).map(Number),...books.flatMap(b=>(b.readings||[]).filter(r=>r.finished).map(r=>Number(r.finished.slice(0,4))))])].filter(Number.isFinite).sort((a,b)=>b-a);$('#app').innerHTML=`<h2 class="ttc-compact-page-heading">My Goals</h2><div class="card goal-card"><h3>Library Milestone</h3><label>Physical Library Goal</label><form id="ownershipForm" class="row"><input style="flex:1" type="number" min="1" max="100000" required value="${settings.ownershipGoal}"><button data-confirm-action>Save</button></form><div class="stat">${physical().length} / ${settings.ownershipGoal}</div>${bar(physical().length,settings.ownershipGoal,'goal')}${goalStats(physical().length,settings.ownershipGoal)}</div><div class="card goal-card"><h3>Annual Reading Challenge</h3><div class="goal-controls"><label for="year">Select Year</label><label for="bookGoal">Book Goal</label><select id="year">${years.map(y=>`<option value="${y}" ${y===yearNow?'selected':''}>${y}${yearMark(y)}</option>`).join('')}</select><div id="goalSlot"></div></div><div id="goalContent"></div></div><div id="goalReports"></div>`;if(typeof bindGoalDirtyState==='function')bindGoalDirtyState($('#ownershipForm'),settings.ownershipGoal);if($('#ownershipForm'))$('#ownershipForm').onsubmit=async e=>{e.preventDefault();const old=settings.ownershipGoal;settings.ownershipGoal=Number(e.target.querySelector('input').value);if(await commit())toast('Goal updated','success');else settings.ownershipGoal=old};function update(){const y=Number($('#year').value),record=savedYear(y),fixed=yearFixed(record),r=fixed?record.rows:completions(y),g=fixed?record.goal:goal(y);$('#goalContent').innerHTML=`<div class="stat" style="margin-top:15px">${g?r.length+' / '+g:r.length+' completed · No goal recorded'}</div>${g?bar(r.length,g,'goal'):''}${g?goalStats(r.length,g,y):'<p class="muted">'+(y<yearNow?'Year Complete · No Goal Recorded':'Set Your Reading Goal')+'</p>'}`;$('#goalReports').innerHTML=yearReport(y,r,fixed);yearControls(y,$('#goalReports'));const moreGenres=$('#moreGenres');if(moreGenres)moreGenres.onclick=()=>showAllGenres(r);$('#goalSlot').innerHTML=`<form id="annualForm" class="row"><input id="bookGoal" type="number" min="1" max="10000" required value="${g||''}"><button data-confirm-action>Save</button></form>`;
if(fixed){$('#annualForm').querySelector('input').disabled=true;$('#annualForm').querySelector('button').disabled=true;$('#annualForm').onsubmit=e=>e.preventDefault();return}if(typeof bindGoalDirtyState==='function')bindGoalDirtyState($('#annualForm'),g);$('#annualForm').onsubmit=async e=>{e.preventDefault();if(y<yearNow&&!confirm('Change the recorded reading goal for '+y+'?'))return;const old=clone(settings.goals);settings.goals[y]=Number(e.target.querySelector('input').value);if(await commit()){if($('#year')){$('#year').value=String(y);update()}toast('Reading goal updated','success')}else settings.goals=old}}if($('#year')){$('#year').onchange=update;update()}if(typeof readingPanel==='function')readingPanel()}
function downloadFile(name,data,type){const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
async function exportLibraryFile(button,name,type,createData){
 const owner=cloudUser?.uid;
 const session=mobileAccess;
 const current=()=>cloudUser?.uid===owner&&auth?.currentUser?.uid===owner&&session===mobileAccess;
 button.disabled=true;
 try{
  const data=await createData();
  if(!current())return;
  const fileSaver=globalThis.TTCInsuranceExports?.saveFile;
  if(fileSaver)await fileSaver(name,data,type,{current,title:'Library Export',dialogTitle:'Save Or Share Your Library Export'});
  else if(!globalThis.Capacitor?.isNativePlatform?.())downloadFile(name,data,type);
  else throw Error('File export is unavailable.');
 }catch(error){
  if(current())alert('Export not completed. '+(error.message||'Please try again.'));
 }finally{button.disabled=false}
}
// Keep the full ranked source for each section. The page and dialog use the
// same denominator, independent of filtering and the ten-row preview.
const rankSources=new Map();
function rankRows(model,list){
 const {genres,peak}=model;
 if(!list.length)return '<p class="muted">No Results Found!</p>';
 return '<div class="rank-body">'+list.map(([name,n])=>{
  const pct=Math.min(100,Math.floor(100*n/peak)),label=esc(name);
  if(genres)return '<div><button class="genre-stat" type="button" data-genre="'+label+'"><span>'+label+'</span><small>'+n+' · '+pct+'%</small></button>'+bar(n,peak)+'</div>';
  return '<div class="v122-bar"><button type="button" class="rank-name" aria-label="'+label+'" onclick="showRankName(this)">'+label+'</button><div><i style="width:'+pct+'%"></i></div><b>'+n+'</b></div>';
 }).join('')+'</div>';
}
function rankedSection(key,title,search,items,total){
 const list=items.slice().sort((a,b)=>b[1]-a[1]),more=list.length>10;
 const model={title,search,list,peak:Math.max(1,total??list[0]?.[1]??1)};
 rankSources.set(key,model);
 if(typeof requestAnimationFrame==='function')requestAnimationFrame(()=>fitRankNames(document));
 return '<h3 class="rank-heading"><span>'+esc((more?'Top 10 ':'')+title)+'</span>'+
  (more?'<button type="button" data-rank="'+esc(key)+'" onclick="openRanks(this)">Show All</button>':'')+'</h3>'+
  (list.length?rankRows(model,list.slice(0,10)):'<p class="muted">No recorded information yet.</p>');
}
function fitRankNames(root){
 for(const el of root.querySelectorAll('.rank-name')){
  const width=el.clientWidth,label=el.getAttribute('aria-label');
  if(!width||el._rankWidth===width)continue;
  el._rankWidth=width;el.textContent=label;if(el.scrollWidth<=width)continue;
  const letters=Array.from(label);let low=0,high=letters.length;
  const shorten=k=>letters.slice(0,k).join('').trimEnd()+'....';
  while(low<high){
   const middle=Math.ceil((low+high)/2);el.textContent=shorten(middle);
   if(el.scrollWidth>width)high=middle-1;else low=middle;
  }
  el.textContent=shorten(low);
 }
}
function showRankName(el){
 const pop=document.createElement('dialog');pop.className='rank-full-name';
 pop.textContent=el.getAttribute('aria-label');pop.setAttribute('aria-label',pop.textContent);
 document.body.append(pop);
 pop.onclose=()=>pop.remove();pop.onclick=e=>{e.stopPropagation();pop.close()};
 pop.showModal();
 const bounds=el.getBoundingClientRect(),height=pop.offsetHeight;
 pop.style.top=Math.max(8,Math.min(innerHeight-height-8,bounds.bottom+6))+'px';
}
function openRanks(btn){
 const model=rankSources.get(btn.dataset.rank);if(!model)return;
 const d=document.createElement('dialog');d.className='rank-all';d.setAttribute('aria-label',model.title);
 d.innerHTML='<div class="row spread"><h2>'+esc(model.title)+'</h2><button type="button">Close</button></div><input type="search" autocomplete="off" aria-label="Search '+esc(model.search)+'" placeholder="Search '+esc(model.search)+'"><small role="status"></small><div class="rank-results"></div>';
 const list=d.querySelector('.rank-results'),search=d.querySelector('input');
 function update(){
  const query=search.value.toLocaleLowerCase().trim();
  const found=model.list.filter(([label])=>String(label).toLocaleLowerCase().includes(query));
  d.querySelector('small').textContent=(query?found.length+' of ':'')+model.list.length+' '+model.search;
  list.innerHTML=rankRows(model,found);list.scrollTop=0;fitRankNames(list);
 }
 search.oninput=update;d.querySelector('button').onclick=()=>d.close();
 list.onclick=e=>{const row=e.target.closest('[data-genre]');if(row){d.close();showGenre(row.dataset.genre)}};
 d.onclose=()=>{d.remove();if(btn.isConnected)btn.focus({preventScroll:true})};
 document.body.append(d);d.showModal();update();
}

function more(){const limited=typeof freeMobile==='function'&&freeMobile();$('#app').innerHTML=`<h2>Manage</h2>${limited?'':valueCard()+insuranceCard()}<div class="card"><h3>Personalize Your Library</h3><form id="nameForm"><label>Library Name</label><input required maxlength="100" value="${esc(settings.libraryName||"Trista's Personal Library")}"><p><button data-confirm-action>Save Name</button></p></form></div><div class="card"><h3>Back Up Your Library</h3><div class="backup-actions"><button id="export">Export Full Backup</button><button class="secondary" id="csv">Export CSV</button></div><label>Restore from a backup (replaces cloud records)</label><input type="file" id="restore" accept=".json,application/json"></div>`;$('#nameForm').onsubmit=async e=>{e.preventDefault();const old=settings.libraryName;settings.libraryName=e.target.querySelector('input').value.trim()||"Trista's Personal Library";if(await commit())toast('Library name updated','success');else settings.libraryName=old};$('#export').onclick=e=>exportLibraryFile(e.currentTarget,'thousandth-chapter-backup.json','application/json',()=>JSON.stringify({version:1,books:books.map(withoutRetiredBookFields),settings}));$('#csv').onclick=e=>exportLibraryFile(e.currentTarget,'library.csv','text/csv',()=>libraryCsv(books,limited));$('#restore').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;try{await restoreLibrary(JSON.parse(await f.text()))}catch(err){alert(err.message)}}}
async function restoreLibrary(data){
 if(!cloudReady||cloudBusy||pendingAdds.length||offlineSyncOwner)throw Error('Sync pending books before restoring a backup.');
 if(data?.version!==1||!Array.isArray(data.books)||!data.books.every(b=>b&&typeof b.id==='string'&&b.id.length>0&&b.id.length<=1500&&!b.id.includes('/')&&b.id!=='.'&&b.id!=='..'&&!/^__.*__$/.test(b.id)&&typeof b.title==='string'&&(!b.readings||Array.isArray(b.readings))&&(!b.rating||Number.isInteger(b.rating)&&b.rating>=1&&b.rating<=5)&&new TextEncoder().encode(JSON.stringify(b)).length<=900000)||new Set(data.books.map(b=>b.id)).size!==data.books.length)throw Error('Invalid backup or oversized book record.');
 const prefs=data.settings||{};if(typeof prefs!=='object'||Array.isArray(prefs))throw Error('Invalid library preferences.');
 const restored={...defaults(),libraryName:typeof prefs.libraryName==='string'?prefs.libraryName.slice(0,100):defaults().libraryName,ownershipGoal:Math.max(1,Number(prefs.ownershipGoal)||1000),goals:Object.fromEntries(Object.entries(prefs.goals||{}).filter(([k,v])=>/^\d{4}$/.test(k)&&Number.isFinite(Number(v))&&Number(v)>0).map(([k,v])=>[k,Number(v)]))};
 for(const key of ['physicalGoalWidth','readingGoalWidth'])if([50,100].includes(prefs[key]))restored[key]=prefs[key];
 for(const key of ['showReadingStreak','trackReadingLog','hideRecommendations','showHomeTiles','showHomeSliders'])if(typeof prefs[key]==='boolean')restored[key]=prefs[key];
 if(Array.isArray(prefs.homeTiles))restored.homeTiles=homeTileSelection(prefs,true);
 if(Array.isArray(prefs.homeRows))restored.homeRows=homeRowSelection(prefs,true);
 if(['cover','author','title'].includes(prefs.bookSliderDisplay))restored.bookSliderDisplay=prefs.bookSliderDisplay;
 if(Array.isArray(prefs.homeLayout))restored.homeLayout=prefs.homeLayout.filter(x=>typeof x?.key==='string'&&x.key.length<130).slice(0,200).map(x=>({key:x.key,column:[1,2,3].includes(x.column)?x.column:0}));
 if(Array.isArray(prefs.homeSummaryOrder))restored.homeSummaryOrder=[...new Set(prefs.homeSummaryOrder.filter(x=>['streak','physical','reading'].includes(x)))];
 if(typeof prefs.physicalGoalEnabled==='boolean')restored.physicalGoalEnabled=prefs.physicalGoalEnabled;if(typeof prefs.readingChallengeEnabled==='boolean')restored.readingChallengeEnabled=prefs.readingChallengeEnabled;
 if(typeof prefs.theme==='string'&&(Object.hasOwn(themes,prefs.theme)||prefs.theme==='Custom'))restored.theme=prefs.theme;
 if(Array.isArray(prefs.customTheme)&&prefs.customTheme.length===6&&prefs.customTheme.every(c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c)))restored.customTheme=prefs.customTheme;
 if(restored.theme==='Custom'&&!restored.customTheme)throw Error('Invalid custom theme in backup.');
 if(!confirm('Replace your current library with '+data.books.length+' records? Export and keep a recovery backup first. A large restore runs in batches and can be interrupted.'))return;
 cloudBusy=true;const owner=cloudUser.uid;let done=0,total=0;
 try{const refs=cloudRefs(),fresh=await pullCloud();if(cloudUser?.uid!==owner)throw Error('Account changed.');
 downloadFile('thousandth-chapter-before-restore-'+today()+'.json',JSON.stringify({version:1,books:fresh.books.map(withoutRetiredBookFields),settings:fresh.settings}),'application/json');
 if(!confirm('A recovery backup download was requested. Verify it is saved before continuing. Start restore?'))return;
 const before=new Map(fresh.books.map(b=>[b.id,b])),after=new Map(data.books.map(b=>[b.id,withoutRetiredBookFields(b)]));
 const changes=[...after].filter(([id,b])=>!equalCanonical(before.get(id),b)).map(([id,next])=>({id,next,old:before.get(id)})).concat([...before].filter(([id])=>!after.has(id)).map(([id,old])=>({id,old})));total=changes.length;
 for(let i=0;i<total;){if(cloudUser?.uid!==owner)throw Error('Account changed.');let group=[],size=0;while(i<total&&group.length<40){const item=changes[i],bytes=new TextEncoder().encode(JSON.stringify(item)).length;if(group.length&&size+bytes>3000000)break;group.push(item);size+=bytes;i++}bulkProgress(done,total);
 await sdk.runTransaction(store,async tx=>{const snaps=await Promise.all(group.map(b=>tx.get(sdk.doc(refs.books,b.id))));group.forEach((b,j)=>{const snap=snaps[j],current=snap.exists()?snapshotBook(snap,b.id):undefined;if(!equalCanonical(current,b.old))throw Error('A book changed on another device. Review and retry.');const ref=sdk.doc(refs.books,b.id);if(b.next)tx.set(ref,b.next);else tx.delete(ref)})});done+=group.length;bulkProgress(done,total)}
 await sdk.runTransaction(store,async tx=>{const snap=await tx.get(refs.settings),current={...defaults(),...(snap.exists()?snap.data():{})};if(!equalCanonical(current,fresh.settings))throw Error('Settings changed on another device; retry the restore.');const next={...current,...restored};if(!restored.theme)delete next.theme;if(!restored.customTheme)delete next.customTheme;tx.set(refs.settings,next)});
 if(cloudUser?.uid===owner){adopt(await pullCloud());scheduleCatalogIndex(owner);render();status('Cloud synced');toast('Backup restored: '+data.books.length+' books')}
 }catch(e){if(cloudUser?.uid===owner){try{adopt(await pullCloud());render()}catch{}status('Restore interrupted — review and retry')}throw Error('Restore stopped after '+done+' of '+total+' changes. Re-select the original backup to retry, or restore the pre-operation recovery backup. '+e.message)}
 finally{cloudBusy=false;$('#bulkProgress')?.remove()}
}

const defaults=()=>({ownershipGoal:1000,goals:{},libraryName:"Trista's Personal Library"});
let pendingAdds=[],offlineSyncOwner=null,offlineCached=false,offlineConflicts=new Map();
let cloudUser=null, cloudBase={books:[],settings:defaults()}, cloudBusy=false, cloudReady=false, legacy=null, cloudStatus='Not signed in', sdk=null, auth=null, store=null, refreshTimer=null;
const clone=x=>JSON.parse(JSON.stringify(x));
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// The account badge reflects the last confirmed result for this owner.
// In-flight activity can update the detailed Home message without reporting an outage.
let syncedOwner=null;
function needsCloudRecovery(){
 return cloudReady&&!!cloudUser&&navigator.onLine!==false&&!offlineConflicts.size&&
  (offlineCached||syncedOwner!==cloudUser.uid)
}
function status(s,{working=false}={}){
 if(s===undefined)return paintCloudStatus();
 cloudStatus=s;
 if(!cloudReady||!cloudUser||offlineCached||navigator.onLine===false||offlineConflicts.size){
  syncedOwner=null;
 }else if(!working){
  syncedOwner=s==='Cloud synced'&&!pendingAdds.length?cloudUser.uid:null;
 }
 paintCloudStatus();
}
function paintCloudStatus(){
 const el=$('#cloudStatus');
 if(el?.classList?.contains('connection-status')){
  const synced=!!syncedOwner&&syncedOwner===cloudUser?.uid&&cloudReady&&navigator.onLine!==false;
  el.textContent=synced?'Synced':'Disconnected';
  el.classList.remove('status-neutral','status-positive','status-negative');
  el.classList.add(synced?'status-positive':'status-negative');
 }else if(el){
  el.textContent=cloudStatus;
  if(el.classList?.contains('sync-footer'))el.hidden=cloudStatus==='Cloud synced'||!cloudStatus;
 }
 if(cloudReady)updateOfflineReview();
}
function cloudRefs(owner=cloudUser.uid){
 if(globalThis.Capacitor?.isNativePlatform?.()&&!activeMobilePremium(owner))throw Error('Cloud sync requires active Premium.');
 const root=['users',owner];return {books:sdk.collection(store,...root,'books'),settings:sdk.doc(store,...root,'preferences','library')}}
// Only visit book fields. Leave user-authored notes and settings alone.
function stripRetiredBookFields(key,state){
 if(!state||typeof key!=='string')return false;
 let changed=false;
 const clean=book=>{
  if(!book||typeof book!=='object')return;
  for(const field of ['priority','condition'])if(Object.hasOwn(book,field)){
   delete book[field];changed=true;
  }
 };
 const cleanRows=rows=>{if(Array.isArray(rows))rows.forEach(clean)};
 if(key==='library'||key.startsWith('free-library-v1:')||key.startsWith('retained-v1:')){
  cleanRows(state.books);cleanRows(state.staged?.books);
  if(Array.isArray(state.localChanges))state.localChanges=state.localChanges.filter(change=>{
   if(!Array.isArray(change?.keys))return true;
   const remaining=change.keys.filter(field=>field!=='priority'&&field!=='condition');
   if(remaining.length===change.keys.length)return true;
   change.keys=remaining;changed=true;
   return change.created||change.keys.length;
  });
 }else if(key.startsWith('offline-v1:')){
  cleanRows(state.snapshot?.books);cleanRows(state.pending);
  for(const [id,draft] of Object.entries(state.draftsV122||{})){
   clean(draft?.base);
   if(draft?.changes&&('priority' in draft.changes||'condition' in draft.changes)){
    clean(draft.changes);
    if(!Object.keys(draft.changes).length)delete state.draftsV122[id];
   }
  }
 }else if(key.startsWith('shared-library-cache-v1:')&&Array.isArray(state)){
  for(const entry of state)cleanRows(entry?.[1]?.rows);
 }
 return changed;
}
// Ignore retired fields on both sides of optimistic concurrency checks.
// A normal full-document save drops them without a library-wide rewrite.
function snapshotBook(doc,id=doc.id){
 const book={...doc.data(),id};
 delete book.priority;delete book.condition;
 return book;
}
// The cache and outbox are private to the authenticated Firebase UID. Never use
// another account's snapshot, or the old unowned legacy library, as a fallback.
function offlineRecord(owner,mutate){
 return deviceRecord('offline-v1:'+owner,mutate,()=>({snapshot:null,pending:[]}));
}
function deviceRecord(key,mutate,empty=()=>null){
 return new Promise((resolve,reject)=>{
  const t=db.transaction('state',mutate?'readwrite':'readonly'),os=t.objectStore('state');
  let result;const r=os.get(key);
  r.onsuccess=()=>{try{result=r.result??empty();if(mutate){result=mutate(result);os.put(result,key)}}catch(e){reject(e);try{t.abort()}catch{}}};
  t.oncomplete=()=>resolve(result);t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error||Error('Device storage transaction cancelled'));
 });
}
// A Free library and its scan receipts are separate from the Premium cache
// and upload queue. No local Free action can enqueue a Firestore book write.
const freeMobileLimits=Object.freeze({
 books:20,savedIsbnScans:5,customCollections:1,virtualBookshelves:1,activeAnnualGoals:1,suggestedHealthFixes:1
});
const freeStarterThemes=['Classic','Lavender'];
const freeShelfMessage='Free includes one virtual bookshelf. You can rename it or move a book to it.';
const freeCollectionMessage='Free includes one custom collection. You can change its name or which books it contains.';
const premiumBookKeys=[
 'signaturePhoto','signatureType','signedBy','signedDate','signingEvent','signatureNotes',
 'insuranceDocuments','valuationHistory','retailValue','retailSource','retailDate','marketValue',
 'replacementValue','replacementQuote','valuationSource','valuationDate','valuationNotes',
 'boxedSet','matchingLinks','lendable'
];
const premiumPreferenceKeys=['seriesSets','homeTiles','homeRows','hideRecommendations','showHomeTiles','showHomeSliders','bookSliderDisplay','customTheme','ownershipGoal',
 'physicalGoalEnabled','readingChallengeEnabled','physicalGoalWidth','readingGoalWidth','showReadingStreak','trackReadingLog','homeSummaryOrder','homeLayout','metadataDismissals'];
function freeBookView(original){
 const book={...original};
 for(const key of premiumBookKeys)delete book[key];
 return book;
}
function keepPremiumBookFields(book,prior){
 for(const key of premiumBookKeys){
  if(prior&&Object.hasOwn(prior,key))book[key]=prior[key];
  else delete book[key];
 }
}
function freeShelfNames(state){
 // The editor can assign a shelf without ever opening Manage Shelves.
 return new Set([...(state.settings.virtualShelves||[]),...(state.settings.virtualShelfLayouts||[]).map(x=>x.name),
  ...state.books.map(b=>b.shelf)].filter(Boolean));
}
function checkFreeOrganization(before,next){
 const old=before.settings,prefs=next.settings;
 const collections=prefs.customCollections||[];
 if(!Array.isArray(collections)||collections.length>freeMobileLimits.customCollections&&
    !equalCanonical(collections,old.customCollections))throw Error(freeCollectionMessage);
 const shelves=freeShelfNames(next),prior=freeShelfNames(before);
 const after=new Map(next.books.map(b=>[b.id,b]));
 if(shelves.size>freeMobileLimits.virtualBookshelves){
  // A cached monthly library can have other previous locations. They may
  // survive an unrelated edit, but cannot be used as additional destinations.
  const active=[...prior][0],destination=[...shelves][0];
  const original=new Map(before.books.map(b=>[b.id,b.shelf]));
  const renamed=active!==destination&&!shelves.has(active)&&!prior.has(destination);
  if(prior.size<=freeMobileLimits.virtualBookshelves||
     [...shelves].some(name=>!prior.has(name)&&!(renamed&&name===destination))||
     active!==destination&&!renamed||
     next.books.some(b=>b.shelf&&b.shelf!==destination&&b.shelf!==original.get(b.id)))throw Error(freeShelfMessage);
 }
 const moved=before.books.filter(b=>after.has(b.id)&&(b.shelf||'')!==(after.get(b.id).shelf||''));
 if(moved.length>1){
  // Renaming one shelf rewrites its name on every assigned book. Never
  // mistake a bulk assignment to or from Unassigned for a rename.
  const from=moved[0].shelf,to=after.get(moved[0].id).shelf;
  const rename=from&&to&&!shelves.has(from)&&!prior.has(to)&&moved.every(b=>b.shelf===from&&after.get(b.id).shelf===to);
  if(!rename)throw Error('Moving multiple books at once requires Premium.');
 }
 // Past years are preserved, including across New Year. Only the current
 // calendar year's target can be changed from Free.
 const current=String(new Date().getFullYear());
 for(const year of new Set([...Object.keys(old.goals||{}),...Object.keys(prefs.goals||{})])){
  const value=prefs.goals?.[year];
  if(old.goals?.[year]===value)continue;
  if(year!==current||value!==undefined&&(!Number.isInteger(value)||value<1||value>10000))
   throw Error('Free includes one annual reading goal for the current year.');
 }
}
function checkFreeChanges(before,next){
 checkFreeBooks(next.books);
 checkFreeOrganization(before,next);
 const prefs=next.settings;
 if(prefs.theme!==before.settings.theme&&!freeStarterThemes.includes(prefs.theme))throw Error('Choose a starter theme.');
 for(const key of premiumPreferenceKeys)if(!equalCanonical(prefs[key],before.settings[key]))throw Error('This setting requires Premium.');
 const existing=new Map(before.books.map(b=>[b.id,b]));
 for(const book of next.books){
  const old=existing.get(book.id);
  for(const key of premiumBookKeys)if(!equalCanonical(old?.[key],book[key]))throw Error('This book feature requires Premium.');
  const readings=book.readings||[],prior=old?.readings||[];
  if(equalCanonical(readings,prior))continue;
  if(!Array.isArray(readings)||!Array.isArray(prior))throw Error('Invalid reading dates.');
  const last=readings.at(-1),previous=prior.at(-1);
  if(!last&&previous&&Object.keys(previous).some(k=>!['started','finished'].includes(k))||
    readings.length>Math.max(1,prior.length)||
    !equalCanonical(readings.slice(0,-1),prior.slice(0,-1))||prior.length>1&&readings.length!==prior.length||
    last&&(!equalCanonical({...last,started:'',finished:''},{...(previous||{}),started:'',finished:''})||
     [last.started,last.finished].some(v=>v&&(!/^\d{4}-\d{2}-\d{2}$/.test(v)||v>today()))||
     last.started&&last.finished&&last.started>last.finished))throw Error('Reading session history requires Premium.');
 }
}
function freeHealthSummary(card,groups){
 // Use the same applicability and completion tests as the full field review.
 const rows=owned();
 let total=0,complete=0,fix;
 for(const [,fields] of groups)for(const field of fields){
  if(field.optional)continue;
  for(const book of rows){
   if(!field.ap(book))continue;
   total++;
   if(field.test(book))complete++;
   else if(!fix)fix={book,label:field.l};
  }
 }
 card.innerHTML='<h3>Collection Health</h3><div class="audit-summary"><strong>'+rows.length+' owned books</strong><span>'+
  (total?healthPercent(complete,total)+'% core details complete':'No owned books to review')+'</span></div>'+
  (total?bar(healthPercent(complete,total),100):'')+
  (fix?'<div data-free-fix><h4>Suggested Fix</h4><p>'+esc(fix.book.title||'Untitled')+' · '+esc(fix.label)+' missing or incomplete</p><button type="button">Edit Book</button></div>':'')+
  '<h4>Collection Counts</h4><div class="stat-lines">'+[['All Records',books.length],['Owned',rows.length],
  ['To Be Read',books.filter(b=>b.tbr).length],['Wishlist',books.filter(b=>b.wishlist).length],
  ['Finished',books.filter(b=>b.status==='Finished').length]].map(([label,n])=>'<div><span>'+label+'</span><strong>'+n+'</strong></div>').join('')+'</div>';
 if(fix)card.querySelector('[data-free-fix] button').onclick=()=>editBook(fix.book.id,{},true);
}
function freeGoals(selected){
 const year=new Date().getFullYear(),count=completions(year).length,target=goal(year);
 $('#app').innerHTML='<h2 class="ttc-compact-page-heading">My Goals</h2><section class="card goal-card">'+
  '<h3>'+year+' Annual Reading Challenge</h3><div class="stat">'+count+(target?' / '+target:' completed')+'</div>'+
  (target?bar(count,target,'goal')+goalStats(count,target):'')+
  '<label for="freeAnnualGoal">Books To Read</label><form id="annualForm" class="row"><input id="freeAnnualGoal" type="number" min="1" max="10000" required placeholder="Enter target" value="'+(target||'')+'"><button data-confirm-action>Save</button></form></section>';
 freeYearHistory(selected);const form=$('#annualForm');bindGoalDirtyState(form,target);
 form.onsubmit=async event=>{
  event.preventDefault();
  if(cloudBusy)return;
  if(new Date().getFullYear()!==year){render();return}
  const old=settings.goals;
  settings.goals={...old,[year]:Number(form.querySelector('input').value)};
  if(await commit())toast('Reading goal updated','success');else settings.goals=old;
 };
}
const freeBookLimitMessage='Your Free library holds 20 books. You can still edit existing books. Remove a book to add another.';
const freeScanLimitMessage='All 5 free scans have been used. You can still type an ISBN or edit existing books.';
// Expired subscriptions have a separate, owner-scoped local copy. It never
// replaces either the original Free library or the Premium sync cache/outbox.
// Remember fields actually changed after monthly expiry. The local view omits
// Premium data, so replacing a cloud document with that view would lose it.
function recordLocalChanges(state,next){
 const previous=new Map(state.books.map(b=>[b.id,b]));
 const changes=new Map((state.localChanges||[]).map(x=>[x.id,x]));
 const empty=v=>v===undefined||v===null||v===''||v===false||v===0||Array.isArray(v)&&!v.length;
 return next.books.flatMap(book=>{
  const before=previous.get(book.id),prior=changes.get(book.id);
  if(!before||prior?.created)return [{id:book.id,created:true}];
  const keys=new Set(prior?.keys||[]);keys.delete('priority');keys.delete('condition');
  for(const key of transferFields){
   const a=before[key],b=book[key];
   if(!equalCanonical(a,b)&&!(empty(a)&&empty(b))&&!(key==='status'&&!a&&b==='Not started'))keys.add(key);
  }
  return keys.size?[{id:book.id,keys:[...keys]}]:[];
 });
}
const transferFields=[
 'title','author','isbn','noISBN','format','owned','wishlist','tbr','bookClub','borrowed',
 'borrowedSource','returnDueDate','returnDueZone','genre','genres','publisher','published',
 'pages','series','volume','edition','language','acquired','signed','firstEdition',
 'arc','cover','coverX','coverY','coverZoom','catalogCoverFrame','shelf','price',
 'currentPage','status','rating','readings','quotes','notes','digitalPlatform','asin','asinEdition','narrator','durationMinutes','listeningMinutes','listeningPercent'
];
function transferBook(local,remote,keys){
 const next=remote?clone(remote):{id:local.id,added:local.added||new Date().toISOString()};
 for(const key of transferFields){
  if(remote&&!keys.includes(key))continue;
  if(key==='readings'){
   const dates=local.readings?.at(-1),history=remote?.readings||[];
   if(dates||history.length)next.readings=[...history.slice(0,-1),{...history.at(-1),started:dates?.started||'',finished:dates?.finished||''}];
   else next.readings=[];
  }else if(Object.hasOwn(local,key))next[key]=local[key];
  else if(remote)delete next[key];
 }
 return applyOwnership(formatSpecificBook(next),remote);
}
function transferChoices(record,archive,remote){
 const byId=new Map(remote.map(book=>[book.id,book]));
 const edits=new Map((record.localChanges||[]).map(row=>[row.id,row]));
 return record.books.flatMap(book=>{
  const old=byId.get(book.id),edit=edits.get(book.id);
  if(archive&&!edit)return [];
  if(old){
   // An existing ID on an initial upgrade or a retried insert always wins.
   if(!archive||!edit.keys)return [];
   const next=transferBook(book,old,edit.keys);
   if(equalCanonical(old,next))return [];
   return [{next,old,selected:false,label:'Update cloud copy of “'+old.title+'” · '+edit.keys.join(', ')}];
  }
  const match=remote.find(row=>possibleBookDuplicate(row,book));
  return [{next:transferBook(book),old:null,selected:!match&&!edit?.keys,
   label:match?'Add separate copy · Possible match with “'+match.title+'”':edit?.keys?'Add missing cloud copy':'Add to cloud library'}];
 });
}
function transferPreferences(prefs,local,ids){
 const next=clone(prefs);
 if(!next.recommendationLanguage&&local.recommendationLanguage)next.recommendationLanguage=preferredBookLanguage(local);
 // Preserve existing names, collection membership and annual targets.
 for(const c of collectionState(local)){
  const all=next.customCollections||[];
  if(all.length<250&&!all.some(row=>row.id===c.id||row.name.toLowerCase()===c.name.toLowerCase()))
   next.customCollections=[...all,{id:c.id,name:c.name,bookIds:c.bookIds.filter(id=>ids.has(id))}];
 }
 for(const name of local.virtualShelves||[]){
  const names=next.virtualShelves||[];
  if(names.length<250&&!names.includes(name))next.virtualShelves=[...names,name];
 }
 for(const [year,target] of Object.entries(local.goals||{})){
  if(/^\d{4}$/.test(year)&&Number.isInteger(target)&&target>0&&!Object.hasOwn(next.goals||{},year))
   next.goals={...next.goals,[year]:target};
 }
 return next;
}
function requireTransfer(session){
 requireMobileOwner(session.owner);
 if(mobileAccess!==session||!session.transfer||!cloudReady||!activeMobilePremium(session.owner))
  throw Error('Refresh your Premium access before transferring books.');
 if(navigator.onLine===false||pendingAdds.length||offlineSyncOwner)
  throw Error('Connect and finish syncing pending books before reviewing your Free library.');
}
async function applyFreeTransfer(session,selection,record,reviewedIds,includeSettings,progress){
 requireTransfer(session);
 const owner=session.owner,refs=cloudRefs(owner);
 const current=await freeRecord(owner,undefined,session.transfer.archive);
 if(current?.revision!==record.revision)throw Error('Your Free library changed. Review it again.');
 for(const [index,{next,old}] of selection.entries()){
  if(new TextEncoder().encode(JSON.stringify(next)).length>900000)throw Error('This book exceeds the cloud size limit. The local copy is safe.');
  requireTransfer(session);
  progress(index+1,selection.length);
  await sdk.runTransaction(store,async tx=>{
   requireTransfer(session);
   const ref=sdk.doc(refs.books,next.id),snap=await tx.get(ref);
   requireTransfer(session);
   const remote=snap.exists()?snapshotBook(snap):null;
   if(equalCanonical(remote,next))return;
   if(!equalCanonical(remote,old))throw Error('A cloud copy changed. Review the current versions before continuing.');
   if(!old)tx.set(ref,next);
   else{
    const patch={};
    for(const k of transferFields)if(!equalCanonical(old[k],next[k]))
     patch[k]=Object.hasOwn(next,k)?next[k]:sdk.deleteField();
    tx.update(ref,patch);
   }
  });
 }
 if(includeSettings){
  const ids=new Set([...reviewedIds,...selection.map(x=>x.next.id)]);
  await sdk.runTransaction(store,async tx=>{
   const snapshot=await tx.get(refs.settings);
   requireTransfer(session);
   const prefs=snapshot.exists()?snapshot.data():{};
   const next=transferPreferences(prefs,record.settings,ids);
   const patch=Object.fromEntries(['customCollections','virtualShelves','goals'].filter(k=>!equalCanonical(prefs[k],next[k])).map(k=>[k,next[k]]));
   if(Object.keys(patch).length)tx.set(refs.settings,patch,{merge:true});
  });
 }
 requireTransfer(session);
 const data=await pullCloud();
 requireTransfer(session);
 await deviceRecord('mobile-mode-v1:'+owner,state=>{
  requireTransfer(session);
  if(state.mode!=='premium'||!equalCanonical(state.transfer,session.transfer))throw Error('Your plan changed. Reopen your library.');
  delete state.transfer;return state;
 });
 requireTransfer(session);
 delete session.transfer;
 adopt(data);
}
function showFreeTransfer(){
 const existing=$('#app .free-transfer');
 if(!globalThis.Capacitor?.isNativePlatform?.()||!mobileAccess?.transfer||!activeMobilePremium(cloudUser?.uid)||!cloudReady||
    tab!=='home'&&!(tab==='more'&&moreTab==='account')){existing?.remove();return}
 if(existing)return;
 const offer=document.createElement('section');
 offer.className='card free-transfer';
 offer.innerHTML='<strong>Free Library On This Device</strong><button id="reviewFreeTransfer" class="secondary">Review Books</button>';
 if(tab==='home')$('#app').prepend(offer);
 else $('#cloudLogout')?.closest('.card')?.append(offer);
 offer.querySelector('button').onclick=reviewFreeTransfer;
}
async function reviewFreeTransfer(){
 if(cloudBusy||modal.open)return;
 const session=mobileAccess;
 let record,rows,reviewedIds;
 try{
  requireTransfer(session);
  record=await freeRecord(session.owner,undefined,session.transfer.archive);
  requireTransfer(session);
  if(!record||record.revision!==session.transfer.revision)throw Error('Reopen your library to review the latest changes.');
  checkFreeBooks(record.books);
  const fresh=await pullCloud();
  requireTransfer(session);
  if(modal.open)return;
  reviewedIds=fresh.books.map(b=>b.id);
  rows=transferChoices(record,session.transfer.archive,fresh.books);
 }catch(error){return alert(error.message)}
 const d=orgShell('Review Free Library','<p>Choose which books to copy to Premium. Your originals stay on this device. Existing cloud books are never deleted.</p>'+
  '<div data-transfer-items></div><label class="check"><input type="checkbox" data-transfer-prefs checked> Copy new collections, shelf names and reading goals</label>'+
  '<p role="status" data-transfer-progress></p>');
 const apply=document.createElement('button');apply.type='button';apply.dataset.confirmAction='';apply.textContent='Apply';
 const close=d.querySelector('.org-shell-heading button');close.before(apply);
 const list=d.querySelector('[data-transfer-items]');
 list.innerHTML=rows.map(({next,label,selected},i)=>'<label class="check"><input type="checkbox" data-transfer-book="'+i+'" '+(selected?'checked':'')+'><span>'+esc(next.title||'Untitled')+'<small>'+esc(label)+'</small></span></label>').join('')||'<p>All matching books are already in Premium.</p>';
 const message=d.querySelector('[data-transfer-progress]');
 apply.onclick=async()=>{
  if(cloudBusy||!apply.isConnected)return;
  const selection=rows.filter((_,i)=>list.querySelector('[data-transfer-book="'+i+'"]').checked);
  const prefs=d.querySelector('[data-transfer-prefs]').checked;
  if(!confirm('Apply '+selection.length+' selected book changes'+(prefs?' and add new library settings':'')+'? Unselected books will stay on this device.'))return;
  cloudBusy=true;d.oncancel=e=>e.preventDefault();
  d.querySelectorAll('button,input').forEach(el=>el.disabled=true);
  try{
   await applyFreeTransfer(session,selection,record,reviewedIds,prefs,(n,total)=>{message.textContent='Saving '+n+' of '+total+'…'});
   if(mobileAccess===session){closeModal();render();toast('Premium library updated','success')}
  }catch(error){
   if(mobileAccess===session&&apply.isConnected){
    message.textContent=error.message+' Your local books are safe. Close and review again to continue.';
    close.disabled=false;d.oncancel=null;
   }
  }finally{if(mobileAccess===session)cloudBusy=false}
 };
}

// Store callbacks are references only. All account access still comes from
// getSubscriptionAccess on the signed-in reader's next library open.
// This tester build cannot start a purchase, even if store sales are enabled later.
const storePurchasesEnabled=false;
const billingNames={monthly:'Monthly Premium',annual:'Annual Premium',lifetime:'Lifetime Premium'};
let billingBusy=false,billingListener=false,billingRecoveredFor='';
function billingBridge(){
 if(!storePurchasesEnabled)return null;
 if(!globalThis.Capacitor?.isNativePlatform?.())return null;
 return globalThis.Capacitor.Plugins?.TTCBilling||null;
}
function billingGraceNotice(store,until){
 if(!['app-store','google-play'].includes(store)||!Number.isSafeInteger(until)||until<=Date.now()||until>8640000000000000)return null;
 const box=document.createElement('aside'),title=document.createElement('strong'),text=document.createElement('span');
 box.className='billing-grace';box.setAttribute('role','status');
 title.textContent='Payment Needed';
 // Play moves its reported cutoff during retries. Only Apple gives a final grace deadline.
 const where=store==='app-store'?'the App Store before '+new Date(until).toLocaleString(undefined,{
  month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'
 }):'Google Play';
 text.textContent='Your renewal payment failed. Update your payment method in '+where+' to keep Premium active.';
 box.append(title,text);return box;
}
function showBillingGrace(){
 const app=$('#app'),native=globalThis.Capacitor?.isNativePlatform?.();
 if(!app)return;
 const badge=app.querySelector('#testerPlan');
 if(badge)updateAccountBadge(badge);
 const previous=app.querySelector('[data-billing-grace]');
 const access=native?mobileAccess:webSubscriptionAccess;
 const account=tab==='more'&&moreTab==='account'?app.querySelector('#cloudEmail'):null;
 if(!access?.graceStore||access.owner!==cloudUser?.uid||access.owner!==auth?.currentUser?.uid||
    native&&access.mode!=='premium'||tab!=='home'&&!account){previous?.remove();return}
 const key=[access.graceStore,access.paidThroughMs,tab].join('|');
 if(previous?.dataset.billingGrace===key&&previous._owner===access.owner&&access.paidThroughMs>Date.now())return;
 previous?.remove();
 const box=billingGraceNotice(access.graceStore,access.paidThroughMs);
 if(!box)return;
 box.dataset.billingGrace=key;box._owner=access.owner;
 if(account){account.after(box);return}
 if(billingBridge()){
  const manage=document.createElement('button');
  manage.type='button';manage.className='secondary';manage.textContent='Manage Premium';
  manage.onclick=()=>{if(cloudUser?.uid===access.owner)void openPremiumPlans()};
  box.append(manage);
 }
 app.prepend(box);
}
function updateAccountBadge(badge){
 const owner=cloudUser?.uid,native=globalThis.Capacitor?.isNativePlatform?.();
 const access=native?mobileAccess:webSubscriptionAccess;
 let plan='';
 if(owner&&auth?.currentUser?.uid===owner&&access?.owner===owner){
  if(native&&(access.mode==='free'||access.mode==='annual-read-only'))plan='free';
  else if(native?activeMobilePremium(owner):webSubscriptionIsCurrent(owner)){
   // The verified plan identifies the billing period, even during grace.
   // Older offline snapshots may have no period. Never guess from dates.
   if(access.betaTester===true)plan='lifetime';
   else if(Object.hasOwn(billingNames,access.plan))plan=access.plan;
  }else if(native&&access.mode==='premium')plan='free';
 }
 badge.hidden=!owner||auth?.currentUser?.uid!==owner;
 badge.dataset.accountPlan=plan;
 badge.textContent=plan==='free'?'Free':plan?billingNames[plan]:'Plan unavailable';
}
function addBillingButton(panel){
 if(!cloudUser?.uid)return;
 const badge=document.createElement('span');
 badge.id='testerPlan';
 badge.setAttribute('role','status');
 updateAccountBadge(badge);
 const title=panel.querySelector('h3');
 if(title){
  const label=document.createElement('span');
  label.append(...title.childNodes);
  title.classList.add('split-heading');
  title.append(label,badge);
 }else panel.append(badge);
 if(!storePurchasesEnabled)return;
 if(!billingBridge())return;
 const button=document.createElement('button');
 button.type='button';button.id='premiumPlans';button.className='secondary';
 button.textContent=activeMobilePremium(cloudUser.uid)?'Manage Premium':billingRecoveredFor===cloudUser.uid?'Open Premium':'View Premium Plans';
 button.onclick=openPremiumPlans;
 panel.append(button);
}
async function verifyMobilePurchases(owner,store,result){
 requireMobileOwner(owner);
 if(result?.cancelled)return 'cancelled';
 if(!result?.receipts?.length)return result?.pending?'pending':'empty';
 let active=false,sandbox=false,failed=false;
 for(const item of result.receipts){
  requireMobileOwner(owner);
  try{
   const {store:provider,productId,token}=item;
   const reply=await mobileSubscriptionCall(owner,'verifyStorePurchase',{store:provider,productId,token});
   if(reply?.verified!==true)throw Error('Unverified purchase.');
   if(provider==='app-store')await store.finish({token});
   requireMobileOwner(owner);
   if(reply.sandbox===true)sandbox=true;
   else if(reply.active===true)active=true;
  }catch{failed=true}
 }
 requireMobileOwner(owner);
 if(active)return 'active';
 if(failed)throw Error('Verification unavailable.');
 return sandbox?'sandbox':'inactive';
}
function watchMobilePurchases(owner){
 const store=billingBridge();
 if(!store)return;
 if(!billingListener){
  billingListener=true;
  const recover=()=>{if(!document.hidden&&cloudUser?.uid)void recoverMobilePurchases(cloudUser.uid)};
  document.addEventListener('visibilitychange',recover);
  window.addEventListener('online',recover);
  if(store.addListener)Promise.resolve(store.addListener('purchaseUpdated',recover)).catch(()=>{});
 }
 void recoverMobilePurchases(owner);
}
async function recoverMobilePurchases(owner){
 const store=billingBridge();
 if(!store||billingBusy||navigator.onLine===false)return;
 billingBusy=true;
 try{
  requireMobileOwner(owner);
  const result=await offlineDeadline(store.restore({interactive:false}),20000);
  if(await verifyMobilePurchases(owner,store,result)==='active'&&!activeMobilePremium(owner)){
   // A payment may finish while the editor is open. Never force a reload.
   billingRecoveredFor=owner;
   const button=$('#premiumPlans');
   if(button)button.textContent='Open Premium';
  }
 }catch{/* An unfinished order stays available for the next restore. */}
 finally{billingBusy=false}
}
async function openPremiumPlans(){
 const owner=cloudUser?.uid,store=billingBridge();
 if(!store||!owner)return;
 const platform=isIOSNative()?'app-store':'google-play';
 const storeName=platform==='app-store'?'App Store':'Google Play';
 const dialog=orgShell('Premium','<section class="billing-plans">'+
  '<p data-plan-summary></p><p data-plan-status role="status">Checking your plan…</p>'+
  '<div data-plan-list></div><div data-plan-actions></div></section>');
 const area=dialog.querySelector('.billing-plans'),summary=area.querySelector('[data-plan-summary]'),
  status=area.querySelector('[data-plan-status]'),list=area.querySelector('[data-plan-list]'),
  actions=area.querySelector('[data-plan-actions]');
 const current=()=>dialog.open&&area.isConnected&&cloudUser?.uid===owner&&auth.currentUser?.uid===owner;
 function button(container,label,handler,affirm=false){
  const b=document.createElement('button');b.type='button';b.textContent=label;
  if(affirm)b.setAttribute('data-confirm-action','');else b.className='secondary';
  b.onclick=handler;container.append(b);return b;
 }
 function refreshPlan(){
  list.replaceChildren();actions.replaceChildren();
  status.textContent='Premium is active. Reopen your library to load your plan and review any books saved on this device.';
  button(actions,'Open Premium',()=>{if(current()&&!cloudBusy)location.reload()}).id='openPremium';
 }
 function message(text){if(current())status.textContent=text}
 async function process(start){
  if(!current())return;
  if(billingBusy){message('Finishing a store check. Try again in a moment.');return}
  billingBusy=true;
  const controls=[...area.querySelectorAll('button')];
  controls.forEach(b=>b.disabled=true);
  try{
   message('Checking with '+storeName+'…');
   const result=await start();
   requireMobileOwner(owner);
   message('Verifying your purchase…');
   const state=await verifyMobilePurchases(owner,store,result);
   if(state==='active'){
    billingRecoveredFor=owner;
    if(activeMobilePremium(owner)&&mobileAccess.graceStore){
     await updatePremiumDeadline(mobileAccess);
     if(current())message(mobileAccess?.graceStore?'Your store still reports a payment issue.':
       activeMobilePremium(owner)?'Premium is active.':'Reopen your library to check your plan.');
    }else if(current())refreshPlan();
    return;
   }
   message(({cancelled:'Purchase canceled.',pending:'Payment is pending. Premium will be available after the store confirms payment.',
    empty:'No purchases were found for this store account.',inactive:'This purchase is no longer active.',
    sandbox:'Test purchase verified. Your live library and plan are unchanged.'})[state]);
  }catch{
   message('Unable to confirm your purchase. Check your TTC and store accounts, then use Restore Purchases before buying again.');
  }finally{
   billingBusy=false;
   controls.forEach(b=>b.disabled=false);
  }
 }
 try{
  const options=await mobileSubscriptionCall(owner,'getBillingOptions',{});
  if(!current())return;
  const plan=billingNames[options?.plan];
  const beta=options?.store==='ttc-beta';
  summary.textContent=plan?(beta?'Lifetime Premium · Beta Tester':plan):
   'Premium includes unlimited books and ISBN scans, cloud sync, web access, sharing and lending.';
  status.textContent='';
  const notice=plan&&options.plan!=='lifetime'&&options.store===options.recurringStore?
   billingGraceNotice(options.store,options.graceUntilMs):null;
  if(notice)summary.after(notice);
  if(plan&&!activeMobilePremium(owner)&&!notice){refreshPlan();return}
  if(options.recurringStore){
   if(options.recurringStore===platform){
    button(actions,'Manage Subscription',async()=>{
     if(!current())return;
     try{await store.manage()}catch{message('Open '+storeName+' to manage your subscription.')}
    }).id='manageSubscription';
   }else{
    status.textContent='Manage your subscription in '+(options.recurringStore==='app-store'?'the App Store':'Google Play')+' on the device where you purchased it.';
   }
   if(options.plan==='lifetime')summary.textContent+=' · Check your existing subscription to avoid another renewal.';
  }
  if(notice&&!activeMobilePremium(owner)){
   button(actions,'Open Premium',()=>{if(current()&&!cloudBusy)location.reload()}).id='openPremium';
  }
  if(!options.enabled){
   if(!plan)message('Purchases are currently unavailable. Your library is unchanged.');
   return;
  }
  button(actions,'Restore Purchases',()=>process(()=>store.restore({interactive:true}))).id='restorePurchases';
  if(plan)return;
  const testNotice=platform==='google-play'?
   'Use a Google Play license tester account. Choose a test card. If you see a real payment method, cancel the purchase.':
   'Use TestFlight or an Apple sandbox account. Cancel if the purchase sheet does not indicate a test purchase.';
  if(options.sandbox)message('Store testing only. '+testNotice);
  if(!Object.keys(options.products||{}).length){message('New purchases are currently unavailable.');return}
  const {prices}=await offlineDeadline(store.products(),20000);
  if(!current())return;
  for(const [id,key] of Object.entries(options.products||{})){
   const price=prices?.[id];
   if(!Object.hasOwn(billingNames,key)||typeof price!=='string'||!price.trim())continue;
   const period={monthly:' / Month',annual:' / Year',lifetime:' Once'}[key];
   const choose=button(list,billingNames[key]+' · '+price+period,()=>process(async()=>{
    const latest=await mobileSubscriptionCall(owner,'getBillingOptions',{});
    if(!current())return {cancelled:true};
    if(!latest.enabled||latest.accountToken!==options.accountToken||latest.products?.[id]!==key||
       latest.sandbox!==options.sandbox||latest.plan)throw Error('Plan changed.');
    if(latest.sandbox&&!confirm(testNotice+' Continue to '+storeName+'?'))return {cancelled:true};
    requireMobileOwner(owner);
    return store.purchase({productId:id,accountToken:latest.accountToken,price});
   }),true);
   const label=document.createElement('span'),cost=document.createElement('span');
   label.textContent=billingNames[key];cost.textContent=price+period;
   choose.replaceChildren(label,cost);
   choose.dataset.plan=key;
  }
  if(!list.children.length){message('Plans are currently unavailable in '+storeName+'.');return}
  const note=document.createElement('small');
  note.textContent='Monthly and Annual renew automatically until canceled in '+storeName+
    '. Lifetime is a one-time purchase. Use the same TTC account on each device.';
  list.append(note);
  const expiry=document.createElement('small');
  expiry.textContent='After Monthly ends, you can edit up to 20 books. After Annual ends, your full library is read-only. Both include full CSV export.';
  list.append(expiry);
  const links=document.createElement('small');
  for(const [label,url] of [['Privacy Policy',options.privacyUrl],['Terms Of Use',options.termsUrl]]){
   if(!url||!/^https:\/\/(?:www\.)?thethousandthchapter\.com\//.test(url))continue;
   const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener noreferrer';
   link.textContent=label;links.append(link);
  }
  if(links.children.length)list.append(links);
 }catch{
  message('Unable to load store details. Connect to the internet and try again.');
  if(current())button(actions,'Try Again',openPremiumPlans);
 }
}

function readOnlyArchive(){
 return mobileAccess?.mode==='annual-read-only'&&mobileAccess.owner===cloudUser?.uid;
}
function validArchive(archive){
 return ['monthly','annual'].includes(archive?.plan)&&Number.isSafeInteger(archive.endedAtMs)&&archive.endedAtMs>0;
}
function sameArchive(a,b){
 return !a&&!b||validArchive(a)&&a.plan===b?.plan&&a.endedAtMs===b.endedAtMs;
}
function archiveKey(owner,archive){
 if(!validArchive(archive))throw Error('Invalid archive.');
 return 'retained-v1:'+JSON.stringify([owner,archive.plan,archive.endedAtMs]);
}
async function readArchivePages(owner,archive,purpose,report=()=>{}){
 requireMobileOwner(owner);
 const session=mobileAccess,rows=[],ids=new Set();
 let cursor;
 do{
  const data=await mobileSubscriptionCall(owner,'getExpiredLibraryPage',{...archive,purpose,...(cursor?{cursor}:{})});
  if(session!==mobileAccess||!sameArchive(archive,data)||data.purpose!==purpose||!Array.isArray(data.books))
   throw Error('Your account or plan changed. Reopen the library.');
  for(const book of data.books){
   if(typeof book?.id!=='string'||!book.id||ids.has(book.id))throw Error('Incomplete archive. Please retry.');
   ids.add(book.id);delete book.priority;delete book.condition;rows.push(book);
  }
  if(purpose==='view'&&archive.plan==='monthly'&&rows.length>freeMobileLimits.books)
   throw Error('Unexpected Free library size.');
  cursor=data.next;
  if(cursor!==null&&(typeof cursor!=='string'||!cursor||cursor!==data.books.at(-1)?.id))
   throw Error('Incomplete archive. Please retry.');
  report(rows.length);
 }while(cursor!==null);
 return rows;
}
function archivedLibraryState(rows,name){
 return {books:rows,settings:{...defaults(),libraryName:name||'My Personal Library'}};
}
// The catalog sends only a projected edition, never a library record or
// a client-provided image. Mirror the server allowlist, including audio.
function catalogContribution(book){
 if(!book||book.demo||book.sourceId||book.noISBN||!/^[0-9X\s-]+$/i.test(book.isbn||'')||!validISBN(cleanISBN(book.isbn)))return null;
 const row={isbn:normISBN(book.isbn)};
 const keys=['title','author','genre','format','publisher','published','series','boxedSet','volume','language','edition'];
 const audio=/audio/i.test(book.format||'');
 if(audio)keys.push('narrator');
 for(const k of keys){
  const field=k==='genre'&&Array.isArray(book.genres)&&book.genres.length?book.genres.filter(x=>typeof x==='string').slice(0,12).join(', '):book[k];
  if(typeof field!=='string'&&!(typeof field==='number'&&Number.isFinite(field)))continue;
  const text=String(field).replace(/[\x00-\x1f\x7f]/g,' ').trim().replace(/\s+/g,' ');
  if(!text||/(?:@|https?:\/\/|www\.|data:|(?:\d[ .()-]*){10})/i.test(text))continue;
  row[k]=text.slice(0,k==='title'||k==='author'?400:250);
 }
 const length=audio?'durationMinutes':'pages',n=Number(book[length]);
 if(Number.isSafeInteger(n)&&n>0&&n<=100000)row[length]=n;
 return row.title&&row.author?row:null;
}
// Fingerprints and copy-to-edition links are private device state. A personal
// edit to a linked copy is never a new vote or an edit to a master record.
const catalogRuns=new Map();
function scheduleCatalogIndex(owner){
 if(!owner||!globalThis.crypto?.subtle||!db?.transaction||typeof catalogAction!=='function')return;
 let run=catalogRuns.get(owner);
 if(!run){run={};catalogRuns.set(owner,run)}
 if(run.running){run.again=true;return}
 clearTimeout(run.timer);
 run.timer=setTimeout(async()=>{
  run.running=true;
  try{await indexCatalogEditions(owner)}
  catch{ /* Offline, busy, or previous server. Retry unacknowledged batches on next sync. */ }
  finally{
   catalogRuns.delete(owner);
   if(run.again&&cloudUser?.uid===owner)scheduleCatalogIndex(owner);
  }
 },2500);
}
async function indexCatalogEditions(owner){
 const current=()=>cloudUser?.uid===owner&&auth?.currentUser?.uid===owner&&(cloudReady||freeMobile()||readOnlyArchive());
 if(!current())return;
 const key='catalog-matches-v2:'+owner;
 const saved=await deviceRecord(key)||{};
 if(!current())return;
 const pending=new Set(pendingAdds.map(b=>b.id));
 const rows=cloudBase.books.slice(),keys=new Set(rows.map(localCatalogKey));
 const links=new Map((saved.links||[]).filter(([key])=>keys.has(key)));
 if(catalogLinkState.owner!==owner)Object.assign(catalogLinkState,{reviewer:false,refreshAfter:0});
 Object.assign(catalogLinkState,{owner,links});
 const active=()=>current()&&navigator.onLine!==false;
 if(!active())return;
 // Cache presentation only. Every privileged server action still checks
 // the account and its current role before publishing an edition.
 if(!(Date.now()<catalogLinkState.refreshAfter)){
  const access=await catalogAction('ttcCatalogReview',{action:'access'},owner);
  if(!active())return;
  catalogLinkState.reviewer=access?.trusted===true;
  catalogLinkState.refreshAfter=Date.now()+300000;
 }
 const promoted=catalogLinkState.reviewer&&!saved.trusted;
 const pendingChecks=new Map(promoted?[]:saved.pending||[]);
 const staged=new Map(),recheck=new Map(),encoder=new TextEncoder(),seen=new Set();
 const persist=()=>deviceRecord(key,()=>({trusted:catalogLinkState.reviewer,links:[...links],pending:[...pendingChecks]}));
 async function flush(batch){
  if(!active()||!batch.size)return;
  const group=[...batch.values()];
  const editions=group.map(entry=>entry.record);
  const reply=await catalogAction('ttcCatalogPropose',batch===recheck?{editions,checkOnly:true}:{editions},owner);
  if(!active()||reply?.processed!==group.length||reply.matches?.length!==group.length)throw Error('Catalog batch incomplete');
  for(const [index,entry] of group.entries()){
   if(reply.matches[index]===entry.record.isbn){
    for(const id of entry.copies)links.set(id,entry.record.isbn);
    pendingChecks.delete(entry.hash);
   }else pendingChecks.set(entry.hash,Date.now());
  }
  batch.clear();await persist();
 }
 for(let offset=0;offset<rows.length&&active();offset+=40){
  const candidates=[];
  for(const book of rows.slice(offset,offset+40)){
   if(pending.has(book.id)||book.demo||book.sourceId)continue;
   const copy=localCatalogKey(book);
   const linked=book.matchingLinks?.find?.(l=>l?.source==='catalog'&&validISBN(cleanISBN(l.id||'')));
   if(linked){links.set(copy,normISBN(linked.id));continue}
   if(links.has(copy)||book.excludedCatalogId)continue;
   const record=catalogContribution(book);
   if(record)candidates.push({copy,record});
  }
  await Promise.all(candidates.map(async entry=>{
   const digest=await crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify(entry.record)));
   entry.hash=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  }));
  for(const {hash,record,copy} of candidates){
   if(!active())return;
   seen.add(hash);
   if(Date.now()-(pendingChecks.get(hash)||0)<86400000)continue;
   const batch=pendingChecks.has(hash)?recheck:staged;
   if(!batch.has(hash))batch.set(hash,{hash,record,copies:[]});
   batch.get(hash).copies.push(copy);
   if(batch.size===20)await flush(batch);
  }
  if(offset+40<rows.length)await new Promise(resolve=>setTimeout(resolve,25));
 }
 if(!active())return;
 await flush(staged);await flush(recheck);
 for(const hash of pendingChecks.keys())if(!seen.has(hash))pendingChecks.delete(hash);
 if(active())await persist();
}
function beginAnnualArchive(owner,archive,record){
 requireMobileOwner(owner);
 if(!Array.isArray(record?.books)||!record.settings)throw Error('Connect to download your read-only library.');
 mobileAccess={mode:'annual-read-only',owner,archive,checkedAt:Date.now()};
 stopLibraryWatch();bookFeed=null;stopHomeThumbs();cloudReady=false;pendingAdds=[];rapidActive=false;rapid={added:0,duplicates:0,review:0};offlineCached=false;offlineConflicts.clear();
 adopt(record);tab='library';librarySource='own';libraryFilters={};
 status('Annual Premium ended · Read-only library');render();scheduleCatalogIndex(owner);
}
function renderAnnualArchive(){
 tab='library';applyTheme();library();
 $('#librarySource').disabled=true;
 $('.library-tool-row').remove();
 const banner=document.createElement('div');
 banner.className='card archived-library';banner.setAttribute('role','status');
 banner.innerHTML='<strong>Read-Only Library · '+books.length.toLocaleString()+' Books</strong>'+
  '<p>Annual Premium has ended. You can view and export every book. Renew to add, edit or delete books.</p>';
 addBillingButton(banner);
 $('#libraryToolbar').before(banner);
 $('#nav').innerHTML='<button id="fullArchiveCsv" type="button">Export Full CSV</button>'+
  '<button id="archiveRefresh" type="button">Check Plan</button><button id="cloudLogout" type="button">Sign Out</button>';
 $('#fullArchiveCsv').onclick=event=>exportArchiveCsv(event.currentTarget);
 $('#archiveRefresh').onclick=()=>location.reload();
 $('#cloudLogout').onclick=()=>signOutAccount();
}
function exportArchiveCsv(button){
 const session=mobileAccess,archive=session?.archive,label=button.textContent;
 if(!validArchive(archive)||session.owner!==cloudUser?.uid)return;
 return exportLibraryFile(button,'thousandth-chapter-full-library.csv','text/csv',async()=>{
  if(readOnlyArchive())return libraryCsv(books);
  if(!freeMobile()||archive.plan!=='monthly')throw Error('Reopen your library.');
  if(navigator.onLine===false)throw Error('Connect to include the books retained in your account.');
  button.textContent='Preparing CSV…';
  const retained=await readArchivePages(session.owner,archive,'csv',n=>{button.textContent='Preparing '+n+' Books…'});
  if(mobileAccess!==session)throw Error('Your plan changed.');
  // Prefer current edits, keep all retained copies, and include new local
  // books. A duplicate ISBN is a separate copy if the document ID differs.
  const all=new Map(retained.map(book=>[book.id,book]));
  for(const book of books)all.set(book.id,{...all.get(book.id),...book});
  return libraryCsv([...all.values()]);
 }).finally(()=>{button.textContent=label});
}
function libraryCsv(rows,basic=false){
 const keys=[
  'title','author','isbn','genre','publisher','published','pages','series','format','owned',
  'tbr','wishlist','status','rating','shelf','notes','signed','firstEdition','arc','price',
  'signatureType','signedBy','signedDate','signingEvent','signatureNotes','retailValue',
  'marketValue','replacementValue','valuationSource','valuationDate','valuationNotes',
  'digitalPlatform','asin','narrator','durationMinutes','listeningMinutes','listeningPercent','volume','edition',
  'language','acquired','bookClub','borrowed','borrowedSource','returnDueDate',
  'currentPage','quotes','added','noISBN','boxedSet','started','finished',
 ].filter(key=>!basic||!premiumBookKeys.includes(key));
 const cell=value=>{
  let text=String(value??'');
  if(/^[\s\u0000-\u001f]*[=+@-]|^[\t\r\n]/.test(text))text="'"+text;
  return '"'+text.replace(/"/g,'""')+'"';
 };
 return [keys.join(','),...rows.map(book=>{
  book=applyOwnership(formatSpecificBook({...book}));
  const dates=book.readings?.at(-1);
  return keys.map(key=>cell(key==='started'||key==='finished'?dates?.[key]:
   key==='genre'&&!book.genre&&Array.isArray(book.genres)?book.genres.join(', '):book[key])).join(',');
 })].join('\r\n');
}

let mobileAccess=null;
function freeMobile(){
 return mobileAccess?.mode==='free'&&mobileAccess.owner===cloudUser?.uid;
}
function activeMobilePremium(owner){
 return mobileAccess?.mode==='premium'&&mobileAccess.owner===owner&&
  (mobileAccess.paidThroughMs===null||mobileAccess.paidThroughMs>Date.now());
}
function requireMobileOwner(owner){
 if(!owner||cloudUser?.uid!==owner||auth.currentUser?.uid!==owner)throw Error('Account changed.');
}
function scanReceipt(){
 return Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
}
function freeScanCount(value){
 if(!Number.isSafeInteger(value)||value<0||value>freeMobileLimits.savedIsbnScans)throw Error('Unable to confirm your free scan count.');
 return value;
}
function checkFreeBooks(rows){
 if(rows.length>freeMobileLimits.books)throw Error(freeBookLimitMessage);
 if(rows.some(b=>!b?.id)||new Set(rows.map(b=>b.id)).size!==rows.length)throw Error('Invalid book identifier.');
}
function freeScanLabel(){
 return mobileAccess.used+' of '+freeMobileLimits.savedIsbnScans+' free scans used';
}
function freeScansFull(){
 return freeMobile()&&mobileAccess.used>=freeMobileLimits.savedIsbnScans;
}
function updateFreeScanLabels(){
 if(!freeMobile())return;
 document.querySelectorAll('[data-free-scans]').forEach(label=>{
  label.textContent=freeScanLabel()+(freeScansFull()&&!label.hasAttribute('data-limit-reached')?' · Enter an ISBN manually.':'');
 });
 document.querySelectorAll('.ttc-isbn-scan').forEach(button=>{
  button.disabled=freeScansFull()||!!button.parentElement.querySelector('input[name="isbn"]:disabled');
 });
}
function addFreeScanLabel(anchor,atBookLimit=false){
 if(!freeMobile())return;
 const label=document.createElement('small');
 label.className='muted free-scan-count';label.dataset.freeScans='';label.setAttribute('role','status');
 if(atBookLimit)label.dataset.limitReached='';
  anchor.after(label);updateFreeScanLabels();
}
function freeLibraryStatus(){
 return (mobileAccess?.archive?'Monthly Premium ended · ':'')+'Free · '+books.length+' of '+freeMobileLimits.books+' books · Saved on this device';
}
async function mobileSubscriptionCall(owner,name,data){
 const functions=await firebaseModule('functions');
 requireMobileOwner(owner);
 const result=await offlineDeadline(functions.httpsCallable(functions.getFunctions(sdk.getApp(),'us-central1'),name)(data),
  name==='verifyStorePurchase'?60000:12000);
 requireMobileOwner(owner);
 return result.data;
}
function freeRecord(owner,mutate,archive=mobileAccess?.owner===owner?mobileAccess.archive:null){
 if(mutate&&archive?.plan==='annual')throw Error('Your annual library is read-only.');
 return deviceRecord(archive?archiveKey(owner,archive):'free-library-v1:'+owner,mutate);
}
function checkFreeRevision(record,session){
 requireMobileOwner(session.owner);
 if(mobileAccess!==session||record?.revision!==session.revision)throw Error('The library changed. Reopen it before saving.');
}
function beginFreeLibrary(owner,record,archive=null){
 requireMobileOwner(owner);
 checkFreeBooks(record.books);
 mobileAccess={owner,mode:'free',archive,checkedAt:Date.now(),used:freeScanCount(record.used),revision:record.revision};
 stopLibraryWatch();bookFeed=null;stopHomeThumbs();cloudReady=false;pendingAdds=[];rapidActive=false;rapid={added:0,duplicates:0,review:0};offlineCached=false;offlineConflicts.clear();
 adopt(record);tab='home';status(freeLibraryStatus());
 if(record.languageSetupPending)return freeLanguageSetup();
 render();scheduleCatalogIndex(owner);
}
async function openMobileLibrary(user,offline=false){
 const owner=user.uid,key='mobile-mode-v1:'+owner;
 const last=await deviceRecord(key);
 requireMobileOwner(owner);
 let archive=last?.archive||null;
 if(archive&&!validArchive(archive))throw Error('Reconnect to verify your library.');
 let record=await freeRecord(owner,undefined,archive);
 requireMobileOwner(owner);
 if(offline){
  if(last?.mode==='annual-read-only'&&archive?.plan==='annual'){
   beginAnnualArchive(owner,archive,record);return true;
  }
  if(last?.mode==='free'&&record&&(!archive||archive.plan==='monthly')){beginFreeLibrary(owner,record,archive);return true}
  if(last?.mode==='premium'&&(last.paidThroughMs===null||Number.isSafeInteger(last.paidThroughMs)&&last.paidThroughMs>Date.now())){
   mobileAccess={...last,owner};return false;
  }
  throw Error('Connect to confirm your mobile plan.');
 }
 let access=await mobileSubscriptionCall(owner,'getSubscriptionAccess',record?.receipt?{pendingScan:record.receipt,bookSync:1}:{bookSync:1});
 watchMobilePurchases(owner);
 if(access?.mobileLibrary==='premium'&&access.tier==='premium'&&access.canChangeBooks===true&&
    (access.paidThroughMs===null||Number.isSafeInteger(access.paidThroughMs)&&access.paidThroughMs>Date.now())){
  const session={mode:'premium',bookSync:access.bookSync||null,plan:access.plan,betaTester:access.betaTester===true,paidThroughMs:access.paidThroughMs,graceStore:access.graceStore||null,checkedAt:Date.now()};
  // The production access grant is also required by the cloud rules. Keep
  // the local source across restarts until the user completes their review.
  if(access.canUseWeb===true){
   if(last?.mode==='premium'&&last.transfer)session.transfer=last.transfer;
   if(last?.mode==='free'&&record?.books?.length&&(!archive||record.localChanges?.length))
    session.transfer={archive,revision:record.revision};
  }
  await deviceRecord(key,()=>session);requireMobileOwner(owner);mobileAccess={...session,owner};return false;
 }
 const annual=access?.mobileLibrary==='annual-read-only';
 const valid=access?.tier==='free'&&(annual?
  access.canChangeBooks===false&&access.archive?.plan==='annual':
  access.mobileLibrary==='free'&&access.canChangeBooks===true&&(!access.archive||access.archive.plan==='monthly')&&
  Object.entries(freeMobileLimits).every(([k,v])=>access.limits?.[k]===v));
 if(!valid||(access.canExportFullCollectionCsv===true)!==validArchive(access.archive)||access.archive&&!validArchive(access.archive)){
  await deviceRecord(key,()=>({mode:'locked'}));throw Error('Unable to verify your mobile plan.');
 }
 if(!sameArchive(archive,access.archive)){
  // Do not reopen a stale Premium cache if the first archive download fails.
  await deviceRecord(key,()=>({mode:'locked'}));
  archive=access.archive||null;record=await freeRecord(owner,undefined,archive);requireMobileOwner(owner);
  if(record?.receipt){
   const confirmed=await mobileSubscriptionCall(owner,'getSubscriptionAccess',{pendingScan:record.receipt});
   if(!sameArchive(confirmed?.archive,archive)||confirmed?.mobileLibrary!=='free'||confirmed.tier!=='free')
    throw Error('Your plan changed. Reopen your library.');
   access=confirmed;
  }else access={...access,pendingScanClaimed:false};
 }
 let initial;
 if(archive&&!record){
  const cached=await offlineRecord(owner);
  const rows=await readArchivePages(owner,archive,'view',n=>status('Opening retained library · '+n+' books'));
  initial=archivedLibraryState(rows,cached?.snapshot?.settings?.libraryName);
  initial.settings.recommendationLanguage=preferredBookLanguage(cached?.snapshot?.settings);
 }
 if(annual){
  if(!record)record=await deviceRecord(archiveKey(owner,archive),current=>current||initial);
  requireMobileOwner(owner);
  await deviceRecord(key,()=>({mode:'annual-read-only',archive}));
  beginAnnualArchive(owner,archive,record);return true;
 }
 const used=freeScanCount(access.savedIsbnScans);
 const local=await freeRecord(owner,current=>{
  requireMobileOwner(owner);
  if(current?.revision!==record?.revision)throw Error('Library changed while opening. Retry.');
  const state=current||{revision:0,receipt:scanReceipt(),used:0,languageSetupPending:!initial,...(initial||archivedLibraryState([]))};
  const recover=access.pendingScanClaimed===true&&state.staged;
  if(recover){
   if(archive)state.localChanges=recordLocalChanges(state,state.staged);
   state.books=state.staged.books;state.settings=state.staged.settings;state.receipt=scanReceipt();
  }
  delete state.staged;
  // An acknowledged receipt without a draft remains usable by this device
  // after a failed local commit. It rotates only on the next successful save.
  const retryCredit=access.pendingScanClaimed===true&&!recover?1:0;
  state.used=Math.max(state.used,used-retryCredit);
  state.revision++;checkFreeBooks(state.books);return state;
 },archive);
 await deviceRecord(key,()=>({mode:'free',archive}));
 beginFreeLibrary(owner,local,archive);return true;
}

async function saveFreeLibrary(scanBookId){
 if(readOnlyArchive())throw Error('Your annual library is read-only.');
 if(!freeMobile())throw Error('Only a Free library can save local changes.');
 const session=mobileAccess,owner=session.owner;
 requireMobileOwner(owner);
 if(cloudBusy)throw Error('A save is already in progress');
 const next={books:clone(books),settings:clone(settings)};
 checkFreeBooks(next.books);
 if(scanBookId&&freeScansFull())throw Error(freeScanLimitMessage);
 if(scanBookId&&navigator.onLine===false)throw Error('Connect to confirm this free scan, or enter the ISBN manually');
 cloudBusy=true;
 let staged;
 try{
  let used=session.used;
  if(scanBookId){
   // Persist the validated draft BEFORE requesting a slot. A rejected device
   // write costs no scan. A lost reply retries the same opaque receipt.
   staged=await freeRecord(owner,state=>{
    checkFreeRevision(state,session);
    checkFreeChanges(state,next);
    if(!next.books.some(b=>b.id===scanBookId))throw Error('The scanned book is missing');
    return {...state,staged:next};
   });
   const result=await mobileSubscriptionCall(owner,'claimFreeIsbnScan',{receipt:staged.receipt});
   used=freeScanCount(result?.savedIsbnScans);
   if(used<=session.used)throw Error('Unable to confirm the saved scan');
  }
  const saved=await freeRecord(owner,state=>{
   checkFreeRevision(state,session);
   checkFreeChanges(state,next);
   const localChanges=session.archive?recordLocalChanges(state,next):[];
   return {...next,localChanges,used,revision:state.revision+1,receipt:scanBookId?scanReceipt():state.receipt};
  });
  if(mobileAccess!==session)return;
  session.used=saved.used;session.revision=saved.revision;cloudBase=next;
  status(freeLibraryStatus());updateFreeScanLabels();scheduleCatalogIndex(owner);
 }catch(error){
  if(staged&&mobileAccess===session){
   const full=error.code==='functions/resource-exhausted'&&error.details?.reason==='free-scan-limit';
   if(full){session.used=freeMobileLimits.savedIsbnScans;updateFreeScanLabels()}
   // Keep the receipt for an idempotent retry, even after a timeout.
   await freeRecord(owner,state=>{
    checkFreeRevision(state,session);
    delete state.staged;state.used=session.used;return state;
   }).catch(()=>{});
   if(full)throw Error(freeScanLimitMessage);
  }
  throw error;
 }finally{if(mobileAccess===session)cloudBusy=false}
}

function mergePending(rows,pending){const map=new Map(rows.map(b=>[b.id,b]));for(const b of pending)if(!map.has(b.id))map.set(b.id,b);return [...map.values()].sort((a,b)=>String(a.added||'').localeCompare(String(b.added||'')))}
function syncLabel(){if(freeMobile())return freeLibraryStatus();const n=pendingAdds.length;return n?n+' book'+(n===1?'':'s')+' saved on this device · '+(offlineConflicts.size?'duplicate review needed':'waiting to sync'):offlineCached?(navigator.onLine===false?'Offline · your saved library is available':'Cloud sync unavailable · your saved library is available'):'Cloud synced'}
function networkFailure(e){
 return ['unavailable','deadline-exceeded','auth/network-request-failed','offline-timeout',
  'firestore/unavailable','functions/unavailable','functions/deadline-exceeded'].includes(e?.code);
}
function offlineDeadline(work,ms=12000){let timer;return Promise.race([work,new Promise((_,reject)=>{timer=setTimeout(()=>{const e=Error('Connection timed out');e.code='offline-timeout';reject(e)},ms)})]).finally(()=>clearTimeout(timer))}
async function cacheSnapshot(owner,data){
 const snapshot=clone(snapshotForDevice(owner,data));
 // Keep the in-memory baseline current even if the device storage is full.
 // The durable baseline and its checkpoint commit together or not at all.
 if(!data.bookCursor)rememberBookFeed(owner,snapshot);
 try{
  const state=await offlineRecord(owner,r=>({...r,snapshot}));
  if(cloudUser?.uid===owner)pendingAdds=state.pending;
  return state;
 }catch(e){console.warn('Offline cache unavailable',e);return null}
}
async function queueBookAdditions(owner,additions){
 if(typeof readOnlyArchive==='function'&&readOnlyArchive())throw Error('Your annual library is read-only.');
 if(globalThis.Capacitor?.isNativePlatform?.()&&!activeMobilePremium(owner))throw Error('Cloud sync requires active Premium.');
 const state=await offlineRecord(owner,r=>{const map=new Map(r.pending.map(b=>[b.id,b]));for(const b of additions){if(map.has(b.id)&&!equalCanonical(map.get(b.id),b))throw Error('Pending book ID already exists');map.set(b.id,clone(b))}const allowed={...r.allowed};for(const b of additions)allowed[b.id]=(!offlineCached&&navigator.onLine!==false)?cloudBase.books.filter(x=>x.id!==b.id&&b.isbn&&validISBN(cleanISBN(b.isbn))&&normISBN(x.isbn||'')===normISBN(b.isbn)).map(x=>x.id):[];return {...r,snapshot:r.snapshot||{books:cloudBase.books.filter(b=>!r.pending.some(x=>x.id===b.id)),settings:clone(cloudBase.settings),hasSettings:true},pending:[...map.values()],allowed}});
 if(cloudUser?.uid!==owner)throw Error('Account changed; books were retained for their original account.');
 pendingAdds=state.pending;cloudBase={books:clone(books),settings:clone(settings)};status(syncLabel(),{working:true});
 // Local durability is the save acknowledgement. Network work is independent.
 setTimeout(()=>{if(cloudUser?.uid===owner)syncPendingBooks()},0);
}
function possibleBookDuplicate(a,b){
 const id=x=>validISBN(cleanISBN(x||''))?normISBN(x):'';
 const ai=id(a.isbn),bi=id(b.isbn),aa=String(a.asin||'').trim().toUpperCase(),ba=String(b.asin||'').trim().toUpperCase();
 if(ai&&bi)return ai===bi;if(aa&&ba)return aa===ba;
 return !!(a.title&&b.title&&a.author&&b.author&&cleanSearchText(a.title)===cleanSearchText(b.title)&&cleanSearchText(a.author)===cleanSearchText(b.author)&&media(a)===media(b));
}
async function acknowledgePending(owner,local,remote){
 const state=await offlineRecord(owner,r=>{
  const allowed={...r.allowed};delete allowed[local.id];
  const snapshot=r.snapshot;
  if(snapshot){
   snapshot.books=mergePending(snapshot.books.filter(x=>x.id!==remote.id),[remote]);
   if(snapshot.bookCursor)snapshot.bookCursor.count=snapshot.books.length;
  }
  return {...r,allowed,pending:r.pending.filter(x=>x.id!==local.id||!equalCanonical(x,local)),snapshot};
 });
 rememberBookFeed(owner,state.snapshot);return state;
}
function updateOfflineReview(){
 let banner=$('#offlineReview');if(!offlineConflicts.size){banner?.remove();return}
 if(!banner){banner=document.createElement('div');banner.id='offlineReview';banner.className='offline-review';$('#app').prepend(banner)}
 banner.innerHTML='<strong>'+offlineConflicts.size+' possible duplicate'+(offlineConflicts.size===1?'':'s')+' waiting to sync</strong><p>Choose which details to keep before uploading.</p><button type="button" id="reviewOfflineBook">Review Duplicate Books</button>';
 $('#reviewOfflineBook').onclick=()=>{if(!modal.open)openOfflineReview()};
}
const mergeEmpty=v=>v===undefined||v===null||v===''||Array.isArray(v)&&v.length===0;
function mergeBookCopies(local,remote,choices={}){
 const out=clone(remote),keys=new Set([...Object.keys(local),...Object.keys(remote)]);
 for(const k of keys){if(k==='id'||k==='added')continue;const l=local[k],r=remote[k];if(k==='readings'){const rows=[...(r||[])];for(const x of l||[])if(!rows.some(y=>equalCanonical(x,y)))rows.push(x);out[k]=rows;continue}if(k==='genres'){out[k]=[...new Set([...(r||[]),...(l||[])])];continue}if(choices[k]==='local'||choices[k]!=='cloud'&&mergeEmpty(r)&&!mergeEmpty(l)){if(l===undefined)delete out[k];else out[k]=clone(l)}}
 out.genres=[...new Set([...bookGenres(remote),...bookGenres(local)])];out.genre=out.genres.join(', ');if(choices.cover==='local'||mergeEmpty(remote.cover)&&!mergeEmpty(local.cover)){for(const key of ['coverZoom','coverX','coverY','catalogCoverFrame'])if(local[key]!==undefined)out[key]=local[key];else delete out[key]}
 if(out.borrowed&&out.owned)out.borrowed=false;
 return applyOwnership(formatSpecificBook(out),remote);
}
function mergeFieldDisplay(k,v){if(mergeEmpty(v))return 'Not entered';if(k==='durationMinutes'||k==='listeningMinutes')return durationText(v);if(k==='listeningPercent')return Math.floor(Number(v))+'%';if(k==='cover'||k==='signaturePhoto')return 'Photo available';if(typeof v==='boolean')return v?'Yes':'No';return typeof v==='object'?JSON.stringify(v):String(v)}
function openOfflineReview(){
 const entry=offlineConflicts.values().next().value;if(!entry)return;
 const local=entry.local;let remote=entry.matches[0];modal.innerHTML='<div class="book-actions row spread"><h2>Review Duplicate Book</h2><button class="secondary" id="closeOfflineReview">Later</button></div><p>This book was saved on this device and may already exist in your cloud library. Select the cloud copy you want to compare.</p><label>Cloud copy</label><select id="offlineMatch">'+entry.matches.map((b,i)=>'<option value="'+i+'">'+esc(b.title+' · '+(b.author||'Unknown author')+' · '+(b.format||'Unknown format')+' · '+(b.isbn||b.id))+'</option>').join('')+'</select><div id="offlineComparison"></div><p class="muted">Keep Device Copy replaces the selected cloud record. Keep Cloud Copy discards the pending device record. Merge combines missing details, genres and reading history; choose the values to retain for conflicting fields.</p><div class="row"><button id="keepDevice" data-confirm-action>Keep Device Copy</button><button id="keepCloud" class="secondary" data-confirm-action>Keep Cloud Copy</button><button id="mergeCopies" data-confirm-action>Merge Copies</button><button id="keepBoth" class="secondary" data-confirm-action>Keep Both (Separate Copies)</button></div><p id="offlineReviewStatus" role="status"></p>';
 const compare=()=>{remote=entry.matches[Number($('#offlineMatch').value)||0];
 const device=applyOwnership(formatSpecificBook({...local})),cloud=applyOwnership(formatSpecificBook({...remote}));
 const keys=[...new Set([...Object.keys(device),...Object.keys(cloud)])].filter(k=>!['id','added','readings','genres','genre','coverZoom','coverX','coverY','genreManual'].includes(k)&&!equalCanonical(device[k],cloud[k]));$('#offlineComparison').innerHTML='<div class="grid"><div><strong>Device Copy</strong><p>'+cover(local)+' '+esc(local.title)+'</p></div><div><strong>Cloud Copy</strong><p>'+cover(remote)+' '+esc(remote.title)+'</p></div></div>'+keys.map(k=>'<label>'+esc(k==='durationMinutes'?'Audiobook Duration':k==='listeningMinutes'?'Reading Progress':k==='listeningPercent'?'Reading Progress (%)':k.replace(/([A-Z])/g,' $1'))+'</label><select data-merge-field="'+esc(k)+'"><option value="cloud" '+(!mergeEmpty(cloud[k])?'selected':'')+'>Cloud: '+esc(mergeFieldDisplay(k,cloud[k]))+'</option><option value="local" '+(mergeEmpty(cloud[k])?'selected':'')+'>Device: '+esc(mergeFieldDisplay(k,device[k]))+'</option></select>').join('')};
 $('#offlineMatch').onchange=compare;compare();$('#closeOfflineReview').onclick=()=>closeModal();
 const choose=async action=>{const choices=Object.fromEntries([...modal.querySelectorAll('[data-merge-field]')].map(e=>[e.dataset.mergeField,e.value]));const buttons=[...modal.querySelectorAll('button,select')];buttons.forEach(e=>e.disabled=true);try{await resolveOfflineDuplicate(local,remote,action,choices);closeModal();render();toast('Duplicate resolved and synced','success');syncPendingBooks()}catch(e){$('#offlineReviewStatus').textContent='Not resolved: '+e.message+' Your device copy is retained.';buttons.forEach(e=>e.disabled=false)}};
 $('#keepDevice').onclick=()=>choose('device');$('#keepCloud').onclick=()=>choose('cloud');$('#mergeCopies').onclick=()=>choose('merge');$('#keepBoth').onclick=()=>choose('both');
 bookDialogLayout();
}
async function resolveOfflineDuplicate(local,remote,action,choices){
 const owner=cloudUser?.uid;if(!owner||!cloudReady||navigator.onLine===false||cloudBusy||offlineSyncOwner)throw Error('Wait for an internet connection and try again');
 offlineSyncOwner=owner;
 try{
  const state=await offlineRecord(owner);if(!state.pending.some(x=>equalCanonical(x,local)))throw Error('Pending copy changed. Reopen the review.');
  const refs=cloudRefs(owner),target=action==='both'?local.id:remote.id;
  if(action==='both'&&local.id===remote.id)throw Error('These copies have the same internal ID; choose one copy or merge');
  const result=action==='device'?{...clone(local),id:remote.id,added:remote.added||local.added}:action==='merge'?mergeBookCopies(local,remote,choices):action==='both'?local:remote;
  if(new TextEncoder().encode(JSON.stringify(result)).length>900000)throw Error('Combined photos exceed the cloud size limit; choose a smaller copy');
  await sdk.runTransaction(store,async tx=>{const ref=sdk.doc(refs.books,remote.id),snap=await tx.get(ref);if(!snap.exists()||!equalCanonical(snapshotBook(snap,remote.id),remote))throw Error('The cloud copy changed. Close and review again.');if(action==='both'){const other=sdk.doc(refs.books,target),exists=await tx.get(other);if(exists.exists()&&!equalCanonical(snapshotBook(exists,target),local))throw Error('Book ID conflicts');if(!exists.exists())tx.set(other,clone(result))}else if(action!=='cloud')tx.set(ref,clone(result))},{maxAttempts:1});
  const updated=await acknowledgePending(owner,local,result);if(cloudUser?.uid!==owner)return;
  pendingAdds=updated.pending;offlineConflicts.delete(local.id);offlineCached=false;
  // Update the displayed library only after the cloud transaction and durable acknowledgement.
  if(updated.snapshot)adopt(updated.snapshot);else{books=mergePending(books.filter(x=>x.id!==local.id&&x.id!==result.id),[result]);cloudBase={books:clone(books),settings:clone(settings)}}status(syncLabel());
 }finally{if(offlineSyncOwner===owner)offlineSyncOwner=null}
}
async function syncPendingBooks(){
 const owner=cloudUser?.uid;if(!owner||!cloudReady||offlineSyncOwner||cloudBusy||navigator.onLine===false)return;
 offlineSyncOwner=owner;
 try{
  const state=await offlineRecord(owner);if(cloudUser?.uid!==owner)return;
  pendingAdds=state.pending;for(const id of offlineConflicts.keys())if(!pendingAdds.some(b=>b.id===id))offlineConflicts.delete(id);if(!state.pending.length){updateOfflineReview();return}
  const access=await offlineDeadline(sdk.getDocFromServer(sdk.doc(store,'approvedUsers',owner)));
  if(cloudUser?.uid!==owner)return;if(!access.exists()||access.data().enabled!==true)throw Object.assign(Error('Account is not approved'),{code:'permission-denied'});
  const refs=cloudRefs(owner);
  // Reuse the active server-confirmed listener even without bookChangesV1.
  // initial=true returns the current snapshot even when its revision is unchanged.
  const watched=await offlineDeadline(readWatchedLibrary(owner,true));
  typeof ttcCount==='function'&&ttcCount(!watched.watch?'add.fullQuery':watched.watch.feed?'add.feed':'add.liveSnapshot');
  const fresh=watched.data;
  if(watched.watch&&(watched.watch!==libraryWatch||watched.watch.error||
      !watched.watch.books||!watched.watch.settings||watched.revision!==watched.watch.revision))
   throw Object.assign(Error('Library changed while checking duplicates'),{code:'book-sync-retry'});
  if(!fresh.bookCursor&&cloudUser?.uid===owner)await cacheSnapshot(owner,fresh);
  if(cloudUser?.uid!==owner)return;
  if(fresh.bookCursor){
   await cacheSnapshot(owner,fresh);
   if(cloudUser?.uid!==owner)return;
   rememberBookFeed(owner,fresh);
  }
  const remote=[...fresh.books];
  for(const b of state.pending){
   if(cloudUser?.uid!==owner||!cloudReady||navigator.onLine===false)break;
   const same=remote.find(x=>x.id===b.id);
   const matches=same?[same]:remote.filter(x=>possibleBookDuplicate(x,b)&&!(state.allowed?.[b.id]||[]).includes(x.id));
   if(matches.length&&!(same&&equalCanonical(same,b))){
    const wasKnown=offlineConflicts.has(b.id);offlineConflicts.set(b.id,{local:b,matches});
    status(syncLabel());if(!wasKnown&&!modal.open)toast('Possible duplicate book — review before syncing');
    continue;
   }
   offlineConflicts.delete(b.id);
   // Check/create atomically. Replaying an acknowledged addition is harmless.
   // Never overwrite a remotely changed record or discard the local copy.
   await sdk.runTransaction(store,async tx=>{const ref=sdk.doc(refs.books,b.id),snap=await tx.get(ref);if(!snap.exists())tx.set(ref,clone(b));else if(!equalCanonical(snapshotBook(snap,b.id),b))throw Error('A pending book conflicts with a cloud record. Contact support; local copy retained.')},{maxAttempts:1});
   const updated=await acknowledgePending(owner,b,b);if(!same)remote.push(b);
   scheduleCatalogIndex(owner);
   if(cloudUser?.uid===owner){pendingAdds=updated.pending;offlineCached=false;status(syncLabel(),{working:pendingAdds.length>0})}
  }
 }catch(e){if(networkFailure(e)){try{await offlineRecord(owner,r=>({...r,allowed:{}}))}catch{}}if(cloudUser?.uid===owner){offlineCached=networkFailure(e);status(networkFailure(e)?syncLabel():syncLabel()+' · cloud sync could not finish; retry when connected')}}finally{if(offlineSyncOwner===owner)offlineSyncOwner=null}
}
// Only personal Home sliders use the device thumbnail cache. The original
// URL, full-size artwork, framing and shared-library access remain unchanged.
let homeThumbs=null;
function startHomeThumbs(owner){
 if(!owner||!globalThis.Capacitor?.isNativePlatform?.()||!globalThis.Capacitor.Plugins?.CapacitorHttp||!activeMobilePremium(owner))return;
 if(homeThumbs?.owner===owner)return;
 const cache=homeThumbs={owner,key:'home-covers-v1:'+owner,items:new Map(),tasks:new Map(),queue:[],active:0};
 cache.ready=deviceRecord(cache.key).then(rows=>{
  if(cache!==homeThumbs||!Array.isArray(rows))return;
  for(const row of rows.slice(-72)){
   if(row?.date>Date.now()-30*86400000&&typeof row.src==='string'&&typeof row.jpg==='string'&&
      row.jpg.length<96000&&/^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(row.jpg))cache.items.set(row.src,row);
  }
 }).catch(()=>{});
}
function stopHomeThumbs(){
 const cache=homeThumbs;
 homeThumbs=null;
 if(!cache)return;
 cache.observer?.disconnect();
 if(cache.timer)saveHomeThumbs(cache);
}
function saveHomeThumbs(cache){
 clearTimeout(cache.timer);cache.timer=null;
 const rows=[...cache.items.values()];
 deviceRecord(cache.key,()=>rows).catch(()=>{});
}
function homeCoverMarkup(book){
 const src=book.cover,cache=homeThumbs;
 if(!cache||cache.owner!==cloudUser?.uid||typeof src!=='string'||src.length>2000||
    !/^https:\/\/(?:books\.google\.com|covers\.openlibrary\.org)\//.test(src))return cover(book,true);
 const item=cache.items.get(src);
 if(item)return cover({...book,cover:item.jpg},true);
 // No remote src before the device lookup, even on cloned carousel cards.
 return cover(book,true).replace(/ (src|href)="[^"]*"/,()=>' data-home-cover="'+esc(src)+'"');
}
async function getHomeThumb(cache,src){
 await cache.ready;
 if(cache!==homeThumbs||cloudUser?.uid!==cache.owner)return '';
 const item=cache.items.get(src);
 if(item)return item.jpg;
 if(cache.tasks.has(src))return cache.tasks.get(src);
 const task=new Promise(resolve=>{
  cache.queue.push(async()=>{
   if(cache!==homeThumbs||cloudUser?.uid!==cache.owner||!activeMobilePremium(cache.owner))return resolve('');
   try{
    const image=await catalogImagePixels(src);
    if(cache!==homeThumbs||cloudUser?.uid!==cache.owner)return resolve('');
    if(image.naturalWidth<32||image.naturalHeight<32)throw Error('Missing cover');
    const canvas=document.createElement('canvas'),scale=Math.min(1,300/Math.max(image.naturalWidth,image.naturalHeight));
    canvas.width=Math.round(image.naturalWidth*scale);canvas.height=Math.round(image.naturalHeight*scale);
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    const jpg=canvas.toDataURL('image/jpeg',.82);
    if(jpg.length>=96000||!jpg.startsWith('data:image/jpeg;base64,'))throw Error('Unusable thumbnail');
    cache.items.set(src,{src,jpg,date:Date.now()});
    let bytes=0;
    for(const row of [...cache.items.values()].reverse()){
     bytes+=row.jpg.length+row.src.length;
     if(bytes>3000000)cache.items.delete(row.src);
    }
    while(cache.items.size>72)cache.items.delete(cache.items.keys().next().value);
    if(!cache.timer)cache.timer=setTimeout(()=>saveHomeThumbs(cache),450);
    resolve(jpg);
   }catch{resolve(src)}
  });
 });
 cache.tasks.set(src,task);
 function pump(){
  while(cache.active<3&&cache.queue.length){
   cache.active++;
   cache.queue.shift()().finally(()=>{cache.active--;pump()});
  }
 }
 pump();
 try{return await task}finally{cache.tasks.delete(src)}
}
function showHomeThumbs(shelf){
 const cache=homeThumbs;
 if(!cache||cloudUser?.uid!==cache.owner)return;
 async function display(el){
  const src=el.getAttribute('data-home-cover');
  if(!src||!el.isConnected)return;
  const value=await getHomeThumb(cache,src);
  if(!value||!el.isConnected||cache!==homeThumbs||cloudUser?.uid!==cache.owner)return;
  el.setAttribute(el.localName==='image'?'href':'src',value);
  el.removeAttribute('data-home-cover');
 }
 if(!cache.observer&&typeof IntersectionObserver!=='undefined'){
  cache.observer=new IntersectionObserver(entries=>{
   for(const entry of entries)if(entry.isIntersecting){
    cache.observer.unobserve(entry.target);display(entry.target);
   }
  },{rootMargin:'160px'});
 }
 for(const el of shelf.querySelectorAll('[data-home-cover]')){
  if(cache.observer)cache.observer.observe(el);else display(el);
 }
}
// One pair of listeners per authorized library. Only consume confirmed snapshots.
// Keep the normal refresh guards for open forms, pending saves and plan changes.
// The book change stream contains IDs, not book payloads. Always pair its
// checkpoint with the exact library it covers in the same IndexedDB record.
let bookFeed=null;
function validChangeTime(t){
 return Number.isSafeInteger(t?.seconds)&&t.seconds>0&&t.seconds<=253402300799&&
  Number.isInteger(t.nanoseconds)&&t.nanoseconds>=0&&t.nanoseconds<1e9;
}
function compareChangeTime(a,b){return a.seconds-b.seconds||a.nanoseconds-b.nanoseconds}
function configureBookFeed(owner,state,grant,offline=false){
 stopLibraryWatch();
 bookFeed=null;
 if(cloudUser?.uid!==owner||auth?.currentUser?.uid!==owner||grant?.version!==1||
    typeof grant.epoch!=='string'||!grant.epoch||!validChangeTime(grant)||
    !['onSnapshot','Timestamp','collection','query','where','documentId','getDocsFromServer'].every(k=>typeof sdk[k]==='function'))return;
 const snapshot=state?.snapshot,saved=snapshot?.bookCursor,rows=snapshot?.books;
 const usable=saved?.owner===owner&&saved.epoch===grant.epoch&&validChangeTime(saved)&&
  (offline||compareChangeTime(saved,grant)<=0)&&Array.isArray(saved.boundary)&&
  saved.boundary.every(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(v=>typeof v==='string'))&&
  Array.isArray(rows)&&saved.count===rows.length&&rows.every(row=>typeof row?.id==='string'&&row.id)&&
  new Set(rows.map(row=>row.id)).size===rows.length;
 // A fresh fence is taken on the server BEFORE the first full download.
 // This covers concurrent edits, including writes from older clients.
 bookFeed={owner,rows:usable?rows:null,cursor:usable?saved:{
  owner,epoch:grant.epoch,seconds:grant.seconds,nanoseconds:grant.nanoseconds,boundary:[]
 }};
}
function bookChangeQuery(feed){
 const {seconds,nanoseconds}=feed.cursor;
 const ref=sdk.collection(store,'users',feed.owner,'bookChangesV1');
 // Include ties. A token distinguishes a boundary row already applied from
 // another write in the same timestamp, even if the document IDs sort earlier.
 return sdk.query(ref,sdk.where('changedAt','>=',new sdk.Timestamp(seconds,nanoseconds)));
}
function changedBookIds(cursor,docs){
 let seconds=cursor.seconds,nanoseconds=cursor.nanoseconds,boundary=new Map(cursor.boundary);
 const known=new Map(cursor.boundary),ids=new Set();
 for(const doc of docs){
  const {changedAt,token}=doc.data();
  if(!validChangeTime(changedAt)||typeof token!=='string'||!token)throw Error('Invalid book change marker.');
  const newer=compareChangeTime(changedAt,cursor);
  if(newer<0||(!newer&&known.get(doc.id)===token))continue;
  ids.add(doc.id);
  const order=compareChangeTime(changedAt,{seconds,nanoseconds});
  if(order>0){
   seconds=changedAt.seconds;nanoseconds=changedAt.nanoseconds;boundary=new Map();
  }
  if(order>=0)boundary.set(doc.id,token);
 }
 return {ids:[...ids],cursor:{...cursor,seconds,nanoseconds,boundary:[...boundary]}};
}
async function readBookChanges(watch){
 const {feed,books:markers,settings:preferences,revision}=watch;
 const {owner,cursor,rows}=feed;
 const current=()=>watch===libraryWatch&&feed===bookFeed&&owner===cloudUser?.uid&&
  owner===auth.currentUser?.uid&&!watch.error&&watch.revision===revision&&watch.books===markers&&
  watch.settings===preferences&&feed.cursor===cursor&&feed.rows===rows;
 const check=()=>{if(!current())throw Object.assign(Error('Library changed during synchronization.'),{code:'book-sync-retry'})};
 const refs=cloudRefs(owner);
 const changes=changedBookIds(cursor,markers.docs);
 let next;
 if(rows===null){
  // First install, old or invalid cache, or an explicit generation change.
  // A failed or partial bootstrap must never certify the old device snapshot.
  typeof ttcCount==='function'&&ttcCount("books.bootstrap");
  const all=await sdk.getDocsFromServer(refs.books);
  check();
  if(all.metadata?.fromCache||all.metadata?.hasPendingWrites)throw Object.assign(Error('Library not confirmed.'),{code:'book-sync-retry'});
  next=all.docs.map(doc=>snapshotBook(doc));
 }else if(changes.ids.length){
  const map=new Map(rows.map(b=>[b.id,b]));
  for(let i=0;i<changes.ids.length;i+=30){
   const ids=changes.ids.slice(i,i+30);
   const result=await sdk.getDocsFromServer(sdk.query(refs.books,sdk.where(sdk.documentId(),'in',ids)));
   check();
   // Only a successful, server-confirmed query can establish absence. Never
   // delete a local book on a timeout, partial read or stale delete event.
   if(result.metadata?.fromCache||result.metadata?.hasPendingWrites)throw Object.assign(Error('Book changes not confirmed.'),{code:'book-sync-retry'});
   for(const id of ids)map.delete(id);
   for(const doc of result.docs)map.set(doc.id,snapshotBook(doc));
  }
  next=[...map.values()];
 }else next=rows;
 check();
 if(next!==rows)next.sort((a,b)=>String(a.added||'').localeCompare(String(b.added||''))||String(a.id).localeCompare(String(b.id)));
 const data={books:next,settings:{...defaults(),...(preferences.exists()?preferences.data():{})},hasSettings:preferences.exists(),
  bookCursor:{...changes.cursor,count:next.length}};
 return {watch,revision,data,checkpoint:rows===null||changes.ids.length>0};
}
function rememberBookFeed(owner,data){
 if(!bookFeed||owner!==cloudUser?.uid||bookFeed.owner!==owner||data?.bookCursor?.epoch!==bookFeed.cursor.epoch)return;
 bookFeed.cursor=data.bookCursor;
 bookFeed.rows=data.books;
}
function snapshotForDevice(owner,data){
 if(data.bookCursor||!bookFeed?.rows||bookFeed.owner!==owner)return data;
 // A confirmed local save may change membership. Keep the older checkpoint
 // so an interleaved remote change is replayed on the next refresh.
 const pending=new Set(pendingAdds.map(b=>b.id));
 // Preserve the server copy until a queued addition with the same ID is resolved.
 const rows=pending.size?[...data.books.filter(b=>!pending.has(b.id)),...bookFeed.rows.filter(b=>pending.has(b.id))]:data.books;
 return {...data,books:rows,bookCursor:{...bookFeed.cursor,count:rows.length}};
}
let libraryWatch=null;
function stopLibraryWatch(){
 const watch=libraryWatch;
 if(!watch)return;
 libraryWatch=null;
 for(const off of watch.unsubscribe)off();
 watch.wake?.();
}
function snapshotData(a,b){
 return {books:a.docs.map(d=>snapshotBook(d)).sort((x,y)=>String(x.added||'').localeCompare(String(y.added||''))),
  settings:{...defaults(),...(b.exists()?b.data():{})},hasSettings:b.exists()};
}
function watchFor(owner){
 if(libraryWatch?.owner===owner)return libraryWatch;
 stopLibraryWatch();
 const refs=cloudRefs(owner);
 const feed=bookFeed?.owner===owner?bookFeed:null;
 if(feed)refs.books=bookChangeQuery(feed);
 const watch=libraryWatch={owner,feed,unsubscribe:[],books:null,settings:null,revision:0,applied:-1};
 function notify(){watch.wake?.();watch.wake=null;watch.wait=null}
 function fail(error){
  if(watch!==libraryWatch)return;
  watch.error=error;
  for(const off of watch.unsubscribe.splice(0))off();
  notify();
 }
 for(const key of ['books','settings']){
  if(watch.error)break;
  try{
   const off=sdk.onSnapshot(refs[key],{includeMetadataChanges:true},snap=>{
    if(watch!==libraryWatch||watch.error||cloudUser?.uid!==owner)return;
    if(snap.metadata.fromCache||snap.metadata.hasPendingWrites){
     watch[key]=null;
     return;
    }
    if(!watch[key]||key==='settings'||snap.docChanges().length)watch.revision++;
    watch[key]=snap;
    if(watch.books&&watch.settings)notify();
   },fail);
   if(watch.error)off();else watch.unsubscribe.push(off);
  }catch(error){fail(error)}
 }
 return watch;
}
async function confirmedLibraryWatch(owner){
 const watch=watchFor(owner);
 if(!watch.error&&(!watch.books||!watch.settings)){
  if(!watch.wait)watch.wait=new Promise(resolve=>{watch.wake=resolve});
  await watch.wait;
 }
 if(libraryWatch!==watch||cloudUser?.uid!==owner)throw Error('Account changed.');
 if(watch.error){const error=watch.error;stopLibraryWatch();throw error}
 if(!watch.books||!watch.settings)throw Object.assign(Error('Waiting for server'),{code:'unavailable'});
 return watch;
}
async function readWatchedLibrary(owner,initial=false){
 if(typeof sdk.onSnapshot!=='function')return {data:await fetchLibrarySnapshot(owner)};
 const watch=await confirmedLibraryWatch(owner);
 const revision=watch.revision;
 if(!initial&&revision===watch.applied&&!pendingAdds.length)return {data:null};
 if(watch.feed)return readBookChanges(watch);
 return {data:snapshotData(watch.books,watch.settings),watch,revision};
}
function markLibraryRead(result){
 if(result.watch&&result.watch===libraryWatch){
  if(result.watch.feed)rememberBookFeed(result.watch.owner,result.data);
  result.watch.applied=result.revision;
 }
}
function canStartSavedHome(user,state){
 const data=state?.snapshot;
 return !!(globalThis.Capacitor?.isNativePlatform?.()&&cloudUser?.uid===user.uid&&auth.currentUser?.uid===user.uid&&
  (!data?.bookCursor||data.bookCursor.owner===user.uid)&&
  activeMobilePremium(user.uid)&&!mobileAccess.transfer&&data?.hasSettings===true&&Array.isArray(data.books)&&data.books.length&&
  Array.isArray(state.pending)&&!state.pending.length&&!offlineConflicts.size&&
  data.settings?.onboardingComplete!==false&&profileComplete(data.settings?.userProfile)&&
  new URLSearchParams(location.search).get('section')!=='sharing');
}
async function loadPersonalLibrary(user,state){
 const owner=user.uid;
 if(cloudUser?.uid!==owner)return null;
 const grant=globalThis.Capacitor?.isNativePlatform?.()?mobileAccess?.bookSync:webSubscriptionAccess?.bookSync;
 configureBookFeed(owner,state,grant);
 if(canStartSavedHome(user,state)&&typeof sdk.onSnapshot==='function'){
  adopt(state.snapshot);
  await completeLibraryStartup(user,true);
  if(cloudUser?.uid!==owner||!cloudReady)return null;
  // Let Home paint while the first server snapshot is arriving. Do not
  // hold the save lock or apply changes over an edit opened in the meantime.
  try{
   const confirmed=await offlineDeadline(confirmedLibraryWatch(owner));
   if(libraryWatch===confirmed&&cloudUser?.uid===owner&&cloudReady)await refreshCloud();
  }catch(error){
   if(cloudUser?.uid!==owner||!cloudReady)return null;
   offlineCached=networkFailure(error)||navigator.onLine===false;
   status(offlineCached?syncLabel():'Cloud sync unavailable · local books retained');
  }
  return null;
 }
 let first;
 try{first=await offlineDeadline(readWatchedLibrary(owner,true))}
 catch(error){
  if(error.code!=='book-sync-retry'||cloudUser?.uid!==owner)throw error;
  first=await offlineDeadline(readWatchedLibrary(owner,true));
 }
 if(cloudUser?.uid!==owner)return null;
 markLibraryRead(first);
 return first.data;
}
async function fetchLibrarySnapshot(owner){
 typeof ttcCount==='function'&&ttcCount("books.fullQuery");
 const refs=cloudRefs(owner);
 const [a,b]=await Promise.all([sdk.getDocsFromServer(refs.books),sdk.getDocFromServer(refs.settings)]);
 return snapshotData(a,b);
}
async function pullCloud(){
 const owner=cloudUser.uid,data=await fetchLibrarySnapshot(owner);
 if(cloudReady&&cloudUser?.uid===owner)await cacheSnapshot(owner,data);
 return data
}
function adopt(data){books=clone(mergePending(data.books,pendingAdds));for(const book of books){delete book.priority;delete book.condition}settings=clone(data.settings);cloudBase={books:clone(books),settings:clone(settings)}}
// Reading a fresh entitlement never replaces an open book or a local transfer.
// The save path and the foreground timer can hit the same renewal boundary.
async function updatePremiumDeadline(session){
 if(session.renewing)return session.renewing;
 if(navigator.onLine===false)return;
 session.checkedAt=Date.now();
 session.renewing=(async()=>{
  const next=await mobileSubscriptionCall(session.owner,'getSubscriptionAccess',{});
  if(session!==mobileAccess)return;
  const prior=session.paidThroughMs;
  const paid=next?.mobileLibrary==='premium'&&next.tier==='premium'&&next.canChangeBooks===true&&next.canUseWeb===true&&
    (next.paidThroughMs===null||Number.isSafeInteger(next.paidThroughMs)&&next.paidThroughMs>Date.now());
  const expired=next?.tier==='free'&&next.canUseWeb===false&&['free','annual-read-only'].includes(next.mobileLibrary);
  if(!paid&&!expired)return;
  const patch=paid?{plan:next.plan,betaTester:next.betaTester===true,paidThroughMs:next.paidThroughMs,graceStore:next.graceStore||null}:
   {plan:'free',betaTester:false,paidThroughMs:0,graceStore:null};
  if(prior===patch.paidThroughMs&&session.graceStore===patch.graceStore&&session.plan===patch.plan&&session.betaTester===patch.betaTester)return;
  Object.assign(session,patch);
  showBillingGrace();
  const warning=modal.querySelector('.billing-plans .billing-grace');
  if(warning){
   const refreshed=billingGraceNotice(patch.graceStore,patch.paidThroughMs);
   if(refreshed)warning.replaceWith(refreshed);
   else if(expired)warning.textContent='Premium has ended. Reopen your library to check your plan.';
   else warning.remove();
  }
  await deviceRecord('mobile-mode-v1:'+session.owner,saved=>{
   requireMobileOwner(session.owner);
   if(session!==mobileAccess||saved?.mode!=='premium'||saved.paidThroughMs!==prior)
    throw Error('Plan changed during refresh.');
   return {...saved,...patch,checkedAt:session.checkedAt};
  });
 })().catch(()=>{/* Do not extend a deadline on a failed check. */});
 try{await session.renewing}finally{session.renewing=null}
}
async function refreshMobileSubscription(force=false,reopen=()=>location.reload()){
 const session=mobileAccess;
 if(!session||session.owner!==cloudUser?.uid||auth?.currentUser?.uid!==session.owner)return false;
 if(session.mode==='premium'&&session.graceStore&&!session.checking&&
    (force||Date.now()-(session.checkedAt||0)>=60000)){
  await updatePremiumDeadline(session);
  if(session!==mobileAccess||session.owner!==cloudUser?.uid||session.owner!==auth?.currentUser?.uid)return true;
 }
 const expired=session.mode==='premium'&&!activeMobilePremium(session.owner);
 if(!expired&&!session.archive)return false;
 const editing=()=>cloudBusy||modal.open||offlineSyncOwner||document.querySelector('[data-profile-editor]')?._hasUnsaved?.()||
  document.activeElement?.matches('input,textarea,select')||document.querySelector('#fullArchiveCsv:disabled')||
  typeof notificationDraft!=='undefined'&&Object.keys(notificationDraft||{}).length>0;
 if(session.checking||session.renewing||editing())return true;
 if(expired){
  session.checking=true;reopen();return true;
 }
 if(navigator.onLine===false||!force&&Date.now()-(session.checkedAt||0)<60000)return true;
 session.checking=true;session.checkedAt=Date.now();
 try{
  const current=await mobileSubscriptionCall(session.owner,'getSubscriptionAccess',{});
  if(session===mobileAccess&&!editing()&&current&&!sameArchive(session.archive,current.archive))reopen();
 }catch{
  // The last confirmed archive remains available during an outage.
 }finally{session.checking=false}
 return true;
}

// Only server reads use the connection deadline. A slow device cache should
// neither signal an outage nor write an older snapshot after a timed-out read.
async function refreshSnapshot(owner){
 const read=()=>offlineDeadline(readWatchedLibrary(owner));
 try{return await read()}catch(error){
  if(error.code==='book-sync-retry'&&cloudReady&&cloudUser?.uid===owner&&!document.hidden)return read();
  const restart=firestoreTargetConflict(error);
  if((!restart&&!networkFailure(error))||error.code==='offline-timeout'||document.hidden||
     navigator.onLine===false||!cloudReady||cloudUser?.uid!==owner)throw error;
  // Recover the same stale Firestore targets handled by the save path.
  if(restart&&sdk.disableNetwork&&sdk.enableNetwork){
   const db=store;
   try{await offlineDeadline(sdk.disableNetwork(db))}
   finally{await offlineDeadline(sdk.enableNetwork(db))}
  }else if(sdk.enableNetwork)await offlineDeadline(sdk.enableNetwork(store));
  if(document.hidden||navigator.onLine===false||!cloudReady||cloudUser?.uid!==owner)throw error;
  return read()
 }
}
function refreshWouldInterruptEdit(){
 if(modal.open&&!modal.dataset.bookDetails||document.querySelector('dialog[open] .daily-body')||document.querySelector('.home-ordering,dialog.sharing-options[open],dialog.rank-all[open],dialog.ttc-metadata-review[open]'))return true;
 const profile=document.querySelector('[data-profile-editor]');
 return !!(profile&&!profile.hidden&&profile._hasUnsaved?.()||document.activeElement?.matches('input,textarea,select'))
}
let libraryRefreshDone=null;
async function refreshCloud(force=false){
 if(document.hidden)return;
 if(globalThis.Capacitor?.isNativePlatform?.()&&await refreshMobileSubscription(force))return;
 if(yearNow!==new Date().getFullYear()&&cloudReady&&tab==='home'&&!modal.open)render();
 if(!cloudReady||cloudBusy||!cloudUser)return;
 if(!globalThis.Capacitor?.isNativePlatform?.()){
  const owner=cloudUser.uid;
  if(!webSubscriptionIsCurrent(owner)||Date.now()-webSubscriptionAccess.checkedAt>=60000){
   try{await offlineDeadline(requireWebSubscription(owner,true))}catch(error){
    if(error.code==='subscription-web-required'||!webSubscriptionIsCurrent(owner)){
     await closeExpiredWebLibrary(owner);return;
    }
   }
   if(cloudUser?.uid!==owner||cloudBusy||!cloudReady)return;
  }
 }
 if(force||typeof personalHomeOnly!=='function'||!personalHomeOnly())startConnectedCache()?.refresh(force);
 if(navigator.onLine===false){offlineCached=true;status(syncLabel());return}
 // Retry even if the user is on Add/Manage or has a dialog open. Do not
 // rerender a form or replace its in-progress inputs.
 if(pendingAdds.length||!globalThis.Capacitor?.isNativePlatform?.())await syncPendingBooks();
 if(!cloudReady||cloudBusy||offlineSyncOwner||!cloudUser||document.hidden||refreshWouldInterruptEdit())return;
 // A failed refresh must not consume the last retry. The existing timer stops
 // reading on the Account page as soon as this owner's sync is confirmed.
 const recoveringOnAccount=tab==='more'&&moreTab==='account'&&needsCloudRecovery()&&!pendingAdds.length;
 if(!force&&!recoveringOnAccount&&profileComplete(settings.userProfile)&&(tab==='more'||tab==='add'))return;
 const live=libraryWatch;
 if(live?.owner===cloudUser.uid&&!live.error&&live.books&&live.settings&&live.applied===live.revision&&
    !pendingAdds.length&&!needsCloudRecovery()&&!force)return;
 const owner=cloudUser.uid;cloudBusy=true;
 let finishRefresh;
 libraryRefreshDone=new Promise(resolve=>{finishRefresh=resolve});
 const current=()=>cloudReady&&cloudUser?.uid===owner;
 try{
  let update;
  try{update=await refreshSnapshot(owner)}
  catch(error){
   if(!current()||error.code==='book-sync-retry')return;
   if(!globalThis.Capacitor?.isNativePlatform?.()&&String(error.code||'').endsWith('permission-denied')){
    await closeExpiredWebLibrary(owner);return
   }
   if(document.hidden&&networkFailure(error)&&navigator.onLine!==false)return;
   offlineCached=networkFailure(error)||navigator.onLine===false;
   status(offlineCached?syncLabel():'Cloud sync unavailable · local books retained');
   return
  }
  if(!current()||document.hidden||refreshWouldInterruptEdit())return;
  const {data}=update;
  if(!data){
   offlineCached=navigator.onLine===false;status(syncLabel());return
  }
  if(update.watch&&(libraryWatch!==update.watch||update.revision!==update.watch.revision))return;
  const merged=mergePending(data.books,pendingAdds);
  const changed=!equal(merged,cloudBase.books)||!equal(data.settings,cloudBase.settings);
  if(changed||update.checkpoint||!update.watch)await cacheSnapshot(owner,data);
  if(!current()||document.hidden||refreshWouldInterruptEdit())return;
  offlineCached=navigator.onLine===false;
  if(update.watch&&(libraryWatch!==update.watch||update.revision!==update.watch.revision||!update.watch.books||!update.watch.settings))return;
  markLibraryRead(update);
  if(!profileComplete(data.settings.userProfile)){adopt(data);profileSetupScreen(cloudUser);return}
  if(data.settings.onboardingComplete===false){cloudReady=false;clearInterval(refreshTimer);adopt(data);onboardingScreen(cloudUser);return}
  if(changed){
   const detail=modal.open&&modal.dataset.bookDetails,prior=detail&&books.find(b=>b.id===detail);
   const scroll=modal.querySelector('.book-scroll')?.scrollTop||0;
   adopt(data);render();
   if(detail&&modal.open&&modal.dataset.bookDetails===detail){
    const book=books.find(b=>b.id===detail);
    if(!book)closeModal();
    else if(!equalCanonical(prior,book)){viewBook(detail);modal.querySelector('.book-scroll').scrollTop=scroll}
   }
  }
  status(syncLabel())
 }catch(error){
  // A local view failure is not a network failure.
  console.warn('Could not update the library view',error?.code||error?.name)
 }finally{
  if(cloudUser?.uid===owner)cloudBusy=false;
  libraryRefreshDone=null;
  finishRefresh();
 }
}
function firestoreTargetConflict(error){
 const code=error?.code;
 return (!code||code==='already-exists'||code==='firestore/already-exists')&&/\bTarget ID already exists:\s*\d+\b/i.test(error?.message||'');
}
// Metadata decisions have a narrower write set than the general book editor.
// Compare only the approved fields and the identity of this copy. Firestore can
// replay this callback, so no UI, local state or counters are changed inside it.
async function writeMetadataDecision(tx,refs,review){
 const {owner,prior,field,next,dismissal,sets,baseSets}=review;
 requireMobileOwner(owner);
 const ref=sdk.doc(refs.books,prior.id);
 const snap=await tx.get(ref);
 if(!snap.exists())return {outcome:'deleted'};
 const current=snapshotBook(snap,prior.id);
 const keys=[field];
 if(field==='genre')keys.push('genres','genreManual');
 if(field==='format')keys.push('pages','currentPage','durationMinutes','listeningMinutes','listeningPercent','narrator');
 const differs=(a,b,k)=>!equalCanonical(a[k],b[k]);
 const changed=keys.some(k=>differs(current,prior,k));
 const identity=['isbn','noISBN','asin','title','author','format','edition','publisher','published'];
 if(identity.some(k=>k!==field&&differs(current,prior,k)))return {outcome:'identity',book:current};
 // Honor a matching edit that already committed, including when a response
 // was lost. Never replace a newer competing value without a fresh decision.
 const matches=next&&keys.every(k=>!differs(current,next,k));
 if(changed&&!matches)return {outcome:'changed',book:current};
 const preferences={};
 if(sets||dismissal){
  const prefs=await tx.get(refs.settings),remote=prefs.exists()?prefs.data():{};
  if(sets){
   const existing=remote.seriesSets||[];
   if(!equalCanonical(existing,baseSets)&&!equalCanonical(existing,sets))
    return {outcome:'checklist',book:current,preferences:{seriesSets:existing}};
   preferences.seriesSets=sets;
  }
  if(dismissal){
   const saved=Array.isArray(remote.metadataDismissals)?remote.metadataDismissals:[];
   preferences.metadataDismissals=[...new Set([...saved,dismissal])].slice(-3000);
  }
 }
 requireMobileOwner(owner);
 const updated={...current},patch={};
 if(next)for(const key of keys){
  // Changes in other fields (including notes, reading progress and photos)
  // come straight from the transaction snapshot and are never sent back.
  if(!differs(current,next,key))continue;
  if(next[key]===undefined){delete updated[key];patch[key]=sdk.deleteField()}
  else updated[key]=patch[key]=next[key];
 }
 const wrote=Object.keys(patch).length>0;
 if(wrote){
  if(new TextEncoder().encode(JSON.stringify(updated)).length>900000)throw Error('Book photo data is too large. Use a smaller photo before saving.');
  tx.update(ref,patch);
 }
 if(Object.keys(preferences).length)tx.set(refs.settings,preferences,{merge:true});
 return {outcome:'saved',book:updated,preferences,wrote};
}
async function applyMetadataDecision(review,result){
 const {owner,prior}=review;
 requireMobileOwner(owner);
 const replace=rows=>result.book?rows.map(b=>b.id===prior.id?result.book:b):rows.filter(b=>b.id!==prior.id);
 books=replace(books);
 // Update the conflict baseline only for this copy. Do not mark unrelated
 // local changes as saved or advance the library's change-feed cursor.
 cloudBase.books=result.book?cloudBase.books.map(b=>b.id===prior.id?clone(result.book):b):replace(cloudBase.books);
 if(result.preferences){
  Object.assign(settings,result.preferences);
  Object.assign(cloudBase.settings,clone(result.preferences));
 }
 offlineCached=false;
 await cacheSnapshot(owner,{...cloudBase,hasSettings:true});
 requireMobileOwner(owner);
 if(result.wrote)scheduleCatalogIndex(owner);
 status(syncLabel());
 return result;
}
async function cloudSave(scanBookId=null,review=null){
 if(review&&(freeMobile()||review.owner!==cloudUser?.uid||review.owner!==auth?.currentUser?.uid))
  throw Error('Sign in to the library you are reviewing.');
 if(typeof readOnlyArchive==='function'&&readOnlyArchive())throw Error('Your annual library is read-only.');
 if(freeMobile())return saveFreeLibrary(scanBookId);
 if(!cloudReady||!cloudUser)throw Error('Sign in before saving');if(cloudBusy)throw Error('Sync in progress; please try again');const owner=cloudUser.uid;cloudBusy=true;try{
 if(globalThis.Capacitor?.isNativePlatform?.()&&mobileAccess?.mode==='premium'&&
    mobileAccess.owner===owner&&!activeMobilePremium(owner)){
  const session=mobileAccess;
  await updatePremiumDeadline(session);
  requireMobileOwner(owner);
  if(mobileAccess!==session||!activeMobilePremium(owner))throw Error('Premium access could not be confirmed. Your edit is still open.');
 }
 const refs=cloudRefs(owner);
 const before=review?null:new Map(cloudBase.books.map(b=>[b.id,b])),after=review?null:new Map(books.map(b=>[b.id,b]));
 const changes=review?[]:[...new Set([...before.keys(),...after.keys()])].filter(id=>!equal(before.get(id),after.get(id)));
 const settingChanged=!review&&!equalCanonical(settings,cloudBase.settings);
 const basePreferences=settingChanged?clone(cloudBase.settings):null,editedPreferences=settingChanged?clone(settings):null;
 let mergedPreferences=editedPreferences;
 if(changes.length>400)throw Error('Too many changes at once; import in smaller batches');for(const id of changes){if(after.has(id)&&new TextEncoder().encode(JSON.stringify(after.get(id))).length>900000)throw Error('Book photo data is too large; use smaller photographs')}if(changes.length&&!settingChanged&&changes.every(id=>!before.has(id)&&after.has(id))){await queueBookAdditions(owner,changes.map(id=>after.get(id)));return}if(pendingAdds.length||offlineSyncOwner)throw Error('New books are waiting to sync. Editing existing records requires a connection and completed sync');status('Saving to cloud…',{working:true});const recover=async({restartWatch=false}={})=>{if(cloudUser?.uid!==owner||auth?.currentUser&&auth.currentUser.uid!==owner)throw Error('Account changed.');if(auth?.currentUser?.getIdToken)await offlineDeadline(auth.currentUser.getIdToken(true));if(restartWatch&&typeof sdk.disableNetwork==='function'&&typeof sdk.enableNetwork==='function'){
 try{await offlineDeadline(sdk.disableNetwork(store))}
 finally{await offlineDeadline(sdk.enableNetwork(store))}
}else if(typeof sdk.enableNetwork==='function')await offlineDeadline(sdk.enableNetwork(store));const access=await offlineDeadline(sdk.getDocFromServer(sdk.doc(store,'approvedUsers',owner)));if(cloudUser?.uid!==owner||auth?.currentUser&&auth.currentUser.uid!==owner)throw Error('Account changed.');if(!access.exists()||access.data()?.enabled!==true)throw Object.assign(Error('Account is not approved'),{code:'permission-denied'});offlineCached=false};let retried=false,result;
 const saveTransaction=()=>sdk.runTransaction(store,async tx=>{
  if(review)return writeMetadataDecision(tx,refs,review);
  if(cloudUser?.uid!==owner||auth?.currentUser&&auth.currentUser.uid!==owner)throw Error('Account changed.');const rows=await Promise.all(changes.map(id=>tx.get(sdk.doc(refs.books,id))));const pref=settingChanged?await tx.get(refs.settings):null;rows.forEach((snap,i)=>{const id=changes[i], current=snap.exists()?snapshotBook(snap,id):undefined;if(!equalCanonical(current,before.get(id))&&!(retried&&equalCanonical(current,after.get(id))))throw Error('This book changed on another device. Refresh before editing again')});if(pref)mergedPreferences=mergePreferenceChanges(basePreferences,editedPreferences,{...defaults(),...(pref.exists()?pref.data():{})});changes.forEach(id=>{const ref=sdk.doc(refs.books,id);if(after.has(id))tx.set(ref,clone(after.get(id)));else tx.delete(ref)});if(settingChanged)tx.set(refs.settings,clone(mergedPreferences))});try{
 if(offlineCached||navigator.onLine===false){status('Reconnecting to cloud…');await recover()}
 result=await saveTransaction();
}catch(error){
 const restartWatch=firestoreTargetConflict(error);
 if((!restartWatch&&!networkFailure(error))||cloudUser?.uid!==owner)throw error;
 status('Reconnecting and retrying save…',{working:true});
 await recover({restartWatch});
 retried=true;
 result=await saveTransaction();
}
 if(review)return await applyMetadataDecision(review,result);
 if(cloudUser?.uid===owner){offlineCached=false;if(settingChanged)settings=clone(mergedPreferences);await cacheSnapshot(owner,{books,settings,hasSettings:true});cloudBase={books:clone(books),settings:clone(settings)};if(changes.length)scheduleCatalogIndex(owner);status(syncLabel())}}catch(e){if(cloudUser?.uid===owner){if(networkFailure(e))offlineCached=true;status(pendingAdds.length?syncLabel():'Not Synced')}throw e}finally{if(cloudUser?.uid===owner)cloudBusy=false}}
function equalCanonical(a,b){const norm=x=>Array.isArray(x)?x.map(norm):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,norm(x[k])])):x;return equal(norm(a),norm(b))}
function mergePreferenceChanges(base,local,remote,path=[]){
 const copy=x=>x===undefined?undefined:clone(x);
 if(equalCanonical(local,base))return copy(remote);
 if(equalCanonical(remote,base)||equalCanonical(local,remote))return copy(local);
 const record=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
 if((base===undefined||record(base))&&record(local)&&record(remote)){
  const keys=new Set([...Object.keys(base||{}),...Object.keys(local),...Object.keys(remote)]);
  return Object.fromEntries([...keys].map(k=>[k,mergePreferenceChanges(base?.[k],local[k],remote[k],[...path,k])]).filter(([,v])=>v!==undefined))
 }
 throw Error('The Same Preference Changed On Another Device ('+path.join(' / ')+'). Your Edit Was Not Overwritten. Review That Preference Before Saving Again.');
}

async function importLegacy(){if(!legacy?.books?.length||!cloudReady||cloudBusy)return;if(pendingAdds.length||offlineSyncOwner)return alert('Sync pending books before importing.');if(!confirm('Import '+legacy.books.length+' local records into this signed-in account? Existing cloud records with the same ID will not be overwritten.'))return;cloudBusy=true;status('Importing local books…',{working:true});try{const refs=cloudRefs();let added=0;for(let i=0;i<legacy.books.length;i+=50){const batch=legacy.books.slice(i,i+50);for(const b of batch){if(new TextEncoder().encode(JSON.stringify(b)).length>900000)throw Error('A local book has oversized photographs; export a backup and reduce them before retrying')}const n=await sdk.runTransaction(store,async tx=>{const snaps=await Promise.all(batch.map(b=>tx.get(sdk.doc(refs.books,b.id))));let count=0;batch.forEach((b,j)=>{if(!snaps[j].exists()){tx.set(sdk.doc(refs.books,b.id),withoutRetiredBookFields(clone(b)));count++}});return count});added+=n}await sdk.runTransaction(store,async tx=>{const p=await tx.get(refs.settings);if(!p.exists())tx.set(refs.settings,{...defaults(),...clone(legacy.settings||{})})});adopt(await pullCloud());scheduleCatalogIndex(cloudUser?.uid);render();status('Cloud synced');toast(added+' local books imported. Original local backup retained.')}catch(e){status('Import incomplete — safe to retry');alert(e.message)}finally{cloudBusy=false}}

let enrollmentPending=false;
const registrationModes={closed:'Closed',invite:'Invitation only',approval:'Administrator approval',open:'Open registration'};
const registrationRef=()=>sdk.doc(store,'appConfig','registration');
async function readRegistration(){try{const s=await sdk.getDocFromServer(registrationRef());const mode=s.data()?.mode;return Object.hasOwn(registrationModes,mode)?mode:'invite'}catch{return null}}
async function enrollAccount(user) {
  if (!user.emailVerified || !user.email) return 'verify';
  const mode = await readRegistration();
  if (!mode) return 'unavailable';
  if (mode === 'closed') return 'closed';
  const email = normalizedEmail(user.email);
  if (mode === 'open') {
    const approval = sdk.doc(store, 'approvedUsers', user.uid);
    try {
      return await sdk.runTransaction(store, async tx => {
        const existing = await tx.get(approval);
        if (existing.exists()) return existing.data().enabled === true ? 'accepted' : 'suspended';
        tx.set(approval, {enabled:true, email, joinedAt:sdk.serverTimestamp()});
        return 'accepted';
      });
    } catch (error) {
      if (error.code === 'permission-denied') return 'unavailable';
      throw error;
    }
  }
  const f = await firebaseModule('functions');
  const claim = f.httpsCallable(f.getFunctions(sdk.getApp(), 'us-central1'), 'claimTesterApproval');
  const result = (await claim({requestAccess:true})).data?.status;
  if (result !== 'unlisted') return ['accepted','closed','suspended','verify','pending','declined'].includes(result) ? result : 'unavailable';
  if (mode === 'approval') {
    const ref = sdk.doc(store, 'accessRequests', user.uid);
    try {
      return await sdk.runTransaction(store, async tx => {
        const existing = await tx.get(ref);
        if (existing.exists()) return existing.data().status === 'declined' ? 'declined' : 'pending';
        tx.set(ref, {email, status:'pending', requestedAt:sdk.serverTimestamp()});
        return 'pending';
      });
    } catch (error) {
      if (error.code === 'permission-denied') return 'unavailable';
      throw error;
    }
  }
  return 'unlisted';
}
const invitationEmail=()=>new URL(location.href).searchParams.get('invite')||'';
const normalizedEmail=v=>String(v||'').trim().toLowerCase();

function passwordFields(){return '<label>New Password</label><input name="newPassword" type="password" minlength="8" required autocomplete="new-password"><label>Confirm Password</label><input name="confirmPassword" type="password" minlength="8" required autocomplete="new-password"><label class="check"><input name="showPasswords" type="checkbox"> Show passwords</label><p class="muted" data-password-feedback role="status"></p>'}
function bindPasswordFields(form){const p=form.elements.newPassword,c=form.elements.confirmPassword,b=form.querySelector('button[type="submit"],button:not([type])'),msg=form.querySelector('[data-password-feedback]');function update(){const match=p.value===c.value;const valid=p.value.length>=8&&match;c.setCustomValidity(match?'':'Passwords do not match');msg.textContent=!p.value?'Use at least 8 characters.':p.value.length<8?'Use at least 8 characters.':!c.value?'Confirm your password.':match?'Passwords match.':'Passwords do not match.';b.disabled=!valid;return valid}p.oninput=c.oninput=update;form.elements.showPasswords.onchange=e=>{p.type=c.type=e.target.checked?'text':'password'};update();return update}
async function authActionScreen(params){$('#nav').innerHTML='';const root=$('#app'),mode=params.get('mode'),code=params.get('oobCode');const done=(message)=>{root.replaceChildren();const card=document.createElement('div');card.className='card';const p=document.createElement('p');p.textContent=message;const link=document.createElement('a');link.href=location.pathname;link.textContent='Return to sign in';card.append(p,link);root.append(card)};if(!code){done('This account link is invalid. Request a new email.');return}
 if(mode==='verifyEmail'){try{await sdk.applyActionCode(auth,code);done('Email verified. Return to the application and sign in.')}catch(e){done('This verification link is expired, invalid or already used. Try signing in or request a new verification email.')}return}
 if(mode!=='resetPassword'){done('This account action is not supported here. Contact support for help.');return}
 try{await sdk.verifyPasswordResetCode(auth,code)}catch(e){done('This password reset link is invalid or expired. Request a new password reset email.');return}
 root.innerHTML='<h2>The Thousandth Chapter</h2><div class="card"><h3>Reset Your Password</h3><form id="resetForm">'+passwordFields()+'<p><button type="submit" data-confirm-action>Reset Password</button></p></form><p id="resetResult" role="status"></p></div>';const form=$('#resetForm'),validate=bindPasswordFields(form);form.onsubmit=async e=>{e.preventDefault();if(!validate())return;const btn=form.querySelector('button');btn.disabled=true;try{await sdk.confirmPasswordReset(auth,code,form.elements.newPassword.value);done('Password reset successfully. Return to sign in with your new password.')}catch(err){$('#resetResult').textContent='Unable to reset password. '+(err.code||err.message);validate()}}
}
function onboardingScreen(user){const root=$('#app');$('#nav').innerHTML='';document.querySelector('header small').textContent='My Personal Library';root.innerHTML='<h2>Welcome to The Thousandth Chapter</h2><div class="card"><h3>Make It Yours</h3><p>Your next chapter begins here. Personalize now or skip and change your settings later.</p><form id="onboardForm"><label>Library Name</label><input name="libraryName" maxlength="100" required value="My Personal Library"><label>Physical Book Collection Goal</label><input name="ownershipGoal" type="number" min="1" max="100000" required value="1000"><label>Annual Reading Goal</label><input name="readingGoal" type="number" min="1" max="10000" required value="50"><label>Theme</label><select name="theme">'+Object.keys(themes).map(k=>'<option value="'+k+'">'+(k==='Classic'?'Classic Library':k)+'</option>').join('')+'</select><div id="onboardSwatches" class="row"></div><p><button type="submit" data-confirm-action>Start My Library</button> <button type="button" class="secondary" id="onboardSkip">Skip for Now</button></p></form><p id="onboardStatus" role="status"></p><button class="secondary" id="onboardLogout">Sign Out</button></div>';const f=$('#onboardForm');function preview(){const theme=f.elements.theme.value;applyTheme({theme},false);$('#onboardSwatches').innerHTML=themes[theme].map(c=>'<span style="display:inline-block;width:30px;height:25px;border:1px solid var(--gold);border-radius:5px;background:'+c+'"></span>').join('')}f.elements.theme.onchange=preview;preview();
 async function finish(skip){if(cloudBusy||cloudUser?.uid!==user.uid)return;cloudBusy=true;const btns=root.querySelectorAll('button');btns.forEach(b=>b.disabled=true);try{const ref=sdk.doc(store,'users',user.uid,'preferences','library');const next={libraryName:skip?'My Personal Library':f.elements.libraryName.value.trim()||'My Personal Library',ownershipGoal:skip?1000:Number(f.elements.ownershipGoal.value),goals:{[new Date().getFullYear()]:skip?50:Number(f.elements.readingGoal.value)},theme:skip?'Classic':f.elements.theme.value,onboardingComplete:true};await sdk.runTransaction(store,async tx=>{const s=await tx.get(ref);if(s.exists()&&s.data().onboardingComplete!==false)return;tx.set(ref,{...s.data(),...next},{merge:true})});if(cloudUser?.uid!==user.uid)return;adopt(await pullCloud());await cacheSnapshot(user.uid,{books,settings,hasSettings:true});if(cloudUser?.uid!==user.uid)return;cloudReady=true;tab=new URLSearchParams(location.search).get('section')==='sharing'?'more':'home';if(tab==='more')moreTab='sharing';status('Cloud synced');render();initializeNativePush();clearInterval(refreshTimer);refreshTimer=setInterval(()=>refreshCloud(),15000)}catch(e){$('#onboardStatus').textContent='Unable to save setup: '+e.message;btns.forEach(b=>b.disabled=false)}finally{cloudBusy=false}}
 f.onsubmit=e=>{e.preventDefault();finish(false)};$('#onboardSkip').onclick=()=>finish(true);$('#onboardLogout').onclick=()=>signOutAccount();
}

function registrationControls(){
 const el = document.createElement('section');
 el.className = 'card';
 el.innerHTML = '<h3>Create Account</h3><p data-registration-status role="status">Checking registration availability…</p>' +
   '<form hidden><label>Email Address<input name="email" type="email" required autocomplete="email" autocapitalize="none"></label>' +
   passwordFields() + '<p><button type="submit" data-confirm-action>Create Account</button></p></form>';
 $('#app').append(el);
 const form = el.querySelector('form'), status = el.querySelector('[data-registration-status]');
 const validate = bindPasswordFields(form);let signupBusy=false;
 form.elements.email.value = invitationEmail();
 let registrationMode;
 const showAvailability=()=>{
  const enabled=featureAvailable('emailPassword');el.hidden=!enabled;
  if(!enabled){form.hidden=true;status.textContent='';return}
  if(registrationMode===undefined){form.hidden=true;status.textContent='Checking registration availability…';return}
  if(!registrationMode){form.hidden=true;status.textContent='Unable to check registration. Reopen the app when connected.';return}
  form.hidden=registrationMode==='closed';
  status.textContent=registrationMode==='closed'?'Registration is closed. Existing members can sign in above.':
   registrationMode==='approval'?'Create and verify your account to request beta access.':
   registrationMode==='invite'?'Create and verify your account. If not already approved, your access request will be sent to the administrator.':
   'Create and verify your account to start your library.';
 };
 bindFeatureAvailabilityView(el,showAvailability);showAvailability();
 readRegistration().then(mode => {
   if (!el.isConnected) return;
   registrationMode=mode;showAvailability();
 });
 form.onsubmit=async e=>{e.preventDefault();if(signupBusy||enrollmentPending||!validate())return;const email=normalizedEmail(form.elements[0].value),password=form.elements.newPassword.value,btn=form.querySelector('button');if(/@(example\.(com|net|org)|[^@]+\.(test|invalid|localhost))$/i.test(email)){status.textContent='Enter a real email address to register.';return}signupBusy=true;btn.disabled=true;
 try{await requireFeatureAvailable('emailPassword');if(auth.currentUser)throw Error('An account is already signed in.');if(!el.isConnected){signupBusy=false;return}}catch(error){status.textContent=error.message;signupBusy=false;validate();return}
 enrollmentPending=true;
 try{const result=await sdk.createUserWithEmailAndPassword(auth,email,password);try{await accountEmail('verify');verificationScreen(result.user,'Verification email requested. Check your inbox and spam.',true)}catch(err){verificationScreen(result.user,'Account created, but verification email request failed: '+(err.code||err.message))}}
 catch(err){if(auth.currentUser&&!cloudReady)await signOutAccount().catch(()=>{});loginScreen(err.code==='auth/email-already-in-use'?'An account already exists. Sign in with your original method.': 'Registration could not finish: '+(err.code||err.message));}
 finally{enrollmentPending=false;signupBusy=false;validate()}};
}
function profilePhotoValid(v){return typeof v==='string'&&v.length<=24000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(v)}
// Profile values use ISO 639-1. Open Library searches use the bibliographic
// ISO 639-2 code. Accept the terminology code too when a source supplies one.
const bookLanguages=[
 ['ab','Abkhazian','abk'],['aa','Afar','aar'],['af','Afrikaans','afr'],['ak','Akan','aka'],
 ['sq','Albanian','alb','sqi'],['am','Amharic','amh'],['ar','Arabic','ara'],['an','Aragonese','arg'],
 ['hy','Armenian','arm','hye'],['as','Assamese','asm'],['av','Avaric','ava'],['ae','Avestan','ave'],
 ['ay','Aymara','aym'],['az','Azerbaijani','aze'],['bm','Bambara','bam'],['ba','Bashkir','bak'],
 ['eu','Basque','baq','eus'],['be','Belarusian','bel'],['bn','Bengali','ben'],['bh','Bihari','bih'],
 ['bi','Bislama','bis'],['bs','Bosnian','bos'],['br','Breton','bre'],['bg','Bulgarian','bul'],
 ['my','Burmese','bur','mya'],['ca','Catalan','cat'],['ch','Chamorro','cha'],['ce','Chechen','che'],
 ['ny','Chichewa','nya'],['zh','Chinese','chi','zho'],['cu','Church Slavic','chu'],['cv','Chuvash','chv'],
 ['kw','Cornish','cor'],['co','Corsican','cos'],['cr','Cree','cre'],['hr','Croatian','hrv'],
 ['cs','Czech','cze','ces'],['da','Danish','dan'],['dv','Divehi','div'],['nl','Dutch','dut','nld'],
 ['dz','Dzongkha','dzo'],['en','English','eng'],['eo','Esperanto','epo'],['et','Estonian','est'],
 ['ee','Ewe','ewe'],['fo','Faroese','fao'],['fj','Fijian','fij'],['fi','Finnish','fin'],
 ['fr','French','fre','fra'],['ff','Fulah','ful'],['gl','Galician','glg'],['lg','Ganda','lug'],
 ['ka','Georgian','geo','kat'],['de','German','ger','deu'],['el','Greek','gre','ell'],['gn','Guarani','grn'],
 ['gu','Gujarati','guj'],['ht','Haitian Creole','hat'],['ha','Hausa','hau'],['he','Hebrew','heb'],
 ['hz','Herero','her'],['hi','Hindi','hin'],['ho','Hiri Motu','hmo'],['hu','Hungarian','hun'],
 ['is','Icelandic','ice','isl'],['io','Ido','ido'],['ig','Igbo','ibo'],['id','Indonesian','ind'],
 ['ia','Interlingua','ina'],['ie','Interlingue','ile'],['iu','Inuktitut','iku'],['ik','Inupiaq','ipk'],
 ['ga','Irish','gle'],['it','Italian','ita'],['ja','Japanese','jpn'],['jv','Javanese','jav'],
 ['kl','Kalaallisut','kal'],['kn','Kannada','kan'],['kr','Kanuri','kau'],['ks','Kashmiri','kas'],
 ['kk','Kazakh','kaz'],['km','Khmer','khm'],['ki','Kikuyu','kik'],['rw','Kinyarwanda','kin'],
 ['kv','Komi','kom'],['kg','Kongo','kon'],['ko','Korean','kor'],['kj','Kuanyama','kua'],
 ['ku','Kurdish','kur'],['ky','Kyrgyz','kir'],['lo','Lao','lao'],['la','Latin','lat'],
 ['lv','Latvian','lav'],['li','Limburgan','lim'],['ln','Lingala','lin'],['lt','Lithuanian','lit'],
 ['lu','Luba-Katanga','lub'],['lb','Luxembourgish','ltz'],['mk','Macedonian','mac','mkd'],['mg','Malagasy','mlg'],
 ['ms','Malay','may','msa'],['ml','Malayalam','mal'],['mt','Maltese','mlt'],['gv','Manx','glv'],
 ['mr','Marathi','mar'],['mh','Marshallese','mah'],['mn','Mongolian','mon'],['mi','Māori','mao','mri'],
 ['na','Nauru','nau'],['nv','Navajo','nav'],['ng','Ndonga','ndo'],['ne','Nepali','nep'],
 ['nd','North Ndebele','nde'],['se','Northern Sami','sme'],['no','Norwegian','nor'],['nb','Norwegian Bokmål','nob'],
 ['nn','Norwegian Nynorsk','nno'],['oc','Occitan','oci'],['or','Odia','ori'],['oj','Ojibwa','oji'],
 ['om','Oromo','orm'],['os','Ossetian','oss'],['pi','Pali','pli'],['ps','Pashto','pus'],
 ['fa','Persian','per','fas'],['pl','Polish','pol'],['pt','Portuguese','por'],['pa','Punjabi','pan'],
 ['qu','Quechua','que'],['ro','Romanian','rum','ron'],['rm','Romansh','roh'],['rn','Rundi','run'],
 ['ru','Russian','rus'],['sm','Samoan','smo'],['sg','Sango','sag'],['sa','Sanskrit','san'],
 ['sc','Sardinian','srd'],['gd','Scottish Gaelic','gla'],['sr','Serbian','srp'],['sn','Shona','sna'],
 ['ii','Sichuan Yi','iii'],['sd','Sindhi','snd'],['si','Sinhala','sin'],['sk','Slovak','slo','slk'],
 ['sl','Slovenian','slv'],['so','Somali','som'],['nr','South Ndebele','nbl'],['st','Southern Sotho','sot'],
 ['es','Spanish','spa'],['su','Sundanese','sun'],['sw','Swahili','swa'],['ss','Swati','ssw'],
 ['sv','Swedish','swe'],['tl','Tagalog','tgl'],['ty','Tahitian','tah'],['tg','Tajik','tgk'],
 ['ta','Tamil','tam'],['tt','Tatar','tat'],['te','Telugu','tel'],['th','Thai','tha'],
 ['bo','Tibetan','tib','bod'],['ti','Tigrinya','tir'],['to','Tongan','ton'],['ts','Tsonga','tso'],
 ['tn','Tswana','tsn'],['tr','Turkish','tur'],['tk','Turkmen','tuk'],['tw','Twi','twi'],
 ['uk','Ukrainian','ukr'],['ur','Urdu','urd'],['ug','Uyghur','uig'],['uz','Uzbek','uzb'],
 ['ve','Venda','ven'],['vi','Vietnamese','vie'],['vo','Volapük','vol'],['wa','Walloon','wln'],
 ['cy','Welsh','wel','cym'],['fy','Western Frisian','fry'],['wo','Wolof','wol'],['xh','Xhosa','xho'],
 ['yi','Yiddish','yid'],['yo','Yoruba','yor'],['za','Zhuang','zha'],['zu','Zulu','zul']
];
const catalogLanguage=new Map(),languageAliases=new Map();
for(const [code,name,bibliographic,alternate] of bookLanguages){
 catalogLanguage.set(code,{name,bibliographic});
 for(const alias of [code,name.toLowerCase(),bibliographic,alternate])if(alias)languageAliases.set(alias,code);
}
function preferredBookLanguage(prefs){
 return catalogLanguage.has(prefs?.recommendationLanguage)?prefs.recommendationLanguage:'en';
}
function editionLanguageCode(value){
 if(Array.isArray(value)){
  const codes=new Set(value.map(editionLanguageCode));
  return codes.size===1?[...codes][0]:'';
 }
 if(typeof value!=='string')return '';
 const key=value.trim().toLowerCase().replace(/^\/languages\//,'');
 return languageAliases.get(key)||'';
}
function bookLanguageField(prefs){
 const selected=preferredBookLanguage(prefs);
 return '<label class="profile-language">Book Language <span aria-hidden="true">*</span>'+
  '<select name="recommendationLanguage" data-recommendation-language required aria-describedby="bookLanguageHint">'+
  bookLanguages.map(([code,name])=>'<option value="'+code+'"'+(selected===code?' selected':'')+'>'+esc(name)+'</option>').join('')+
  '</select></label>';
}
const bookLanguageHint='<small id="bookLanguageHint">Book Language only affects Recommended for You.</small>';
function profileComplete(p){return typeof p?.firstName==='string'&&p.firstName.trim().length>0&&p.firstName.trim().length<=60&&typeof p?.lastName==='string'&&p.lastName.trim().length>0&&p.lastName.trim().length<=60}
function profileName(p){return profileComplete(p)?p.firstName.trim()+' '+p.lastName.trim():''}
function profilePrefill(user,p){
 if(profileComplete(p))return {firstName:p.firstName,lastName:p.lastName,photo:profilePhotoValid(p.photo)?p.photo:''};
 const parts=String(user?.displayName||'').trim().split(/\s+/).filter(Boolean);
 return {firstName:(parts.shift()||'').slice(0,60),lastName:parts.join(' ').slice(0,60),photo:''};
}
function profileAvatar(p){const el=document.createElement('span');el.className='profile-avatar';if(profilePhotoValid(p?.photo)){const img=document.createElement('img');img.src=p.photo;img.alt='';el.append(img)}else{el.textContent=profileComplete(p)?Array.from(p.firstName.trim())[0]+Array.from(p.lastName.trim())[0]:'●';el.setAttribute('aria-hidden','true')}return el}
async function takeProfileSelfie(){
 const {dialog,result,finish}=openPhotoDialog('Take Selfie','<div class="selfie"><video muted autoplay playsinline></video><img hidden alt="Your selfie"><p role="status">Opening front camera…</p><div class="row"><button disabled data-capture>Take Photo</button><button class="secondary" hidden data-retake>Retake</button><button hidden data-use>Use Photo</button></div></div>');
 const find=s=>dialog.querySelector(s),video=find('video'),preview=find('img'),capture=find('[data-capture]'),retake=find('[data-retake]'),use=find('[data-use]'),info=find('[role=status]');
 let stream,photo;
 function stop(){stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null}
 const hide=()=>{if(document.hidden)finish()};
 document.addEventListener('visibilitychange',hide);
 result.finally(()=>{stop();document.removeEventListener('visibilitychange',hide)});
 async function start(){
  capture.disabled=true;capture.hidden=false;retake.hidden=use.hidden=preview.hidden=true;video.hidden=false;
  info.textContent='Opening front camera…';
  try{
   stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{exact:'user'}},audio:false});
   if(!dialog.open){stop();return}
   if(stream.getVideoTracks()[0]?.getSettings?.().facingMode==='environment')throw Error();
   video.srcObject=stream;await video.play();capture.disabled=false;info.textContent='';
  }catch{
   stop();video.hidden=capture.hidden=true;retake.hidden=false;retake.textContent='Try Again';
   info.textContent='Front camera unavailable. Check camera permissions or choose a photo.';
  }
 }
 capture.onclick=async()=>{
  if(!video.videoWidth||!video.videoHeight)return;
  capture.disabled=true;
  const c=document.createElement('canvas'),side=Math.min(video.videoWidth,video.videoHeight);
  c.width=c.height=Math.min(800,side);
  c.getContext('2d').drawImage(video,(video.videoWidth-side)/2,(video.videoHeight-side)/2,side,side,0,0,c.width,c.height);
  stop();preview.src=c.toDataURL('image/jpeg',.9);
  photo=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.9));
  video.hidden=capture.hidden=true;preview.hidden=retake.hidden=use.hidden=false;retake.textContent='Retake';
 };
 use.onclick=()=>finish(photo);retake.onclick=start;start();
 return result;
}
function resizeProfilePhoto(file){
 return new Promise((resolve,reject)=>{
  if(!file||!file.type.startsWith('image/')||file.size>20*1024*1024){reject(Error('Choose an image smaller than 20 MB.'));return}
  const img=new Image(),url=URL.createObjectURL(file);
  img.onerror=()=>{URL.revokeObjectURL(url);reject(Error('Unsupported image.'))};
  img.onload=()=>{try{const c=document.createElement('canvas');c.width=c.height=160;const ctx=c.getContext('2d'),n=Math.min(img.naturalWidth,img.naturalHeight);ctx.fillStyle='#fff';ctx.fillRect(0,0,160,160);ctx.drawImage(img,(img.naturalWidth-n)/2,(img.naturalHeight-n)/2,n,n,0,0,160,160);for(const q of [.82,.65,.48,.32]){const v=c.toDataURL('image/jpeg',q);if(profilePhotoValid(v)){resolve(v);return}}throw Error('Photo could not be compressed.')}catch(e){reject(e)}finally{URL.revokeObjectURL(url)}};img.src=url;
 });
}
async function saveUserProfile(user,profile,recommendationLanguage){
 if(!catalogLanguage.has(recommendationLanguage))throw Error('Choose a book language.');
 if(!profileComplete(profile)||typeof profile.photo!=='string'||(profile.photo&&!profilePhotoValid(profile.photo)))throw Error('Enter your first and last name and a valid optional photo.');
 if(cloudUser?.uid!==user.uid||auth.currentUser?.uid!==user.uid)throw Error('Account changed.');
 if(navigator.onLine===false)throw Error('Connect to the internet to save your profile.');
 const clean={firstName:profile.firstName.trim(),lastName:profile.lastName.trim(),photo:profile.photo},ref=cloudRefs(user.uid).settings;
 const changes={userProfile:clean,recommendationLanguage};
 await sdk.runTransaction(store,async tx=>{await tx.get(ref);if(cloudUser?.uid!==user.uid||auth.currentUser?.uid!==user.uid)throw Error('Account changed.');tx.set(ref,changes,{merge:true})});
 if(cloudUser?.uid!==user.uid||auth.currentUser?.uid!==user.uid)throw Error('Account changed.');
 Object.assign(settings,changes);Object.assign(cloudBase.settings,clone(changes));
 // Update only the cache profile, not potentially stale library settings or pending additions.
 await offlineRecord(user.uid,r=>{if(r.snapshot?.settings)Object.assign(r.snapshot.settings,clone(changes));return r}).catch(()=>{});
 return clean;
}
function buildProfileForm(user,setup=false){
 const d=document.createElement('div');d.className='card profile-card';
 d.innerHTML='<h3>'+ (setup?'Create Your Profile':'My Profile')+'</h3><p>Your first name, last name and book language are required. Your photo is optional. Your name and photo are visible to the beta administrator, your library connections and people you invite to view your library.</p><form class="profile-form"><div class="profile-photo-row"><div class="profile-preview"></div><div class="profile-actions"><label class="profile-photo-picker secondary">Choose Photo<input name="photoFile" type="file" accept="image/*"></label><button type="button" class="secondary" data-selfie>Take Selfie</button><button type="button" class="secondary" data-remove-photo data-destructive-action>Remove Photo</button></div></div><div class="profile-name-row"><label>First Name <span aria-hidden="true">*</span><input name="firstName" autocomplete="given-name" maxlength="60" required></label><label>Last Name <span aria-hidden="true">*</span><input name="lastName" autocomplete="family-name" maxlength="60" required></label></div>'+bookLanguageField(settings)+bookLanguageHint+'<p role="alert" class="profile-message"></p><div class="profile-submit-actions"><button type="submit" class="primary" data-confirm-action>'+(setup?'Continue':'Save Profile')+'</button></div></form>';
 const f=d.querySelector('form'),p=profilePrefill(user,settings.userProfile),msg=f.querySelector('.profile-message'),remove=f.querySelector('[data-remove-photo]'),submit=f.querySelector('[type="submit"]');
 let photo=p.photo,photoJob=0;f.elements.firstName.value=p.firstName;f.elements.lastName.value=p.lastName;
 function preview(){f.querySelector('.profile-preview').replaceChildren(profileAvatar({firstName:f.elements.firstName.value,lastName:f.elements.lastName.value,photo}));remove.disabled=!photo}
 f.elements.firstName.oninput=preview;f.elements.lastName.oninput=preview;preview();
 const loadPhoto=async file=>{const job=++photoJob;submit.disabled=true;msg.textContent='';try{const v=await resizeProfilePhoto(file);if(job===photoJob){photo=v;preview()}}catch(e){if(job===photoJob)msg.textContent=e.message}finally{if(job===photoJob)submit.disabled=false}};
 f.querySelector('[data-selfie]').onclick=async()=>{const file=await takeProfileSelfie();if(file&&d.isConnected)loadPhoto(file)};
 f.elements.photoFile.onchange=()=>{const file=f.elements.photoFile.files[0];f.elements.photoFile.value='';if(file)loadPhoto(file)};
 remove.onclick=()=>{photoJob++;photo='';submit.disabled=false;preview()};
 // Offer the provider picture only by explicit choice; re-encode locally instead of sharing a tracking URL.
 const providerPhoto=String(user.photoURL||'');
 if(setup&&/^https:\/\/lh[0-9]+\.googleusercontent\.com\//.test(providerPhoto)){
  const use=document.createElement('button');use.type='button';use.className='secondary';use.textContent='Use Google Photo';f.querySelector('.profile-actions').append(use);
  use.onclick=async()=>{const job=++photoJob;submit.disabled=true;use.disabled=true;msg.textContent='';try{const r=await fetch(providerPhoto,{referrerPolicy:'no-referrer',credentials:'omit'});if(!r.ok)throw Error();const b=await r.blob();if(job===photoJob)await loadPhoto(b)}catch{if(job===photoJob)msg.textContent='Google photo unavailable. Choose a photo instead.'}finally{use.disabled=false;if(job===photoJob)submit.disabled=false}};
 }
 f.onsubmit=async e=>{e.preventDefault();if(cloudBusy||submit.disabled)return;const next={firstName:f.elements.firstName.value.trim(),lastName:f.elements.lastName.value.trim(),photo};if(!profileComplete(next)){msg.textContent='Enter your first and last name.';return}
  cloudBusy=true;submit.disabled=true;f.elements.photoFile.disabled=true;remove.disabled=true;msg.textContent='';
  try{await saveUserProfile(user,next,f.elements.recommendationLanguage.value);if(cloudUser?.uid!==user.uid)return;cloudBusy=false;if(setup){if(settings.onboardingComplete===false)onboardingScreen(user);else await completeLibraryStartup(user)}else{toast('Profile saved','success');render()}}
  catch(e){msg.textContent=e.message||'Profile could not be saved.'}
  finally{if(cloudUser?.uid===user.uid)cloudBusy=false;submit.disabled=false;f.elements.photoFile.disabled=false;remove.disabled=false}
 };
 return d;
}
function profileSetupScreen(user){
 cloudReady=false;clearInterval(refreshTimer);$('#nav').innerHTML='';applyTheme();const root=$('#app');root.innerHTML='<h2>Welcome to The Thousandth Chapter</h2>';const d=buildProfileForm(user,true);root.append(d);const logout=document.createElement('button');logout.type='button';logout.className='secondary';logout.textContent='Sign Out';logout.onclick=()=>signOutAccount();d.querySelector('.profile-submit-actions').append(logout);
}
function profilePanel(){if(cloudUser)$('#app').append(buildProfileForm(cloudUser))}
async function completeLibraryStartup(user,fromCache=false){
 if(!fromCache)await cacheSnapshot(user.uid,{books:books.filter(b=>!pendingAdds.some(x=>x.id===b.id)),settings,hasSettings:true});
 if(cloudUser?.uid!==user.uid)return;
 cloudReady=true;startConnectedCache();tab=new URLSearchParams(location.search).get('section')==='sharing'?'more':'home';if(tab==='more')moreTab='sharing';
 if(fromCache)status('Checking for library updates…',{working:true});else status(syncLabel());
 render();initializeNativePush();clearInterval(refreshTimer);refreshTimer=setInterval(()=>refreshCloud(),15000);
 scheduleCatalogIndex(user.uid);
 if(pendingAdds.length)syncPendingBooks();if(legacy?.books?.length)toast('Existing local books available to import under Manage.');
}
function bindFeatureAvailabilityAdmin(container,{user,current,request,adminBusy=()=>false}){
 const choices=[['emailPassword','Email / Password'],['google','Google'],['apple','Apple'],['facebook','Facebook'],['replacementLookup','Replacement Value Lookup']];
 if(!isBetaOwner(user))return {refresh:async()=>{},sync:()=>{}};
 container.innerHTML='<h4>Feature Availability</h4><p>These switches control sign-in and replacement-value lookup availability. Complete the required service setup before enabling Facebook or Replacement Value Lookup. Turning a feature off does not delete accounts or sign out users who are already signed in. Existing approved accounts must keep an enabled sign-in method.</p><form data-feature-form>'+choices.map(([key,label])=>'<label class="check"><input type="checkbox" name="'+key+'" disabled> '+label+'</label>').join('')+'<div class="row"><button type="submit" data-confirm-action disabled>Save Feature Settings</button><button type="button" class="secondary" data-feature-refresh>Refresh Settings</button></div><p data-feature-status role="status" aria-live="polite">Open Admin Panel to load saved feature settings.</p></form>';
 const form=container.querySelector('[data-feature-form]'),save=form.querySelector('[type="submit"]'),refresh=form.querySelector('[data-feature-refresh]'),status=form.querySelector('[data-feature-status]');
 const keys=choices.map(([key])=>key),read=()=>Object.fromEntries(keys.map(key=>[key,form.elements[key].checked]));
 let base=null,loading=false,saving=false,stale=false,unsubscribe=()=>{};
 const active=()=>container.isConnected&&current()&&isBetaOwner(auth.currentUser)&&auth.currentUser?.uid===user.uid;
 const dirty=()=>!!base&&keys.some(key=>form.elements[key].checked!==base.flags[key]);
 function sync(){
  const alive=active();
  if(!alive){if(base)for(const key of keys)form.elements[key].checked=base.flags[key];base=null;stale=false;unsubscribe();status.textContent='Account changed. Reopen Admin Panel to manage feature settings.';}
  const blocked=!alive||loading||saving||adminBusy();
  for(const key of keys)form.elements[key].disabled=blocked||!base;
  save.disabled=blocked||!base||stale||!dirty();refresh.disabled=blocked;
 }
 function adopt(snapshot,preserveEdits){
  const edits=preserveEdits&&base?Object.fromEntries(keys.filter(key=>form.elements[key].checked!==base.flags[key]).map(key=>[key,form.elements[key].checked])):{};
  base={flags:{...snapshot.flags},revision:snapshot.revision};stale=false;
  for(const key of keys)form.elements[key].checked=Object.hasOwn(edits,key)?edits[key]:base.flags[key];
  sync();
 }
 async function load({preserveEdits=true}={}){
  if(!active()||loading||saving)return;
  loading=true;sync();status.textContent='Loading feature settings…';
  try{
   const data=await request({action:'getFeatureAvailability'});if(!active())return;
   adopt(acceptFeatureAvailability(data),preserveEdits);
   status.textContent=dirty()?'Latest saved settings loaded. Your edits are still shown; review them before saving.':'Feature settings are up to date.';
  }catch(error){if(active())status.textContent='Feature settings could not be loaded. Your edits are still here. Select Refresh Settings to retry.';}
  finally{loading=false;sync();}
 }
 unsubscribe=subscribeFeatureAvailability(snapshot=>{
  if(!active()){sync();return;}
  if(loading||saving||!base||snapshot.revision<=base.revision)return;
  adopt(snapshot,true);status.textContent=dirty()?'Feature settings changed elsewhere. Your edits are still shown; review them before saving.':'Feature settings updated.';
 });
 form.onchange=()=>{if(!active())return;sync();status.textContent=dirty()?'Unsaved feature settings.':'No unsaved feature changes.';};
 refresh.onclick=()=>load();
 form.onsubmit=async event=>{
  event.preventDefault();if(!active()||loading||saving||stale||adminBusy()||!base||!dirty())return;
  const flags=read(),expectedRevision=base.revision;saving=true;sync();status.textContent='Saving feature settings…';
  try{
   const data=await request({action:'setFeatureAvailability',flags,expectedRevision});if(!active())return;
   adopt(acceptFeatureAvailability(data),false);status.textContent='Feature settings saved.';
  }catch(error){
   if(!active())return;
   if(error?.code==='functions/aborted'||error?.code==='aborted'){
    stale=true;
    try{const data=await request({action:'getFeatureAvailability'});if(!active())return;adopt(acceptFeatureAvailability(data),true);status.textContent=dirty()?'Feature settings changed elsewhere. Your edits are kept with the latest saved settings. Review and save again.':'Feature settings changed elsewhere. The latest saved settings already match your choices.';}
    catch{if(active())status.textContent='Feature settings changed elsewhere. Your edits are still here. Refresh Settings before saving again.';}
   }else status.textContent=error?.message||'Feature settings could not be saved. Your edits are still here.';
  }finally{saving=false;sync();}
 };
 const initial=currentFeatureAvailability();for(const key of keys)form.elements[key].checked=initial.flags[key];sync();
 return {refresh:load,sync,dirty,reset:()=>{if(base)adopt(base,false);sync()}};
}
async function catalogAction(name,data,owner=cloudUser?.uid){
 const f=await firebaseModule('functions');
 if(!owner||cloudUser?.uid!==owner||auth?.currentUser?.uid!==owner)throw Error('Account changed');
 return (await f.httpsCallable(f.getFunctions(sdk.getApp(),'us-central1'),name,{timeout:35000})(data)).data;
}
function catalogReviewPanel(user){
 const section=document.createElement('section');section.className='catalog-review-panel';
 section.innerHTML='<h4>TTC Catalog</h4><button type="button">Refresh Catalog</button><p role="status"></p><div></div>';
 const refresh=section.querySelector('button'),status=section.querySelector('p'),results=section.querySelector('div');
 const current=()=>section.isConnected&&cloudUser?.uid===user.uid&&isBetaOwner(cloudUser);
 let pending=false;
 async function load(action='list',id){
  if(pending||!current())return;
  pending=true;refresh.disabled=true;results.replaceChildren();status.textContent='Checking catalog…';
  try{
   let message='';
   if(action!=='list'){
    const reply=await catalogAction('ttcCatalogReview',{action,id});
    message=({verified:'Edition published.',rejected:'Submission rejected.',conflictReview:'Conflict held for review.',alreadySubmitted:'Already submitted.',underReview:'Queued for review.'})[reply.status]||'';
   }
   if(!current())return;
   const response=await catalogAction('ttcCatalogReview',{action:'list'});
   if(!current())return;
   status.textContent=message+' '+response.verified+' verified editions · '+response.items.length+' waiting on this page';
   function control(parent,title,run){
    const btn=document.createElement('button');btn.type='button';btn.textContent=title;btn.onclick=run;parent.append(btn);
   }
   if(!response.verified&&!response.items.length)control(results,'Queue The Great Gatsby · 9781982146702',()=>load('queueStarter'));
   for(const {id,record,count,conflicting} of response.items){
    const row=document.createElement('div');row.className='card';
    const detail=document.createElement('p');detail.textContent=Object.entries(record).map(([k,v])=>k+' · '+v).join(' / ');row.append(detail);
    const evidence=document.createElement('small');
    evidence.textContent=conflicting?'Conflicting edition · check the ISBN':(count||0)+' of 5 matching readers';
    row.append(evidence);
    control(row,'Verify And Publish',()=>{if(confirm('Publish this edition to TTC Catalog?'))load('verify',id)});
    control(row,'Reject',()=>{if(confirm('Reject this submission?'))load('reject',id)});results.append(row);
   }
  }catch{if(current())status.textContent='Catalog review unavailable. Refresh to retry.'}
  finally{pending=false;refresh.disabled=false}
 }
 refresh.onclick=()=>load();return section;
}
function invitationPanel(){
 const user=cloudUser;
 if(!isBetaOwner(user))return;
 const card=document.createElement('section');
 card.className='card';
 card.innerHTML=`<h3>Admin Panel</h3>
 <select class="admin-picker" aria-label="Admin section"><option>App Access</option><option>Tester Approvals</option><option>Invitation History</option><option>Registration Settings</option><option>Feature Availability</option><option>TTC Catalog</option></select>
 <section class="beta-access"><div class="beta-access-header split-heading"><h4>App Access</h4>
 <button type="button" class="secondary" data-refresh>Refresh List</button></div>
 <div data-plan-counts aria-live="polite"></div><p data-status role="status" aria-live="polite"></p>
 <div data-members></div><button type="button" class="secondary" data-members-next hidden>Next Accounts</button>
 <button type="button" class="secondary" data-members-first hidden>First Accounts Page</button></section>
 <section data-feature-availability></section>
 <form data-mode><label>Registration<select name="mode"><option value="invite">Approved Testers</option><option value="closed">Closed</option><option value="open">Public Sign-Up</option></select></label><button data-confirm-action>Save Registration Mode</button></form>
 <form data-roster><label>Tester Email<input name="email" type="email" required maxlength="254" autocomplete="off"></label>
 <p class="muted">Use the email the tester will verify in the app. Approval lets them create their account directly.</p>
 <button type="submit" value="approve" data-confirm-action>Approve Tester Email</button>
 <button type="submit" value="remove" class="secondary" data-destructive-action>Remove Pending Approval</button></form>
 <div data-requests></div><div data-approved></div><div data-list></div>
 <button type="button" class="secondary" data-next hidden>Next Testers</button> <button type="button" class="secondary" data-first hidden>First Page</button>`;
 $('#app').append(card);
 const status=card.querySelector('[data-status]'),modeForm=card.querySelector('[data-mode]');
 let busy=false,mode=null,after='',next='',memberAfter='',memberNext='';
 const current=()=>card.isConnected&&auth.currentUser?.uid===user.uid;
 async function api(name,data){
  const f=await firebaseModule('functions');
  if(!current())throw Error('Account changed.');
  return (await f.httpsCallable(f.getFunctions(sdk.getApp(),'us-central1'),name)(data)).data;
 }
 const featureControls=bindFeatureAvailabilityAdmin(card.querySelector('[data-feature-availability]'),{user,current,request:data=>api('betaAdministration',data),adminBusy:()=>busy});
 const picker=card.querySelector('.admin-picker');
 card.classList.add('admin-compact');
 const panels=['.beta-access','[data-roster],[data-requests],[data-approved]','[data-list],[data-next],[data-first]','[data-mode]','[data-feature-availability]'];
 const groups=panels.map(selector=>{
  const group=document.createElement('div');
  group.append(...card.querySelectorAll(selector));card.append(group);return group;
 });
 const queue=catalogReviewPanel(user);groups.push(queue);card.append(queue);
 card.append(status);
 let selected=0;
 function selectPanel(){
  groups.forEach((g,i)=>g.hidden=i!==selected);
  picker.selectedIndex=selected;
 }
 picker.onchange=()=>{
  const changed=[...card.querySelectorAll('[data-change-plan]')].filter(el=>el.value!==el.dataset.changePlan);
  const roster=card.querySelector('[data-roster]');
  const dirty=[changed.length,roster.elements.email.value.trim(),false,mode&&modeForm.elements.mode.value!==mode,featureControls.dirty?.()];
  if(busy||dirty[selected]&&!confirm('Discard unsaved changes?'))return selectPanel();
  if(dirty[selected]){
   if(selected===0){changed.forEach(el=>el.value=el.dataset.changePlan);syncMemberControls()}
   if(selected===1)roster.reset();
   if(selected===3)modeForm.elements.mode.value=mode;
   if(selected===4)featureControls.reset();
  }
  selected=picker.selectedIndex;selectPanel();window.scrollTo(0,0);
 };
 selectPanel();
 function button(parent,label,action,decision=''){
  const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=label;if(decision)b.setAttribute(decision==='affirmative'?'data-confirm-action':'data-destructive-action','');b.disabled=busy;b.onclick=action;parent.append(b);
 }
 function heading(container,label){const h=document.createElement('h4');h.textContent=label;container.append(h)}
 function row(container,email,detail){
  const div=document.createElement('div');div.className='card';
  const e=document.createElement('strong');e.textContent=email;e.style.overflowWrap='anywhere';
  const p=document.createElement('p');p.textContent=detail;div.append(e,p);container.append(div);return div;
 }
 const platformNames={android:'Android',ios:'iPhone / iPad',web:'Web'};
 function draw(data){
  mode=data.mode;
  const modeSelect=modeForm.elements.mode;
  modeSelect.querySelector('option:disabled')?.remove();
  if(mode==='approval'){
   const label='Administrator Approval (current)';
   const option=new Option(label,mode);option.disabled=true;modeSelect.add(option);
  }
  modeSelect.value=mode;
  const pending=card.querySelector('[data-requests]'),list=card.querySelector('[data-list]');pending.replaceChildren();list.replaceChildren();
  heading(pending,'Pending Tester Approvals');if(!data.requests.length)pending.append(document.createTextNode('No pending requests.'));
  for(const tester of data.requests){
   const item=row(pending,tester.email,'Awaiting approval');
   if(mode!=='closed')button(item,'Approve',()=>change('approve',tester),'affirmative');
   button(item,'Decline',()=>change('decline',tester),'destructive');
  }
  picker.options[1].textContent='Tester Approvals ('+data.requests.length+')';
  const approved=card.querySelector('[data-approved]');approved.replaceChildren();
  if(data.roster?.length){heading(approved,'Approved Tester Emails');for(const tester of data.roster){const item=row(approved,tester.email,tester.status==='claimed'?'Joined':'Approved · awaiting sign-in');if(tester.status==='approved')button(item,'Remove Pending Approval',()=>run(async()=>{if(!confirm('Remove approval for '+tester.email+'?'))return;await api('betaAdministration',{action:'removeTesterEmail',email:tester.email});await fetchPage(after);return 'Pending approval removed.'}),'destructive')}}if(data.entries.length)heading(list,'Previous Beta Invitations');
  const deliveryLabels={sent:'Sent',sending:'Awaiting confirmation',failed:'Failed',unknown:'Unknown'};
  for(const tester of data.entries){
   const summary='Invited for '+tester.platforms.map(p=>platformNames[p]||p).join(', ')+' · '+tester.status+' · Email: '+(deliveryLabels[tester.emailStatus]||'Unknown');
   const item=row(list,tester.email,summary);
   if(tester.status==='pending'&&mode!=='closed')button(item,'Approve Verified Tester',()=>change('approve',tester),'affirmative');
   if(tester.status==='revoked'&&tester.hasAccount&&mode!=='closed')button(item,'Restore App Access',()=>change('approve',tester),'affirmative');
   if(['pending','paused','accepted'].includes(tester.status))button(item,tester.status==='accepted'?'Revoke App Access':'Cancel Invitation',()=>change('revoke',tester),'destructive');
  }
  next=data.next;card.querySelector('[data-next]').hidden=!next;card.querySelector('[data-first]').hidden=!after;
 }
 const plans={free:'Free Limited',monthly:'Monthly Premium',annual:'Annual Premium',lifetime:'Lifetime Premium'};
 const totals=card.querySelector('[data-plan-counts]'),list=card.querySelector('[data-members]');
 function note(parent,text,className='muted'){
  const p=document.createElement('p');p.className=className;p.textContent=text;parent.append(p);return p;
 }
 async function fetchCounts(){
  totals.textContent='Counting accounts…';
  try{
   const data=await api('betaAdministration',{action:'planCounts'});
   if(!current())return;
   if(!Object.keys(plans).every(k=>Number.isSafeInteger(data?.[k])&&data[k]>=0))throw Error('Incomplete counts');
   const total=Object.keys(plans).reduce((v,k)=>v+data[k],0);
   totals.replaceChildren();
   const summary=document.createElement('strong');
   summary.textContent='Free Accounts · '+data.free+' of '+total+' enabled';
   totals.append(summary);
   note(totals,'Monthly '+data.monthly+' · Annual '+data.annual+' · Lifetime '+data.lifetime);
   note(totals,'Includes enabled TTC accounts only. Devices without an account aren’t counted.');
  }catch{if(current())totals.textContent='Account totals unavailable. Refresh to retry.'}
 }
 function syncMemberControls(){
  for(const button of card.querySelectorAll('[data-restore-account]'))button.hidden=!mode||mode==='closed';
  for(const select of list.querySelectorAll('[data-change-plan]')){
   select.disabled=busy;
   select.parentElement.querySelector('button').disabled=busy||select.value===select.dataset.changePlan;
  }
 }
 function showSubscription(item,member){
  const sub=member.subscription;
  if(!Object.hasOwn(plans,sub?.plan)){note(item,'Plan unavailable. Refresh to retry.');return}
  const label=note(item,plans[sub.plan].replace(/ (Limited )?Account$/,'').replace(' Limited',''),'beta-plan-label');label.dataset.accountPlan=sub.plan;
  const details=item.querySelector('.beta-member-profile')?.lastElementChild;
  if(details?.firstElementChild){
   const line=document.createElement('div');line.className='member-heading';
   details.prepend(line);line.append(line.nextElementSibling,label);
  }
  if(sub.paidThroughMs)note(item,'Access through '+new Date(sub.paidThroughMs).toLocaleDateString());
  if(sub.archive==='annual')note(item,'Annual plan expired · Read-only library');
  if(sub.archive==='monthly')note(item,'Free limits apply · Saved collection retained');
  if(sub.storeManaged){note(item,'Managed by Apple or Google');return}
  if(member.owner||!member.enabled||!member.email)return;
  if(!sub.revision){note(item,'Plan changes unavailable');return}
  const controls=document.createElement('div'),select=document.createElement('select');
  controls.className='beta-plan-controls';
  select.dataset.changePlan=sub.plan;
  select.setAttribute('aria-label','Subscription level for '+member.email);
  for(const [key,name] of Object.entries(plans))select.add(new Option(name,key));
  select.value=sub.plan;select.onchange=syncMemberControls;
  controls.append(select);item.append(controls);
  button(controls,'Update Plan',()=>{
   const plan=select.value;
   if(!current()||busy||plan===sub.plan||!Object.hasOwn(plans,plan))return;
   const effect={
    free:'Web access and cloud sync will stop. Up to 20 saved books will be visible on mobile. The full cloud library is retained for CSV export. Confirm the reader has synced before continuing.',
    monthly:'Complimentary for one month from now. After that, Free limits apply and web access and sync stop.',
    annual:'Complimentary for one year from now. After that, the mobile library is read-only and web access and sync stop.',
    lifetime:'Complimentary Premium access with no expiration.'
   };
   if(!confirm('Change the plan for '+member.email+'?\n\n'+plans[sub.plan]+' → '+plans[plan]+'\n\n'+effect[plan]+'\n\nReopen the app online to refresh the plan. No charge, renewal or store cancellation.')){
    select.value=sub.plan;syncMemberControls();return;
   }
   run(async()=>{
    try{
     await api('betaAdministration',{action:'setMemberPlan',uid:member.uid,email:member.email,plan,revision:sub.revision});
    }catch(error){
     if(current())await refreshMembers(memberAfter);
     throw error;
    }
    if(!current())return;
    const updated=await refreshMembers(memberAfter);
    return updated?'Plan updated for '+member.email+'.':'Plan saved. Refresh to see the updated list.';
   });
  },'affirmative');
 }
 async function confirmRemoval(member){
  if(busy||!current()||member.owner||member.enabled||!member.restorable)return;
  if(!Number.isSafeInteger(member.bookCount)||!member.subscription)return alert('Refresh to verify the plan and book count before deleting.');
  if(member.subscription.storeManaged)return alert('Review store purchases first. Deleting a TTC account does not cancel Apple or Google billing.');
  const owner=auth.currentUser,methods=usableRemainingMethods(owner,null);
  if(!methods.length)return alert('Sign in with a supported owner account method to continue.');
  const {dialog,result,finish}=openPhotoDialog('Permanently Delete Account',
   '<p class="target"></p><p>This permanently removes the sign-in, private library, journal, uploads, membership and invitations. This cannot be undone.</p>'+
   '<form><label>Type the email to confirm<input type="email" required autocomplete="off"></label>'+
   '<label>Verify owner sign-in<select></select></label><label>Owner password<input type="password" autocomplete="current-password"></label>'+
   '<p role="alert"></p><button type="submit" data-destructive-action disabled>Permanently Delete Account</button></form>');
  dialog.querySelector('.target').textContent=member.email+' · '+plans[member.subscription.plan]+' · '+member.bookCount+' books';
  const form=dialog.querySelector('form'),[email,password]=form.querySelectorAll('input'),method=form.querySelector('select'),submit=form.querySelector('button');
  methods.forEach(id=>method.add(new Option(signInMethodNames[id],id)));
  function validate(){
   const needs=method.value==='password';
   password.parentNode.hidden=!needs;password.required=needs;
   submit.disabled=busy||email.value.trim().toLowerCase()!==member.email.toLowerCase()||needs&&!password.value;
  }
  form.oninput=form.onchange=validate;validate();
  form.onsubmit=async event=>{
   event.preventDefault();validate();if(submit.disabled||!current())return;
   submit.disabled=true;
   try{
    await verifyRemainingSignIn(owner,method.value,password.value);
    await owner.getIdToken(true);
    if(!dialog.open||!current()||!confirm('Permanently delete '+member.email+' and all private data?'))return;
    const confirmEmail=email.value.trim().toLowerCase();
    finish();
    await run(async()=>{
     const outcome=await api('betaAdministration',{action:'removeRevoked',uid:member.uid,email:member.email,confirmEmail,bookCount:member.bookCount});
     if(!outcome.removed)throw Error('Deletion could not be verified.');
     await fetchPage('');return 'Account deleted. The email can be registered again.'
    })
   }catch(error){form.querySelector('[role=alert]').textContent=error.message}
   finally{password.value='';validate()}
  };
  await result
 }
 async function fetchMembers(cursor){
  list.textContent='Loading App Access…';
  card.querySelector('[data-members-next]').hidden=true;
  card.querySelector('[data-members-first]').hidden=true;
  let data;
  try{data=await api('betaAdministration',{action:'members',after:cursor})}
  catch{if(current())list.textContent='App Access could not load. Refresh to retry.';return false}
  if(!current())return false;
  memberAfter=cursor;memberNext=data.next;list.replaceChildren();
  if(!data.members.length)note(list,'No accounts on this page.');
  for(const member of data.members){
   const item=row(list,member.email||member.uid,member.owner?'Owner':member.enabled?'Approved':'Access disabled');
   const identity=document.createElement('div'),details=document.createElement('div');
   identity.className='beta-member-profile';
   if(member.enabled){
    const count=member.bookCount;
    item.querySelector('p').append(Number.isSafeInteger(count)?' · '+count.toLocaleString()+' '+(count===1?'book':'books')+(member.subscription?.plan==='free'?' (last synced)':''):' · Count unavailable');
   }
   const profile=member.profile,name=profileName(profile);
   if(name){
    const label=document.createElement('strong');
    label.textContent=name;details.append(label);
    const avatar=profileAvatar(profile),image=avatar.querySelector('img');
    if(image)image.onerror=()=>avatar.replaceWith(profileAvatar({...profile,photo:''}));
    identity.append(avatar);
    item.firstElementChild.className='beta-member-email';
   }
   details.append(item.firstElementChild,item.querySelector('p'));
   if(!name)note(details,data.profilesUnavailable||member.profile===undefined?'Profile unavailable':'No saved profile');
   identity.append(details);item.prepend(identity);
   showSubscription(item,member);
   if(member.enabled&&!member.owner&&member.uid&&member.email&&!member.deleting){
    button(item,'Catalog Access',()=>{
     if(busy||!current())return;
     run(async()=>{
      const target={uid:member.uid,email:member.email};
      const role=await api('ttcCatalogReview',{action:'getRole',...target});
      const trusted=!role.trusted;
      const action=trusted?'Make this reader a Trusted Contributor? Their new editions can publish automatically and they can approve or reject catalog suggestions.':'Remove Trusted Contributor access?';
      if(!current()||!confirm(member.email+'\n'+action))return 'Catalog access unchanged.';
      await api('ttcCatalogReview',{action:'setRole',...target,trusted});
      return trusted?'Trusted Contributor access granted.':'Trusted Contributor access removed.';
     });
    },'secondary');
   }
   if(!member.owner&&member.email&&!member.enabled&&member.restorable){
    button(item,member.deleting?'Retry Account Deletion':'Permanently Delete Account',()=>confirmRemoval(member),'destructive')
   }
   if(!member.deleting&&!member.owner && member.email && (member.enabled || member.restorable)){
    const action=member.enabled?'suspendMember':'restoreMember',label=member.enabled?'Revoke App Access':'Restore App Access';
    button(item,label,()=>{if(busy||!current()||(!member.enabled&&(!mode||mode==='closed'))||!confirm(label+' for '+member.email+'?'))return;
     run(async()=>{await api('betaAdministration',{action,uid:member.uid,email:member.email});await fetchPage(after);return 'App access updated.'})},member.enabled?'destructive':'affirmative');
    if(!member.enabled)item.lastElementChild.dataset.restoreAccount='';
   }
  }
  syncMemberControls();
  card.querySelector('[data-members-next]').hidden=!memberNext;card.querySelector('[data-members-first]').hidden=!memberAfter;
  return true;
 }
 async function refreshMembers(cursor){
  const [loaded]=await Promise.all([fetchMembers(cursor),fetchCounts()]);
  return loaded;
 }
 async function fetchPage(cursor){
  mode=null;
  const invites=api('betaAdministration',{action:'list',after:cursor}).then(data=>{
   if(current()){after=cursor;draw(data);syncMemberControls()}
  }).catch(()=>{
   if(current()){
    card.querySelector('[data-requests]').replaceChildren();
    card.querySelector('[data-list]').textContent='Tester invitations could not load. Refresh to retry.';
   }
  });
  await Promise.all([refreshMembers(memberAfter),invites]);
 }
 async function run(job){
  if(busy||!current())return;busy=true;status.textContent='';
  card.querySelectorAll('button').forEach(b=>b.disabled=true);
  featureControls.sync();
  try{const message=await job();if(current()&&message)status.textContent=message}
  catch(e){if(current())status.textContent=e.message||'Unable to complete this request.'}
  finally{busy=false;if(current()){
   card.querySelectorAll('button').forEach(b=>b.disabled=false);
   modeForm.querySelector('button').disabled=!mode;
   syncMemberControls();
   featureControls.sync();
  }}
 }
 function change(action,tester){
  if(!confirm(({approve:'Approve app access for ',decline:'Decline the request from ',revoke:'Revoke this invitation or app access for '})[action]+tester.email+'?'))return;
  run(async()=>{await api('betaAdministration',{action,email:tester.email,...(tester.uid?{uid:tester.uid}:{})});await fetchPage(after);return 'Tester status updated.'});
 }
 const rosterForm = card.querySelector('[data-roster]');
 rosterForm.onsubmit = event => {
   event.preventDefault();
   const email = normalizedEmail(rosterForm.elements.email.value);
   const remove = event.submitter?.value === 'remove';
   if (remove && !confirm('Remove pending beta approval for ' + email + '?')) return;
   run(async () => {
     await api('betaAdministration', {action:remove ? 'removeTesterEmail' : 'approveTesterEmail', email});
     rosterForm.reset();await fetchPage(after);
     return remove ? 'Pending approval removed.' : 'Tester email approved.';
   });
 };
 modeForm.onsubmit=e=>{e.preventDefault();const value=modeForm.elements.mode.value;if(!mode||!['invite','open','closed'].includes(value)||value===mode)return;
  if(!confirm('Set registration to '+modeForm.elements.mode.selectedOptions[0].text+'?'))return;
  run(async()=>{await api('betaAdministration',{action:'mode',mode:value,previous:mode});await fetchPage(after);return 'Registration mode saved.'})};
 card.querySelector('[data-next]').onclick=()=>run(()=>fetchPage(next));
 card.querySelector('[data-first]').onclick=()=>run(()=>fetchPage(''));
 card.querySelector('[data-members-next]').onclick=()=>run(()=>fetchMembers(memberNext));
 card.querySelector('[data-members-first]').onclick=()=>run(()=>fetchMembers(''));
 card._loadBeta=()=>run(async()=>{await Promise.all([featureControls.refresh(),fetchPage('')])});
 card.querySelector('[data-refresh]').onclick=card._loadBeta;
 modeForm.querySelector('button').disabled=true;
}
function isBetaOwner(user){
 return user?.uid==='8VwXmPywiwNV4Gnun34s3yBMP6U2'&&user.emailVerified===true&&normalizedEmail(user.email)==='jemartin1979@gmail.com';
}
async function accountEmail(action,email){const f=await firebaseModule('functions');return f.httpsCallable(f.getFunctions(sdk.getApp(),'us-central1'),'sendAccountEmail')({action,...(action==='reset'?{email}:{})});}
function verificationScreen(user,message='',sent=false){
 cloudReady=false;$('#nav').innerHTML='';document.querySelector('header small').textContent='Verify your email';const root=$('#app');root.innerHTML='<h2>Verify Your Email</h2><div class="card"><p>Confirm your email before opening your library.</p><p id="verifyAddress"></p><p id="verifyMessage" role="status"></p><button id="verifyResend" data-confirm-action>Resend Verification Email</button> <button id="verifyCheck" class="secondary">I’ve verified my email</button><p><button id="verifyDecline" class="secondary" hidden data-destructive-action>Decline Invitation</button> <button id="verifyExit" class="secondary">Sign Out / Use Another Address</button></p></div>';$('#verifyAddress').textContent=user.email||'';const msg=$('#verifyMessage'),resend=$('#verifyResend'),check=$('#verifyCheck');msg.textContent=message||'Check your inbox and spam folder.';let deadline=sent?Date.now()+60000:0;function tick(){if(!resend.isConnected)return;const n=Math.max(0,Math.ceil((deadline-Date.now())/1000));resend.disabled=n>0;resend.textContent=n?'Resend in '+n+' seconds':'Resend verification email';if(n)setTimeout(tick,1000)}tick();resend.onclick=async()=>{resend.disabled=true;try{await accountEmail('verify');deadline=Date.now()+60000;msg.textContent='Verification email requested. Check your inbox and spam.'}catch(e){msg.textContent='Unable to request email: '+(e.code||e.message);deadline=Date.now()+60000}tick()};let checking=false;const active=()=>check.isConnected&&auth.currentUser?.uid===user.uid;async function verifyOnReturn(manual=false){if(checking||!active()||document.hidden)return;checking=true;check.disabled=true;try{await user.reload();if(!active())return;if(!user.emailVerified){if(manual)msg.textContent='Not verified yet. Open the link in your email, then return to this app.';return}await user.getIdToken(true);if(active())location.reload()}catch(e){if(manual&&active())msg.textContent='Unable to check verification: '+(e.code||e.message)}finally{checking=false;check.disabled=false}}check.onclick=()=>verifyOnReturn(true);const verificationListeners=new AbortController(),resume=()=>{if(!active()){verificationListeners.abort();return}if(!document.hidden)verifyOnReturn()};const verificationObserver=new MutationObserver(()=>{if(!check.isConnected){verificationListeners.abort();verificationObserver.disconnect()}});verificationObserver.observe(root,{childList:true,subtree:true});window.addEventListener('focus',resume,{signal:verificationListeners.signal});window.addEventListener('pageshow',resume,{signal:verificationListeners.signal});document.addEventListener('visibilitychange',resume,{signal:verificationListeners.signal});const decline=$('#verifyDecline');decline.hidden=normalizedEmail(invitationEmail())!==normalizedEmail(user.email);decline.onclick=async()=>{if(!confirm('Decline this invitation?'))return;decline.disabled=true;try{await user.reload();if(!user.emailVerified){msg.textContent='Verify your email first so only you can decline this invitation.';return}await user.getIdToken(true);await sdk.updateDoc(sdk.doc(store,'invitations',normalizedEmail(user.email)),{status:'declined'});await signOutAccount();loginScreen('Invitation declined.')}catch(e){msg.textContent='Unable to decline: '+(e.code||e.message)}finally{decline.disabled=false}};$('#verifyExit').onclick=()=>signOutAccount();
}
function pendingApprovalScreen(user){
 cloudReady=false;$('#nav').innerHTML='';const root=$('#app');root.innerHTML='<h2>Approval Pending</h2><div class="card"><p>Thank you for registering to test The Thousandth Chapter. Your verified account is awaiting approval by the administrator. You will receive an email when your access is approved.</p><button id="pendingCheck">Check Approval Status</button> <button id="pendingExit" class="secondary">Sign Out</button><p id="pendingStatus" role="status"></p></div>';
 const gate=document.createElement('dialog');gate.id='pendingApprovalPopup';gate.setAttribute('aria-labelledby','pendingApprovalTitle');gate.innerHTML='<h2 id="pendingApprovalTitle">Approval Pending</h2><p>Your access request has been submitted. We will email you when you are approved for testing.</p><button type="button" data-confirm-action>I understand</button>';root.append(gate);gate.querySelector('button').onclick=()=>gate.close();gate.showModal();
 $('#pendingCheck').onclick=async()=>{const btn=$('#pendingCheck'),msg=$('#pendingStatus');btn.disabled=true;try{const result=await enrollAccount(user);if(result==='accepted'){location.reload();return}msg.textContent=result==='declined'?'Your request was declined. Contact support for assistance.':result==='closed'?'Registration is closed.':'Your approval is still pending.'}catch(e){msg.textContent='Unable to check approval. Try again when connected.'}finally{btn.disabled=false}};
 $('#pendingExit').onclick=()=>signOutAccount();
}
function loginScreen(message=''){
 cloudReady=false;document.querySelector('header small').textContent='Your Personal Library';applyRememberedTheme();$('#nav').innerHTML='';
 $('#app').innerHTML='<h2>The Thousandth Chapter</h2><div class="card"><h3>Welcome to Your Library</h3><p>Use the same account on your iPhone and computer.</p><form id="loginForm"><div id="loginPasswordError" class="login-password-error" role="alert" hidden><strong>INCORRECT PASSWORD</strong><small>Check your email address and password.</small></div><label>Email</label><input id="loginEmail" type="email" autocomplete="username" autocapitalize="none" spellcheck="false" required><label>Password</label><input id="loginPassword" type="password" autocomplete="current-password" required><p><label><input type="checkbox" id="showPassword"> Show password</label></p><p><button data-confirm-action>Sign in</button> <button type="button" class="secondary" id="resetPassword">Forgot password?</button></p></form><p id="emailLoginAvailability" role="status" hidden></p><div id="providerLogin"></div><p id="loginMessage" role="status"></p><small>Version 1.24.4</small></div>';
 $('#loginMessage').textContent=message;
 const form=$('#loginForm'),submit=form.querySelector('button'),availability=$('#emailLoginAvailability');
 let signingIn=false;
 const showAvailability=()=>{const enabled=featureAvailable('emailPassword');form.hidden=!enabled;submit.disabled=signingIn||!enabled;availability.hidden=true;availability.textContent=''};
 bindFeatureAvailabilityView(form,showAvailability);showAvailability();
 registrationControls();providerControls($('#providerLogin'),false);
 $('#showPassword').onchange=e=>{$('#loginPassword').type=e.target.checked?'text':'password'};
 $('#resetPassword').onclick=async()=>{const email=$('#loginEmail').value.trim();if(!$('#loginEmail').reportValidity())return;try{await accountEmail('reset',email);$('#loginMessage').textContent='If this email has an account, a password reset email has been requested. Check inbox and spam.'}catch(err){$('#loginMessage').textContent='Reset failed: '+(err.code||err.message)}};
 const passwordError=$('#loginPasswordError');
 const clearPasswordError=()=>{passwordError.hidden=true;clearTimeout(passwordError.dismissTimer)};
 $('#loginEmail').addEventListener('input',clearPasswordError);$('#loginPassword').addEventListener('input',clearPasswordError);
 form.onsubmit=async e=>{
  e.preventDefault();if(signingIn)return;clearPasswordError();$('#loginMessage').textContent='';signingIn=true;showAvailability();
  const email=$('#loginEmail').value.trim(),password=$('#loginPassword').value;
  try{await requireFeatureAvailable('emailPassword');if(!form.isConnected||auth.currentUser)return;await sdk.signInWithEmailAndPassword(auth,email,password)}
  catch(err){if(['auth/wrong-password','auth/invalid-credential','auth/invalid-login-credentials','auth/user-not-found'].includes(err.code)){passwordError.hidden=false;passwordError.dismissTimer=setTimeout(clearPasswordError,6500)}else if(form.isConnected)$('#loginMessage').textContent='Unable to sign in: '+(err.message||err.code)}
  finally{signingIn=false;showAvailability()}
 };
}
function freeLanguageSetup(){
 const session=mobileAccess,root=$('#app');
 $('#nav').replaceChildren();
 root.innerHTML='<h2>Welcome to The Thousandth Chapter</h2><form class="card" id="freeLanguageSetup">'+
  '<h3>Create Your Profile</h3>'+bookLanguageField(settings)+bookLanguageHint+
  '<div class="profile-submit-actions"><button type="submit" data-confirm-action>Continue</button>'+
  '<button type="button" class="secondary" data-logout>Sign Out</button></div></form>';
 const form=$('#freeLanguageSetup');
 form.querySelector('[data-logout]').onclick=()=>{if(!cloudBusy)signOutAccount()};
 form.onsubmit=async event=>{
  event.preventDefault();
  const recommendationLanguage=form.elements.recommendationLanguage.value;
  if(cloudBusy||session!==mobileAccess||!catalogLanguage.has(recommendationLanguage))return;
  const old=settings;settings={...old,recommendationLanguage};
  if(!await commit({refreshView:false})){if(session===mobileAccess)settings=old;return}
  if(session===mobileAccess&&form.isConnected&&cloudUser?.uid===session.owner)render();
 };
}
function freeManagePanel(){
 const panel=document.createElement('div');panel.className='card';
 panel.innerHTML='<h3>Free Account</h3><div class="account-status-row"><span id="cloudStatus" role="status"></span><button id="cloudLogout" class="secondary">Sign Out</button></div><small>'+esc(cloudUser.email||'')+'</small>';
 const catalogNote=document.createElement('p');
 catalogNote.textContent='Your Free library stays on this device. Book details such as ISBN, title, author and publisher automatically go to the TTC Catalog. Your name, photos, notes and reading history stay out of the catalog.';
 panel.append(catalogNote);
 $('#app').prepend(panel);status(freeLibraryStatus());addBillingButton(panel);
 $('#cloudLogout').onclick=async()=>{if(!cloudBusy&&confirm('Sign out? Your Free library will stay on this device.'))await signOutAccount()};
 $('#restore').previousElementSibling.remove();$('#restore').remove();$('#export').remove();
 if(mobileAccess.archive?.plan==='monthly'){
  const full=document.createElement('button');
  full.id='fullArchiveCsv';full.type='button';full.textContent='Export Full Collection CSV';
  full.onclick=()=>exportArchiveCsv(full);
  const note=document.createElement('p');note.className='muted';
  note.textContent='Your other books are retained. Connect to export them with your current books, or renew to see them here.';
  $('#csv').textContent='Export Visible Books CSV';
  $('#csv').before(note,full);
  const link=document.createElement('button');link.className='secondary';
  link.textContent='View Export Options';link.onclick=()=>go('more','backup');panel.append(link);
 }
 healthPanel();
 const appearance=document.createElement('section');
 appearance.className='card';
 appearance.innerHTML='<h3>Appearance &amp; Themes</h3><form id="freeAppearance">'+
  bookLanguageField(settings)+bookLanguageHint+
  '<label for="freeTheme">Theme</label><select id="freeTheme">'+freeStarterThemes.map(name=>'<option>'+name+'</option>').join('')+'</select>'+
  '<label class="check"><input id="freeStretch" type="checkbox"> Stretch Covers To Fill Placeholders</label>'+
  '<button data-confirm-action>Save</button></form>';
 $('#app').append(appearance);
 $('#freeTheme').value=freeStarterThemes.includes(settings.theme)?settings.theme:'Classic';
 $('#freeStretch').checked=settings.stretchCoverPhotos===true;
 $('#freeAppearance').onsubmit=async event=>{
  event.preventDefault();if(cloudBusy)return;
  const recommendationLanguage=event.currentTarget.elements.recommendationLanguage.value;
  if(!catalogLanguage.has(recommendationLanguage))return;
  const old=settings;settings={...old,recommendationLanguage,theme:$('#freeTheme').value,stretchCoverPhotos:$('#freeStretch').checked};
  if(await commit())toast('Appearance saved','success');else settings=old;
 };
}
function cloudPanel(){const panel=document.createElement('div');panel.className='card';panel.innerHTML='<h3>Cloud Account</h3><div class="account-status-row"><span id="cloudStatus" class="connection-status status-neutral" role="status"></span><button id="cloudLogout" class="secondary">Sign Out</button></div><small id="cloudEmail"></small>'+(legacy?.books?.length?'<button id="cloudImport" data-confirm-action>Import existing local books ('+legacy.books.length+')</button><p class="muted">Original device records are retained as a safety backup.</p>':'');$('#app').prepend(panel);$('#cloudEmail').textContent=cloudUser.email||'';if(typeof addBillingButton==='function')addBillingButton(panel);const methods=document.createElement('div');panel.append(methods);providerControls(methods,true);status();
 panel._recoverSync=()=>{if(needsCloudRecovery()&&!cloudBusy&&!offlineSyncOwner)void refreshCloud()};
 const account=cloudUser?.uid;const active=auth?.currentUser;if(account&&active?.uid===account&&typeof sdk.reload==='function')void sdk.reload(active).then(()=>{if(panel.isConnected&&cloudUser?.uid===account&&auth?.currentUser?.uid===account)providerControls(methods,true,false)}).catch(error=>console.warn('Linked sign-in methods will retry on account refresh',error));$('#cloudLogout').onclick=async()=>{if(cloudBusy)return;if(confirm(pendingAdds.length?'Sign out? Unsynced books stay on this device and will sync when you sign back into this account.':'Sign out of the cloud library?'))await signOutWithPush()};if($('#cloudImport'))$('#cloudImport').onclick=importLegacy}
// Native iOS uses bundled Firebase modules; no remote script imports or browser OAuth iframe at startup.
async function firebaseModule(name){
 if(isIOSNative()||globalThis.TTCFirebaseModules){
  const module=globalThis.TTCFirebaseModules?.[name];
  if(!module)throw Error('The bundled Firebase '+name+' module did not load.');
  return module;
 }
 switch(name){
  case 'app':return import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js');
  case 'auth':return import('https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js');
  case 'firestore':return import('https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js');
  case 'functions':return import('https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js');
  default:throw Error('Unknown Firebase module');
 }
}
// Public availability settings control app entry points, not Firebase permissions.
// Keep the last validated settings through outages; never sign out an existing session.
function createFeatureAvailabilityRuntime({fetchSettings,load=()=>null,save=()=>{},online=()=>true,now=Date.now,ttl=60000,timeout=5000}={}){
 const defaults={emailPassword:true,google:true,apple:true,facebook:false,replacementLookup:false};
 const keys=Object.keys(defaults),listeners=new Set();
 let state={flags:{...defaults},revision:0},checkedAt=0,failedAt=0,pending=null;
 const copy=()=>({flags:{...state.flags},revision:state.revision});
 const fresh=()=>checkedAt>0&&now()-checkedAt<ttl;
 const ready=()=>fresh()||failedAt>0&&now()-failedAt<ttl;
 const notify=()=>{for(const listener of [...listeners])try{listener(copy())}catch{}};
 function valid(value){return value&&Number.isSafeInteger(value.revision)&&value.revision>=0&&value.flags&&typeof value.flags==='object'&&!Array.isArray(value.flags)&&Object.keys(value.flags).length===keys.length&&keys.every(key=>typeof value.flags[key]==='boolean')&&keys.slice(0,4).some(key=>value.flags[key]);}
 try{const cached=load();if(valid(cached?.value)&&Number.isFinite(cached.checkedAt)&&cached.checkedAt<=now()){state={flags:{...cached.value.flags},revision:cached.value.revision};checkedAt=cached.checkedAt}}catch{}
 function accept(value){
  if(!valid(value))throw Error('Invalid feature availability settings.');
  if(value.revision<state.revision)return copy();
  const changed=keys.some(key=>state.flags[key]!==value.flags[key])||state.revision!==value.revision;
  if(value.revision===state.revision&&changed)throw Error('Feature availability changed without a new revision.');
  const wasReady=ready();
  state={flags:{...value.flags},revision:value.revision};checkedAt=now();failedAt=0;
  try{save({value:copy(),checkedAt})}catch{}
  if(changed||!wasReady)notify();
  return copy();
 }
 async function refresh({force=false,requireFresh=false}={}){
  const unavailable=()=>Object.assign(Error('Unable to verify available sign-in methods. Connect to the internet and retry; your connected methods have not been changed.'),{code:'feature/settings-unavailable'});
  if(!online()){if(requireFresh)throw unavailable();failedAt=now();return copy()}
  if(!force&&!requireFresh&&ready())return copy();
  if(!pending){
   pending=(async()=>{
    let timer;
    try{accept(await Promise.race([Promise.resolve().then(fetchSettings),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Feature settings timed out.')),timeout)})]));return true}
    catch{const wasReady=ready();failedAt=now();if(!wasReady)notify();return false}
    finally{clearTimeout(timer);pending=null}
   })();
  }
  const verified=await pending;
  if(requireFresh&&!verified)throw unavailable();
  return copy();
 }
 return {current:copy,fresh,ready,available:key=>Object.hasOwn(defaults,key)&&state.flags[key]===true,accept,refresh,subscribe(listener){listeners.add(listener);return ()=>listeners.delete(listener)}};
}
const featureAvailabilityCacheKey=()=> 'ttc-feature-availability-v1:'+(globalThis.TTC_TEST_CONFIG?.projectId||'thousandth-chapter-dev');
const featureAvailabilityRuntime=createFeatureAvailabilityRuntime({
 load:()=>JSON.parse(globalThis.localStorage?.getItem(featureAvailabilityCacheKey())||'null'),
 save:value=>globalThis.localStorage?.setItem(featureAvailabilityCacheKey(),JSON.stringify(value)),
 online:()=>globalThis.navigator?.onLine!==false,
 fetchSettings:async()=>{
  if(!sdk?.getApp)throw Error('Account services are not ready.');
  const f=await firebaseModule('functions');
  typeof ttcCount==='function'&&ttcCount('betaAdministration.getFeatureAvailability');
  return (await f.httpsCallable(f.getFunctions(sdk.getApp(),'us-central1'),'betaAdministration',{timeout:5000})({action:'getFeatureAvailability'})).data;
 }
});
function currentFeatureAvailability(){return featureAvailabilityRuntime.current()}
function featureAvailable(key){return featureAvailabilityRuntime.available(key)}
function featureAvailabilityReady(){return featureAvailabilityRuntime.ready()}
function acceptFeatureAvailability(value){return featureAvailabilityRuntime.accept(value)}
function refreshFeatureAvailability(options){return featureAvailabilityRuntime.refresh(options)}
function subscribeFeatureAvailability(listener){return featureAvailabilityRuntime.subscribe(listener)}
const featureAvailabilityViews=new Map();
function bindFeatureAvailabilityView(element,render){
 for(const view of featureAvailabilityViews.keys())if(!view.isConnected)featureAvailabilityViews.delete(view);
 featureAvailabilityViews.set(element,render);
}
subscribeFeatureAvailability(()=>{
 for(const [element,render] of [...featureAvailabilityViews]){
  if(!element.isConnected)featureAvailabilityViews.delete(element);
  else render();
 }
});
function featureUnavailableMessage(key){return ({emailPassword:'Email/password sign-in',google:'Google sign-in',apple:'Apple sign-in',facebook:'Facebook sign-in',replacementLookup:'Live replacement-value lookup'}[key]||'This feature')+' is currently turned off. '+(key==='replacementLookup'?'You can still enter and save a value manually.':'Use another available sign-in method.');}
async function requireFeatureAvailable(key,options={force:true}){
 await refreshFeatureAvailability(options);
 if(!featureAvailable(key))throw Object.assign(Error(featureUnavailableMessage(key)),{code:'feature/unavailable'});
 return currentFeatureAvailability();
}
let featureAvailabilityStarted=false;
function initializeFeatureAvailability(){
 if(featureAvailabilityStarted)return;featureAvailabilityStarted=true;
 const refresh=event=>{if(!globalThis.document?.hidden)void refreshFeatureAvailability({force:!event||event.type==='online'})};
 refresh();
 globalThis.window?.addEventListener?.('focus',refresh);
 globalThis.window?.addEventListener?.('online',refresh);
 globalThis.document?.addEventListener?.('visibilitychange',refresh);
}
async function iosStartupDeadline(work,label,ms=20000){
 if(!isIOSNative())return work;
 let timer;
 try{return await Promise.race([work,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+' timed out. Check your internet connection and retry.')),ms)})])}
 finally{clearTimeout(timer)}
}
function showStartupStatus() {
  // The first-launch notice stays in the app until a destination screen replaces it.
  if ($('#app').querySelector('#testingNotice')) return;
  $('#app').innerHTML = '<p class="startup-status" role="status">Opening your library…</p>';
}
async function clearNativeIdentitySession(){
 if(!globalThis.Capacitor?.isNativePlatform?.())return;
 const plugin=globalThis.Capacitor?.Plugins?.FirebaseAuthentication;
 if(typeof plugin?.signOut!=='function'||typeof plugin?.getCurrentUser!=='function')throw Error('Native sign-in session cleanup is unavailable.');
 await plugin.signOut();
 const remaining=await plugin.getCurrentUser();
 if(remaining?.user?.uid)throw Error('The native sign-in session could not be cleared.');
}
async function signOutAccount(){
 let nativeFailure;
 try{await clearNativeIdentitySession()}catch(error){nativeFailure=error}
 await sdk.signOut(auth);
 if(nativeFailure)alert('Your app account is signed out, but the native sign-in session could not be confirmed clear. Close and reopen the app to finish signing out.');
}
let webSubscriptionAccess=null;
async function requireWebSubscription(owner,renew=false){
 // Only startup needs a new personal-library checkpoint. Continue checking
 // the actual entitlement on every renewal, including the exact expiry.
 const prior=renew&&webSubscriptionAccess?.owner===owner?webSubscriptionAccess:null;
 const functions=await firebaseModule('functions');
 const result=await functions.httpsCallable(functions.getFunctions(sdk.getApp(),'us-central1'),'getSubscriptionAccess')(prior?{}:{bookSync:1});
 if(cloudUser?.uid!==owner||auth.currentUser?.uid!==owner)throw Error('Account changed.');
 const access=result.data;
 if(access?.canUseWeb!==true||(access.paidThroughMs!=null&&
    (!Number.isSafeInteger(access.paidThroughMs)||access.paidThroughMs<=Date.now()))){
  webSubscriptionAccess=null;
  throw Object.assign(Error('Web access requires active paid Premium. Manage your plan in the mobile app.'),{code:'subscription-web-required'});
 }
 webSubscriptionAccess={owner,bookSync:prior?prior.bookSync:access.bookSync||null,plan:access.plan,betaTester:access.betaTester===true,paidThroughMs:access.paidThroughMs??null,graceStore:access.graceStore||null,checkedAt:Date.now()};
 if(typeof showBillingGrace==='function')showBillingGrace();
}
function webSubscriptionIsCurrent(owner,now=Date.now()){
 return webSubscriptionAccess?.owner===owner&&(webSubscriptionAccess.paidThroughMs===null||webSubscriptionAccess.paidThroughMs>now);
}
async function closeExpiredWebLibrary(owner){
 if(cloudUser?.uid!==owner||auth.currentUser?.uid!==owner)return;
 stopLibraryWatch();bookFeed=null;cloudReady=false;webSubscriptionAccess=null;books=[];settings=defaults();cloudBase={books:[],settings:defaults()};
 pendingAdds=[];offlineConflicts.clear();
 if(modal.open)closeModal();
 const message='Web access requires active paid Premium. Manage your plan in the mobile app.';
 loginScreen(message);
 try{await signOutAccount()}finally{if(!auth.currentUser)loginScreen(message)}

}
async function startCloud(){try{checkAndroidAtStartup();initializeIOSUpdates();initializeNativePush()}catch(e){console.warn("Optional update initialization failed",e)};if(!globalThis.Capacitor?.isNativePlatform?.()){refreshWebUpdate();window.addEventListener('focus',refreshWebUpdate)}try{db=await iosStartupDeadline(openDB(),'Opening local library');legacy=await iosStartupDeadline(read(),'Reading local library');if(!globalThis.Capacitor?.isNativePlatform?.()&&'serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});const [a,b,c]=await iosStartupDeadline(Promise.all([firebaseModule('app'),firebaseModule('auth'),firebaseModule('firestore')]),'Loading Firebase modules');sdk={...a,...b,...c};const config=globalThis.TTC_TEST_CONFIG;if(!config?.projectId||config.projectId==='thousandth-chapter')throw Error('Version 1.7 requires a separate test Firebase project. Production library is protected.');const firebaseApp=a.initializeApp(config);await iosStartupDeadline(clearNativeIdentitySession(),'Clearing the previous native sign-in session');auth=isIOSNative()?b.initializeAuth(firebaseApp,{persistence:[b.browserLocalPersistence,b.indexedDBLocalPersistence]}):b.getAuth(firebaseApp);store=c.getFirestore(firebaseApp);initializeFeatureAvailability();const actionParams=new URLSearchParams(location.search);if(actionParams.has('mode')&&actionParams.has('oobCode')){await authActionScreen(actionParams);return}if(actionParams.has('share')){history.replaceState(null,'',location.pathname);}if(isIOSNative()){await iosStartupDeadline(auth.authStateReady(),'Checking your sign-in session')}else await b.setPersistence(auth,b.browserLocalPersistence);b.onAuthStateChanged(auth,async user=>{if(typeof armReadingPrompt==='function')armReadingPrompt(user);if(typeof closeDailyReading==='function')closeDailyReading();clearInterval(refreshTimer);stopLibraryWatch();bookFeed=null;stopHomeThumbs();yearSession?.prompt?.finish();yearSession=null;webSubscriptionAccess=null;mobileAccess=null;cloudReady=false;cloudBusy=false;syncedOwner=null;pendingAdds=[];offlineCached=false;offlineConflicts.clear();stopPushPreferences();pushMessage='';if(connectedCache)stopConnectedCache(!user||user.uid!==cloudUser?.uid);cloudUser=user;rapidActive=false;rapid={added:0,duplicates:0,review:0};if(user?.uid){try{const prior=JSON.parse(localStorage.getItem('ttc-rapid-progress:'+user.uid)||'null');if(prior&&['added','duplicates','review'].every(k=>Number.isSafeInteger(prior[k])&&prior[k]>=0)){rapid=prior}}catch{}}librarySource='own';libraryFilters={};books=[];settings=defaults();cloudBase={books:[],settings:defaults()};if(modal.open)closeModal();if(enrollmentPending)return;if(!user){loginScreen(actionParams.has('share')?'Public library links are retired. Sign in to view libraries shared directly with your account.':'');return}$('#nav').innerHTML='';showStartupStatus();let savedState=null;try{if(!user.emailVerified&&user.email){verificationScreen(user);return}if(!globalThis.Capacitor?.isNativePlatform?.())await offlineDeadline(requireWebSubscription(user.uid));savedState=await offlineRecord(user.uid).catch(()=>null);if(cloudUser?.uid!==user.uid)return;pendingAdds=savedState?.pending||[];if(navigator.onLine===false)throw Object.assign(Error('Offline'),{code:'unavailable'});const access=await offlineDeadline(sdk.getDocFromServer(sdk.doc(store,'approvedUsers',user.uid)));const enrollment=access.exists()?(access.data().enabled===true?'accepted':'suspended'):await enrollAccount(user);if(enrollment==='pending'){pendingApprovalScreen(user);return}if(enrollment!=='accepted'){const message={closed:'Registration is closed. Contact the administrator.',suspended:'This account is suspended. Contact the administrator.',verify:'Verify your email before continuing.',pending:'Your access request is awaiting administrator approval. Sign in again after approval.',declined:'Your access request was declined. Contact the administrator.',unavailable:'Registration is temporarily unavailable. Contact the administrator.',unlisted:'This email is not on the approved tester list. Sign in with the email you used for testing, or contact the organizer.'}[enrollment]||'Access unavailable.';await signOutAccount();loginScreen(message);return}
 if(globalThis.Capacitor?.isNativePlatform?.()&&await openMobileLibrary(user))return;
 if(cloudUser?.uid!==user.uid)return;
 startHomeThumbs(user.uid);
 const data=await loadPersonalLibrary(user,savedState);if(!data||cloudUser?.uid!==user.uid)return;const fresh=!data.hasSettings&&data.books.length===0&&(!access.exists()||access.data().joinedAt!=null);if(fresh||data.settings.onboardingComplete===false){const ref=cloudRefs().settings;await sdk.runTransaction(store,async tx=>{const current=await tx.get(ref);if(!current.exists())tx.set(ref,{libraryName:'My Personal Library',ownershipGoal:1000,goals:{},onboardingComplete:false})});if(cloudUser?.uid!==user.uid)return;const latest=await pullCloud();adopt(latest);if(!profileComplete(settings.userProfile)){profileSetupScreen(user);return}if(latest.settings.onboardingComplete===false){onboardingScreen(user);return}}else adopt(data);if(!profileComplete(settings.userProfile)){profileSetupScreen(user);return}await completeLibraryStartup(user)}catch(e){if(cloudUser?.uid!==user.uid)return;if(e.code==='subscription-web-required'){await closeExpiredWebLibrary(user.uid);return}if(globalThis.Capacitor?.isNativePlatform?.()&&networkFailure(e)){
  try{if(await openMobileLibrary(user,true))return}catch(reason){e=reason}
  if(cloudUser?.uid!==user.uid)return;
 }
 if(globalThis.Capacitor?.isNativePlatform?.()&&activeMobilePremium(user.uid)&&networkFailure(e)&&savedState?.snapshot&&(!savedState.snapshot.bookCursor||savedState.snapshot.bookCursor.owner===user.uid)&&savedState.snapshot.settings?.onboardingComplete!==false){startHomeThumbs(user.uid);configureBookFeed(user.uid,savedState,mobileAccess?.bookSync,true);pendingAdds=savedState.pending;offlineCached=true;adopt(savedState.snapshot);cloudReady=true;startConnectedCache();tab='home';status(syncLabel());render();refreshTimer=setInterval(()=>refreshCloud(),15000);return}$('#app').textContent='Unable to load cloud library: '+e.message;const btn=document.createElement('button');btn.textContent='Retry';btn.onclick=()=>location.reload();$('#app').append(btn)}});window.addEventListener('focus',()=>refreshCloud());window.addEventListener('online',()=>refreshCloud(true));window.addEventListener('offline',()=>{if(cloudReady){offlineCached=true;status(syncLabel())}});

 let idleWatchTimer;
 document.addEventListener('visibilitychange',()=>{
  clearTimeout(idleWatchTimer);
  if(document.hidden){
   if(homeThumbs?.timer)saveHomeThumbs(homeThumbs);
   const watch=libraryWatch;
   idleWatchTimer=setTimeout(()=>{if(document.hidden&&cloudReady&&libraryWatch===watch)stopLibraryWatch()},300000);
  }else refreshCloud();
 });}catch(e){$('#app').textContent='Unable to connect: '+e.message;const btn=document.createElement('button');btn.textContent='Retry';btn.onclick=()=>location.reload();$('#app').append(btn)}}


const themes={Classic:['#183b28','#b58b43','#f3ead6','#183526','#f8efd9','#fff0d0'],Bohemian:['#783d67','#d88436','#fff0df','#49283c','#fffaf2','#ffffff'],Garden:['#416b59','#b36b88','#f4f7eb','#263e34','#fffdf7','#ffffff'],Romantasy:['#342544','#9b65bc','#f1e6f7','#352544','#fffaff','#ffffff'],Cottage:['#8c4d45','#c58c45','#fff0df','#472b28','#fffaf3','#ffffff'],Rainbow:['#344663','#ce667e','#f5f4ff','#253448','#ffffff','#ffffff'],Lavender:['#69528e','#b17caa','#f7efff','#36274c','#fffaff','#ffffff'],Ocean:['#17647a','#288f92','#e6f7f7','#163e50','#ffffff','#ffffff'],Berry:['#772f58','#c15b83','#fff0f4','#4c253d','#fffaff','#ffffff'],Midnight:['#25243b','#c49a55','#222335','#f4eadb','#303149','#ffffff']};
const themeKeys=['--green','--gold','--paper','--ink','--card','--headerInk'];
const themeCacheKey='ttc-dev-last-theme-v1';
function syncNativeStatusBar(color){if(!/^#[0-9a-f]{6}$/i.test(color||''))return;const cap=globalThis.Capacitor;if(cap?.isNativePlatform?.()&&cap.getPlatform()==='android'){document.documentElement.classList.add('native-android','native-app');try{Promise.resolve(cap.Plugins?.TTCUpdater?.setThemeStatusBar({color})).catch(()=>{})}catch(e){console.warn('Optional native theme unavailable',e)}}}

function readableThemeForeground(background,preferred){
 const luminance=hex=>{if(!/^#[0-9a-f]{6}$/i.test(hex||''))return null;const rgb=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]};
 const bg=luminance(background),fg=luminance(preferred);if(bg===null)return '#ffffff';
 if(fg!==null&&(Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05)>=4.5)return preferred;
 return (bg+.05)/.05>=1.05/(bg+.05)?'#000000':'#ffffff';
}
// Rating icons need graphical contrast, not the 4.5:1 body-text fallback.
function ratingThemeColor(surface,preferred){
 const rgb=hex=>hex.slice(1).match(/../g).map(x=>parseInt(x,16));
 const luminance=hex=>rgb(hex).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
 const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
 if(!/^#[0-9a-f]{6}$/i.test(surface)||!/^#[0-9a-f]{6}$/i.test(preferred))return readableThemeForeground(surface,preferred);
 if(contrast(surface,preferred)>=3)return preferred;
 const source=rgb(preferred),target=contrast(surface,'#000000')>=contrast(surface,'#ffffff')?0:255;
 for(let step=1;step<=100;step++){
  const candidate='#'+source.map(x=>Math.round(x+(target-x)*step/100).toString(16).padStart(2,'0')).join('');
  if(contrast(surface,candidate)>=3)return candidate;
 }
 return readableThemeForeground(surface,preferred);
}
function applyTheme(source=settings,remember=cloudReady){if(typeof freeMobile==='function'&&freeMobile()&&!freeStarterThemes.includes(source.theme))source={...source,theme:'Classic'};const name=source.theme||'Classic',custom=source.customTheme;const validCustom=name==='Custom'&&Array.isArray(custom)&&custom.length===6&&custom.every(c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c));const selected=validCustom?'Custom':Object.prototype.hasOwnProperty.call(themes,name)?name:'Classic';const colors=validCustom?custom:themes[selected];themeKeys.forEach((k,i)=>document.documentElement.style.setProperty(k,colors[i]));document.documentElement.style.setProperty('--ttc-button-foreground',readableThemeForeground(colors[0],colors[5]));document.documentElement.style.setProperty('--ttc-card-foreground',readableThemeForeground(colors[4],colors[3]));document.documentElement.style.setProperty('--ttc-meta-green',ratingThemeColor(colors[4],'#21833d'));document.documentElement.style.setProperty('--ttc-meta-red',ratingThemeColor(colors[4],'#b52c38'));const ratingAccent=selected==='Lavender'?colors[0]:colors[1],cardRating=ratingThemeColor(colors[4],ratingAccent),editorRating=ratingThemeColor(colors[2],ratingAccent);document.documentElement.style.setProperty('--ttc-rating-accent',cardRating);document.documentElement.style.setProperty('--ttc-rating-page-ink',ratingThemeColor(cardRating,colors[4]));document.documentElement.style.setProperty('--ttc-rating-editor-accent',editorRating);document.documentElement.style.setProperty('--ttc-rating-editor-page-ink',ratingThemeColor(editorRating,colors[2]));const pillBackground=selected==='Midnight'?'#e9e5d9':ratingThemeColor(colors[2],colors[0]);document.documentElement.style.setProperty('--ttc-pill-background',pillBackground);document.documentElement.style.setProperty('--ttc-pill-foreground',readableThemeForeground(pillBackground,colors[5]));document.documentElement.style.setProperty('--ttc-goal-fill',selected==='Midnight'?'#b8a5ea':'');document.documentElement.style.setProperty('--ttc-goal-track',selected==='Midnight'?'#51536a':'');document.documentElement.style.colorScheme=selected==='Midnight'?'dark':'light';document.querySelector('meta[name="theme-color"]')?.setAttribute('content',colors[0]);syncNativeStatusBar(colors[0]);if(remember){try{localStorage.setItem(themeCacheKey,JSON.stringify({theme:selected,colors:Array.from(colors)}))}catch{}}}
function applyRememberedTheme(){try{const saved=JSON.parse(localStorage.getItem(themeCacheKey)||'null');if(saved&&Array.isArray(saved.colors)&&saved.colors.length===6&&saved.colors.every(c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c))){applyTheme({theme:saved.theme,customTheme:saved.colors},false);return}}catch{}applyTheme({theme:'Classic'},false)}
function appearancePanel(){const d=document.createElement('div');d.className='card';d.innerHTML='<h3>Appearance & Themes</h3><label>Theme</label><select id="themeChoice">'+[...Object.keys(themes),'Custom'].map(k=>'<option value="'+k+'">'+(k==='Classic'?'Classic Library':k)+'</option>').join('')+'</select><div id="themeColors"></div><p><button id="saveTheme" data-confirm-action>Save Theme</button> <button class="secondary" id="resetTheme">Reset Default</button></p>';$('#app').append(d);const choice=$('#themeChoice');choice.value=settings.theme||'Classic';function preview(){const name=choice.value,colors=name==='Custom'?(settings.customTheme||themes.Classic):themes[name];$('#themeColors').innerHTML=name==='Custom'?['Header / buttons','Accent','Background','Text','Cards','Header text'].map((l,i)=>'<label>'+l+'</label><input type="color" data-color="'+i+'" value="'+colors[i]+'">').join(''):'';themeKeys.forEach((k,i)=>document.documentElement.style.setProperty(k,colors[i]));syncNativeStatusBar(colors[0]);$('#themeColors').querySelectorAll('input').forEach(x=>x.oninput=()=>{document.documentElement.style.setProperty(themeKeys[Number(x.dataset.color)],x.value);if(Number(x.dataset.color)===0)syncNativeStatusBar(x.value)})}choice.onchange=preview;preview();$('#saveTheme').onclick=async()=>{const old=clone(settings);settings.theme=choice.value;if(choice.value==='Custom')settings.customTheme=Array.from($('#themeColors').querySelectorAll('input')).map(x=>x.value);if(await commit())toast('Theme saved successfully','success');else{settings=old;applyTheme()}};$('#resetTheme').onclick=async()=>{const old=clone(settings);settings.theme='Classic';if(await commit())toast('Default theme restored','success');else{settings=old;applyTheme()}}}

function profileAppearanceValues(prefs,user){
 const homeTiles=homeTileSelection(prefs,true),homeRows=homeRowSelection(prefs,true);
 const name=Object.hasOwn(themes,prefs.theme)?prefs.theme:prefs.theme==='Custom'?'Custom':'Classic';
 return {userProfile:profilePrefill(user,prefs.userProfile),libraryName:prefs.libraryName||defaults().libraryName,
 theme:name,customTheme:Array.isArray(prefs.customTheme)&&prefs.customTheme.length===6?clone(prefs.customTheme):clone(themes.Classic),
 stretchCoverPhotos:prefs.stretchCoverPhotos===true,
 physicalGoalWidth:sharedGoalWidth(prefs),readingGoalWidth:sharedGoalWidth(prefs),
 trackReadingLog:prefs.trackReadingLog!==false,recommendationLanguage:preferredBookLanguage(prefs),
 showReadingStreak:prefs.showReadingStreak??!!prefs.homeTiles?.includes('streak'),
 physicalGoalEnabled:prefs.physicalGoalEnabled!==false,readingChallengeEnabled:prefs.readingChallengeEnabled!==false,
 bookSliderDisplay:['cover','author','title'].includes(prefs.bookSliderDisplay)?prefs.bookSliderDisplay:'title',
 homeTiles,homeRows,hideRecommendations:prefs.hideRecommendations===true,
 showHomeTiles:prefs.showHomeTiles??(homeTiles.length>0),
 showHomeSliders:prefs.showHomeSliders??homeRows.some(r=>r.kind!=='recommended')};
}
function profileAppearanceChanged(saved,draft){return !equalCanonical(saved,draft)}
function allowProfileNavigation(proceed){
 const panel=document.querySelector('[data-profile-editor]');
 return !panel||panel.hidden||!panel._allowLeave||panel._allowLeave(proceed);
}
function profileAppearancePanel(){
 const app=$('#app');app.querySelector('#nameForm')?.closest('.card')?.remove();
 if(!cloudUser)return;
 const owner=cloudUser.uid,d=document.createElement('section');d.className='card profile-appearance-editor';d.dataset.profileEditor='';
 let saved=profileAppearanceValues(settings,cloudUser),draft=clone(saved),connections=[],connectionState='loading',busy=false,photoJob=0,photoBusy=false,leaving=false;
 d.innerHTML='<h3>Profile &amp; Appearance</h3><div class="profile-edit-section"><h4>Profile</h4><div class="profile-photo-row"><div class="profile-preview"></div><div class="profile-actions"><label class="profile-photo-picker secondary">Choose Photo<input type="file" accept="image/*" data-photo></label><button type="button" class="secondary" data-selfie>Take Selfie</button><button type="button" class="secondary" data-remove-photo data-destructive-action>Remove Photo</button></div></div><div class="profile-name-row"><label>First Name<input autocomplete="given-name" maxlength="60" data-first required></label><label>Last Name<input autocomplete="family-name" maxlength="60" data-last required></label></div>'+
  '<div class="profile-name-row profile-reading-row"><label class="check"><input type="checkbox" data-track-reading-log aria-describedby="readingLogHint"> Track Reading Log</label>'+
  bookLanguageField(draft)+'</div>'+
  '<small id="readingLogHint">Turn off tracking to hide the log and streak and stop daily prompts. Your history stays saved.</small>'+bookLanguageHint+
  '</div><div class="profile-edit-section"><h4>Appearance</h4><label>Library Name<input maxlength="100" data-library required></label><label>Theme<select data-theme>'+[...Object.keys(themes),'Custom'].map(k=>'<option value="'+esc(k)+'">'+esc(k==='Classic'?'Classic Library':k)+'</option>').join('')+'</select></label><div data-custom></div><label class="check"><input type="checkbox" data-stretch-covers> Stretch Covers To Fill Placeholders</label></div>'+
  '<div class="profile-edit-section customize-home"><h4>Customize Home</h4><h5>Show On Home Screen</h5>'+
  '<label class="check"><input type="checkbox" data-recommendations> Recommendations</label>'+
  '<div class="home-goals"><div class="home-goal-options"><label class="check"><input type="checkbox" data-physical><span>Physical Book Collection Goal</span></label>'+
  '<label class="check"><input type="checkbox" data-reading><span>Annual Reading Challenge</span></label></div>'+
  '<label class="goal-size"><span>Goal Width</span><input type="range" min="50" max="100" step="50" data-goals-width aria-label="Home goal width"><span class="width-track" aria-hidden="true"><span>50%</span><span>100%</span></span></label></div>'+
  '<label class="check"><input type="checkbox" data-streak> Reading Streak</label>'+
  '<div class="home-picker-line"><label class="check"><input type="checkbox" data-show-tiles> Tiles</label><button type="button" class="secondary profile-home-option" data-tiles aria-expanded="false" aria-label="Home Page Tiles" hidden><span data-tile-count></span><span class="home-chevron" aria-hidden="true"></span></button></div>'+
  '<div class="home-picker-line"><label class="check"><input type="checkbox" data-show-rows> Sliders</label><button type="button" class="secondary profile-home-option" data-rows aria-expanded="false" aria-label="Home Page Book Sliders" hidden><span data-row-count></span><span class="home-chevron" aria-hidden="true"></span></button></div>'+
  '</div>'+
  '<div data-slider-section class="profile-edit-section" hidden><h4>Book Slider Display</h4><div class="slider-choice" role="radiogroup" aria-label="Book Slider Display">'+
  [['cover','Cover Only'],['author','Cover &amp; Author'],['title','Cover &amp; Title']].map(([value,label])=>'<label><input type="radio" name="sliderDisplay" value="'+value+'"><span>'+label+'</span></label>').join('')+
  '</div><div class="dash-shelf" data-slider-sample></div></div><div class="profile-edit-footer"><div class="row"><button type="button" data-save data-confirm-action>Save</button><button type="button" class="secondary" data-close>Close</button></div></div>';
 app.append(d);
 const get=k=>d.querySelector('[data-'+k+']'),dirty=()=>profileAppearanceChanged(saved,draft),validOwner=()=>cloudUser?.uid===owner&&auth.currentUser?.uid===owner;
 function update(){
  get('save').disabled=!dirty()||busy||photoBusy;
  get('close').disabled=busy;
  const section=get('slider-section');
  const rows=draft.homeRows.filter(r=>r.kind!=='recommended');
  section.hidden=!draft.showHomeSliders||!rows.length;
  if(section.hidden)delete section.dataset.mode;
  else if(section.dataset.mode!==draft.bookSliderDisplay){
   section.dataset.mode=draft.bookSliderDisplay;
   section.querySelectorAll('input').forEach(input=>input.checked=input.value===draft.bookSliderDisplay);
   const sample=get('slider-sample');
   sample.innerHTML=books.slice(0,6).map(b=>sliderBookMarkup(b,draft.bookSliderDisplay,readingEligible(owner))).join('');
   sample.querySelectorAll('button').forEach(btn=>{btn.tabIndex=-1;btn.setAttribute('aria-disabled','true')});
   requestAnimationFrame(()=>{if(sample.isConnected)fitSliderCaptions(sample)});
  }
  get('recommendations').checked=!draft.hideRecommendations;
  for(const [key,enabled,count,label] of [['tiles',draft.showHomeTiles,draft.homeTiles.length,'Tiles'],['rows',draft.showHomeSliders,rows.length,'Sliders']]){
   get('show-'+key).checked=enabled;
   const button=get(key),summary=count?count+' Selected':'Select '+label;
   button.hidden=!enabled;button.querySelector('span').textContent=summary;
   button.setAttribute('aria-label','Home Page '+(key==='rows'?'Book ':'')+label+', '+summary);
  }
  get('streak').disabled=busy||!draft.trackReadingLog;
  get('streak').checked=draft.trackReadingLog&&draft.showReadingStreak;
  get('remove-photo').disabled=!draft.userProfile.photo||photoBusy||busy;get('selfie').disabled=photoBusy||busy;
 }
 function avatar(){d.querySelector('.profile-preview').replaceChildren(profileAvatar(draft.userProfile))}
 function drawCustom(){
  const area=get('custom');area.replaceChildren();
  if(draft.theme!=='Custom')return;
  ['Header / Buttons','Accent','Background','Text','Cards','Header Text'].forEach((name,i)=>{
   const label=document.createElement('label'),input=document.createElement('input');label.textContent=name;input.type='color';input.value=draft.customTheme[i];label.append(input);area.append(label);
   input.oninput=()=>{draft.customTheme[i]=input.value;applyTheme(draft,false);update()};
  });
 }
 function fill(){
  get('first').value=draft.userProfile.firstName;get('last').value=draft.userProfile.lastName;get('library').value=draft.libraryName;
  get('theme').value=draft.theme;get('stretch-covers').checked=draft.stretchCoverPhotos;get('physical').checked=draft.physicalGoalEnabled;get('reading').checked=draft.readingChallengeEnabled;
  get('track-reading-log').checked=draft.trackReadingLog;
  get('recommendation-language').value=draft.recommendationLanguage;
  {
   const slider=get('goals-width');slider.value=sharedGoalWidth(draft);slider.setAttribute('aria-valuetext',slider.value+'%');
   slider.oninput=slider.onchange=()=>{draft.physicalGoalWidth=draft.readingGoalWidth=Number(slider.value);slider.setAttribute('aria-valuetext',slider.value+'%');update()};
  }
  avatar();drawCustom();update();
 }
 for(const [field,key] of [['first','firstName'],['last','lastName']])get(field).oninput=()=>{draft.userProfile[key]=get(field).value;avatar();update()};
 get('library').oninput=()=>{draft.libraryName=get('library').value;update()};
 get('theme').onchange=()=>{draft.theme=get('theme').value;drawCustom();applyTheme(draft,false);update()};
 get('stretch-covers').onchange=()=>{draft.stretchCoverPhotos=get('stretch-covers').checked;update()};
 get('recommendation-language').onchange=()=>{draft.recommendationLanguage=get('recommendation-language').value;update()};
 get('track-reading-log').onchange=()=>{draft.trackReadingLog=get('track-reading-log').checked;update()};
 get('recommendations').onchange=()=>{draft.hideRecommendations=!get('recommendations').checked;update()};
 for(const [kind,flag] of [['tiles','showHomeTiles'],['rows','showHomeSliders']]){
  get('show-'+kind).onchange=()=>{closeOptions();draft[flag]=get('show-'+kind).checked;update()};
 }
 get('streak').onchange=()=>{draft.showReadingStreak=get('streak').checked;update()};
 get('physical').onchange=()=>{draft.physicalGoalEnabled=get('physical').checked;update()};
 get('reading').onchange=()=>{draft.readingChallengeEnabled=get('reading').checked;update()};
 get('photo').onchange=()=>{const file=get('photo').files[0];get('photo').value='';applyPicture(file)};
 get('selfie').onclick=async()=>{const file=await takeProfileSelfie();if(validOwner()&&d.isConnected)applyPicture(file)};
 const applyPicture=async(file)=>{if(!file)return;const job=++photoJob;photoBusy=true;update();try{const photo=await resizeProfilePhoto(file);if(job===photoJob&&d.isConnected&&validOwner()){draft.userProfile.photo=photo;avatar()}}catch(e){if(d.isConnected)toast(e.message||'Unable To Open Photo','error')}finally{if(job===photoJob){photoBusy=false;update()}}};
 function confirmRemoval(){
  const box=orgShell('Confirm Removal','<p>Are you sure you want to remove your profile photo?</p><div class="row"><button type="button" data-yes data-destructive-action>Yes</button><button type="button" class="secondary" data-no>No</button></div>');
  box.querySelector('[data-no]').onclick=()=>closeModal();
  box.querySelector('[data-yes]').onclick=()=>{photoJob++;photoBusy=false;draft.userProfile.photo='';avatar();update();closeModal();toast(dirty()?'Photo Removal Applied. Save To Keep Changes.':'Photo Removal Applied. All Changes Saved.','success')};
 }
 get('remove-photo').onclick=confirmRemoval;
 async function save(){
  if(busy||photoBusy||!dirty()||!validOwner())return false;
  closeOptions();const next=clone(draft);next.userProfile.firstName=next.userProfile.firstName.trim();next.userProfile.lastName=next.userProfile.lastName.trim();next.libraryName=next.libraryName.trim();
  if(!catalogLanguage.has(next.recommendationLanguage)||!profileComplete(next.userProfile)||!next.libraryName||next.libraryName.length>100||(next.userProfile.photo&&!profilePhotoValid(next.userProfile.photo))){toast('Please Complete All Required Fields.','error');return false}
  if(!profileAppearanceChanged(saved,next)){draft=clone(saved);fill();return true}
  const previous=settings;busy=true;d.querySelectorAll('input,select,button').forEach(el=>el.disabled=true);update();
  try{
   if(cloudBusy||offlineSyncOwner||pendingAdds.length||navigator.onLine===false)throw Error('Connect And Complete Pending Sync Before Saving.');
   const edited=Object.fromEntries(Object.keys(next).filter(key=>!equalCanonical(next[key],saved[key])).map(key=>[key,next[key]]));settings={...settings,...edited};await cloudSave();
   if(!validOwner())return false;
   saved=profileAppearanceValues(settings,cloudUser);draft=clone(saved);fill();applyTheme(settings);document.querySelector('header small').textContent=settings.libraryName;toast('Changes Saved Successfully.','success');return true;
  }catch(e){if(validOwner()){settings=previous;applyTheme(draft,false);toast('Unable To Save. '+(e.message||'Please Try Again.'),'error')}return false}
  finally{busy=false;if(d.isConnected){d.querySelectorAll('input,select,button').forEach(el=>el.disabled=false);fill()}}
 }
 d._hasUnsaved=()=>dirty()||busy||photoBusy;
 function exit(){leaving=true;applyTheme(settings);go('home')}
 d._allowLeave=(proceed=exit)=>{
  if(leaving)return true;
  if(busy||photoBusy)return false;
  if(!dirty())return true;
  const box=orgShell('Unsaved Changes','<p>Would You Like To Save Your Changes Before Leaving?</p><div class="profile-leave-actions"><button type="button" data-save-leave data-confirm-action>Save And Close</button><button type="button" data-discard data-destructive-action>Discard Changes</button><button type="button" class="primary theme-cancel" data-stay>Cancel</button></div>');box.classList.add('unsaved-changes-dialog');box.querySelector('.row.spread button')?.remove();
  box.querySelector('[data-stay]').onclick=()=>closeModal();
  box.querySelector('[data-discard]').onclick=()=>{closeModal();closeOptions();draft=clone(saved);fill();applyTheme(settings);proceed()};
  box.querySelector('[data-save-leave]').onclick=async()=>{closeModal();if(await save())proceed()};
  return false;
 };
 get('save').onclick=()=>save();
 get('close').onclick=()=>{if(d._allowLeave())exit()};
 function closeOptions(){
  const box=d.querySelector('.profile-home-dropdown');if(!box)return;
  get(box.dataset.kind).setAttribute('aria-expanded','false');box.remove()
 }
 function openOptions(kind){
  const trigger=get(kind),expanded=trigger.getAttribute('aria-expanded')==='true';
  closeOptions();if(expanded||trigger.hidden)return;
  const tiles=kind==='tiles',key=tiles?'homeTiles':'homeRows',original=clone(draft[key]);
  const position=tiles?-1:original.findIndex(r=>r.kind==='recommended');
  let selection=clone(tiles?original:original.filter(r=>r.kind!=='recommended')),source='own';
  const box=document.createElement('div');box.className='home-options-dialog profile-home-dropdown';box.dataset.kind=kind;
  box.setAttribute('role','group');box.setAttribute('aria-label',tiles?'Choose Tiles':'Choose Sliders');
  box.innerHTML='<div class="profile-option-scroll" data-options></div><div class="profile-popup-footer row"><button type="button" data-apply data-confirm-action>Apply</button><button type="button" class="secondary" data-cancel>Cancel</button></div>';
  trigger.setAttribute('aria-expanded','true');trigger.parentElement.after(box);
  const area=box.querySelector('[data-options]');
  function stage(){
   const result=clone(selection);
   if(position>=0)result.splice(position,0,original[position]);
   draft[key]=result;update()
  }
  function cancel(){draft[key]=original;closeOptions();update();trigger.focus({preventScroll:true})}
  box.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel()}};
  function draw(){
   const pos=area.scrollTop;area.replaceChildren();
   function option(label,checked,change,index,indices){
    const row=document.createElement('div');row.className='home-option';const l=document.createElement('label');l.className='check';const input=document.createElement('input');input.type='checkbox';input.checked=checked;l.append(input,document.createTextNode(' '+label));row.append(l);input.onchange=()=>{change(input.checked);stage();draw();[...area.querySelectorAll('.home-option label')].find(el=>el.textContent.trim()===label)?.querySelector('input')?.focus({preventScroll:true})};
    if(checked&&indices){for(const [direction,symbol] of [[-1,'↑'],[1,'↓']]){const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=symbol;b.setAttribute('aria-label',direction<0?'Move Up':'Move Down');const i=indices.indexOf(index),j=i+direction;b.disabled=j<0||j>=indices.length;b.onclick=()=>{const target=indices[j];[selection[index],selection[target]]=[selection[target],selection[index]];stage();draw()};row.append(b)}}
    area.append(row);
   }
   if(kind==='tiles'){
    const indices=selection.map((_,i)=>i);
    for(const key of [...selection,...Object.keys(homeTileLabels).filter(k=>!selection.includes(k))])option(homeTileLabels[key],selection.includes(key),checked=>{selection=checked?[...selection,key]:selection.filter(k=>k!==key)},selection.indexOf(key),indices);
   }else{
    const l=document.createElement('label');l.textContent='Library Source';const select=document.createElement('select');const available=[{id:'own',libraryName:'My Library'},...connections];for(const c of available){const o=document.createElement('option');o.value=c.id;o.textContent=c.libraryName;select.append(o)}if(!available.some(c=>c.id===source))source='own';select.value=source;select.onchange=()=>{source=select.value;draw()};l.append(select);if(available.length>1)area.append(l);
    if(connectionState!=='ready'){const p=document.createElement('p');p.className='muted';p.textContent=connectionState==='loading'?'Loading Connected Libraries…':'Connected Libraries Unavailable. Existing Selections Are Preserved.';area.append(p)}
    const allowed=Object.keys(homeRowLabels).filter(k=>k!=='recommended'&&(source==='own'||connections.find(c=>c.id===source)?.collections?.includes(sharedRowScope(k))));
    const indices=selection.flatMap((r,i)=>r.source===source&&allowed.includes(r.kind)?[i]:[]),chosen=indices.map(i=>selection[i].kind);
    for(const key of [...chosen,...allowed.filter(k=>!chosen.includes(k))])option(homeRowLabels[key],chosen.includes(key),checked=>{selection=checked?[...selection,{source,kind:key}]:selection.filter(r=>r.source!==source||r.kind!==key)},selection.findIndex(r=>r.source===source&&r.kind===key),indices);
    if(new Set(selection.map(r=>r.source)).size>1){const h=document.createElement('h4');h.textContent='Overall Row Order';area.append(h);const indices=selection.map((_,i)=>i);selection.forEach((r,i)=>{const row=document.createElement('div');row.className='home-option';const label=document.createElement('span');label.textContent=(r.source==='own'?'My Library':connections.find(c=>c.id===r.source)?.libraryName||'Unavailable Connected Library')+' · '+homeRowLabels[r.kind];row.append(label);for(const delta of [-1,1]){const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=delta<0?'↑':'↓';b.setAttribute('aria-label',delta<0?'Move Up':'Move Down');b.disabled=i+delta<0||i+delta>=indices.length;b.onclick=()=>{[selection[i],selection[i+delta]]=[selection[i+delta],selection[i]];stage();draw()};row.append(b)}area.append(row)})}
   }
   const reset=document.createElement('button');reset.type='button';reset.className='secondary';reset.textContent=kind==='tiles'?'Restore Default Tiles':'Restore Default Sliders';reset.onclick=()=>{selection=kind==='tiles'?defaultHomeTiles.slice():homeRowSelection({}).filter(r=>r.kind!=='recommended');stage();draw()};area.append(reset);area.scrollTop=pos;
  }
  box.querySelector('[data-apply]').onclick=()=>{
   const changed=!equalCanonical(original,draft[key]);closeOptions();trigger.focus({preventScroll:true});
   if(changed)toast(dirty()?'Changes Applied Successfully. Save To Keep Changes.':'Changes Applied. All Changes Saved.','success');else toast(dirty()?'No New Changes To Apply. Unsaved Changes Remain.':'No Changes To Apply.')
  };
  box.querySelector('[data-cancel]').onclick=cancel;
  draw();
  requestAnimationFrame(()=>{if(box.isConnected)box.scrollIntoView({block:'nearest'})});
  if(kind==='rows'&&connectionState==='loading')connectionPromise.then(()=>{if(area.isConnected)draw()});
 }
 get('slider-section').onchange=e=>{draft.bookSliderDisplay=e.target.value;update()};
 get('tiles').onclick=()=>openOptions('tiles');get('rows').onclick=()=>openOptions('rows');
 // Some system fonts are wider even at the same font size. Keep the full
 // labels on one line and leave the width control and row height untouched.
 const goalLabels=d.querySelector('.home-goal-options');
 function fitGoalLabels(){
  if(!goalLabels.clientWidth)return;
  const spans=[...goalLabels.querySelectorAll('.check span')];
  const fit=Math.min(1,...spans.map(el=>el.clientWidth/Math.max(1,el.scrollWidth)));
  for(const el of spans)el.style.transform=fit<1?'scaleX('+fit+')':'';
 }
 if(typeof ResizeObserver==='function'){
  const observer=new ResizeObserver(()=>{if(d.isConnected)fitGoalLabels();else observer.disconnect()});
  observer.observe(goalLabels)
 }
 fitGoalLabels();
 const connectionPromise=connectionCall({action:'list'},owner).then(data=>{if(validOwner()){connections=data.connections.filter(c=>c.direction==='incoming'&&c.status==='accepted');connectionState='ready'}}).catch(()=>{connectionState='error'});
 fill();
}

function goalPreferencesPanel(){
  const panel = document.createElement('div');
  panel.className = 'card';
  panel.innerHTML = `<h3>Show on Home Screen</h3>
    <form id="goalPreferences">
      <label class="check"><input type="checkbox" name="physical"> Physical Book Collection Goal</label>
      <label class="check"><input type="checkbox" name="reading"> Annual Reading Challenge</label>
      <p><button type="submit" data-confirm-action>Save Goal Preferences</button></p>
    </form>`;
  $('#app h2').after(panel);
  const form = $('#goalPreferences');
  function showSavedChoices() {
    form.elements.physical.checked = settings.physicalGoalEnabled !== false;
    form.elements.reading.checked = settings.readingChallengeEnabled !== false;
  }
  showSavedChoices();
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    if (button.disabled) return;
    button.disabled = true;
    const previous = settings;
    const updated = {...settings, physicalGoalEnabled: form.elements.physical.checked,
      readingChallengeEnabled: form.elements.reading.checked};
    settings = updated;
    try {
      if (await commit({refreshView: false})) {
        toast('Home Screen preferences saved', 'success');
      } else if (settings === updated) {
        settings = previous;
        showSavedChoices();
        if (!form.isConnected) render();
      }
    } finally {
      button.disabled = false;
    }
  };
}
async function findMissingCover(b){
 if(!validISBN(cleanISBN(b.isbn||''))||b.cover)return null;
 const isbn=normISBN(b.isbn);
 const entries=await ttcCatalogLookup(isbn,'isbn','',isbn);
 const cover=catalogCoverFromProvider(entries.find(x=>normISBN(x.book.isbn)===isbn)?.book.cover);
 return improveCatalogCover({isbn,cover},()=>true,()=>{});
}
let coverScanRunning=false,coverScanStop=false,coverScanReport='',coverScanAttempted=new Set(),coverScanOwner='';
function coverPanel(){const d=document.createElement('div');d.className='card ttc-compact-health';const missing=books.filter(b=>!b.demo&&!b.cover),eligible=missing.filter(b=>validISBN(cleanISBN(b.isbn||''))),n=eligible.length;d.innerHTML='<h3>Book Covers</h3><p>Find missing covers automatically or add them manually.</p><div class="stat-lines">'+[['Missing covers',missing.length],['Eligible for ISBN lookup',n],['Require manual cover',missing.length-n]].map(([label,count])=>'<div><span>'+label+'</span><strong>'+count+'</strong></div>').join('')+'</div>'+(!missing.length?'<p class="muted">✓ All books have covers!</p>':'')+'<button id="refreshCovers" '+(!n||coverScanRunning?'disabled':'')+'>Scan All Missing Book Covers</button> <button class="secondary" id="resumeCovers" hidden>Continue Scan</button><p id="coverProgress" role="status"></p>';$('#app').append(d);$('#coverProgress').textContent=coverScanReport;const resume=$('#resumeCovers');resume.hidden=coverScanRunning||coverScanOwner!==cloudUser?.uid||!eligible.some(b=>!coverScanAttempted.has(b.id))||!coverScanAttempted.size;$('#refreshCovers').onclick=()=>scanMissingCovers(false);resume.onclick=()=>scanMissingCovers(true)}
async function scanMissingCovers(resume){if(!cloudReady||cloudBusy||coverScanRunning||!cloudUser)return alert('Cloud sync is busy. Try again.');const owner=cloudUser.uid;if(!resume||coverScanOwner!==owner)coverScanAttempted=new Set();coverScanOwner=owner;coverScanRunning=true;coverScanStop=false;cloudBusy=true;let found=0,checked=0,total=0,unavailable=0,changedElsewhere=0,error='';const overlay=document.createElement('div');overlay.className='operation-progress';overlay.setAttribute('role','status');overlay.innerHTML='<strong id="coverScanText">Preparing cover scan…</strong><progress id="coverScanBar" max="1" value="0"></progress><small id="coverScanDetail"></small><button class="secondary" id="coverScanStop">Stop & Finish</button>';document.body.append(overlay);overlay.querySelector('#coverScanStop').onclick=()=>{coverScanStop=true;overlay.querySelector('#coverScanStop').disabled=true;overlay.querySelector('#coverScanText').textContent='Stopping after current lookup…'};const show=()=>{coverScanReport='Checked '+checked+' of '+total+' · '+found+' covers added · '+unavailable+' not found';overlay.querySelector('#coverScanText').textContent=coverScanReport;overlay.querySelector('#coverScanBar').max=Math.max(1,total);overlay.querySelector('#coverScanBar').value=checked;overlay.querySelector('#coverScanDetail').textContent=Math.floor(100*checked/Math.max(1,total))+'% complete';const p=$('#coverProgress');if(p)p.textContent=coverScanReport};if($('#refreshCovers'))$('#refreshCovers').disabled=true;if($('#resumeCovers'))$('#resumeCovers').hidden=true;try{const fresh=await pullCloud(),refs=cloudRefs();if(cloudUser?.uid!==owner)throw Error('Account changed');const candidates=fresh.books.filter(b=>!b.demo&&!b.cover&&validISBN(cleanISBN(b.isbn||''))&&!coverScanAttempted.has(b.id));total=candidates.length;show();for(const b of candidates){if(coverScanStop)break;if(cloudUser?.uid!==owner)throw Error('Account changed');const inspected=await findMissingCover(b),url=inspected?.url;if(cloudUser?.uid!==owner)throw Error('Account changed');if(url){const changed=await sdk.runTransaction(store,async tx=>{const ref=sdk.doc(refs.books,b.id),snap=await tx.get(ref);if(!snap.exists()||snap.data().cover||snap.data().demo||snap.data().isbn!==b.isbn)return false;tx.update(ref,{cover:url,catalogCoverFrame:inspected.frame||null});return true});if(changed)found++;else changedElsewhere++}else unavailable++;coverScanAttempted.add(b.id);checked++;show();if(!coverScanStop&&checked<total)await new Promise(r=>setTimeout(r,350))}}catch(e){error=e.message||'Lookup failed'}finally{coverScanRunning=false;coverScanReport=(error?'Scan interrupted: '+error+'. ':coverScanStop?'Scan stopped. ':'Scan complete. ')+checked+' of '+total+' checked; '+found+' covers added; '+unavailable+' not found'+(changedElsewhere?'; '+changedElsewhere+' changed elsewhere':'')+'. Saved covers are retained.';try{if(cloudUser?.uid===owner){adopt(await pullCloud());render();status('Cloud synced')}}catch{coverScanReport+=' Refresh the library to see saved changes.'}cloudBusy=false;overlay.remove();const p=$('#coverProgress');if(p)p.textContent=coverScanReport;const btn=$('#refreshCovers');if(btn)btn.disabled=!books.some(b=>!b.demo&&!b.cover&&validISBN(cleanISBN(b.isbn||'')));toast(coverScanReport);}}


function bulkPanel(){const d=document.createElement('div');d.className='card';d.innerHTML='<h3>Demo Library & Protected Reset</h3><input id="demoFile" type="file" accept=".json,application/json"><div class="reset-actions"><button class="danger" id="resetLibrary">Delete Library</button><button class="danger" id="removeDemo" data-destructive-action>Remove Sample Books</button></div>';$('#app').append(d);$('#demoFile').onchange=async e=>{try{const file=e.target.files[0];if(!file)return;const data=JSON.parse(await file.text());if(data.version!==1||data.demo!==true||!Array.isArray(data.books)||data.books.length>2000||!data.books.every(b=>b.demo===true&&/^demo-[a-z0-9-]+$/i.test(b.id)&&typeof b.title==='string')||new Set(data.books.map(b=>b.id)).size!==data.books.length)throw Error('Choose a valid demo library file');if(!confirm('Add '+data.books.length+' fictional demo records? Real books will be preserved.'))return;await bulkChange(data.books,false)}catch(e){alert(e.message)}};$('#removeDemo').onclick=()=>{if(confirm('Remove all demo records only? Real books will remain.'))bulkChange([],true)};$('#resetLibrary').onclick=()=>{if(!confirm('1 of 4: Delete ALL books, wishlists and reading journals from your cloud account?'))return;if(!confirm('2 of 4: This affects every connected device. Have you exported a backup?'))return;if(prompt('3 of 4: Type DELETE LIBRARY to confirm')!=='DELETE LIBRARY')return;if(!confirm('4 of 4: Permanently delete the entire book collection now?'))return;bulkChange([],false,true)}}
function bulkProgress(done,total){let el=$('#bulkProgress');if(!el){el=document.createElement('div');el.id='bulkProgress';el.className='operation-progress';el.setAttribute('role','status');document.body.append(el)}el.innerHTML='<strong>Processing library: '+done+' / '+total+'</strong><progress max="'+Math.max(1,total)+'" value="'+done+'"></progress><small>'+Math.floor(100*done/Math.max(1,total))+'% complete</small>'}
async function bulkChange(incoming,removeDemo,removeAll=false){if(!cloudReady||cloudBusy||pendingAdds.length||offlineSyncOwner)return alert('Please sync pending books before running this operation.');cloudBusy=true;try{const refs=cloudRefs(),fresh=await pullCloud(),existing=new Map(fresh.books.map(b=>[b.id,b]));const changes=removeAll||removeDemo?fresh.books.filter(b=>removeAll||b.demo===true).map(b=>({id:b.id,old:b})):incoming.filter(b=>!existing.has(b.id)).map(b=>({id:b.id,next:withoutRetiredBookFields(b)}));for(let i=0;i<changes.length;i+=40){const group=changes.slice(i,i+40);status('Processing '+i+' / '+changes.length,{working:true});bulkProgress(i,changes.length);await sdk.runTransaction(store,async tx=>{const snaps=await Promise.all(group.map(b=>tx.get(sdk.doc(refs.books,b.id))));group.forEach((b,j)=>{const ref=sdk.doc(refs.books,b.id),snap=snaps[j];if(b.next){if(!snap.exists())tx.set(ref,b.next)}else if(snap.exists()&&equalCanonical(snapshotBook(snap,b.id),b.old))tx.delete(ref);else if(snap.exists())throw Error('A book changed on another device; retry after reviewing your library')})})}bulkProgress(changes.length,changes.length);adopt(await pullCloud());scheduleCatalogIndex(cloudUser?.uid);render();status('Cloud synced');toast('Library updated: '+changes.length+' records processed')}catch(e){alert('Operation may be partially complete: '+e.message);try{adopt(await pullCloud());render()}catch{}status('Review library and retry if needed')}finally{cloudBusy=false;$('#bulkProgress')?.remove();}}
const shareChoices=[['owned','Inventory'],['tbr','TBR'],['wishlist','Wishlist'],['recent','Recently Added'],['readHistory','Recently Read'],['readingStatus','Currently Reading']];
async function connectionCall(data,owner=cloudUser?.uid){
 const f=await firebaseModule('functions');
 if(!owner||cloudUser?.uid!==owner||auth.currentUser?.uid!==owner)throw Error('Account changed');
 typeof ttcCount==='function'&&ttcCount('connections.'+data.action);
 const result=await f.httpsCallable(f.getFunctions(sdk.getApp(),'us-central1'),(['list','leave','revoke','setAccess','editCollections','editRole','editBorrowing','homeRow'].includes(data.action)||String(data.action).startsWith('loan')?'libraryProfileConnections':'libraryConnections'))(data);
 if(cloudUser?.uid!==owner||auth.currentUser?.uid!==owner)throw Error('Account changed');
 if(Array.isArray(result.data?.books))typeof ttcCount==='function'&&ttcCount('connections.'+data.action+'.rows',result.data.books.length);
 return result.data;
}
function canShareBack(item,connections){return item.direction==='incoming'&&item.status==='accepted'&&!connections.some(c=>c.direction==='outgoing'&&normalizedEmail(c.recipientEmail)===normalizedEmail(item.ownerEmail)&&['accepted','pending'].includes(c.status))}
function statusBadge(value){const b=document.createElement('span');const label=String(value||'Unknown');b.textContent=label.charAt(0).toUpperCase()+label.slice(1);b.className='connection-status '+(['connected','accepted'].includes(label.toLowerCase())?'status-positive':['disconnected','declined','revoked','expired'].includes(label.toLowerCase())?'status-negative':'status-neutral');return b}
function connectedLibrariesPanel(){
 const user=cloudUser;if(!user)return;
 const d=document.createElement('div');d.className='card';
 d.innerHTML='<section class="card"><h3>Users With Access To My Library</h3><div class="invite-row"><button id="connectInvite">Invite To View My Library</button></div><p id="connectionStatus" role="status"></p><div id="connectionRows"></div></section><section class="card shared-bottom"><h3>Libraries Shared With Me</h3><div id="incomingRows"></div></section>';
 $('#app').append(d);const info=d.querySelector('#connectionStatus'),rows=d.querySelector('#connectionRows');
 let busy=false,lastList='';
 const same=()=>cloudUser?.uid===user.uid&&auth.currentUser?.uid===user.uid;
 async function call(data){return connectionCall(data,user.uid)}
 const labels=collections=>shareChoices.filter(([key])=>collections.includes(key)).map(([,label])=>label).join(', ');
 function button(label,action,style='secondary',decision=''){const b=document.createElement('button');b.type='button';b.className=style;b.textContent=label;if(decision)b.setAttribute(decision==='affirmative'?'data-confirm-action':'data-destructive-action','');b.onclick=action;return b}
 async function change(id,action,question){
  if(busy||(question&&!confirm(question)))return;busy=true;info.textContent='Updating connection…';
  try{await call({id,action});connectedCache?.invalidate();startConnectedCache()?.refresh();busy=false;await load();if(d.isConnected)toast('Connection updated')}
  catch(e){info.textContent=e.message||'Connection could not be updated.'}finally{busy=false}
 }
 async function load(){
  if(busy||!same()||!d.isConnected)return;busy=true;if(!rows.children.length)info.textContent='Loading connections…';
  try{
   const result=await call({action:'list'});if(!d.isConnected)return;const key=JSON.stringify(result.connections);if(key===lastList){info.textContent='';return}lastList=key;rows.replaceChildren();d.querySelector('#incomingRows').replaceChildren();
   const grouped=[['Libraries Shared With Me',result.connections.filter(c=>c.direction==='incoming')],['Users With Access To My Library',result.connections.filter(c=>c.direction==='outgoing')]];
   for(const [heading,items] of grouped.reverse()){
    const section=heading==='Libraries Shared With Me'?d.querySelector('#incomingRows'):rows;
    if(!items.length){const p=document.createElement('p');p.className='muted';p.textContent='None yet.';section.append(p)}
    for(const item of items){
     const card=document.createElement('div');card.className='card connection-card';
     const name=document.createElement('strong');name.textContent=profileName(item.profile)||(item.direction==='incoming'?item.libraryName:item.recipientEmail);name.title=name.textContent;if(item.direction!=='incoming'&&!profileComplete(item.profile)){name.classList.add('single-line-email');name.tabIndex=0;name.onclick=()=>alert(name.textContent);name.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();alert(name.textContent)}}};const top=document.createElement('div');top.className='connection-heading';if(profileComplete(item.profile))top.append(profileAvatar(item.profile));const identity=document.createElement('div');identity.className='connection-identity';identity.append(name);top.append(identity,statusBadge(item.status==='accepted'?'Connected':item.status==='pending'?'Pending':item.status==='expired'?'Expired':item.status));card.append(top);
     const details=document.createElement('p');details.className='muted';details.textContent='Shared Lists: '+labels(item.collections)+(item.status==='accepted'?' · Access: '+(item.role==='contributor'?'Contributor':'Viewer'):'');if(item.direction==='incoming'||profileComplete(item.profile)){if(item.direction==='incoming'&&profileComplete(item.profile)){const lib=document.createElement('p');lib.className='connection-library-name';lib.textContent=item.libraryName;identity.append(lib)}const email=document.createElement('p');email.className='muted connection-email single-line-email';const address=item.direction==='incoming'?item.ownerEmail:item.recipientEmail;email.textContent=address;email.title=address;email.tabIndex=0;email.onclick=()=>alert(address);email.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();alert(address)}};card.append(email)}card.append(details);
     if(item.direction==='incoming'&&item.status==='pending')card.append(button('Accept',()=>change(item.id,'accept'),'primary','affirmative'),button('Decline',()=>change(item.id,'decline','Decline this connection invitation?'),'secondary','destructive'));
     if(canShareBack(item,result.connections))card.append(button('Share My Library Back',()=>openConnectionInvite(item.ownerEmail),'primary'));
     if(item.direction==='incoming'&&item.status==='accepted'){const actions=document.createElement('div');actions.className='connection-actions';actions.append(button('Open In Library',()=>go('library',{source:item.id}),'primary'),button('Remove Connection',()=>change(item.id,'leave','Remove this connection?'),'secondary','destructive'));card.append(actions)}
     if(item.direction==='outgoing'&&item.status==='pending'){const delivery=document.createElement('p');delivery.className='muted';delivery.textContent=item.emailStatus==='sent'?'E-mail: Sent':item.emailStatus==='skipped'?'No invitation email was sent.':item.emailStatus==='sending'?'Email delivery not confirmed.':'Email not sent or not confirmed.';card.append(delivery,button('Resend Email',async()=>{if(busy)return;busy=true;info.textContent='Sending email…';try{const r=await call({action:'resend',id:item.id});busy=false;await load();info.textContent=r.emailStatus==='sent'?'E-mail: Sent':r.emailStatus==='skipped'?'No invitation email was sent.':r.emailStatus==='limited'?'Email limit reached. Wait at least ten minutes before retrying.':'Invitation remains pending; email not confirmed.'}catch(e){info.textContent=e.message}finally{busy=false}},'secondary','affirmative'))}
     if(item.direction==='outgoing'&&['accepted','paused'].includes(item.status)){
      const actions=document.createElement('div');actions.className='connection-actions permissions';
      for(const mode of ['Edit','Access','Contribute','Borrowing']){
       const b=button(mode,()=>permissionDialog(item,mode,name.textContent));b.disabled=item.status==='paused'&&mode!=='Access';actions.append(b);
      }
      card.append(actions);
     }else if(item.direction==='outgoing')card.append(button('Remove Invitation',()=>change(item.id,'revoke','Remove this invitation or access?'),'danger'));
     section.append(card);
    }
   }
   info.textContent='';
  }catch(e){info.textContent='Connections unavailable: '+(e.message||'Try again later.')}finally{busy=false}
 }
 d._loadConnections=load;
 d.querySelector('#connectInvite').onclick=()=>openConnectionInvite();
 function permissionDialog(item,mode,name){
  if(busy||!same())return;
  const lists=mode==='Edit',access=mode==='Access',role=mode==='Contribute',inventory=item.collections.includes('owned');
  const options=lists?shareChoices:access?[['accepted','Allow Access'],['paused','Temporarily Revoke Access'],['revoke','Permanently Revoke Access']]:
   role?[['contributor','Allow Contributions'],['viewer','Do Not Allow Contributions']]:[['yes','Allow Borrowing'],['no','Do Not Allow Borrowing']];
  const value=access?item.status:role?item.role:item.borrowingAllowed?'yes':'no';
  const before=lists?options.filter(([k])=>item.collections.includes(k)).map(([k])=>k):[value];
  const note=lists?'Choose the lists this reader can see. Removing Inventory also turns off borrowing.':
   access?'A pause keeps the current lists and permissions until you restore access. Permanent removal requires a new invitation.':
   role?'Contributors can correct shared book details. Your notes, ratings, ownership and reading history stay private.':
   inventory?'Allow this reader to request new loans from your Inventory. Existing loans stay unchanged.':'Share Inventory before allowing new borrowing requests.';
  const popup=document.createElement('dialog');
  popup.className='sharing-options';popup.setAttribute('aria-label',mode+' · '+name);
  popup.innerHTML='<h2>'+esc(lists?'Edit Shared Lists':mode)+'</h2><strong>'+esc(name)+'</strong><p>'+esc(note)+'</p><form>'+
   options.map(([k,label])=>'<label class="check"><input type="'+(lists?'checkbox':'radio')+'" name="option" value="'+esc(k)+'" '+
    (before.includes(k)?'checked ':'')+(mode==='Borrowing'&&k==='yes'&&!inventory?'disabled':'')+'>'+esc(label)+'</label>').join('')+
   '<p role="alert"></p><div class="permission-footer"><button data-confirm-action disabled>Apply</button><button type="button" class="secondary">Close</button></div></form>';
  const form=popup.querySelector('form'),message=form.querySelector('[role=alert]'),apply=form.querySelector('button');
  const choices=()=>new FormData(form).getAll('option');
  function update(){
   const picked=choices();
   apply.disabled=busy||!picked.length||JSON.stringify(picked)===JSON.stringify(before);
   message.textContent=!picked.length?'Choose at least one list. To stop sharing, use Access.':'';
   apply.classList.toggle('danger',picked[0]==='revoke');
  }
  form.onchange=update;
  form.querySelector('[type=button]').onclick=()=>{if(!busy)popup.close()};
  popup.oncancel=e=>{if(busy)e.preventDefault()};
  popup.onclose=()=>popup.remove();
  form.onsubmit=async e=>{
   e.preventDefault();if(!same()||busy||apply.disabled)return;
   const selected=choices(),pick=selected[0];
   if(access&&pick==='revoke'&&!confirm('Permanently remove access for '+name+'? A new invitation will be required.'))return;
   const payload=lists?{action:'editCollections',collections:selected}:access?pick==='revoke'?{action:'revoke'}:{action:'setAccess',status:pick}:
    role?{action:'editRole',role:pick}:{action:'editBorrowing',allowed:pick==='yes'};
   busy=true;apply.disabled=true;
   try{
    await call({id:item.id,...payload});popup.close();
    if(!same())return;
    connectedCache?.invalidate();startConnectedCache()?.refresh();busy=false;lastList='';await load();
    if(d.isConnected)toast('Sharing settings updated','success');
   }catch(error){busy=false;update();message.textContent=error.message||'Unable to update permissions.'}
   finally{busy=false}
  };
  document.body.append(popup);popup.showModal();
 }
 function openConnectionInvite(email=''){
  if(busy)return;
  modal.innerHTML='<h2>Connect to My Library</h2><form id="connectionInviteForm"><label>Email of the Registered User</label><input name="email" type="email" maxlength="254" required><fieldset><legend>Collections to share</legend>'+shareChoices.map(([key,label])=>'<label class="check"><input type="checkbox" name="collections" value="'+key+'" '+(key==='owned'?'checked':'')+'> '+label+'</label>').join('')+'</fieldset><p class="muted">We will attempt to email the recipient. They can accept under Manage → Sharing. The invitation expires after seven days. Accepted access remains until you revoke it or they remove it. No notes, ratings, valuation or private photographs are shared.</p><p role="alert" id="connectionInviteError"></p><div class="editor-action-bar row" data-edit-actions><button class="primary action-button" type="submit" data-confirm-action>Send Connection Invitation</button><button type="button" id="cancelConnectionInvite" class="secondary">Cancel</button></div></form>';if(!modal.open)modal.showModal();modal.scrollTop=0;
  const form=modal.querySelector('form'),status=form.querySelector('[role="alert"]');form.elements.email.value=email;if(email)form.elements.email.readOnly=true;$('#cancelConnectionInvite').onclick=()=>closeModal();
  form.onsubmit=async e=>{e.preventDefault();if(busy)return;const values=new FormData(form),collections=values.getAll('collections');if(!collections.length){status.textContent='Select at least one collection.';return}busy=true;const btn=form.querySelector('[type="submit"]');btn.disabled=true;status.textContent='Creating invitation…';
   try{const r=await call({action:'invite',email:values.get('email'),collections});if(form.isConnected&&modal.open)closeModal();busy=false;await load();if(d.isConnected)toast(r.emailStatus==='sent'?'Invitation created and email sent':r.emailStatus==='skipped'?'Invitation created':'Invitation created; email not confirmed')}
   catch(err){if(status.isConnected)status.textContent=err.message||'Invitation could not be created.'}finally{busy=false;btn.disabled=false}
  };
 };

}




function quickReview(b,catalog=false){if(freeMobile())return alert('Rapid Scan requires Premium.');const source=b,owner=cloudUser?.uid;
 if(!b.cover){editBook(null,b,false,catalog);return}
 b={...b};const duplicate=books.some(x=>x.isbn&&b.isbn&&normISBN(x.isbn)===normISBN(b.isbn));modal.innerHTML='<h2>Review Scanned Book</h2><div class="row"><div id="quickCoverPreview">'+cover(b,true)+'</div><div><h3>'+esc(b.title)+'</h3><p>'+esc(b.author)+'</p><small>'+esc(b.isbn)+'</small></div></div>'+(duplicate?'<p class="muted">This ISBN is already in your library. Save another copy only if intended.</p>':'')+'<label>Format</label><select id="quickFormat">'+['Hardcover','Paperback','Mass market paperback','Other','eBook','Kindle eBook','Audiobook'].map(x=>'<option '+(x===(b.format||'Paperback')?'selected':'')+'>'+x+'</option>').join('')+'</select><label class="check"><input type="checkbox" id="quickOwned"> I Own This Book</label><label class="check"><input type="checkbox" id="quickSigned"> Signed copy</label><label class="check"><input type="checkbox" id="quickArc"> Advance Reader Copy (ARC)</label><div class="editor-action-bar row" data-edit-actions><button type="button" class="primary action-button" id="quickSave" data-confirm-action>Save &amp; Next</button> <button class="primary" id="quickFinish" data-confirm-action>Save &amp; Finish</button> <button class="secondary" id="quickEdit">Full Details</button> <button class="secondary" id="quickSkip">Skip</button> <button type="button" class="secondary" id="quickBoxSet">This Is A Boxed Set</button></div>';if(!modal.open)modal.showModal();const preview=$('#quickCoverPreview');
 const quickOwned=$('#quickOwned');
 const syncQuickOwnership=()=>{
  for(const input of [$('#quickSigned'),$('#quickArc')]){
   input.closest('label').hidden=input.disabled=!quickOwned.checked;
  }
 };
 quickOwned.onchange=syncQuickOwnership;syncQuickOwnership();
 const coverJob=catalog&&catalogCoverURL(b.cover)?watchCatalogCover(source,()=>preview.isConnected&&modal.open&&cloudUser?.uid===owner,(url,frame)=>{
  b.cover=url;if(frame)b.catalogCoverFrame=frame;else delete b.catalogCoverFrame;preview.innerHTML=cover(b,true,{preview:true});
 }):null;
 $('#quickBoxSet').onclick=()=>editSeriesSet('',b);$('#quickEdit').onclick=()=>editBook(null,{...b,format:$('#quickFormat').value,owned:$('#quickOwned').checked,signed:$('#quickSigned').checked,arc:$('#quickArc').checked},false,catalog);$('#quickSave').hidden=!rapidActive;
 $('#quickSkip').onclick=()=>{if(rapidActive)nextRapidScan();else closeModal()};const saveQuick=async(finish)=>{
 if(cloudBusy||!preview.isConnected||!modal.open||cloudUser?.uid!==owner)return;
 const buttons=[$('#quickSave'),$('#quickFinish'),$('#quickEdit'),$('#quickSkip'),$('#quickBoxSet')];
 if(buttons[0].disabled)return;
 buttons.forEach(btn=>btn.disabled=true);
 if(coverJob?.pending&&!coverJob.image){
  const button=buttons[Number(finish)],caption=button.textContent;
  button.textContent='Checking Cover…';
  try{await waitForCatalogCover(coverJob)}finally{button.textContent=caption}
  if(!preview.isConnected||!modal.open||cloudUser?.uid!==owner)return;
  if(cloudBusy){buttons.forEach(btn=>btn.disabled=false);return}
  if(!coverJob.image){b.cover='';delete b.catalogCoverFrame}
 }
 if(!$('#quickOwned').checked&&!confirm('Save without an ownership collection?')){buttons.forEach(btn=>btn.disabled=false);return}if(duplicate&&!confirm('Save another copy of this ISBN?')){buttons.forEach(btn=>btn.disabled=false);return}const old=books;books=[...books,applyOwnership(formatSpecificBook({...b,id:uid(),format:$('#quickFormat').value,signed:$('#quickSigned').checked,arc:$('#quickArc').checked,owned:$('#quickOwned').checked,tbr:false,wishlist:false,status:'Not started',rating:0,readings:[],language:b.language||'English',added:new Date().toISOString(),acquired:''}))];if(await commit()){rapid.added++;rapidSummary();if(finish){closeModal();toast(bookSavedMessage(),'success');endRapid();if(tab==='add'&&$('#lookupResults'))$('#lookupResults').replaceChildren()}else if(rapidActive&&tab==='add'){toast(bookSavedMessage(),'success');nextRapidScan()}else{closeModal();toast(bookSavedMessage(),'success')}}else{books=old;buttons.forEach(btn=>btn.disabled=false)}};$('#quickSave').onclick=()=>saveQuick(false);$('#quickFinish').onclick=()=>saveQuick(true)}
let moreTab='account',healthScope='all',healthCategory='all',healthField='',healthOnlyMissing=false,healthPage=0,healthScroll=false;
function openCustomizeHome(){if(freeMobile())return alert('Custom Home layouts require Premium.');openMore('profile');requestAnimationFrame(()=>requestAnimationFrame(()=>{if(moreTab!=='profile')return;const heading=[...document.querySelectorAll('#app h3,#app h4')].find(h=>h.textContent.trim()==='Customize Home'&&!h.closest('[hidden]')),target=heading?.closest('.profile-edit-section')||heading;if(!target)return;const root=ttcScrollRoot(),native=root!==document.scrollingElement,rail=document.querySelector('.more-rail'),offset=(native?root.getBoundingClientRect().top:document.querySelector('body>header').getBoundingClientRect().bottom)+(rail?.getBoundingClientRect().height||0)+6;const top=Math.max(0,Math.min(root.scrollHeight-root.clientHeight,root.scrollTop+target.getBoundingClientRect().top-offset));root.scrollTo({top,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}))}
function openMore(t){if(t==='health'&&globalThis.TTCCollectionIntelligence?.open)return globalThis.TTCCollectionIntelligence.open();go('more',t)}
function iconsAndBadgesPanel(){
 const panel=document.createElement('section');
 panel.className='card symbols-guide';
 panel.dataset.moreSection='guide';
 panel.setAttribute('aria-label','Icons & Badges');
 const row=(icon,title,text)=>'<li><span class="symbol-sample">'+icon+'</span><div>'+(title?'<strong>'+esc(title)+'</strong>':'')+esc(text)+'</div></li>';
 const badge=(caption,text,kind='')=>row(collectionPill(caption,kind),'',text);
 const section=(title,icon,items)=>'<details name="ttc-symbols"><summary>'+icon+'<span>'+esc(title)+'</span></summary><ul>'+items.join('')+'</ul></details>';
 const bookIcon=content=>'<svg width="22" height="22" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+content+'</svg>';
 const scanner="<svg viewBox=\"0 0 24 24\" width=\"22\" height=\"22\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" aria-hidden=\"true\"><path d=\"M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M7 7v10m3-10v10m4-10v10m3-10v10\"/></svg>";
 const editionTypes=[
  ['Physical','A printed copy without a specified binding.'],['Hardcover','A book with a rigid cover.'],
  ['Paperback','A book with a flexible cover.'],['Mass Market Paperback','A pocket-size paperback.'],
  ['eBook','A digital text edition.'],['Kindle eBook','An edition for Kindle.'],
  ['Audiobook','A recorded edition. Progress uses time or a percentage.'],['Other','Shown when you select Other under Format while adding or editing a book.']
 ];
 const tileText={
  physical:'Print copies you own.',digital:'Your eBooks and audiobooks together.',ebook:'Digital text editions you own.',audio:'Audio editions you own.',
  signed:'Copies marked as signed.',firstEdition:'Copies marked as first editions.',arc:'Advance copies in your collection.',
  read:'Books you’ve finished.',tbr:'Books you plan to read.',wishlist:'Books you want to get.',bookClub:'Your book club selections.',
  favorites:'Books marked as favorites.',borrowed:'Books you borrowed.',reading:'Books in progress, including audiobooks.',lendable:'Copies you offer to lend.',
  shelves:'Browse your virtual shelves.',collections:'Browse your custom groups.',completeSets:'Series with every listed volume.',
  partialSets:'Series with missing volumes.',missingSetBooks:'Volumes you still need to complete a series.'
 };
 panel.innerHTML=[
  section('ISBN & ASIN',scanner,[
   row('<b class="guide-positive">✓</b>','Valid ISBN','The check digit is correct. Confirm the edition matches your copy.'),
   row('<b class="guide-negative">✕</b>','Invalid ISBN','Check the digits or scan the barcode again.'),
   row(scanner,'Scan ISBN','Point the camera at the barcode. Green corners indicate a valid number.'),
   row(asinMark('verified'),'Verified ASIN','Open Library matched the identifier to the edition.'),
   row(asinMark('unverified'),'Unverified ASIN','The format looks right, but the edition is unconfirmed. The source may be offline.'),
   row(asinMark('invalid'),'Invalid ASIN','Use ten letters or digits, without spaces or hyphens.')
  ]),
  section('Reading Progress',dashIcon('ebook'),[
   row(collectionPill('Reading','',72),'Print or eBook','Yellow shows the percentage read.'),
   row(collectionPill('Reading','',40,true),'Audiobook','Headphones mark audio progress. The status is still Reading.'),
   badge('Read','You marked this book as finished.')
  ]),
  section('Book Details & Notes',dashIcon('library'),[
   row(bookIcon("<rect x=\"2\" y=\"5\" width=\"12\" height=\"23\" rx=\"2\"/><rect x=\"18\" y=\"5\" width=\"12\" height=\"23\" rx=\"2\"/><path d=\"M6 5V28 M22 5V28 M9 12H11 M9 16H11 M25 12H27 M25 16H27\"/>"),'Book Match','View matching copies, including books you linked by hand.'),
   row(bookIcon("<circle cx=\"11\" cy=\"8\" r=\"5\"/><path d=\"M2 28V23Q2 17 11 17Q15 17 17 19 M18 23L26 8L30 10L22 25L16 29Z M24 12L28 14\"/>"),'Author Match','Find books by the same author in connected libraries.'),
   row("<svg aria-hidden=\"true\" viewBox=\"0 0 32 32\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M16 3C8 3 2 8 2 15c0 4 2 7 6 9l-2 6 9-4h1c8 0 14-5 14-11S24 3 16 3Z\"/><path d=\"M10 15h.5m5.3 0h.5m5.3 0h.5\" stroke-width=\"3\"/></svg>",'Thoughts & Feelings','Open your private notes for this book.'),
   row(ratingStars(3.5),'Personal Rating','Each filled book is one point. This shows 3½ out of 5.'),
   row(bookBadgeIcon('ebook'),'Open eBook','Follow the link you saved for this eBook.'),
   row(bookBadgeIcon('audiobook'),'Open Audiobook','Open the saved audiobook link.'),
   row('›','Book Details','Open the full record for this copy.'),
   row('<b class="guide-positive">✓</b>','Accept','Replace the current field with the suggested value.'),
   row('<span class="guide-merge"><svg viewBox="0 0 24 24" width="23" height="23" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.35"><path d="M5 20v-3c0-5 7-3 7-9V4m7 16v-3c0-5-7-3-7-9M8 8l4-4 4 4"/></svg></span>','Merge','Combine current and suggested genres or authors, then edit the result.'),
   row('<b class="guide-negative">✕</b>','Dismiss','Keep your current value.')
  ]),
  section('Collections',dashIcon('wishlist'),[
   badge('Owned','You own this copy.'),badge('Wishlist','You want to get a copy.'),badge('TBR','To Be Read. You plan to read this book.'),
   badge('Book Club','You selected this book for your book club.'),badge('Borrowed','You borrowed this copy.'),badge('Lendable','You marked this copy as available to lend.')
  ]),
  section('Formats & Special Editions',dashIcon('signed'),[
   ...editionTypes.map(([name,text])=>badge(name,text)),badge('Signed Copy','Your copy has a signature.','signed'),
   badge('First Edition','You identified this copy as a first edition.','first'),badge('ARC','An advance reader copy distributed before publication.','arc')
  ]),
  section('Sharing & Cloud Sync',dashIcon('bookClub'),[
   badge('Inventory','An owned book in a connected library shared with Inventory enabled.'),badge('Recently Added','A book shared through Recently Added in a connected library.'),badge('Recently Read','A book shared through Recently Read in a connected library.'),
   ...[['Pending','Waiting for a reply.'],['Accepted','The reader accepted the invitation.'],['Connected','Library access is active.'],['Declined','The reader declined the invitation.'],['Paused','Access is temporarily suspended.'],['Revoked','The owner withdrew access.'],['Expired','The invitation or access ended.'],['Disconnected','Library access is inactive.']].map(([name,text])=>row(statusBadge(name).outerHTML,'',text)),
   row('<span class="connection-status status-positive guide-cloud">Synced</span>','','Your latest changes have synced to the cloud.'),
   row('<span class="connection-status status-negative guide-cloud">Disconnected</span>','Disconnected From Cloud','Cloud sync is unavailable or has not yet been confirmed.')
  ]),
  section('Reading Streak',dashIcon('goals'),[
   row('✓','Logged Day','You recorded reading for this date.'),row('–','No Entry','Select the date to log reading.'),
   ...[[0,'0 days'],[1,'1 day'],[2,'2–3 days'],[4,'4–6 days'],[7,'7–13 days'],[14,'14–29 days'],[30,'30+ days']].map(([n,label])=>row(streakIcon(n),label,n?'Consecutive days of reading.':'No active reading streak.'))
  ]),
  section('Membership',dashIcon('favorites'),[
   ...[['free','Bronze','Your library stays on this device.'],['monthly','Silver','Monthly Premium access.'],['annual','Gold','Annual Premium access.'],['lifetime','Diamond','Premium for the life of the app.']].map(([plan,name,text])=>row('<span class="guide-plan" data-account-plan="'+plan+'">'+(billingNames[plan]||'Free')+'</span>',name,text))
  ]),
  section('Navigation',dashIcon('more'),[
   ...[['home','Home','Your sliders, goals and totals.'],['library','Library','Browse, search and filter your books.'],['add','Add','Search, scan or enter a book by hand.'],['goals','Goals','Check your reading goals and progress.'],['more','Manage','Open settings, guides and library tools.']].map(([key,label,text])=>row(dashIcon(key),label,text))
  ]),
  section('Home & Organization',dashIcon('home'),[
   ...Object.entries(tileText).map(([key,text])=>row(dashIcon(key),homeTileLabels[key],text))
  ])
 ].join('');
 const search=document.createElement('input'),empty=document.createElement('p');
 search.type='search';search.placeholder='Search icons and badges';search.setAttribute('aria-label','Search icons and badges');
 empty.textContent='No matching icons or badges.';empty.hidden=true;
 panel.prepend(search);panel.append(empty);
 panel._resetGuide=()=>{search.value='';filterGuide()};
 function filterGuide(){
  const query=search.value.trim().toLowerCase();let matches=0;
  for(const group of panel.querySelectorAll('details')){
   const title=group.querySelector('summary').textContent.toLowerCase();
   let found=false;
   for(const item of group.querySelectorAll('li')){
    item.hidden=!!query&&!title.includes(query)&&!item.textContent.toLowerCase().includes(query);
    if(!item.hidden)found=true;
   }
   group.open=false;group.hidden=!found;
   if(found)matches++;
  }
  empty.hidden=matches>0;
 }
 search.addEventListener('input',filterGuide);
 // Use the same accordion behavior in WebViews without named details support.
 panel.addEventListener('toggle',event=>{
  if(event.target.open)for(const other of panel.querySelectorAll('details[open]'))if(other!==event.target)other.open=false;
 },true);
 return panel;
}
function organizeMore(){const app=$('#app'),cards=[...app.children].filter(x=>x.classList.contains('card'));const tabs=[['account','Account & Updates'],['health','Collection Health'],['insurance','Insurance Center'],['profile','Profile & Appearance'],['sharing','Sharing & Invitations'],['backup','Backup & Data'],['guide','Icons & Badges'],['feedback','Feedback & Support'],['about','About']];if(typeof freeMobile==='function'&&freeMobile()){
 for(let i=tabs.length-1;i>=0;i--)if(!['account','health','profile','backup','guide','feedback','about'].includes(tabs[i][0]))tabs.splice(i,1);
}if(cards.some(c=>c._loadBeta))tabs.push(['beta','Admin Panel']);const sectionByHeading={'Free Account':'account','Admin Panel':'beta','Library Valuation':'insurance','Insurance Center':'insurance','Personalize Your Library':'profile','Back Up Your Library':'backup','Import':'backup','Cloud Account':'account','My Profile':'profile','Profile & Appearance':'profile','My Invitations':'sharing','Appearance & Themes':'profile','Customize Home':'profile','Demo Library & Protected Reset':'backup','Book Covers':'health','Collection Health':'health','Application Updates':'account','Notifications':'account','Connected Libraries':'sharing','Users With Access To My Library':'sharing','Feedback & Support':'feedback','About The Thousandth Chapter':'about','Collection Intelligence':'health'};cards.forEach(c=>{const title=c.querySelector('h3');c.dataset.moreSection=sectionByHeading[title?.dataset?.statTitle||title?.querySelector?.('span:first-child')?.textContent||title?.textContent]||'profile'});const ordered=['My Profile','Personalize Your Library','Appearance & Themes','Customize Home'];for(const heading of ordered){const card=cards.find(c=>(c.querySelector('h3')?.dataset?.statTitle||c.querySelector('h3')?.textContent)===heading);if(card&&card.parentNode===app)app.append(card)}const nav=document.createElement('div');nav.className='manage-menu-list';nav.id='moreTabList';nav.setAttribute('aria-label','Manage sections');nav.hidden=true;nav.innerHTML=tabs.map(([k,l])=>'<button type="button" data-more="'+k+'">'+l+'</button>').join('');
 const h=[...app.children].find(c=>c.tagName==='H2'),rail=document.createElement('div'),heading=document.createElement('div'),menu=document.createElement('button');rail.className='more-rail';heading.className='manage-menu-heading';menu.type='button';menu.textContent='Menu ▾';menu.setAttribute('aria-label','Menu');menu.setAttribute('aria-controls',nav.id);menu.setAttribute('aria-expanded','false');if(h)heading.append(h);heading.append(menu);rail.append(heading,nav);app.prepend(rail);
 const picker=app.querySelector('.admin-picker');
 if(picker){
  const dock=()=>{
   // Follow the actual stacked header height for native and browser scroll containers.
   picker.style.top=(parseFloat(getComputedStyle(rail).top)||0)+rail.offsetHeight+'px';
  };
  dock();
  const observer=new ResizeObserver(()=>{if(!rail.isConnected)observer.disconnect();else dock()});
  observer.observe(rail);const banner=document.querySelector('header');if(banner)observer.observe(banner);
 }
 function dismissOutside(e){if(!rail.isConnected||!nav.contains(e.target)&&!menu.contains(e.target))toggleMenu(false)}
 function toggleMenu(open){nav.hidden=!open;menu.textContent=open?'Menu ▴':'Menu ▾';menu.setAttribute('aria-expanded',String(open));if(open){nav.scrollTop=0;document.addEventListener('click',dismissOutside,true)}else document.removeEventListener('click',dismissOutside,true)}
 menu.onclick=()=>toggleMenu(nav.hidden);rail.addEventListener('keydown',e=>{if(e.key==='Escape'&&!nav.hidden){toggleMenu(false);menu.focus();e.stopPropagation()}});
 function select(k){
  if(k==='guide'){
   let page=cards.find(c=>c.dataset.moreSection==='guide');
   if(!page){page=iconsAndBadgesPanel();cards.push(page);app.append(page)}
   else page._resetGuide();
  }
  moreTab=k;if(h)h.textContent='Manage > '+(tabs.find(([key])=>key===k)?.[1]||'Account & Updates');cards.forEach(c=>{c.hidden=c.dataset.moreSection!==k});nav.querySelectorAll('button').forEach(b=>{const active=b.dataset.more===k;b.classList.toggle('active',active);b.setAttribute('aria-current',active?'page':'false')});if(k!=='profile')applyTheme();globalThis.TTCCollectionIntelligence?.mount?.(k==='health'?cards.find(c=>c.id==='collectionIntelligencePage'):null,rail);if(k==='sharing')refreshSharing();if(k==='beta')cards.find(c=>c.dataset.moreSection==='beta')?._loadBeta?.();if(k==='account'){
  cards.find(c=>c._recoverSync)?._recoverSync();
  if(playDistribution&&isAndroidNative())refreshPlayOnAccount()
 }}
 function refreshSharing(){if(rail.isConnected&&moreTab==='sharing'&&!document.hidden&&!modal.open)cards.filter(c=>c.dataset.moreSection==='sharing').forEach(c=>c._loadConnections?.())}
 const sharingTimer=setInterval(()=>{if(!rail.isConnected){clearInterval(sharingTimer);document.removeEventListener('click',dismissOutside,true);window.removeEventListener('focus',refreshSharing);return}refreshSharing()},30000);window.addEventListener('focus',refreshSharing);
 nav.querySelectorAll('button').forEach(b=>b.onclick=()=>{const changed=moreTab!==b.dataset.more;if(changed&&typeof allowProfileNavigation==='function'&&!allowProfileNavigation(()=>b.click()))return;if(changed&&typeof allowNotificationNavigation==='function'&&!allowNotificationNavigation())return;const scrolled=changed&&app.getBoundingClientRect().top<0;if(changed)ttcRememberNavigation();if(b.dataset.more==='health')globalThis.TTCCollectionIntelligence?.resetSection?.();select(b.dataset.more);toggleMenu(false);menu.focus({preventScroll:true});if(scrolled)app.scrollIntoView({block:'start'})});select(moreTab==='intelligence'?'health':moreTab==='invitations'?'sharing':tabs.some(([k])=>k===moreTab)?moreTab:'account');if(moreTab==='health'&&healthScroll){healthScroll=false;$('#healthResults')?.scrollIntoView({block:'nearest'})}}

const auditPresent=v=>typeof v==='string'?v.trim().length>0:v!==undefined&&v!==null;
const auditText=(b,k)=>typeof b[k]==='string'?b[k].trim().length>0:auditPresent(b[k]);
function seriesAuditApplicability(b,sets){
 const has=v=>typeof v==='string'?v.trim().length>0:typeof v==='number'&&Number.isFinite(v);
 const links=sets.filter(s=>setKind(s)==='series').flatMap(s=>s.members.filter(m=>b.id&&m.bookId===b.id));
 return {series:has(b.series)||has(b.volume)||links.length>0,volume:has(b.volume)||links.some(m=>has(m.volume))};
}
function healthPercent(complete,total){return total>0?Math.floor(100*complete/total):0}
// Per-reader review receipts live outside the library and its change feed.
// Hash the saved entry, including the copy ID, so two copies of an ISBN,
// a manual correction and a newly imported copy have independent results.
async function metadataDigest(text){
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return Array.from(new Uint8Array(hash,0,16),n=>n.toString(16).padStart(2,'0')).join('');
}
function metadataVersion(book){
 // Only changes that affect matching or a suggested value need a new
 // lookup. A device can restore fields in a different order, update
 // reading progress or load a cover separately from the catalog data.
 const fields=['id','isbn','noISBN','asin','digitalPlatform','genres','firstEdition',...metadataReviewFields];
 return metadataDigest(JSON.stringify(fields.map(k=>book[k]??'')));
}
function metadataManifest(owner){
 const prefix='metadata-review-v1:'+encodeURIComponent(owner)+':',records=new Map(),keys=new Map();
 const active=()=>cloudUser?.uid===owner&&auth?.currentUser?.uid===owner;
 const cloud=!!(sdk?.getDocsFromServer&&sdk?.setDoc&&store);
 const collection=()=>sdk.collection(store,'users',owner,'metadataReviewsV1');
 // One local range read. Each checkpoint writes only one small receipt,
 // including while the reader is working through a long scan.
 async function loadLocal(){
  const rows=await new Promise((resolve,reject)=>{
   const tx=db.transaction('state','readonly');
   const req=tx.objectStore('state').getAll(IDBKeyRange.bound(prefix,prefix+'\uffff'));
   tx.oncomplete=()=>resolve(req.result);tx.onabort=()=>reject(tx.error)
  });
  for(const row of rows)records.set(row.key,row);
 }
 async function put(row){
  records.set(row.key,row);
  await deviceRecord(prefix+row.key,()=>row)
 }
 let remoteUnavailable=false;
 async function prepare(library,live){
  remoteUnavailable=false;
  await loadLocal();
  const entries=[];
  // Limit simultaneous digest requests on phones and tablets.
  for(let i=0;i<library.length&&live();i+=12){
   entries.push(...await Promise.all(library.slice(i,i+12).map(async book=>{
    const key='b'+await metadataDigest(book.id),version=await metadataVersion(book);
    keys.set(book.id,key);
    return {book,key,version};
   })));
  }
  if(!live())return [];
  // Each of the 16 documents holds a group of receipts. Read only the
  // groups needed for new or edited copies and outstanding decisions.
  const buckets=new Set();
  for(const {key,version} of entries){
   const local=records.get(key);
   if(local?.version!==version||local.state!=='complete')buckets.add(key[1]);
  }
  let snapshot;
  if(cloud&&buckets.size&&navigator.onLine!==false){
   const target=buckets.size===16?collection():
    sdk.query(collection(),sdk.where(sdk.documentId(),'in',[...buckets]));
   try{snapshot=await offlineDeadline(sdk.getDocsFromServer(target))}
   catch(error){
    if(!networkFailure(error))throw error;
    // Keep local decisions visible. A failed read cannot establish that
    // a review is missing, so defer new lookups until the next attempt.
    remoteUnavailable=true;
   }
   if(!live())return [];
  }
  if(snapshot){
   const remote=new Map();
   for(const doc of snapshot.docs)for(const [key,raw] of Object.entries(doc.data())){
    if(typeof raw!=='string')continue;
    try{remote.set(key,JSON.parse(raw))}catch{}
   }
   const restored=[];
   for(const {book,key,version} of entries){
    const row=remote.get(key),local=records.get(key);
    if(!row||row.version!==version||local?.dirty&&local.version===version)continue;
    if(!['complete','pending','later'].includes(row.state)||row.state==='pending'&&!row.evidence?.values)continue;
    if(!local||local.version!==version||local.state!==row.state||local.at!==row.at){
     const receipt={...row,key,bookId:book.id,dirty:false};records.set(key,receipt);restored.push(receipt);
    }
   }
   if(restored.length)await writeLocalBatch(restored);
  }
  return entries.map(({book,key,version})=>{
   const row=records.get(key);
   return {book,version,prior:row?.version===version?row:null}
  })
 }
 async function writeLocalBatch(rows){
  await new Promise((resolve,reject)=>{
   const tx=db.transaction('state','readwrite'),state=tx.objectStore('state');
   for(const row of rows)state.put(row,prefix+row.key);
   tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
  });
 }
 async function remember(book,state,evidence,version){
  const key=keys.get(book.id);
  if(!active()||!key)return;
  const row={key,bookId:book.id,version:version||await metadataVersion(book),state,at:Date.now(),dirty:cloud};
  if(state==='pending'||state==='later'&&evidence?.values?.edition)row.evidence=evidence;
  if(active())await put(row)
 }
 let sending=Promise.resolve();
 function sync(){
  // Coalesce newly checked books by hashed ID. One field per copy allows
  // simultaneous reviews of different books to merge without overwrites.
  sending=sending.catch(()=>{}).then(async()=>{
   if(!cloud||!active())return;
   const groups=new Map();
   for(const [key,row] of records)if(row.dirty){
    const bucket=key[1];
    if(!groups.has(bucket))groups.set(bucket,[]);
    groups.get(bucket).push(row)
   }
   if(!groups.size)return;
   if(navigator.onLine===false)throw Error('Offline');
   const sent=[];
   const writes=await Promise.allSettled([...groups].map(async ([bucket,rows])=>{
    const patch=Object.fromEntries(rows.map(({key,bookId,dirty,...data})=>[key,JSON.stringify(data)]));
    await offlineDeadline(sdk.setDoc(sdk.doc(collection(),bucket),patch,{merge:true}));
    for(const row of rows)if(records.get(row.key)===row){row.dirty=false;sent.push(row)}
   }));
   // Persist successful groups even if another write failed. Only the
   // unsent receipts should be retried when the reader opens this again.
   if(sent.length&&active())await writeLocalBatch(sent);
   const failure=writes.find(result=>result.status==='rejected');
   if(failure)throw failure.reason;
  });
  return sending
 }
 // Restore only local, still-applicable edition evidence when opening
 // Health. No catalog or Firestore access until the reader requests a scan.
 async function savedEditions(library,live){
  await loadLocal();
  const byId=new Map(library.map(b=>[b.id,b])),matches=[];
  for(const row of records.values()){
   if(!live())break;
   if(!row.evidence?.values?.edition)continue;
   const book=byId.get(row.bookId);
   if(book&&row.version===await metadataVersion(book))matches.push([book,row.evidence]);
  }
  return matches;
 }
 return {prepare,remember,sync,savedEditions,get remoteUnavailable(){return remoteUnavailable}}
}
const metadataReviewFields=['title','author','publisher','published','pages','series','volume','boxedSet','genre','language','edition','format'];
const healthEvidenceCache=new Map();
function healthEvidenceKey(b){return (cloudUser?.uid||'')+'|'+(b.id||'')+'|'+(validISBN(cleanISBN(b.isbn||''))?normISBN(b.isbn):[b.title,b.author,b.publisher,b.published,b.format,b.edition,isbnNotIssued(b)?'no-isbn':'unknown-isbn'].map(v=>cleanSearchText(v||'')).join('|'))}
function healthEvidence(b){const e=healthEvidenceCache.get(healthEvidenceKey(b));return e&&Date.now()-e.at<7*86400000?e:null}
async function researchHealthBook(b,fresh=false){
 const key=healthEvidenceKey(b),prior=healthEvidence(b);if(!fresh&&prior)return prior;
 const isbn=!isbnNotIssued(b)&&validISBN(cleanISBN(b.isbn||''))?normISBN(b.isbn):'',title=String(b.title||'').trim(),author=String(b.author||'').trim();
 if(!isbn&&(!title||!author))return {values:{},sources:{},edition:false};
 const query={q:isbn||title,mode:isbn?'isbn':'title-author',title,author,isbn};
 const identityMatch=x=>isbn?validISBN(cleanISBN(x.isbn||''))&&normISBN(x.isbn)===isbn:cleanSearchText(x.title)===cleanSearchText(title)&&cleanSearchText(x.author)===cleanSearchText(author);
 const results=await Promise.allSettled([ttcCatalogLookup(isbn||title,query.mode,author,isbn,true),fetchSearchSource(query,{name:'google',offset:0}),fetchSearchSource(query,{name:'openlibrary',offset:0})]);
 if(isbn&&results[2].status==='rejected'&&!results[0].value?.some(x=>identityMatch(x.book))&&!results[1].value?.rows.some(identityMatch))
  results[2]=(await Promise.allSettled([fetchSearchSource(query,{name:'openlibrary',alternate:true,offset:0})]))[0];
 const hits=results.flatMap((p,i)=>p.status==='fulfilled'?(i===0?p.value.map(x=>({book:x.book,source:'TTC Catalog'})):p.value.rows.map(book=>({book,source:i===1?'Google Books':'Open Library'}))):[]).filter(x=>identityMatch(x.book));
 // An outage with no usable match is not a clean review.
 if(!hits.length&&results.some(r=>r.status==='rejected'))throw Error('Catalog unavailable');
 const fields=metadataReviewFields;
 const editionKeys=['publisher','published','format','edition'],editionHits=isbn?hits:hits.filter(hit=>{const x=hit.book,knownKeys=editionKeys.filter(k=>String(b[k]||'').trim());return knownKeys.length>=2&&knownKeys.every(k=>String(x[k]||'').trim()&&cleanSearchText(x[k])===cleanSearchText(b[k]))});const values={},sources={};for(const k of fields){
  if(!isbn&&!['series','volume','boxedSet','genre'].includes(k)&&!editionHits.length)continue;
  const seen=new Map();
  for(const hit of (isbn||['series','volume','boxedSet','genre'].includes(k)?hits:editionHits)){const v=hit.book[k];if(!catalogFieldPresent(v))continue;const norm=String(v).trim().toLowerCase();if(!seen.has(norm))seen.set(norm,{value:v,sources:[]});seen.get(norm).sources.push(hit.source)}
  if(seen.size===1){const one=[...seen.values()][0];values[k]=one.value;sources[k]=[...new Set(one.sources)].join(', ')}
 }
 const evidence={at:Date.now(),values,sources,edition:!!isbn,editionMatched:!!isbn||editionHits.length>0};if(hits.length){if(healthEvidenceCache.size>1000)healthEvidenceCache.delete(healthEvidenceCache.keys().next().value);healthEvidenceCache.set(key,evidence)}return evidence;
}
function healthPanel(){const d=document.createElement('div');d.className='card ttc-compact-health';d.innerHTML='<h3>Collection Health</h3><section class="score-panel card"><h3>Collection Score</h3><div id="healthTotals"></div><div class="row"><button id="healthVerify" type="button" class="secondary">View Book Metadata</button></div></section><div id="healthSuggestions"></div><div id="healthGroups"></div><section id="healthResults" aria-live="polite"></section>';$('#app').append(d);const audioOnly=b=>media(b)==='audio',pageBased=b=>hasBookFormat(b)&&!audioOnly(b),digitalOnly=b=>media(b)!=='physical',ownedPhysical=canValueCopy,signedOnly=b=>ownedPhysical(b)&&b.signed===true,seriesAudit=b=>{const current=seriesAuditApplicability(b,seriesState()),v=healthEvidence(b)?.values||{};return {series:current.series||catalogFieldPresent(v.series)||catalogFieldPresent(v.volume),volume:current.volume||catalogFieldPresent(v.volume)}},finishedOnly=b=>b.status==='Finished',valueOnly=b=>ownedPhysical(b)&&(known(b.marketValue)||known(b.replacementValue)),wishOnly=b=>b.wishlist===true,readingOnly=b=>b.status==='Reading',always=()=>true;const T=(k,l,ap=always,optional=true,test=b=>auditText(b,k))=>({k,l,ap,optional,test});const N=(k,l,ap=always,optional=true,test=b=>known(b[k]))=>T(k,l,ap,optional,test);const F=(k,l,ap=always)=>T(k,l,ap,true,b=>typeof b[k]==='boolean');const groups=[
['Core Bibliographic Details',[T('title','Title',always,false),T('author','Author(s)',always,false),T('format','Format',always,false,hasBookFormat),T('isbn','Valid ISBN or ASIN',identifierAuditApplies,false,validBookIdentifier),T('published','Publication Date',always,false),T('cover','Cover Photo',always,false,b=>auditText(b,'cover')||b.demo===true)]],['Optional Bibliographic Details',[T('publisher','Publisher'),N('pages','Page count',pageBased,true,b=>known(b.pages)&&Number(b.pages)>0),T('genre','Genre / categories'),T('series','Series',b=>seriesAudit(b).series),T('volume','Series volume',b=>seriesAudit(b).volume),T('language','Language'),T('edition','Edition',b=>editionAuditApplies(b,editionEvidence.get(b)))]],
['Ownership & Organization',[T('collections','Collections',always,true,b=>['owned','tbr','wishlist','bookClub','borrowed'].some(k=>b[k]===true)||['Reading','Finished'].includes(b.status)),F('owned','Ownership flag'),F('tbr','To-be-read flag'),F('wishlist','Wishlist flag'),T('shelf','Bookcase / shelf',ownedPhysical),T('acquired','Date acquired',ownsCopy),F('signed','Signed-copy designation',ownedPhysical),F('firstEdition','First-edition designation',ownedPhysical),F('arc','Advance Reader Copy (ARC) designation',ownsCopy)]],
['Digital & Audiobook Details',[T('digitalPlatform','Digital platform',digitalOnly),T('narrator','Narrator',audioOnly),N('durationMinutes','Audiobook duration',audioOnly,true,b=>known(b.durationMinutes)&&Number(b.durationMinutes)>0)]],
['Signed Copy Details',[T('signatureType','Signature type',signedOnly),T('signedBy','Signed by',signedOnly),T('signedDate','Date signed',signedOnly),T('signingEvent','Signing event / location',signedOnly),T('signatureNotes','Inscription / memories',signedOnly),T('signaturePhoto','Signature photograph',signedOnly)]],
['Financial & Valuation',[N('retailValue','Original retail price',ownedPhysical),N('marketValue','Estimated market value',ownedPhysical),N('replacementValue','Replacement cost',ownedPhysical),T('valuationSource','Valuation source',valueOnly),T('valuationDate','Valuation date',valueOnly),T('valuationNotes','Valuation notes / evidence',valueOnly)]],
['Reading Journal',[T('status','Reading status',always,true),N('currentPage','Current page',b=>readingOnly(b)&&pageBased(b)),N('rating','Personal rating',finishedOnly,true,b=>Number(b.rating)>=0.25&&Number(b.rating)<=5),T('notes','Thoughts & feelings'),T('quotes','Favorite quotes'),T('readings','Reading history',b=>readingOnly(b)||finishedOnly(b),true,b=>Array.isArray(b.readings)&&b.readings.length>0),T('started','Reading start date',b=>readingOnly(b)||finishedOnly(b),true,b=>b.readings?.some(r=>r.started)),T('finished','Reading finish date',finishedOnly,true,b=>b.readings?.some(r=>r.finished))]]
];if(typeof freeMobile==='function'&&freeMobile())return freeHealthSummary(d,groups);
 healthScope=healthCategory='all';const missing=document.createElement('input');missing.type='checkbox';missing.id='healthOnlyMissing';missing.checked=healthOnlyMissing;function list(){return books.slice()}function entries(){const a=list(),counts=new Map();for(const b of a){if(validISBN(cleanISBN(b.isbn||''))){const k=normISBN(b.isbn);counts.set(k,(counts.get(k)||0)+1)}}return [...groups.map(([g,fs])=>[g,fs.map(f=>{const applicable=a.filter(f.ap),rows=applicable.filter(b=>!f.test(b));return {...f,rows,total:applicable.length,undetermined:['series','volume'].includes(f.k)?a.length-applicable.length:0}})]),['Quality Checks',[{k:'duplicates',l:'Possible duplicate ISBN copies',optional:true,total:a.length,rows:a.filter(b=>validISBN(cleanISBN(b.isbn||''))&&(counts.get(normISBN(b.isbn))||0)>1)}]]]}function results(all,scroll=false){const f=all.flatMap(x=>x[1]).find(x=>x.k===healthField),out=$('#healthResults');if(!f){out.innerHTML='';return}const size=50,pages=Math.max(1,Math.ceil(f.rows.length/size));healthPage=Math.min(healthPage,pages-1);out.innerHTML='<div class="row spread"><h3>'+esc(f.l)+' · '+f.rows.length+(f.rows.length===1?' book':' books')+'</h3><button class="secondary" id="healthClose">Close List</button></div><p class="muted">Select a book to edit. This list updates after each save.</p>'+ (f.rows.length?f.rows.slice(healthPage*size,(healthPage+1)*size).map(bookRow).join(''):'<p>No matching records need attention.</p>')+(pages>1?'<div class="row spread"><button class="secondary" id="healthPrev" '+(healthPage===0?'disabled':'')+'>Previous</button><span>Page '+(healthPage+1)+' of '+pages+'</span><button class="secondary" id="healthNext" '+(healthPage>=pages-1?'disabled':'')+'>Next</button></div>':'');$('#healthClose').onclick=()=>{healthField='';out.innerHTML=''};if($('#healthPrev'))$('#healthPrev').onclick=()=>{healthPage--;results(all,true)};if($('#healthNext'))$('#healthNext').onclick=()=>{healthPage++;results(all,true)};if(scroll)out.scrollIntoView({behavior:'smooth',block:'start'})}
function auditIssueLabel(field){
 if(field.k==='duplicates')return 'flagged';
 if(field.k!=='isbn'||!field.rows.length)return 'missing';
 const entered=field.rows.filter(b=>String(b.isbn??'').trim()||enteredASIN(b)).length;
 return entered===field.rows.length?'invalid':entered?'to review':'missing';
}
function draw(){const all=entries(),base=all.filter(([g])=>g!=='Quality Checks').flatMap(x=>x[1]),core=base.filter(f=>!f.optional),n=core.reduce((a,f)=>a+f.total,0),m=core.reduce((a,f)=>a+f.rows.length,0);$('#healthTotals').innerHTML='<div class="audit-summary"><strong>'+books.length.toLocaleString()+(books.length===1?' book':' books')+' reviewed</strong><span>'+(n?healthPercent(n-m,n)+'% core details complete':'No records to audit')+'</span></div>'+bar(healthPercent(n-m,n),100)+'<div class="stat-lines">'+[['Applicable Core Fields',n],['Complete',n-m],['Missing or invalid',m]].map(([l,c])=>'<div><span>'+l+'</span><strong>'+c+'</strong></div>').join('')+'</div><details class="health-score"><summary>Fields Included In Your Score</summary><div class="stat-lines">'+core.filter(f=>f.total||books.length).map(f=>'<div><span>'+esc(f.l)+'</span><strong>'+(f.total?(f.total-f.rows.length)+' of '+f.total:'Not applicable')+'</strong></div>').join('')+'</div>'+
 (core.some(f=>f.k==='format'&&f.rows.length)?'<p class="muted">Select a format so TTC can check the right details for each book.</p>':'')+
 (books.some(isbnOptionalForFormat)?'<p class="muted">For audiobooks and Kindle eBooks, enter an ISBN or a 10-character ASIN. If neither applies, leave both blank. ISBN is optional for other Amazon eBooks and older eBooks with an ASIN.</p>':'')+
 '</details>';const check=document.createElement('label');check.className='check';check.append(missing,' Hide fields with no missing information');d.querySelector('.health-score').before(check);const holder=$('#healthGroups');holder.innerHTML='';for(const [g,fs] of all){if(healthCategory!=='all'&&healthCategory!==g)continue;const visible=fs.filter(f=>(f.total||f.undetermined)&&(!healthOnlyMissing||f.rows.length||f.undetermined));if(!visible.length)continue;const section=document.createElement('div');section.className='audit-group card';section.innerHTML='<h4>'+esc(g)+'</h4>';for(const f of visible){const btn=document.createElement('button');btn.className='audit-row';btn.innerHTML='<span><strong>'+esc(f.l)+'</strong><small>'+(f.optional?'':'Core detail · ')+f.total+' applicable'+(f.undetermined?' · '+f.undetermined+' undetermined':'')+'</small></span><span class="audit-count">'+f.rows.length+' '+auditIssueLabel(f)+' ›</span>';btn.onclick=()=>{healthField=f.k;healthPage=0;results(all,true)};section.append(btn)}holder.append(section)}results(all)}
const verify=$('#healthVerify'),reviewRows=new Map(),deferredBooks=new Set(),editionEvidence=new WeakMap();
const reviewOwner=cloudUser?.uid;
const activeReview=()=>d.isConnected&&reviewDialog?.open&&cloudUser?.uid===reviewOwner&&auth?.currentUser?.uid===reviewOwner;
let verifying=false,manifest=null;
function metadataValues(...values){
 const seen=new Set(),rows=[];
 for(const raw of values.flat().flatMap(v=>String(v??'').split(/[,;|\n]/))){
  const text=raw.trim().replace(/\s+/g,' '),key=text.normalize('NFKC').toLowerCase();
  if(text&&!seen.has(key)){seen.add(key);rows.push(text)}
 }
 return rows
}
function metadataCurrent(book,key){
 const value=key==='genre'&&Array.isArray(book.genres)&&book.genres.length?book.genres:book[key];
 return metadataValues(value).join(', ')
}
function metadataChanges(b,e){
 const changes=[];
  for(const [k,value] of Object.entries(e.values)){
   if(!metadataReviewFields.includes(k)||k==='pages'&&media(b)==='audio'||!catalogFieldPresent(value))continue;
   if(k==='edition'&&!hasEditionEvidence(e))continue;
   const multi=k==='genre'||k==='author',current=multi?metadataCurrent(b,k):b[k];
   const combined=multi?metadataValues(current,value):[];
   if(multi?combined.length===metadataValues(current).length:String(current??'').trim().toLowerCase()===String(value).trim().toLowerCase())continue;
   const key=JSON.stringify([b.id,k,String(b[k]??''),String(value)]);
   if((settings.metadataDismissals||[]).includes(key))continue;
   changes.push({b,k,value,old:b[k],current,merge:multi&&!!current?combined:null,source:e.sources?.[k],key,edition:e.edition,evidenceKey:healthEvidenceKey(b)})
  }
 return changes;
}
async function saveReviewResult(book,evidence,version){
 const changes=metadataChanges(book,evidence);
 const pending={edition:evidence.edition,editionMatched:evidence.editionMatched,values:{},sources:{}};
 for(const change of changes){
  pending.values[change.k]=change.value;pending.sources[change.k]=change.source||'Catalog'
 }
 if(pending.values.edition)editionEvidence.set(book,pending);
 else editionEvidence.delete(book);
 if(changes.length)reviewRows.set(book.id,pending);else reviewRows.delete(book.id);
 const state=deferredBooks.has(book.id)?'later':changes.length?'pending':'complete';
 await manifest.remember(book,state,pending,version)
}
async function syncReviewHistory(){
 const dialog=reviewDialog,history=manifest;
 const retry=dialog?.querySelector('[data-retry-sync]');
 try{
  await history.sync();
  if(retry&&dialog===reviewDialog)retry.hidden=true;
  return '';
 }catch{
  if(retry&&dialog===reviewDialog)retry.hidden=false;
  return 'Reviews saved on this device. Sync will retry when connected.';
 }
}
async function finishReviewChange(book,evidence){
 // Never roll back an already committed book because its checkpoint failed.
 try{await saveReviewResult(book,evidence)}
 catch{return 'Could not save this review on this device. Check available storage.'}
 return syncReviewHistory()
}
function drawSuggestions(){
 if(!reviewDialog?.open||!d.isConnected){if(reviewDialog?.open){reviewDialog.close();reviewDialog.remove();reviewDialog=null}return}
 const listNode=reviewDialog.querySelector('[data-review-list]'),counts=reviewDialog.querySelector('[data-review-counts]'),status=reviewDialog.querySelector('[data-review-status]');
 const changes=[];
 for(const b of list()){
  const evidence=reviewRows.get(b.id);
  if(evidence)changes.push(...metadataChanges(b,evidence).filter(c=>!sessionDeferred.has(c.key)))
 }
 counts.innerHTML=[['Pending',changes.length],['Accepted',reviewCounts.accepted],['Removed',reviewCounts.removed],['Deferred',reviewCounts.deferred]].map(([l,n])=>'<div><strong>'+n+'</strong><small>'+l+'</small></div>').join('');
 const labels=Object.fromEntries(fields.map(([k,l])=>[k,l]));Object.assign(labels,{boxedSet:'Boxed Set',format:'Format',pages:'Page Count',published:'Publication Date',genre:'Genre',volume:'Volume'});
 const valueText=x=>x===undefined||x===null||String(x).trim()===''?'Not Entered':String(x);
 const label=c=>labels[c.k]||c.k;
 const description=c=>c.edition?'A matching ISBN supplied this field.':'Matching title and author supplied this field; verify the edition before accepting.';
 listNode.replaceChildren();for(const c of changes){const row=document.createElement('article');row.className='ttc-metadata-suggestion';row.innerHTML='<div class="ttc-metadata-identity"><button type="button" data-accept aria-label="Accept Suggestion">✓</button>'+(c.merge?'<button type="button" data-merge aria-label="Merge '+esc(label(c))+'" title="Merge '+esc(label(c))+'"><svg viewBox="0 0 24 24" width="23" height="23" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.35"><path d="M5 20v-3c0-5 7-3 7-9V4m7 16v-3c0-5-7-3-7-9M8 8l4-4 4 4"/></svg></button>':'')+'<button type="button" data-remove aria-label="Remove Suggestion">✕</button><div><strong>'+esc(c.b.title)+'</strong><small>'+esc(c.b.author||'')+'</small>'+compactReadingBadge(c.b)+'</div></div><h4>'+esc(label(c))+'</h4><dl><div><dt>Current Value:</dt><dd class="ttc-meta-old">'+esc(valueText(c.current))+'</dd></div><div><dt>Suggested Value:</dt><dd class="ttc-meta-new">'+esc(valueText(c.value))+'</dd></div><div><dt>Source:</dt><dd>'+esc(c.source||'Catalog')+'</dd></div><div><dt>Reason:</dt><dd>'+esc(description(c))+'</dd></div></dl>';
 row.querySelector('[data-accept]').onclick=()=>confirmSuggestion(c,true,label(c));
 if(c.merge)row.querySelector('[data-merge]').onclick=()=>confirmSuggestion(c,true,label(c),true);
 row.querySelector('[data-remove]').onclick=()=>confirmSuggestion(c,false,label(c));listNode.append(row)}
 if(!changes.length)listNode.innerHTML='<p class="muted">'+(verifying?'Checking Books…':'No Pending Suggestions')+'</p>';
 function confirmSuggestion(c,accept,field,merge=false){
  if(reviewBusy||!reviewDialog?.open)return;const confirmation=document.createElement('dialog');confirmation.className='ttc-metadata-confirm';
  if(merge){
   const noun=c.k==='genre'?'Genres':'Authors';
   confirmation.setAttribute('aria-labelledby','metadataMergeTitle');
   confirmation.innerHTML='<div class="ttc-meta-confirm-content"><h2 id="metadataMergeTitle">Merge '+noun+'</h2><strong>'+esc(c.b.title)+'</strong><label class="ttc-meta-edit">'+esc(field)+'<textarea rows="3" data-combined aria-describedby="metadataHelp metadataProblem"></textarea></label><small id="metadataHelp">Separate '+noun.toLowerCase()+' with commas.</small><p id="metadataProblem" class="ttc-meta-old" role="alert" hidden></p></div><div class="ttc-meta-confirm-actions"><button type="button" data-yes data-confirm-action>Save Merge</button><button type="button" class="secondary" data-cancel>Cancel</button></div>';
   confirmation.querySelector('[data-combined]').value=c.merge.join(', ');
  }else confirmation.innerHTML='<div class="ttc-meta-confirm-content"><h2>'+ (accept?'Are You Sure You Want To Make This Change?':'Do You Want To Remove This Suggestion?')+'</h2><strong>'+esc(c.b.title)+'</strong><small>'+esc(c.b.author||'')+'</small>'+compactReadingBadge(c.b)+'<h4>'+esc(field)+'</h4>'+(accept?'<div class="ttc-meta-comparison"><div><small>Current Value</small><s class="ttc-meta-old">'+esc(valueText(c.current))+'</s></div><span aria-hidden="true" class="ttc-meta-arrow">→</span><div><small>Replacement Value</small><strong class="ttc-meta-new">'+esc(valueText(c.value))+'</strong></div></div>':'<p>Current Value: '+esc(valueText(c.current))+'</p><p>Suggestion: '+esc(valueText(c.value))+'</p><p>Your existing book information will remain unchanged.</p>')+'</div><div class="ttc-meta-confirm-actions"><button type="button" data-yes '+(accept?'data-confirm-action':'data-destructive-action')+'>Yes</button>'+(accept?'<button type="button" class="danger" data-cancel>No</button>':'<button type="button" class="secondary" data-later>Remind Me Later</button><button type="button" class="secondary" data-cancel>Cancel</button>')+'</div>';document.body.append(confirmation);confirmation.showModal();const close=()=>{confirmation.close();confirmation.remove()};confirmation.oncancel=e=>{e.preventDefault();if(!reviewBusy)close()};confirmation.querySelector('[data-cancel]').onclick=close;confirmation.querySelector('[data-later]')?.addEventListener('click',async()=>{
   if(reviewBusy||!activeReview()||!reviewRows.has(c.b.id))return;
   reviewBusy=true;
   try{
    await manifest.remember(c.b,'later',reviewRows.get(c.b.id));
    deferredBooks.add(c.b.id);sessionDeferred.add(c.key);reviewCounts.deferred++;
    status.textContent=(await syncReviewHistory())||'This book will be checked again next time.'
   }catch{status.textContent='Could not save the reminder. Try again.'}
   finally{reviewBusy=false;close();drawSuggestions()}
  });
  confirmation.querySelector('[data-yes]').onclick=async()=>{
   if(reviewBusy)return;
   if(cloudBusy){close();status.textContent='Finishing a sync. Try this suggestion again in a moment.';return}
   if(!activeReview()){close();return}
   const owner=reviewOwner,latest=books.find(b=>b.id===c.b.id);
   if(!latest||!equalCanonical(latest[c.k],c.old)||healthEvidenceKey(latest)!==c.evidenceKey||c.k==='genre'&&metadataCurrent(latest,c.k)!==c.current){
    close();status.textContent='The Book Changed. Review The Updated Suggestion.';drawSuggestions();return
   }
   const input=confirmation.querySelector('[data-combined]'),merged=input?metadataValues(input.value):null;
   if(merge&&(!merged.length||c.k==='genre'&&(merged.length>30||merged.some(v=>v.length>100)))){
    const problem=confirmation.querySelector('[role="alert"]');problem.hidden=false;
    problem.textContent=c.k==='genre'?'Enter 1–30 genres with up to 100 characters each.':'Enter at least one author.';
    input.focus();return
   }
   reviewBusy=true;
   confirmation.querySelectorAll('button,textarea').forEach(x=>x.disabled=true);
   try{
    let next=null,sets=null,dismissal=null;
    if(accept){
     next={...latest,[c.k]:merge?merged.join(', '):c.value};
     if(c.k==='format')formatSpecificBook(next);
     if(c.k==='genre'){
      if(merge){next.genres=merged;next.genreManual=true}
      else{delete next.genres;next.genreManual=false}
     }
     if(merge&&metadataValues(merged,c.value).length>merged.length)
      dismissal=JSON.stringify([next.id,c.k,next[c.k],String(c.value)]);
     if(['series','boxedSet','volume'].includes(c.k))sets=syncBookSetDraft(next,latest);
    }else dismissal=c.key;
    const result=await cloudSave(null,{owner,prior:latest,field:c.k,next,dismissal,sets,baseSets:settings.seriesSets||[]});
    if(!activeReview())return;
    const {outcome,book}=result;
    if(outcome==='deleted'){
     reviewRows.delete(latest.id);deferredBooks.delete(latest.id);
     status.textContent='This book was deleted elsewhere. The remaining suggestions are ready.';
    }else if(outcome==='identity'){
     // Never offer evidence for a replaced copy. Only recheck this one.
     reviewRows.delete(book.id);deferredBooks.delete(book.id);
     let evidence;
     try{evidence=await researchHealthBook(book,true)}catch{}
     if(!activeReview())return;
     const warning=evidence?await finishReviewChange(book,evidence):'This copy changed. Check it again when connected.';
     status.textContent=warning||'This copy changed. Review the refreshed suggestions.';
    }else{
     const warning=await finishReviewChange(book,reviewRows.get(latest.id));
     if(outcome==='saved'){
      reviewCounts[accept?'accepted':'removed']++;
      status.textContent=warning||(merge?'Merge Saved Successfully':accept?'Changes Saved Successfully':'Suggestion Removed — Book Information Unchanged');
     }else{
      status.textContent=outcome==='checklist'?'The checklist changed. Review it before confirming again.':
       field+' changed elsewhere. The current value is shown below. Review it before confirming again.';
     }
    }
    if(activeReview()){draw();drawSuggestions()}
   }catch(e){
    if(activeReview())status.textContent=networkFailure(e)||navigator.onLine===false?
     'Connection interrupted. Your suggestion is still pending. Try again when connected.':
     'Could not save. '+(e.message||'Try this suggestion again.');
   }finally{reviewBusy=false;close()}
  };
 }
}
let reviewDialog=null,reviewBusy=false,reviewCounts={accepted:0,removed:0,deferred:0},sessionDeferred=new Set();
function openMetadataReview(){
 if(reviewDialog?.open)return;reviewCounts={accepted:0,removed:0,deferred:0};sessionDeferred=new Set();const dialog=document.createElement('dialog');reviewDialog=dialog;dialog.className='ttc-metadata-review';dialog.innerHTML='<div class="ttc-metadata-header"><div class="row spread"><h2>Verify Book Metadata</h2><button type="button" class="secondary" data-review-close>Close</button></div><div data-review-counts></div><p role="status" data-review-status></p><button type="button" hidden class="secondary" data-retry-sync>Retry Sync</button></div><div data-review-list></div>';document.body.append(dialog);const position=()=>{if(!dialog.isConnected)return;const header=document.querySelector('body > header'),nav=document.querySelector('#nav'),v=window.visualViewport,top=Math.max(v?.offsetTop||0,header?.getBoundingClientRect().bottom||0)+3,bottom=Math.min((v?.offsetTop||0)+(v?.height||window.innerHeight),nav?.getBoundingClientRect().top||window.innerHeight)-3;dialog.style.setProperty('--ttc-review-top',top+'px');dialog.style.setProperty('--ttc-review-height',Math.max(80,bottom-top)+'px')};position();window.addEventListener('resize',position);window.visualViewport?.addEventListener('resize',position);window.visualViewport?.addEventListener('scroll',position);dialog.addEventListener('close',()=>{window.removeEventListener('resize',position);window.visualViewport?.removeEventListener('resize',position);window.visualViewport?.removeEventListener('scroll',position)},{once:true});dialog.showModal();position();const close=()=>{if(reviewBusy)return;dialog.close();dialog.remove();reviewDialog=null};dialog.querySelector('[data-review-close]').onclick=close;dialog.oncancel=e=>{e.preventDefault();close()};drawSuggestions()
}
verify.onclick=async()=>{
 if(verifying||reviewDialog?.open||!reviewOwner||cloudUser?.uid!==reviewOwner||auth?.currentUser?.uid!==reviewOwner)return;
 reviewRows.clear();deferredBooks.clear();
 verifying=true;verify.disabled=true;openMetadataReview();
 const owner=cloudUser.uid,scopeAtStart=healthScope,dialog=reviewDialog;
 const live=()=>d.isConnected&&dialog===reviewDialog&&dialog.open&&cloudUser?.uid===owner&&auth?.currentUser?.uid===owner&&healthScope===scopeAtStart;
 const status=message=>{if(live())dialog.querySelector('[data-review-status]').textContent=message};
 manifest=metadataManifest(owner);
 const retry=dialog.querySelector('[data-retry-sync]');
 const retrySync=async()=>{
  if(!live()||retry.disabled||retry.hidden)return;
  retry.disabled=true;
  try{status((await syncReviewHistory())||'Review history synced.')}
  finally{retry.disabled=false}
 };
 retry.onclick=retrySync;
 // iPadOS can suspend the web view as soon as the reader switches apps.
 // Every result is already in IndexedDB. Flush any outstanding groups too.
 const pause=()=>{if(document.hidden&&live())syncReviewHistory()};
 document.addEventListener('visibilitychange',pause);
 window.addEventListener('online',retrySync);
 dialog.addEventListener('close',()=>{
  document.removeEventListener('visibilitychange',pause);
  window.removeEventListener('online',retrySync);
 },{once:true});
 let checked=0,failed=0,skipped=0,summary='';
 try{
  status('Checking saved reviews…');
  const entries=await manifest.prepare(list(),live),queue=[];
  if(!live())return;
  for(const {book,prior,version} of entries){
   // Another device can dismiss the last suggestion without editing the book.
   if(prior?.evidence?.values?.edition)editionEvidence.set(book,prior.evidence);
   else editionEvidence.delete(book);
   if(prior?.state==='complete'){skipped++;continue}
   if(prior?.state==='pending'){
    reviewRows.set(book.id,prior.evidence);skipped++;continue
   }
   queue.push({book,version})
  }
  drawSuggestions();
  for(const {book,version} of queue){
   if(!live()||manifest.remoteUnavailable||navigator.onLine===false)break;
   status('Verifying '+(checked+failed+1)+' of '+queue.length+'…');
   let evidence;
   try{evidence=await researchHealthBook(book,true)}catch{failed++;continue}
   if(!live())break;
   const latest=books.find(b=>b.id===book.id);
   if(!latest||!evidence||await metadataVersion(latest)!==version){failed++;continue}
   if(!live())break;
   await saveReviewResult(latest,evidence,version);
   checked++;
   if(reviewRows.has(book.id)&&!reviewBusy)drawSuggestions()
  }
  if(live()){
   draw();
   const remaining=queue.length-checked;
   summary=checked+' Checked · '+skipped+' Previously Reviewed'+(remaining?' · '+remaining+' To Retry':'')+
    (manifest.remoteUnavailable?' · Showing saved reviews. Open View Book Metadata again when connected.':'');
   if(checked)status('Saving review history…');
  }
 }catch{
  summary='Could not load or save review history. Try View Book Metadata again.'
 }finally{
  const warning=await syncReviewHistory();
  if(warning||summary)status(warning||summary);
  verifying=false;if(verify.isConnected)verify.disabled=false;drawSuggestions()
 }
};
missing.onchange=()=>{healthOnlyMissing=missing.checked;draw()};draw();drawSuggestions();
if(db&&cloudUser?.uid){
 const owner=cloudUser.uid,live=()=>!manifest&&d.isConnected&&cloudUser?.uid===owner;
 metadataManifest(owner).savedEditions(books,live).then(rows=>{
  if(!live()||!rows.length)return;
  for(const [book,evidence] of rows)editionEvidence.set(book,evidence);
  draw();
 }).catch(()=>{/* Local history is optional for the rest of the audit. */});
}
}

// Policy is fetched from development Hosting independently of the installed binary.
// Beta mode requires every confirmed available update; release mode uses the minimum
// supported version independently for each distribution. A store must confirm availability.
const defaultUpdatePolicy={beta:true,minimumSupported:{web:'1.12.4',androidPlay:'1.12.4',androidDev:'1.12.4',ios:'1.12.4'}};
let updatePolicy=defaultUpdatePolicy,requiredUpdate=null,requiredGateTimer=null,policyChecked=0,policyRequest=null;
function updateRequired(platform,installed,policy=updatePolicy){return policy.beta===true||compareUpdateVersions(installed,policy.minimumSupported?.[platform]||installed)<0}
async function loadUpdatePolicy(){if(policyRequest)return policyRequest;if(Date.now()-policyChecked<300000)return updatePolicy;policyRequest=(async()=>{try{const r=await fetch('https://thousandth-chapter-dev.web.app/update-policy.json?v='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('Unavailable');const p=await r.json();if(typeof p.beta!=='boolean'||!p.minimumSupported||!['web','androidPlay','androidDev','ios'].every(k=>/^\d+\.\d+\.\d+$/.test(p.minimumSupported[k])))throw Error('Invalid policy');updatePolicy=p;policyChecked=Date.now()}catch{}return updatePolicy})();try{return await policyRequest}finally{policyRequest=null}}
function clearRequiredUpdate(platform){if(requiredUpdate?.platform!==platform)return;requiredUpdate=null;clearTimeout(requiredGateTimer);const g=document.getElementById('requiredUpdateGate');if(g?.open)g.close()}
function queueRequiredUpdate(platform,label,action){requiredUpdate={platform,label,action};renderRequiredUpdate()}
function renderRequiredUpdate(){clearTimeout(requiredGateTimer);if(!requiredUpdate)return;if(rapidActive||modal.open||cloudBusy||document.activeElement?.matches?.('input,textarea,select,[contenteditable=true]')){requiredGateTimer=setTimeout(renderRequiredUpdate,500);return}let g=document.getElementById('requiredUpdateGate');if(!g){g=document.createElement('dialog');g.id='requiredUpdateGate';g.setAttribute('aria-labelledby','requiredUpdateTitle');g.innerHTML='<h2 id="requiredUpdateTitle">Update Required</h2><p data-required-label></p><p>Install the latest available version to continue. Your saved library and settings stay with your account.</p><button type="button" class="primary" data-required-now>Update Now</button><p role="status" data-required-status></p>';g.addEventListener('cancel',e=>e.preventDefault());document.body.append(g)}g.querySelector('[data-required-label]').textContent=requiredUpdate.label;g.querySelector('[data-required-now]').textContent=requiredUpdate.platform==='ios'?'Open TestFlight':requiredUpdate.platform==='androidPlay'?'Open Google Play':'Update Now';g.querySelector('[data-required-now]').onclick=async()=>{const button=g.querySelector('[data-required-now]'),msg=g.querySelector('[data-required-status]');button.disabled=true;try{await requiredUpdate.action();msg.textContent='Finish installing the update, then reopen the app.'}catch(e){msg.textContent='Unable to start the update. Try again when connected. '+(e.message||'')}finally{button.disabled=false}};if(!g.open)g.showModal();
 const startupNotice = document.getElementById('testingNotice');
 if (startupNotice) {
   startupNotice.remove();
   showStartupStatus();
 }
}
async function refreshWebUpdate(){if(globalThis.Capacitor?.isNativePlatform?.())return;await loadUpdatePolicy();try{const res=await fetch('sw.js?check='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!res.ok)return;const version=(await res.text()).match(/thousandth-chapter-v([0-9.]+)/)?.[1];webAvailableVersion=version&&compareUpdateVersions(version,nativeUpdateVersion)>0?version:'';const button=document.querySelector('#checkAppUpdate');if(button)setUpdateButton(button,webAvailableVersion?'Update Now':'Check For Updates',!!webAvailableVersion);if(!version||compareUpdateVersions(version,nativeUpdateVersion)<=0){clearRequiredUpdate('web');return}if(!updateRequired('web',nativeUpdateVersion)){clearRequiredUpdate('web');toast('Version '+version+' is available in Manage → Account & Updates');return}queueRequiredUpdate('web','Version '+version+' is available.',async()=>{const reg=await navigator.serviceWorker?.getRegistration();if(reg)await reg.update();const url=new URL(location.href);url.searchParams.set('update',Date.now());location.replace(url.href)})}catch{}}
const nativeUpdateVersion='1.24.4';
const iosInstalledBuild=0;
const iosTestFlightDistribution=false;
const playDistribution=false;
let playUpdateRequest=null,playUpdateInfo=null,playUpdateDismissedVersion=null,playUpdateLastCheck=0,playUpdateError=false;
function playUpdater(){return globalThis.Capacitor?.Plugins?.TTCPlayUpdater}
function renderPlayUpdateViews(){
 if(playUpdateInfo)showPlayNotice(playUpdateInfo);
 const out=document.querySelector('[data-play-status]'),check=document.querySelector('[data-check-play]'),button=check;
 if(out&&button&&check){
  check.disabled=!!playUpdateRequest;check.classList.toggle('update-checking',!!playUpdateRequest);check.setAttribute('aria-busy',String(!!playUpdateRequest));
  if(playUpdateRequest){out.textContent='Checking Google Play…';setUpdateButton(button,'Checking For Updates…',false,true)}
  else if(playUpdateError){out.textContent='Unable to check right now. Try again when online.';setUpdateButton(button,'Check For Updates')}
  else if(playUpdateInfo)showPlayStatus(out,button,playUpdateInfo);
  else{out.textContent='Update availability has not been checked yet.';setUpdateButton(button,'Check For Updates')}
 }
}
function findPlayUpdate(){
 if(!playUpdateRequest){
  playUpdateLastCheck=Date.now();playUpdateError=false;
  playUpdateRequest=Promise.resolve().then(()=>{const plugin=playUpdater();if(!plugin)throw Error('Play update service unavailable');return plugin.checkUpdate()}).then(result=>{playUpdateInfo=result;return result}).catch(e=>{playUpdateError=true;throw e}).finally(()=>{playUpdateRequest=null;renderPlayUpdateViews()});
  renderPlayUpdateViews();
 }
 return playUpdateRequest;
}
function refreshPlayOnAccount(){if(playUpdateRequest||!playUpdateInfo||!playUpdateInfo.known||Date.now()-playUpdateLastCheck>=300000)loadUpdatePolicy().then(()=>findPlayUpdate()).catch(()=>{});else renderPlayUpdateViews()}
async function openPlayUpdate(){const plugin=playUpdater();if(!plugin)throw Error('Play update service unavailable');await plugin.openStore()}
function showPlayNotice(info){
 let notice=document.getElementById('playUpdateNotice');
 const mandatory=info.available&&updateRequired('androidPlay',nativeUpdateVersion);if(!info.available){if(info.known)clearRequiredUpdate('androidPlay');if(notice)notice.hidden=true;return}if(mandatory){queueRequiredUpdate('androidPlay','An update is available through Google Play.',openPlayUpdate);if(notice)notice.hidden=true;return}clearRequiredUpdate('androidPlay');if(playUpdateDismissedVersion===info.versionCode||(typeof rapidActive!=='undefined'&&rapidActive)){if(notice)notice.hidden=true;return}
 if(notice)notice.hidden=true;playUpdateDismissedVersion=info.versionCode;if(typeof toast==='function')toast('An Update Is Available In Manage → Account & Updates');
}
function showPlayStatus(out,button,info){out.textContent=info.known&&info.available?'An update is available through Google Play.':info.known?'You are running the latest available version.':'Google Play could not determine update availability.';setUpdateButton(button,info.known&&info.available?'Open Google Play':'Check For Updates',!!(info.known&&info.available))}
function setUpdateButton(button,label,available=false,busy=false){if(!button)return;button.textContent=busy?'Checking…':label;button.dataset.updateAvailable=available?'1':'0';button.toggleAttribute('data-confirm-action',available);button.disabled=busy;button.classList.toggle('update-checking',busy);button.setAttribute('aria-busy',String(busy))}
function playUpdatePanel(){
 const d=document.createElement('div');d.className='card';d.innerHTML='<h3>Application Updates</h3><div class="update-version-row"><span>Current Version: <strong>'+nativeUpdateVersion+'</strong></span><button type="button" data-check-play>Check For Updates</button></div><p data-play-status role="status"></p>';$('#app').append(d);
 const check=d.querySelector('[data-check-play]'),out=d.querySelector('[data-play-status]');renderPlayUpdateViews();
 check.onclick=async()=>{if(check.disabled)return;if(check.dataset.updateAvailable==='1'){try{await openPlayUpdate()}catch(e){out.textContent='Unable to open Google Play.'}return}setUpdateButton(check,'Checking For Updates…',false,true);try{await loadUpdatePolicy();await findPlayUpdate()}catch{}finally{renderPlayUpdateViews()}};
}
function initializeNativeDistribution(){
 if(!isAndroidNative())return;
 if(playDistribution){
  const check=()=>{if(Date.now()-playUpdateLastCheck<300000)return;loadUpdatePolicy().then(()=>findPlayUpdate()).catch(()=>{})};
  check();document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')check()});
 }else{
  const badge=document.createElement('b');badge.className='dev-build-badge';badge.textContent='DEV';badge.setAttribute('aria-label','Development build');document.querySelector('header').append(badge);
 }
}
const androidUpdateRepo='jemartin1979-hash/thousandth-chapter';
let androidUpdateInfo=null,androidUpdateStarted=false,androidUpdateRequest=null;
function isIOSNative(){return !!globalThis.Capacitor?.isNativePlatform?.()&&globalThis.Capacitor.getPlatform()==='ios'}
function supportsNativeGoogle(){return isAndroidNative()||isIOSNative()}
function isAndroidNative(){return !!globalThis.Capacitor?.isNativePlatform?.()&&globalThis.Capacitor.getPlatform()==='android'}
function compareUpdateVersions(a,b){const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<Math.max(x.length,y.length);i++){const d=(x[i]||0)-(y[i]||0);if(d)return Math.sign(d)}return 0}

let iosUpdateRequest=null,iosUpdateInfo=null,iosUpdateDismissed='',iosUpdateLastCheck=0,iosUpdateStarted=false;
function latestTestFlightMarker(rows,stamp=Date.now()){
 if(!Array.isArray(rows))throw Error('Invalid TestFlight readiness response');
 return rows.map(row=>String(row.ref||'').match(/^refs\/tags\/testflight-ready-v(\d+\.\d+\.\d+)-b(\d+)-t(\d+)$/)).filter(Boolean).map(m=>({version:m[1],build:Number(m[2]),published:Number(m[3])*1000})).filter(x=>Number.isSafeInteger(x.build)&&x.build>0&&Number.isFinite(x.published)&&x.published<=stamp&&stamp-x.published<85*86400000).sort((a,b)=>compareUpdateVersions(b.version,a.version)||b.build-a.build)[0]||null;
}
function newerTestFlight(info,installed=nativeUpdateVersion,build=iosInstalledBuild){
 return !!info&&(compareUpdateVersions(info.version,installed)>0||info.version===installed&&info.build>build&&build>0);
}
async function openTestFlight(){
 const launcher=globalThis.Capacitor?.Plugins?.AppLauncher;
 if(launcher?.openUrl){
  try{if((await launcher.openUrl({url:'itms-beta://'})).completed)return}catch{}
  if((await launcher.openUrl({url:'https://apps.apple.com/us/app/testflight/id899247664'})).completed)return;
 }
 throw Error('Open the TestFlight app manually and select The Thousandth Chapter.');
}
function renderIOSUpdate(){
 const info=iosUpdateInfo,newer=newerTestFlight(info),out=document.querySelector('#updateResult'),button=document.querySelector('#checkAppUpdate');
 if(out&&button){out.textContent=info?(newer?'Installed '+nativeUpdateVersion+' (build '+iosInstalledBuild+'). Available '+info.version+' (build '+info.build+').':'You are running the latest confirmed TestFlight build.'): 'No newer TestFlight build has been confirmed.';setUpdateButton(button,newer?'Open TestFlight':'Check For Updates',newer)}
 let notice=document.getElementById('iosUpdateNotice');
 if(!newer){clearRequiredUpdate('ios');if(notice)notice.hidden=true;return}
 const label='Installed version '+nativeUpdateVersion+' (build '+iosInstalledBuild+'). Available version '+info.version+' (build '+info.build+'). Please install this update through TestFlight.';
 if(updateRequired('ios',nativeUpdateVersion)){queueRequiredUpdate('ios',label,openTestFlight);if(notice)notice.hidden=true;return}
 clearRequiredUpdate('ios');
 const key=info.version+'/'+info.build;if(notice)notice.hidden=true;if(iosUpdateDismissed!==key&&!rapidActive){iosUpdateDismissed=key;toast('An Update Is Available In Manage → Account & Updates')}
}
function findIOSUpdate(force=false){
 if(!iosTestFlightDistribution)return Promise.resolve(null);
 if(iosUpdateRequest)return iosUpdateRequest;
 if(!force&&Date.now()-iosUpdateLastCheck<10000)return Promise.resolve(iosUpdateInfo);
 iosUpdateLastCheck=Date.now();
 iosUpdateRequest=(async()=>{
  await loadUpdatePolicy();
  const response=await fetch('https://api.github.com/repos/'+androidUpdateRepo+'/git/matching-refs/tags/testflight-ready-v',{cache:'no-store',signal:AbortSignal.timeout(12000),headers:{Accept:'application/vnd.github+json'}});
  if(!response.ok)throw Error('TestFlight availability could not be checked.');
  iosUpdateInfo=latestTestFlightMarker(await response.json());
  renderIOSUpdate();return iosUpdateInfo;
 })().catch(e=>{iosUpdateInfo=null;clearRequiredUpdate('ios');const notice=document.getElementById('iosUpdateNotice');if(notice)notice.hidden=true;const out=document.querySelector('#updateResult');if(out)out.textContent='Unable to confirm TestFlight availability. Check again when online.';setUpdateButton(document.querySelector('#checkAppUpdate'),'Check For Updates');throw e}).finally(()=>iosUpdateRequest=null);
 return iosUpdateRequest;
}
function initializeIOSUpdates(){
 if(!isIOSNative()||!iosTestFlightDistribution||iosUpdateStarted)return;iosUpdateStarted=true;
 const check=()=>{if(document.visibilityState!=='hidden')findIOSUpdate().catch(()=>{})};
 check();window.addEventListener('focus',check);document.addEventListener('visibilitychange',check);
 setInterval(check,300000);
}

async function findAndroidUpdate(){if(androidUpdateRequest)return androidUpdateRequest;androidUpdateRequest=(async()=>{const r=await fetch('https://api.github.com/repos/'+androidUpdateRepo+'/releases?per_page=30',{cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('Update service unavailable ('+r.status+')');const releases=await r.json();const candidates=releases.filter(x=>!x.draft&&x.prerelease&&/^android-dev-v\d+\.\d+\.\d+$/.test(x.tag_name)).map(x=>{const version=x.tag_name.slice(13),name='thousandth-chapter-android-'+version+'.apk',url='https://github.com/'+androidUpdateRepo+'/releases/download/'+x.tag_name+'/'+name;return {version,url,notes:x.body||'',asset:x.assets?.find(a=>a.name===name&&a.state==='uploaded'&&a.browser_download_url===url)}}).filter(x=>x.asset).sort((a,b)=>compareUpdateVersions(b.version,a.version));if(!candidates.length)throw Error('No published Android update build found');androidUpdateInfo=candidates[0];return androidUpdateInfo})();try{return await androidUpdateRequest}finally{androidUpdateRequest=null}}
function enforceDevUpdate(info){if(compareUpdateVersions(info.version,nativeUpdateVersion)>0&&updateRequired('androidDev',nativeUpdateVersion))queueRequiredUpdate('androidDev','Version '+info.version+' is available.',()=>globalThis.Capacitor.Plugins.TTCUpdater.openDownload({url:info.url}));else clearRequiredUpdate('androidDev')}
function showAndroidUpdate(out,download,info){enforceDevUpdate(info);const newer=compareUpdateVersions(info.version,nativeUpdateVersion)>0;out.textContent=newer?'Version '+info.version+' is available.\n'+info.notes:'No update available. You are running the latest version ('+nativeUpdateVersion+').';setUpdateButton(download,newer?'Download & Install Update':'Check For Updates',newer)}
function checkAndroidAtStartup(){if(!isAndroidNative()||androidUpdateStarted)return;androidUpdateStarted=true;initializeNativeDistribution();if(playDistribution)return;loadUpdatePolicy().then(()=>findAndroidUpdate()).then(info=>{enforceDevUpdate(info);if(compareUpdateVersions(info.version,nativeUpdateVersion)>0){toast('Version '+info.version+' available in Manage → Account & Updates');const out=$('#updateResult'),download=$('#checkAppUpdate');if(out&&download)showAndroidUpdate(out,download,info)}}).catch(()=>{})}

let webAvailableVersion='';
async function checkWebAvailable(){const r=await fetch('sw.js?check='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('Unavailable');const v=(await r.text()).match(/thousandth-chapter-v([0-9.]+)/)?.[1];if(!v)throw Error('Version unavailable');webAvailableVersion=compareUpdateVersions(v,nativeUpdateVersion)>0?v:'';return webAvailableVersion}
async function installWebUpdate(){const reg=await navigator.serviceWorker?.getRegistration();if(reg)await reg.update();const url=new URL(location.href);url.searchParams.set('update',Date.now());location.replace(url.href)}
function updatePanel(){if(playDistribution&&isAndroidNative()){playUpdatePanel();return}const d=document.createElement('div');d.className='card';d.innerHTML='<h3>Application Updates</h3><div class="update-version-row"><span>Current Version: <strong>'+nativeUpdateVersion+'</strong></span><button type="button" id="checkAppUpdate">Check For Updates</button></div><p id="updateResult" role="status"></p>';$('#app').append(d);const btn=d.querySelector('#checkAppUpdate'),out=d.querySelector('#updateResult');if(isAndroidNative()&&androidUpdateInfo)showAndroidUpdate(out,btn,androidUpdateInfo);else if(isIOSNative()&&iosTestFlightDistribution&&iosUpdateInfo)renderIOSUpdate();else if(webAvailableVersion)setUpdateButton(btn,'Update Now',true);
 btn.onclick=async()=>{if(btn.disabled)return;try{if(btn.dataset.updateAvailable==='1'){if(isIOSNative()&&iosTestFlightDistribution)await openTestFlight();else if(isAndroidNative()&&androidUpdateInfo)await globalThis.Capacitor.Plugins.TTCUpdater.openDownload({url:androidUpdateInfo.url});else if(!globalThis.Capacitor?.isNativePlatform?.())await installWebUpdate();return}setUpdateButton(btn,'Checking For Updates…',false,true);out.textContent='Checking For Updates…';if(isAndroidNative()){showAndroidUpdate(out,btn,await findAndroidUpdate())}else if(isIOSNative()){if(iosTestFlightDistribution){await findIOSUpdate(true);renderIOSUpdate()}else{out.textContent='Check for updates in the App Store.';setUpdateButton(btn,'Check For Updates')}}else{const v=await checkWebAvailable();out.textContent=v?'Version '+v+' Is Available.':'You Are Running The Latest Version.';setUpdateButton(btn,v?'Update Now':'Check For Updates',!!v)}}catch(e){out.textContent='Unable To Check Or Open Update. Try Again When Online.';setUpdateButton(btn,'Check For Updates')}finally{if(btn.disabled)setUpdateButton(btn,'Check For Updates')}};if(isIOSNative()&&iosTestFlightDistribution&&!iosUpdateInfo)findIOSUpdate().catch(()=>{})}

let feedbackDraft=null,feedbackSending=false;
function addTestFlightFeedbackTip(container, before = null) {
  if (!container || !iosTestFlightDistribution || !iosInstalledBuild || !isIOSNative() || !updatePolicy.beta) return;
  if(container.querySelector?.('.testflight-feedback-tip'))return;
  const tip = document.createElement('p');
  tip.className='testflight-feedback-tip';
  tip.textContent = 'TestFlight screenshot feedback: Take a screenshot in the app, open its preview, tap the checkmark (Done), and choose Share Beta Feedback. Add a description and submit through Apple TestFlight. Avoid including sensitive personal information.';
  container.insertBefore(tip, before);
}
function aboutPanel(){
 const d=document.createElement('section');d.className='card about-panel';
 d.innerHTML='<h3 hidden>About The Thousandth Chapter</h3><div class="about-brand"><img src="icon-192.png" width="76" height="76" alt="The Thousandth Chapter app icon"><p>Collect · Read · Remember</p></div><h4>Where It All Began</h4><p>It began with Trista’s dream of building a personal library of 1,000 books. That dream inspired the creation of The Thousandth Chapter — a way to organize her growing collection and celebrate the books she collects, the stories she reads and the memories she makes.</p><p>What started as an app for her personal library grew into something we wanted to share with everyone who loves books.</p><h4>Why The Thousandth Chapter?</h4><p>Why not The Thousandth Book? The original goal was 1,000 books, but the journey is about so much more than the number of books on a shelf.</p><blockquote>The Thousandth Book would represent a destination. The Thousandth Chapter represents a journey.</blockquote><p>Every book holds a story. Every story offers a new experience. And every experience becomes another chapter in our own lives.</p><p>It’s about discovering new authors, finding signed editions, revisiting favorite stories and remembering the moments associated with our collections. Whether your library contains ten books or ten thousand, your story is still being written.</p><p class="about-tagline">Because there is always another chapter waiting to be written.</p><div class="about-footer"><p class="muted">Version '+esc(nativeUpdateVersion)+'</p><a href="https://thethousandthchapter.com" target="_blank" rel="noopener noreferrer">Visit Our Website</a></div>';
 $('#app').append(d);
}

function feedbackPanel(){
 const user=auth.currentUser;if(!user)return;if(feedbackDraft?.uid!==user.uid)feedbackDraft={uid:user.uid,category:'general',message:'',requestId:uid()};
 const d=document.createElement('div');d.className='card';d.innerHTML='<h3>Feedback &amp; Support</h3><p>Help us improve The Thousandth Chapter. Send bug reports, feature requests, comments or general feedback directly to our developer.</p><form><label>Feedback Type</label><select name="category"><option value="bug">Bug report</option><option value="feature">Feature request</option><option value="comment">Comment</option><option value="general">General feedback</option></select><label>Your Message</label><textarea name="message" required minlength="10" maxlength="3000" rows="6" placeholder="Tell us what happened or what you would like to see."></textarea><p class="muted">Your verified account email, app version and platform are included so we can respond and troubleshoot. Please do not include passwords or other sensitive information.</p><button type="submit" data-confirm-action>Send Feedback</button><p role="status" aria-live="polite"></p></form>';$('#app').append(d);
 addTestFlightFeedbackTip(d, d.querySelector('form'));
 const form=d.querySelector('form'),category=form.elements.category,message=form.elements.message,button=form.querySelector('button'),status=form.querySelector('[role=status]');
 category.value=feedbackDraft.category;message.value=feedbackDraft.message;button.disabled=feedbackSending;
 const updateDraft=()=>{if(feedbackDraft?.uid===user.uid&&(feedbackDraft.category!==category.value||feedbackDraft.message!==message.value))feedbackDraft={uid:user.uid,category:category.value,message:message.value,requestId:uid()}};
 category.onchange=updateDraft;message.oninput=updateDraft;
 form.onsubmit=async e=>{
  e.preventDefault();if(feedbackSending||auth.currentUser?.uid!==user.uid)return;
  updateDraft();const draft={...feedbackDraft};if(draft.message.trim().length<10){status.textContent='Please enter at least 10 characters.';return}
  feedbackSending=true;button.disabled=true;category.disabled=true;message.disabled=true;status.textContent='Sending your feedback…';
  try{
   const f=await firebaseModule('functions');
   if(auth.currentUser?.uid!==user.uid)throw Error('Account changed');
   const platform=isAndroidNative()?(playDistribution?'android-play':'android-dev'):globalThis.Capacitor?.isNativePlatform?.()?'ios':'web';
   const result=await f.httpsCallable(f.getFunctions(sdk.getApp(),'us-central1'),'submitFeedback')({category:draft.category,message:draft.message,requestId:draft.requestId,version:nativeUpdateVersion,platform});
   if(!['sent','saved'].includes(result.data.status))throw Error('Feedback status could not be confirmed');
   if(feedbackDraft?.uid===user.uid&&feedbackDraft.requestId===draft.requestId){feedbackDraft={uid:user.uid,category:'general',message:'',requestId:uid()};category.value='general';message.value=''}
   status.textContent=result.data.status==='sent'?'Thank you! Your feedback was accepted for email delivery.':'Thank you! Your feedback was saved, but email delivery could not be confirmed.';
  }catch(e){status.textContent='Feedback could not be confirmed. Your message has been kept here; try again. '+(e.message||'')}
  finally{feedbackSending=false;button.disabled=false;category.disabled=false;message.disabled=false;const current=$('#app')?.querySelector('form [name="message"]');if(current&&current!==message&&auth.currentUser?.uid===user.uid){current.value=feedbackDraft?.message||'';current.form.querySelector('button').disabled=false}}
 };
}
function providerFor(id){
 let provider;
 if(id==='google.com'){provider=new sdk.GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'})}
 else if(id==='apple.com'){provider=new sdk.OAuthProvider('apple.com');provider.addScope('email');provider.addScope('name')}
 else if(id==='facebook.com'){provider=new sdk.FacebookAuthProvider();provider.addScope('email')}
 else throw Error('Unsupported provider');
 return provider;
}
const signInMethodNames={password:'Email/Password','google.com':'Google','apple.com':'Apple','facebook.com':'Facebook'};
const signInMethodFeatures={password:'emailPassword','google.com':'google','apple.com':'apple','facebook.com':'facebook'};
let unlinkBusy=false,providerSignInBusy=false;
function signInMethodAvailable(id,native=!!globalThis.Capacitor?.isNativePlatform?.(),platform=globalThis.Capacitor?.getPlatform?.()){
 return Object.hasOwn(signInMethodFeatures,id)&&featureAvailable(signInMethodFeatures[id])&&(id==='password'||!native||['android','ios'].includes(platform));
}
async function requireSignInMethodAvailable(id,options={force:id==='password'||!!globalThis.Capacitor?.isNativePlatform?.()}){
 const key=signInMethodFeatures[id];
 if(!key)throw Error('Unsupported sign-in method.');
 await requireFeatureAvailable(key,options);
 if(!signInMethodAvailable(id))throw Error('This sign-in method is unavailable on this device.');
}
function usableRemainingMethods(user,removeId,native,platform){
 return [...new Set((user?.providerData||[]).map(p=>p.providerId))].filter(id=>id!==removeId&&signInMethodAvailable(id,native,platform));
}
function nativeIdentityCredential(id,result,platform=globalThis.Capacitor?.getPlatform?.()){
 const credential=result?.credential;
 if(credential?.providerId&&credential.providerId!==id)throw Error('The sign-in provider did not match.');
 if(id==='google.com'){
  if(typeof credential?.idToken!=='string'||!credential.idToken)throw Error('Google did not return an identity token.');
  return sdk.GoogleAuthProvider.credential(credential.idToken,credential.accessToken||null);
 }
 if(id==='apple.com'||id==='facebook.com'&&platform==='ios'){
  if(typeof credential?.idToken!=='string'||!credential.idToken||typeof credential?.nonce!=='string'||!credential.nonce)throw Error(signInMethodNames[id]+' did not return a verified identity and nonce.');
  return new sdk.OAuthProvider(id).credential({idToken:credential.idToken,rawNonce:credential.nonce});
 }
 if(id==='facebook.com'){
  if(typeof credential?.accessToken!=='string'||!credential.accessToken)throw Error('Facebook did not return an access token.');
  return sdk.FacebookAuthProvider.credential(credential.accessToken);
 }
 throw Error('Unsupported native sign-in method.');
}
async function requestNativeIdentity(id){
 if(!signInMethodAvailable(id))throw Error(featureUnavailableMessage(signInMethodFeatures[id]));
 await clearNativeIdentitySession();
 const plugin=globalThis.Capacitor?.Plugins?.FirebaseAuthentication;
 if(!plugin)throw Error('Native sign-in is unavailable in this build.');
 let result;
 if(id==='google.com')result=await plugin.signInWithGoogle({skipNativeAuth:true,useCredentialManager:false});
 else if(id==='apple.com')result=await plugin.signInWithApple({skipNativeAuth:true,scopes:['email','name']});
 else if(id==='facebook.com')result=await plugin.signInWithFacebook({skipNativeAuth:true,useLimitedLogin:true,scopes:['email']});
 else throw Error('Unsupported native sign-in method.');
 return nativeIdentityCredential(id,result);
}
function requireSameAccount(user){if(!user?.uid||auth.currentUser?.uid!==user.uid)throw Error('Account changed; the operation was cancelled.')}
function accountMethodError(error){
 const code=String(error?.code||''),message=String(error?.message||'');
 if(/credential-already-in-use|account-exists-with-different-credential|email-already-in-use|CREDENTIAL_ALREADY_IN_USE|ACCOUNT_EXISTS_WITH_DIFFERENT_CREDENTIAL|EMAIL_ALREADY_IN_USE/.test(code))return 'This sign-in belongs to another account. Sign in with your original method. Your accounts and libraries have not been merged.';
 if(/user-mismatch|USER_MISMATCH/.test(code))return 'Choose the sign-in method that belongs to this account. Your account has not changed.';
 if(/requires-recent-login|REQUIRES_RECENT_LOGIN/.test(code)||/Sign out and sign in again/.test(message))return 'For security, sign out and sign in again, then retry this account change.';
 if(/operation-not-allowed|OPERATION_NOT_ALLOWED|configuration-not-found|unauthorized-domain/.test(code))return 'This sign-in provider needs its service configuration completed. You can still use your existing sign-in method.';
 if(/^(?:10\s*:?.*|DEVELOPER_ERROR)$/i.test(code||message))return 'Google sign-in configuration is not accepted. Please use your existing email/password method and report this error.';
 return message||code||'The account operation did not finish. Please try again.';
}
function accountMethodCancelled(error){return /popup-closed-by-user|cancelled-popup-request|cancell?ed/i.test(String(error?.code||'')+' '+String(error?.message||''))}
async function androidAppleAccountOperation(user,purpose,removeProvider){
 requireSameAccount(user);
 await requireSignInMethodAvailable('apple.com',{force:true,requireFresh:true});requireSameAccount(user);
 const plugin=globalThis.Capacitor?.Plugins?.TTCAccountAuth;
 if(!plugin)throw Error('Secure Apple account management is unavailable in this build.');
 const functions=await firebaseModule('functions');requireSameAccount(user);
 const data={provider:'apple.com',purpose};if(removeProvider)data.removeProvider=removeProvider;
 const result=await functions.httpsCallable(functions.getFunctions(sdk.getApp(),'us-central1'),'nativeAccountSession')(data);
 requireSameAccount(user);
 if(!signInMethodAvailable('apple.com')||purpose==='unlink'&&!usableRemainingMethods(user,removeProvider).includes('apple.com'))throw Error('No usable remaining sign-in method.');
 if(result.data?.uid!==user.uid||typeof result.data?.token!=='string'||!result.data.token)throw Error('The current account could not be verified.');
 const options={uid:user.uid,token:result.data.token};if(removeProvider)options.removeProvider=removeProvider;
 await refreshFeatureAvailability({force:true,requireFresh:true});requireSameAccount(user);
 if(!signInMethodAvailable('apple.com')||purpose==='unlink'&&!usableRemainingMethods(user,removeProvider).includes('apple.com'))throw Error('No usable remaining sign-in method.');
 const completed=purpose==='link'?await plugin.linkApple(options):await plugin.unlinkAfterAppleVerification(options);
 if(completed?.uid!==user.uid)throw Error('The account change could not be verified. Refresh connected methods.');
 requireSameAccount(user);await user.reload();requireSameAccount(user);
}
async function verifyRemainingSignIn(user,id,password){
 requireSameAccount(user);
 if(!signInMethodAvailable(id))throw Error('Choose an enabled sign-in method to keep.');
 if(id==='password'){
  const email=user.providerData.find(p=>p.providerId==='password')?.email||user.email;
  if(!email||!password)throw Error('Enter the password for your existing account.');
  await sdk.reauthenticateWithCredential(user,sdk.EmailAuthProvider.credential(email,password));
 }else if(globalThis.Capacitor?.isNativePlatform?.()){
  if(id==='apple.com'&&globalThis.Capacitor.getPlatform()==='android')throw Error('Use secure Apple account verification to disconnect a method.');
  const credential=await requestNativeIdentity(id);requireSameAccount(user);
  await sdk.reauthenticateWithCredential(user,credential);
 }else await sdk.reauthenticateWithPopup(user,providerFor(id));
 requireSameAccount(user);
}
async function disconnectSignInMethod(user,id,keep,password){
 requireSameAccount(user);
 await refreshFeatureAvailability();requireSameAccount(user);
 if(!usableRemainingMethods(user,id).includes(keep))throw Error('No usable remaining sign-in method.');
 if(keep==='apple.com'&&globalThis.Capacitor?.isNativePlatform?.()&&globalThis.Capacitor.getPlatform()==='android'){
  await androidAppleAccountOperation(user,'unlink',id);
 }else{
  await verifyRemainingSignIn(user,keep,password);requireSameAccount(user);await user.reload();
  await refreshFeatureAvailability({force:true,requireFresh:true});
  requireSameAccount(user);
  if(!user.providerData.some(p=>p.providerId===id)||!usableRemainingMethods(user,id).includes(keep))throw Error('Sign-in methods changed; disconnect cancelled.');
  await sdk.unlink(user,id);await user.reload();requireSameAccount(user);
 }
 if(user.providerData.some(p=>p.providerId===id)||!user.providerData.some(p=>p.providerId===keep))throw Error('Refresh connected methods to confirm the account change.');
}
function addUnlinkControls(el){
 const user=auth.currentUser;if(!user)return;
 const native=!!globalThis.Capacitor?.isNativePlatform?.(),platform=globalThis.Capacitor?.getPlatform?.();
 const linked=[...new Set(user.providerData.map(p=>p.providerId))].filter(id=>signInMethodNames[id]);
 const box=document.createElement('div');box.className='linked-method-management';const updateButtons=[];


 const preparing=!native&&!featureAvailabilityReady();
 let preparationNote;
 if(preparing){preparationNote=document.createElement('p');preparationNote.className='muted';preparationNote.setAttribute('role','status');preparationNote.textContent='Checking available sign-in methods…';box.append(preparationNote)}
 const confirmBox=document.createElement('div');confirmBox.className='unlink-confirm';confirmBox.hidden=true;
 for(const id of Object.keys(signInMethodNames)){
  if(!featureAvailable(signInMethodFeatures[id]))continue;
  const row=document.createElement('div');row.className='row spread linked-method-row';row.dataset.signInProvider=id;
  const name=document.createElement('span');name.textContent=id==='password'?'Email':signInMethodNames[id];
  const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent='Disconnect';button.dataset.linkedAction='disconnect';
  const available=signInMethodAvailable(id,native,platform);
  if(!linked.includes(id)){
   button.textContent='Connect';button.dataset.linkedAction='connect';
   button.disabled=unlinkBusy||!available||preparing;
   updateButtons.push(()=>{button.disabled=unlinkBusy||!signInMethodAvailable(id,native,platform)||!native&&!featureAvailabilityReady()});
   if(available)button.onclick=()=>connectSignInMethod(el,id,button);
   row.append(name,button);box.append(row);continue;
  }
  if(!available)name.append(' · Unavailable');
  const alternatives=usableRemainingMethods(user,id,native,platform);
  button.disabled=unlinkBusy||!alternatives.length;
  updateButtons.push(()=>{button.disabled=unlinkBusy||!usableRemainingMethods(user,id,native,platform).length});
  if(!alternatives.length)button.title='Keep at least one sign-in method available on this device';
  button.onclick=()=>{
   if(unlinkBusy||auth.currentUser?.uid!==user.uid)return;
   confirmBox.hidden=false;confirmBox.innerHTML='<p><strong>Confirm Disconnect</strong></p><p class="muted">Verify a sign-in method you will keep. Your library, settings and account will not be deleted.</p><form><label>Keep And Verify</label><select name="remaining"></select><div data-password-field><label>Current Password</label><input name="password" type="password" autocomplete="current-password"></div><div class="row"><button type="submit" class="danger" data-linked-action="disconnect">Verify & Disconnect</button><button type="button" class="secondary" data-cancel>Cancel</button></div><p role="status"></p></form>';
   confirmBox.querySelector('strong').textContent='Disconnect '+signInMethodNames[id]+'?';
   const form=confirmBox.querySelector('form'),remaining=form.elements.remaining,pw=form.elements.password,status=form.querySelector('[role=status]');
   for(const method of alternatives){const option=document.createElement('option');option.value=method;option.textContent=signInMethodNames[method];remaining.append(option)}
   const showPw=()=>{const show=remaining.value==='password';form.querySelector('[data-password-field]').hidden=!show;pw.required=show;if(!show)pw.value=''};
   remaining.onchange=showPw;showPw();
   form.querySelector('[data-cancel]').onclick=()=>{pw.value='';confirmBox.hidden=true;confirmBox.replaceChildren()};
   form.onsubmit=async event=>{
    event.preventDefault();if(unlinkBusy||auth.currentUser?.uid!==user.uid)return;
    if(!native&&!featureAvailabilityReady()){
     unlinkBusy=true;const before=currentFeatureAvailability().revision;const submit=form.querySelector('button[type=submit]');submit.disabled=true;status.textContent='Checking available sign-in methods…';
     try{await refreshFeatureAvailability({force:true,requireFresh:true});status.textContent='Sign-in methods checked. Select Verify & Disconnect to continue.'}
     catch(error){status.textContent=error.message}
     finally{unlinkBusy=false;submit.disabled=false;if(currentFeatureAvailability().revision!==before){providerControls(el,true,false);toast('Available sign-in methods changed. Review the method you will keep.')}else{el._featureAvailabilityDirty=false;el._refreshMethodButtons?.()}}
     return;
    }
    const keep=remaining.value,secret=pw.value;pw.value='';unlinkBusy=true;const buttons=[...el.querySelectorAll('button')];const prior=buttons.map(b=>b.disabled);buttons.forEach(b=>b.disabled=true);remaining.disabled=true;
    status.textContent='Verifying your remaining sign-in method…';
    try{
     if(!usableRemainingMethods(user,id,native,platform).includes(keep))throw Error('No usable remaining sign-in method.');
     await disconnectSignInMethod(user,id,keep,secret);
     unlinkBusy=false;if(el.isConnected)providerControls(el,true);toast(signInMethodNames[id]+' disconnected');
    }catch(e){status.textContent='Unable to disconnect: '+accountMethodError(e);buttons.forEach((b,i)=>b.disabled=prior[i]);remaining.disabled=false;if(el._featureAvailabilityDirty)alert(status.textContent)}
    finally{unlinkBusy=false;if(el._featureAvailabilityDirty&&el.isConnected)providerControls(el,true)}
   };
   confirmBox.scrollIntoView({block:'nearest',behavior:'smooth'});
  };
  row.append(name,button);box.append(row);
 }

 box.append(confirmBox);el.append(box);
 el._refreshMethodButtons=()=>{updateButtons.forEach(update=>update());if(featureAvailabilityReady())preparationNote?.remove()};
}
async function connectSignInMethod(el,id,button){
 const user=auth.currentUser;if(!user||unlinkBusy)return;
 if(id!=='password'&&!globalThis.Capacitor?.isNativePlatform?.()&&!featureAvailabilityReady()){
  unlinkBusy=true;button.disabled=true;button.textContent='Checking…';
  try{await refreshFeatureAvailability({force:true})}
  finally{unlinkBusy=false;if(el.isConnected)providerControls(el,true,false);toast('Sign-in methods checked. Select Connect to continue.')}
  return;
 }
 unlinkBusy=true;button.disabled=true;
 try{await requireSignInMethodAvailable(id);requireSameAccount(user)}
 catch(error){alert(accountMethodError(error));return}
 finally{unlinkBusy=false;button.disabled=!signInMethodAvailable(id);if(el._featureAvailabilityDirty&&el.isConnected)providerControls(el,true)}
 if((id==='apple.com'||user.providerData.some(p=>p.providerId==='apple.com'))&&!confirm('Connect '+signInMethodNames[id]+' to this account? This associates your Apple identity with this account’s email and other connected sign-in methods. Your library stays with this account.'))return;
 if(id==='password'){
  const box=el.querySelector('.unlink-confirm');if(!box||!user.email||!user.emailVerified)return alert('A verified email address is needed to connect a password.');
  box.hidden=false;box.innerHTML='<h4>Connect Email &amp; Password</h4><p class="muted">Set a password for your current verified email address.</p><form>'+passwordFields()+'<div class="row"><button type="submit" data-linked-action="connect">Connect</button><button type="button" class="secondary" data-cancel>Cancel</button></div><p role="status"></p></form>';
  const form=box.querySelector('form'),validate=bindPasswordFields(form);
  form.querySelector('[data-cancel]').onclick=()=>{box.hidden=true;box.replaceChildren()};
  form.onsubmit=async event=>{
   event.preventDefault();if(!validate()||unlinkBusy||auth.currentUser?.uid!==user.uid)return;
   unlinkBusy=true;const secret=form.elements.newPassword.value;
   form.elements.newPassword.value=form.elements.confirmPassword.value='';
   try{await requireSignInMethodAvailable('password');requireSameAccount(user);await sdk.linkWithCredential(user,sdk.EmailAuthProvider.credential(user.email,secret));requireSameAccount(user);await user.reload();requireSameAccount(user);unlinkBusy=false;if(el.isConnected)providerControls(el,true);toast('Email/Password connected')}
   catch(error){form.querySelector('[role=status]').textContent='Unable to connect: '+accountMethodError(error);validate()}
   finally{unlinkBusy=false;if(el._featureAvailabilityDirty&&el.isConnected)providerControls(el,true)}
  };
  return;
 }
 button.disabled=true;unlinkBusy=true;
 try{
  if(globalThis.Capacitor?.isNativePlatform?.()){
   if(id==='apple.com'&&globalThis.Capacitor.getPlatform()==='android')await androidAppleAccountOperation(user,'link');
   else{const credential=await requestNativeIdentity(id);requireSameAccount(user);await sdk.linkWithCredential(user,credential)}
  }else await sdk.linkWithPopup(user,providerFor(id));
  requireSameAccount(user);await user.reload();requireSameAccount(user);
  if(!user.providerData.some(p=>p.providerId===id))throw Error('Refresh connected methods to confirm the account change.');
  unlinkBusy=false;if(el.isConnected)providerControls(el,true);toast(signInMethodNames[id]+' connected');
  if(offlineCached)void refreshCloud();
 }catch(error){if(!accountMethodCancelled(error))alert(accountMethodError(error));button.disabled=!signInMethodAvailable(id)}
 finally{unlinkBusy=false;if(el._featureAvailabilityDirty&&el.isConnected)providerControls(el,true)}
}
function providerControls(el,link,refresh=true){
 if(!el)return;
 el._featureAvailabilityDirty=false;
 bindFeatureAvailabilityView(el,()=>{
  if(link?unlinkBusy:providerSignInBusy)el._featureAvailabilityDirty=true;
  else providerControls(el,link,false);
 });
 const native=!!globalThis.Capacitor?.isNativePlatform?.(),preparing=!native&&!featureAvailabilityReady();
 if(refresh)void refreshFeatureAvailability({force:true}).then(()=>{if(preparing&&el.isConnected){if(link?unlinkBusy:providerSignInBusy)el._featureAvailabilityDirty=true;else providerControls(el,link,false)}});
 if(link){
  el.hidden=false;
  el.innerHTML='<h3>Linked Sign-In Methods</h3>';
  addUnlinkControls(el);return;
 }
 const visibleProviders=['google.com','apple.com','facebook.com'].filter(id=>featureAvailable(signInMethodFeatures[id]));
 el.hidden=!visibleProviders.length;
 if(el.hidden){el.replaceChildren();return}
 el.innerHTML='<h3>Other Sign-In Methods</h3><p class="muted">Already have a library? Sign in with your original method, then connect another available sign-in method under Manage > Account &amp; Updates. New accounts follow the current registration policy.</p>';
 const availability=document.createElement('p');availability.className='muted';availability.setAttribute('role','status');availability.dataset.providerAvailability='';availability.textContent=preparing?'Checking available sign-in methods…':'';el.append(availability);
 for(const id of visibleProviders){
  const button=document.createElement('button');button.type='button';button.className='secondary provider-button';
  button.textContent='Continue With '+signInMethodNames[id];button.setAttribute('data-confirm-action','');el.append(button);
  if(!signInMethodAvailable(id)){button.append(' · Unavailable');button.disabled=true;button.title='This sign-in method is unavailable on this device.';continue}
  button.disabled=providerSignInBusy||preparing;
  button.onclick=async()=>{
   if(providerSignInBusy||auth.currentUser)return;
   providerSignInBusy=true;const buttons=[...el.querySelectorAll('button')];buttons.forEach(item=>item.disabled=true);
   if(!native&&!featureAvailabilityReady()){
    availability.textContent='Refreshing available sign-in methods…';
    await refreshFeatureAvailability({force:true});providerSignInBusy=false;
    if(el.isConnected){providerControls(el,false,false);const notice=el.querySelector('[data-provider-availability]');if(notice)notice.textContent='Sign-in methods are ready. Select an available method to continue.'}
    return;
   }
   try{
    await requireSignInMethodAvailable(id);
    if(auth.currentUser)throw Error('Your sign-in session changed. Please refresh the account screen.');
    if(globalThis.Capacitor?.isNativePlatform?.()){
     const credential=await requestNativeIdentity(id);
     if(!signInMethodAvailable(id))throw Error(featureUnavailableMessage(signInMethodFeatures[id]));
     if(auth.currentUser)throw Error('Your sign-in session changed. Please refresh the account screen.');
     await sdk.signInWithCredential(auth,credential);
    }else await sdk.signInWithPopup(auth,providerFor(id));
   }catch(error){if(!accountMethodCancelled(error))alert(accountMethodError(error))}
   finally{
    if(id==='apple.com'&&globalThis.Capacitor?.isNativePlatform?.())try{await clearNativeIdentitySession()}catch(error){await signOutAccount();alert('Apple sign-in could not finish clearing its temporary session. Close and reopen the app before trying again.')}
    providerSignInBusy=false;if(el.isConnected)providerControls(el,false);
   }
  };
 }
}




function parseGoodreadsCSV(text){const rows=[];let row=[],field='',quoted=false;for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++}else quoted=false}else field+=c}else if(c==='"'&&!field)quoted=true;else if(c===','){row.push(field);field=''}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);if(row.some(v=>v.trim()))rows.push(row);row=[];field=''}else field+=c}if(quoted)throw Error('Incomplete quoted CSV field');row.push(field);if(row.some(v=>v.trim()))rows.push(row);const headers=(rows.shift()||[]).map(s=>s.replace(/^\uFEFF/,'').trim());if(!['Book Id','Title','Author','Exclusive Shelf'].every(k=>headers.includes(k)))throw Error('Choose an original Goodreads library export CSV.');if(rows.length>25000)throw Error('Import at most 25,000 records per file.');if(rows.some(r=>r.length!==headers.length))throw Error('CSV has inconsistent columns. Re-export from Goodreads.');return rows.map(r=>Object.fromEntries(headers.map((h,i)=>[h,r[i]||''])))}
function grDate(s){const m=String(s||'').match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);if(!m)return '';const date=m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');const d=new Date(date+'T00:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===date?date:''}
function grFormat(s){s=String(s||'').trim();if(/kindle/i.test(s))return 'Kindle eBook';if(/ebook|e-book|nook/i.test(s))return 'eBook';if(/audio|audible/i.test(s))return 'Audiobook';if(/mass market/i.test(s))return 'Mass market paperback';if(/paperback/i.test(s))return 'Paperback';if(/hardcover/i.test(s))return 'Hardcover';if(/library binding|spiral|boxed set/i.test(s))return 'Other';return ''}
function grOwned(r,shelf){return Number(r['Owned Copies'])>0||String(r.Bookshelves||'').split(',').some(s=>s.trim().toLowerCase()===shelf.toLowerCase()&&shelf!=='')}
function grRecord(r,o){const key=String(r['Book Id']).trim(),title=r.Title.trim();if(!/^\d+$/.test(key)||!title)return null;const raw=[r.ISBN13,r.ISBN].map(v=>cleanISBN(String(v||'').replace(/^="|"$|^'/g,''))).find(v=>validISBN(v));const format=grFormat(r.Binding),ownedSource=grOwned(r,o.shelf),unknown=ownedSource&&!format,owned=ownedSource&&!!format;const shelf=r['Exclusive Shelf'],status=({read:'Finished','currently-reading':'Reading','did-not-finish':'Did not finish'})[shelf]||'Not started',date=grDate(r['Date Read']),added=grDate(r['Date Added']);const b={id:'goodreads-'+key,goodreadsId:key,title,author:r.Author.trim(),additionalAuthors:r['Additional Authors']||'',isbn:raw?normISBN(raw):'',publisher:r.Publisher||'',published:r['Year Published']||'',originalPublicationYear:r['Original Publication Year']||'',pages:format!=='Audiobook'&&Number(r['Number of Pages'])>0?Number(r['Number of Pages']):'',format,goodreadsBinding:r.Binding||'',goodreadsShelves:r.Bookshelves||'',goodreadsExclusiveShelf:shelf,goodreadsOwnedCopies:Math.max(0,Number(r['Owned Copies'])||0),goodreadsOwned:ownedSource,goodreadsOwnershipReview:unknown,owned,tbr:shelf==='to-read',wishlist:false,status,rating:o.ratings?Math.min(5,Math.max(0,Number(r['My Rating'])||0)):0,readings:o.history&&date?[{started:'',finished:date,note:''}]:[],added:added?added+'T00:00:00.000Z':'',cover:''};if(o.history)b.goodreadsReadCount=Math.max(0,Number(r['Read Count'])||0);if(o.reviews){b.notes=[r['My Review'],r['Private Notes']].filter(Boolean).join('\n\n');b.goodreadsReview=r['My Review']||'';b.goodreadsPrivateNotes=r['Private Notes']||''}return b}
function grIdentity(b){return String(b.title||'').trim().toLowerCase().replace(/\s+/g,' ')+'|'+String(b.author||'').trim().toLowerCase().replace(/\s+/g,' ')}
function grPlan(rows,existing,o){const byId=new Map(),byISBN=new Map(),byTitle=new Map(),changes=[],stats={added:0,merged:0,skipped:0,conflicts:0,invalid:0,unknown:0};function addIndex(map,key,b){if(!key)return;const set=map.get(key)||new Set();set.add(b.id);map.set(key,set)}const current=new Map(existing.map(b=>[b.id,b]));function index(b){if(b.demo)return;addIndex(byId,b.goodreadsId||(/^goodreads-\d+$/.test(b.id)?b.id.slice(10):''),b);if(validISBN(cleanISBN(b.isbn||'')))addIndex(byISBN,normISBN(b.isbn),b);if(b.title&&b.author)addIndex(byTitle,grIdentity(b),b)}existing.forEach(index);const planned=new Map(),seen=new Set();for(const r of rows){if(o.scope==='owned'&&!grOwned(r,o.shelf)||o.scope==='read'&&r['Exclusive Shelf']!=='read'||o.scope==='tbr'&&r['Exclusive Shelf']!=='to-read')continue;const b=grRecord(r,o);if(!b){stats.invalid++;continue}if(seen.has(b.goodreadsId)){stats.skipped++;continue}seen.add(b.goodreadsId);if(b.goodreadsOwnershipReview)stats.unknown++;let ids=byId.get(b.goodreadsId)||byISBN.get(b.isbn);if(!ids?.size){const candidates=byTitle.get(grIdentity(b));if(candidates?.size){const eligible=[...candidates].filter(id=>{const x=current.get(id);return !x.goodreadsId&&(!x.isbn||!b.isbn||normISBN(x.isbn)===b.isbn)&&(!x.format||!b.format||x.format===b.format)});if(eligible.length)ids=new Set(eligible);else{stats.conflicts++;continue}}}if(ids?.size>1){stats.conflicts++;continue}const id=ids?.values().next().value;if(id){const old=current.get(id);if(o.merge==='skip'||old.goodreadsId&&old.goodreadsId!==b.goodreadsId){stats.skipped++;continue}const next={...old};for(const k of ['goodreadsId','additionalAuthors','isbn','publisher','published','originalPublicationYear','pages','format','goodreadsBinding','goodreadsShelves','goodreadsExclusiveShelf','goodreadsOwnedCopies','goodreadsOwned','goodreadsOwnershipReview','goodreadsReadCount','goodreadsReview','goodreadsPrivateNotes','notes'])if((old[k]===undefined||old[k]===null||old[k]==='')&&b[k]!==undefined&&b[k]!=='')next[k]=b[k];if(!old.rating&&b.rating)next.rating=b.rating;if(o.history&&!(old.readings||[]).length&&b.readings.length)next.readings=b.readings;if(equalCanonical(old,next)){stats.skipped++;continue}planned.set(id,{id,old:planned.get(id)?.old||old,next});current.set(id,next);index(next);stats.merged++}else{if(current.has(b.id)){stats.conflicts++;continue}current.set(b.id,b);index(b);planned.set(b.id,{id:b.id,next:b});stats.added++}}return {changes:[...planned.values()],stats}}
const importSources={
 goodreads:{name:'Goodreads',help:'Export your library CSV from Goodreads Import/Export. Choose the original export file.'},
 storygraph:{name:'The StoryGraph',help:'In the browser, open Manage Account → Manage Your Data → Export StoryGraph Library. Download the CSV.'},
 librarything:{name:'LibraryThing',help:'Open Import/Export and download Tab-Delimited Text (not Excel or MARC). You can select the collection to export there.'},
 generic:{name:'Other App / CSV',help:'Export your books as CSV from your app. Choose a file with a Title or Book Title column and, preferably, Author, ISBN, Format and Reading Status. Review the preview carefully.'}
};
function parseImportTable(text,delimiter=','){
 const rows=[];let row=[],field='',quoted=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++}else quoted=false}else field+=c}else if(c==='"'&&!field)quoted=true;else if(c===delimiter){row.push(field);field=''}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);if(row.some(v=>v.trim()))rows.push(row);row=[];field=''}else field+=c}
 if(quoted)throw Error('Incomplete quoted field. Re-export the file.');row.push(field);if(row.some(v=>v.trim()))rows.push(row);
 const headers=(rows.shift()||[]).map(s=>s.replace(/^\uFEFF/,'').trim().toLowerCase().replace(/[^a-z0-9]/g,''));
 if(!headers.length||new Set(headers).size!==headers.length)throw Error('Missing or duplicate column names.');
 if(rows.length>25000||rows.some(r=>r.length!==headers.length))throw Error('File has inconsistent columns or exceeds 25,000 rows.');
 return {headers,rows:rows.map(r=>Object.fromEntries(headers.map((h,i)=>[h,r[i]||''])))};
}
function importText(row,...keys){return keys.map(k=>String(row[k]||'').trim()).find(Boolean)||''}
function importedBook(row,o){
 const get=(...keys)=>importText(row,...keys),title=get('title','booktitle'),author=get('authors','author','primaryauthor','authorname','authorlf','authorfirstlast','authorlastfirst');
 if(!title||title.length>1000)return null;
 const raw=[get('isbn13'),get('isbn','isbnuid'),get('isbn10')].map(v=>cleanISBN(v)).find(validISBN);
 const format=grFormat(get('format','binding','media','bookformat','mediatype','physicaldescription'));
 const collection=get('collections').toLowerCase();const state=(get('readstatus','readingstatus','status','exclusiveshelf')||(/currently reading/.test(collection)?'reading':/read but unowned/.test(collection)?'read':/wishlist/.test(collection)?'to-read':'')).toLowerCase();
 const status= /^(read|finished|completed)$/.test(state)?'Finished':/^(currently.reading|reading|in.progress)$/.test(state)?'Reading':/^(did.not.finish|dnf|abandoned)$/.test(state)?'Did not finish':'Not started';
 const tbr=/^(to.read|tbr|unread|want.to.read)$/.test(state),rating=Number(get('starrating','rating','myrating'))||0;
 const pages=Number(get('pages','numberofpages','pagecount'))||0,added=grDate(get('dateadded','added','entrydate'));
 const b={title,author,isbn:raw?normISBN(raw):'',format,publisher:get('publisher','publication'),published:get('publicationdate','yearpublished','date','publicationyear'),pages:format!=='Audiobook'&&pages>0?pages:'',genre:get('genre','genres'),series:get('series'),owned:o.owned&&!!format,tbr,wishlist:o.source==='librarything'&&/wishlist/.test(collection),status,rating:o.ratings?Math.max(0,Math.min(5,Math.round(rating*4)/4)):0,notes:o.reviews?get('review','myreview','notes','comments'):'',readings:[],added:added?added+'T00:00:00.000Z':'',cover:''};
 if(o.history){const dates=get('datesread','lastdateread','dateread','finished','datefinished').match(/\b\d{4}[/-]\d{1,2}[/-]\d{1,2}\b/g)||[];const finished=grDate(dates.at(-1));const started=grDate(get('datestarted','started'));if(finished)b.readings=[{started:started&&started<=finished?started:'',finished,note:''}]}
 return b;
}
function externalImportPlan(parsed,existing,o){
 const keys=parsed.headers;if(!keys.some(k=>['title','booktitle'].includes(k)))throw Error('No title column found. Select the correct export.');
 if(o.source==='storygraph'&&(!keys.includes('readstatus')||!keys.some(k=>['authors','author','authorlastfirst'].includes(k))))throw Error('Choose an original StoryGraph CSV with Author and Read Status columns.');
 if(o.source==='librarything'&&!keys.some(k=>['author','primaryauthor','authorlf','authorfirstlast','authorlastfirst','authors'].includes(k)))throw Error('Choose a LibraryThing tab-delimited export containing author information.');
 const stats={added:0,merged:0,skipped:0,conflicts:0,invalid:0,unknown:0},changes=[];
 const identity=b=>grIdentity({...b,author:String(b.author||'').replace(/^([^,]+),\s*([^,]+)$/, '$2 $1')});
 const seen=new Set(),byISBN=new Map(),byTitle=new Map(),ids=new Set();const index=b=>{ids.add(b.id);if(b.demo)return;const isbn=validISBN(cleanISBN(b.isbn||''))?normISBN(b.isbn):'';if(isbn)byISBN.set(isbn,[...(byISBN.get(isbn)||[]),b]);if(b.title&&b.author){const key=identity(b);byTitle.set(key,[...(byTitle.get(key)||[]),b])}};existing.forEach(index);
 for(const row of parsed.rows){
  const b=importedBook(row,o);if(!b){stats.invalid++;continue}if(o.scope==='read'&&b.status!=='Finished'||o.scope==='tbr'&&!b.tbr)continue;if(o.owned&&!b.format)stats.unknown++;
  const key=b.isbn||identity(b)+'|'+b.format;if(seen.has(key)){stats.skipped++;continue}seen.add(key);
  const candidates=[...new Set([...(b.isbn?byISBN.get(b.isbn)||[]:[]),...(b.author?(byTitle.get(identity(b))||[]).filter(x=>(!b.isbn||!x.isbn)&&(!b.format||!x.format||x.format===b.format)):[])])];
  if(candidates.length>1){stats.conflicts++;continue}
  if(candidates.length){stats.skipped++;continue}
  const id='external-'+o.source+'-'+encodeURIComponent(key).slice(0,600);if(ids.has(id)){stats.conflicts++;continue}
  b.id=id;index(b);changes.push({id,next:b});stats.added++;
 }
 return {stats,changes};
}
function externalImportDialog(source){
 const config=importSources[source];modal.innerHTML='<h2>'+esc(config.name)+' Import</h2><p>'+esc(config.help)+'</p><p class="muted">Existing books are skipped, not replaced. Unknown formats are not automatically counted as owned. Export a full backup first.</p><label>Export File</label><input type="file" id="extFile" accept=".csv,.tsv,.txt,text/csv,text/plain"><label>Books to Import</label><select id="extScope"><option value="all">All Records</option><option value="read">Completed Books</option><option value="tbr">To Be Read</option></select><label class="check"><input id="extOwned" type="checkbox"> Mark imported books with known formats as owned (only if this export is your owned collection)</label><label class="check"><input id="extRatings" type="checkbox" checked> Import Ratings (quarter-star precision)</label><label class="check"><input id="extReviews" type="checkbox" checked> Import Reviews and Notes Privately</label><label class="check"><input id="extHistory" type="checkbox" checked> Import Recognized Reading Dates</label><p><button type="button" class="primary" id="extPreview">Preview Import</button> <button type="button" class="primary" id="extRun" disabled data-confirm-action>Confirm Import</button> <button type="button" class="secondary" onclick="closeModal()">Close</button></p><p id="extResult" role="status"></p>';
 if(!modal.open)modal.showModal();modal.scrollTop=0;let preview=null;
 const out=$('#extResult'),run=$('#extRun');const opts=()=>({source,scope:$('#extScope').value,owned:$('#extOwned').checked,ratings:$('#extRatings').checked,reviews:$('#extReviews').checked,history:$('#extHistory').checked});
 const summary=x=>x.stats.added+' new · '+x.stats.skipped+' existing/duplicate · '+x.stats.conflicts+' ambiguous · '+x.stats.invalid+' invalid · '+x.stats.unknown+' unknown owned format';
 const invalidate=()=>{preview=null;run.disabled=true;out.textContent='Preview required.'};modal.querySelectorAll('input,select').forEach(x=>x.onchange=invalidate);
 $('#extPreview').onclick=async()=>{invalidate();try{const f=$('#extFile').files[0];if(!f||f.size>30*1024*1024)throw Error('Choose an export file under 30 MB.');const owner=cloudUser?.uid,o=opts(),parsed=parseImportTable(await f.text(),source==='librarything'?'\t':','),fresh=await pullCloud(),plan=externalImportPlan(parsed,fresh.books,o);if(!out.isConnected||!modal.open||cloudUser?.uid!==owner||$('#extFile').files[0]!==f||!equalCanonical(o,opts()))return;preview={parsed,o,plan,owner};out.textContent=parsed.rows.length+' source rows. '+summary(plan)+'. No changes saved.';run.disabled=!plan.changes.length}catch(e){out.textContent=e.message}};
 run.onclick=async()=>{if(!preview||cloudBusy||!cloudReady||cloudUser?.uid!==preview.owner)return;const {parsed,o,plan,owner}=preview;if(!confirm('Import '+plan.changes.length+' new books? Existing records will be preserved.'))return;cloudBusy=true;const controls=[...modal.querySelectorAll('button,input,select')];controls.forEach(x=>x.disabled=true);let done=0;try{const refs=cloudRefs(),fresh=await pullCloud(),next=externalImportPlan(parsed,fresh.books,o);if(!equalCanonical(next.changes,plan.changes))throw Error('Library changed. Preview again.');for(let i=0;i<next.changes.length;i+=25){if(cloudUser?.uid!==owner)throw Error('Account changed');const group=next.changes.slice(i,i+25);await sdk.runTransaction(store,async tx=>{const snaps=await Promise.all(group.map(x=>tx.get(sdk.doc(refs.books,x.id))));if(snaps.some(s=>s.exists()))throw Error('A record changed; preview again.');group.forEach(x=>{if(new TextEncoder().encode(JSON.stringify(x.next)).length>900000)throw Error('Record exceeds safe size: '+x.next.title);tx.set(sdk.doc(refs.books,x.id),x.next)})});done+=group.length;out.textContent='Saved '+done+' / '+plan.changes.length}adopt(await pullCloud());scheduleCatalogIndex(cloudUser?.uid);closeModal();render();toast(config.name+' import complete: '+done+' added')}catch(e){out.textContent='Import stopped after '+done+' records: '+e.message;try{adopt(await pullCloud())}catch{} }finally{cloudBusy=false;controls.forEach(x=>x.disabled=false);run.disabled=true;preview=null}};
}
function importPanel(){const d=document.createElement('div');d.className='card';d.innerHTML='<h3>Import</h3><label for="importSource">Source App</label><select id="importSource"><option value="">Select an App…</option>'+Object.entries(importSources).map(([k,v])=>'<option value="'+k+'">'+esc(v.name)+'</option>').join('')+'</select><button class="primary" id="openImport" disabled>Open Import Settings</button>';$('#app').append(d);const select=d.querySelector('select'),btn=d.querySelector('button');const open=()=>{if(!select.value)return;if(select.value==='goodreads')goodreadsPanel();else externalImportDialog(select.value)};select.onchange=()=>{btn.disabled=!select.value;if(select.value)open()};btn.onclick=open}
function goodreadsPanel(){const d=modal;d.innerHTML='<h2>Goodreads Import</h2><p>Export the original CSV from Goodreads Import/Export. Import a Goodreads library CSV without replacing your existing collection. Export a full backup first.</p><label>Goodreads CSV File</label><input id="grFile" type="file" accept=".csv,text/csv"><label>Books to Import</label><select id="grScope"><option value="all">Entire Goodreads library</option><option value="owned">Owned books only</option><option value="read">Completed books</option><option value="tbr">To be read</option></select><label>Goodreads Shelf That Means Owned</label><input id="grOwnedShelf" value="i-own-it"><small>Positive Owned Copies also count. Unknown formats require manual ownership review. To-read is not automatically wishlist.</small><label class="check"><input id="grRatings" type="checkbox" checked> Import ratings</label><label class="check"><input id="grReviews" type="checkbox" checked> Import reviews and private notes</label><label class="check"><input id="grHistory" type="checkbox" checked> Import reading dates and read count</label><label class="check"><input id="grCovers" type="checkbox"> Look up actual covers during import (slower)</label><label>Existing Books</label><select id="grMerge"><option value="missing">Fill missing fields only</option><option value="skip">Skip existing books</option></select><p><button id="grPreview">Preview Import</button> <button id="grRun" disabled data-confirm-action>Confirm Import</button></p><div id="grResult" role="status"></div><small>Ambiguous matches are skipped. Existing ownership, reading status, cover, signature, and filled fields are preserved. Goodreads records are never deleted by import.</small><p><button type="button" class="secondary" onclick="closeModal()">Close</button></p>';if(!modal.open)modal.showModal();modal.scrollTop=0;let preview=null;const opts=()=>({scope:$('#grScope').value,shelf:$('#grOwnedShelf').value.trim(),ratings:$('#grRatings').checked,reviews:$('#grReviews').checked,history:$('#grHistory').checked,covers:$('#grCovers').checked,merge:$('#grMerge').value});const summary=p=>p.stats.added+' new · '+p.stats.merged+' to merge · '+p.stats.skipped+' skipped · '+p.stats.conflicts+' ambiguous · '+p.stats.invalid+' invalid · '+p.stats.unknown+' owned with unknown format';const invalidate=()=>{preview=null;$('#grRun').disabled=true;$('#grResult').textContent='Preview required.'};d.querySelectorAll('input,select').forEach(x=>x.onchange=invalidate);$('#grPreview').onclick=async()=>{invalidate();try{const f=$('#grFile').files[0];if(!f)throw Error('Choose your Goodreads CSV first.');if(f.size>30*1024*1024)throw Error('CSV exceeds 30 MB.');const rows=parseGoodreadsCSV(await f.text()),o=opts(),fresh=await pullCloud(),p=grPlan(rows,fresh.books,o);preview={rows,o,p,uid:cloudUser.uid};$('#grResult').textContent=rows.length+' source records. '+summary(p)+'. No changes saved.';$('#grRun').disabled=!p.changes.length}catch(e){$('#grResult').textContent=e.message}};$('#grRun').onclick=async()=>{if(!preview||cloudBusy||!cloudReady||cloudUser.uid!==preview.uid)return;const {rows,o,p,uid:owner}=preview;if(!confirm('Import '+p.changes.length+' new or updated records into this library? Existing records are preserved.'))return;cloudBusy=true;d.querySelectorAll('button,input,select').forEach(x=>x.disabled=true);let done=0,coverCount=0;try{const refs=cloudRefs(),fresh=await pullCloud(),plan=grPlan(rows,fresh.books,o);if(!equalCanonical(plan.changes,p.changes))throw Error('Library changed since preview. Preview again.');for(let i=0;i<plan.changes.length;i+=25){if(cloudUser?.uid!==owner)throw Error('Account changed');const group=plan.changes.slice(i,i+25);if(o.covers){for(const change of group){if(!change.next.cover&&change.next.isbn){$('#grResult').textContent='Looking up covers · '+done+' / '+plan.changes.length+' saved';const url=await findMissingCover(change.next);if(url){change.next.cover=url;coverCount++}}}}if(cloudUser?.uid!==owner)throw Error('Account changed');await sdk.runTransaction(store,async tx=>{const snaps=await Promise.all(group.map(x=>tx.get(sdk.doc(refs.books,x.id))));group.forEach((x,j)=>{const snap=snaps[j],actual=snap.exists()?snapshotBook(snap,x.id):undefined;if(!equalCanonical(actual,x.old))throw Error('A record changed on another device. Retry after reviewing.');if(new TextEncoder().encode(JSON.stringify(x.next)).length>900000)throw Error('Record exceeds safe size: '+x.next.title);tx.set(sdk.doc(refs.books,x.id),x.next)})});done+=group.length;$('#grResult').textContent='Saved '+done+' / '+plan.changes.length+' · '+coverCount+' covers found';bulkProgress(done,plan.changes.length)}adopt(await pullCloud());scheduleCatalogIndex(cloudUser?.uid);closeModal();render();toast('Goodreads import complete: '+summary(plan)+' · '+coverCount+' covers found.')}catch(e){alert('Import stopped after '+done+' saved records. '+e.message+' You can preview and retry safely.');try{adopt(await pullCloud());closeModal();render()}catch{}}finally{cloudBusy=false;$('#bulkProgress')?.remove();}}}

try{applyRememberedTheme()}catch(e){console.warn("Theme initialization failed",e)}
if(isIOSNative()&&document.getElementById&&document.querySelector('header')?.before)initializeIOSLayout();
if(isAndroidNative()&&document.getElementById&&document.querySelector('header')?.before)initializeAndroidLayout();
initializePinnedHeader();
// Event choices belong to the account. The operating-system grant and token stay on the device.
const pushCategories = {
 invitation: 'New Library Invitations',
 accepted: 'Accepted Library Invitations',
 revoked: 'Shared Library Access Changes',
 disconnected: 'Someone Leaves Your Library',
 bookAdded: 'Shared Book Additions',
 requiredUpdate: 'Required App Updates',
 readingGoal: 'Reading Goal Milestones',
 collectionGoal: 'Physical Collection Milestones',
 borrowedDue: 'Borrowed Book Due',
 wishlistMatch: 'Connected Library Wishlist Matches',
 loanRequest:'New Borrow Requests',
 loanChanged:'Borrowing and Lending Updates',
 loanDue:'Connected Loan Due Today',
 loanOverdue:'Connected Loan Overdue'
};
function alertPreference(values,kind,channel) {
 const key=channel==='email'?'email_'+kind:kind;
 if(typeof values[key]==='boolean')return values[key];
 if(kind==='requiredUpdate')return true;
 if(channel==='email')return false;
 return true;
}
const alertGroups={
 required:['Required App Updates','Required updates for your installed app.',['requiredUpdate']],
 connections:['Library Connections','Invitations, shared books and access changes.',['invitation','accepted','revoked','disconnected','bookAdded']],
 goals:['Goals & Milestones','Reading and physical collection achievements.',['readingGoal','collectionGoal']],
 lending:['Borrowing & Lending','Requests, changes, returns and due reminders.',['borrowedDue','loanRequest','loanChanged','loanDue','loanOverdue']],
 discovery:['Library Discovery','Wishlist matches in connected libraries.',['wishlistMatch']]
};
let pushPreferences = null;
let notificationDraft={},notificationSaving=false;
function allowNotificationNavigation(){if(notificationSaving)return false;if(!Object.keys(notificationDraft).length)return true;if(!confirm('Discard unsaved notification settings?'))return false;notificationDraft={};refreshPushPreferenceControls();return true;}
function stopPushPreferences() {
 const previous = pushPreferences;
 pushPreferences = null;notificationDraft={};
 previous?.unsubscribe();
}
function refreshPushPreferenceControls() {
 const fieldset = $('#pushCategories');
 if (!fieldset) return;
 const session = pushPreferences;
 fieldset.disabled = !session?.ready||notificationSaving;
 for (const input of fieldset.querySelectorAll('input')) {
  const kinds=alertGroups[input.name]?.[2]||[input.name],values=kinds.map(k=>!!session?.ready&&alertPreference(session.values,k,input.dataset?.channel||'push'));
  const key=(input.dataset?.channel==='email'?'email_':'')+input.name;input.checked=Object.hasOwn(notificationDraft,key)?notificationDraft[key]:values.every(Boolean);input.indeterminate=false;
 }
 const apply=$('#applyAlertPreferences');if(apply)apply.disabled=!session?.ready||notificationSaving||!Object.keys(notificationDraft).length;
 $('#pushPreferenceStatus').textContent = notificationSaving?'Saving notification settings…':session?.message || '';
 $('#retryPushPreferences').hidden = !session?.failed;
}
function watchPushPreferences() {
 const uid = cloudUser?.uid;
 if (!uid || !cloudReady || pushPreferences?.uid === uid) return;
 stopPushPreferences();
 const ref = sdk.doc(store, 'users', uid, 'preferences', 'notifications');
 const session = {uid, ref, ready: false, values: {}, message: '', unsubscribe: () => {}};
 pushPreferences = session;
 session.unsubscribe = sdk.onSnapshot(ref, {includeMetadataChanges: true}, snapshot => {
  if (pushPreferences !== session || cloudUser?.uid !== uid) return;
  // A cache miss on a new device is not the account's saved choice.
  if (snapshot.metadata.fromCache && !snapshot.exists() && !session.ready) {
   session.message = 'Waiting for your account settings…';
  } else {
   // Before 1.14 all categories were delivered to opted-in devices. Read missing keys
   // with that behavior; never write defaults over preferences from another device.
   session.ready = true;
   session.values = snapshot.data() || {};
   session.message = snapshot.metadata.hasPendingWrites ? 'Waiting to sync changes…' : '';
  }
  refreshPushPreferenceControls();
 }, () => {
  if (pushPreferences !== session) return;
  session.ready = false;
  session.message = 'Unable to load notification preferences.';
  session.failed = true;
  refreshPushPreferenceControls();
 });
}
async function setPushPreference(kind, enabled, channel = 'push') {
 const session = pushPreferences;
 if (!session?.ready || cloudUser?.uid !== session.uid || auth.currentUser?.uid !== session.uid ||
     !Object.hasOwn(pushCategories,kind) || !['email','push'].includes(channel) || typeof enabled !== 'boolean') return;
 try {
  const key=channel==='email'?'email_'+kind:kind;
  await sdk.setDoc(session.ref, {[key]: enabled}, {merge: true});
 } catch {
  if (pushPreferences !== session) return;
  session.message = 'Unable to save this notification preference. Try again.';
  refreshPushPreferenceControls();
 }
}
function addPushPreferenceControls(panel) {
 if (pushPreferences?.failed) stopPushPreferences();
 watchPushPreferences();
 const rows=Object.values(alertGroups).map(([label,description,kinds])=>'<tr class="alert-group-heading"><th colspan="3">'+esc(label)+'</th></tr>'+kinds.map(kind=>{const label=pushCategories[kind];return '<tr><th scope="row">'+esc(label)+'</th>'+['email','push'].map(channel=>'<td><label><input type="checkbox" name="'+kind+'" data-channel="'+channel+'" aria-label="'+esc(label+' by '+channel)+'"></label></td>').join('')+'</tr>'}).join('')).join('');
 panel.insertAdjacentHTML('beforeend','<fieldset id="pushCategories" disabled aria-label="Account Alerts"><table class="alert-channels"><thead><tr><th scope="col">Alert</th><th scope="col">Email</th><th scope="col">Push</th></tr></thead><tbody>'+rows+'</tbody></table><div class="row notification-apply-row"><button type="button" class="primary" id="restoreAlertDefaults">Restore Default Settings</button><button type="button" class="primary" id="applyAlertPreferences" disabled data-confirm-action>Apply</button></div></fieldset><small id="pushPreferenceStatus" role="status"></small><button type="button" id="retryPushPreferences" class="secondary" hidden>Retry</button>');
 panel.querySelector('#retryPushPreferences').onclick=()=>{const draft={...notificationDraft};stopPushPreferences();notificationDraft=draft;watchPushPreferences();refreshPushPreferenceControls()};
 function stage(kind,channel,value){const session=pushPreferences;if(!session?.ready||notificationSaving||!Object.hasOwn(pushCategories,kind))return;const key=(channel==='email'?'email_':'')+kind;if(value===alertPreference(session.values,kind,channel))delete notificationDraft[key];else notificationDraft[key]=value}
 panel.querySelector('#pushCategories').onchange=e=>{if(!e.target.matches('input[data-channel]'))return;stage(e.target.name,e.target.dataset.channel,e.target.checked);refreshPushPreferenceControls()};
 panel.querySelector('#restoreAlertDefaults').onclick=()=>{if(notificationSaving||!confirm('Restore default email and push settings?'))return;for(const kind of Object.keys(pushCategories))for(const channel of ['email','push'])stage(kind,channel,alertPreference({},kind,channel));refreshPushPreferenceControls()};
 panel.querySelector('#applyAlertPreferences').onclick=async()=>{const session=pushPreferences;if(!session?.ready||notificationSaving||cloudUser?.uid!==session.uid||auth.currentUser?.uid!==session.uid)return;const changes={...notificationDraft};if(!Object.keys(changes).length)return;notificationSaving=true;refreshPushPreferenceControls();try{await sdk.setDoc(session.ref,changes,{merge:true});if(pushPreferences===session){notificationDraft={};session.message='';toast('Notification settings saved successfully.','success')}}catch(e){if(pushPreferences===session)session.message='Unable to save notification settings. Retry Apply.'}finally{notificationSaving=false;refreshPushPreferenceControls()}};
 refreshPushPreferenceControls();
}

// Native push is opt-in per account, on this device only.
const pushStorageKey='ttc-native-push-v1';
let pushQueue=Promise.resolve(),pushListening=false,pushMessage='',pushBusy=false;
function pushPlugin(){return globalThis.Capacitor?.isNativePlatform?.()?globalThis.Capacitor?.Plugins?.FirebaseMessaging:null}
function pushLocal(){try{return JSON.parse(localStorage.getItem(pushStorageKey)||'null')}catch{return null}}
function savePushLocal(value){try{if(value)localStorage.setItem(pushStorageKey,JSON.stringify(value));else localStorage.removeItem(pushStorageKey)}catch{}}
function queuePush(work){const next=pushQueue.then(work,work);pushQueue=next.catch(()=>{});return next}
async function pushCall(action,token,uid){
 const f=await firebaseModule('functions');if(auth.currentUser?.uid!==uid)throw Error('Account changed.');
 typeof ttcCount==='function'&&ttcCount('nativePush.'+action);
 const result=await f.httpsCallable(f.getFunctions(sdk.getApp(),'us-central1'),'nativePush',{timeout:15000})({action,token,platform:globalThis.Capacitor.getPlatform(),distribution:isIOSNative()?'ios':playDistribution?'androidPlay':'androidDev',version:nativeUpdateVersion,build:isIOSNative()?iosInstalledBuild:0,installationId:localStorage.getItem('ttc-alert-installation')||''});
 if(auth.currentUser?.uid!==uid)throw Error('Account changed.');return result.data;
}
function showPushStatus(message){pushMessage=message;const out=$('#pushStatus');if(out){out.textContent=message;out.hidden=!message||/^(Notifications enabled on this device\.|Notifications are off\.|Notifications disabled on this device\.)$/.test(message)}const enable=$('#pushEnable'),test=$('#pushTest');const enabled=!!cloudUser?.uid&&pushLocal()?.uid===cloudUser?.uid;if(enable){enable.textContent=enabled?'Disable':'Enable';enable.dataset.linkedAction=enabled?'disconnect':'connect';enable.disabled=pushBusy}if(test)test.disabled=pushBusy||!enabled}
async function registerPushToken(uid,token){
 if(!cloudReady||cloudUser?.uid!==uid||auth.currentUser?.uid!==uid||!token)throw Error('Sign in to your library first.');
 const prior=pushLocal();
 if(prior?.uid===uid&&prior.token!==token)await pushCall('unregister',prior.token,uid).catch(()=>{});
 const fingerprint=JSON.stringify([globalThis.Capacitor.getPlatform(),isIOSNative()?'ios':playDistribution?'androidPlay':'androidDev',nativeUpdateVersion,isIOSNative()?iosInstalledBuild:0,localStorage.getItem('ttc-alert-installation')||'']);
 const age=Date.now()-prior?.confirmedAt;
 if(prior?.uid===uid&&prior.token===token&&prior.fingerprint===fingerprint&&age>=0&&age<86400000)return;
 await pushCall('register',token,uid);
 if(cloudUser?.uid!==uid||auth.currentUser?.uid!==uid)return;
 localStorage.removeItem(pushStorageKey+':choice:'+uid);savePushLocal({uid,token,fingerprint,confirmedAt:Date.now()});showPushStatus('Notifications enabled on this device.');
}
async function refreshNativePush(){
 const plugin=pushPlugin(),uid=cloudUser?.uid;if(!plugin||!cloudReady||!uid)return;
 await prepareAndroidPushChannel();
 const prior=pushLocal();
 if(prior&&prior.uid!==uid){await plugin.deleteToken();savePushLocal(null);return}
 if(prior?.uid!==uid){if(localStorage.getItem(pushStorageKey+':choice:'+uid))return;let permission=(await plugin.checkPermissions()).receive;if(permission==='prompt'||permission==='prompt-with-rationale')permission=(await plugin.requestPermissions()).receive;if(permission!=='granted'){localStorage.setItem(pushStorageKey+':choice:'+uid,'blocked');showPushStatus('Notifications are blocked in your device settings.');return}const {token}=await plugin.getToken();await registerPushToken(uid,token);return}
 if((await plugin.checkPermissions()).receive!=='granted'){await disableNativePush(uid);showPushStatus('Notifications are blocked in your device settings.');return}
 const {token}=await plugin.getToken();await registerPushToken(uid,token);
}
const nativePushKinds={sharingChanged:'Your shared library permissions have changed.',test:'This is your test notification.',invitation:'You have a new library connection invitation.',accepted:'A library connection invitation was accepted.',revoked:'Access to a shared library has ended.',disconnected:'A user disconnected from your shared library.',bookAdded:'A list shared with you has new books.',requiredUpdate:'A required update is available for The Thousandth Chapter.',readingGoal:'You reached a reading goal milestone!',collectionGoal:'You reached a physical collection goal milestone!',borrowedDue:'A borrowed book is due today. Open your library to see it.',wishlistMatch:'A book on your wishlist is available in a connected library.',testerRequest:'A verified reader is awaiting beta approval.',loanRequest:'A connected reader requested to borrow a book.',loanChanged:'A borrowing or lending request has been updated.',loanDue:'A connected-library loan is due today.',loanOverdue:'A connected-library loan is overdue.'};
const pushChannelId='ttc_library_alerts';
function androidLocalNotifications(){return isAndroidNative()?globalThis.Capacitor?.Plugins?.LocalNotifications:null}
async function prepareAndroidPushChannel(){
 const local=androidLocalNotifications();if(!local)return;
 await local.createChannel({id:pushChannelId,name:'Library Notifications',description:'Library invitations and access updates',importance:4,visibility:0,vibration:true});
}
let pendingPushDestination=null;
function normalizePushDestination(value){
 const input=typeof value==='string'?{kind:value}:value||{},kind=input.kind;if(!Object.hasOwn(nativePushKinds,kind))return null;
 const out={kind};for(const k of ['recipientUid','connectionId','bookId','loanId'])if(typeof input[k]==='string'&&/^[A-Za-z0-9_-]{1,150}$/.test(input[k]))out[k]=input[k];
 if(['lending','borrowing'].includes(input.direction))out.direction=input.direction;if(typeof input.releaseVersion==='string'&&/^\d+\.\d+\.\d+$/.test(input.releaseVersion))out.releaseVersion=input.releaseVersion;
 return out;
}
function flushPendingPushDestination(){
 if(!pendingPushDestination||!cloudReady)return;
 const pending=pendingPushDestination;
 if(pending.owner!==cloudUser?.uid){pendingPushDestination=null;return}
 if(typeof modal!=='undefined'&&modal.open)return;
 pendingPushDestination=null;openPushDestination(pending.data,pending.history);
}
function openPushDestination(value,history=false){
 const data=normalizePushDestination(value);if(!data)return;
 const owner=history?cloudUser?.uid:pushLocal()?.uid;
 if(!owner||data.recipientUid&&data.recipientUid!==owner)return;
 if(!cloudReady){pendingPushDestination={owner,data,history};return}
 if(cloudUser?.uid!==owner)return;if(data.kind==='requiredUpdate'&&data.releaseVersion&&typeof nativeUpdateVersion!=='undefined'&&compareUpdateVersions(data.releaseVersion,nativeUpdateVersion)<=0)return;
 // Never replace an open edit form just because a notification was tapped.
 if(typeof modal!=='undefined'&&modal.open){pendingPushDestination={owner,data,history};modal.addEventListener('close',flushPendingPushDestination,{once:true});return}
 const {kind,connectionId,bookId,loanId,direction}=data;
 if((kind==='bookAdded'||kind==='wishlistMatch')&&connectionId){
  go('library',{source:connectionId,filters:{mode:'all',page:1,notificationTarget:true,...(bookId?{notificationBookId:bookId}:{sort:'recent'})}});
 }else if(['invitation','accepted','revoked','sharingChanged','disconnected','bookAdded'].includes(kind))openMore('sharing');
 else if(kind==='requiredUpdate'){openMore('account');if(typeof findIOSUpdate==='function'&&isIOSNative())findIOSUpdate(true).catch(()=>{})}
 else if(kind==='test'&&!history)openMore('account');
 else if(kind==='borrowedDue'){if(bookId&&typeof books!=='undefined'&&books.some(b=>b.id===bookId&&b.borrowed))viewBook(bookId);else showList('borrowed')}
 else if(['loanRequest','loanChanged','loanDue','loanOverdue'].includes(kind)){go('library');openLending(direction||(kind==='loanRequest'?'lending':'borrowing'),loanId||'')}
 else if(kind==='testerRequest'&&isBetaOwner(cloudUser))openMore('beta');
 else if(kind==='wishlistMatch')go('library',{source:'all',filters:{mode:'wishlistMatches'}});
 else if(kind==='readingGoal'||kind==='collectionGoal')go('goals');
}
async function presentAndroidPush(event){
 const local=androidLocalNotifications(),data=normalizePushDestination(event.notification?.data),kind=data?.kind,uid=cloudUser?.uid;
 if(!local||!cloudReady||!uid||pushLocal()?.uid!==uid||!kind||data.recipientUid&&data.recipientUid!==uid)return;if(kind==='requiredUpdate'&&data.releaseVersion&&typeof nativeUpdateVersion!=='undefined'&&compareUpdateVersions(data.releaseVersion,nativeUpdateVersion)<=0)return;
 await prepareAndroidPushChannel();
 if(!cloudReady||cloudUser?.uid!==uid||pushLocal()?.uid!==uid)return;
 const id=Math.floor(Math.random()*2147483646)+1;
 const reported=typeof event.notification?.body==='string'?event.notification.body.slice(0,360):'';
 const digest=kind==='bookAdded'&&/^(?:One book was added to a list|[0-9]{1,9} books were added to lists) shared with you\.$/.test(reported);
 await local.schedule({notifications:[{id,title:'The Thousandth Chapter',body:reported&&(data.recipientUid===uid||digest)?reported:nativePushKinds[kind],channelId:pushChannelId,smallIcon:'ic_ttc_notification',extra:data}]});
}

async function rememberAlertInstallation(){
 const owner = cloudUser?.uid;
 if (!owner || !cloudReady) return;
 const distribution = isIOSNative() ? 'ios' : isAndroidNative() ? (playDistribution ? 'androidPlay' : 'androidDev') : 'web';
 const key = 'ttc-alert-installation';
 let id = localStorage.getItem(key);
 if (!id || !/^[a-zA-Z0-9-]{8,80}$/.test(id)) { id = uid(); localStorage.setItem(key,id); }
 const marker = owner+'/'+distribution+'/'+nativeUpdateVersion+'/'+(isIOSNative()?iosInstalledBuild:0)+'/'+Math.floor(Date.now()/(7*86400000));
 if (localStorage.getItem(key+'-last') === marker) return;
 await sdk.setDoc(sdk.doc(store,'users',owner,'alertInstallations',id), {distribution,version:nativeUpdateVersion,seenAt:sdk.serverTimestamp()});
 localStorage.setItem(key+'-last',marker);
}
async function initializeDefaultUpdatePreferences(){
 const owner=cloudUser?.uid;if(!owner||!cloudReady)return;
 const ref=sdk.doc(store,'users',owner,'preferences','notifications');
 await sdk.runTransaction(store,async tx=>{if(auth.currentUser?.uid!==owner)throw Error('Account changed');const snap=await tx.get(ref),v=snap.data()||{},patch={};for(const key of ['requiredUpdate','email_requiredUpdate'])if(typeof v[key]!=='boolean')patch[key]=true;if(Object.keys(patch).length)tx.set(ref,patch,{merge:true})});
}
function initializeNativePush(){
 rememberAlertInstallation().catch(()=>{});
 initializeDefaultUpdatePreferences().catch(()=>{});
 try{
 const plugin=pushPlugin();if(!plugin)return;
 if(!pushListening){pushListening=true;
  Promise.resolve(plugin.addListener('tokenReceived',e=>{const current=pushLocal();if(current?.uid===cloudUser?.uid&&e.token&&e.token!==current.token)queuePush(()=>registerPushToken(current.uid,e.token)).catch(()=>{})})).catch(()=>{});
  Promise.resolve(plugin.addListener('notificationReceived',e=>{globalThis.TTCCollectionIntelligence?.recordNotification?.(e.notification?.data,e.notification?.body);if(e.notification?.data?.kind==='requiredUpdate'&&isIOSNative())findIOSUpdate(true).catch(()=>{});if(isAndroidNative())presentAndroidPush(e).catch(()=>showPushStatus('Could not display notification. Check Android notification settings.'))})).catch(()=>{});
  Promise.resolve(plugin.addListener('notificationActionPerformed',e=>{const data=e.notification?.data;globalThis.TTCCollectionIntelligence?.recordNotification?.(data,e.notification?.body);openPushDestination(data)})).catch(()=>{});
  const local=androidLocalNotifications();if(local)Promise.resolve(local.addListener('localNotificationActionPerformed',e=>openPushDestination(e.notification?.extra))).catch(()=>{});
  window.addEventListener('focus',()=>queuePush(refreshNativePush).catch(()=>{}));
 }
 if(cloudReady){flushPendingPushDestination();queuePush(refreshNativePush).catch(()=>showPushStatus('Notification registration could not be confirmed. Disable and re-enable notifications to retry.'));}
 }catch(e){console.warn('Optional push setup failed');}
}
async function disableNativePush(uid){
 const prior=pushLocal(),plugin=pushPlugin();if(!plugin||prior?.uid!==uid)return;
 let removed=false,deleted=false;
 try{await pushCall('unregister',prior.token,uid);removed=true}catch{}
 try{await plugin.deleteToken();deleted=true}catch{}
 if(!removed&&!deleted)throw Error('Unable to disable notifications. Try again when online.');
 localStorage.setItem(pushStorageKey+':choice:'+uid,'disabled');savePushLocal(null);showPushStatus('Notifications disabled on this device.');
}
async function signOutWithPush(){
 // Don't leave a registered device attached to another account. If both
 // revocation methods fail, allow logout but keep the marker for cleanup.
 const uid=auth.currentUser?.uid;
 try{const choice=localStorage.getItem(pushStorageKey+':choice:'+uid);await queuePush(()=>disableNativePush(uid));if(choice)localStorage.setItem(pushStorageKey+':choice:'+uid,choice);else localStorage.removeItem(pushStorageKey+':choice:'+uid)}catch{savePushLocal({...pushLocal(),uid});}
 await signOutAccount();
}
function pushPanel(){
 const d=document.createElement('div');d.className='card';
 d.innerHTML='<h3>Notifications</h3><div class="push-device-actions"><button type="button" class="secondary" id="v122NotificationHistory">History</button></div>';
 $('#app').append(d);
 d.querySelector('#v122NotificationHistory').onclick=()=>globalThis.TTCCollectionIntelligence?.openNotificationHistory?.();
 const plugin=pushPlugin();
 if(!plugin){d.insertAdjacentHTML('beforeend','<p class="muted">To receive push notifications, enable them in the Android or iPhone/iPad app.</p>');addPushPreferenceControls(d);return}
 d.querySelector('.push-device-actions').insertAdjacentHTML('afterbegin','<button id="pushEnable"></button><button id="pushTest" class="secondary">Test</button>');d.insertAdjacentHTML('beforeend','<p id="pushStatus" role="status" hidden></p>');
 addPushPreferenceControls(d);const enabled=!!cloudUser?.uid&&pushLocal()?.uid===cloudUser?.uid;showPushStatus(pushMessage||(enabled?'Notifications enabled on this device.':'Notifications are off.'));
 async function run(action){if(pushBusy)return;pushBusy=true;showPushStatus('Working…');try{await queuePush(action)}catch(e){showPushStatus(e.message||'Notification setup failed. Try again.')}finally{pushBusy=false;showPushStatus(pushMessage)}}
 $('#pushEnable').onclick=()=>run(async()=>{const uid=cloudUser?.uid;if(pushLocal()?.uid===uid){await disableNativePush(uid);return}const prior=pushLocal();if(prior&&prior.uid!==uid){await plugin.deleteToken();savePushLocal(null)}let permission=(await plugin.checkPermissions()).receive;if(permission!=='granted')permission=(await plugin.requestPermissions()).receive;if(permission!=='granted')throw Error('Allow notifications in your device settings to enable alerts.');await prepareAndroidPushChannel();const {token}=await plugin.getToken();await registerPushToken(uid,token)});
 $('#pushTest').onclick=()=>run(async()=>{const prior=pushLocal();if(prior?.uid!==cloudUser?.uid)throw Error('Enable notifications first.');await pushCall('test',prior.token,prior.uid);showPushStatus('Test submitted. Check your notification tray; delivery is not guaranteed.')});
}

// Change this revision when the notice needs a fresh acknowledgment. An empty revision disables it.
// Acknowledgment is scoped to this document/runtime, never stored on the device.
async function acknowledgeTestingNotice() {
  const notice = document.getElementById('testingNotice');
  if (isIOSNative()&&!iosTestFlightDistribution) { notice?.remove(); showStartupStatus(); return; }
  if (!notice) throw Error('Testing notice is missing.');
  addTestFlightFeedbackTip(notice.querySelector('.testing-notice-copy'));
  notice.addEventListener('cancel', event => event.preventDefault());
  if (notice.open) notice.close();
  notice.showModal();
  const button = notice.querySelector('button');
  button.disabled = false;
  await new Promise(resolve => button.addEventListener('click', resolve, {once: true}));
  button.disabled = true;
  button.textContent = 'Opening…';
  if(!globalThis.Capacitor?.isNativePlatform?.()){
   // An older pending upgrade or a stalled sign-in can hold up the browser.
   // Keep the original request alive so closing an old tab can still recover.
   setTimeout(()=>{
    if(!notice.isConnected||!notice.open)return;
    const message=document.createElement('p');
    message.setAttribute('role','status');
    message.textContent=db?'Still opening your library. Check your connection and retry if needed.':'Waiting for local storage. Save your work and close other TTC tabs or windows. Your library will open automatically when ready.';
    notice.querySelector('.testing-notice-copy').replaceChildren(message);
    button.textContent='Retry';button.disabled=false;
    button.onclick=()=>location.reload();
   },15000);
  }
}

// Calendar days stay local even across DST and zone changes.
function priorReadingDay(day){
 const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-1);return d.toISOString().slice(0,10)
}
function readingCalendar(library){
 const days=new Map();
 for(const book of library)for(const reading of book.readings||[]){
  for(const date of new Set([reading.started,reading.finished,...Object.keys(reading.daily||{})])){
   if(!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)continue;
   if(!days.has(date))days.set(date,new Set());
   days.get(date).add(book)
  }
 }
 return days
}
function readingStreak(days,day){
 let longest=0,run=0,last='';
 for(const date of [...days.keys()].filter(x=>x<=day).sort()){
  run=last===priorReadingDay(date)?run+1:1;longest=Math.max(longest,run);last=date
 }
 return {current:last===day||last===priorReadingDay(day)?run:0,longest}
}
function readingEligible(owner){
 return !!owner&&cloudReady&&cloudUser?.uid===owner&&auth?.currentUser?.uid===owner&&
 (globalThis.Capacitor?.isNativePlatform?.()?activeMobilePremium(owner):webSubscriptionIsCurrent(owner))
}
// Keep the log preference independent from Premium access to Home layout and book progress.
function readingLogEnabled(owner){
 return settings.trackReadingLog!==false&&readingEligible(owner)
}
function readingDue(day,hour,days,answers){
 const prior=priorReadingDay(day);
 if(answers[prior]==='later'&&!days.has(prior))return prior;
 return hour>=20&&!days.has(day)&&!answers[day]?day:''
}
function hasLaterReading(list,day){
 return list.some(r=>[r.finished,r.started,...Object.keys(r.daily||{})].some(date=>date>day));
}
function readingUpdate(book,day,state,value,note,rating,minutes=null){
 const b=clone(book),audio=media(b)==='audio',list=b.readings??=[];
 const same=list.find(r=>r.daily?.[day])||list.find(r=>r.finished===day);
 const open=[...list].reverse().find(r=>!r.finished&&!r.abandoned&&r.started&&r.started<=day);
 const span=list.find(r=>r.started&&r.started<=day&&r.finished>day);
 const later=hasLaterReading(list,day);
 // Attach a missed day to the relevant read, without creating a phantom open
 // session or moving a later finish, start, page number or listening position.
 const next=later&&list.filter(r=>r.started>day).sort((a,b)=>a.started.localeCompare(b.started))[0];
 let entry=same||span||open||next||list.find(r=>!r.started&&r.finished>day);
 // A separate, earlier completion or abandoned read belongs before the next
 // read. Never change the start or completion dates of a later session.
 if(entry?.started>day&&state!=='Reading'){
  if(entry.daily)delete entry.daily[day];
  entry=null;
 }
 if(!entry){
  entry={id:uid(),started:day,finished:'',note:''};
  list.splice(next?list.indexOf(next):list.length,0,entry);
 }
 entry.daily={...entry.daily,[day]:{audio,progress:value,state,...(audio&&minutes!=null?{minutes}:{})}};
 if(!later&&(!entry.finished||state==='Finished')){
  b.status=state;
  if(value!=='')b[audio?'listeningPercent':'currentPage']=Number(value);
  if(audio&&minutes!=null){
   b.listeningMinutes=minutes;
   if(value==='')delete b.listeningPercent;
  }else if(audio&&value!=='')delete b.listeningMinutes;
  if(state==='Finished')b.tbr=false;
 }
 if(!hasLaterReading([entry],day)){
  if(state==='Finished'){entry.finished=day;delete entry.abandoned}
  else if(!entry.finished)entry.abandoned=state==='Did not finish';
 }
 if(state==='Finished'){
  if(note.trim())b.notes=note;
  if(rating!==''&&rating!=null)b.rating=quarterRating(rating)
 }
 return b
}
let promptedReading='',readingOpen=false,closeDailyReading=null;
function readingPanel(){
 const owner=cloudUser?.uid;
 if(!readingLogEnabled(owner))return;
 const days=readingCalendar(books),stats=readingStreak(days,today());
 const section=document.createElement('section');section.className='card reading-panel';
 const lengthLabel=n=>n+(n===1?' day':' days');
 section.innerHTML='<h3>Reading Streaks</h3><div class="row spread"><strong>Current · '+lengthLabel(stats.current)+'</strong><strong>Longest · '+lengthLabel(stats.longest)+'</strong><button type="button">Log Reading</button></div><details><summary>Reading History</summary></details>';
 section.querySelector('button').onclick=()=>openReading(today(),true);
 const history=section.querySelector('details');
 for(const [date,items] of [...readingCalendar(books)].sort(([a],[b])=>b.localeCompare(a))){
  const row=document.createElement('p');row.textContent=date+' · '+[...items].map(b=>{
   const log=b.readings?.find(r=>r.daily?.[date])?.daily[date];
   const progress=log?.audio?listeningText(b.durationMinutes,log.minutes,log.progress):'';
   return progress?b.title+' ('+progress+')':b.title;
  }).join(', ');history.append(row)
 }
 $('#app').append(section)
}
setInterval(()=>{if(yearSession?.key!==yearIdentity()){yearSession?.prompt?.finish();yearSession=null}yearTick()},30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)yearTick(true)});
function armReadingPrompt(user){
 promptedReading='';
 if(!user?.uid)return;
 const owner=user.uid;
 function afterStartup(attempt){
  if(auth?.currentUser?.uid!==owner)return;
  if(cloudReady)return checkReading();
  if(attempt<90)setTimeout(()=>afterStartup(attempt+1),1000)
 }
 setTimeout(()=>afterStartup(0),650)
}
function checkReading(){
 const owner=cloudUser?.uid;
 if(!readingLogEnabled(owner)||readingOpen||mobileAccess?.transfer||cloudBusy||document.hidden||document.querySelector('dialog[open]')||promptedReading===owner+today())return;
 const date=readingDue(today(),new Date().getHours(),readingCalendar(books),settings.readingAnswers||{});
 if(!date||promptedReading===owner+date)return;
 promptedReading=owner+date;openReading(date)
}
// The fixed dialog is in the browser's top layer, outside the native scroll
// shell. Place it below the actual banner, including the iOS status area.
function bindReadingDialog(dialog,result){
 const header=document.querySelector('body > header');
 const events=new AbortController();
 let frame=0;
 function fit(){
  frame=0;
  if(!dialog.open)return;
  const v=window.visualViewport;
  const g=isAndroidNative()?androidLayoutGeometry():{top:Math.max(0,v?.offsetTop||0),height:v?.height||innerHeight};
  const ios=isIOSNative()?getComputedStyle(document.body):null;
  const banner=header?.getBoundingClientRect();
  // With the iOS keyboard visible the shell follows the visual viewport.
  // Use its pending offset even if the shell's next layout has not run yet.
  const edge=ios?g.top+(parseFloat(ios.paddingTop)||0)+(banner?.height||0):Math.max(g.top,banner?.bottom||0);
  const top=Math.ceil(edge)+8,bottom=g.top+g.height-(parseFloat(ios?.paddingBottom)||0)-8;
  const available=Math.max(1,Math.floor(bottom-top));
  dialog.style.top=top+'px';dialog.style.maxHeight=available+'px';
  dialog.classList.toggle('compact-reading-log',available<190);
  const field=document.activeElement;
  if(!dialog.contains(field)||!field.matches('input,textarea,select'))return;
  const pane=dialog.classList.contains('compact-reading-log')?dialog:field.closest('.daily-body');
  if(!pane)return;
  const box=pane.getBoundingClientRect(),rect=field.getBoundingClientRect();
  const actions=pane.querySelector('.daily-actions');
  const end=actions&&getComputedStyle(actions).position==='sticky'?Math.min(box.bottom,actions.getBoundingClientRect().top):box.bottom;
  if(rect.top<box.top+4||rect.height>end-box.top-8)pane.scrollTop+=rect.top-box.top-4;
  else if(rect.bottom>end-4)pane.scrollTop+=rect.bottom-end+4;
 }
 function schedule(){if(!frame)frame=requestAnimationFrame(fit)}
 dialog.style.bottom='auto';dialog.style.margin='0 auto';
 const observer=header&&typeof ResizeObserver==='function'?new ResizeObserver(schedule):null;
 observer?.observe(header,{box:'border-box'});
 for(const [target,name] of [[window.visualViewport,'resize'],[window.visualViewport,'scroll'],[window,'resize'],[window,'ttc-android-ime'],[dialog,'focusin']])
  target?.addEventListener(name,schedule,{signal:events.signal});
 fit();
 result.then(()=>{events.abort();observer?.disconnect();cancelAnimationFrame(frame)});
}
// Streak days and scheduled prompts share the same flow. A direct Log Reading
// button can go straight to search when there is no current book.
async function openReading(day,direct=false){
 const owner=cloudUser?.uid;
 if(!readingLogEnabled(owner)||readingOpen)return;
 readingOpen=true;
 const {dialog,finish,result}=openPhotoDialog('Daily Reading Log','<div class="daily-body"></div>');
 closeDailyReading=finish;
 const root=dialog.querySelector('.daily-body');
 let busy=false;
 const current=()=>dialog.open&&readingLogEnabled(owner);
 const close=()=>{if(!busy)finish()};
 dialog.querySelector('[data-cancel]').onclick=close;
 dialog.oncancel=e=>{e.preventDefault();close()};
 function show(html){root.innerHTML=html;root.scrollTop=dialog.scrollTop=0}
 bindReadingDialog(dialog,result);
 function action(label,fn,parent=root){
  const b=document.createElement('button');b.type='button';b.textContent=label;
  b.onclick=()=>{if(!busy&&current())fn()};parent.append(b);return b
 }
 async function save(answer,book,updated){
  if(libraryRefreshDone)await libraryRefreshDone;
  if(!current()||busy)return;
  if(navigator.onLine===false)return alert('Reconnect and retry. Your entry is still open.');
  if(cloudBusy)return alert('The library is saving. Try again in a moment. Your entry is still open.');
  if(book&&!books.includes(book))return alert('Library changed. Reopen the log to check this book.');
  const before=books,old=settings;
  busy=true;
  try{
   if(book)books=books.map(b=>b===book?updated:b);
   settings={...settings,readingAnswers:{...settings.readingAnswers,[day]:answer}};
   if(!await commit({refreshView:false})){
    if(cloudUser?.uid===owner){books=before;settings=old}
    return
   }
   finish();if(readingLogEnabled(owner)){render();toast('Reading log saved','success')}
  }finally{busy=false}
 }
 function progress(book){
  const audio=media(book)==='audio';
  show('<strong>'+esc(book.title)+'</strong><label>Reading Date<input type="date" required max="'+today()+'" value="'+esc(day)+'"></label>'+(audio?listeningFields():'<label>Current Page<input type="number" min="0" step="1"></label>')+'<div class="row daily-actions"></div>');
  const date=root.querySelector('input[type=date]'),field=root.querySelector(audio?'[name=listeningPercent]':'input[type=number]');
  const actions=root.querySelector('.daily-actions');
  const currentProgress=audio?book.listeningPercent:book.currentPage;
  let edited=false;
  const position=audio?bindListening(root,()=>book.durationMinutes,()=>{edited=true}):null;
  if(!audio)field.oninput=()=>{edited=true};
  date.addEventListener('click',()=>{try{date.showPicker?.()}catch{/* Use the platform date control. */}});
  function selectDay(){
   if(edited)return;
   const selected=date.value,prior=book.readings?.find(r=>r.daily?.[selected])?.daily[selected];
   const saved=prior&&prior.audio===audio?prior:null;
   if(audio)position.load(saved?saved.minutes:book.listeningMinutes,saved?saved.progress:currentProgress);
   else field.value=saved?.progress??currentProgress??'';
  }
  date.oninput=selectDay;date.onchange=selectDay;selectDay();
  action('Still Reading',()=>submit('Reading'),actions);
  action('Finished',()=>submit('Finished'),actions);
  action('Did Not Finish',()=>submit('Did not finish'),actions);
  function submit(state){
     date.max=today();
     if(!date.reportValidity()||!(audio?position.validate():field.reportValidity()))return;
     day=date.value;
     const savedPosition=position?.read(),value=savedPosition?.percent??field.value,minutes=savedPosition?.minutes??null;
     const write=(note='',rating='')=>save('read',book,readingUpdate(book,day,state,value,note,rating,minutes));
    if(state!=='Finished')return write();
    show('<label>Thoughts and feelings (optional)<textarea></textarea></label><div class="daily-rating"><label>Rating (optional)</label><div data-books></div></div>');
    const text=root.querySelector('textarea'),strip=root.querySelector('[data-books]');
    text.style.height=(3*text.getBoundingClientRect().height)+'px';
    text.value=book.notes??'';
    // Keep legacy five-book and fractional ratings intact unless the reader edits them.
    let selected=quarterRating(book.rating),changed=false;
    function paint(){
     strip.innerHTML=ratingStars(selected,true,4);
     for(const button of strip.querySelectorAll('[data-rating-star]')){
      const n=Number(button.dataset.ratingStar);
      button.setAttribute('aria-pressed',String(selected===n));
      button.setAttribute('aria-label',n+(n===1?' book':' books')+' out of 4');
      button.onclick=()=>{
       selected=selected===n?0:n;changed=true;paint();
       strip.querySelector('[data-rating-star="'+n+'"]').focus({preventScroll:true});
      }
     }
    }
    paint();
    const footer=document.createElement('div');footer.className='daily-actions';dialog.append(footer);
    action('Save',()=>write(text.value,changed?selected:''),footer);
    action('Skip & Save',()=>write(),footer)
  }
 }
 function search(){
  show('<input type="search" autocomplete="off" placeholder="Title, author or ISBN" aria-label="Search my books"><div class="daily-results"></div>');
  const input=root.querySelector('input'),out=root.querySelector('.daily-results');
  attachISBNScanIcon(input);
  input.oninput=()=>{
   const q=input.value.trim().toLowerCase();
   out.replaceChildren();
   if(!q)return;
   for(const b of books.filter(b=>[b.title,b.author,b.isbn].join(' ').toLowerCase().includes(q)||(q&&cleanISBN(q)&&normISBN(b.isbn||'')===normISBN(q))).slice(0,30))
    action([b.title,b.author].filter(Boolean).join(' · '),()=>progress(b),out).insertAdjacentHTML('beforeend',compactReadingBadge(b));
   if(!out.children.length)action('Add Book',()=>{finish();go('add');if($('#query'))$('#query').value=q})
  };input.oninput()
 }
 function offerSkip(){
  if(day!==today())return action('I Didn’t Read',()=>save('no'));
  action('Ask Again Later',()=>save('later'));
  action('I’m Not Going To Read Today',()=>save('no'))
 }
 function choose(){
  const active=books.filter(b=>b.status==='Reading');
  if(!active.length){
   if(direct)return search();
   const now=today();
   const when=day===now?'today':day===priorReadingDay(now)?'yesterday':
    'on '+new Date(day+'T12:00:00Z').toLocaleDateString(undefined,{weekday:'long',month:'short',day:'numeric',timeZone:'UTC'});
   show('<h3>Did you read '+esc(when)+'?</h3>');
   action('Yes',search);
   action('No',()=>{if(day!==today())return save('no');show('');offerSkip()});
   return
  }
  show('<h3>Did you read this book?</h3><div class="daily-current"></div>');
  const select=i=>{
   const book=active[i];root.querySelector('.daily-current').innerHTML=cover(book)+'<strong>'+esc(book.title)+'</strong><small>'+esc(book.author)+'</small>'+compactReadingBadge(book);
   chosen=book
  };
  let chosen;select(0);
  if(active.length>1){
   const box=document.createElement('select');box.setAttribute('aria-label','Currently reading');
   active.forEach((b,i)=>box.add(new Option(b.title,i)));box.onchange=()=>select(box.selectedIndex);root.append(box)
  }
  action('Yes',()=>progress(chosen));
  action('No',()=>{
   search();
   if(!direct)offerSkip()
  })
 }
 try{
  choose();
  await result
 }finally{readingOpen=false;closeDailyReading=null}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden){promptedReading='';setTimeout(checkReading,500)}});

window.addEventListener('online',()=>scheduleCatalogIndex(cloudUser?.uid));
acknowledgeTestingNotice().then(startCloud).catch(e=>{const root=$('#app');root.textContent="Unable to start the app. Please reopen or retry.";const button=document.createElement('button');button.textContent='Retry';button.onclick=()=>location.reload();root.append(button);console.error(e)});
