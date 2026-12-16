// Optional local diagnostic counter; no document IDs, account information,
// contents, analytics upload or billing claims. Counters are operation estimates.
function count(key,n=1){
 const counters=globalThis.__ttcUsage;
 if(!counters||typeof counters!=="object"||!Number.isFinite(n))return;
 counters[key]=(Number(counters[key])||0)+n;
}
module.exports={count};
