'use strict';
const {activeApproval}=require('./live-session');

// Only portable book metadata is eligible for export. Never copy attachments,
// invitation data, matching records, settings or the raw Firestore document.
const metadata = [
  'title','author','isbn','genre','publisher','published','pages','series','format','owned',
  'tbr','wishlist','status','rating','shelf','notes','signed','firstEdition','arc','price',
  'signatureType','signedBy','signedDate','signingEvent','signatureNotes','retailValue',
  'marketValue','replacementValue','valuationSource','valuationDate','valuationNotes',
  'digitalPlatform','asin','narrator','durationMinutes','volume','edition',
  'language','acquired','bookClub','borrowed','borrowedSource','returnDueDate',
  'currentPage','quotes','added','noISBN','boxedSet',
];
const display = ['cover','coverZoom','coverX','coverY','catalogCoverFrame'];
const pageSize = 64;
const responseBudget = 5 * 1024 * 1024;

function projectBook(doc, view) {
  const data = doc.data();
  const book = {id:doc.id};
  for (const key of view ? [...metadata,...display] : metadata) {
    if (['string','boolean','number'].includes(typeof data[key])) book[key] = data[key];
  }
  if (Array.isArray(data.genres)) book.genres = data.genres.filter(x => typeof x === 'string');
  if (view && data.catalogCoverFrame && typeof data.catalogCoverFrame === 'object') {
    book.catalogCoverFrame = Object.fromEntries(Object.entries(data.catalogCoverFrame).filter(([,v]) => Number.isFinite(v)));
  }
  const last = Array.isArray(data.readings) && data.readings.at(-1);
  book.readings = last ? [{
    started: typeof last.started === 'string' ? last.started : '',
    finished: typeof last.finished === 'string' ? last.finished : '',
  }] : [];
  return book;
}

function validCursor(id) {
  return typeof id === 'string' && id.length > 0 && Buffer.byteLength(id) <= 1500 &&
    !id.includes('/') && id !== '.' && id !== '..';
}

function expiredLibrary({db, FieldPath, readAccess, reject}) {
  return async request => {
    const uid = request.auth?.uid;
    if (!uid || request.auth.token?.email_verified !== true)
      reject('permission-denied','Sign in with a verified account.');
    const data = request.data || {};
    const {plan,endedAtMs,purpose,cursor} = data;
    if (Object.keys(data).some(k => !['purpose','cursor','plan','endedAtMs'].includes(k)) ||
        !['view','csv'].includes(purpose) || !['monthly','annual'].includes(plan) ||
        !Number.isSafeInteger(endedAtMs) || endedAtMs <= 0 ||
        (cursor !== undefined && !validCursor(cursor))) reject('invalid-argument','Invalid archive request.');

    // Re-authorize every page. The client cannot select a UID, expiry, or
    // subscription type to enlarge the result set.
    return db.runTransaction(async tx => {
      const approval=await tx.get(db.doc('approvedUsers/'+uid));
      if (!activeApproval(approval.data())) reject('permission-denied','This archive is no longer available. Refresh your account.');
      const access=await readAccess(uid,tx);
      if (!access.canExportFullCollectionCsv ||
          access.archive?.plan !== plan || access.archive.endedAtMs !== endedAtMs)
        reject('permission-denied','This archive is no longer available. Refresh your account.');

      const view = purpose === 'view';
      const collection = db.collection('users/'+uid+'/books');
      const fields = [...metadata,'genres','readings',...(view ? display : [])];
      let docs, more = false;
      if (view && plan === 'monthly') {
        // orderBy('added') would silently skip legacy books without a date.
        // Resolve ties by stored document ID for consistent results on every device.
        const index = await tx.get(collection.select('added'));
        const first = index.docs.map(doc => ({ref:doc.ref,id:doc.id,added:String(doc.data().added||'')}))
          .sort((a,b) => a.added.localeCompare(b.added) || a.id.localeCompare(b.id))
          .slice(0,access.limits.books);
        const offset = cursor === undefined ? 0 : first.findIndex(row => row.id === cursor)+1;
        if (cursor !== undefined && !offset) reject('invalid-argument','Unknown archive position.');
        const refs = first.slice(offset).map(row => row.ref);
        docs = refs.length ? await tx.getAll(...refs,{fieldMask:fields}) : [];
      } else {
        // A document-ID cursor includes undated books and duplicate ISBN copies.
        let query = collection.select(...fields).orderBy(FieldPath.documentId());
        if (cursor !== undefined) query = query.startAfter(cursor);
        const result = await tx.get(query.limit(pageSize+1));
        docs = result.docs.slice(0,pageSize);
        more = result.docs.length > pageSize;
      }
      const books = [];
      let bytes = 0;
      for (const doc of docs) {
        const book = projectBook(doc,view);
        const size = Buffer.byteLength(JSON.stringify(book));
        if (books.length && bytes + size > responseBudget) { more = true; break; }
        books.push(book);
        bytes += size;
      }
      return {plan,endedAtMs,purpose,books,next:more ? books.at(-1).id : null};
    },{readOnly:true});
  };
}

module.exports = {expiredLibrary,projectBook,metadata};
