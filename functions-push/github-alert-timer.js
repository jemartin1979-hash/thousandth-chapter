'use strict';

const issuer = 'https://token.actions.githubusercontent.com';
const audience = 'https://us-central1-thousandth-chapter-dev.cloudfunctions.net/githubLibraryAlertTimer';
const owner = 'jemartin1979-hash', ownerId = '363984871', repo = 'thousandth-chapter', repoId = '1482301396';
const repository = owner + '/' + repo;
const ref = 'refs/heads/main';
const workflow = repository + '/.github/workflows/library-alert-timer.yml@' + ref;
const subjects = new Set([
  'repo:' + repository + ':ref:' + ref,
  'repo:' + owner + '@' + ownerId + '/' + repo + '@' + repoId + ':ref:' + ref
]);

let verifier;
async function githubTimerVerifier(keyResolver) {
  const {createRemoteJWKSet, jwtVerify} = await import('jose');
  const keys = keyResolver || createRemoteJWKSet(new URL(issuer + '/.well-known/jwks'));
  return async token => {
    const {payload} = await jwtVerify(token, keys, {
      algorithms:['RS256'], issuer, audience, maxTokenAge:'5 minutes', clockTolerance:5,
      requiredClaims:['sub','iat','exp','nbf']
    });
    if (payload.aud !== audience || !subjects.has(payload.sub) || payload.repository !== repository ||
        payload.repository_id !== repoId || payload.repository_owner_id !== ownerId ||
        payload.ref !== ref || payload.ref_type !== 'branch' || payload.workflow_ref !== workflow ||
        (payload.job_workflow_ref !== undefined && payload.job_workflow_ref !== workflow) ||
        (payload.event_name !== 'schedule' && payload.event_name !== 'workflow_dispatch')) {
      throw Error('Unexpected timer identity.');
    }
    return payload.iat;
  };
}
async function verify(token) {
  verifier ||= githubTimerVerifier();
  return (await verifier)(token);
}

// Authentication precedes the same empty-POST, transactional lease and due work
// used by the IAM-private endpoint. No transport can pass job or recipient data.
function githubAlertTimer(worker, authenticate = verify) {
  return async (request,response) => {
    const auth = request.get('authorization');
    const match = typeof auth === 'string' && auth.length < 16384 && /^Bearer ([A-Za-z0-9_.-]+)$/.exec(auth);
    if (!match) return response.status(401).end();
    try {
      await authenticate(match[1]);
    } catch (error) {
      const temporary = error instanceof TypeError || error?.code === 'ERR_JWKS_TIMEOUT' || error?.code === 'ERR_JOSE_GENERIC';
      return response.status(temporary ? 503 : 401).end();
    }
    try {
      return await worker(request, response);
    } catch {
      console.error('Library alert timer could not finish due work.');
      return response.status(503).end();
    }
  };
}
module.exports = {githubAlertTimer, githubTimerVerifier};
