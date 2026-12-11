'use strict';
const {spawnSync}=require('node:child_process');
const pkg=require('../package.json');
const extra=['node --check v122-intelligence.js','node scripts/test-v122.cjs','node scripts/test-manual-matching.cjs','node functions/test-connections-122.cjs','node functions/test-contributor-122.cjs','node functions/test-community-catalog.cjs','node functions/test-shared-cover-projection.cjs','node functions-push/test-role-122.cjs','python3 -B scripts/test-native-release-config.py','python3 -B scripts/test-native-auth-config.py','python3 -B scripts/test-native-candidate-gate.py','python3 -B scripts/test-testflight-verification.py'];
const commands=[...new Set([...pkg.scripts.check.split(' && '),...extra])];
let failed=[];
for(const cmd of commands){console.log('\n=== '+cmd+' ===');const r=spawnSync(cmd,{shell:true,stdio:'inherit',timeout:180000});if(r.status!==0){failed.push(cmd);console.error('FAILED:',cmd,r.error?.message||'exit '+r.status)}}
console.log('\nPreflight summary: '+(commands.length-failed.length)+'/'+commands.length+' passed.');
for(const cmd of failed)console.error('FAILED TEST:',cmd);
if(failed.length)process.exitCode=1;
