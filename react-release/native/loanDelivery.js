import {loanDraft} from "./sharing";
import {media} from "../port/core";
import {changesFor} from "./contributorRules";
const ref=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,150}$/.test(x);
const connection=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const revision=x=>typeof x==="string"&&x.length>0&&x.length<512||Number.isSafeInteger(x)&&x>=0;
export function createLoanDelivery(callable,newId){
 const requests=new Map();
 return {
  async request(context,book){
   if(!connection(context.id)||context.kind||!context.borrowingAllowed||!context.collections.includes("owned")||!ref(book.loanBookId)||book.loanAvailability!=="available")throw Error("This copy is not available.");
   const key=context.id+":"+book.loanBookId,requestId=requests.get(key)||newId();requests.set(key,requestId);
   const result=await callable("libraryProfileConnections",{action:"loanRequest",connectionId:context.id,bookId:book.loanBookId,requestId});
   requests.delete(key);return result;
  },
  async update(original,direction,action,due,now=new Date()){
   if(!ref(original.id)||!revision(original.revision)||original.local||original.preview||!["borrowing","lending"].includes(direction))throw Error("Refresh the loan before making changes.");
   const next=loanDraft(original,action,due,direction,now);
   const usesDue=action==="loanHandover"||action==="loanChangeDue";
   return callable("libraryProfileConnections",{action,id:original.id,revision:original.revision,...(usesDue?{dueDate:next.dueDate||"",dueZone:Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC"}:{})});
  },
  async checkRemoved(before,after){
   const next=new Map(after.books.map(b=>[b.id,b]));
   const physical=b=>!!b?.owned&&!b.borrowed&&media(b)==="physical";
   for(const b of before.books)if(physical(b)&&!physical(next.get(b.id))){
    const response=await callable("libraryProfileConnections",{action:"loanBookStatus",bookId:b.id});
    if(typeof response?.data?.open!=="boolean"||response.data.open)throw Error("This copy may have an open borrow request or loan. Finish the loan in Borrowing & Lending before removing the copy.");
   }
  }
 };
}
export function createContributorDelivery(callable){
 return async(refInfo,book,draft)=>{
  if(!connection(refInfo.id)||!ref(refInfo.bookId)||!revision(refInfo.revision)||book.sharedRevision!==refInfo.revision||book.sharedBookId!==refInfo.bookId)throw Error("This shared book changed. Refresh to retry.");
  const changes=changesFor(book,draft);if(!Object.keys(changes).length)throw Error("No changes to save.");
  return callable("libraryConnections",{action:"editMetadata",id:refInfo.id,bookId:refInfo.bookId,expectedRevision:refInfo.revision,changes});
 };
}
