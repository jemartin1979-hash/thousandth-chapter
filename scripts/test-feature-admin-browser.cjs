const fs = require('node:fs');
const assert = require('node:assert/strict');
const {chromium, webkit} = require('playwright');

const source = fs.readFileSync('app.js', 'utf8');
const css = fs.readFileSync('style.css', 'utf8');
const start = source.indexOf('function bindFeatureAvailabilityAdmin(');
const end = source.indexOf('function invitationPanel(', start);
assert.ok(start >= 0 && end > start, 'actual admin helper is available');
const helper = source.slice(start, end);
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
        console.log('PASS ' + engine.name() + ': five admin toggles, safe defaults, 375px layout, spaced actions and muted/green Save states');
      } finally { await page.close(); }
    } finally { await browser.close(); }
  }
})().catch(error => {console.error(error);process.exitCode=1;});
