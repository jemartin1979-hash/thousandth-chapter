export const fetch=(url,...args)=>url==="https://us-central1-thousandth-chapter-dev.cloudfunctions.net/ttcBookProviders"?
 Promise.resolve({ok:true,json:async()=>({revision:0,flags:{finna:false,dnb:false,poland:false,wikidata:false,catalog:true,open:true,google:true,crossref:true,openArt:true,openLibraryCoverDisplay:true,googleArt:true,otherArt:true,publisherArt:true,enrich:true}})}):
 globalThis.fetch(url,...args);

