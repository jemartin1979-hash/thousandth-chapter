import runpy, json, re, sys
from urllib.error import HTTPError
d=runpy.run_path('check-testflight-062.py')
get=d['get']
try:
 apps=get('/v1/apps',{'filter[bundleId]':d['BUNDLE'],'fields[apps]':'bundleId','limit':2})['data']
 app=[x['id'] for x in apps if x['attributes']['bundleId']==d['BUNDLE']]
 assert len(app)==1
 builds=get('/v1/builds',{'filter[app]':app[0],'filter[version]':'81','fields[builds]':'version','limit':20})['data']
 assert len(builds)==1
 bid=builds[0]['id']
 p=get('/v1/apps/'+app[0]+'/betaFeedbackCrashSubmissions',{'include':'build','fields[betaFeedbackCrashSubmissions]':'createdDate,deviceModel,osVersion,appUptimeInMilliseconds,build','fields[builds]':'version','limit':100})
 reports=[x for x in p['data'] if x.get('relationships',{}).get('build',{}).get('data',{}).get('id')==bid]
 print('Build 81 crash feedback reports:',len(reports),flush=True)
 for r in reports[:8]:
  a=r['attributes']; print('Device:',a.get('deviceModel'),'OS:',a.get('osVersion'),'Uptime ms:',a.get('appUptimeInMilliseconds'),flush=True)
  try:
   rel=get('/v1/betaFeedbackCrashSubmissions/'+r['id']+'/relationships/crashLog',{})['data']
   if not rel: continue
   log=get('/v1/betaCrashLogs/'+rel['id'],{'fields[betaCrashLogs]':'logText'})['data']['attributes']['logText']
   print('Crash classification and symbol excerpts (no personal data):',flush=True)
   for line in log.splitlines():
    if re.match(r'^(Exception Type:|Exception Codes:|Termination Reason:|Triggered by Thread:|Application Specific Information:|Thread [0-9]+ Crashed:)',line): print(line[:180])
    elif re.match(r'^\d+\s+\S+\s+0x[0-9a-fA-F]+\s+',line) and any(x in line for x in ('TTC','React','RCT','hermes','Expo','UIKit','Swift','WebKit','VisionCamera','fatal','abort','objc_exception')): print(line[:200])
   # Modern IPS JSON can use one line for the entire report. Extract only technical values.
   try:
    raw=log[log.index('{'):]; dec=json.JSONDecoder(); first,end=dec.raw_decode(raw); rest=raw[end:].strip(); j=dec.raw_decode(rest)[0] if rest else first
    print('Exception:',json.dumps(j.get('exception',{}))[:350]); print('Termination namespace:',j.get('termination',{}).get('namespace'),'code:',j.get('termination',{}).get('code'))
    for th in j.get('threads',[]):
     if th.get('triggered'):
      print('Faulting symbols:',[f.get('symbol','')[:100] for f in th.get('frames',[])[:20] if isinstance(f.get('symbol'),str)])
   except (ValueError,TypeError): pass
  except HTTPError as e: print('Crash log retrieval HTTP',e.code)
except HTTPError as e: print('Crash feedback API HTTP',e.code);sys.exit(1)
