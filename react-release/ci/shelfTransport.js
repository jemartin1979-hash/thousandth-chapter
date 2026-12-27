export async function firebaseFetch(_,opts){
 const data=JSON.parse(opts.body).data;
 const list=data.action==="list";
 if(list)globalThis.grants=(globalThis.grants||0)+1;
 else globalThis.rows=(globalThis.rows||0)+1;
 const result=list?{sharedSync:1,connections:[{id:"a".repeat(64),direction:"incoming",status:"accepted",collections:["owned","tbr","wishlist","readHistory","readingStatus","recent"],sync:{grant:"b".repeat(64),head:"123"}}]}:{books:Array.from({length:20},(_,i)=>({title:"Résumé 📚",owned:true,cover:"data:image/png;base64,abcd",sharedRecordId:String(i)})),collections:["owned","tbr","wishlist"]};
 return {ok:true,json:async()=>({result})};
}
