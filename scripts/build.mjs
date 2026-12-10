import {mkdir,copyFile,readFile,writeFile} from 'node:fs/promises';
await mkdir('dist',{recursive:true});
for(const f of ['index.html','app.js','style.css','sw.js','manifest.json','icon-192.png','icon-512.png','test-config.js','update-policy.json'])await copyFile(f,'dist/'+f);

await copyFile('node_modules/@fontsource/great-vibes/files/great-vibes-latin-400-normal.woff2','dist/great-vibes-latin-400-normal.woff2');
await copyFile('node_modules/@fontsource/great-vibes/LICENSE','dist/great-vibes-LICENSE.txt');

// This optional client key is public and should be restricted to the Books API.
const booksKey = process.env.TTC_GOOGLE_BOOKS_API_KEY?.trim();
if (booksKey) {
  const configPath = 'dist/test-config.js';
  const config = await readFile(configPath, 'utf8');
  await writeFile(configPath, config + '\nglobalThis.TTC_GOOGLE_BOOKS_API_KEY = ' + JSON.stringify(booksKey) + ';\n');
}

// Bundle the SDK and barcode decoder so a previously signed-in user can cold-start offline.
await import('./build-ios-client.mjs');
await import('./build-insurance-client.mjs');
await copyFile('node_modules/@zxing/browser/umd/zxing-browser.min.js','dist/zxing-browser.min.js');

if(process.env.TTC_IOS_BUILD_NUMBER){
 const number=Number(process.env.TTC_IOS_BUILD_NUMBER);
 if(!Number.isSafeInteger(number)||number<1)throw Error('Invalid iOS build number');
 const path='dist/app.js',source=await readFile(path,'utf8');
 if(!source.includes('const iosInstalledBuild=0;'))throw Error('Missing iOS build marker');
 // Isolate the runtime behavior first enabled in v1.17.2 while preserving the
 // signed TestFlight distribution, Apple/Google authentication, and user data.
 const testflight=process.env.TTC_IOS_TESTFLIGHT==='true' && process.env.TTC_IOS_LEGACY_STARTUP!=='true';
 if(!source.includes('const iosTestFlightDistribution=false;'))throw Error('Missing iOS distribution marker');
 await writeFile(path,source.replace('const iosInstalledBuild=0;','const iosInstalledBuild='+number+';').replace('const iosTestFlightDistribution=false;','const iosTestFlightDistribution='+testflight+';'));
 if(!testflight){
  const html=await readFile('dist/index.html','utf8');
  await writeFile('dist/index.html',html.replace(/<dialog id="testingNotice"[^>]*>[\s\S]*?<\/dialog>/,''));
 }
}
