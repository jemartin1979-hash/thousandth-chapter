"""Read-only inventory for TTC. No edits, transactions, testers or order data."""
from decimal import Decimal
import os
from pathlib import Path
import re
import runpy
import sys
from urllib.error import HTTPError

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = 'com.thethousandthchapter.app'
PLAY = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/' + PACKAGE
EXPECTED = {
    'ttc.premium.monthly': ('ONE_MONTH', 'P1M', 399),
    'ttc.premium.annual': ('ONE_YEAR', 'P1Y', 3999),
    'ttc.premium.lifetime': ('NON_CONSUMABLE', 'BUY', 9999),
}


def label(value):
    if not isinstance(value, str) or not re.fullmatch(r'[a-zA-Z0-9_.-]{1,160}', value):
        raise ValueError('Invalid product attribute')
    return value


def inventory(provider, records):
    print(f'{provider} catalog returned {len(records)} products')
    seen = set()
    for product, options in records:
        product = label(product)
        if product in seen:
            raise ValueError('Ambiguous product')
        seen.add(product)
        if not options:
            print(f'{provider} product {product} has no purchase options')
        for kind, state, cents, group, available in options:
            expected = EXPECTED.get(product)
            correct_type = expected and kind == expected[0 if provider == 'Apple' else 1]
            match = ('unmapped ID' if not expected else 'billing period missing' if kind == 'UNSET'
                     else 'type mismatch' if not correct_type
                     else 'US price missing' if cents is None
                     else 'US price mismatch' if cents is not None and cents != expected[2] else 'ID and type match')
            price = 'unset' if cents is None else f'{cents / 100:.2f} USD'
            print(f'{provider} product {product} | {label(kind)} | {label(state)} | '
                  f'{match} | US price {price} | {available} | {group}')
    for product in sorted(EXPECTED.keys() - seen):
        print(f'{provider} missing {product}')


def apple_us_price(get, complete, parent, recurring):
    """Read the initial US price of a draft, without selecting among competing schedules."""
    if recurring:
        relation = 'subscriptionPricePoint'
        path = parent + '/prices'
    else:
        relation = 'inAppPurchasePricePoint'
        try:
            schedule = get(parent + '/iapPriceSchedule', {'include': 'baseTerritory'})['data']
        except HTTPError as exc:
            if exc.code == 404:
                return None
            raise
        if schedule is None:
            return None
        path = '/v1/inAppPurchasePriceSchedules/' + label(schedule['id']) + '/manualPrices'
    result = get(path, {'filter[territory]': 'USA', 'include': relation, 'limit': 200})
    prices = complete(result, 'subscriptionPrices' if recurring else 'inAppPurchasePrices', 200)
    if not prices:
        return None
    if len(prices) != 1:
        raise ValueError('Multiple existing US prices')
    point = prices[0]['relationships'][relation]['data']['id']
    matches = [row for row in result['included'] if row['type'] == relation + 's' and row['id'] == point]
    if len(matches) != 1:
        raise ValueError('Expected exactly one Apple price point')
    cents = Decimal(str(matches[0]['attributes']['customerPrice'])) * 100
    if not cents.is_finite() or cents < 0 or cents != cents.to_integral_value():
        raise ValueError('Invalid Apple USD price')
    return int(cents)


def apple_inventory(get, complete):
    def rows(path, resource, **params):
        return complete(get(path, {**params, 'limit': 200}), resource, 200)

    apps = rows('/v1/apps', 'apps', **{'filter[bundleId]': PACKAGE})
    if len(apps) != 1 or apps[0]['attributes']['bundleId'] != PACKAGE:
        raise ValueError('Expected one matching app')
    app = '/v1/apps/' + label(apps[0]['id'])
    groups = rows(app + '/subscriptionGroups', 'subscriptionGroups')
    print(f'Apple matching bundle confirmed, {len(groups)} subscription groups')
    records = []
    for index, group in enumerate(groups, 1):
        path = '/v1/subscriptionGroups/' + label(group['id']) + '/subscriptions'
        for row in rows(path, 'subscriptions'):
            a = row['attributes']
            price = apple_us_price(get, complete, '/v1/subscriptions/' + label(row['id']), True)
            records.append((a['productId'], [(a.get('subscriptionPeriod') or 'UNSET',
                              a['state'], price, f'group {index}', 'subscription')]))
    for row in rows(app + '/inAppPurchasesV2', 'inAppPurchases'):
        a = row['attributes']
        price = apple_us_price(get, complete, '/v2/inAppPurchases/' + label(row['id']), False)
        records.append((a['productId'], [(a['inAppPurchaseType'], a['state'], price, 'one-time', 'purchase')]))
    return records


def play_rows(session, kind):
    params = {'pageSize': 50}
    response = session.get(PLAY + '/' + kind, params=params, timeout=25, allow_redirects=False)
    if response.status_code == 204:
        # A no-content list isn't enough to infer whether any intended SKU exists.
        # Check each configured ID independently and require a definite response.
        print(f'Play {kind} returned no content. Checking the requested IDs directly.')
        failure = None
        for sku, (_, period, _) in EXPECTED.items():
            if (period == 'BUY') != (kind == 'oneTimeProducts'):
                continue
            single = session.get(PLAY + '/' + kind + '/' + sku, timeout=25, allow_redirects=False)
            print(f'Play lookup {sku} HTTP {int(single.status_code)}')
            if single.status_code == 404:
                error = single.json().get('error', {})
                if error.get('status') == 'NOT_FOUND' or any(
                        x.get('reason') in {'notFound','subscriptionNotFound','productNotFound'}
                        for x in error.get('errors', [])):
                    continue
                failure = ValueError('Unconfirmed absence')
                continue
            if single.status_code != 200:
                failure = HTTPError('', single.status_code, '', None, None)
                continue
            product = single.json()
            if product.get('productId') != sku or product.get('packageName') != PACKAGE:
                raise ValueError('Unexpected product or package')
            yield product
        if failure:
            raise failure
        return
    if response.status_code != 200:
        raise HTTPError('', response.status_code, '', None, None)
    data = response.json()
    if not isinstance(data, dict) or data.get('nextPageToken') or set(data) - {kind, 'nextPageToken'}:
        raise ValueError('Unexpected or incomplete Play catalog')
    rows = data.get(kind, [])
    if not isinstance(rows, list):
        raise ValueError('Invalid Play catalog')
    for item in rows:
        if item['packageName'] != PACKAGE:
            raise ValueError('Unexpected app')
        yield item


def play_inventory(session):
    records = []
    failure = None
    for recurring in (True, False):
        kind = 'subscriptions' if recurring else 'oneTimeProducts'
        try:
            items = list(play_rows(session, kind))
        except (HTTPError,ValueError) as exc:
            failure = exc
            continue
        for item in items:
            options = []
            for plan in item.get('basePlans' if recurring else 'purchaseOptions', []):
                regions = plan.get('regionalConfigs' if recurring else 'regionalPricingAndAvailabilityConfigs', [])
                us = next((r for r in regions if r.get('regionCode') == 'US'), {})
                price = us.get('price') or {}
                cents = None
                if price.get('currencyCode') == 'USD':
                    nanos = int(price.get('nanos', 0))
                    if nanos % 10000000:
                        raise ValueError('Invalid USD price')
                    cents = int(price.get('units', 0)) * 100 + nanos // 10000000
                if recurring:
                    terms = plan.get('autoRenewingBasePlanType', {})
                    period = terms.get('billingPeriodDuration','OTHER')
                    grace = label(terms.get('gracePeriodDuration') or 'unset')
                    print('Play subscription',label(item['productId']),'grace',grace,
                          'verified' if grace == 'P5D' else 'check requested five days')
                    option = 'base plan ' + label(plan.get('basePlanId') or 'unknown')
                    configured = [r for r in regions if r.get('newSubscriberAvailability') is True]
                else:
                    period = 'BUY' if 'buyOption' in plan else 'OTHER'
                    option = 'purchase option ' + label(plan.get('purchaseOptionId') or 'unknown')
                    if period == 'BUY':
                        option += ' (multiple quantities)' if plan['buyOption'].get('multiQuantityEnabled') else ' (single quantity)'
                    configured = [r for r in regions if r.get('availability') == 'AVAILABLE']
                # A regional flag can be true on a draft. Only the plan state tells
                # us whether this is an activated option.
                coverage = 'US configured' if us in configured else 'US excluded'
                coverage += f' | regions configured {len(configured)}'
                if plan['state'] == 'DRAFT':
                    coverage += ' | inactive draft'
                options.append((period, plan['state'], cents, option, coverage))
            records.append((item['productId'], options))
    if failure:
        raise failure
    return records


def main(provider):
    if provider == 'Apple':
        # Share the existing memory-only ES256 signer, which scopes its JWT to one GET.
        os.environ.setdefault('RELEASE_VERSION', 'catalog')
        os.environ.setdefault('IOS_BUILD_NUMBER', 'catalog')
        api = runpy.run_path(str(ROOT / 'scripts/check-testflight.py'))
        if api['BUNDLE'] != PACKAGE:
            raise ValueError('Bundle mismatch')
        inventory(provider, apple_inventory(api['get'], api['complete_resources']))
    elif provider == 'Play':
        api = runpy.run_path(str(ROOT / 'scripts/upload-play-internal.py'))
        if api['PACKAGE'] != PACKAGE:
            raise ValueError('Package mismatch')
        with api['authorized_session']() as session:
            inventory(provider, play_inventory(session))
    else:
        raise ValueError('Unknown provider')


if __name__ == '__main__':
    try:
        main(sys.argv[1])
    except HTTPError as exc:
        sys.exit(f'Catalog check incomplete. Provider returned HTTP {int(exc.code)}. Product status is unknown.')
    except Exception as exc:
        # Never print server bodies, signing inputs, request URLs or account details.
        sys.exit('Catalog check incomplete (' + type(exc).__name__ + '). Product status is unknown.')
