const fs = require('node:fs');
const assert = require('node:assert/strict');
const {chromium, webkit} = require('playwright');

const source = fs.readFileSync('app.js', 'utf8');
const css = fs.readFileSync('style.css', 'utf8');
const start = source.indexOf('function bindFeatureAvailabilityAdmin(');
const end = source.indexOf('function invitationPanel(', start);
assert.ok(start >= 0 && end > start, 'actual admin helper is available');
const helper = source.slice(start, end);
const invitationEnd = source.indexOf('function isBetaOwner(', end);
assert.ok(invitationEnd > end, 'actual Admin Panel renderer is available');
const invitationHelper = source.slice(end, invitationEnd);
const themeSource = source.match(/^const themes=.*$/m)[0];
const lavender = new Function(themeSource + ';return themes.Lavender')();

(async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({viewport:{width:375, height:812}});
      try {
        await page.setContent('<!doctype html><html><body><main id="app"><section class="card"><h3>Admin Panel</h3><section id="featureControls"></section></section></main></body></html>');
        await page.addStyleTag({content:css});
        await page.evaluate(colors => {
          ['--green','--gold','--paper','--ink','--card','--headerInk'].forEach((key, index) => document.documentElement.style.setProperty(key, colors[index]));
        }, lavender);
        await page.addScriptTag({content:`
          const user={uid:'owner',emailVerified:true},auth={currentUser:user};
          let availability={flags:{emailPassword:true,google:true,apple:true,facebook:false,replacementLookup:false},revision:0};
          const isBetaOwner=value=>value?.uid==='owner'&&value.emailVerified===true;
          const currentFeatureAvailability=()=>structuredClone(availability);
          const acceptFeatureAvailability=value=>{availability=structuredClone(value);return currentFeatureAvailability()};
          const subscribeFeatureAvailability=()=>()=>{};
          ${helper}
          window.adminFeatures=bindFeatureAvailabilityAdmin(document.querySelector('#featureControls'),{
            user,current:()=>true,request:async data=>{
              if(data.action!=='getFeatureAvailability')throw Error('This layout fixture only reads settings');
              return currentFeatureAvailability();
            }
          });
        `});
        await page.evaluate(() => window.adminFeatures.refresh());
        const panel = page.locator('#featureControls');
        assert.equal(await panel.getByRole('heading', {name:'Feature Availability', exact:true}).count(), 1);
        assert.deepEqual((await panel.locator('label').allTextContents()).map(value => value.trim()),
          ['Email / Password','Google','Apple','Facebook','Replacement Value Lookup']);
        const checkboxes = panel.getByRole('checkbox');
        assert.equal(await checkboxes.count(), 5);
        assert.deepEqual(await checkboxes.evaluateAll(inputs => inputs.map(input => input.checked)), [true,true,true,false,false]);
        assert.ok((await checkboxes.evaluateAll(inputs => inputs.map(input => input.disabled))).every(value => !value));

        const save = panel.getByRole('button', {name:'Save Feature Settings', exact:true});
        const refresh = panel.getByRole('button', {name:'Refresh Settings', exact:true});
        const appearance = () => save.evaluate(button => ({fill:getComputedStyle(button).backgroundColor, opacity:Number(getComputedStyle(button).opacity)}));
        assert.equal(await save.isDisabled(), true);
        assert.notEqual((await appearance()).fill, 'rgb(33, 122, 61)', engine.name() + ' unchanged Save is muted');
        assert.ok((await appearance()).opacity < 1);
        assert.equal(await refresh.isEnabled(), true);
        const layout = await panel.locator('.row').evaluate(row => {
          const boxes = [...row.querySelectorAll('button')].map(button => {const r=button.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}});
          const style = getComputedStyle(row);
          return {boxes, display:style.display, wrap:style.flexWrap, gap:parseFloat(style.gap), pageWidth:document.documentElement.clientWidth, scrollWidth:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)};
        });
        assert.equal(layout.display, 'flex');
        assert.equal(layout.wrap, 'wrap');
        assert.ok(layout.gap >= 8, 'Save and Refresh retain comfortable action spacing');
        assert.ok(layout.scrollWidth <= layout.pageWidth, engine.name() + ' no horizontal page overflow at 375px');
        for (const box of layout.boxes) assert.ok(box.x >= 0 && box.x + box.width <= 375, 'action stays inside phone width');
        const [first, second] = layout.boxes;
        const separation = Math.abs(first.y - second.y) < 2 ? second.x - first.x - first.width : second.y - first.y - first.height;
        assert.ok(separation >= 8, 'wrapped or inline actions do not touch or overlap');

        await panel.getByLabel('Facebook', {exact:true}).check();
        assert.equal(await save.isEnabled(), true);
        assert.equal((await appearance()).fill, 'rgb(33, 122, 61)', engine.name() + ' changed Save uses approved literal green');
        await panel.getByLabel('Facebook', {exact:true}).uncheck();
        assert.equal(await save.isDisabled(), true);
        assert.notEqual((await appearance()).fill, 'rgb(33, 122, 61)');
        await page.locator('#app').evaluate(app => app.replaceChildren());
        await page.addScriptTag({content:`
          const $=selector=>document.querySelector(selector),cloudUser=user,sdk={getApp:()=>({})};
          const normalizedEmail=value=>String(value).trim().toLowerCase();
          window.confirm=message=>{window.adminConfirmation=message;return true};
          window.planWrites=[];window.plan='lifetime';
          window.adminApi=async data=>{
            if(data.action==='planCounts'){
              const counts={free:0,monthly:0,annual:0,lifetime:1};
              counts[window.plan]++;return counts;
            }
            if(data.action==='setMemberPlan'){window.planWrites.push(data);window.plan=data.plan;return {plan:data.plan}}
            if(data.action==='getFeatureAvailability')return currentFeatureAvailability();
            if(data.action==='list')return {mode:'invite',next:'',requests:[{email:'request@example.test'}],roster:[{email:'roster@example.test',status:'approved'}],entries:[
              {email:'invited@example.test',status:'pending',platforms:['web'],emailStatus:'sent'},
              {email:'revoked@example.test',status:'revoked',hasAccount:true,platforms:['ios'],emailStatus:'sent'},
              {email:'accepted@example.test',status:'accepted',platforms:['android'],emailStatus:'sent'}
            ]};
            if(data.action==='members')return {next:'',members:[
              {uid:'owner',email:'owner@example.test',owner:true,enabled:true,subscription:{plan:'lifetime'},profile:{firstName:'James',lastName:'Reader',photo:''}},
              {uid:'enabled',email:'enabled@example.test',enabled:true,subscription:{plan:window.plan,revision:'a'.repeat(64)},profile:{firstName:'Alex',lastName:'Books',photo:'https://tracker.invalid/unsafe'}},
              {uid:'disabled',email:'disabled@example.test',enabled:false,restorable:true,profile:null,subscription:{plan:'free'}}
            ]};
            if(data.action==='approve')return new Promise(resolve=>{window.finishAdminApproval=()=>resolve({})});
            throw Error('Unexpected fixture action: '+data.action);
          };
          async function firebaseModule(){return {getFunctions:()=>({}),httpsCallable:()=>async data=>({data:await window.adminApi(data)})}};
          ${source.slice(source.indexOf('function profilePhotoValid('),source.indexOf('function resizeProfilePhoto('))}
          ${invitationHelper}
          invitationPanel();window.adminPanel=document.querySelector('#app > .card');
        `});
        await page.evaluate(() => window.adminPanel._loadBeta());
        const admin=page.locator('#app > .card');
        const people=admin.locator('[data-members] .beta-member-profile');
        assert.equal(await people.count(),3);
        assert.match(await people.nth(0).innerText(),/James Reader/);
        assert.equal(await people.nth(0).locator('.profile-avatar').textContent(),'JR');
        assert.equal(await people.nth(1).locator('img').count(),0);
        assert.equal(await people.nth(1).locator('.profile-avatar').textContent(),'AB');
        assert.match(await people.nth(2).innerText(),/disabled@example.test/);
        assert.match(await people.nth(2).innerText(),/Access disabled/);
        assert.equal(await people.nth(2).locator('.profile-avatar').count(),0);
        await page.evaluate(async()=>{
          const canvas=document.createElement('canvas');canvas.width=canvas.height=8;
          const ctx=canvas.getContext('2d');ctx.fillStyle='#553383';ctx.fillRect(0,0,8,8);
          const original=window.adminApi;
          window.adminApi=async data=>{
            const result=await original(data);
            if(data.action==='members'){
              result.members[1].profile={firstName:'Alex',lastName:'Books',photo:canvas.toDataURL('image/jpeg')};
              result.members[1].email='longmailbox'.repeat(5)+'@example.test';
            }
            return result;
          };
          await window.adminPanel._loadBeta();
        });
        await people.nth(1).locator('img').evaluate(img=>img.decode());
        assert.match(await people.nth(1).innerText(),/Alex Books/);
        assert.match(await people.nth(1).innerText(),/longmailbox/);
        assert.match(await people.nth(1).innerText(),/Approved/);
        assert.ok(await people.evaluateAll(rows=>rows.every(row=>row.scrollWidth<=row.clientWidth+1 && row.getBoundingClientRect().right<=innerWidth)));
        for(const width of [320,375,768]){
          await page.setViewportSize({width,height:812});
          assert.ok(await people.nth(1).evaluate(el=>{
            const name=el.querySelector('.member-heading strong'),badge=el.querySelector('[data-account-plan]');
            const saved=name.textContent;name.textContent='A Very Long Example Display Name';
            const a=name.getBoundingClientRect(),b=badge.getBoundingClientRect(),right=el.getBoundingClientRect().right;
            name.textContent=saved;
            return b.height<=parseFloat(getComputedStyle(name).lineHeight)&&Math.abs(a.top-b.top)<1&&Math.abs(b.right-right)<2&&b.left>=a.right&&right<=innerWidth;
          }),String(width));
        }
        await page.setViewportSize({width:375,height:812});
        const plan=admin.locator('select[data-change-plan]');
        const updatePlan=admin.getByRole('button',{name:'Update Plan',exact:true});
        const totals=admin.locator('[data-plan-counts]');
        assert.equal(await plan.count(),1,'Only the editable account has controls');
        assert.deepEqual(await plan.locator('option').allTextContents(),['Free Limited','Monthly Premium','Annual Premium','Lifetime Premium']);
        assert.equal(await plan.inputValue(),'lifetime');
        assert.match(await totals.innerText(),/Free Accounts · 0 of 2 enabled/);
        assert.match(await people.nth(2).innerText(),/No saved profile/);
        assert.equal(await updatePlan.isDisabled(),true);
        await page.evaluate(()=>{window.confirm=message=>{window.adminConfirmation=message;return false}});
        await plan.selectOption('free');
        await updatePlan.click();
        assert.match(await page.evaluate(()=>window.adminConfirmation),/Lifetime Premium → Free Limited[\s\S]*sync will stop/);
        assert.equal(await plan.inputValue(),'lifetime');
        assert.equal(await page.evaluate(()=>window.planWrites.length),0);
        await page.evaluate(()=>{window.confirm=message=>{window.adminConfirmation=message;return true}});
        for(const choice of ['monthly','annual','free','lifetime']){
          await plan.selectOption(choice);
          await updatePlan.click();
          await page.waitForFunction(value=>document.querySelector('[data-change-plan]')?.dataset.changePlan===value&&
            document.querySelector('[data-status]').textContent.includes('Plan updated'),choice);
          const sent=await page.evaluate(()=>window.planWrites.at(-1));
          assert.equal(sent.uid,'enabled');
          assert.equal(sent.plan,choice);
          assert.equal(sent.revision,'a'.repeat(64));
          assert.deepEqual(Object.keys(sent).sort(),['action','email','plan','revision','uid']);
          assert.ok((await totals.innerText()).includes('Free Accounts · '+(choice==='free'?1:0)+' of 2 enabled'));
          assert.equal(await updatePlan.isDisabled(),true);
        }
        await page.evaluate(async()=>{
          const original=window.adminApi;
          window.adminApi=async data=>{
            if(['list','getFeatureAvailability','planCounts'].includes(data.action))throw Error('offline');
            const result=await original(data);
            if(data.action==='members'){
              result.members[1].subscription={plan:'annual',storeManaged:true};
              result.members[1].profile.photo='data:image/jpeg;base64,AAAA';
              result.members[2].subscription=null;
            }
            return result;
          };
          await window.adminPanel._loadBeta();
          window.adminApi=original;
        });
        assert.match(await people.nth(1).innerText(),/Alex Books/);
        await page.waitForFunction(()=>document.querySelectorAll('[data-members] .profile-avatar')[1]?.textContent==='AB');
        assert.match(await admin.locator('[data-members]').innerText(),/Managed by Apple or Google/);
        assert.match(await admin.locator('[data-members]').innerText(),/Plan unavailable/);
        assert.match(await totals.innerText(),/unavailable/);
        assert.equal(await plan.count(),0);
        await page.evaluate(()=>window.adminPanel._loadBeta());
        await page.setViewportSize({width:320,height:640});
        assert.ok(await admin.locator('[data-members] .card').evaluateAll(rows=>rows.every(row=>row.scrollWidth<=row.clientWidth+1 && row.getBoundingClientRect().right<=innerWidth)));
        await page.setViewportSize({width:375,height:812});
        console.log('PASS '+engine.name()+': photos, offline sections, plan badges and totals, confirmation, cancel, owner and store protection, four plan changes');
        async function assertDecisionLabels(labels,color){
          for(const label of labels){
            await admin.locator('.admin-picker').selectOption({index:['Approve','Decline','Remove Pending Approval','Approve Tester Email'].includes(label)?1:['Approve Verified Tester','Cancel Invitation'].includes(label)?2:0});
            const buttons=admin.getByRole('button',{name:label,exact:true});
            assert.ok(await buttons.count()>0,'Actual '+label+' control is rendered');
            assert.ok((await buttons.evaluateAll(nodes=>nodes.map(button=>({disabled:button.matches(':disabled'),color:getComputedStyle(button).backgroundColor})))).every(state=>!state.disabled&&state.color===color),engine.name()+' '+label+' uses its enabled decision color');
          }
        }
        const positive=['Approve','Approve Tester Email','Approve Verified Tester','Restore App Access'];
        const negative=['Decline','Remove Pending Approval','Cancel Invitation','Revoke App Access'];
        await assertDecisionLabels(positive,'rgb(33, 122, 61)');
        await assertDecisionLabels(negative,'rgb(165, 44, 54)');
        assert.ok(!['rgb(33, 122, 61)','rgb(165, 44, 54)'].includes(await admin.getByRole('button',{name:'Refresh List',exact:true}).evaluate(button=>getComputedStyle(button).backgroundColor)),'Refresh stays neutral');
        await admin.locator('.admin-picker').selectOption({index:1});
        await admin.getByRole('button',{name:'Approve',exact:true}).click();
        await page.waitForFunction(() => typeof window.finishAdminApproval==='function');
        assert.match(await page.evaluate(()=>window.adminConfirmation),/Approve app access for request@example\.test/,'Existing approval confirmation is preserved');
        const busyDecisions=await admin.locator('button[data-confirm-action],button[data-destructive-action]').evaluateAll(nodes=>nodes.map(button=>({disabled:button.matches(':disabled'),fill:getComputedStyle(button).backgroundColor,opacity:Number(getComputedStyle(button).opacity)})));
        assert.ok(busyDecisions.length>0&&busyDecisions.every(button=>button.disabled&&button.opacity<1&&!['rgb(33, 122, 61)','rgb(165, 44, 54)'].includes(button.fill)),'All decisions are disabled and muted during approval');
        await page.evaluate(() => window.finishAdminApproval());
        await page.waitForFunction(() => document.querySelector('#app > .card [data-status]').textContent==='Tester status updated.');
        await assertDecisionLabels(positive,'rgb(33, 122, 61)');
        await assertDecisionLabels(negative,'rgb(165, 44, 54)');
        console.log('PASS ' + engine.name() + ': five admin toggles, safe defaults, 375px layout, spaced actions, green approvals, red declines and muted pending decisions');
      } finally { await page.close(); }
    } finally { await browser.close(); }
  }
})().catch(error => {console.error(error);process.exitCode=1;});
