const assert=require('node:assert/strict');
const fs=require('node:fs');
const React=require('react');
const {create,act}=require('react-test-renderer');
const {transformSync}=require('esbuild');
const updateCheck=require('../port/updateCheck');
global.IS_REACT_ACT_ENVIRONMENT=true;
const opened=[];
const stub={Platform:{OS:'android'},AppState:{currentState:'active',addEventListener:()=>({remove(){}})},View:'View',Pressable:'Pressable',ActivityIndicator:'ActivityIndicator',Linking:{openURL:async url=>{opened.push(url);throw Error('unavailable fixture store')}}};
const simple=type=>({children,...props})=>React.createElement(type,props,children);
const mockUI={Card:simple('Card'),Label:simple('Text'),Button:simple('Button'),row:{flexDirection:'row',gap:7},fill:{flex:1,minWidth:0},useApp:()=>({t:{positive:'#17694b',negative:'#a80000',green:'#17694b'}})};
let installed,classification;
const modules={'react':React,'react-native':stub,'./ui':mockUI,'./Popup':{Popup:simple('Popup')},'./releaseChannel':{betaCandidate:true},'./releaseIdentity':{releaseIdentity:()=>installed,releaseLabel:()=>installed.version},'../port/updateCheck':updateCheck};
const source=transformSync(fs.readFileSync(require.resolve('./ApplicationUpdates.jsx'),'utf8'),{loader:'jsx',format:'cjs'}).code;
const mod={exports:{}};
new Function('module','exports','require',source)(mod,mod.exports,name=>{assert(name in modules,'Unexpected dependency '+name);return modules[name]});
const {ApplicationUpdates}=mod.exports;
const originals={fetch:global.fetch,location:global.location};
async function main(){
 const policy={beta:true,latest:'1.25.3',releaseBuild:'097',nativeBuilds:{android:125015,ios:97}};
 let reloads=0;
 global.location={reload:()=>reloads++};
 global.fetch=async()=>({ok:true,json:async()=>({...policy,updateClassification:classification})});
 for(const platform of ['android','ios','web']){
  stub.Platform.OS=platform;
  installed=updateCheck.installedRelease({platform,nativeVersion:'1.25.3',nativeBuild:platform==='android'?'125013':'95',config:{version:'1.25.3',ios:{buildNumber:'95'}}});
  let ui;await act(async()=>{ui=create(React.createElement(ApplicationUpdates,{direct:true}))});
  const text=value=>ui.root.findAllByType('Text').some(n=>n.children.join('')===value);
  const button=value=>ui.root.findAllByType('Button').find(n=>n.children.join('')===value);
  const open=()=>act(async()=>{await ui.root.findByProps({accessibilityLabel:'Check for Updates'}).props.onPress()});
  classification='recommended';await open();
  assert(text('Recommended Update'));assert(text('We recommend installing this update soon. You can continue using your current version.'));
  assert(button('Update Later'));assert(button('Update Now'));assert(!text('An update is available.'));
  const actions=ui.root.findByProps({testID:'update-action-row'});assert.equal(actions.props.style.flexDirection,'row');assert.equal(actions.props.style.flexWrap,'nowrap');assert.deepEqual(actions.findAllByType('Button').map(b=>b.children.join('')),['Update Now','Update Later']);assert(actions.findAllByType('View').slice(1).every(v=>v.props.style.flex===1));
  if(platform==='android'){await act(async()=>{await button('Update Now').props.onPress()});assert(text('Open Google Play manually to update.'));assert(opened.at(-1).includes('com.thethousandthchapter.app'))}
  if(platform==='ios'){assert(text('Open TestFlight to install the update from your existing tester invitation.'));await act(async()=>{await button('Update Now').props.onPress()});assert(text('Open TestFlight manually to update.'));assert.equal(opened.at(-1),'https://apps.apple.com/app/testflight/id899247664')}
  if(platform==='web'){await act(async()=>{button('Update Now').props.onPress()});assert.equal(reloads,1)}
  await act(async()=>{button('Update Later').props.onPress()});
  assert.equal(ui.root.findAllByType('Popup').length,0);
  classification='optional';await open();assert(text('An update is available.'));assert(!text('Recommended Update'));
  await act(async()=>{button('Update Later').props.onPress()});assert.equal(ui.root.findAllByType('Popup').length,0);
  await act(async()=>{ui.unmount()});
 }

 stub.Platform.OS='android';
 installed=updateCheck.installedRelease({platform:'android',nativeVersion:'1.25.3',nativeBuild:'125018',config:{version:'1.25.3',ios:{buildNumber:'100'}}});
 const split={beta:true,latest:'1.25.3',releaseBuild:'099',nativeBuilds:{android:125019,ios:101},nativeReleaseBuilds:{android:'101',ios:'101'},updateClassification:'recommended'};
 let automaticChecks=0,auto;
 global.fetch=async()=>{automaticChecks++;return {ok:true,json:async()=>split}};
 await act(async()=>{auto=create(React.createElement(ApplicationUpdates,{automatic:true}))});
 assert.equal(auto.root.findAllByType('Popup').length,0,'do not present a loading screen');
 assert.equal(auto.root.findAllByType('Pressable').length,0,'no duplicate check button');
 await act(async()=>{await new Promise(resolve=>setTimeout(resolve,1350))});
 assert.equal(automaticChecks,1);
 assert(auto.root.findAllByType('Text').some(n=>n.children.join('')==='Latest published version: 1.25.3 · Build 101'));
 const later=auto.root.findAllByType('Button').find(n=>n.children.join('')==='Update Later');
 assert(later);await act(async()=>later.props.onPress());
 assert.equal(auto.root.findAllByType('Popup').length,0);
 await act(async()=>auto.unmount());
 await act(async()=>{auto=create(React.createElement(ApplicationUpdates,{automatic:true}));});
 await act(async()=>{await new Promise(resolve=>setTimeout(resolve,1350))});
 assert.equal(automaticChecks,1,'no repeated check on tab remount');assert.equal(auto.root.findAllByType('Popup').length,0);
 await act(async()=>auto.unmount());
 console.log('PASS silent automatic native announcement, accurate build label, dismissal and no repeat on tab remount');
 console.log('PASS actual Application Updates component: recommended vs optional, same-row Update Now / Update Later actions, dismissal, store failure and platform instructions on Android, iOS, web.');
}
main().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>{global.fetch=originals.fetch;if(originals.location===undefined)delete global.location;else global.location=originals.location;});
