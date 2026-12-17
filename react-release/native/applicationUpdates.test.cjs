const assert=require('node:assert/strict');
const fs=require('node:fs');
const React=require('react');
const {create,act}=require('react-test-renderer');
const {transformSync}=require('esbuild');
const updateCheck=require('../port/updateCheck');
global.IS_REACT_ACT_ENVIRONMENT=true;
const stub={Platform:{OS:'android'},View:'View',Pressable:'Pressable',ActivityIndicator:'ActivityIndicator',Linking:{openURL:async()=>{throw Error('unavailable fixture store')}}};
const simple=type=>({children,...props})=>React.createElement(type,props,children);
const mockUI={Card:simple('Card'),Label:simple('Text'),Button:simple('Button'),row:{},fill:{},useApp:()=>({t:{positive:'#17694b',negative:'#a80000',green:'#17694b'}})};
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
  assert(button('Later'));assert(!text('An update is available.'));
  if(platform==='android'){await act(async()=>{await button('Open Google Play').props.onPress()});assert(text('Open Google Play manually to update.'))}
  if(platform==='ios')assert(text('Open TestFlight to install the update from your existing tester invitation.'));
  if(platform==='web'){await act(async()=>{button('Reload App').props.onPress()});assert.equal(reloads,1)}
  await act(async()=>{button('Later').props.onPress()});
  assert.equal(ui.root.findAllByType('Popup').length,0);
  classification='optional';await open();assert(text('An update is available.'));assert(!text('Recommended Update'));
  await act(async()=>{button('Later').props.onPress()});assert.equal(ui.root.findAllByType('Popup').length,0);
  await act(async()=>{ui.unmount()});
 }
 console.log('PASS actual Application Updates component: recommended vs optional, Later dismissal, store failure and platform instructions on Android, iOS, web.');
}
main().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>{global.fetch=originals.fetch;if(originals.location===undefined)delete global.location;else global.location=originals.location;});
