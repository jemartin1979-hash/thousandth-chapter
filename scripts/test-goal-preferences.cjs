const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync('app.js', 'utf8');
const year = new Date().getFullYear();
const previousYear = year - 1;
const books = [
  {id: 'one', title: 'One', owned: true, format: 'Paperback', readings: [{finished: year + '-01-02'}, {finished: previousYear + '-01-02'}]},
  {id: 'two', title: 'Two', owned: true, format: 'Hardcover', readings: [{finished: year + '-02-02'}]}
];
const saveButton = {};
let preferencePanel = null;
const prefs = {
  elements: {physical: {}, reading: {}},
  get isConnected() { return preferencePanel !== null; },
  querySelector: selector => selector === 'button' ? saveButton : null
};
const selects = {'#year': {value: String(year)}, '#goalContent': {}, '#ownershipForm': {}, '#annualForm': {}, '#goalPreferences': prefs};
const heading = {after(panel) {
  preferencePanel = panel;
  for (const name of ['physical', 'reading']) {
    assert.match(panel.innerHTML, new RegExp('<input type="checkbox" name="' + name + '"'));
    prefs.elements[name].checked = false;
  }
}};
const nav = {querySelectorAll: () => []};
let page = '';
const app = {
  get innerHTML() { return page; },
  set innerHTML(value) {
    page = value;
    preferencePanel = null;
    selects['#year'].value = String(year);
  },
  append() {}
};
const $ = id => ({'#app': app, '#app h2': heading, '#nav': nav}[id] || selects[id]);
const noop = () => {};
let saveSucceeds = true;
const context = vm.createContext({
  books, yearNow: year, tab: 'goals', settings: {ownershipGoal: 1000, goals: {[year]: 50, [previousYear]: 20}}, $,
  document: {querySelector: $, querySelectorAll:()=>[], createElement: () => ({})}, cloudUser:null, clone: structuredClone,
  bar: () => '', dashIcon: () => '', cover: () => '', esc: String, genrePie: () => '', bookRow: book => book.title,
  toast: noop, applyTheme: noop, updateOfflineReview: noop, status: noop, cloudStatus: '',
  async commit({refreshView = true} = {}) {
    if (saveSucceeds && refreshView) run('render()');
    return saveSucceeds;
  }
});
selects['header small'] = {};
for (const name of ['library', 'add', 'more', 'cloudPanel', 'profilePanel', 'invitationPanel', 'appearancePanel', 'homeCustomizationPanel', 'bulkPanel',
  'importPanel', 'coverPanel', 'healthPanel', 'updatePanel', 'pushPanel', 'connectedLibrariesPanel', 'feedbackPanel', 'organizeMore']) context[name] = noop;
function part(start, end) { return source.slice(source.indexOf(start), source.indexOf(end)); }
function run(code) { return vm.runInContext(code, context); }
run(part('const owned=', 'function valueCard(') + part('function render(){', 'function go(') +
  part('const defaultHomeTiles=', 'function bookRow(') + part('function libraryMatches(', 'function library(){') + part('function normalizedGenre(', 'function showGenre(') + part('function goals(){', 'function downloadFile(') +
  part('function goalPreferencesPanel(){', 'async function findMissingCover('));
run('homeCustomizationPanel=()=>{}'); // Real customization is covered by the dedicated Home browser and unit tests.

function openGoals(physical, reading) {
  run("tab = 'goals'; render()");
  assert.match(nav.innerHTML, /data-tab="goals"/);
  assert.match(app.innerHTML, /Library Milestone/);
  assert.match(app.innerHTML, /Annual Reading Challenge/);
  assert.match(preferencePanel.innerHTML, /Show on Home Screen/i);
  assert.equal(prefs.elements.physical.checked, physical);
  assert.equal(prefs.elements.reading.checked, reading);
}
async function submit(physical, reading) {
  prefs.elements.physical.checked = physical;
  prefs.elements.reading.checked = reading;
  await prefs.onsubmit({target: prefs, currentTarget: prefs, preventDefault() {}});
}
function checkHome(physical, reading) {
  run("tab = 'home'; render()");
  assert.equal(app.innerHTML.includes('Journey to'), physical);
  assert.equal(app.innerHTML.includes(year + ' Reading Challenge'), reading);
  assert.ok(app.innerHTML.includes('Owned'));
  assert.equal(preferencePanel, null);
}

(async () => {
  openGoals(true, true); // Older accounts without either preference show both goals on Home.
  checkHome(true, true);
  for (const [physical, reading] of [[false, true], [true, false], [false, false], [true, true]]) {
    run("tab = 'goals'; render()");
    selects['#year'].value = String(previousYear);
    selects['#year'].onchange();
    await submit(physical, reading);
    assert.equal(selects['#year'].value, String(previousYear));
    assert.match(selects['#goalContent'].innerHTML, />1 \/ 20</);
    checkHome(physical, reading);
    openGoals(physical, reading);
    assert.match(app.innerHTML, />2 \/ 1000</);
    assert.match(selects['#goalContent'].innerHTML, />2 \/ 50</);
  }
  selects['#year'].value = String(previousYear);
  selects['#year'].onchange();
  saveSucceeds = false;
  await submit(false, false);
  assert.equal(selects['#year'].value, String(previousYear));
  assert.equal(saveButton.disabled, false);
  assert.equal(context.settings.physicalGoalEnabled, true);
  assert.equal(context.settings.readingChallengeEnabled, true);
  assert.equal(prefs.elements.physical.checked, true);
  assert.equal(prefs.elements.reading.checked, true);
  // Saved years with no readings and past years with reading history retain distinct states.
  context.settings.goals[previousYear-1]=25;
  openGoals(true,true);
  selects['#year'].value=String(previousYear-1);selects['#year'].onchange();
  assert.match(selects['#goalContent'].innerHTML, />0 \/ 25</);
  delete context.settings.goals[previousYear];
  selects['#year'].value=String(previousYear);selects['#year'].onchange();
  assert.match(selects['#goalContent'].innerHTML,/No goal recorded/);
  delete context.settings.goals[year];checkHome(true,true);
  assert.match(app.innerHTML,/Set Your .* Reading Goal/);
  assert.equal(context.settings.goals[previousYear-1],25);
  page = ''; preferencePanel = null;
  run("tab = 'more'; render()");
  assert.equal(preferencePanel, null, 'Manage no longer contains the Home visibility controls');
  console.log('PASS: Goals controls Home visibility, remains accessible, retains history and selected year, and restores checkboxes on save failure');
})().catch(error => { console.error(error); process.exitCode = 1; });
