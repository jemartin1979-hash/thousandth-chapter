'use strict';

const BOOKSRUN_SECRET_VERSION = 'projects/thousandth-chapter-dev/secrets/BOOKSRUN_API_KEY/versions/latest';

// Keep only the standard SDK client between calls, never the secret payload.
// The caller invokes this only after approval, the persisted feature switch,
// and quota checks have passed.
function booksRunKeyLoader(createClient) {
  let client;
  return async () => {
    client ||= createClient();
    const [version] = await client.accessSecretVersion(
      {name: BOOKSRUN_SECRET_VERSION}, {timeout: 5000, retry: null}
    );
    const data = version?.payload?.data;
    if (!(data instanceof Uint8Array) && typeof data !== 'string') throw new Error('Pricing credential unavailable.');
    const bytes = typeof data === 'string' ? Buffer.from(data, 'base64') : data;
    const value = new TextDecoder('utf-8', {fatal: true}).decode(bytes).trim();
    if (!value || value.length > 4096) throw new Error('Pricing credential unavailable.');
    return value;
  };
}

module.exports = {booksRunKeyLoader};
