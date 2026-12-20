// Only the verified catalog endpoint can authorize this data URL to enter a
// catalog search seed. The server validates/re-encodes pixels and approves it.
export function approvedCoverData(value){
 return typeof value==="string"&&value.length<=56023&&value.startsWith("data:image/jpeg;base64,/9j/")&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)&&value.slice(23).length%4===0;
}
export function localCoverPhoto(value){
 return typeof value==="string"&&value.length<=3000000&&/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
}
export const catalogCoverStatusText=status=>({
 none:"Not submitted",underReview:"Awaiting owner review",approved:"Approved for catalog search",rejected:"Cover not approved",removed:"Removed from catalog",replaced:"Replaced in catalog",withdrawn:"Withdrawn"
}[status]||"Status unavailable");
