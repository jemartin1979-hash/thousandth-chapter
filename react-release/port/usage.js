// Local operation counts, not billed-document counts. Never upload or store IDs.
const local=Object.create(null);
function count(key,n=1){
 if(typeof key!=="string"||!Number.isFinite(n))return;
 local[key]=(Number(local[key])||0)+n;
 const counters=globalThis.__ttcUsage;
 if(counters&&typeof counters==="object"&&counters!==local)counters[key]=(Number(counters[key])||0)+n;
}
const diagnostics=()=>({...local});
function reset(){for(const key of Object.keys(local))delete local[key]}
module.exports={count,diagnostics,reset};
