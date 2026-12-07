'use strict';
const {randomUUID} = require('node:crypto');

const windowMs = 10 * 60 * 1000;
const leaseMs = 330000; // Longer than the function's five-minute request timeout.

function alertWorker({db, project, runJobs, now = Date.now, token = randomUUID}) {
  const state = db.doc('alertWorkerControlV1/dueJobs');
  return async (request, response) => {
    if (request.method !== 'POST') return response.set('Allow', 'POST').status(405).end();
    if (Object.keys(request.query || {}).length || request.rawBody?.length ||
        Number(request.get('content-length')) > 0) return response.status(400).end();
    if (project() !== 'thousandth-chapter-dev') return response.status(403).end();

    const window = Math.floor(now() / windowMs);
    const owner = token();
    const claim = await db.runTransaction(async tx => {
      const current = (await tx.get(state)).data() || {};
      if (current.completed >= window) return 'complete';
      if (current.until > now()) return 'busy';
      tx.set(state, {...current, owner, until:now() + leaseMs});
      return 'acquired';
    });
    if (claim === 'complete') return response.status(204).end();
    if (claim === 'busy') return response.set('Retry-After', '60').status(503).end();

    let completed = false;
    try {
      await runJobs();
      completed = true;
    } finally {
      // A crashed request releases its lease by expiration. A late request cannot
      // release a newer worker's lease or mark its window complete.
      await db.runTransaction(async tx => {
        const current = (await tx.get(state)).data() || {};
        if (current.owner !== owner) return;
        const {owner: previousOwner, until, ...rest} = current;
        if (completed) rest.completed = window;
        tx.set(state, rest);
      });
    }
    return response.status(204).end();
  };
}
module.exports = {alertWorker};
