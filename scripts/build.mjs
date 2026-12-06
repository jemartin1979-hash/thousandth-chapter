import {mkdir,copyFile} from 'node:fs/promises';
await mkdir('dist',{recursive:true});
for(const f of ['index.html','app.js','style.css','sw.js','manifest.json','icon-192.png','icon-512.png','test-config.js','update-policy.json'])await copyFile(f,'dist/'+f);

await copyFile('node_modules/@fontsource/great-vibes/files/great-vibes-latin-400-normal.woff2','dist/great-vibes-latin-400-normal.woff2');
await copyFile('node_modules/@fontsource/great-vibes/LICENSE','dist/great-vibes-LICENSE.txt');
