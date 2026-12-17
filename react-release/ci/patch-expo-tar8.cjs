// Keep the audited tar v8 dependency; adapt the pinned Expo SDK 54 caller.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const cliPackage = require.resolve('@expo/cli/package.json', { paths: [path.resolve(__dirname, '..')] });
const cliRequire = createRequire(cliPackage);
const cliVersion = require(cliPackage).version;
const tarVersion = cliRequire('tar/package.json').version;
if (cliVersion !== '54.0.28' || tarVersion !== '8.0.2') {
  throw new Error('Review Expo tar compatibility patch for CLI ' + cliVersion + ', tar ' + tarVersion);
}
const file = path.join(path.dirname(cliPackage), 'build/src/utils/npm.js');
const oldCode = `    const transformStream = new (_stream()).PassThrough();
    transformStream.on('data', (chunk)=>{
        hash.update(chunk);
    });
    await pipeline(stream, transformStream, (0, _tar().extract)({
        cwd,
        filter,
        onentry: (0, _createFileTransform.createEntryResolver)(name),
        strip: strip ?? 1
    }, fileList));`;
const newCode = `    const input = (async function* () {
        for await (const chunk of stream) {
            hash.update(chunk);
            yield chunk;
        }
    })();
    await (0, _tar().extract)({
        input,
        cwd,
        filter,
        onEntry: (0, _createFileTransform.createEntryResolver)(name),
        strip: strip ?? 1
    }, fileList);`;
const source = fs.readFileSync(file, 'utf8');
if (source.split(newCode).length === 2 && !source.includes(oldCode)) {
  console.log('Expo tar v8 compatibility patch already applied.');
} else if (source.split(oldCode).length === 2 && !source.includes(newCode)) {
  const patched = source.replace(oldCode, newCode);
  new (require('node:vm').Script)(patched, { filename: file });
  fs.writeFileSync(file, patched);
  console.log('Applied pinned Expo tar v8 compatibility patch.');
} else {
  throw new Error('Expo tar extraction implementation changed; refusing to patch blindly.');
}
