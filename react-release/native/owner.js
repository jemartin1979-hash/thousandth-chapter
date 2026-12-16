const normalizedEmail=v=>String(v||'').trim().toLowerCase();
function isBetaOwner(user){
 return user?.uid==='8VwXmPywiwNV4Gnun34s3yBMP6U2'&&user.emailVerified===true&&normalizedEmail(user.email)==='jemartin1979@gmail.com';
}
export {isBetaOwner}
export const matchesOwnerEmail=email=>normalizedEmail(email)==='jemartin1979@gmail.com';