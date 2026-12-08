const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const src=fs.readFileSync('app.js','utf8'),css=fs.readFileSync('style.css','utf8');
function extract(a,b){const i=src.indexOf(a),j=src.indexOf(b,i+1);assert(i>=0&&j>i,a);return src.slice(i,j)}
const code=extract('const defaultHomeTiles=','function homeTileCount(')+extract('function readableThemeForeground(','function applyTheme(')+extract('function profileAppearanceValues(','function goalPreferencesPanel(');
async function check(browser,platform){
 const page=await browser.newPage({viewport:{width:390,height:720}});
 try{
 const native=platform!=='web';
 await page.setContent('<!doctype html><html class="'+(native?'native-app native-'+platform:'')+'"><body><div id="'+(platform==='android'?'android-scroll-shell':platform==='ios'?'ios-scroll-shell':'test-shell')+'"><header><h1>The Thousandth Chapter</h1><small></small></header><main id="app"><div class="card"><form id="nameForm"></form></div></main></div><nav id="nav"><button>Manage</button></nav><dialog id="modal"></dialog><div id="toast"></div></body></html>');
 await page.addStyleTag({content:css});
 await page.addScriptTag({content: String.raw