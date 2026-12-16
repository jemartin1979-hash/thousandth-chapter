#!/usr/bin/env python3
"""Promote the already uploaded exact draft; never add testers or change another track."""
import importlib.util
from pathlib import Path
s=importlib.util.spec_from_file_location('stage',Path(__file__).with_name('stage-play-062.py'))
m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
with m.authorized_session() as session:
    edit=m.request(session,'POST',m.API,json={})['id'];base=f'{m.API}/{edit}'
    committed=False
    try:
        tracks=m.request(session,'GET',base+'/tracks').get('tracks',[])
        internal=next(t for t in tracks if t['track']=='internal')
        expected=sorted([('completed',(m.OLD_CODE,)),('draft',(m.NEW_CODE,))])
        if m.state(internal.get('releases',[]))!=expected:
            raise RuntimeError('Internal track no longer contains the validated legacy release and exact draft; stopped.')
        if any(m.NEW_CODE in r.get('versionCodes',[]) for t in tracks if t['track']!='internal' for r in t.get('releases',[])):
            raise RuntimeError('Candidate already appears on another track; stopped.')
        draft=next(r for r in internal['releases'] if r['status']=='draft')
        promoted={**draft,'name':'1.25.0','status':'completed'}
        m.request(session,'PUT',base+'/tracks/internal',json={'track':'internal','releases':[promoted]})
        m.request(session,'POST',base+':validate')
        if m.state(m.request(session,'GET',base+'/tracks/internal')['releases'])!=[('completed',(m.NEW_CODE,))]:
            raise RuntimeError('Promotion validation did not return exact build 125002.')
        m.request(session,'POST',base+':commit')
        committed=True
    finally:
        if not committed:m.request(session,'DELETE',base)
    edit=m.request(session,'POST',m.API,json={})['id'];base=f'{m.API}/{edit}'
    try:
        if m.state(m.request(session,'GET',base+'/tracks/internal')['releases'])!=[('completed',(m.NEW_CODE,))]:
            raise RuntimeError('Committed release not yet confirmed.')
        print('GOOGLE PLAY: existing internal track committed and verified at 1.25.0 build 125002. No new tester permissions.')
    finally:m.request(session,'DELETE',base)
