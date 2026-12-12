"""One-time TTC 1.23 catalog setup. No review, activation or availability endpoints."""
from decimal import Decimal
import json
import os
from pathlib import Path
import re
import runpy
import sys
from urllib import error, request

ROOT = Path(__file__).resolve().parents[1]
check = runpy.run_path(str(ROOT/'scripts/check-store-catalog.py'))
PACKAGE = check['PACKAGE']
PLAY = check['PLAY']
PRODUCTS = check['EXPECTED']
GROUP = 'TTC Premium'
NAMES = {
    'ttc.premium.monthly': ('Monthly Premium','Unlimited books, cloud sync and sharing every month.'),
    'ttc.premium.annual': ('Annual Premium','Unlimited books, cloud sync and sharing for a year.'),
    'ttc.premium.lifetime': ('Lifetime Premium','Unlimited books, cloud sync and sharing for life.'),
}
APPLE_CREATES = {
    '/v1/subscriptionGroups':'subscriptionGroups', '/v1/subscriptions':'subscriptions',
    '/v2/inAppPurchases':'inAppPurchases', '/v1/subscriptionPrices':'subscriptionPrices',
    '/v1/inAppPurchasePriceSchedules':'inAppPurchasePriceSchedules',
    '/v1/subscriptionGroupLocalizations':'subscriptionGroupLocalizations',
    '/v1/subscriptionLocalizations':'subscriptionLocalizations',
    '/v1/inAppPurchaseLocalizations':'inAppPurchaseLocalizations',
}


def require(condition, message='Unexpected store response'):
    if not condition:
        raise ValueError(message)


def safe_error(provider, status, body):
    # Diagnostics are restricted to resource fields, error codes and known causes.
    details = []
    try:
        data = json.loads(body)
        errors = data.get('errors',[]) if provider == 'Apple' else [data['error']]
        for e in errors[:4]:
            for field in (e.get('code'), e.get('status'), e.get('source',{}).get('pointer'),
                          e.get('source',{}).get('parameter'), *[i.get('reason') for i in e.get('errors',[])]):
                if field and re.fullmatch(r'[\w./\[\]-]{1,90}', str(field)):
                    details.append(str(field))
            reason = (e.get('detail','') + ' ' + e.get('message','')).lower()
            for word in ('permission','forbidden','merchant','payments profile','agreement','contract','billing',
                         'region','price','currency','locale','description','already exists','invalid','not found',
                         'required','subscription group','base plan','purchase option','version','tax','language',
                         'start date','metadata','default price','not allowed','us price','group level'):
                if word in reason:
                    details.append(word)
    except (KeyError, TypeError, AttributeError, ValueError):
        pass
    return RuntimeError(f'{provider} HTTP {status} ' + ', '.join(details))


def ref(kind, identifier):
    return {'data':{'type':kind,'id':identifier}}


def apple_body(path, attributes, relationships):
    data = {'type':APPLE_CREATES[path],'relationships':relationships}
    if attributes:
        data['attributes'] = attributes
    return {'data':data}


def apple_write(api, path, body):
    if path in APPLE_CREATES:
        method = 'POST'
        expected = APPLE_CREATES[path]
        require(body['data']['type']==expected)
    else:
        # The only update supported is setting a missing billing period on
        # a matching subscription that has never been submitted for review.
        expected = 'subscriptions'
        method = 'PATCH'
        data = body['data']
        require(path == '/v1/subscriptions/'+check['label'](data['id']) and data['type']==expected)
        require(data['attributes'] in ({'subscriptionPeriod':'ONE_MONTH'}, {'subscriptionPeriod':'ONE_YEAR'}))
        require(set(data)=={'id','type','attributes'} and set(body)=={'data'})
    req = request.Request(api['BASE']+path, method=method, data=json.dumps(body).encode(),
                          headers={'Authorization':'Bearer '+api['token'](None),
                                   'Content-Type':'application/json','Accept':'application/json'})
    with request.build_opener(api['NoRedirect']()).open(req,timeout=35) as response:
        value = json.load(response)['data']
    require(value.get('type') == expected and value.get('id'))
    return value


def apple_price_request(item_id, point, recurring):
    if recurring:
        path = '/v1/subscriptionPrices'
        return path, apple_body(path, {}, {'subscription':ref('subscriptions',item_id),
            'territory':ref('territories','USA'),'subscriptionPricePoint':ref('subscriptionPricePoints',point)})
    path = '/v1/inAppPurchasePriceSchedules'
    local = '${ttc-lifetime-price}'
    body = apple_body(path, {}, {'inAppPurchase':ref('inAppPurchases',item_id),
        'baseTerritory':ref('territories','USA'),
        'manualPrices':{'data':[ref('inAppPurchasePrices',local)['data']]}})
    body['included'] = [{'type':'inAppPurchasePrices','id':local,'attributes':{},
        'relationships':{'inAppPurchaseV2':ref('inAppPurchases',item_id),
                         'inAppPurchasePricePoint':ref('inAppPurchasePricePoints',point)}}]
    return path, body


def apple_setup(api, post):
    get = api['get']
    def rows(path, kind, limit=200, **params):
        return api['complete_resources'](get(path, {**params,'limit':limit}),kind,limit)
    def add(path, attrs, relations):
        print('Apple create',path,attrs.get('productId',attrs.get('name','')))
        return post(path,apple_body(path,attrs,relations))

    def localize(parent, kind, relationship, item, title, description=None):
        path = parent+'/'+kind
        existing = [x for x in rows(path,kind) if x['attributes']['locale']=='en-US']
        attrs = {'locale':'en-US','name':title}
        if description:
            attrs['description']=description
        if not existing:
            add('/v1/'+kind,attrs,{relationship:ref(item['type'],item['id'])})
        require(any(all(x['attributes'].get(k)==v for k,v in attrs.items()) for x in rows(path,kind)),
                'Localization did not match')

    def read_price(item_id, parent, recurring):
        if recurring:
            relation = 'subscriptionPricePoint'
            path = parent+'/prices'
        else:
            relation = 'inAppPurchasePricePoint'
            try:
                schedule = get(parent+'/iapPriceSchedule',{'include':'baseTerritory'})['data']
            except error.HTTPError as exc:
                if exc.code == 404:
                    return None
                raise
            if not schedule:
                return None
            path = '/v1/inAppPurchasePriceSchedules/'+check['label'](schedule['id'])+'/manualPrices'
        result = get(path,{'filter[territory]':'USA','include':relation,'limit':200})
        prices = api['complete_resources'](result,'subscriptionPrices' if recurring else 'inAppPurchasePrices',200)
        if not prices:
            return None
        require(len(prices)==1,'Multiple existing US prices')
        point = prices[0]['relationships'][relation]['data']['id']
        value = next(x for x in result['included'] if x['type']==relation+'s' and x['id']==point)
        return Decimal(value['attributes']['customerPrice'])*100

    def set_price(item_id, parent, recurring, cents):
        previous = read_price(item_id,parent,recurring)
        if previous is None:
            kind = 'subscriptionPricePoints' if recurring else 'inAppPurchasePricePoints'
            candidates = rows(parent+'/pricePoints',kind,8000,**{'filter[territory]':'USA'})
            exact = [p['id'] for p in candidates if Decimal(p['attributes']['customerPrice'])*100==cents]
            require(len(exact)==1,'Expected exactly one matching Apple US price point')
            print('Apple set initial US price', cents, 'cents')
            post(*apple_price_request(item_id,exact[0],recurring))
        require(read_price(item_id,parent,recurring)==cents,'US price unavailable or did not match')
        print('Apple verified US price',cents,'cents')

    apps = rows('/v1/apps','apps',**{'filter[bundleId]':PACKAGE})
    require(len(apps)==1 and apps[0]['attributes']['bundleId']==PACKAGE)
    app_id = check['label'](apps[0]['id'])
    app = '/v1/apps/'+app_id
    if app_id.isdecimal(): print('Apple matching app',app_id)
    groups = rows(app+'/subscriptionGroups','subscriptionGroups')
    require(not groups or len(groups)==1 and groups[0]['attributes']['referenceName']==GROUP,
            'Unexpected existing subscription group')
    failures = []
    try:
        group = groups[0] if groups else add('/v1/subscriptionGroups',{'referenceName':GROUP},{'app':ref('apps',app_id)})
        group_id = check['label'](group['id'])
        base = '/v1/subscriptionGroups/'+group_id
    except Exception as exc:
        report('subscription group',exc)
        failures.append('group')
        group = None
    def attempt(stage, action):
        try:
            action()
            print('Apple verified', stage)
        except Exception as exc:
            report(stage,exc)
            failures.append(stage)
    if group:
        attempt('group localization',lambda: localize(base,'subscriptionGroupLocalizations','subscriptionGroup',group,GROUP))
    for sku,(period,_,cents) in PRODUCTS.items():
        title,desc = NAMES[sku]
        recurring = period!='NON_CONSUMABLE'
        if recurring and not group:
            continue
        kind = 'subscriptions' if recurring else 'inAppPurchases'
        path = base+'/subscriptions' if recurring else app+'/inAppPurchasesV2'
        attrs = {'productId':sku,'name':title}
        if not recurring:
            attrs['inAppPurchaseType']=period
        try:
            existing = [row for row in rows(path,kind) if row['attributes']['productId']==sku]
            if not existing:
                if recurring:
                    add('/v1/subscriptions',attrs,{'group':ref('subscriptionGroups',group_id)})
                else:
                    add('/v2/inAppPurchases',attrs,{'app':ref('apps',app_id)})
            matched = [row for row in rows(path,kind) if row['attributes']['productId']==sku]
            require(len(matched)==1,'Product read-back failed')
            item = matched[0]
            actual = item['attributes']
            require(actual['state'] in {'MISSING_METADATA','READY_TO_SUBMIT'} and
                    not actual.get('familySharable') and
                    all(actual.get(key)==value for key,value in attrs.items()) and
                    (not recurring or actual.get('subscriptionPeriod') in [None, period]),
                    'Product is not a matching unpublished draft')
            print('Apple verified draft',sku,actual['state'])
            item_id = check['label'](item['id'])
            parent = ('/v1/subscriptions/' if recurring else '/v2/inAppPurchases/')+item_id
        except Exception as exc:
            report(sku,exc)
            failures.append(sku)
            continue
        if recurring and not actual.get('subscriptionPeriod'):
            def set_period():
                post(parent,{'data':{'type':kind,'id':item_id,'attributes':{'subscriptionPeriod':period}}})
                verified = [x for x in rows(path,kind) if x['id']==item_id]
                require(len(verified)==1 and verified[0]['attributes'].get('subscriptionPeriod')==period)
            attempt(sku+' '+period,set_period)
        attempt(sku+' localization',lambda:localize(parent,
            'subscriptionLocalizations' if recurring else 'inAppPurchaseLocalizations',
            'subscription' if recurring else 'inAppPurchaseV2',item,title,desc))
        attempt(sku+' price',lambda:set_price(item_id,parent,recurring,cents))
    require(not failures,'Some Apple draft details need review')


def money(cents):
    return {'currencyCode':'USD','units':str(cents//100),'nanos':(cents%100)*10000000}


def play_body(sku):
    _,period,cents = PRODUCTS[sku]
    title,desc = NAMES[sku]
    body = {'packageName':PACKAGE,'productId':sku,
            'listings':[{'languageCode':'en-US','title':title,'description':desc}]}
    us = {'regionCode':'US','price':money(cents)}
    if period == 'BUY':
        # The buy option remains DRAFT until a separate activation. This script
        # does not have any activation or release operation.
        body['purchaseOptions'] = [{'purchaseOptionId':'lifetime',
            'buyOption':{'legacyCompatible':True,'multiQuantityEnabled':False},
            'regionalPricingAndAvailabilityConfigs':[{**us,'availability':'AVAILABLE'}]}]
    else:
        body['basePlans'] = [{'basePlanId':'monthly' if period=='P1M' else 'annual',
            'autoRenewingBasePlanType':{'billingPeriodDuration':period,'legacyCompatible':True},
            'regionalConfigs':[{**us,'newSubscriberAvailability':True}]}]
    return body


def play_result(response):
    if response.status_code not in (200,201):
        raise safe_error('Play',response.status_code,response.content)
    return response.json()


def play_lookup(session, sku):
    kind = 'oneTimeProducts' if PRODUCTS[sku][1]=='BUY' else 'subscriptions'
    result = session.get(PLAY+'/'+kind+'/'+sku, timeout=30, allow_redirects=False)
    if result.status_code == 404:
        problem = result.json().get('error',{})
        if problem.get('status')=='NOT_FOUND' or any(
                x.get('reason') in {'notFound','productNotFound','subscriptionNotFound'}
                for x in problem.get('errors',[])):
            return None
    data = play_result(result)
    require(data.get('packageName')==PACKAGE and data.get('productId')==sku,'Mismatched Play product')
    return data


def verify_play(item, sku):
    _,period,cents = PRODUCTS[sku]
    require(item and item.get('packageName')==PACKAGE and item.get('productId')==sku,'Play product read-back failed')
    plans = item['purchaseOptions' if period=='BUY' else 'basePlans']
    require(len(plans)==1 and plans[0].get('state')=='DRAFT','Expected a single unpublished Play draft')
    plan = plans[0]
    if period=='BUY':
        require('buyOption' in plan and not plan['buyOption'].get('multiQuantityEnabled'),'Expected a single purchase')
        regions = plan['regionalPricingAndAvailabilityConfigs']
    else:
        require(plan['autoRenewingBasePlanType']['billingPeriodDuration']==period,'Play plan duration mismatch')
        regions = plan['regionalConfigs']
    us = [r['price'] for r in regions if r['regionCode']=='US']
    require(len(us)==1 and us[0]['currencyCode']=='USD' and
            int(us[0].get('units',0))*1000000000 + int(us[0].get('nanos',0)) == cents*10000000,
            'Play US price mismatch')
    require(any(x['languageCode']=='en-US' and x['title']==NAMES[sku][0] for x in item['listings']),
            'Play localization mismatch')
    print('Play verified',sku,period,'DRAFT',cents,'US cents')


def play_setup(session):
    # US-only drafts use explicit USD prices with the compatible 2022/02
    # region set. No foreign-currency conversion, activation or track edits.
    failures = []
    for sku, (_,period,_) in PRODUCTS.items():
        try:
            params = {'regionsVersion.version':'2022/02'}
            if play_lookup(session,sku) is None:
                print('Play create draft',sku)
                if period=='BUY':
                    # This API has only an upsert operation. Call it solely for a
                    # freshly confirmed missing ID, with no activation operation.
                    params.update(allowMissing='true',updateMask='listings,purchaseOptions')
                    response = session.patch(PLAY+'/onetimeproducts/'+sku,params=params,
                        json=play_body(sku),timeout=40,allow_redirects=False)
                else:
                    params['productId']=sku
                    response = session.post(PLAY+'/subscriptions',params=params,
                        json=play_body(sku),timeout=40,allow_redirects=False)
                play_result(response)
            verify_play(play_lookup(session,sku),sku)
        except Exception as exc:
            report(sku,exc)
            failures.append(sku)
    require(not failures,'Some Play draft details need review')


def report(stage, exc):
    if isinstance(exc,error.HTTPError):
        exc = safe_error('Apple',exc.code,exc.read())
    if type(exc) in (RuntimeError, ValueError) and str(exc).startswith(('Play HTTP ','Apple HTTP ','Expected ','Some ',
            'Unexpected ','Mismatched ','Play product','Play plan','Play US','Play localization','Multiple ',
            'Localization ','Product ','US price ')):
        print('Incomplete',stage,str(exc)[:200])
    else:
        print('Incomplete',stage,type(exc).__name__)


def main(provider):
    require(PACKAGE=='com.thethousandthchapter.app' and set(NAMES)==set(PRODUCTS))
    require(os.environ.get('TTC_CREATE_UNPUBLISHED')=='v1.23.0-approved-us-drafts')
    if provider=='Apple':
        os.environ.update(RELEASE_VERSION='drafts',IOS_BUILD_NUMBER='drafts')
        api = runpy.run_path(str(ROOT/'scripts/check-testflight.py'))
        require(api['BUNDLE']==PACKAGE and api['BASE']=='https://api.appstoreconnect.apple.com')
        apple_setup(api,lambda path,body:apple_write(api,path,body))
    elif provider=='Play':
        api = runpy.run_path(str(ROOT/'scripts/upload-play-internal.py'))
        require(api['PACKAGE']==PACKAGE)
        with api['authorized_session']() as session:
            play_setup(session)
    else:
        raise ValueError('Unexpected provider')


if __name__=='__main__':
    try:
        main(sys.argv[1])
    except Exception as exc:
        report('draft setup',exc)
        sys.exit(1)
