'use strict';
// Production-only release gate. No identity or Firestore records are written here.
// Register only the same signed SDK beforeCreate hook proven in isolated QA.
const {execFileSync}=require('node:child_process');
const P='thousandth-chapter-dev', N='409262482559', R='us-central1', F='beforeBetaAuthAccountCreated';
const legacy='https://'+R+'-'+P+'.cloudfunctions.net/'+F;
function check(ok,msg){if(!ok)throw Error(msg)}
function gc(args){return execFileSync('gcloud',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()}
function live(){check(process.env.GITHUB_REPOSITORY==='jemartin1979-hash/thousandth-chapter'&&process.env.GITHUB_REF==='refs/heads/backend-release'&&process.env.GITHUB_EVENT_NAME==='push','Only authorized backend release push');check(process.env.GCLOUD_PROJECT===P&&process.env.GOOGLE_CLOUD_PROJECT===P,'Wrong explicit project');check(gc(['projects','describe',P,'--format=value(projectNumber)'])===N,'Wrong project number')}
async function req(method,url,body){
 const token=gc(['auth','print-access-token']);
 const r=await fetch(url,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','x-goog-user-project':P},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
 check(r.ok,'Cloud configuration request rejected HTTP '+r.status);
 return r.json();
}
const url='https://identitytoolkit.googleapis.com/admin/v2/projects/'+P+'/config';
async function cfg(){const c=await req('GET',url);check(c.name==='projects/'+P+'/config'||c.name==='projects/'+N+'/config','Wrong config');return c}
function hooks(c){const h=c.blockingFunctions?.triggers||{};check(Object.keys(h).every(k=>k==='beforeCreate'),'Existing non-creation hook; cannot change it');return h}
function fn(name){return JSON.parse(gc(['functions','describe',name,'--gen2','--region='+R,'--project='+P,'--format=json']))}
function uriFor(f){check(f.name==='projects/'+P+'/locations/'+R+'/functions/'+F&&f.state==='ACTIVE','Expected active candidate hook');check(f.labels?.['ttc-phase2-release']==='099','Unexpected existing function label');const uri=f.serviceConfig?.uri;const u=new URL(uri);check(u.protocol==='https:'&&u.hostname.endsWith('.run.app')&&u.pathname==='/'&&!u.search&&!u.hash,'Unexpected Gen2 URL');return uri}
async function preflight(){
 const c=await cfg();check(c.signIn?.email?.enabled===true&&!c.client?.permissions?.disabledUserSignup,'Password registration unavailable; stop before deployment');
 for(const name of ['google.com','apple.com']){const provider=await req('GET','https://identitytoolkit.googleapis.com/admin/v2/projects/'+P+'/defaultSupportedIdpConfigs/'+name);check(provider.enabled===true,'Existing '+name+' provider is not enabled')}
 const h=hooks(c);
 if(h.beforeCreate){const f=fn(F);check([uriFor(f),legacy].includes(h.beforeCreate.functionUri),'Unknown beforeCreate hook');}
 const permissions=['firebaseauth.configs.get','firebaseauth.configs.update','cloudfunctions.functions.get','cloudfunctions.functions.create','cloudfunctions.functions.update','datastore.entities.get','datastore.entities.list','datastore.entities.create','datastore.entities.update','datastore.entities.delete'];
 const grant=await req('POST','https://cloudresourcemanager.googleapis.com/v1/projects/'+P+':testIamPermissions',{permissions});
 const missing=permissions.filter(x=>!grant.permissions?.includes(x));check(missing.length===0,'Missing live release permissions: '+missing.join(','));
 const b=fn('betaAdministration');check(b.state==='ACTIVE'&&b.serviceConfig?.serviceAccountEmail?.endsWith('.gserviceaccount.com'),'Existing runtime identity unavailable');
 console.log('Live auth configuration, creation-only hook safety, and required IAM verified; no live changes.');
}
async function register(){
 const f=fn(F),uri=uriFor(f),c=await cfg(),h=hooks(c);
 if(h.beforeCreate)check([legacy,uri].includes(h.beforeCreate.functionUri),'Unknown existing creation hook');
 const r=await fetch(uri,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:{}}),signal:AbortSignal.timeout(15000)});
 check([400,401,403].includes(r.status),'Unsigned hook request not rejected; refusing activation');
 if(h.beforeCreate?.functionUri!==uri){
   await req('PATCH',url+'?updateMask=blockingFunctions.triggers',{blockingFunctions:{triggers:{beforeCreate:{functionUri:uri}}}});
 }
 const v=await cfg();check(hooks(v).beforeCreate?.functionUri===uri,'Exact Gen2 hook registration not confirmed');
 console.log('Live creation-only hook verified at exact Gen2 URI; unsigned requests rejected. Existing sign-in and provider configs unchanged.');
}
async function main(){live();if(process.argv[2]==='preflight')await preflight();else if(process.argv[2]==='register')await register();else throw Error('Specify preflight or register')}
main().catch(e=>{console.error('Live hook release blocked:',/^Missing live release permissions: |^Cloud configuration request rejected HTTP |^Live |^Only authorized |^Wrong |^Expected |^Unexpected |^Unknown |^Existing |^Password registration |^Unsigned |^Exact Gen2 |^Specify /.test(e.message)?e.message:'Cloud command failed; inspect guarded steps.');process.exitCode=1});
