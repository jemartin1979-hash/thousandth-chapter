"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),React=require("react"),renderer=require("react-test-renderer"),{transformSync}=require("esbuild");
global.IS_REACT_ACT_ENVIRONMENT=true;
const {act}=renderer;
function load(file,mocks={}){
 const code=transformSync(fs.readFileSync(path.join(__dirname,file),"utf8"),{loader:"jsx",format:"cjs"}).code,mod={exports:{}};
 new Function("require","module","exports",code)(name=>{assert(Object.hasOwn(mocks,name),"Unexpected import "+name);return mocks[name]},mod,mod.exports);
 return mod.exports;
}
const dates=load("returnDueDate.js");
const {initialReturnDate,returnDateKey,returnMonthCells,shiftReturnDate}=dates;
const now=new Date(2026,11,19,23,0),key=returnDateKey;
for(const value of [undefined,null,"",0,"0","not a date","2026-02-29","2026-13-01","2026-11-31","0000-01-01",new Date(0)]){
 assert.equal(key(initialReturnDate(value,now)),"2026-12-19","Missing or invalid dates must open on the current local date, never at the epoch");
 assert.equal(initialReturnDate(value,now).getHours(),12);
}
assert.equal(key(initialReturnDate("2027-01-10",now)),"2027-01-10");
assert.equal(key(initialReturnDate("1969-12-31",now)),"1969-12-31","Do not rewrite a deliberately saved historical due date");
assert.equal(key(initialReturnDate("2024-02-29",now)),"2024-02-29");
assert.equal(key(shiftReturnDate(initialReturnDate("2024-01-31",now),1)),"2024-02-29");
assert.equal(key(shiftReturnDate(initialReturnDate("2024-02-29",now),12)),"2025-02-28");
assert.equal(key(shiftReturnDate(initialReturnDate("2026-12-31",now),1)),"2027-01-31");
assert.equal(key(shiftReturnDate(initialReturnDate("2027-01-01",now),-1)),"2026-12-01");
assert.equal(returnMonthCells(initialReturnDate("2024-02-03",now)).filter(Boolean).length,29);
assert.equal(returnMonthCells(initialReturnDate("2025-02-03",now)).filter(Boolean).length,28);
assert.equal(returnMonthCells(initialReturnDate("2026-12-03",now))[2].getDate(),1);
assert.equal(key(shiftReturnDate(initialReturnDate("9999-12-31",now),1)),"9999-12-31");

const {ReturnDueDateSelection,BookDateSelection}=load("ReturnDueDateSelection.jsx",{
 "react":React,"react-native":{View:"View",Pressable:"Pressable"},"./Popup":{Popup:"Popup"},
 "./ui":{Button:"Button",Label:"Label",useApp:()=>({t:{ink:"#333",green:"#78538e"}})},"./returnDueDate":dates
});
const books=fs.readFileSync(path.join(__dirname,"Books.jsx"),"utf8");
assert(books.includes('Platform.OS==="ios"?\n          <BookDateSelection'),"Every iOS Book Editor date uses the visible local calendar popup");
assert(books.includes('title={labels[date]}')&&books.includes('value={b[date]}'));
assert(books.includes('date==="returnDueDate"?initialReturnDate(b[date]):'),"Android return date uses the same safe initialization without changing its native picker");
assert(books.includes('apply={value=>{change(date,value);pick("");}}'));
(async()=>{
 let tree,saved=[],closed=0;
 const mount=async (value,extra={})=>act(async()=>{tree=renderer.create(React.createElement(extra.title?BookDateSelection:ReturnDueDateSelection,{value,now,apply:v=>saved.push(v),close:()=>closed++,...extra}))});
 const unmount=async()=>act(async()=>tree.unmount());
 const selected=()=>tree.root.findAllByType("Pressable").find(p=>p.props.accessibilityState?.selected);
 const click=async label=>act(async()=>tree.root.findAllByType("Button").find(b=>b.props.accessibilityLabel===label||b.props.children===label).props.onPress());
 const action=async label=>act(async()=>tree.root.findByType("Popup").props.actions.props.children.find(b=>b.props.children===label).props.onPress());
 await mount("");
 assert.equal(selected().props.testID,"return-due-day-2026-12-19");
 assert.equal(tree.root.findByType("Popup").props.title,"Return Due Date");
 assert.equal(saved.length,0);
 await click("Next month");assert.equal(selected().props.testID,"return-due-day-2027-01-19");
 await click("Next year");assert.equal(selected().props.testID,"return-due-day-2028-01-19");
 await click("Previous year");assert.equal(selected().props.testID,"return-due-day-2027-01-19");
 await act(async()=>tree.root.findByProps({testID:"return-due-day-2027-01-04"}).props.onPress());
 assert.equal(saved.length,0,"Browsing and selecting must not write or set the editor's date");
 await action("Done");assert.deepEqual(saved,["2027-01-04"]);await unmount();
 await mount("2027-01-04");
 assert.equal(selected().props.testID,"return-due-day-2027-01-04");
 await click("Previous month");await click("Today");
 assert.equal(selected().props.testID,"return-due-day-2026-12-19");
 await action("Cancel");assert.equal(closed,1);assert.deepEqual(saved,["2027-01-04"]);await unmount();
 await mount("2027-01-04");await act(async()=>tree.root.findByType("Popup").props.close());
 assert.equal(closed,2);assert.deepEqual(saved,["2027-01-04"]);await unmount();
 await mount("2025-03-07",{title:"Date Acquired",idPrefix:"acquired"});
 assert.equal(tree.root.findByType("Popup").props.title,"Date Acquired");
 assert.equal(selected().props.testID,"acquired-day-2025-03-07");
 await click("Previous month");await action("Cancel");assert.deepEqual(saved,["2027-01-04"]);await unmount();
 await mount("",{title:"Date Acquired",idPrefix:"acquired"});
 assert.equal(selected().props.testID,"acquired-day-2026-12-19");
 await act(async()=>tree.root.findByProps({testID:"acquired-day-2026-12-01"}).props.onPress());
 await action("Done");assert.deepEqual(saved,["2027-01-04","2026-12-01"]);await unmount();
 console.log("PASS iOS Book Editor date popups: acquired and Return Due Date, blank/invalid local today, month/year/day navigation, existing dates, leap/year boundaries, confirm/cancel, Android native path retained");
})().catch(e=>{console.error(e);process.exitCode=1});
