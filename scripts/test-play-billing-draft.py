from pathlib import Path
import runpy
import unittest

d = runpy.run_path(str(Path(__file__).with_name('play-billing-draft.py')))
live = {'status':'completed','versionCodes':['122121']}
draft = {'name':'1.23.0 billing setup (draft only)','status':'draft','versionCodes':['123000']}


class Play:
    def __init__(self, scenario='ok'):
        self.scenario = scenario
        self.calls = []
        self.added = False

    def request(self, method, url, **kw):
        assert not kw['allow_redirects']
        self.calls.append((method,url))
        result = {}
        if url==d['API']:
            result = {'id':'edit'}
        elif url.endswith('/tracks'):
            releases = [live]
            if self.scenario=='unfinished':
                releases.append({'status':'draft','versionCodes':['122122']})
            if self.added:
                if self.scenario=='lost': releases.clear()
                releases.append({**draft,'status':'completed' if self.scenario=='rolled-out' else 'draft'})
            result = {'tracks':[{'track':'internal','releases':releases}]}
        elif url.endswith('/bundles') and self.scenario=='duplicate':
            result = {'bundles':[{'versionCode':123000}]}
        elif 'uploadType=media' in url:
            result = {'versionCode':123001 if self.scenario=='mismatch' else 123000}
        elif method=='PUT':
            assert url.endswith('/tracks/internal')
            assert kw['json']=={'track':'internal','releases':[live,draft]}
            self.added = True
        elif url.endswith(':commit'):
            assert kw['params']=={'changesInReviewBehavior':'ERROR_IF_IN_REVIEW'}
        return type('Response',(),{'ok':True,'content':True,'json':lambda _:result})()


class TestDraft(unittest.TestCase):
    def test_draft_only(self):
        p = Play()
        d['setup'](p,__file__)
        self.assertEqual(sum(u.endswith(':commit') for _,u in p.calls),1)
        self.assertEqual([m for m,u in p.calls][-3:],['POST','GET','DELETE'])

    def test_refuse_changes(self):
        for case in ('lost','rolled-out','unfinished','mismatch','duplicate'):
            with self.subTest(case=case):
                p = Play(case)
                with self.assertRaises(RuntimeError):
                    d['setup'](p,__file__)
                self.assertFalse(any(u.endswith(':commit') for _,u in p.calls))
                self.assertEqual(p.calls[-1][0],'DELETE')


if __name__=='__main__':
    unittest.main()
