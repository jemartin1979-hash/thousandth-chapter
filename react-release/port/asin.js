// ASIN has no universal public check digit. This is a local format check,
// not proof that a particular Amazon/Audible edition exists or matches a book.
function validASIN(value) {
  return /^[a-z0-9]{10}$/i.test(String(value ?? "").trim());
}
function asinStatus(value,{focused=false}={}) {
  if(validASIN(value))return {valid:true,text:"Valid Format",accessibilityLabel:"Valid ASIN format"};
  if(String(value??"").trim()&&!focused)return {valid:false,text:"Invalid ASIN",accessibilityLabel:"Invalid ASIN"};
  return {valid:false,text:"",accessibilityLabel:""};
}
module.exports={validASIN,asinStatus};
