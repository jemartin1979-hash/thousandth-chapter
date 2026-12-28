const endpoints={
 betaAdministration:new Set(["members","libraryDownloads","membershipReport","list","getFeatureAvailability","mode","approveTesterEmail","approveTesterEmailOnce","removeTesterEmail","approve","decline","revoke","setMemberPlan","suspendMember","restoreMember","setFeatureAvailability","getMaintenance","setMaintenance","getBookProviders","setBookProviders","providerImpact","providerHistory","missingISBNs","reviewLibraryFields","removeLibraryField"]),
 ttcCatalogReview:new Set(["list","verify","reject","listSubmittedCovers","submittedCoverDetails","approveSubmittedCover","rejectSubmittedCover","removeSubmittedCover"]),
 adminTesterEmail:new Set(["previewMemberEmail","sendMemberEmail"])
};
const legacyReads={betaAdministration:new Set(["members","list","getFeatureAvailability","getMaintenance"]),ttcCatalogReview:new Set(["list","listSubmittedCovers","submittedCoverDetails"])};
const upstream="https://us-central1-thousandth-chapter-dev.cloudfunctions.net/";
const headers={"Cache-Control":"private, no-store, max-age=0","Pragma":"no-cache","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow, noarchive"};
const reply=(message,status)=>new Response(message,{status,headers:{...headers,"Content-Type":"text/plain; charset=utf-8"}});
const ip4=v=>typeof v==="string"&&/^(?:\d{1,3}\.){3}\d{1,3}$/.test(v)&&v.split(".").every(p=>Number(p)<=255&&String(Number(p))===p);
const parse=v=>JSON.parse(new TextDecoder().decode(unbase(v)));
function unbase(v){if(typeof v!=="string"||!/^[A-Za-z0-9_-]+$/.test(v))throw Error("Invalid encoding");return Uint8Array.from(atob(v.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(v.length/4)*4,"=")),c=>c.charCodeAt(0))}
let keysCache;
async function verifyAccess(token,env,fetcher,reportPhase){
 reportPhase("TTC-V01");
 const issuer=env.ACCESS_TEAM_DOMAIN;
 if(typeof issuer!=="string"||!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer)||!env.ACCESS_AUDIENCE||!env.ACCESS_OWNER_EMAIL||typeof token!=="string"||token.length>12000)return false;
 const parts=token.split(".");if(parts.length!==3)return false;
 const header=parse(parts[0]),claims=parse(parts[1]),now=Math.floor(Date.now()/1000);
 if(header.alg!=="RS256"||typeof header.kid!=="string"||claims.iss!==issuer||!Array.isArray(claims.aud)||!claims.aud.includes(env.ACCESS_AUDIENCE)||typeof claims.exp!=="number"||claims.exp<=now||typeof claims.iat!=="number"||claims.iat>now+30||claims.nbf!=null&&(!Number.isFinite(claims.nbf)||claims.nbf>now)||typeof claims.email!=="string"||claims.email.toLowerCase()!==env.ACCESS_OWNER_EMAIL.toLowerCase()||typeof claims.sub!=="string"||!claims.sub)return false;
 if(!keysCache||keysCache.issuer!==issuer||keysCache.expires<Date.now()||!keysCache.keys.some(k=>k.kid===header.kid)){
  reportPhase("TTC-V02");
  const response=await fetcher(issuer+"/cdn-cgi/access/certs",{redirect:"manual"});
  if(response.status!==200)return false;
  reportPhase("TTC-V03");
  const doc=await response.json();
  if(!Array.isArray(doc.keys))return false;
  keysCache={issuer,keys:doc.keys,expires:Date.now()+300000};
 }
 reportPhase("TTC-V04");
 const jwk=keysCache.keys.find(k=>k.kid===header.kid&&k.kty==="RSA"&&(!k.alg||k.alg==="RS256")&&(!k.use||k.use==="sig"));
 if(!jwk)return false;
 reportPhase("TTC-V05");
 const key=await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
 reportPhase("TTC-V06");
 return crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,unbase(parts[2]),new TextEncoder().encode(parts[0]+"."+parts[1]));
}

function canonical(value){
 if(value===null||typeof value==="string"||typeof value==="boolean"||typeof value==="number"&&Number.isFinite(value))return JSON.stringify(value);
 if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
 if(value&&typeof value==="object")return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+canonical(value[k])).join(",")+"}";
 throw Error("Invalid signed payload");
}
const base64url=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const encoder=new TextEncoder();
const digest=async value=>base64url(await crypto.subtle.digest("SHA-256",encoder.encode(value)));
async function gatewayProof(endpoint,authorization,data,secret){
 const jwk=JSON.parse(secret),key=await crypto.subtle.importKey("jwk",jwk,{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
 const iat=Math.floor(Date.now()/1000),message=["ttc-private-admin-v1:thousandth-chapter-dev",endpoint,String(iat),await digest(authorization),await digest(canonical(data))].join("\n");
 return {iat,sig:base64url(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},key,encoder.encode(message)))};
}

const secure=r=>{const h=new Headers(r.headers);for(const [k,v] of Object.entries(headers))h.set(k,v);return new Response(r.body,{status:r.status,headers:h})};
export async function handle(request,env,fetcher=(url,options)=>globalThis.fetch(url,options)){
 let phase="TTC-VERIFY";
 try{
  const url=new URL(request.url);
  // Only a top-level Cloudflare edge request at explicitly configured hostname/IP.
  // The separate heartbeat observation is not an authorization decision.
  if(url.protocol!=="https:"||!env.ADMIN_HOSTNAME||url.hostname!==env.ADMIN_HOSTNAME||!ip4(env.APPROVED_HOME_IP)||request.headers.get("CF-Connecting-IP")!==env.APPROVED_HOME_IP||!await verifyAccess(request.headers.get("Cf-Access-Jwt-Assertion"),env,fetcher,value=>{phase=value}))return reply("Access denied.",403);
  if(url.pathname.startsWith("/api/")){
   phase="TTC-API";
   if(request.method!=="POST"||request.headers.get("Origin")!==url.origin||!/^application\/json(?:;.*)?$/i.test(request.headers.get("Content-Type")||""))return reply("Access denied.",403);
   const endpoint=url.pathname.slice("/api/admin/".length);
   if(!url.pathname.startsWith("/api/admin/")||!Object.hasOwn(endpoints,endpoint)||url.search)return reply("Not found.",404);
   const auth=request.headers.get("Authorization")||"";
   if(!/^Bearer [A-Za-z0-9_.-]+$/.test(auth)||auth.length>12000)return reply("Access denied.",403);
   // Bound body reads; no uploaded images are accepted by these owner actions.
   const reader=request.body?.getReader();if(!reader)return reply("Invalid request.",400);
   let length=0,chunks=[];while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>32768){await reader.cancel();return reply("Request too large.",413)}chunks.push(value)}
   const all=new Uint8Array(length);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.length}
   let body;try{body=JSON.parse(new TextDecoder().decode(all))}catch{return reply("Invalid request.",400)}
   if(!body?.data||Array.isArray(body.data)||typeof body.data!=="object"||Object.keys(body).length!==1||Object.hasOwn(body.data,"_ttcAdminGateway")||!endpoints[endpoint].has(body.data.action))return reply("Invalid request.",400);
   const legacy=env.ADMIN_GATEWAY_MIGRATION_MODE==="read-only-legacy";
   if(legacy?typeof env.ADMIN_GATEWAY_SECRET!=="string"||env.ADMIN_GATEWAY_SECRET.length<32:typeof env.ADMIN_GATEWAY_SIGNING_KEY!=="string"||!env.ADMIN_GATEWAY_SIGNING_KEY)return reply("Access denied.",403);
   if(env.ADMIN_GATEWAY_MIGRATION_MODE&&!["read-only-legacy","read-only-strict"].includes(env.ADMIN_GATEWAY_MIGRATION_MODE))return reply("Access denied.",403);
   if((legacy||env.ADMIN_GATEWAY_MIGRATION_MODE==="read-only-strict")&&!legacyReads[endpoint]?.has(body.data.action))return reply("Migration read-only mode.",403);
   const data=legacy?body.data:{...body.data,_ttcAdminGateway:await gatewayProof(endpoint,auth,body.data,env.ADMIN_GATEWAY_SIGNING_KEY)};
   const response=await fetcher(upstream+endpoint,{method:"POST",redirect:"manual",headers:{Authorization:auth,"Content-Type":"application/json"},body:JSON.stringify({data})});
   // Never forward upstream headers, redirect or raw unexpected errors.
   if(response.status>=300&&response.status<400)return reply("Service unavailable.",502);
   const contentType=response.headers.get("Content-Type")||"";
   if(!contentType.includes("application/json"))return reply("Service unavailable.",502);
   return new Response(response.body,{status:response.status,headers:{...headers,"Content-Type":"application/json"}});
  }
  if(!["GET","HEAD"].includes(request.method))return reply("Not found.",404);
  phase="TTC-ASSET";
  return secure(await env.ASSETS.fetch(request));
 }catch(error){
  const kind=error?.name==="TypeError"?"TYPE":error?.name==="DataError"?"DATA":error?.name==="OperationError"?"OP":error?.name==="SyntaxError"?"JSON":error?.name==="NotSupportedError"?"UNSUPPORTED":error?.name==="InvalidAccessError"?"INVALID":"OTHER";
  return reply("Access or service unavailable. ("+phase+"-"+kind+")",403)
 }
}
export default {fetch(request,env){return handle(request,env)}};
