import importlib.util
from pathlib import Path
spec=importlib.util.spec_from_file_location('review',Path(__file__).with_name('release-shared-read-catalog-126.py'))
M=importlib.util.module_from_spec(spec);spec.loader.exec_module(M)
M.S.ensure(M.S.command('gcloud','projects','describe',M.S.PROJECT,'--format=value(projectNumber)').strip()==b'409262482559','Wrong project')
M.live(M.NAME)
old=M.R.unpack(M.R.download(M.NAME))
s=old['shared-changes.js'].decode()
assert len(s)<10000
print('SHARED PROJECTION SOURCE START')
print(s)
print('SHARED PROJECTION SOURCE END')
idx=old['index.js'].decode()
start=idx.find("const indexBookMatch=")
end=idx.find("exports.trackLibraryAlertPreferences=",start)
assert start>=0 and end>start and end-start<5000
print('BOOK EVENT SOURCE START')
print(idx[start:end])
print('BOOK EVENT SOURCE END')
print('READ ONLY: no live changes.')
