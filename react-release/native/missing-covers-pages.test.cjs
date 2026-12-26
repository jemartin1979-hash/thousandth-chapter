"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),React=require("react"),renderer=require("react-test-renderer"),{transformSync}=require("esbuild");
global.IS_REACT_ACT_ENVIRONMENT=true;
const {act}=renderer;
function load(file,mocks){
 const code=transformSync(fs.readFileSync(path.join(__dirname,file),"utf8"),{loader:"jsx",format:"cjs"}).code,mod={exports:{}};
 new Function("require","module","exports",code)(key=>{assert(Object.hasOwn(mocks,key),"Unexpected import "+key);return mocks[key]},mod,mod.exports);
 return mod.exports;
}
const mocks={"./rules":{},"./missingCoverRecovery":{},"./reviews":{},"../port/core":{}};
const {healthPage,COVER_HEALTH_PAGE_SIZE}=load("health.js",mocks);
const all=Array.from({length:402},(_,i)=>({id:"b"+i,title:"Book "+(i+1)})),field={k:"cover",missing:all};
assert.equal(COVER_HEALTH_PAGE_SIZE,20);
assert.deepEqual(healthPage(field,0),{rows:all.slice(0,20),pages:21,current:0});
assert.deepEqual(healthPage(field,1).rows,all.slice(20,40));
assert.deepEqual(healthPage(field,20).rows,all.slice(400));
assert.equal(healthPage(field,999).current,20);
assert.equal(healthPage(field,NaN).current,0);
assert.deepEqual(healthPage({...field,missing:[]},5),{rows:[],current:0,pages:1});
assert.equal(healthPage({...field,k:"isbn"},0).rows.length,50);
assert.equal(new Set(Array.from({length:21},(_,p)=>healthPage(field,p).rows).flat().map(b=>b.id)).size,402);
let tree,currentBooks=all,route={name:"Missing Covers",navKey:55},remembered=[],resets=0,policyCalls=0,unsubscribed=0;
const flags={openLibraryCoverDisplay:true};
const app={data:{books:currentBooks},route,remember:patch=>{remembered.push(patch);Object.assign(route,patch)},t:{line:"#aaa",card:"#fff"},scrollPositions:{current:{55:250}}};
const rules=load("rules.js",{"../port/core":require("../port/core"),"../port/asin":{}});
const {LibraryPagination}=load("LibraryPagination.jsx",{"react":React,"react-native":{View:"View",Pressable:"Pressable"},"./ui":{Label:"Label",row:{},useApp:()=>app},"./rules":rules});
const {MissingCovers}=load("MissingCovers.jsx",{
 "react":React,"react-native":{View:"View"},
 "./ui":{Label:"Label",Button:"Button",Body:"Body",row:{},fill:{},useApp:()=>app},
 "./LibraryPagination":{LibraryPagination},
 "./health":{health:d=>({fields:[{k:"cover",missing:d.books}]}),healthPage,COVER_HEALTH_PAGE_SIZE},
 "./missingCoverRecovery":{coverPolicyKnown:f=>typeof f?.openLibraryCoverDisplay==="boolean"},
 "./providerPolicy":{policy:async()=>{policyCalls++;return flags},currentProviderPolicy:()=>flags,subscribeProviderPolicy:()=>()=>{unsubscribed++}},
 "./pageScroll":{pageScrollKey:r=>String(r.navKey),usePageScroll:()=>({props:{},reset:()=>resets++})},
 "./MissingCoverReview":{MissingCoverReview:p=>React.createElement("Review",{rows:p.rows,page:p.page},p.pager({disabled:false,onChange:()=>{}}))}
});
const render=async()=>act(async()=>{app.data={books:currentBooks};app.route={...route};if(tree)tree.update(React.createElement(MissingCovers));else tree=renderer.create(React.createElement(MissingCovers));});
const press=async label=>act(async()=>{const b=tree.root.findAllByType("Pressable").find(x=>x.props.accessibilityLabel===label);assert(b&&!b.props.disabled);b.props.onPress()});
(async()=>{
 await render();assert.equal(tree.root.findByType("Review").props.rows.length,20);
 await press("Next Page");await render();assert.equal(tree.root.findByType("Review").props.page,1);assert.equal(resets,1);
 assert.equal(tree.root.findByType("Review").props.rows[0].id,"b20");assert.equal(policyCalls,1,"Paging must not trigger new provider checks");
 // A stack push unmounts the list; returning reuses the same saved route.
 await act(async()=>tree.unmount());tree=null;await render();
 assert.equal(tree.root.findByType("Review").props.page,1);assert.equal(tree.root.findByType("Review").props.rows[0].id,"b20");
 await press("Previous Page");await render();assert.equal(tree.root.findByType("Review").props.page,0);
 // Shared numbered controls now jump directly to a page without a provider query.
 await press("21");await render();assert.equal(tree.root.findByType("Review").props.page,20);
 assert.equal(tree.root.findByType("Review").props.rows[0].id,"b400");
 assert.equal(policyCalls,2,"direct page jump must not trigger a new policy request");
 route.healthPage=20;await render();assert.equal(tree.root.findByType("Review").props.rows.length,2);
 currentBooks=all.slice(0,400);await render();assert.equal(tree.root.findByType("Review").props.page,19);assert.equal(route.healthPage,19);
 assert(tree.root.findAllByType("Pressable").find(x=>x.props.accessibilityLabel==="Next Page").props.disabled);
 await act(async()=>tree.unmount());assert.equal(unsubscribed,2);
 // Add/page-until-exhausted shares the same UI but must not invent an exact total.
 await act(async()=>{tree=renderer.create(React.createElement(LibraryPagination,{page:2,pages:2,total:20,start:11,end:20,hasMore:true,onChange:n=>remembered.push(n)}))});
 await press("Next Page");assert.equal(remembered.at(-1),3);
 assert(!tree.root.findAllByType("Pressable").some(x=>x.props.accessibilityLabel==="3"),"unloaded future pages cannot be jumped to");
 await act(async()=>tree.unmount());
 const appSource=fs.readFileSync(path.join(__dirname,"App.jsx"),"utf8"),manage=fs.readFileSync(path.join(__dirname,"Manage.jsx"),"utf8"),review=fs.readFileSync(path.join(__dirname,"MissingCoverReview.jsx"),"utf8");
 const library=fs.readFileSync(path.join(__dirname,"Books.jsx"),"utf8"),add=fs.readFileSync(path.join(__dirname,"Add.jsx"),"utf8"),popup=fs.readFileSync(path.join(__dirname,"Popup.jsx"),"utf8");
 assert(library.includes('<LibraryPagination id="library-pagination"')&&library.includes('stickyHeaderIndices={[1]}'));
 assert(add.indexOf('id="add-results-pagination"')<add.indexOf('<ScrollView {...pageScroll.props}'),"search pager outside scrolling list");
 assert(manage.includes('fixedContent={pager}')&&popup.indexOf('{fixedContent}')<popup.indexOf('testID="popup-scroll"'));
 assert(manage.indexOf('id="insurance-pagination"')>manage.indexOf('</Body>',manage.indexOf('function Insurance()')));
 assert(appSource.includes('"Missing Covers": MissingCovers'));
 assert(manage.includes('open("Missing Covers")'));
 assert(review.includes('pause();open("Edit Book",{id:b.id});'));
 assert(!review.includes('dismiss();open("Edit Book"'));
 assert(review.includes('initialNumToRender={4} maxToRenderPerBatch={3} windowSize={3}'));
 assert(review.indexOf('testID="missing-covers-list"')<review.indexOf('pager?.('));
 console.log("PASS 20-book pagination across 402 books, explicit fixed pager, previous/next, remount preserves page, shrinking final page, no policy lookup per page, virtualized covers and exact editor return route");
})().catch(e=>{console.error(e);process.exitCode=1});
