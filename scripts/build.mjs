import {mkdir,copyFile} from 'node:fs/promises';
await mkdir('dist',{recursive:true});
for(const f of ['index.html','app.js','style.css','sw.js','manifest.json','icon-192.png','icon-512.png','test-config.js','update-policy.json'])await copyFile(f,'dist/'+f);

await copyFile('node_modules/@fontsource/great-vibes/files/great-vibes-latin-400-normal.woff2','dist/great-vibes-latin-400-normal.woff2');
await copyFile('node_modules/@fontsource/great-vibes/LICENSE','dist/great-vibes-LICENSE.txt');

// Bundle the SDK and barcode decoder so a previously signed-in user can cold-start offline.
await import('./build-ios-client.mjs');
await copyFile('node_modules/@zxing/browser/umd/zxing-browser.min.js','dist/zxing-browser.min.js');
