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
assert.match(s,/Only six core fields contribute/);assert.match(s,/T\('isbn','Valid ISBN',always,false/);assert.match(s,/delete values.currentlyReading/);
console.log('PASS: open-book rating, quarter values, conservative series applicability and six-field score');
