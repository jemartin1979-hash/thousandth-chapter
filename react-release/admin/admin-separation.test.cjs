"use strict";
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs"),{buildSync}=require("esbuild");
const {webcrypto,createPublicKey,verify,createHash}=require("node:crypto");
global.crypto??=webcrypto;
const root=path.resolve(__dirname,"..");
const inputs=entry=>Object.keys(buildSync({absWorkingDir:root,entryPoints:[entry],bundle:true,platform:"browser",packages:"external",write:false,metafile:true,loader:{".ttf":"empty",".mp3":"empty",".png":"empty",".webp":"empty",".jpg":"empty"}}).metafile.inputs).map(p=>p.replaceAll("\\","/"));
const reader=inputs("native/index.js");
for(const file of reader)assert(!/^(admin\/|native\/(Admin(?:MemberDetails)?\.jsx|adminFixture\.jsx|CatalogSubmittedCovers\.jsx|CatalogReviewCover\.jsx|catalogReviewCovers\.js))/.test(file),"Privileged code in reader bundle: "+file);
const admin=inputs("admin/index.js");
for(const file of ["native/Admin.jsx","native/AdminMemberDetails.jsx","native/CatalogSubmittedCovers.jsx","admin/MaintenanceControl.jsx","admin/ProviderControl.jsx","admin/transport.js"])assert(admin.includes(file),"Missing private control: "+file);
assert(!admin.includes("native/App.jsx"),"Private console must not initialize a reader or sync its library");
const member=fs.readFileSync(path.join(root,"native/catalogCoverRequest.js"),"utf8");
assert(!/ttcCatalogReview|approveSubmittedCover|removeSubmittedCover|isBetaOwner/.test(member));
const policy=fs.readFileSync(path.join(root,"native/maintenancePolicy.js"),"utf8");
assert(!/setMaintenance|getMaintenance|saveMaintenance|isBetaOwner/.test(policy));
const cfg=JSON.parse(fs.readFileSync(path.join(__dirname,"wrangler.jsonc"),"utf8"));assert.equal(cfg.assets.run_worker_first,true);assert.equal(cfg.workers_dev,false);assert.equal(cfg.preview_urls,false);
(async()=>{
 const {handle}=await import("./worker.mjs");
 const {publicKey,privateKey}=await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]);
 const jwk=await crypto.subtle.exportKey("jwk",publicKey);jwk.kid="test-key";jwk.alg="RS256";
 const base64=value=>Buffer.from(JSON.stringify(value)).toString("base64url"),now=Math.floor(Date.now()/1000);
 const env={ADMIN_HOSTNAME:"admin.example.invalid",APPROVED_HOME_IP:"192.0.2.42",ACCESS_TEAM_DOMAIN:"https://ttc-fixture.cloudflareaccess.com",ACCESS_AUDIENCE:"fixture-audience",ACCESS_OWNER_EMAIL:"owner@example.invalid",ADMIN_GATEWAY_SECRET:"fixture-secret-".repeat(4),ASSETS:{fetch:async()=>{assets++;return new Response("private asset")}}};
 const signer=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
 env.ADMIN_GATEWAY_SIGNING_KEY=JSON.stringify(await crypto.subtle.exportKey("jwk",signer.privateKey));
 const signerPublic=createPublicKey({format:"jwk",key:await crypto.subtle.exportKey("jwk",signer.publicKey)});
 let assets=0,upstreams=0;
 async function mint(overrides={}){
  const token=base64({alg:"RS256",kid:jwk.kid})+"."+base64({iss:env.ACCESS_TEAM_DOMAIN,aud:[env.ACCESS_AUDIENCE],email:env.ACCESS_OWNER_EMAIL,sub:"owner",iat:now,exp:now+300,...overrides});
  return token+"."+Buffer.from(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",privateKey,new TextEncoder().encode(token))).toString("base64url");
 }
 const valid=await mint(),wrong=await mint({email:"other@example.invalid"}),expired=await mint({exp:now-1}),aud=await mint({aud:["wrong"]});
 const gateway=async(url,options)=>{
  if(url.endsWith("/cdn-cgi/access/certs"))return Response.json({keys:[jwk]});
  upstreams++;assert(url.endsWith("/betaAdministration"));assert.equal(options.headers.Authorization,"Bearer fixture.jwt.token");const body=JSON.parse(options.body);const {_ttcAdminGateway:proof,...data}=body.data;
  const hash=value=>createHash("sha256").update(value).digest("base64url");
  assert(Number.isSafeInteger(proof.iat));assert(["members","approveTesterEmailOnce","libraryDownloads"].includes(data.action));
  if(data.action==="approveTesterEmailOnce")assert(["fresh@example.invalid","prior@example.invalid"].includes(data.email));
  const msg=["ttc-private-admin-v1:thousandth-chapter-dev","betaAdministration",String(proof.iat),hash(options.headers.Authorization),hash(JSON.stringify(data))].join("\n");
  assert(verify("sha256",Buffer.from(msg),{key:signerPublic,dsaEncoding:"ieee-p1363"},Buffer.from(proof.sig,"base64url")));return Response.json({result:data.action==="members"?{members:[]}:data.email==="prior@example.invalid"?{status:"alreadyInvited",reason:"approved"}:{status:"approved"}});
 };
 function req(path,token=valid,ip=env.APPROVED_HOME_IP,extra={}){
  return new Request("https://"+env.ADMIN_HOSTNAME+path,{...extra,headers:{"CF-Connecting-IP":ip,"Cf-Access-Jwt-Assertion":token,...extra.headers}});
 }
 for(const [token,ip] of [["",env.APPROVED_HOME_IP],[wrong,env.APPROVED_HOME_IP],[expired,env.APPROVED_HOME_IP],[aud,env.APPROVED_HOME_IP],[valid.slice(0,-5)+"abcde",env.APPROVED_HOME_IP],[valid,"192.0.2.43"]])assert.equal((await handle(req("/_expo/app.js",token,ip),env,gateway)).status,403);
 assert.equal((await handle(req("/"),{...env,APPROVED_HOME_IP:""},gateway)).status,403);assert.equal(assets,0);
 const asset=await handle(req("/"),env,gateway);assert.equal(asset.status,200);assert.equal(asset.headers.get("Cache-Control"),"private, no-store, max-age=0");assert.equal(assets,1);
 const post=(action,origin="https://"+env.ADMIN_HOSTNAME,more={})=>req("/api/admin/betaAdministration",valid,env.APPROVED_HOME_IP,{method:"POST",headers:{Origin:origin,Authorization:"Bearer fixture.jwt.token","Content-Type":"application/json"},body:JSON.stringify({data:{action,...more}})});
 assert.equal((await handle(post("members","https://wrong.example.invalid"),env,gateway)).status,403);
 assert.equal((await handle(post("unsupported"),env,gateway)).status,400);
 assert.equal((await handle(post("members",undefined,{_ttcAdminGateway:"spoof"}),env,gateway)).status,400);
 assert.equal((await handle(post("members"),{...env,ADMIN_GATEWAY_SIGNING_KEY:""},gateway)).status,403);
 assert.equal((await handle(post("mode"),{...env,ADMIN_GATEWAY_MIGRATION_MODE:"read-only-legacy"},gateway)).status,403);
 assert.equal((await handle(post("mode"),{...env,ADMIN_GATEWAY_MIGRATION_MODE:"read-only-strict"},gateway)).status,403);
 for(const action of ["getBookProviders","setBookProviders","providerImpact","providerHistory","reviewLibraryFields","removeLibraryField","approveTesterEmailOnce"])assert.equal((await handle(post(action),{...env,ADMIN_GATEWAY_MIGRATION_MODE:"read-only-strict"},gateway)).status,403);
 assert.equal(upstreams,0);
 assert.equal((await handle(post("members"),env,gateway)).status,200);assert.equal(upstreams,1);
 assert.equal((await handle(post("members"),{...env,ADMIN_GATEWAY_MIGRATION_MODE:"read-only-strict"},gateway)).status,200);
 assert.equal(upstreams,2);
 // Exercise the exact new production action through the real Worker.
 // No real Firebase call or mail: the upstream is a signed test fixture.
 for(const [email,result] of [["fresh@example.invalid",{status:"approved"}],["prior@example.invalid",{status:"alreadyInvited",reason:"approved"}]]){
  const response=await handle(post("approveTesterEmailOnce",undefined,{email}),env,gateway);
  assert.equal(response.status,200);assert.deepEqual(await response.json(),{result});
 }
 assert.equal(upstreams,4);
 assert.equal((await handle(post("approveTesterEmailOnce",undefined,{email:"fresh@example.invalid"}),{...env,ADMIN_GATEWAY_MIGRATION_MODE:"read-only-legacy"},gateway)).status,403);
 assert.equal((await handle(post("approveTesterEmailOnce",undefined,{email:"fresh@example.invalid",_ttcAdminGateway:"spoof"}),env,gateway)).status,400);
 assert.equal((await handle(post("approveTesterEmailOnce","https://wrong.example.invalid",{email:"fresh@example.invalid"}),env,gateway)).status,403);
 assert.equal(upstreams,4);
 assert.equal((await handle(post("libraryDownloads","https://wrong.example.invalid"),env,gateway)).status,403);
 assert.equal((await handle(post("libraryDownloads"),env,gateway)).status,200);
 assert.equal(upstreams,5);
 const redirect=async(url,options)=>url.endsWith("/cdn-cgi/access/certs")?Response.json({keys:[jwk]}):new Response(null,{status:302,headers:{Location:"https://example.invalid"}});
 assert.equal((await handle(post("members"),env,redirect)).status,502);
 console.log("PASS reader bundle exclusion, private console controls, signed Access identity, home IP, no-store assets, same-origin allowlist and private gateway signature");
})().catch(e=>{console.error(e);process.exitCode=1});
