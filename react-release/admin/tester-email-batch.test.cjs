"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),React=require("react"),renderer=require("react-test-renderer"),{transformSync}=require("esbuild");
global.IS_REACT_ACT_ENVIRONMENT=true;
const {act}=renderer;
function load(file,mocks={}){
 const code=transformSync(fs.readFileSync(path.join(__dirname,file),"utf8"),{loader:"jsx",format:"cjs"}).code,mod={exports:{}};
 new Function("require","module","exports",code)(key=>{assert(Object.hasOwn(mocks,key),"Unexpected import "+key);return mocks[key]},mod,mod.exports);return mod.exports;
}
const batch=load("testerEmailBatch.js"),{parseTesterEmails,knownTesterInvites,approveTesterEmailBatch}=batch;
assert.deepEqual(parseTesterEmails("One@example.org, ONE@EXAMPLE.ORG,\n two@example.org, bad"),{emails:["one@example.org","two@example.org"],invalid:["bad"],duplicates:1,tooMany:false});
assert(parseTesterEmails(Array.from({length:26},(_,i)=>i+"@example.org").join(",")).tooMany);
assert.equal(knownTesterInvites({entries:[{email:"PAST@example.org",status:"accepted"}],roster:[{email:"new@example.org",status:"approved"}]}).size,2);
let sent=[],reads=0,invalidates=0,capability=true,tree,locks=[],active=0,maxActive=0;
const result={entries:[{email:"past@example.org",status:"accepted"}],roster:[{email:"listed@example.org",status:"approved"}],requests:[]};
const read=async()=>{reads++;return {...result,testerInviteDeduplicationVersion:capability?1:undefined}};
const send=async(_owner,action,{email})=>{assert.equal(action,"approveTesterEmailOnce");active++;maxActive=Math.max(maxActive,active);sent.push(email);await Promise.resolve();active--;if(email==="unknown@example.org")return {status:"alreadyInvited",reason:"pending"};if(email==="failed@example.org")throw Error("unknown");return {status:"approved"}};
const owner={uid:"owner"},app={account:owner,t:{ink:"#222",negative:"#f00",line:"#ddd"},route:{},remember(){},scrollPositions:{current:{}},setAdminOperationBusy:v=>locks.push(v)};
const {LiveAdminSection}=load("../native/Admin.jsx",{
 "../admin/testerEmailBatch":batch,"../admin/CopyrightReview":{},"./CatalogSubmittedCovers":{},"../admin/transport":{},"../admin/ProviderControl":{},"../admin/MaintenanceControl":{},"./releaseChannel":{betaCandidate:true},"../port/readCache":{pageReads:{invalidate(){invalidates++}}},"./pageScroll":{pageScrollKey:()=>1,usePageScroll:()=>({props:{},reset(){}})},"../port/userError":{},
 react:React,"react-native":{View:"View",Pressable:"Pressable",ScrollView:"ScrollView",ActivityIndicator:"ActivityIndicator"},"./owner":{isBetaOwner:u=>u===owner},"./ui":{Label:"Label",Button:"Button",Field:"Field",row:{},fill:{},useApp:()=>app},"./Preferences":{"Rocker":"Rocker"},"./MembershipBadge":{},"./Popup":{Popup:({children,actions,title})=>React.createElement("Popup",{title},children,actions)},"./AdminMemberDetails":{},"./CatalogReviewCover":{useReviewCovers:()=>({})}
});
const type=async value=>act(async()=>tree.root.findByType("Field").props.set(value));
const btn=()=>tree.root.findAllByType("Button").find(x=>x.props.accessibilityLabel==="Review Tester Email Approvals");
const flatten=node=>node==null?"":typeof node==="string"?node:Array.isArray(node)?node.map(flatten).join(""):flatten(node.children);
const text=()=>flatten(tree.toJSON());
(async()=>{
 const stopped=await approveTesterEmailBatch(["a@example.org","b@example.org"],async()=>{throw Error("should not send")},{canContinue:()=>false});
 assert(stopped.every(x=>x.status==="notAttempted"));
 await assert.rejects(approveTesterEmailBatch(["a@example.org","a@example.org"],async()=>{}));
 await act(async()=>{tree=renderer.create(React.createElement(LiveAdminSection,{section:"Tester Approvals",send,read}))});
 await type("new@example.org, invalid");assert(btn().props.disabled);assert(text().includes("Invalid email addresses"));
 await type("listed@example.org, past@example.org");assert(btn().props.disabled);assert(text().includes("Previously Invited"));
 await type("new@example.org, NEW@example.org, listed@example.org, past@example.org, unknown@example.org, failed@example.org");
 assert(!btn().props.disabled);assert(text().includes("duplicate entry removed"));
 await act(async()=>btn().props.onPress());assert.equal(sent.length,0);
 assert.match(tree.root.findByType("Popup").props.title,/Approve 3 Tester Emails/);
 await act(async()=>tree.root.findAllByType("Button").find(x=>x.props.children==="Confirm").props.onPress());
 assert.deepEqual(sent,["new@example.org","unknown@example.org","failed@example.org"]);
 assert.equal(maxActive,1);assert.equal(reads,2);assert.equal(invalidates,1);
 assert.deepEqual(locks,[true,false]);assert(text().includes("1 Approved · 3 Skipped · 1 Unconfirmed"));assert(text().includes("Not confirmed"));
 // No write can be attempted against an old server that does not advertise
 // the new duplicate-safe action.
 await act(async()=>tree.unmount());capability=false;
 await act(async()=>{tree=renderer.create(React.createElement(LiveAdminSection,{section:"Tester Approvals",send,read}))});
 await type("new2@example.org");assert(btn().props.disabled);assert(text().includes("Safe invitation checks are unavailable"));
 assert.equal(sent.length,3);await act(async()=>tree.unmount());
 console.log("PASS comma/newline parsing, case-insensitive deduplication, input validation, confirmation before approval, known and server-discovered prior invitation skips, serial sends, partial failures, one refresh and old-server fail-closed");
})().catch(e=>{console.error(e);process.exitCode=1});
