// Fail fast if a newly tracked app test is absent from the npm test command.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const files = execFileSync('git', ['ls-files', '-z', '--', '.'], {cwd: root, encoding: 'utf8'}).split('\0').filter(Boolean);
const {scripts} = JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
const names = files.filter(p => !p.startsWith('original/') && !p.startsWith('node_modules/') &&
  (/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(p) || /(?:^|\/)test-[\w.-]+\.[cm]?[jt]sx?$/.test(p)));
const commands = scripts.test.split(/\s*&&\s*/);
const omitted = names.filter(p => !commands.some(command => command.trim().split(/\s+/).includes(p)));
if (names.length === 0) throw Error('No tracked regression tests found; refusing to pass an empty suite.');
if (omitted.length) throw Error('Tracked tests missing from npm test. Register the test in the suite or explicitly review the runner architecture:\n' + omitted.join('\n'));
console.log('PASS: all ' + names.length + ' tracked convention-named regression tests are registered.');
