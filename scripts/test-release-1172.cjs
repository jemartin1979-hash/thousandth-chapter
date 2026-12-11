const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('app.js','utf8'),native=fs.readFileSync('native/android/MainActivity.java','utf8');
const part=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)+1));
const ctx=vm.createContext({Math,Number});vm.runInContext(part('function androidVisibleGeometry(','function androidLayoutGeometry('),ctx);
const visible=ctx.androidVisibleGeometry;
assert.equal(visible(800,{height:800,offsetTop:0},{keyboard:true,height:440}).height,440);
assert.equal(visible(440,{height:440,offsetTop:0},{keyboard:true,height:440}).height,440);
assert.equal(visible(800,{height:440,offsetTop:0},null).height,440);
assert.equal(visible(800,{height:800,offsetTop:0},{keyboard:false,height:440}).height,800);
assert.equal(visible(800,{height:400,offsetTop:40},{keyboard:true,height:440}).height,400);
assert.match(native,/SOFT_INPUT_ADJUST_RESIZE/);assert.match(native,/getRootWindowInsets/);assert.match(native,/Math.min\(visible/);
const tips=[],container={querySelector:()=>null,insertBefore:tip=>tips.push(tip)},flag=vm.createContext({document:{createElement:()=>({})},isIOSNative:()=>true,iosInstalledBuild:23,iosTestFlightDistribution:false,updatePolicy:{beta:true}});
vm.runInContext(part('function addTestFlightFeedbackTip(','function feedbackPanel('),flag);
flag.addTestFlightFeedbackTip(container);assert.equal(tips.length,0);
flag.iosTestFlightDistribution=true;flag.addTestFlightFeedbackTip(container);assert.equal(tips.length,1);assert.match(tips[0].textContent,/Share Beta Feedback/);
flag.isIOSNative=()=>false;flag.addTestFlightFeedbackTip(container);assert.equal(tips.length,1);
assert.match(fs.readFileSync('.github/workflows/ios-testflight.yml','utf8'),/runs-on:.*avrea-macos-27-8-vcpu.*\|\| 'xcode-27'/);
assert.match(fs.readFileSync('.github/workflows/native-candidate-check.yml','utf8'),/runs-on:.*avrea-macos-27-8-vcpu.*\|\| 'xcode-27'/);
assert.match(fs.readFileSync('scripts/sign-ios-testflight.sh','utf8'),/python3 scripts\/check-ios-sdk.py/);
console.log('PASS: Android keyboard viewport without double subtraction, TestFlight-only instructions and SDK gate');


/* A mandatory update must not interrupt the gap between rapid ISBN scans. */
{
 const nodes=new Map();let opened=0,scheduled=0;
 const gate={open:false,querySelector(sel){if(!nodes.has(sel))nodes.set(sel,{});return nodes.get(sel)},showModal(){this.open=true;opened++}};
 const c=vm.createContext({rapidActive:true,modal:{open:false},cloudBusy:false,requiredUpdate:{platform:'ios',label:'Update ready',action:async()=>{}},requiredGateTimer:0,clearTimeout(){},setTimeout(){scheduled++;return scheduled},document:{activeElement:null,getElementById:id=>id==='requiredUpdateGate'?gate:null}});
 vm.runInContext(part('function renderRequiredUpdate(','async function refreshWebUpdate('),c);
 c.renderRequiredUpdate();assert.equal(opened,0);assert.equal(scheduled,1,'Defer even when the scan dialog is closed');
 c.rapidActive=false;c.cloudBusy=true;c.renderRequiredUpdate();assert.equal(opened,0);
 c.cloudBusy=false;c.modal.open=true;c.renderRequiredUpdate();assert.equal(opened,0);
 c.modal.open=false;c.renderRequiredUpdate();assert.equal(opened,1,'Present update only after the session and saving are complete');
 console.log('PASS: mandatory update deferral throughout a rapid scan session');
}
