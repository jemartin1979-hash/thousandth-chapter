const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const lock = require('../package-lock.json').packages;
for (const [name, version] of Object.entries({
  plist: '5.0.1',
  'css-what': '8.1.0',
  glob: '14.0.6',
  minimatch: '11.0.10',
})) {
  assert.equal(lock['node_modules/' + name]?.version, version, name + ' security override drift');
}

// Xcode's existing CommonJS simple-plist consumer must still read and write.
const simplePlist = require('simple-plist');
const plist = require('plist');
const data = { CFBundleIdentifier: 'com.example.fixture', Enabled: true, Values: ['one', 2] };
assert.deepEqual(simplePlist.parse(simplePlist.stringify(data)), data);
assert.deepEqual(plist.parseBinary(plist.buildBinary(data)), data);
assert.equal(typeof require('xcode').project, 'function');
assert.equal(typeof require('@expo/config-plugins').withInfoPlist, 'function');

// react-native-svg's CSS selector dependency must preserve basic matching.
const { Element } = require('domhandler');
const cssSelect = require('css-select');
const cssWhat = require('css-what');
const rect = new Element('rect', { class: 'accent', id: 'fixture' });
const pathNode = new Element('path', { class: 'other' });
assert.deepEqual(cssSelect.selectAll('rect.accent#fixture', [rect, pathNode], { xmlMode: true }), [rect]);
assert.equal(cssSelect.is(pathNode, 'rect.accent', { xmlMode: true }), false);
assert.equal(cssWhat.stringify(cssWhat.parse('rect.accent')), 'rect.accent');

// Expo's glob and minimatch integrations must retain CommonJS and path semantics.
const { globSync } = require('glob');
const { minimatch, escape } = require('minimatch');
assert.equal(minimatch('book[1].json', escape('book[1].json')), true);
assert.equal(minimatch('book1.json', escape('book[1].json')), false);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ttc-dependency-smoke-'));
try {
  fs.mkdirSync(path.join(temp, 'nested'));
  fs.mkdirSync(path.join(temp, 'ignored'));
  fs.writeFileSync(path.join(temp, 'nested', 'book.json'), '{}');
  fs.writeFileSync(path.join(temp, 'ignored', 'dummy.json'), '{}');
  assert.deepEqual(globSync('**/*.json', { cwd: temp, nodir: true, ignore: 'ignored/**' }).map(f => f.replaceAll('\\', '/')), ['nested/book.json']);
} finally {
  fs.rmSync(temp, { force: true, recursive: true });
}
console.log('PASS patched dependency versions, plist/Xcode CommonJS, SVG CSS matching, glob and minimatch behavior.');
