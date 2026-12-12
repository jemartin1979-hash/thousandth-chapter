const assert=require('node:assert/strict'),fs=require('node:fs');const src=fs.readFileSync('app.js','utf8'),css=fs.readFileSync('style.css','utf8');assert.doesNotMatch(src,/name="description"/);assert.doesNotMatch(src,/book-description/);assert.match(src,/let moreTab='account'/);assert.match(src,/id="applyAlertPreferences"/);assert.match(src,/Notification settings saved successfully/);assert.match(css,/height:100%!important;min-height:84px!important/);assert.match(css,/reading-date-row input\[type=date\]/);console.log('PASS v1.20.1 source regression checks');
assert.match(src,/loanClearHistory/);assert.match(src,/function syncBookSetDraft/);assert.match(src,/data-open-set/);assert.match(src,/data-link-known/);

assert.doesNotMatch(src,/acquired:\s*today\(\)|acquired:\$\('#quickOwned'\)\.checked\?today\(\)/);assert.doesNotMatch(src,/clear\.setAttribute\('aria-label','Clear Date Acquired'\)/);assert.doesNotMatch(src,/acquired-date-row/);assert.match(src,/\['acquired','Date Acquired','date'\]/);console.log('PASS optional acquired-date defaults and removal of redundant reset control');

// Exercise the real checklist lookup and the shared scanner/manual editor binding.
// Planned or unlinked checklist members are valid records, but are not new books.
const vm=require('node:vm');
const settings={seriesSets:['series','box'].map(kind=>({
 id:kind+'-checklist',kind,name:kind==='series'?'Existing Series':'Existing Box',
 members:[{id:'linked',bookId:'saved-book'},...['missing',null,'','   ',0,false].map((value,i)=>
  value==='missing'?{id:'planned-'+i,title:'Planned book'}:{id:'planned-'+i,bookId:value,title:'Planned book'})]
}))};
const saved={id:'saved-book',title:'Saved book',series:'Old text',boxedSet:'Old box text'};
const context=vm.createContext({limited:false,settings,books:[saved],esc:value=>String(value??'')});
const stateSource=src.match(/^function seriesState\([^\n]+/m)[0];
const helpers=src.slice(src.indexOf('function setKind('),src.indexOf('function memberForBook('));
vm.runInContext(stateSource+'\n'+helpers,context);
const bindingStart=src.indexOf('const seriesInput=form.elements.series;');
const bindingEnd=src.indexOf('const getReplacementEvidence=',bindingStart);
assert.ok(bindingStart>=0&&bindingEnd>bindingStart,'actual book editor series binding exists');
const binding=src.slice(bindingStart,bindingEnd);
function editorFields(book,existing=null){
 const series={value:book.series||'',setAttribute(){},insertAdjacentHTML(position,html){this.html=html}};
 context.b=book;context.existing=existing;context.form={elements:{series}};
 vm.runInContext('(()=>{'+binding+'})()',context);
 const boxed=series.html.match(/name="boxedSet"[^>]*value="([^"]*)"/);
 assert.ok(boxed,'actual boxed-set input is rendered');
 return {series:series.value,boxedSet:boxed[1]};
}
const before=JSON.stringify(settings);
for(const id of [undefined,null,'','   ',0,false]){
 assert.equal(context.linkedSets(id,'series').length,0,'A missing or invalid ID cannot own a series');
 assert.equal(context.linkedSets(id,'box').length,0,'A missing or invalid ID cannot own a boxed set');
 assert.deepEqual(editorFields({id,title:'Unrelated manual book'}),{series:'',boxedSet:''});
}
assert.deepEqual(editorFields({title:'Scanned catalog book',series:'Catalog Series',boxedSet:'Catalog Box'}),
 {series:'Catalog Series',boxedSet:'Catalog Box'},'Scanner metadata stays with its own book');
assert.deepEqual(editorFields({id:'saved-book',title:'Unrelated catalog record',series:'Other Series',boxedSet:'Other Box'}),
 {series:'Other Series',boxedSet:'Other Box'},'A catalog ID cannot impersonate an existing library record');
assert.deepEqual(editorFields(saved,saved),{series:'Existing Series',boxedSet:'Existing Box'},
 'Editing a genuinely linked library book retains its existing checklist names');
assert.equal(context.linkedSets('unknown-book').length,0);
assert.equal(context.linkedSets('saved-book','series').length,1);
assert.equal(context.linkedSets('saved-book','box').length,1);
assert.equal(JSON.stringify(settings),before,'Rendering preserves every checklist and unlinked member');
console.log('PASS: new manual/scanned books cannot inherit unrelated series or boxed sets; explicit catalog values and existing links are preserved');
