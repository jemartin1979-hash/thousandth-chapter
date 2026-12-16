const assert=require("node:assert/strict"),{pillStyle,pillText}=require("./actionStyle");
const t={action:"#d8cce6",actionInk:"#36274c",secondary:"#eee",ink:"#36274c",negative:"#a12236"};
for(const tone of [undefined,"soft","save","danger","mutedDanger","plain"]){
 const s=pillStyle(t,{tone});assert.equal(s.minHeight,26);assert.equal(s.borderRadius,13);assert.equal(pillText(t,tone).fontSize,13);assert.equal(s.paddingHorizontal,8);
}
assert.equal(pillStyle(t).backgroundColor,t.action);
assert.equal(pillStyle(t,{tone:"soft"}).backgroundColor,t.action);
assert.equal(pillStyle(t,{tone:"save"}).backgroundColor,"#246b48");
assert.equal(pillStyle(t,{tone:"danger"}).backgroundColor,"#a62a39");
assert.equal(pillStyle(t,{selected:true}).borderWidth,pillStyle(t).borderWidth);
assert.equal(pillStyle(t).borderColor,"transparent");
assert.equal(pillStyle(t,{selected:true}).borderColor,t.actionInk);
assert.equal(pillText(t).lineHeight,16);
assert.equal(pillText(t).includeFontPadding,false);
assert.equal(pillStyle(t,{icon:true}).minHeight,pillStyle(t).minHeight);
assert(pillStyle(t,{disabled:true}).opacity<1);
console.log("Shared Log Reading action style PASS");
