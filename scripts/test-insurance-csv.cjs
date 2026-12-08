const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const src=fs.readFileSync('app.js','utf8');const start=src.indexOf('function exportInsurance()'),end=src.indexOf('const bar=',start);
const rows=[{title:'-A Book',author:'=Author',isbn:'123',valuationNotes:'@note, "quoted"'}];let csv;
const ctx=vm.createContext({physical:()=>rows,downloadFile:(name,data)=>{assert.equal(name,'physical-library-insurance.csv');csv=data}});
vm.runInContext(src.slice(start,end)+';exportInsurance()',ctx);
assert.ok(csv.includes('"\'-A Book","\'=Author","123"'));assert.ok(csv.includes('"\'@note, ""quoted"""'));
console.log('PASS: insurance CSV preserves formula-like text safely');