import { build } from 'esbuild';
import { copyFile, readFile, writeFile } from 'node:fs/promises';

await build({entryPoints:['client/insurance-export.mjs'],bundle:true,format:'iife',
  globalName:'TTCInsuranceExports',platform:'browser',target:'safari15',minify:true,
  legalComments:'eof',outfile:'dist/insurance-client.js'});
await copyFile('assets/insurance-sans.ttf','dist/insurance-sans.ttf');
await copyFile('assets/insurance-sans-LICENSE.txt','dist/insurance-sans-LICENSE.txt');
const path='dist/index.html',html=await readFile(path,'utf8'),marker='<script src="app.js?';
if(!html.includes(marker))throw Error('Missing app script for insurance export bundle');
await writeFile(path,html.replace(marker,'<script src="insurance-client.js" defer></script>'+marker));
console.log('Insurance PDF and native file export bundled locally');
