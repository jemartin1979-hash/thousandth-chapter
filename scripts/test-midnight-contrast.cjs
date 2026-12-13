const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const src=fs.readFileSync('app.js','utf8'),css=fs.readFileSync('style.css','utf8');
const start=src.indexOf('function readableThemeForeground('),end=src.indexOf('function applyTheme(',start);
const ctx=vm.createContext({});vm.runInContext(src.slice(start,end),ctx);
const lum=hex=>hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0);
const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
for(const [bg,preferred] of [['#e9e5d9','#f4eadb'],['#f7efff','#36274c'],['#222335','#25243b'],['#111111','#222222'],['#eeeeee','#ffffff']])assert.ok(contrast(bg,ctx.readableThemeForeground(bg,preferred))>=4.5);
assert.ok(contrast('#b8a5ea','#51536a')>=3);
assert.match(css,/\.pill:not\(\.signed-pill\)\{background:var\(--ttc-pill-background/);
assert.match(css,/\.classic-dashboard \.bar\.goal-progress i\{background:var\(--ttc-goal-fill/);
assert.match(src,/bar\(r.length,g,'goal'\)/);assert.match(src,/bar\(n,target,'goal'\)/);
console.log('PASS: themed pill contrast, distinct Midnight goal progress, scoped goal bars');

assert.match(src,/const pillBackground=selected==='Midnight'\?'#e9e5d9':ratingThemeColor\(colors\[2\],colors\[0\]\)/);
assert.match(src,/readableThemeForeground\(pillBackground,colors\[5\]\)/);
assert.match(css,/\.pill\{display:inline-flex;[^}]*border-radius:999px/);
assert.match(src,/function bookCollectionPills\(b\)/);
console.log('PASS: filled theme-specific rounded collection badges');

assert.match(css,/--edition-gold:#ffe4a4/);
assert.match(css,/\.pill\.collectible-pill\{background:var\(--edition-gold\)!important;color:#493311!important/);
assert.ok(contrast('#ffe4a4','#493311')>=4.5);
assert.match(src,/\['First Edition',held&&b.firstEdition,'first'\]/);
