"""Exercise the inventory script without signing or making requests."""
import contextlib
from io import StringIO
import os
from pathlib import Path
import runpy
import unittest

ROOT = Path(__file__).resolve().parents[1]
check = runpy.run_path(str(ROOT/'scripts/check-store-catalog.py'))
os.environ.update(RELEASE_VERSION='fixture', IOS_BUILD_NUMBER='fixture')
complete = runpy.run_path(str(ROOT/'scripts/check-testflight.py'))['complete_resources']
package = check['PACKAGE']
monthly, annual, lifetime = check['EXPECTED']


def response(kind, **attributes):
    return {'data':[{'id':'1', 'type':kind, 'attributes':attributes}], 'links':{}}


class Session:
    def __init__(self, payload):
        self.payload = payload
        self.paths = []

    def get(self, url, **params):
        assert params['allow_redirects'] is False
        assert url in [check['PLAY']+'/'+key for key in ('subscriptions','oneTimeProducts')]
        self.paths.append(url)
        name = url.split('/')[-1]
        value = self.payload.get(name,{})
        data = {name:value} if isinstance(value,list) else value
        return type('Response', (), {'status_code':200, 'json':lambda _:data})()


class Catalog(unittest.TestCase):
    def test_apple(self):
        responses = {
            '/v1/apps':response('apps',bundleId=package),
            '/v1/apps/1/subscriptionGroups':response('subscriptionGroups'),
            '/v1/subscriptionGroups/1/subscriptions':response('subscriptions',productId=monthly,
                subscriptionPeriod='ONE_MONTH',state='READY_TO_SUBMIT'),
            '/v1/subscriptions/1/prices': {
                'data': [{'id':'p','type':'subscriptionPrices','relationships':{
                    'subscriptionPricePoint':{'data':{'id':'tier'}}}}],
                'links':{}, 'included':[{'type':'subscriptionPricePoints','id':'tier',
                                         'attributes':{'customerPrice':'3.99'}}]},
            '/v2/inAppPurchases/1/iapPriceSchedule':{'data':{'id':'schedule'}},
            '/v1/inAppPurchasePriceSchedules/schedule/manualPrices': {
                'data':[{'id':'ip','type':'inAppPurchasePrices','relationships':{
                    'inAppPurchasePricePoint':{'data':{'id':'one-off'}}}}],
                'links':{}, 'included':[{'type':'inAppPurchasePricePoints','id':'one-off',
                                         'attributes':{'customerPrice':'99.99'}}]},
            '/v1/apps/1/inAppPurchasesV2':response('inAppPurchases', productId=lifetime,
                inAppPurchaseType='NON_CONSUMABLE',state='MISSING_METADATA'),
        }
        with contextlib.redirect_stdout(StringIO()) as report:
            records = check['apple_inventory'](lambda path,params:responses[path], complete)
            check['inventory']('Apple',records)
        self.assertEqual(report.getvalue().count('ID and type match'),2)
        self.assertIn('Apple missing '+annual,report.getvalue())
        self.assertIn('3.99 USD',report.getvalue())
        self.assertIn('99.99 USD',report.getvalue())
        responses['/v1/subscriptions/1/prices']['links']['next']='unread'
        with self.assertRaises(ValueError):
            check['apple_inventory'](lambda path,params:responses[path], complete)
        responses['/v1/subscriptions/1/prices']['links'].clear()
        responses['/v1/apps']['links']['next']='unexpected'
        with self.assertRaises(ValueError):
            check['apple_inventory'](lambda path,params:responses[path], complete)

    def test_incomplete_apple_drafts_and_denied_reads(self):
        def denied(path, params):
            raise check['HTTPError']('',403,'',None,None)
        with self.assertRaises(check['HTTPError']):
            check['apple_us_price'](denied,complete,'/v2/inAppPurchases/1',False)
        def empty(path, params):
            self.assertEqual(params['filter[territory]'],'USA')
            return {'data':[], 'links':{}}
        self.assertIsNone(check['apple_us_price'](empty,complete,'/v1/subscriptions/1',True))
        with contextlib.redirect_stdout(StringIO()) as report:
            check['inventory']('Apple',[
                (monthly,[('UNSET','MISSING_METADATA',None,'one','subscription')]),
                (lifetime,[('NON_CONSUMABLE','MISSING_METADATA',None,'one-time','purchase')])])
        self.assertIn('billing period missing',report.getvalue())
        self.assertIn('US price missing',report.getvalue())
        self.assertNotIn('ID and type match',report.getvalue())

    def test_play(self):
        fixture = Session({
            'subscriptions':[{'packageName':package,'productId':annual,'basePlans':[{
                'state':'ACTIVE','autoRenewingBasePlanType':{'billingPeriodDuration':'P1Y','gracePeriodDuration':'P5D'},
                'regionalConfigs':[{'regionCode':'US','newSubscriberAvailability':True,
                                    'price':{'currencyCode':'USD','units':'39','nanos':990000000}}]}]}],
            'oneTimeProducts':[{'packageName':package,'productId':lifetime,'purchaseOptions':[{
                'state':'DRAFT','buyOption':{},'regionalPricingAndAvailabilityConfigs':[
                    {'regionCode':'US','availability':'AVAILABLE','price':{'currencyCode':'USD','units':'100'}}]}]}],
        })
        with contextlib.redirect_stdout(StringIO()) as report:
            check['inventory']('Play',check['play_inventory'](fixture))
        self.assertEqual(len(fixture.paths),2)
        self.assertIn('39.99 USD',report.getvalue())
        self.assertIn('grace P5D verified',report.getvalue())
        self.assertIn('US price mismatch',report.getvalue())
        self.assertIn('Play missing '+monthly,report.getvalue())
        self.assertEqual(report.getvalue().count('inactive draft'), 1)

    def test_draft_coverage_is_separate_from_activation(self):
        fixture = Session({
            'subscriptions':[{'packageName':package, 'productId':monthly, 'basePlans':[{
                'basePlanId':'monthly', 'state':'DRAFT',
                'autoRenewingBasePlanType':{'billingPeriodDuration':'P1M','gracePeriodDuration':'P5D'},
                'regionalConfigs':[{'regionCode':'CA','newSubscriberAvailability':False},
                    {'regionCode':'US','newSubscriberAvailability':True,
                     'price':{'currencyCode':'USD','units':'3','nanos':990000000}}]}]}],
            'oneTimeProducts':[{'packageName':package, 'productId':lifetime, 'purchaseOptions':[{
                'purchaseOptionId':'lifetime', 'state':'DRAFT', 'buyOption':{'multiQuantityEnabled':False},
                'regionalPricingAndAvailabilityConfigs':[{'regionCode':'CA','availability':'NO_LONGER_AVAILABLE'},
                    {'regionCode':'US','availability':'AVAILABLE',
                     'price':{'currencyCode':'USD','units':'99','nanos':990000000}}]}]}],
        })
        with contextlib.redirect_stdout(StringIO()) as report:
            check['inventory']('Play',check['play_inventory'](fixture))
        output = report.getvalue()
        self.assertEqual(output.count('US configured | regions configured 1 | inactive draft'), 2)
        self.assertIn('base plan monthly', output)
        self.assertIn('grace P5D verified', output)
        self.assertIn('purchase option lifetime (single quantity)', output)
        self.assertNotIn('US enabled', output)

    def test_incomplete_or_unexpected_is_not_empty(self):
        for payload in [{'nextPageToken':'more'},{'error':{}},{'subscriptions':[{'packageName':'other'}]}]:
            with self.assertRaises(ValueError):
                check['play_inventory'](Session({'subscriptions':payload}))
        self.assertEqual(check['play_inventory'](Session({})),[])

    def test_no_content_checks_every_product_without_guessing(self):
        class NoContent:
            def __init__(self, status):
                self.status = status
                self.lookups = []

            def get(self, url, **kwargs):
                self_test.assertIs(kwargs['allow_redirects'], False)
                if url.endswith(('/subscriptions','/oneTimeProducts')):
                    return type('Empty', (), {'status_code':204})()
                self.lookups.append(url)
                return type('Result', (), {'status_code':self.status,
                            'json':lambda _: {'error':{'status':'NOT_FOUND'}}})()

        self_test = self
        with contextlib.redirect_stdout(StringIO()):
            session = NoContent(404)
            self.assertEqual(check['play_inventory'](session),[])
            self.assertEqual(session.lookups,[check['PLAY']+'/'+kind+'/'+sku for kind,sku in [
                ('subscriptions',monthly),('subscriptions',annual),('oneTimeProducts',lifetime)]])
            for status in (204,403,500):
                with self.assertRaises(check['HTTPError']):
                    check['play_inventory'](NoContent(status))

    def test_native_and_backend_product_names_agree(self):
        for path in ('native/android/TTCBilling.java','native/storekit/Sources/TTCStoreKit/Catalog.swift','functions-billing/stores.js'):
            for product in check['EXPECTED']:
                self.assertIn(product, (ROOT/path).read_text())


if __name__ == '__main__':
    unittest.main()
