'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const crypto=require('node:crypto');
const {PLANS,checkoutBody,createSandboxCheckout,webhookSignatureValid,validatedWebhook,verifyInitialPayment,retrieveInitialPayment}=require('./square-sandbox.cjs');
const config={mode:'sandbox',locationId:'TEST_LOCATION',merchantId:'TEST_MERCHANT',token:'test-token-not-a-secret',
 returnUrl:'https://ttc-square-review.workers.dev/purchase/return',variations:{monthly:'V_MONTH',annual:'V_YEAR'},webhookKey:'fixture-key',notificationUrl:'https://fixture.example/square'};
const intent={id:'12345678-1234-4123-8123-123456789012',environment:'sandbox',accountVerified:true,state:'created',plan:'annual'};
const money=(amount)=>({amount,currency:'USD'});
const variation=(id,cadence,amount)=>({object:{id,type:'SUBSCRIPTION_PLAN_VARIATION',subscription_plan_variation_data:{phases:[{cadence,ordinal:0,pricing:{type:'STATIC',price_money:money(amount)}}]}}});
const response=data=>({ok:true,json:async()=>data});
test('exact pricing for every plan; idempotency and no card details',()=>{
 assert.deepEqual(Object.values(PLANS).map(p=>p.cents),[399,3999,9999]);
 for(const [plan,p] of Object.entries(PLANS)){
  const body=checkoutBody(config,{...intent,plan},config.variations[plan]);
  assert.deepEqual(body.quick_pay.price_money,money(p.cents));assert.equal(body.idempotency_key,intent.id);
  assert.equal(body.checkout_options.subscription_plan_id,config.variations[plan]);
  assert.equal(body.checkout_options.allow_tipping,false);
  assert(!JSON.stringify(body).includes(config.token));
 }
 assert.throws(()=>checkoutBody({...config,mode:'production'},intent,'V_YEAR'));
 assert.throws(()=>checkoutBody(config,{...intent,accountVerified:false},'V_YEAR'));
 assert.throws(()=>checkoutBody(config,{...intent,plan:'free'},null));
});
test('recurring catalog verified; sandbox endpoint and link host only, no automatic retries or redirects',async()=>{
 const calls=[];const fake=async(url,options)=>{
  calls.push([url,options]);
  return response(calls.length===1?variation('V_YEAR','ANNUAL',3999):{payment_link:{id:'LINK_1',order_id:'ORDER_1',url:'https://sandbox.square.link/u/test'}});
 };
 const session=await createSandboxCheckout(config,intent,fake);
 assert.equal(session.orderId,'ORDER_1');assert.equal(calls.length,2);
 assert(calls.every(([url,request])=>url.startsWith('https://connect.squareupsandbox.com/v2/')&&request.redirect==='error'));
 assert.equal(JSON.parse(calls[1][1].body).quick_pay.price_money.amount,3999);
 let n=0;await assert.rejects(()=>createSandboxCheckout(config,intent,async()=>{n++;return response(variation('V_YEAR','ANNUAL',1));}));assert.equal(n,1);
 await assert.rejects(()=>createSandboxCheckout(config,{...intent,plan:'lifetime'},async()=>response({payment_link:{id:'L',order_id:'O',url:'https://square.link/u/production'}})));
});
test('raw webhook HMAC, exact URL, merchant, body and event must match',()=>{
 const raw=Buffer.from(JSON.stringify({merchant_id:'TEST_MERCHANT',event_id:'event-1',type:'payment.updated',data:{id:'PAY_1'}}));
 const sign=(r,url=config.notificationUrl)=>crypto.createHmac('sha256',config.webhookKey).update(url).update(r).digest('base64');
 assert(webhookSignatureValid(raw,sign(raw),config.webhookKey,config.notificationUrl));
 assert.deepEqual(validatedWebhook(config,raw,sign(raw)),{eventId:'event-1',type:'payment.updated',objectId:'PAY_1'});
 assert(!webhookSignatureValid(raw,sign(raw,'https://wrong.example'),config.webhookKey,config.notificationUrl));
 assert(!webhookSignatureValid(Buffer.concat([raw,Buffer.from(' ')]),sign(raw),config.webhookKey,config.notificationUrl));
 const foreign=Buffer.from(raw.toString().replace('TEST_MERCHANT','OTHER'));
 assert.throws(()=>validatedWebhook(config,foreign,sign(foreign)));
 assert.throws(()=>validatedWebhook(config,raw,'fake'));
});
test('provider-verified initial payment only; reject unpaid, wrong account/order, price, currency and refunds',async()=>{
 const session={environment:'sandbox',plan:'annual',intentId:intent.id,orderId:'ORDER_1'};
 const payment={id:'PAY_1',location_id:'TEST_LOCATION',order_id:'ORDER_1',status:'COMPLETED',amount_money:money(3999),total_money:money(3999),refunded_money:money(0)};
 const evidence=verifyInitialPayment(config,session,payment);assert.equal(evidence.initialPaymentVerified,true);assert.equal(evidence.grantsAccess,false);
 for(const changed of [{status:'PENDING'},{order_id:'ORDER_OTHER'},{location_id:'OTHER'},{amount_money:money(1)},{total_money:{amount:3999,currency:'CAD'}},{refunded_money:money(10)},{refund_ids:['REFUND']}])
  assert.throws(()=>verifyInitialPayment(config,session,{...payment,...changed}));
 assert.throws(()=>verifyInitialPayment(config,{...session,environment:'production'},payment));
 const got=await retrieveInitialPayment(config,session,'PAY_1',async(url,request)=>{assert(url.endsWith('/v2/payments/PAY_1'));assert.equal(request.method,'GET');return response({payment});});
 assert.deepEqual(got,evidence);
 await assert.rejects(()=>retrieveInitialPayment(config,session,'PAY_OTHER',async()=>response({payment})));
});
