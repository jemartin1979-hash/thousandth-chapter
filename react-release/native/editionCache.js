// Private in-memory copies scoped to this signed-in user object and normalized ISBN.
export function editionCache(now = Date.now) {
  const sessions = new WeakMap();
  function get(user, isbn) {
    if (!user?.uid || !isbn) return;
    const session = sessions.get(user);
    if (!session || session.uid !== user.uid) return;
    const entry = session.rows.get(isbn);
    if (!entry) return;
    const age = now() - entry.at;
    if (age < 0 || age >= 300000) {
      session.rows.delete(isbn);
      return;
    }
    return JSON.parse(entry.json);
  }
  function put(user, isbn, book) {
    if (!user?.uid || !isbn || !book?.title) return;
    let session = sessions.get(user);
    if (!session || session.uid !== user.uid) {
      session = { uid: user.uid, rows: new Map() };
      sessions.set(user, session);
    }
    const { rows } = session;
    rows.delete(isbn);
    if (rows.size >= 100) rows.delete(rows.keys().next().value);
    rows.set(isbn, { json: JSON.stringify(book), at: now() });
  }
  return { get, put, clear: (user) => sessions.delete(user) };
}
export const verifiedEditions = editionCache();
