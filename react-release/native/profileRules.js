function profilePhotoValid(v){return typeof v==='string'&&v.length<=24000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(v)}
function profileComplete(p){return typeof p?.firstName==='string'&&p.firstName.trim().length>0&&p.firstName.trim().length<=60&&typeof p?.lastName==='string'&&p.lastName.trim().length>0&&p.lastName.trim().length<=60}
function profileName(p){return profileComplete(p)?p.firstName.trim()+' '+p.lastName.trim():''}
function profilePrefill(user,p){
 if(profileComplete(p))return {firstName:p.firstName,lastName:p.lastName,photo:profilePhotoValid(p.photo)?p.photo:''};
 const parts=String(user?.displayName||'').trim().split(/\s+/).filter(Boolean);
 return {firstName:(parts.shift()||'').slice(0,60),lastName:parts.join(' ').slice(0,60),photo:''};
}
export {profileComplete,profilePrefill,profilePhotoValid}