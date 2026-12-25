import importlib.util
from pathlib import Path
spec=importlib.util.spec_from_file_location('R',Path(__file__).with_name('release-build117.py'))
R=importlib.util.module_from_spec(spec);spec.loader.exec_module(R)
R.SOURCE.ensure(R.SOURCE.command('gcloud','projects','describe',R.SOURCE.PROJECT,'--format=value(projectNumber)').strip()==b'409262482559','Wrong project')
R.live('ttcCatalogLookup')
old=R.unpack(R.download('ttcCatalogLookup'))
s=old['community-catalog.js'].decode()
# Print only reviewed route and require anchors, not configuration, book data, tokens or uploads.
for line in s.splitlines():
 if 'require(' in line and ('community-cover' in line or 'catalog' in line or 'provider-policy' in line): print(repr(line)[:250])
start=s.find('async function lookup(request)')
assert start>=0
end=s.find('async function access(',start)
assert end>start and end-start<6500
print(s[start:end])
print('READ ONLY: no live source or Firestore updates attempted.')
