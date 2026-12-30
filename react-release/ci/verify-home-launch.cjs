const assert=require('node:assert/strict'), fs=require('node:fs');
const source=fs.readFileSync('native/App.jsx','utf8');
const expr=source.match(/<StartupSurface ready=\{([^}]+)\}/)[1];
const ready=Function('state','return '+expr);
assert.equal(ready({loading:true}),false);
assert.equal(ready({repo:{},startupPending:true}),true);
assert.equal(ready({}),true);
assert.equal(ready({error:'offline'}),true);
