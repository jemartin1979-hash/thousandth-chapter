// Compare only grant authority; a new book revision is exactly what a
// seamless payload refresh is supposed to handle. Do not preserve rows
// across account changes, missing/revoked/changed grants or scope edits.
const authority=c=>JSON.stringify([c?.id,c?.direction,c?.status,c?.collections,c?.role,c?.borrowingAllowed,c?.sync?.grant??null]);
export function retainAuthorizedShelves(current,allowed,account){
 const next={};
 for(const {source,kind,connection} of allowed){
  const key=source+":"+kind,row=current[key];
  if(row?.account===account&&authority(row.connection)===authority(connection))next[key]=row;
 }
 return next;
}
