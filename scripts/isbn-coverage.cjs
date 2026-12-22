const ua={'User-Agent':'TheThousandthChapter/1.0 (+https://thethousandthchapter.com/contact)'};
const ids=['9780439023481','9781619634442','9780593355275','9781501110368','9780061120084'];
const req=async (k,url,m=420)=>{try{const r=await fetch(url,{signal:AbortSignal.timeout(40000),headers:ua,redirect:'error'});const s=await r.text();console.log('TTCDATA',k,r.status,s.replace(/\s+/g,' ').slice(0,m));}catch(e){console.log('TTCDATA',k,e.message)}};
(async()=>{
await req('inventory','https://data.seattle.gov/resource/6vkj-f5xf.json?$limit=1',750);
await req('checkouts','https://data.seattle.gov/resource/tmmm-ytt6.json?$limit=2&checkoutyear=2026&materialtype=BOOK',1150);
await req('finna','https://api.finna.fi/v1/search?lookfor='+ids[0]+'&limit=4&field[]=title&field[]=authors&field[]=cleanIsbn&field[]=isbns',220);
await req('open','https://openlibrary.org/search.json?'+new URLSearchParams({q:'isbn:('+ids.join(' OR ')+')',fields:'title,author_name,editions,editions.title,editions.key,editions.isbn,editions.cover_i,editions.author_name',limit:20}),1800);
await req('openbooks','https://openlibrary.org/api/books?jscmd=data&format=json&bibkeys='+ids.map(x=>'ISBN:'+x).join(','),880);
await req('recent','https://data.seattle.gov/resource/tmmm-ytt6.json?$select=max(checkoutyear)',150);
})();