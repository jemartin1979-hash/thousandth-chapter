const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const source=fs.readFileSync('app.js','utf8'),css=fs.readFileSync('style.css','utf8');
const start=source.indexOf('const loanStatusLabels='),end=source.indexOf('function connectedBookRow(',start);
const client=source.slice(start,end);
const mock="\nconst modal=document.querySelector('#modal'),cloudUser={uid:'fixture'},auth={currentUser:{uid:'fixture'}},cloudReady=true;\nconst media=b=>b.format==='eBook'?'ebook':'physical';\nconst today=()=> '2026-12-08',uid=()=> 'test-request-0001',toast=()=>{};\nconst closeModal=()=>{modal.close();modal.classList.remove('book-dialog')};\nconst bookDialogLayout=()=>{modal.classList.add('book-dialog');const content=document.createElement('div');content.className='book-scroll';while(modal.children.length>1)content.append(modal.children[1]);modal.append(content);if(!modal.open)modal.showModal()};\nwindow.confirm=()=>true;\nwindow.calls=[];\nlet loan={id:'fixture-id',revision:1,direction:'lending',status:'requested',otherEmail:'reader@example.org',book:{title:'A very long book title for testing the lending layout on a small device',author:'Author Name',format:'Hardcover'},requestedAt:1796742000000,updatedAt:1796742000000,dueDate:''};\nconst borrowing={...loan,id:'borrowed-id',direction:'borrowing',status:'active',otherEmail:'owner@example.org',overdue:true,dueDate:'2026-12-07'};\nasync function connectionCall(data,owner){\n window.calls.push(data);\n if(owner!=='fixture')throw Error('Wrong owner');\n if(data.action==='loanList')return {loans:[data.direction==='lending'?loan:borrowing],next:''};\n if(data.action==='loanApprove')loan={...loan,status:'approved',revision:2};\n else if(data.action==='loanHandover')loan={...loan,status:'active',revision:3,dueDate:data.dueDate,handedOverAt:1796742000000};\n else if(data.action==='loanConfirmReturn')loan={...loan,status:'returned',revision:4,returnedAt:1796828400000};\n else if(data.action==='loanReturnRequest'){borrowing.status='returnPending';borrowing.overdue=false;borrowing.revision++}\n else throw Error('Unexpected action');\n return {status:loan.status};\n}\nopenLending('lending');\n";

async function test(browser,platform){
 const page=await browser.newPage({viewport:{width:320,height:530},isMobile:true});
 try{
  await page.setContent('<!doctype html><html class="native-'+platform+'"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><dialog id="modal"></dialog></body></html>');
  await page.addStyleTag({content:css});
  await page.addScriptTag({content:client+"\n"+mock});
  const btn=name=>page.getByRole('button',{name,exact:true});
  await page.getByText('Awaiting approval',{exact:true}).waitFor();
  assert.ok(await btn('Approve').isEnabled());
  assert.equal(await btn('Approve').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(33, 122, 61)','Loan approval is affirmative green');
  assert.equal(await btn('Decline').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(165, 44, 54)','Loan decline is destructive red');
  assert.equal(await btn('Withdraw Request').count(),0);
  await btn('Approve').click();
  await page.getByText('Approved · awaiting handover',{exact:true}).waitFor();
  assert.equal(await btn('Confirm Handover').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(33, 122, 61)');
  assert.equal(await btn('Cancel Loan').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(165, 44, 54)');
  await page.locator('.loan-card input[type=date]').fill('2026-12-12');
  await btn('Confirm Handover').click();
  await page.getByText('On loan',{exact:true}).waitFor();
  assert.ok((await page.locator('.loan-card').innerText()).includes('2026-12-12'));
  const handover=await page.evaluate(()=>window.calls.find(x=>x.action==='loanHandover'));
  assert.equal(handover.revision,2);assert.equal(handover.dueDate,'2026-12-12');
  assert.ok(await btn('Confirm Book Returned').isEnabled());
  await btn('Confirm Book Returned').click();
  await page.getByText('Returned',{exact:true}).waitFor();
  await page.locator('[data-loan-filter]').selectOption('history');
  assert.equal(await page.locator('.loan-card').count(),1);
  await page.locator('[data-loan-filter]').selectOption('open');
  assert.equal(await page.locator('.loan-card').count(),0);
  await page.locator('[data-loan-filter]').selectOption('all');
  await btn('Borrowing').click();
  await page.getByText('On loan · Overdue',{exact:true}).waitFor();
  assert.equal(await btn('Confirm Book Returned').count(),0);
  await btn('Report Book Returned').click();
  await page.getByText('Return reported · awaiting confirmation',{exact:true}).waitFor();
  assert.equal(await btn('Report Book Returned').count(),0);
  const actions=await page.locator('.loan-history-actions').evaluate(el=>{const rect=x=>{const r=x.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right}};return {row:rect(el),a:rect(el.querySelector('[data-loan-refresh]')),b:rect(el.querySelector('[data-loan-clear]'))}});
  assert.ok(Math.abs(actions.a.y-actions.b.y)<=1&&Math.abs(actions.a.w-actions.b.w)<=1&&Math.abs(actions.a.h-actions.b.h)<=1&&actions.b.x-actions.a.right>=9&&Math.abs((actions.a.x+actions.b.right)/2-(actions.row.x+actions.row.w/2))<=1,JSON.stringify(actions));
  const overflow=await page.locator('.loan-page').evaluate(el=>el.scrollWidth-el.clientWidth);
  assert.ok(overflow<=2,'Loan dialog must not overflow horizontally');
  await btn('Close').click();
  assert.equal(await page.locator('#modal').evaluate(el=>el.open),false);
  console.log('PASS '+browser.browserType().name()+' '+platform+': loan approvals, due date, handover, return, history and mobile layout');
 }finally{await page.close()}
}
(async()=>{for(const [engine,platform] of [[chromium,'android'],[webkit,'ios']]){const browser=await engine.launch();try{await test(browser,platform)}finally{await browser.close()}}})().catch(e=>{console.error(e);process.exitCode=1});
