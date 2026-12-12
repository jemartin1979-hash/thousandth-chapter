"""Simulate the two store catalogs. No credentials, signing or network requests."""
from copy import deepcopy
from pathlib import Path
from urllib.error import HTTPError
import runpy
import unittest

draft = runpy.run_path(str(Path(__file__).with_name('create-store-drafts.py')))
package = draft['PACKAGE']
products = draft['PRODUCTS']
monthly,annual,lifetime = products
base = draft['PLAY']


class Play:
    def __init__(self):
        self.items = {}
        self.writes = []

    def get(self,url,**kwargs):
        assert kwargs['allow_redirects'] is False
        item = self.items.get(url.split('/')[-1])
        return type('Result',(),{'status_code':200 if item else 404,
                    'json':lambda _:item or {'error':{'status':'NOT_FOUND'}}})()

    def post(self,url,**kwargs):
        assert kwargs['allow_redirects'] is False
        assert url==base+'/subscriptions'
        assert kwargs['params']['productId']==kwargs['json']['productId']
        return self.create(kwargs,'basePlans')

    def patch(self,url,**kwargs):
        assert url==base+'/onetimeproducts/'+lifetime and kwargs['params']['allowMissing']=='true'
        return self.create(kwargs,'purchaseOptions')

    def create(self,kwargs,field):
        data = deepcopy(kwargs['json'])
        assert kwargs['allow_redirects'] is False and kwargs['params']['regionsVersion.version']=='2022/02'
        assert data['productId'] not in self.items and 'state' not in data[field][0]
        data[field][0]['state']='DRAFT'
        self.items[data['productId']]=data
        self.writes.append(data['productId'])
        return type('Result',(),{'status_code':200,'json':lambda _:data})()


class Apple:
    def __init__(self):
        self.resources = {'/v1/apps':[{'id':'1','type':'apps','attributes':{'bundleId':package}}]}
        self.prices = {}
        self.writes = []

    def get(self,path,params):
        if path.endswith('/iapPriceSchedule'):
            if '/v1/inAppPurchasePriceSchedules/77/manualPrices' not in self.prices:
                raise HTTPError('',404,'',None,None)
            return {'data':{'id':'77'}}
        if path.endswith('/pricePoints'):
            assert params['filter[territory]']=='USA'
            return {'data':[{'id':str(cost),'attributes':{'customerPrice':str(cost/100)}}
                            for _,_,cost in products.values()]}
        if path in self.prices:
            name,point = self.prices[path]
            return {'data':[{'relationships':{name:{'data':{'id':point}}}}],
                    'included':[{'type':name+'s','id':point,'attributes':{'customerPrice':str(int(point)/100)}}]}
        return {'data':self.resources.get(path,[])}

    def post(self,path,body):
        if path.startswith('/v1/subscriptions/'):
            entry = body['data']
            assert path=='/v1/subscriptions/'+entry['id']
            assert list(entry['attributes'])==['subscriptionPeriod']
            row = next(row for value in self.resources.values() for row in value if row['id']==entry['id'])
            assert row['type']=='subscriptions' and row['attributes']['state']=='MISSING_METADATA'
            assert not row['attributes'].get('subscriptionPeriod')
            row['attributes'].update(entry['attributes'])
            self.writes.append((path,body))
            return row
        assert path in draft['APPLE_CREATES'] and 'Submission' not in path and 'Availability' not in path
        self.writes.append((path,body))
        item = deepcopy(body['data'])
        item['id'] = str(100+len(self.writes))
        refs = item['relationships']
        parent = lambda name: refs[name]['data']['id']
        if path=='/v1/subscriptionPrices':
            self.prices['/v1/subscriptions/'+parent('subscription')+'/prices']=(
                'subscriptionPricePoint',parent('subscriptionPricePoint'))
            return item
        if path=='/v1/inAppPurchasePriceSchedules':
            self.prices['/v1/inAppPurchasePriceSchedules/77/manualPrices']=('inAppPurchasePricePoint',
                body['included'][0]['relationships']['inAppPurchasePricePoint']['data']['id'])
            return item
        key = next(iter(refs))
        prefix = {'app':'/v1/apps/', 'group':'/v1/subscriptionGroups/','subscriptionGroup':'/v1/subscriptionGroups/',
                  'subscription':'/v1/subscriptions/','inAppPurchaseV2':'/v2/inAppPurchases/'}[key]
        url = prefix + parent(key) + '/' + item['type'] + ('V2' if path=='/v2/inAppPurchases' else '')
        item['attributes']['state']='MISSING_METADATA'
        self.resources.setdefault(url,[]).append(item)
        return item

    def setup(self):
        draft['apple_setup']({'get':self.get,'complete_resources':lambda result,kind,limit:result['data']},self.post)


class Drafts(unittest.TestCase):
    def test_apple_drafts_only_and_repeat_is_read_only(self):
        api = Apple()
        api.setup()
        self.assertEqual(len(api.writes),13)
        api.setup()
        self.assertEqual(len(api.writes),13)
        self.assertEqual([v['data']['attributes']['productId'] for k,v in api.writes if k in
                          ('/v1/subscriptions','/v2/inAppPurchases')],[monthly,annual,lifetime])
        self.assertEqual(sorted(t[1] for t in api.prices.values()),['399','3999','9999'])

    def test_play_drafts_only_and_repeat_is_read_only(self):
        session = Play()
        draft['play_setup'](session)
        draft['play_setup'](session)
        self.assertEqual(session.writes,[monthly,annual,lifetime])
        self.assertEqual([products[k][2] for k in session.writes],[399,3999,9999])
        session.items[monthly]['basePlans'][0]['state']='ACTIVE'
        with self.assertRaises(ValueError):
            draft['play_setup'](session)
        self.assertEqual(len(session.writes),3)

    def test_grace_only_on_monthly_and_annual_with_readback(self):
        session = Play()
        draft['play_setup'](session)
        self.assertNotIn('gracePeriodDuration',str(session.items[lifetime]))
        for sku in (monthly,annual):
            item = session.items[sku]
            plan = item['basePlans'][0]['autoRenewingBasePlanType']
            self.assertEqual(plan['gracePeriodDuration'],'P5D')
            plan['gracePeriodDuration'] = 'P7D'
            with self.assertRaisesRegex(ValueError,'grace duration mismatch'):
                draft['verify_play'](item,sku)
            del plan['gracePeriodDuration']
            with self.assertRaisesRegex(ValueError,'grace duration mismatch'):
                draft['verify_play'](item,sku)

    def test_log_redaction(self):
        issue=draft['safe_error']('Apple',403,b'{"errors":[{"code":"FORBIDDEN","detail":"private-value"}]}')
        self.assertNotIn('private-value',str(issue))
        self.assertIn('FORBIDDEN',str(issue))


if __name__=='__main__':
    unittest.main()
