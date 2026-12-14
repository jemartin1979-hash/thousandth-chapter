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
    // This one fixed migration accepts only the authenticated backend deploy.
    const backend='refs/heads/backend-release';
    if(payload.ref===backend && payload.event_name==='push' && payload.ref_type==='branch' &&
        payload.repository===repository && payload.repository_id===repoId &&
        payload.repository_owner_id===ownerId && payload.aud===audience &&
        payload.workflow_ref===repository+'/.github/workflows/firebase-functions.yml@'+backend &&
        (!payload.job_workflow_ref || payload.job_workflow_ref===payload.workflow_ref) &&
        [...subjects].some(sub=>sub.slice(0,-ref.length)+backend===payload.sub)){
      return {cleanup:true};
    }
    // Distribution and version are derived only from signed claims. Clients
    // cannot supply an address, device, version, platform or notification text.
    const branch = /^refs\/heads\/(play|ios-testflight)-v(\d{1,6}\.\d{1,6}\.\d{1,6})$/.exec(payload.ref);
    if (branch && payload.event_name === 'push' && payload.ref_type === 'branch' &&
        payload.repository === repository && payload.repository_id === repoId &&
        payload.repository_owner_id === ownerId && payload.aud === audience &&
        [...subjects].some(sub=>sub.slice(0,-ref.length)+payload.ref===payload.sub) &&
        (!payload.job_workflow_ref || payload.job_workflow_ref===payload.workflow_ref)) {
      const allowed=branch[1]==='play'?{'android-play':'androidPlay','deploy-dev-web':'web'}:{'ios-testflight':'ios'};
      for(const [file,channel] of Object.entries(allowed)){
        if(payload.workflow_ref===repository+'/.github/workflows/'+file+'.yml@'+payload.ref)
          return {channel,version:branch[2],issuedAt:payload.iat*1000};
      }
    }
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
function githubAlertTimer(worker, authenticate = verify, onRelease, onCleanup) {
  return async (request,response) => {
    const auth = request.get('authorization');
    const match = typeof auth === 'string' && auth.length < 16384 && /^Bearer ([A-Za-z0-9_.-]+)$/.exec(auth);
    if (!match) return response.status(401).end();
    let event;
    try {
      event=await authenticate(match[1]);
    } catch (error) {
      const temporary = error instanceof TypeError || error?.code === 'ERR_JWKS_TIMEOUT' || error?.code === 'ERR_JOSE_GENERIC';
      return response.status(temporary ? 503 : 401).end();
    }
    try {
      if(event?.channel || event?.cleanup){
        const run=event.cleanup?onCleanup:onRelease;
        if(!run)return response.status(403).end();
        if(request.method!=='POST'||Object.keys(request.query||{}).length||request.rawBody?.length||Number(request.get('content-length'))>0)return response.status(400).end();
        await run(event);
        return response.status(204).end();
      }
      return await worker(request, response);
    } catch {
      console.error('Library alert timer could not finish due work.');
      return response.status(503).end();
    }
  };
}
module.exports = {githubAlertTimer, githubTimerVerifier};
