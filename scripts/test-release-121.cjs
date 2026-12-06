const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('app.js','utf8'),slice=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)+1));
const context={normalizedGenre:b=>b.genre||'Uncategorized',esc:s=>String(s??''),media:b=>b.format||'physical'};
vm.createContext(context);vm.runInContext(slice('function bookGenres','function showGenre')+slice('function validQuad','function rectifyCover')+slice('function quarterRating','function coverCrop')+slice('function genrePie','function goals')+slice('function libraryMatches','function library')+slice('function compareUpdateVersions','async function findAndroidUpdate')+slice('const defaultUpdatePolicy','async function loadUpdatePolicy'),context);
const run=s=>vm.runInContext(s,context);
assert.equal(run('nextStarRating(4,4)'),3.75);assert.equal(run('nextStarRating(3.75,4)'),3.5);assert.equal(run('nextStarRating(3.5,4)'),3.25);assert.equal(run('nextStarRating(3.25,4)'),3);assert.equal(run('nextStarRating(3,4)'),4);
assert.equal((run('ratingStars(4.25,true)').match(/data-rating-star=/g)||[]).length,5);
assert.deepEqual(Array.from(run('bookGenres({genres:["Fantasy","Romance","fantasy"]})')).map(s=>s.toLowerCase()),['fantasy','romance']);
assert(run('libraryMatches({owned:true,genres:["Fantasy","Romance"]},{mode:"owned",genre:"Romance"})'));
assert.match(run('genrePie([{book:{genres:["Fantasy","Romance"]}}])'),/1 \(50%\)/);
context.data=new Uint8ClampedArray(100*100*4);for(let y=0;y<100;y++)for(let x=0;x<100;x++){const i=(y*100+x)*4;const v=x>=25&&x<=74&&y>=15&&y<=84?25:245;context.data.set([v,v,v,255],i)}
const detection=run('detectCoverQuad(data,100,100)');assert.equal(detection.detected,true);assert(Math.abs(detection.points[0].x-.25)<.02);assert(Math.abs(detection.points[2].y-.84)<.02);
context.data.fill(255);assert.equal(run('detectCoverQuad(data,100,100).detected'),false);
const q=run('[{x:.2,y:.1},{x:.8,y:.2},{x:.9,y:.9},{x:.1,y:.8}]');context.q=q;assert(run('validQuad(q)'));const m=run('quadMap(q,1,1)');assert(Math.abs(m.x-.9)<1e-9&&Math.abs(m.y-.9)<1e-9);
assert(run('updateRequired("androidPlay","1.12.1",{beta:true,minimumSupported:{}})'));assert(!run('updateRequired("androidPlay","1.12.1",{beta:false,minimumSupported:{androidPlay:"1.12.0"}})'));assert(run('updateRequired("androidPlay","1.12.1",{beta:false,minimumSupported:{androidPlay:"1.13.0"}})'));
assert(src.includes("while(modal.children.length>1)content.append(modal.children[1])"));assert(src.includes("if(!info.available){if(info.known)clearRequiredUpdate"));assert(src.includes("for(const id of Object.keys(signInMethodNames))"));assert(!src.includes('Manage connected sign-in methods'));assert(!src.includes('id="ratingValue"'));
console.log('PASS: star cycle, multi-genre filters and weighted totals, synthetic cover detection and projective mapping, beta/required/optional update policies and single sign-in layout');
