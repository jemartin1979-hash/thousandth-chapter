import {cleanISBN,normISBN,validISBN} from '../port/core'
import {bookGenres,validASIN} from './rules'
import {openLibraryBook} from './catalog'
const bookLanguages=[
 ['ab','Abkhazian','abk'],['aa','Afar','aar'],['af','Afrikaans','afr'],['ak','Akan','aka'],
 ['sq','Albanian','alb','sqi'],['am','Amharic','amh'],['ar','Arabic','ara'],['an','Aragonese','arg'],
 ['hy','Armenian','arm','hye'],['as','Assamese','asm'],['av','Avaric','ava'],['ae','Avestan','ave'],
 ['ay','Aymara','aym'],['az','Azerbaijani','aze'],['bm','Bambara','bam'],['ba','Bashkir','bak'],
 ['eu','Basque','baq','eus'],['be','Belarusian','bel'],['bn','Bengali','ben'],['bh','Bihari','bih'],
 ['bi','Bislama','bis'],['bs','Bosnian','bos'],['br','Breton','bre'],['bg','Bulgarian','bul'],
 ['my','Burmese','bur','mya'],['ca','Catalan','cat'],['ch','Chamorro','cha'],['ce','Chechen','che'],
 ['ny','Chichewa','nya'],['zh','Chinese','chi','zho'],['cu','Church Slavic','chu'],['cv','Chuvash','chv'],
 ['kw','Cornish','cor'],['co','Corsican','cos'],['cr','Cree','cre'],['hr','Croatian','hrv'],
 ['cs','Czech','cze','ces'],['da','Danish','dan'],['dv','Divehi','div'],['nl','Dutch','dut','nld'],
 ['dz','Dzongkha','dzo'],['en','English','eng'],['eo','Esperanto','epo'],['et','Estonian','est'],
 ['ee','Ewe','ewe'],['fo','Faroese','fao'],['fj','Fijian','fij'],['fi','Finnish','fin'],
 ['fr','French','fre','fra'],['ff','Fulah','ful'],['gl','Galician','glg'],['lg','Ganda','lug'],
 ['ka','Georgian','geo','kat'],['de','German','ger','deu'],['el','Greek','gre','ell'],['gn','Guarani','grn'],
 ['gu','Gujarati','guj'],['ht','Haitian Creole','hat'],['ha','Hausa','hau'],['he','Hebrew','heb'],
 ['hz','Herero','her'],['hi','Hindi','hin'],['ho','Hiri Motu','hmo'],['hu','Hungarian','hun'],
 ['is','Icelandic','ice','isl'],['io','Ido','ido'],['ig','Igbo','ibo'],['id','Indonesian','ind'],
 ['ia','Interlingua','ina'],['ie','Interlingue','ile'],['iu','Inuktitut','iku'],['ik','Inupiaq','ipk'],
 ['ga','Irish','gle'],['it','Italian','ita'],['ja','Japanese','jpn'],['jv','Javanese','jav'],
 ['kl','Kalaallisut','kal'],['kn','Kannada','kan'],['kr','Kanuri','kau'],['ks','Kashmiri','kas'],
 ['kk','Kazakh','kaz'],['km','Khmer','khm'],['ki','Kikuyu','kik'],['rw','Kinyarwanda','kin'],
 ['kv','Komi','kom'],['kg','Kongo','kon'],['ko','Korean','kor'],['kj','Kuanyama','kua'],
 ['ku','Kurdish','kur'],['ky','Kyrgyz','kir'],['lo','Lao','lao'],['la','Latin','lat'],
 ['lv','Latvian','lav'],['li','Limburgan','lim'],['ln','Lingala','lin'],['lt','Lithuanian','lit'],
 ['lu','Luba-Katanga','lub'],['lb','Luxembourgish','ltz'],['mk','Macedonian','mac','mkd'],['mg','Malagasy','mlg'],
 ['ms','Malay','may','msa'],['ml','Malayalam','mal'],['mt','Maltese','mlt'],['gv','Manx','glv'],
 ['mr','Marathi','mar'],['mh','Marshallese','mah'],['mn','Mongolian','mon'],['mi','Māori','mao','mri'],
 ['na','Nauru','nau'],['nv','Navajo','nav'],['ng','Ndonga','ndo'],['ne','Nepali','nep'],
 ['nd','North Ndebele','nde'],['se','Northern Sami','sme'],['no','Norwegian','nor'],['nb','Norwegian Bokmål','nob'],
 ['nn','Norwegian Nynorsk','nno'],['oc','Occitan','oci'],['or','Odia','ori'],['oj','Ojibwa','oji'],
 ['om','Oromo','orm'],['os','Ossetian','oss'],['pi','Pali','pli'],['ps','Pashto','pus'],
 ['fa','Persian','per','fas'],['pl','Polish','pol'],['pt','Portuguese','por'],['pa','Punjabi','pan'],
 ['qu','Quechua','que'],['ro','Romanian','rum','ron'],['rm','Romansh','roh'],['rn','Rundi','run'],
 ['ru','Russian','rus'],['sm','Samoan','smo'],['sg','Sango','sag'],['sa','Sanskrit','san'],
 ['sc','Sardinian','srd'],['gd','Scottish Gaelic','gla'],['sr','Serbian','srp'],['sn','Shona','sna'],
 ['ii','Sichuan Yi','iii'],['sd','Sindhi','snd'],['si','Sinhala','sin'],['sk','Slovak','slo','slk'],
 ['sl','Slovenian','slv'],['so','Somali','som'],['nr','South Ndebele','nbl'],['st','Southern Sotho','sot'],
 ['es','Spanish','spa'],['su','Sundanese','sun'],['sw','Swahili','swa'],['ss','Swati','ssw'],
 ['sv','Swedish','swe'],['tl','Tagalog','tgl'],['ty','Tahitian','tah'],['tg','Tajik','tgk'],
 ['ta','Tamil','tam'],['tt','Tatar','tat'],['te','Telugu','tel'],['th','Thai','tha'],
 ['bo','Tibetan','tib','bod'],['ti','Tigrinya','tir'],['to','Tongan','ton'],['ts','Tsonga','tso'],
 ['tn','Tswana','tsn'],['tr','Turkish','tur'],['tk','Turkmen','tuk'],['tw','Twi','twi'],
 ['uk','Ukrainian','ukr'],['ur','Urdu','urd'],['ug','Uyghur','uig'],['uz','Uzbek','uzb'],
 ['ve','Venda','ven'],['vi','Vietnamese','vie'],['vo','Volapük','vol'],['wa','Walloon','wln'],
 ['cy','Welsh','wel','cym'],['fy','Western Frisian','fry'],['wo','Wolof','wol'],['xh','Xhosa','xho'],
 ['yi','Yiddish','yid'],['yo','Yoruba','yor'],['za','Zhuang','zha'],['zu','Zulu','zul']
];
const catalogLanguage=new Map(),languageAliases=new Map();
for(const [code,name,bibliographic,alternate] of bookLanguages){
 catalogLanguage.set(code,{name,bibliographic});
 for(const alias of [code,name.toLowerCase(),bibliographic,alternate])if(alias)languageAliases.set(alias,code);
}
function preferredBookLanguage(prefs){
 return catalogLanguage.has(prefs?.recommendationLanguage)?prefs.recommendationLanguage:'en';
}
function editionLanguageCode(value){
 if(Array.isArray(value)){
  const codes=new Set(value.map(editionLanguageCode));
  return codes.size===1?[...codes][0]:'';
 }
 if(typeof value!=='string')return '';
 const key=value.trim().toLowerCase().replace(/^\/languages\//,'');
 return languageAliases.get(key)||'';
}
function cleanSearchText(s){return String(s||'').normalize('NFKD').replace(/\p{M}+/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()}
function readDate(b){return (b.readings||[]).map(x=>x.finished||'').concat(b.sharedLastRead||'').sort().at(-1)||''}
function sharedRowScope(kind){return ({owned:'owned',recent:'recent',finished:'readHistory',reading:'readingStatus',tbr:'tbr',wishlist:'wishlist'})[kind]}
function searchEditionRows(work,requiredLanguage){
 const editions=(work.editions?.docs||[]).filter(e=>e&&/^\/books\/OL\d+M$/.test(e.key)&&e.title);
 // A work can contain many translations. Only a specific unambiguous edition
 // can qualify for recommendations, even if the work lists a single language.
 if(!editions.length)return requiredLanguage?[]:[{...openLibraryBook(work),workKey:work.key||''}];
 return editions.filter(e=>!requiredLanguage||editionLanguageCode(e.language)===requiredLanguage).map(e=>{
  const b=openLibraryBook({title:e.title,author_name:work.author_name,subject:work.subject,
   publisher:e.publisher,language:requiredLanguage?undefined:e.language,cover_i:e.cover_i,first_publish_year:e.publish_date?.[0]});
  if(requiredLanguage)b.language=catalogLanguage.get(requiredLanguage).name;
  // Work-level ISBN lists span unrelated editions. Use identifiers from this edition only.
  const isbns=new Set((e.isbn||[]).filter(i=>validISBN(cleanISBN(i))).map(normISBN));
  return {...b,isbn:isbns.size===1?[...isbns][0]:'',editionKey:e.key};
 });
}
function suggestionKeys(book){
 const keys=[];
 const title=String(book.title||'').normalize('NFKC').replace(/\s*[\[(].*?[\])]/g,' ').split(/:|\s+[–—]\s+/)[0];
 const key=cleanSearchText(title).replace(/\s+(unabridged|abridged|audio ?book|kindle edition|special edition|a novel)$/,'').replace(/\s/g,'');
 if(key)keys.push('title/'+key);
 const isbn=cleanISBN(book.isbn||'');
 if(validISBN(isbn))keys.push('isbn/'+normISBN(isbn));
 if(validASIN(book.asin))keys.push('asin/'+String(book.asin).trim().toUpperCase());
 for(const name of ['workKey','editionKey','googleVolumeId'])if(book[name])keys.push(name+'/'+book[name]);
 for(const link of book.matchingLinks||[])if(link?.source==='catalog'&&validISBN(cleanISBN(link.id)))keys.push('isbn/'+normISBN(link.id));
 return keys;
}
function recommendationProfile(library,settings={}){
 const minimum=settings.earlyRecommendations===true?1:20; if(library.length<minimum)return null;
 const blocked=new Set(),saved=new Map(),completed=new Set(),finished=[],other=[];
 for(const book of library){
  const keys=suggestionKeys(book);
  if(book.sourceId)continue;
  const read=book.status==='Finished'||!!readDate(book);
  for(const key of keys){
   if(book.owned||read||book.wishlist||book.tbr)blocked.add(key);
   else if(!saved.has(key))saved.set(key,book);
  }
  if(book.demo||!keys.some(k=>k.startsWith('title/')))continue;
  if(read){
   if(keys.some(k=>completed.has(k)))continue;
   keys.forEach(k=>completed.add(k));finished.push(book);
  }else if(book.owned)other.push(book);
 }
 if(finished.length<minimum)return null;
 finished.sort((a,b)=>readDate(b).localeCompare(readDate(a)));
 const authors=new Map(),genres=new Map(),series=new Map();
 function add(map,value,weight,book){
  const text=String(value||'').trim(),key=cleanSearchText(text);
  if(!key||/^(unknown( author)?|author unknown|anonymous|uncategorized|various( authors)?|none|n a|untitled|no author|not available)$/.test(key)||text.length>90||/@|https?:|www\./i.test(text))return;
  const hit=map.get(key)||{text,book,points:0};
  hit.points+=weight;map.set(key,hit);
 }
 for(const [i,book] of [...finished,...other].entries()){
  const weight=i>=finished.length?1:readDate(book)&&i<5?8-i:2;
  add(authors,book.author,weight,book);
  for(const g of bookGenres(book).slice(0,3))add(genres,g,weight,book);
  if(i<finished.length&&book.series&&Number(book.volume)>0){
   const key=cleanSearchText(book.series);
   if(!series.has(key)||Number(series.get(key).volume)<Number(book.volume))series.set(key,book);
  }
 }
 const top=(map,n)=>[...map.values()].sort((a,b)=>b.points-a.points).slice(0,n).map(v=>v.text);
 const topics={authors:top(authors,2),genres:top(genres,1)};
 return {blocked,saved,authors,genres,series,topics,language:preferredBookLanguage(settings)};
}
function matchesSuggestionLanguage(book,language){
 return /^\/books\/OL\d+M$/.test(book?.editionKey)&&editionLanguageCode(book.language)===language;
}
function rankSuggestions(profile,candidates){
 if(!profile)return [];
 const out=[];
 for(const book of candidates){
  if(!matchesSuggestionLanguage(book,profile.language))continue;
  const title=cleanSearchText(book.title),author=cleanSearchText(book.author);
  if(!title||!author||!book.cover||/^(untitled( book)?|unknown( title)?|no title|n a)$/.test(title)||
   /^(unknown( author)?|author unknown|anonymous|various( authors)?|none|n a|no author|not available)$/.test(author)||!/\p{L}/u.test(author))continue;
  const keys=suggestionKeys(book);
  if(!keys.some(k=>k.startsWith('title/'))||keys.some(k=>profile.blocked.has(k)))continue;
  const writer=profile.authors.get(author),series=profile.series.get(cleanSearchText(book.series));
  const genre=bookGenres(book).map(g=>profile.genres.get(cleanSearchText(g))).filter(Boolean).sort((a,b)=>b.points-a.points)[0];
  const next=series&&cleanSearchText(series.author)===author&&Number(book.volume)===Number(series.volume)+1;
  if(!writer&&!genre&&!next)continue;
  const reason=next?'Next in the '+series.series+' series.':writer?
   (writer.book.status==='Finished'?'You read '+writer.book.title+' by '+writer.text+'.':'Also by '+writer.text+'.'):
   'More '+genre.text+' like '+genre.book.title+'.';
  const existing=keys.map(k=>profile.saved.get(k)).find(Boolean);
  out.push({book,keys,reason,existing,score:(next?100:0)+(writer?20+Math.min(20,writer.points):0)+(genre?Math.min(20,genre.points):0)});
 }
 return out.sort((a,b)=>b.score-a.score);
}
// Mark a work as shown only after one edition passes the cover import check.
function uniqueSuggestions(rows,limit=10){
 const seen=new Set(),out=[];
 for(const row of rows){
  if(row.keys.some(k=>seen.has(k)))continue;
  row.keys.forEach(k=>seen.add(k));out.push(row);
  if(out.length===limit)break;
 }
 return out;
}
function queryURL(term,language){const url=new URL('https://openlibrary.org/search.json');url.searchParams.set('limit','20');url.searchParams.set('offset','0');
 url.searchParams.set('fields','key,title,author_name,first_publish_year,cover_i,number_of_pages_median,subject,language,publisher,editions,editions.key,editions.title,editions.isbn,editions.cover_i,editions.publish_date,editions.publisher,editions.language');
  url.searchParams.set('q',term+' language:'+catalogLanguage.get(language).bibliographic);
  url.searchParams.set('lang',language);
return url.href}
export {preferredBookLanguage,catalogLanguage,sharedRowScope,recommendationProfile,rankSuggestions,uniqueSuggestions,searchEditionRows,cleanSearchText,queryURL}