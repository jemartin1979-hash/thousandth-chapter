const assert=require('node:assert/strict');
const {projectBook}=require('../functions/connections');
const {homeSharedProjection}=require('../functions-push/connections');
for(const rating of [undefined,null,0,-1,5.25,'4',4.33,0.25,3.75,5]){
 const book={title:'Fixture',status:'Reading',owned:true,wishlist:true,tbr:true,rating,notes:'private',position:20,readings:[{finished:'2026-12-24'}]};
 const expected=[0.25,3.75,5].includes(rating)?rating:undefined;
 for(const result of [...[['owned'],['wishlist'],['tbr']].map(k=>projectBook(book,k)),...['recent','finished','reading','wishlist','tbr'].map(k=>homeSharedProjection(book,k))]){
  assert.equal(result.sharedOwnerRating,expected);
  assert.equal(Object.hasOwn(result,'sharedOwnerRating'),expected!==undefined);
  for(const k of ['rating','notes','position','readings'])assert(!Object.hasOwn(result,k));
 }
}
console.log('PASS owner rating only on existing authorized shared projection, valid quarter-star values, no private fields');
