'use strict';
// Isolated proof of concept. Deliberately not exported by index.js.
// Only the Square sandbox API can be reached. Never grants TTC access.
const crypto=require('node:crypto');
const BASE='https://connect.squareupsandbox.com';
const API_VERSION='2026-12-16';
const PLANS=Object.freeze({
 monthly:Object.freeze({name:'Monthly Premium',cents:399,cadence:'MONTHLY'}),
 annual:Object.freeze({name:'Annual Premium',cents:3999,cadence:'ANNUAL'}),
 lifetime:Object.freeze({name:'Lifetime Premium',cents:9999,cadence:null})
});
const invalid=()=>new Error('Square sandbox checkout could not be verified.');
const check=ok=>{if(!ok)throw invalid();};
const identifier=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(x);
const exactMoney=(money,cents)=>money?.currency==='USD'&&Number.isSafeInteger(money.amount)&&money.amount===cents;
function planFor(key){check(Object.hasOwn(PLANS,key));return PLANS[key];}
function reviewConfig(config){
 check(config?.mode==='sandbox'&&identifier(config.locationId)&&identifier(config.merchantId)&&typeof config.token==='string'&&config.token.length>0);
 const url=new URL(config.returnUrl);
 check(url.protocol==='https:'&&url.hostname.endsWith('.workers.dev')&&url.pathname==='/purchase/return'&&!url.username&&!url.password&&!url.port&&!url.search&&!url.hash);
 return config;
}
function squareApi(config,fetcher=globalThis.fetch){
 reviewConfig(config);
 return async(path,body)=>{
  check(/^\/v2\/(?:online-checkout\/payment-links|catalog\/object\/[A-Za-z0-9_-]+|payments\/[A-Za-z0-9_-]+)$/.test(path));
  const res=await fetcher(BASE+path,{method:body?'POST':'GET',redirect:'error',
    headers:{Authorization:'Bearer '+config.token,'Square-Version':API_VERSION,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(10000)});
  if(!res.ok)throw invalid();
  const data=await res.json();check(data&&typeof data==='object'&&!Array.isArray(data)&&(!Object.hasOwn(data,'errors')||(Array.isArray(data.errors)&&data.errors.length===0)));return data;
 };
}
function validateVariation(object,id,plan){
 check(object?.id===id&&object.type==='SUBSCRIPTION_PLAN_VARIATION'&&object.is_deleted!==true);
 const phases=object.subscription_plan_variation_data?.phases;
 check(Array.isArray(phases)&&phases.length===1);
 const phase=phases[0];
 check(phase.cadence===plan.cadence&&phase.ordinal===0&&phase.periods==null&&phase.pricing?.type==='STATIC'&&exactMoney(phase.pricing.price_money,plan.cents));
 return id;
}
function checkoutBody(config,intent,variation){
 const plan=planFor(intent.plan);reviewConfig(config);
 // A server-generated random identifier is used as the idempotency key. No
 // token, email, UID, or other personal information is sent in the note.
 check(typeof intent.id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(intent.id)&&intent.environment==='sandbox'&&intent.accountVerified===true&&intent.state==='created');
 if(plan.cadence)check(identifier(variation)&&variation===config.variations?.[intent.plan]);
 else check(!variation);
 return {idempotency_key:intent.id,description:'TTC sandbox Premium checkout',
   quick_pay:{name:plan.name,price_money:{amount:plan.cents,currency:'USD'},location_id:config.locationId},
   checkout_options:{allow_tipping:false,ask_for_shipping_address:false,redirect_url:config.returnUrl,...(variation?{subscription_plan_id:variation}:{})}};
}
async function createSandboxCheckout(config,intent,fetcher){
 const plan=planFor(intent.plan),api=squareApi(config,fetcher);
 // Refuse invalid account context before any external request, and verify
 // the authoritative subscription catalog against our fixed pricing.
 const variation=plan.cadence?config.variations?.[intent.plan]:null;
 const body=checkoutBody(config,intent,variation);
 if(variation)validateVariation((await api('/v2/catalog/object/'+variation)).object,variation,plan);
 const data=await api('/v2/online-checkout/payment-links',body),link=data.payment_link;
 check(identifier(link?.id)&&identifier(link?.order_id));
 const url=new URL(link.url);
 check(url.protocol==='https:'&&url.hostname==='sandbox.square.link'&&!url.port&&!url.username&&!url.password);
 // Persist these IDs to the private checkout intent before redirecting a
 // customer; production wiring and atomic persistence are intentionally pending.
 return {environment:'sandbox',intentId:intent.id,plan:intent.plan,linkId:link.id,orderId:link.order_id,checkoutUrl:url.toString()};
}
function webhookSignatureValid(raw,signature,key,notificationUrl){
 if(!Buffer.isBuffer(raw)||raw.length>256000||typeof signature!=='string'||!/^[A-Za-z0-9+/]{43}=$/.test(signature)||typeof key!=='string'||!key||typeof notificationUrl!=='string'||!notificationUrl.startsWith('https://'))return false;
 const expected=crypto.createHmac('sha256',key).update(notificationUrl,'utf8').update(raw).digest();
 const actual=Buffer.from(signature,'base64');
 return actual.length===expected.length&&crypto.timingSafeEqual(actual,expected);
}
function validatedWebhook(config,raw,signature){
 reviewConfig(config);
 check(webhookSignatureValid(raw,signature,config.webhookKey,config.notificationUrl));
 const event=JSON.parse(raw.toString('utf8'));
 check(event.merchant_id===config.merchantId&&identifier(event.event_id)&&['payment.created','payment.updated','invoice.payment_made','refund.created','refund.updated','subscription.updated'].includes(event.type));
 // Return only references. The event payload is never proof of payment;
 // retrieve the actual payment/invoice/subscription from Square.
 return {eventId:event.event_id,type:event.type,objectId:identifier(event.data?.id)?event.data.id:null};
}
function verifyInitialPayment(config,session,payment){
 reviewConfig(config);
 const plan=planFor(session.plan);
 check(session.environment==='sandbox'&&identifier(session.orderId)&&identifier(payment?.id)&&payment.order_id===session.orderId&&payment.location_id===config.locationId);
 check(payment.status==='COMPLETED'&&exactMoney(payment.amount_money,plan.cents)&&exactMoney(payment.total_money,plan.cents));
 check(!payment.refunded_money||exactMoney(payment.refunded_money,0));
 check(!payment.refund_ids||Array.isArray(payment.refund_ids)&&payment.refund_ids.length===0);
 // For recurring plans this is INITIAL payment evidence only. No access,
 // next billing date, or renewal is inferred. Link actual paid invoice and
 // exact subscription before any future production entitlement projection.
 return {environment:'sandbox',plan:session.plan,intentId:session.intentId,paymentId:payment.id,orderId:payment.order_id,initialPaymentVerified:true,grantsAccess:false};
}
async function retrieveInitialPayment(config,session,paymentId,fetcher){
 check(identifier(paymentId));const data=await squareApi(config,fetcher)('/v2/payments/'+paymentId);
 check(data.payment?.id===paymentId);
 return verifyInitialPayment(config,session,data.payment);
}
module.exports={PLANS,checkoutBody,createSandboxCheckout,webhookSignatureValid,validatedWebhook,verifyInitialPayment,retrieveInitialPayment};
