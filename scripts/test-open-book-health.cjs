const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const s=fs.readFileSync('app.js','utf8');
const start=s.indexOf('function quarterRating('),end=s.indexOf('\n',s.indexOf('function ratingStars(',start));
const a=s.indexOf('function seriesAuditApplicability('),b=s.indexOf('function healthPanel()',a);
const ctx=vm.createContext({setKind:s=>s.kind});vm.runInContext(s.slice(start,end)+'\n'+s.slice(a,b),ctx);
for(const n of [0,.25,.5,.75,1,3.75,5]){const markup=ctx.ratingStars(n,true);assert.equal((markup.match(/data-rating-star=/g)||[]).length,5);assert.match(markup,new RegExp(n+' out of 5'));assert.match(markup,/viewBox="0 0 48 44"/);assert.doesNotMatch(markup,/out of 5 stars/)}
assert.equal(ctx.nextStarRating(4,4),3.75);
assert.equal(ctx.seriesAuditApplicability({id:'b'},[]).series,false);
assert.equal(ctx.seriesAuditApplicability({id:'b'},[{kind:'box',members:[{bookId:'b',volume:1}]}]).series,false);
assert.equal(ctx.seriesAuditApplicability({id:'b',series:'Example'},[]).volume,false);
assert.equal(ctx.seriesAuditApplicability({id:'b'},[{kind:'series',members:[{bookId:'b',volume:2}]}]).volume,true);
assert.equal(ctx.seriesAuditApplicability({id:'b',volume:0},[]).series,true);
assert.match(s,/Fields Included In Your Score/);assert.match(s,/T\('published','Publication Date',always,false\)/);assert.doesNotMatch(s,/T\('description','Description'\)/);assert.match(s,/T\('format','Format',always,false,hasBookFormat\)/);assert.match(s,/T\('collections','Collections',always,true,/);assert.match(s,/T\('isbn','Valid ISBN or ASIN',identifierAuditApplies,false/);assert.match(s,/delete values.currentlyReading/);
console.log('PASS: open-book rating, quarter values, conservative series applicability and six-field score');

vm.runInContext(s.match(/^const media=.*$/m)[0]+'\n'+s.slice(s.indexOf('function isbnNotIssued('),s.indexOf('function bindISBNIndicator(')),ctx);
vm.runInContext(s.match(/^function cleanISBN\(.*$/m)[0]+'\n'+s.match(/^function validISBN\(.*$/m)[0],ctx);
for(const format of ['Kindle eBook','Audiobook']){
 for(const [isbn,asin,applies,valid] of [
  ['', '',false,false],['  ','  ',false,false],['','b012345678',true,true],
  ['','123456789',true,false],['','12345678901',true,false],['','B1234-6789',true,false],
  ['9780306406158','',true,false],['9780306406157','',true,true],['9780306406158','B012345678',true,true],
  ['0-306-40615-2','bad',true,true],['abc9780306406157','bad',true,false]
 ]){
  const book={format,isbn,asin};
  assert.equal(ctx.identifierAuditApplies(book),applies,JSON.stringify(book));
  assert.equal(ctx.validBookIdentifier(book),valid,JSON.stringify(book));
 }
 assert.equal(ctx.identifierAuditApplies({format,noISBN:true,asin:'oops'}),true);
 assert.equal(ctx.validBookIdentifier({format,noISBN:true,asin:' B012345678 '}),true);
}
for(const format of ['Hardcover','Paperback','eBook','Other','']){
 const book={format,asin:'B012345678'};
 assert.equal(ctx.validBookIdentifier(book),false,'Hidden ASIN cannot satisfy the score for '+format);
 assert.equal(ctx.validBookIdentifier({...book,isbn:'9780306406157'}),true);
}
for(const book of [
 {format:'Audiobook'},{format:'Audio CD'},{format:'Kindle eBook'},{format:'eBook',digitalPlatform:'Kindle+'},
 {format:'eBook',digitalPlatform:'Amazon'},{format:'eBook',asin:' b012345678 '}
]){
 assert.equal(ctx.isbnAuditApplies({...book,isbn:'   '}),false);
 assert.equal(ctx.isbnNotIssued(book),false);
 for(const isbn of ['9780306406157','incorrect'])assert.equal(ctx.isbnAuditApplies({...book,isbn}),true);
}
for(const book of [
 {format:'Paperback',digitalPlatform:'Amazon',asin:'B012345678'},{format:'Hardcover'},{format:'Other'},
 {format:'eBook',digitalPlatform:'Kobo',publisher:'Amazon',asin:'short'},{format:'eBook',digitalPlatform:'Libby'}
]){
 assert.equal(ctx.isbnAuditApplies(book),true);
 assert.equal(ctx.isbnAuditApplies({...book,noISBN:true}),false);
}
for(const format of [undefined,null,'','   ']){
 assert.equal(ctx.hasBookFormat({format}),false);
 assert.equal(ctx.isbnAuditApplies({format}),false);
 assert.equal(ctx.isbnAuditApplies({format,isbn:'wrong'}),true);
 assert.equal(ctx.editionAuditApplies({format}),false);
}
assert.equal(ctx.hasBookFormat({format:'Other'}),true);
assert.equal(ctx.editionAuditApplies({format:'Audiobook',edition:'  '}),false);
assert.equal(ctx.editionAuditApplies({format:'Audiobook',edition:'Unabridged'}),true);
for(const format of ['Paperback','Hardcover','eBook','Kindle eBook','Audiobook','Other']){
 const copy={format,isbn:'9780306406157',owned:true};
 assert.equal(ctx.editionAuditApplies(copy),false);
 assert.equal(ctx.editionAuditApplies(copy,{edition:true,values:{publisher:'Example'}}),false);
 assert.equal(ctx.editionAuditApplies(copy,{edition:true,values:{edition:'Unknown'}}),false);
 assert.equal(ctx.editionAuditApplies(copy,{edition:false,values:{edition:'Revised'}}),false);
 assert.equal(ctx.editionAuditApplies(copy,{editionMatched:true,values:{edition:'Revised'}}),true);
}
assert.equal(ctx.editionAuditApplies({format:'Paperback',owned:true,firstEdition:true}),true);
assert.equal(ctx.editionAuditApplies({format:'Paperback',owned:false,firstEdition:true}),false);
console.log('PASS: format-aware ISBN and Edition checks, manual exemptions and entered identifiers');

const themeStart=s.indexOf('function readableThemeForeground('),themeEnd=s.indexOf('function applyTheme(',themeStart);
vm.runInContext(s.slice(themeStart,themeEnd),ctx);
const themes=vm.runInNewContext(s.match(/^const themes=.*$/m)[0]+'\nthemes');
const lum=hex=>hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
for(const [name,colors] of Object.entries(themes))for(const surface of [colors[2],colors[4]]){
 const preferred=name==='Lavender'?colors[0]:colors[1],color=ctx.ratingThemeColor(surface,preferred),page=ctx.ratingThemeColor(color,surface);
 assert.ok(contrast(surface,color)>=3,name+' icon contrast');assert.ok(contrast(color,page)>=3,name+' page line contrast');
 assert.ok(!['#000000','#ffffff'].includes(color),name+' retains a chromatic theme color');
 if(contrast(surface,preferred)>=3)assert.equal(color,preferred);
}
assert.equal(ctx.ratingThemeColor('#303149','#c49a55'),'#c49a55');
assert.match(s,/--ttc-rating-editor-accent/);
assert.match(ctx.starShape(0.75),/--rating-page-ink/);
console.log('PASS: all built-in rating palettes retain theme color and graphical contrast');

assert.match(s,/ratingAccent=selected==='Lavender'\?colors\[0\]:colors\[1\]/);assert.equal(ctx.ratingThemeColor('#fffaff','#69528e'),'#69528e');
