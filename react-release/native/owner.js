const normalizedEmail=v=>String(v||'').trim().toLowerCase();
function isBetaOwner(user){
 return user?.uid==='ttc-test-owner'&&user.emailVerified===true&&normalizedEmail(user.email)==='owner-fixture@example.invalid';
}
export {isBetaOwner}
export const matchesOwnerEmail=email=>normalizedEmail(email)==='owner-fixture@example.invalid';