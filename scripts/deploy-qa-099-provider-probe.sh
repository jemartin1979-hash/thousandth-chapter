#!/usr/bin/env bash
# Temporary test page: QA only; no test identities, no production data, no credentials collected.
set -euo pipefail
P=thousandth-chapter
N=117940933133
R=us-central1
NAME=ttcQa099ProviderProbe
[[ "${GCLOUD_PROJECT:-}" == "$P" && "${GOOGLE_CLOUD_PROJECT:-}" == "$P" ]]
[[ "$(gcloud projects describe "$P" --format='value(projectNumber)')" = "$N" ]]
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
export TTC_PROBE_STAGE="$stage"
python3 - <<'PY'
import os,pathlib,json,subprocess,urllib.request
p='thousandth-chapter'
token=subprocess.check_output(['gcloud','auth','print-access-token'], text=True).strip()
headers={'Authorization':'Bearer '+token,'x-goog-user-project':p}
def get(path):
    with urllib.request.urlopen(urllib.request.Request('https://identitytoolkit.googleapis.com/admin/v2/projects/'+p+path,headers=headers),timeout=20) as r:return json.load(r)
c=get('/config')
assert c['name'] in ['projects/'+p+'/config','projects/117940933133/config']
assert c.get('blockingFunctions',{}).get('triggers',{}).get('beforeCreate',{}).get('functionUri','').endswith('.run.app')
assert not c.get('blockingFunctions',{}).get('triggers',{}).get('beforeSignIn')
assert get('/defaultSupportedIdpConfigs/google.com').get('enabled') is True
key=c.get('client',{}).get('apiKey');assert isinstance(key,str) and len(key)>20
root=pathlib.Path(os.environ['TTC_PROBE_STAGE'])
html=pathlib.Path('scripts/qa-099-provider-probe.html').read_text()
assert html.count('__TTC_QA_CLIENT_CONFIG__')==1
html=html.replace('__TTC_QA_CLIENT_CONFIG__',json.dumps({'apiKey':key,'authDomain':p+'.firebaseapp.com','projectId':p}))
(root/'index.html').write_text(html)
(root/'package.json').write_text(json.dumps({'name':'ttc-qa-provider-probe','private':True,'main':'index.js','engines':{'node':'22'},'dependencies':{'@google-cloud/functions-framework':'^3.4.0'}}))
(root/'index.js').write_text("'use strict';\nconst fs=require('node:fs'),path=require('node:path');\nconst page=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');\nexports.ttcQa099ProviderProbe=(req,res)=>{if(process.env.GCLOUD_PROJECT!=='thousandth-chapter')return res.status(403).send('QA only');if(req.method!=='GET'||req.path!=='/')return res.status(404).end();res.set('Cache-Control','no-store').set('X-Content-Type-Options','nosniff').type('html').send(page);};\n")
PY
existing=$(gcloud functions list --v2 --regions="$R" --project="$P" --format=json | jq '[.[]|select(.name|endswith("/ttcQa099ProviderProbe"))]')
jq -e 'length==0 or (length==1 and .[0].labels["ttc-qa-release"]=="099-providers")' <<<"$existing" >/dev/null
if ! jq -e 'length==1 and .[0].state=="ACTIVE" and .[0].serviceConfig.serviceAccountEmail=="ttc-qa-099-runtime@thousandth-chapter.iam.gserviceaccount.com"' <<<"$existing" >/dev/null; then
  gcloud functions deploy "$NAME" --gen2 --project="$P" --region="$R" --runtime=nodejs22 --source="$stage" --entry-point="$NAME" --trigger-http --allow-unauthenticated --service-account=ttc-qa-099-runtime@thousandth-chapter.iam.gserviceaccount.com --build-service-account=projects/thousandth-chapter/serviceAccounts/ttc-qa-099-build@thousandth-chapter.iam.gserviceaccount.com --max-instances=1 --timeout=20s --set-env-vars=GCLOUD_PROJECT=thousandth-chapter --update-labels=ttc-qa-release=099-providers --quiet
fi
python3 - <<'PY'
import json,subprocess,urllib.request,urllib.parse
p='thousandth-chapter'
fn=json.loads(subprocess.check_output(['gcloud','functions','describe','ttcQa099ProviderProbe','--gen2','--region=us-central1','--project='+p,'--format=json'],text=True))
assert fn['state']=='ACTIVE' and fn['labels']['ttc-qa-release']=='099-providers'
assert fn['serviceConfig']['serviceAccountEmail']=='ttc-qa-099-runtime@'+p+'.iam.gserviceaccount.com'
uri=fn['serviceConfig']['uri'];u=urllib.parse.urlparse(uri)
assert u.scheme=='https' and u.hostname.endswith('.run.app') and u.hostname.startswith('ttcqa099providerprobe-') and not u.query and not u.fragment
with urllib.request.urlopen(uri,timeout=20) as r: assert b'TTC Build 099' in r.read()
token=subprocess.check_output(['gcloud','auth','print-access-token'],text=True).strip()
headers={'Authorization':'Bearer '+token,'Content-Type':'application/json','x-goog-user-project':p}
url='https://identitytoolkit.googleapis.com/admin/v2/projects/'+p+'/config'
def get():
    with urllib.request.urlopen(urllib.request.Request(url,headers=headers),timeout=20) as r:return json.load(r)
c=get();assert c['name'] in ['projects/'+p+'/config','projects/117940933133/config']
domains=c.get('authorizedDomains',[]);assert isinstance(domains,list)
if u.hostname not in domains:
    payload=json.dumps({'authorizedDomains':domains+[u.hostname]}).encode()
    req=urllib.request.Request(url+'?updateMask=authorizedDomains',data=payload,headers=headers,method='PATCH')
    with urllib.request.urlopen(req,timeout=20) as r:assert r.status==200
assert u.hostname in get().get('authorizedDomains',[])
print('TEMPORARY QA PROVIDER TEST PAGE:',uri)
print('Only this new QA origin was authorized. Real Google/Apple provider tests require a consented user interaction, and have NOT yet passed.')
PY
