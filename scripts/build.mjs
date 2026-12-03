import {mkdir,copyFile} from 'node:fs/promises';
await mkdir('dist',{recursive:true});
for(const f of ['index.html','app.js','style.css','sw.js','manifest.json','icon-192.png','icon-512.png','test-config.js'])await copyFile(f,'dist/'+f);
