"use strict";
const assert=require("node:assert/strict");
const {extractScreenshot,combineFields,screenshotPatch,canonISBN}=require("./screenshotFields");
const {withCover}=require("../port/camera/draft");
const detail="Product Details\nISBN-13\n9781250825001\nPublisher\nSquare Fish\nPublication Date\n09/22/2026\nSeries\nBlood and Tea\nPage Count\n464 pages\nAge Range\n14 - 18 years\nEditorial Reviews";
const expected={isbn:["9781250825001"],publisher:["Square Fish"],published:["2026-09-22"],series:["Blood and Tea"],pages:["464"]};
assert.deepEqual(extractScreenshot(detail),expected);
// Realistic OCR of decorative product-detail icons, without webpage artwork.
assert.deepEqual(extractScreenshot("Product Details\nTI, ISBN-13 9781250825001\nPublisher Square Fish\n[5] Publication Date 09/22/2026\n@ Series Blood and Tea\n[#) Page Count 464 pages\n& Age Range 14 - 18 years"),expected);
assert.deepEqual(extractScreenshot("Some people enjoy Series books.\nThis publisher says Publisher Unknown\n$$ Advertisement"),{});

const boxes=[
 ["ISBN-13",.1,.2,.3,.23],["9781250825001",.55,.2,.9,.23],
 ["Publisher",.1,.25,.3,.28],["Square Fish",.55,.25,.9,.28],
 ["Publication Date",.1,.3,.4,.33],["09/22/2026",.55,.3,.9,.33],
 ["Series",.1,.35,.3,.38],["Blood and Tea",.55,.35,.9,.38],
 ["Page Count",.1,.4,.3,.43],["464 pages",.55,.4,.9,.43]
].map(([text,left,top,right,bottom])=>({text,left,top,right,bottom}));
assert.deepEqual(extractScreenshot(boxes.reverse()),expected,"label/value in two columns grouped by screen position");
assert.deepEqual(extractScreenshot([...boxes,{text:"bar",left:.01,top:.2,right:.07,bottom:.23}]),expected,"standalone valid ISBN is not lost when decorative OCR joins its visual row");
const header=extractScreenshot("A Steeping of Blood\nby Hafsah Faizal\nFormat: Trade paperback\nDescription: Do not copy this text.\nReview: Do not copy this either.");
assert.deepEqual(header,{title:["A Steeping of Blood"],author:["Hafsah Faizal"],format:["Paperback"]});
const both=combineFields(expected,header);
assert.deepEqual(screenshotPatch(both,{isbn:true,publisher:true,pages:true,title:true},{isbn:"1250825008"}),{isbn:"9781250825001",noISBN:false,publisher:"Square Fish",pages:464,title:"A Steeping of Blood"});
assert.equal(canonISBN("9781250825002"),"");
assert.deepEqual(extractScreenshot("ISBN: 9781250825002\nPage Count: -1\nPublication Date: 02/30/2026\nPublisher https://example.com"),{});
assert.deepEqual(screenshotPatch(both,{publisher:false,title:true},{publisher:"Keep existing"}),{title:"A Steeping of Blood"});
assert.throws(()=>screenshotPatch(both,{title:true},{isbn:"9780374389420"}),/different ISBN/);
assert.throws(()=>screenshotPatch(combineFields(expected,{isbn:["9780374389420"]}),{title:true},{}),/different ISBN/);
assert.deepEqual(screenshotPatch(combineFields(expected,{pages:["435"]}),{pages:true,publisher:true},{}),{publisher:"Square Fish"});
const original={id:"copy",cover:"prior",catalogCoverFrame:{},catalogCoverApproved:true,openLibraryCoverApprovedUrl:"prior"};
const changed=withCover(original,"file:///personal-photo.jpg");
assert.equal(changed.cover,"file:///personal-photo.jpg");assert(!changed.catalogCoverApproved&&!changed.openLibraryCoverApprovedUrl&&!changed.catalogCoverFrame);
assert.equal(original.catalogCoverApproved,true,"never mutate saved book before explicit Save");
const {toRows,browserOCRAvailable}=require("./screenshotBrowserOCR");
assert.equal(browserOCRAvailable(),false,"browser engine never initializes at native import or on server");
assert.deepEqual(toRows({blocks:[{paragraphs:[{lines:[{text:"ISBN-13",bbox:{x0:10,y0:20,x1:40,y1:25}}]}]}]},100,100),[{text:"ISBN-13",left:.1,top:.2,right:.4,bottom:.25}]);
console.log("PASS screenshot facts, two-column OCR, editions, invalid data, user selection and personal cover draft");
