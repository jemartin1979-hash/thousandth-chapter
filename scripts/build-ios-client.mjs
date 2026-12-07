import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
// Bundle all four Firebase entry points together so Auth, Firestore and Functions
// share a single Firebase app registry. Keep app.js a classic script: existing
// inline UI handlers intentionally refer to global function declarations.
await build({
  stdin: {
    contents: "import { Camera } from '@capacitor/camera'; if (globalThis.Capacitor?.isNativePlatform?.()) globalThis.TTCNativeCamera=Camera; import * as app from 'firebase/app'; import * as auth from 'firebase/auth'; import * as firestore from 'firebase/firestore'; import * as functions from 'firebase/functions'; export { app, auth, firestore, functions };",
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: 'iife',
  globalName: 'TTCFirebaseModules',
  platform: 'browser',
  target: 'safari15',
  minify: true,
  legalComments: 'eof',
  outfile: 'dist/firebase-ios.js',
});
const file = 'dist/index.html';
const html = await readFile(file, 'utf8');
const marker = '<script src="app.js?';
if (!html.includes(marker)) throw Error('Missing app script');
await writeFile(file, html.replace(marker, '<script src="firebase-ios.js" defer></script>' + marker));
console.log('Firebase browser SDK bundled locally, before app.js');
