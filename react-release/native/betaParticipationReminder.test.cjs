const assert=require("node:assert/strict"),fs=require("node:fs");
const {transformSync}=require("esbuild");
const React=require("react"),{act,create}=require("react-test-renderer");
global.IS_REACT_ACT_ENVIRONMENT=true;
const Theme=React.createContext(null);
const mockUI={Context:Theme,Label:({children,...props})=>React.createElement("Label",props,children),
 Button:({children,...props})=>React.createElement("Button",props,children)};
function Popup({children,actions,...props}){
 const theme=React.useContext(Theme);
 return React.createElement("Popup",{...props,theme},children,actions);
}
const src=transformSync(fs.readFileSync(require.resolve("./BetaParticipationReminder.jsx"),"utf8"),{loader:"jsx",format:"cjs"}).code;
const mod={exports:{}},mocks={"react":React,"./ui":mockUI,"./Popup":{Popup}};
new Function("require","module","exports",src)(name=>{assert(Object.hasOwn(mocks,name),"Unexpected dependency "+name);return mocks[name]},mod,mod.exports);
const {useBetaParticipationReminder,BetaParticipationReminder}=mod.exports;
const lavender={card:"#ffffff",ink:"#241b2e",action:"#d4c6df"},midnight={card:"#1b1b27",ink:"#ffffff",action:"#3f3e53"};
const base={beta:true,assigned:true,ready:true,themeReady:true,t:lavender};
let session;
function Session(props){
 const reminder=useBetaParticipationReminder(props);
 return React.createElement("Session",{pending:reminder.pending},reminder.visible?React.createElement(BetaParticipationReminder,{t:props.t,font:true,close:reminder.dismiss}):null);
}
const tree=props=>React.createElement(Session,props);
const mount=async props=>act(async()=>{session=create(tree(props))});
const update=async props=>act(async()=>session.update(tree(props)));
const unmount=async()=>act(async()=>session.unmount());
const popup=()=>session.root.findAllByType("Popup");
const pending=()=>session.root.findByType("Session").props.pending;
const text=()=>session.root.findAllByType("Label").map(n=>n.children.join("")).join(" ");
const app=fs.readFileSync(require.resolve("./App.jsx"),"utf8");
(async()=>{
 for(const assigned of [false,undefined,"true"]){
  await mount({...base,assigned});assert(!pending());assert.equal(popup().length,0);await unmount();
 }
 await mount(base);await update({...base,assigned:false});assert(!pending());assert.equal(popup().length,0);await unmount();
 await mount({...base,ready:false});assert(pending());assert.equal(popup().length,0);
 await update({...base,themeReady:false});assert(pending());assert.equal(popup().length,0);
 await update(base);assert.equal(popup().length,1);assert.equal(popup()[0].props.theme.t,lavender);
 assert.equal(popup()[0].props.title,"Earn Lifetime Premium");
 assert.match(text(),/December 31, 2026/);assert.match(text(),/Regularly using the app/);
 assert.match(text(),/meaningful feedback and reporting issues when encountered/);
 assert.match(text(),/Registration, approval or installation alone does not qualify/);
 assert.match(text(),/review of beta participation/);
 await update({...base,t:midnight});assert.equal(popup()[0].props.theme.t,midnight);
 const button=session.root.findByType("Button");assert.equal(button.props.testID,"beta-participation-dismiss");
 assert.equal(button.children.join(""),"I Understand");
 await act(async()=>button.props.onPress());assert(!pending());assert.equal(popup().length,0);
 // Same mounted app: background reconciliation, account readiness, theme changes
 // and warm resumes do not re-open a dismissed reminder.
 await update({...base,ready:false});await update({...base,t:midnight});assert.equal(popup().length,0);
 await unmount();await mount(base);assert(pending());assert.equal(popup().length,1);
 await act(async()=>popup()[0].props.close());assert(!pending());assert.equal(popup().length,0);
 await unmount();await mount({...base,beta:false});assert(!pending());assert.equal(popup().length,0);await unmount();
 // Root-level lifecycle and sequencing, not a Reader mount or AppState listener.
 assert.match(app,/const startupReady=!state\.loading&&!state\.error&&!state\.status;/);
 assert(app.includes("assigned:!!state.repo&&!!state.account&&!state.startupPending&&isBetaTester(state.plan)"));
 const planCode=transformSync(fs.readFileSync(require.resolve("./plans.js"),"utf8"),{format:"cjs"}).code;
 const plans={exports:{}};
 new Function("require","module","exports",planCode)(()=>({billingNames:{lifetime:"Lifetime Premium"}}),plans,plans.exports);
 const {isBetaTester,planName}=plans.exports;
 const tester={tier:"premium",plan:"lifetime",mobileLibrary:"premium",canChangeBooks:true,paidThroughMs:null,betaTester:true,membershipType:"betaTester"};
 assert(isBetaTester(tester));assert.equal(planName(tester),"Beta Tester");
 for(const patch of [{membershipType:undefined},{betaTester:false},{tier:"free"},{plan:"annual"},{plan:"monthly"},{canChangeBooks:false}])assert(!isBetaTester({...tester,...patch}));
 assert.equal(planName({...tester,membershipType:undefined,store:"ttc-beta"}),"Lifetime Premium");
 assert.match(app,/startupNoticePending=\{betaNotice\.pending\}/);
 assert.match(app,/!startupNoticePending&&route\.tabRoot/);
 assert.match(app,/startupPending \|\|\s+startupNoticePending \|\|/);
 assert.match(app,/<ChristmasGreeting ready=\{startupReady&&!betaNotice\.pending\}/);
 console.log("PASS themed cold-start beta reminder, fixed-action dismissal, no re-prompt on warm updates, new process reopens, review gate, and startup-popup sequencing");
})().catch(async e=>{console.error(e);process.exitCode=1;});
