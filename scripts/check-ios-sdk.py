#!/usr/bin/env python3
"""Permanent release gate: update the minimum and pinned stable toolchain as Apple announces requirements."""
import os, re, subprocess, sys, plistlib
from pathlib import Path

minimum = os.environ.get('TTC_MIN_IOS_SDK', '27.0')
def version(value):
    assert re.fullmatch(r'\d+(?:\.\d+){0,2}', value), f'Invalid version: {value}'
    return tuple((list(map(int,value.split('.'))) + [0,0])[:3])
required = version(minimum)
assert required >= (27,0,0), 'The release SDK floor must not be below iOS 27'
xcode = subprocess.check_output(['xcodebuild','-version'],text=True)
m = re.search(r'^Xcode ([\d.]+)$',xcode,re.M)
assert m and version(m.group(1)) >= required, 'Xcode below required release version'
sdk = subprocess.check_output(['xcrun','--sdk','iphoneos','--show-sdk-version'],text=True).strip()
assert version(sdk) >= required, 'iOS SDK below required release version'
if len(sys.argv)>1:
    with Path(sys.argv[1]).open('rb') as f: info=plistlib.load(f)
    match=re.fullmatch(r'iphoneos([\d.]+)',str(info.get('DTSDKName','')))
    assert match and version(match.group(1))>=required, 'Archived binary used an obsolete SDK'
    assert int(info.get('DTXcode',0))>=required[0]*100+required[1]*10, 'Archived binary used an obsolete Xcode'
    assert version(info.get('MinimumOSVersion','0'))==(15,0,0), 'Unexpected change to minimum supported iOS'
    print('Verified archive: SDK',info['DTSDKName'],'Xcode',info['DTXcode'],'minimum iOS',info['MinimumOSVersion'])
else:
    print('Verified toolchain:',m.group(1),'iOS SDK',sdk,'required',minimum)
