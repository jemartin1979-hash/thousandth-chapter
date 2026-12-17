const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');

async function main() {
  const cliPackage = require.resolve('@expo/cli/package.json');
  const tar = createRequire(cliPackage)('tar');
  const { extractNpmTarballAsync } = require(path.join(path.dirname(cliPackage), 'build/src/utils/npm.js'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ttc-expo-tar8-'));
  try {
    const source = path.join(tmp, 'package');
    const archive = path.join(tmp, 'template.tgz');
    fs.mkdirSync(source);
    fs.writeFileSync(path.join(source, 'gitignore'), 'fixture');
    fs.writeFileSync(path.join(source, 'hello.txt'), 'hello');
    fs.writeFileSync(path.join(source, 'excluded.txt'), 'excluded');
    await tar.create({ file: archive, cwd: tmp, gzip: true }, ['package']);
    const out = path.join(tmp, 'out');
    const digest = await extractNpmTarballAsync(fs.createReadStream(archive), {
      cwd: out, strip: 1, name: 'TTCFixture', checksumAlgorithm: 'sha256',
      filter: entry => !entry.endsWith('excluded.txt')
    });
    assert.equal(digest, crypto.createHash('sha256').update(fs.readFileSync(archive)).digest('hex'));
    assert.equal(fs.readFileSync(path.join(out, 'hello.txt'), 'utf8'), 'hello');
    assert.equal(fs.readFileSync(path.join(out, '.gitignore'), 'utf8'), 'fixture');
    assert.equal(fs.existsSync(path.join(out, 'excluded.txt')), false);
    assert.equal(fs.existsSync(path.join(out, 'package')), false);
    console.log('PASS: Expo template extraction, checksum, path transform, strip and filter with patched tar v8');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
