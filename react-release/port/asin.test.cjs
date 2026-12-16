const assert=require("node:assert/strict");
const {validASIN,asinStatus}=require("./asin");
for(const code of ["B012345678","b012345678","1234567890","0ABC123XYZ"," B012345678 "]) {
 assert.equal(validASIN(code),true,code);
 assert.deepEqual(asinStatus(code),{valid:true,text:"Valid Format",accessibilityLabel:"Valid ASIN format"});
 assert.equal(asinStatus(code,{focused:true}).valid,true);
}
for(const code of ["B01234567","B0123456789","B0123-5678","B0123 5678","https://example.invalid","Ｂ012345678","B01234567!"]) {
 assert.equal(validASIN(code),false,code);
 assert.equal(asinStatus(code).text,"Invalid ASIN");
 assert.equal(asinStatus(code,{focused:true}).text,"");
}
for(const code of ["","  ",null,undefined]) {
 assert.equal(validASIN(code),false);
 assert.equal(asinStatus(code).text,"");
}
console.log("PASS ASIN local format check, blank/partial/invalid/valid states; no false edition-verification claim");
