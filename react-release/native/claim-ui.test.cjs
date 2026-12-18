"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const React=require("react");
const renderer=require("react-test-renderer");
const {transformSync}=require("esbuild");
global.IS_REACT_ACT_ENVIRONMENT=true;
const {act}=renderer;
function load(filename,mocks){
 const code=transformSync(fs.readFileSync(path.join(__dirname,filename),"utf8"),{loader:filename.endsWith(".jsx")?"jsx":"js",format:"cjs",jsx:"transform",target:"es2022"}).code;
 const mod={exports:{}};
 new Function("require","module","exports",code)(name=>{assert(Object.hasOwn(mocks,name),"unexpected import "+name);return mocks[name]},mod,mod.exports);
 return mod.exports;
}
const ui={Label:"Label",Card:"Card",Field:"Field",Button:"Button",fill:{},useApp:()=>({t:{ink:"black"}})};
const enrollment=load("Enrollment.jsx",{"react":React,"./ui":ui});
const {ClaimAccount}=load("ClaimAccount.jsx",{"react":React,"react-native":{View:"View",ScrollView:"ScrollView",ActivityIndicator:"ActivityIndicator"},"./ui":ui,"./KeyboardAwareScroll":{KeyboardAwareScroll:"ScrollView"},"./Enrollment":enrollment,"./claimSession":load("claimSession.js",{})});
const A={uid:"a",email:"a@example.invalid",emailVerified:true}, B={uid:"b",email:"b@example.invalid",emailVerified:true};
async function main(){
 let tree,observer,current=null,resetCalls=[],openCalls=0,claimStatus="accepted",pending;
 const service={
  observe(fn){observer=fn;fn(current);return()=>{observer=null}},
  currentUser:()=>current,registration:async()=>"closed",
  recover:async email=>{resetCalls.push(email)}, refresh:async u=>u,
  claim:async()=>pending?pending.promise:claimStatus,
  openApp:()=>openCalls++,
  signOut:async()=>{current=null;observer(null)}
 };
 const setUser=u=>{current=u;observer(u)};
 await act(async()=>{tree=renderer.create(React.createElement(ClaimAccount,{service}))});
 function button(label){return tree.root.findAllByType("Button").find(n=>n.props.children===label)}
 function has(text){return JSON.stringify(tree.toJSON()).includes(text)}
 const press=async label=>{const node=button(label);assert(node,"missing button "+label);assert(!node.props.disabled,"disabled "+label);await act(async()=>{node.props.onPress()})};
 const field=async(value)=>{await act(async()=>tree.root.findByType("Field").props.set(value))};
 assert(has("Registration is closed"));
 await press("Forgot Password?");
 assert(!tree.root.findAllByType("Field").some(n=>n.props.secureTextEntry));
 await field(" A@Example.Invalid ");
 await press("Request Password Reset");
 assert.deepEqual(resetCalls,["a@example.invalid"]);
 assert(has("If this email has an account"));assert(button("Sign In To Claim"));
 await act(async()=>setUser(A));
 claimStatus="unavailable";await press("Claim Approved Account");
 assert(has("Unable To Confirm Approval"));assert(!button("Continue To App"));
 claimStatus="accepted";await press("Claim Approved Account");
 assert(has("Account Claimed"));await press("Continue To App");assert.equal(openCalls,1);
 await press("Use A Different Email");assert(!has("Account Claimed"));assert(button("Sign In To Claim"));
 await act(async()=>setUser(A));
 let resolve;pending={promise:new Promise(r=>resolve=r)};
 await press("Claim Approved Account");
 await act(async()=>setUser(B));
 await act(async()=>resolve("accepted"));
 assert(has("b@example.invalid"));assert(!has("Account Claimed"));assert(!button("Continue To App"));
 await act(async()=>tree.unmount());
 current=null;pending=null;let createCalls=0,verifyCalls=0;
 service.registration=async()=>"invite";
 service.create=async(email,password)=>{
  assert.equal(email,"new@example.invalid");assert.equal(password,"test-pass");
  createCalls++;const u={uid:"new",email,emailVerified:false};
  current=u;return u; // Auth observer may run after the email result.
 };
 service.verify=async()=>{verifyCalls++;if(verifyCalls===1)throw Error("fixture mail outage")};
 await act(async()=>{tree=renderer.create(React.createElement(ClaimAccount,{service}))});
 for(const [label,value] of [["Approved Email Address","new@example.invalid"],["New Password","test-pass"],["Confirm Password","test-pass"]]){
  await act(async()=>tree.root.findAllByType("Field").find(e=>e.props.title===label).props.set(value));
 }
 const allowedCreate=service.create;
 service.create=async()=>{throw Object.assign(Error("private backend detail"),{code:"auth/blocking-function-error-response"})};
 await press("Create Account");
 assert(has("Account creation is restricted during the beta"));assert(!has("private backend detail"));assert.equal(verifyCalls,0);
 service.create=allowedCreate;
 await press("Create Account");
 assert.equal(createCalls,1);assert.equal(verifyCalls,1);
 await act(async()=>observer(current));
 assert(has("Account created. Use Resend Verification Email"));
 await press("Resend Verification Email");assert.equal(createCalls,1);assert.equal(verifyCalls,2);
 assert(has("Verification email requested."));
 await act(async()=>tree.unmount());
 console.log("PASS: beta claim UI reset in closed registration, generic response, grant unavailable, continue to app, switch account and stale claim result");
}
main().catch(e=>{console.error(e);process.exitCode=1});
