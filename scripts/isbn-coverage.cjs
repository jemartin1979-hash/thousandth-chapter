const {create}=require('../functions/open-editions');
const {isbn13}=require('../functions/community-catalog');
const id='9780439023481';
(async()=>{
for(const provider of ['finna','wikidata','poland','dnb']){
 const lookup=create({normalize:isbn13,fetcher:async (url,options)=>{const result=await fetch(url,options);console.log('Provider status',provider,result.status);return result}});
 const result=await lookup(id,async()=>({revision:1,flags:{[provider]:true}}));console.log('ISBN result',provider,result.books.length,result.incomplete);
}
for(const [name,url] of Object.entries({open:'https://openlibrary.org/api/books?jscmd=data&format=json&bibkeys=ISBN:'+id,crossref:'https://api.crossref.org/works?filter=isbn:'+id+'&rows=1',cover:'https://covers.openlibrary.org/b/isbn/'+id+'-M.jpg?default=false'})){
 try{let r=await fetch(url,{signal:AbortSignal.timeout(10000),headers:{'User-Agent':'TheThousandthChapter/1.0 (+https://thethousandthchapter.com/contact)'},redirect:'manual'});console.log('Edition service',name,r.status,r.headers.get('content-type'));await r.body?.cancel()}catch{console.log('Unavailable',name)}
}
})();