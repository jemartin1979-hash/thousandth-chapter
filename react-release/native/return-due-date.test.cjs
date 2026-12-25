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
const {initialReturnDate,returnDateKey,returnMonthCells,shiftReturnDate,calendarBounds,calendarDateAllowed,clampCalendarDate}=dates;
const now=new Date(2026,11,19,23,0),key=returnDateKey;
for(const value of [undefined,null,"",0,"0","not a date","2026-02-29","2026-13-01","2026-11-31","0000-01-01",new Date(0)]){
 assert.equal(key(initialReturnDate(value,now)),"2026-12-19");
 assert.equal(initialReturnDate(value,now).getHours(),12);
}
assert.equal(key(initialReturnDate("2027-01-10",now)),"2027-01-10");
assert.equal(key(initialReturnDate("1969-12-31",now)),"1969-12-31");
assert.equal(key(initialReturnDate("2024-02-29",now)),"2024-02-29");
assert.equal(key(shiftReturnDate(initialReturnDate("2024-01-31",now),1)),"2024-02-29");
assert.equal(key(shiftReturnDate(initialReturnDate("2024-02-29",now),12)),"2025-02-28");
assert.equal(key(shiftReturnDate(initialReturnDate("2026-12-31",now),1)),"2027-01-31");
assert.equal(key(shiftReturnDate(initialReturnDate("2027-01-01",now),-1)),"2026-12-01");
assert.equal(returnMonthCells(initialReturnDate("2024-02-03",now)).filter(Boolean).length,29);
assert.equal(returnMonthCells(initialReturnDate("2025-02-03",now)).filter(Boolean).length,28);
assert.equal(key(shiftReturnDate(initialReturnDate("9999-12-31",now),1)),"9999-12-31");
const bounds=calendarBounds(new Date(2026,11,19,23,59), "2027-01-05");
assert(calendarDateAllowed(initialReturnDate("2026-12-19"),bounds),"Minimum day must stay valid even late at night");
assert.equal(key(clampCalendarDate(initialReturnDate("2026-10-01"),bounds)),"2026-12-19");
assert.equal(key(clampCalendarDate(initialReturnDate("2027-02-01"),bounds)),"2027-01-05");
assert(!calendarDateAllowed(initialReturnDate("2027-01-06"),bounds));

let dismissed=0;
function MockPopup(props){return React.createElement("Popup",props,props.header,props.children,props.actions)}
const platform={OS:"ios"};
const {DateSelection,DateField}=load("DateSelection.jsx",{
 react:React,"react-native":{View:"View",Pressable:"Pressable",Keyboard:{dismiss:()=>dismissed++},Platform:platform},
 "./Popup":{Popup:MockPopup},"./ui":{Button:"Button",Label:"Label",useApp:()=>({t:{ink:"#333",green:"#78538e",border:"#aaa",paper:"#fff",accentInk:"#514071",action:"#514071",actionInk:"#fff"}})},"./returnDueDate":dates
});
const read=file=>fs.readFileSync(path.join(__dirname,file),"utf8");
// Prevent divergent native/web date picker reintroductions in consumer or admin UI.
function audit(dir){
 for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
  const p=path.join(dir,entry.name);
  if(entry.isDirectory())audit(p);
  else if(/\.(jsx|js)$/.test(entry.name)){
   const s=fs.readFileSync(p,"utf8");
   assert(!/from\s*["']@react-native-community\/datetimepicker|type\s*=\s*["']date["']/.test(s),"Use the shared DateSelection instead: "+p);
  }
 }
}
for(const folder of ["native","port","admin"]){
 const dir=path.join(__dirname,"..",folder);if(fs.existsSync(dir))audit(dir);
}
assert(!read("DateSelection.jsx").includes("@react-native-community/datetimepicker"));
assert(!read("Books.jsx").includes("Platform.OS===\"ios\"?\n          <BookDateSelection"));
for(const file of ["Books.jsx","History.jsx","Connected.jsx","LibraryMemories.jsx","PublicationEditor.jsx","Collection.jsx","../port/ReadingLog.jsx"]){
 assert(/DateSelection|DateField/.test(read(file)),file);
 assert(!/from ["']@react-native-community\/datetimepicker/.test(read(file)),file);
}
for(const file of ["Contributor.jsx","HealthSections.jsx"])assert(read(file).includes("<Publication"),file);
assert(!read("PublicationEditor.jsx").includes("Choose From Calendar"));
assert(!read("PublicationEditor.jsx").includes('title="Full Publication Date"\n              placeholder='));
(async()=>{
 let tree,saved=[],closed=0;
 const make=(value,extra={})=>React.createElement(DateSelection,{value,now,title:"Return Due Date",idPrefix:"return-due",apply:v=>saved.push(v),close:()=>closed++,...extra});
 const mount=async(value,extra={})=>act(async()=>{tree=renderer.create(make(value,extra))});
 const unmount=async()=>act(async()=>tree.unmount());
 const selected=()=>tree.root.findAllByType("Pressable").find(p=>p.props.testID?.includes("-day-")&&p.props.accessibilityState?.selected);
 const click=async label=>act(async()=>{
  const node=tree.root.findAllByType("Pressable").find(b=>b.props.accessibilityLabel===label)||tree.root.findAllByType("Button").find(b=>b.props.accessibilityLabel===label);
  assert(node,label);assert(!node.props.disabled,label+" disabled");node.props.onPress();
 });
 const choose=async id=>act(async()=>tree.root.findAllByType("Pressable").find(n=>n.props.testID===id).props.onPress());
 const action=async label=>act(async()=>tree.root.findByType("Popup").props.actions.props.children.find(b=>b.props.children===label).props.onPress());
 for(const os of ["ios","android","web"]){
  platform.OS=os;
  await mount("");
  assert.equal(selected().props.testID,"return-due-day-2026-12-19");
  assert.equal(tree.root.findByType("Popup").props.calendar,true);
  assert.equal(tree.root.findByType("Popup").props.title,"Return Due Date");
  assert.equal(tree.root.findAllByType("Pressable").filter(p=>p.props.testID?.includes("-day-")).length,31);
  await click("Next month");assert.equal(selected().props.testID,"return-due-day-2027-01-19");
  await click("Choose year");await choose("return-due-year-2024");await choose("return-due-month-2");await choose("return-due-day-2024-02-29");
  const count=saved.length;await action("OK");assert.equal(saved.length,count+1);assert.equal(saved.at(-1),"2024-02-29");
  await unmount();
 }
 await mount("2026-12-19",{minimumDate:"2026-12-19",maximumDate:"2027-01-05"});
 assert.equal(tree.root.findAllByType("Pressable").find(n=>n.props.testID==="return-due-day-2026-12-18").props.disabled,true);
 await click("Next month");assert.equal(selected().props.testID,"return-due-day-2027-01-05");
 assert.equal(tree.root.findAllByType("Pressable").find(n=>n.props.accessibilityLabel==="Next month").props.disabled,true);
 await action("Cancel");assert.equal(closed,1);await unmount();
 await mount("2027-01-04",{maximumDate:"2026-12-19"});
 assert.equal(selected().props.testID,"return-due-day-2026-12-19");
 await unmount();
 // Existing Modal is reused when a date is opened inside an editing sheet.
 const fallback=React.createElement(MockPopup,{title:"Edit Memory"});
 await mount("2026-12-10",{active:false,fallback});
 const same=tree.root.findByType("Popup");
 await act(async()=>tree.update(make("2026-12-10",{active:true,fallback,title:"Memory Date"})));
 assert.equal(tree.root.findByType("Popup"),same);
 await choose("return-due-day-2026-12-11");
 await act(async()=>tree.update(make("2026-12-10",{active:false,fallback})));
 assert.equal(tree.root.findByType("Popup"),same);
 await act(async()=>tree.update(make("2026-12-10",{active:true,fallback})));
 assert.equal(selected().props.testID,"return-due-day-2026-12-10","reopening after cancel starts from saved date");
 await unmount();
 // Tappable date field is not a text input; keyboard dismisses on all OSes.
 await act(async()=>{tree=renderer.create(React.createElement(DateField,{title:"Full Publication Date",value:"2024-02-29",idPrefix:"publication",apply:v=>saved.push(v)}))});
 assert.equal(tree.root.findAllByType("TextInput").length,0);
 await click("Full Publication Date");assert.equal(dismissed,1);
 assert.equal(selected().props.testID,"publication-day-2024-02-29");
 await action("OK");assert.equal(saved.at(-1),"2024-02-29");
 assert.equal(tree.root.findAllByType("Popup").length,0);
 await unmount();
 console.log("PASS universal date popup: all platforms, leap dates, month/year jump, actual tappable field, constraints, confirm/cancel and existing popup reuse");
})().catch(e=>{console.error(e);process.exitCode=1});
