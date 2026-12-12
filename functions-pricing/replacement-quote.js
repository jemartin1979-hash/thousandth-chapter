'use strict';

const {resolveSubscriptionAccess} = require('./subscription-access');
const {createHash} = require('node:crypto');
const {FEATURE_DOCUMENT, featureState} = require('./feature-availability-state');

// Application budgets for pricing alone, independent of book search and cover lookup.
const MAX_USER_LOOKUPS_PER_DAY = 1000;
const MAX_APP_LOOKUPS_PER_DAY = 5000;
const USED_GRADES = ['like new', 'very good', 'good', 'acceptable'];
const PROVIDER_UNAVAILABLE = 'Book pricing is temporarily unavailable. Try again later.';

function isbn13CheckDigit(prefix) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(prefix[i]) * (i % 2 === 0 ? 1 : 3);
  return String((10 - sum % 10) % 10);
}

function normalizeIsbn(value) {
  if (typeof value !== 'string' || value.length > 32) return null;
  const isbn = value.replace(/[\s-]/g, '').toUpperCase();
  if (/^97[89]\d{10}$/.test(isbn)) {
    return isbn[12] === isbn13CheckDigit(isbn) ? isbn : null;
  }
  if (!/^\d{9}[\dX]$/.test(isbn)) return null;
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += (isbn[i] === 'X' ? 10 : Number(isbn[i])) * (10 - i);
  if (sum % 11 !== 0) return null;
  const prefix = '978' + isbn.slice(0, 9);
  return prefix + isbn13CheckDigit(prefix);
}

function cents(amount) {
  if (typeof amount !== 'number' && typeof amount !== 'string') return null;
  const decimal = String(amount).trim();
  if (!/^\d{1,14}(?:\.\d{1,2})?$/.test(decimal)) return null;
  const [dollars, fraction = ''] = decimal.split('.');
  const result = Number(dollars + fraction.padEnd(2, '0'));
  return Number.isSafeInteger(result) ? result : null;
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// The endpoint is ISBN-specific. Cross-check any identifiers included in the response.
function matchesEdition(record, isbn) {
  const identifiers = ['isbn', 'isbn10', 'isbn13', 'isbn_10', 'isbn_13'];
  return identifiers.every(field => record[field] == null || normalizeIsbn(String(record[field])) === isbn);
}

function matchesPhysicalPurchase(offer, isbn) {
  if (!matchesEdition(offer, isbn)) return false;
  if (typeof offer.cart_url !== 'string') return true;
  // Inspect only. Cart URLs are never requested or sent to a client.
  let path;
  try {
    path = decodeURIComponent(new URL(offer.cart_url, 'https://booksrun.com').pathname);
  } catch {
    return false;
  }
  if (/:rent(?::|$)|:ebook(?:$|:)/i.test(path)) return false;
  const identifier = path.match(/\/cart\/add\/(\d{13}|\d{9}[\dX])(?=$|[^0-9])/i);
  return !identifier || normalizeIsbn(identifier[1]) === isbn;
}

function usedGrade(value) {
  if (typeof value !== 'string') return null;
  const grade = value.toLowerCase().trim().replace(/[\s-]+/g, ' ').replace(/^used /, '');
  return USED_GRADES.includes(grade) ? grade : null;
}

// v3 groups physical offers by seller with a single domestic shipping price per seller.
function lowestOffer(offers, requestedCondition, requestedGrade, isbn, quotedAt) {
  let best = null;
  const considerSeller = (store, seller) => {
    if (!isRecord(store) || !matchesEdition(store, isbn) || (store.currency && store.currency !== 'USD')) return;
    if (typeof seller !== 'string' || !seller.trim()) return;
    const shippingCents = cents(store.shipping);
    if (shippingCents === null) return;
    for (const condition of ['new', 'used']) {
      if (requestedCondition !== 'any' && condition !== requestedCondition) continue;
      const offer = store[condition];
      if (!isRecord(offer) || !matchesPhysicalPurchase(offer, isbn) || (offer.currency && offer.currency !== 'USD')) continue;
      const grade = condition === 'used' ? usedGrade(offer.condition) : null;
      if (requestedGrade && requestedGrade !== grade) continue;
      const itemCents = cents(offer.price);
      if (itemCents === null || itemCents === 0) continue;
      const totalCents = itemCents + shippingCents;
      if (!Number.isSafeInteger(totalCents) || (best && totalCents >= best.totalCents)) continue;
      best = {
        isbn, country: 'US', currency: 'USD', itemCents, shippingCents, totalCents, condition,
        seller: seller.trim().slice(0, 100), source: 'BooksRun', quotedAt, url: 'https://booksrun.com/books/buy'
      };
      if (grade) best.grade = grade;
    }
  };
  considerSeller(offers.booksrun, 'BooksRun');
  if (Array.isArray(offers.marketplace)) {
    for (const store of offers.marketplace) considerSeller(store, store?.seller);
  }
  return best;
}

function replacementQuoteService({db, project, apiKey, HttpsError, fetcher = fetch, now = Date.now}) {
  return async request => {
    if (project() !== 'thousandth-chapter-dev') throw new HttpsError('failed-precondition', 'Development project only.');
    const auth = request.auth;
    if (!auth?.uid) throw new HttpsError('unauthenticated', 'Sign in to look up a replacement value.');
    if (auth.token?.email_verified !== true) throw new HttpsError('permission-denied', 'A verified account is required.');
    const {isbn: rawIsbn, condition, grade, country} = request.data || {};
    const isbn = normalizeIsbn(rawIsbn);
    if (!isbn || !['new', 'used', 'any'].includes(condition) || country !== 'US') {
      throw new HttpsError('invalid-argument', 'Enter a valid ISBN, book condition and U.S. shipping destination.');
    }
    if (grade != null && (!USED_GRADES.includes(grade) || condition === 'new')) {
      throw new HttpsError('invalid-argument', 'Choose a supported used-book grade.');
    }
    const uidHash = createHash('sha256').update(auth.uid).digest('hex');
    const approval = db.doc('approvedUsers/' + auth.uid);
    const userBudget = db.doc('replacementQuoteLimitsV1/user-' + uidHash);
    const appBudget = db.doc('replacementQuoteLimitsV1/global');
    const featureSettings = db.doc(FEATURE_DOCUMENT);
    await db.runTransaction(async tx => {
      const [grant, settings, user, app] = await Promise.all([approval, featureSettings, userBudget, appBudget].map(ref => tx.get(ref)));
      if (grant.data()?.enabled !== true) throw new HttpsError('permission-denied', 'An approved account is required.');
      const entitlement = await tx.get(db.doc('subscriptionEntitlements/' + auth.uid));
      const access = resolveSubscriptionAccess(entitlement.data(), now());
      if (!access.premiumFeatures.includes('insuranceCenter')) {
        throw new HttpsError('permission-denied', 'Replacement quotes require Premium.');
      }
      let availability;
      try { availability = featureState(settings.data()); }
      catch { throw new HttpsError('unavailable', PROVIDER_UNAVAILABLE); }
      if (!availability.flags.replacementLookup) {
        throw new HttpsError('failed-precondition', 'Automatic book-value lookup is currently turned off. You can enter a value manually.');
      }
      const day = new Date(now()).toISOString().slice(0, 10);
      const dailyCount = snapshot => snapshot.data()?.day === day ? snapshot.data().count : 0;
      const userCount = dailyCount(user), appCount = dailyCount(app);
      if (userCount >= MAX_USER_LOOKUPS_PER_DAY || appCount >= MAX_APP_LOOKUPS_PER_DAY) {
        throw new HttpsError('resource-exhausted', 'The daily replacement lookup limit was reached. Try again tomorrow.');
      }
      tx.set(userBudget, {day, count: userCount + 1});
      tx.set(appBudget, {day, count: appCount + 1});
    });

    let key;
    try { key = await apiKey(); }
    catch { throw new HttpsError('unavailable', PROVIDER_UNAVAILABLE); }
    if (typeof key !== 'string' || !key.trim()) throw new HttpsError('unavailable', PROVIDER_UNAVAILABLE);

    const url = new URL('https://booksrun.com/api/v3/price/buy/' + isbn);
    url.searchParams.set('key', key);
    // Never pass through a provider error or URL because the query string contains the secret.
    let response, result;
    try {
      response = await fetcher(url, {method: 'GET', headers: {Accept: 'application/json'},
        redirect: 'error', signal: AbortSignal.timeout(10000)});
      if (response.ok) result = (await response.json())?.result;
    } catch {
      throw new HttpsError('unavailable', PROVIDER_UNAVAILABLE);
    }
    if (response.status === 429) throw new HttpsError('resource-exhausted', 'Book pricing is busy. Try again later.');
    if (response.ok && result?.status === 'error' && /^isbn not found$/i.test(result.message || result.text || '')) {
      return {quote: null};
    }
    if (!response.ok || result?.status !== 'success') throw new HttpsError('unavailable', PROVIDER_UNAVAILABLE);
    if (Array.isArray(result.offers) && result.offers.length === 0) return {quote: null};
    if (!isRecord(result.offers)) throw new HttpsError('unavailable', PROVIDER_UNAVAILABLE);
    if (!matchesEdition(result, isbn) || !matchesEdition(result.offers, isbn)) return {quote: null};
    if ([result.currency, result.offers.currency].some(currency => currency && currency !== 'USD')) return {quote: null};
    return {quote: lowestOffer(result.offers, condition, grade, isbn, new Date(now()).toISOString())};
  };
}

module.exports = {replacementQuoteService};
