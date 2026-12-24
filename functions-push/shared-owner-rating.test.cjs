const assert=require("node:assert/strict");
const {projectBook}=require("../functions/connections");
const {homeSharedProjection}=require("./connections");
const {sharedBookChanged}=require("./shared-changes");
for(const rating of [undefined,null,0,-1,5.25,"4",4.33,0.25,3.75,5]){
 const book={title:"Test",status:"Reading",owned:true,wishlist:true,tbr:true,rating,notes:"private",position:21,updatedAt:"same"};
 const expected=[0.25,3.75,5].includes(rating)?rating:undefined;
 for(const result of [...["owned","wishlist","tbr"].map(k=>projectBook(book,[k])),...["recent","finished","reading","wishlist","tbr"].map(k=>homeSharedProjection(book,k))]){
  assert.equal(result.sharedOwnerRating,expected);
  if(!expected)assert(!Object.hasOwn(result,"sharedOwnerRating"));
  for(const field of ["rating","notes","position","readings"])assert(!Object.hasOwn(result,field));
 }
 assert(sharedBookChanged(book,{...book,rating:4.5}));
}
console.log("PASS ratings, unrated omission, isolation and shared change detection");
