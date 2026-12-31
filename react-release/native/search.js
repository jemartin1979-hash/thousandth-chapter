import {policy} from "./providerPolicy";

import {firebaseFetch} from "../port/firebaseTransport";
import {pageReads} from "../port/readCache";
import {verifiedEditions} from "./editionCache";
import { validISBN, normISBN, cleanISBN } from "../port/core";
import {
  imageChoices, catalogImageChoices, mergeSearchBooks, searchRank, sortSearchRows, crossrefEdition, resultRanker,
  ttcCatalogFields, catalogFieldPresent, catalogCoverFromProvider, cleanSearchText,
  googleBook,
  openLibraryBook,
  searchTerms, withoutTitleArticle, autoRanker, autoCatalogPrefix, autoProviderQuery, textRelevance,
  searchIdentifier,
  fetchIdentifierEditions,
  fetchJSON, finnaPaused,
} from "./catalog";
import {searchEditionRows} from "./ranking";
import {finnaText,crossrefText,dataciteText,audioSiloText} from "./openTextSearch";

// ISO 639-2 names and codes. Keep uncertain or multilingual metadata.
// Never infer language from a title, an author, a publisher or an ISBN.
const nonEnglish=new Set("aa|aar|ab|abk|abkhazian|ace|ach|achinese|acoli|ada|adangme|ady|adygei|adyghe|ae|af|afa|afar|afh|afr|afrihili|afrikaans|afro-asiatic languages|ain|ainu|ak|aka|akan|akk|akkadian|alb|albanian|ale|alemannic|aleut|alg|algonquian languages|alsatian|alt|altaic languages|am|amh|amharic|an|angika|anp|apa|apache languages|ar|ara|arabic|aragonese|arapaho|arawak|arc|arg|arm|armenian|arn|aromanian|arp|art|artificial languages|arumanian|arw|as|asm|assamese|ast|asturian|asturleonese|ath|athapascan languages|aus|australian languages|austronesian languages|av|ava|avaric|ave|avestan|awa|awadhi|ay|aym|aymara|az|aze|azerbaijani|ba|bable|bad|bai|bak|bal|balinese|baltic languages|baluchi|bam|bambara|bamileke languages|ban|banda languages|bantu (other)|baq|bas|basa|bashkir|basque|bat|batak languages|be|bedawiyet|bej|beja|bel|belarusian|bem|bemba|ben|bengali|ber|berber languages|bg|bh|bho|bhojpuri|bi|bih|bihari languages|bik|bikol|bilin|bin|bini|bis|bislama|bla|blin|bliss|blissymbolics|blissymbols|bm|bn|bnt|bo|bod|bokmål, norwegian|bos|bosnian|br|bra|braj|bre|breton|bs|btk|bua|bug|buginese|bul|bulgarian|bur|buriat|burmese|byn|ca|cad|caddo|cai|car|castilian|cat|catalan|cau|caucasian languages|ce|ceb|cebuano|cel|celtic languages|central american indian languages|central khmer|ces|ch|cha|chagatai|chamic languages|chamorro|chb|che|chechen|cherokee|chewa|cheyenne|chg|chi|chibcha|chichewa|chinese|chinook jargon|chipewyan|chk|chm|chn|cho|choctaw|chp|chr|chu|chuang|church slavic|church slavonic|chuukese|chuvash|chv|chy|classical nepal bhasa|classical newari|classical syriac|cmc|cnr|co|cook islands maori|cop|coptic|cor|cornish|corsican|cos|cpe|cpf|cpp|cr|cre|cree|creek|creoles and pidgins|creoles and pidgins, english based|creoles and pidgins, french-based|creoles and pidgins, portuguese-based|crh|crimean tatar|crimean turkish|croatian|crp|cs|csb|cu|cus|cushitic languages|cv|cy|cym|cze|czech|da|dak|dakota|dan|danish|dar|dargwa|day|de|del|delaware|den|dene suline|deu|dgr|dhivehi|dimili|dimli|din|dinka|div|divehi|dogri|dogrib|doi|dra|dravidian languages|dsb|dua|duala|dum|dut|dutch|dutch, middle (ca. 1050-1350)|dv|dyu|dyula|dz|dzo|dzongkha|eastern frisian|edo|ee|efi|efik|egy|egyptian (ancient)|eka|ekajuk|el|elamite|ell|elx|eo|epo|erzya|es|esperanto|est|estonian|et|eu|eus|ewe|ewo|ewondo|fa|fan|fang|fanti|fao|faroese|fas|fat|ff|fi|fij|fijian|fil|filipino|fin|finnish|finno-ugrian languages|fiu|fj|flemish|fo|fon|fr|fra|fre|french|french, middle (ca. 1400-1600)|french, old (842-ca. 1400)|friulian|frm|fro|frr|frs|fry|ful|fulah|fur|fy|ga|gaa|gaelic|galibi carib|galician|ganda|gay|gayo|gba|gbaya|gd|geez|gem|geo|georgian|ger|german|german, low|german, middle high (ca. 1050-1500)|german, old high (ca. 750-1050)|germanic languages|gez|gikuyu|gil|gilbertese|gl|gla|gle|glg|glv|gmh|gn|goh|gon|gondi|gor|gorontalo|got|gothic|grb|grc|gre|grebo|greek, ancient (to 1453)|greek, modern (1453-)|greenlandic|grn|gsw|gu|guarani|guj|gujarati|gv|gwi|gwich'in|ha|hai|haida|haitian|haitian creole|hat|hau|hausa|haw|hawaiian|he|heb|hebrew|her|herero|hi|hil|hiligaynon|him|himachali languages|hin|hindi|hiri motu|hit|hittite|hmn|hmo|hmong|ho|hr|hrv|hsb|ht|hu|hun|hungarian|hup|hupa|hy|hye|hz|ia|iba|iban|ibo|ice|icelandic|id|ido|ie|ig|igbo|ii|iii|ijo|ijo languages|ik|iku|ile|ilo|iloko|imperial aramaic (700-300 bce)|ina|inari sami|inc|ind|indic languages|indo-european languages|indonesian|ine|ingush|inh|interlingua (international auxiliary language association)|interlingue|inuktitut|inupiaq|io|ipk|ira|iranian languages|irish|irish, middle (900-1200)|irish, old (to 900)|iro|iroquoian languages|is|isl|it|ita|italian|iu|ja|japanese|jav|javanese|jbo|jingpho|jpn|jpr|jrb|judeo-arabic|judeo-persian|jv|ka|kaa|kab|kabardian|kabyle|kac|kachin|kal|kalaallisut|kalmyk|kam|kamba|kan|kannada|kanuri|kapampangan|kar|kara-kalpak|karachay-balkar|karelian|karen languages|kas|kashmiri|kashubian|kat|kau|kaw|kawi|kaz|kazakh|kbd|kg|kha|khasi|khi|khm|kho|khoisan languages|khotanese|ki|kik|kikuyu|kimbundu|kin|kinyarwanda|kir|kirdki|kirghiz|kirmanjki|kj|kk|kl|klingon|km|kmb|kn|ko|kok|kom|komi|kon|kongo|konkani|kor|korean|kos|kosraean|kpe|kpelle|kr|krc|krl|kro|kru|kru languages|ks|ku|kua|kuanyama|kum|kumyk|kur|kurdish|kurukh|kut|kutenai|kv|kw|kwanyama|ky|kyrgyz|la|lad|ladino|lah|lahnda|lam|lamba|land dayak languages|lao|lat|latin|latvian|lav|lb|leonese|letzeburgesch|lez|lezghian|lg|li|lim|limburgan|limburger|limburgish|lin|lingala|lit|lithuanian|ln|lo|lojban|lol|low german|low saxon|lower sorbian|loz|lozi|lt|ltz|lu|lua|lub|luba-katanga|luba-lulua|lug|lui|luiseno|lule sami|lun|lunda|luo|luo (kenya and tanzania)|lus|lushai|luxembourgish|lv|mac|macedo-romanian|macedonian|mad|madurese|mag|magahi|mah|mai|maithili|mak|makasar|mal|malagasy|malay|malayalam|maldivian|maltese|man|manchu|mandar|mandingo|manipuri|manobo languages|manx|mao|maori|map|mapuche|mapudungun|mar|marathi|mari|marshallese|marwari|mas|masai|may|mayan languages|mdf|mdr|men|mende|mg|mga|mh|mi|mi'kmaq|mic|micmac|min|minangkabau|mirandese|mk|mkd|mkh|ml|mlg|mlt|mn|mnc|mni|mno|moh|mohawk|moksha|moldavian|moldovan|mon|mon-khmer languages|mong|mongo|mongolian|montenegrin|mos|mossi|mr|mri|ms|msa|mt|mun|munda languages|mus|mwl|mwr|my|mya|myn|myv|n'ko|na|nah|nahuatl languages|nai|nap|nau|nauru|nav|navaho|navajo|nb|nbl|nd|nde|ndebele, north|ndebele, south|ndo|ndonga|nds|ne|neapolitan|nep|nepal bhasa|nepali|new|newari|ng|nia|nias|nic|niger-kordofanian languages|nilo-saharan languages|niu|niuean|nl|nld|nn|nno|no|nob|nog|nogai|non|nor|norse, old|north american indian languages|north ndebele|northern frisian|northern sami|northern sotho|norwegian|norwegian bokmål|norwegian nynorsk|nqo|nr|nso|nub|nubian languages|nuosu|nv|nwc|ny|nya|nyamwezi|nyanja|nyankole|nym|nyn|nynorsk, norwegian|nyo|nyoro|nzi|nzima|oc|occidental|occitan (post 1500)|oci|official aramaic (700-300 bce)|oirat|oj|oji|ojibwa|old bulgarian|old church slavonic|old newari|old slavonic|om|or|ori|oriya|orm|oromo|os|osa|osage|oss|ossetian|ossetic|ota|oto|otomian languages|pa|paa|pag|pahlavi|pal|palauan|pali|pam|pampanga|pan|pangasinan|panjabi|pap|papiamento|papuan languages|pashto|pau|pedi|peo|per|persian|persian, old (ca. 600-400 b.c.)|phi|philippine languages|phn|phoenician|pi|pilipino|pl|pli|pohnpeian|pol|polish|pon|por|portuguese|pra|prakrit languages|pro|provençal|provençal, old (to 1500)|ps|pt|punjabi|pus|pushto|qu|que|quechua|raj|rajasthani|rap|rapanui|rar|rarotongan|rm|rn|ro|roa|roh|rom|romance languages|romanian|romansh|romany|ron|ru|rum|run|rundi|rup|rus|russian|rw|sa|sad|sag|sah|sai|sakan|sal|salishan languages|sam|samaritan aramaic|sami languages|samoan|san|sandawe|sango|sanskrit|santali|sardinian|sas|sasak|sat|saxon, low|sc|scn|sco|scots|scottish gaelic|sd|se|sel|selkup|sem|semitic languages|sepedi|serbian|serer|sg|sga|sgn|shan|shn|shona|si|sichuan yi|sicilian|sid|sidamo|sign languages|siksika|sin|sindhi|sinhala|sinhalese|sino-tibetan languages|sio|siouan languages|sit|sk|skolt sami|sl|sla|slave (athapascan)|slavic languages|slk|slo|slovak|slovenian|slv|sm|sma|sme|smi|smj|smn|smo|sms|sn|sna|snd|snk|so|sog|sogdian|som|somali|son|songhai languages|soninke|sorbian languages|sot|sotho, southern|south american indian (other)|south ndebele|southern altai|southern sami|spa|spanish|sq|sqi|sr|sranan tongo|srd|srn|srp|srr|ss|ssa|ssw|st|standard moroccan tamazight|su|suk|sukuma|sumerian|sun|sundanese|sus|susu|sux|sv|sw|swa|swahili|swati|swe|swedish|swiss german|syc|syr|syriac|ta|tagalog|tah|tahitian|tai|tai languages|tajik|tam|tamashek|tamil|tat|tatar|te|tel|telugu|tem|ter|tereno|tet|tetum|tg|tgk|tgl|th|tha|thai|ti|tib|tibetan|tig|tigre|tigrinya|timne|tir|tiv|tk|tkl|tl|tlh|tlhingan-hol|tli|tlingit|tmh|tn|to|tog|tok pisin|tokelau|ton|tonga (nyasa)|tonga (tonga islands)|tpi|tr|ts|tsi|tsimshian|tsn|tso|tsonga|tswana|tt|tuk|tum|tumbuka|tup|tupi languages|tur|turkish|turkish, ottoman (1500-1928)|turkmen|tut|tuvalu|tuvinian|tvl|tw|twi|ty|tyv|udm|udmurt|ug|uga|ugaritic|uig|uighur|uk|ukr|ukrainian|umb|umbundu|upper sorbian|ur|urd|urdu|uyghur|uz|uzb|uzbek|vai|valencian|ve|ven|venda|vi|vie|vietnamese|vo|vol|volapük|vot|votic|wa|wak|wakashan languages|wal|walamo|walloon|war|waray|was|washo|wel|welsh|wen|western frisian|western pahari languages|wln|wo|wol|wolof|xal|xh|xho|xhosa|yakut|yao|yap|yapese|yi|yid|yiddish|yo|yor|yoruba|ypk|yupik languages|za|zande languages|zap|zapotec|zaza|zazaki|zbl|zen|zenaga|zgh|zh|zha|zho|zhuang|znd|zu|zul|zulu|zun|zuni|zza".split("|"));
export function keepSearchEdition(book){
  const value=book?.language;
  const tags=(Array.isArray(value)?value:[value]).flatMap(item=>
    String(item?.key||item||"").trim().toLowerCase().replace(/^\/languages\//,"").split(/[,;/&+]/)
  ).map(x=>x.trim()).filter(Boolean);
  return !tags.length||!tags.every(tag=>{
    const code=tag.replace(/\s+edition$/,"").replace(/^([a-z]{2,3})(?:[-_][a-z]{4})?[-_](?:[a-z]{2}|\d{3})$/,"$1");
    return nonEnglish.has(code);
  });
}

// Cache identity only; leave the original provider query and punctuation intact.
export const searchCacheIdentity=value=>typeof value==="string"?value.trim().replace(/\s+/g," ").normalize("NFC").toLowerCase():value;
export function bookSeed(book, catalog = false) {
  const seed = {};
  for (const field of ttcCatalogFields)
    if (catalogFieldPresent(book[field])) seed[field] = book[field];
  if (catalog) {
    if (seed.cover && !catalogCoverFromProvider(seed.cover)) {
      delete seed.cover;
    }
    if (validISBN(cleanISBN(seed.isbn || "")))
      seed.matchingLinks = [{source:"catalog",id:normISBN(seed.isbn)}];
  }
  return seed;
}

export function rankedMatches(books, text, mode, by, isbn) {
  const query = cleanSearchText(text), author = cleanSearchText(by);
  if (!query) return [];
  const id=!isbn&&searchIdentifier(text.trim(),mode);
  const parts=searchTerms(text,mode,by);
  const rank=!isbn&&!id&&mode==="auto"?autoRanker(parts.title?parts.title+" "+parts.author:text):null;
  const matches = [];
  for (const book of books) {
    if (!book.title) continue;
    if(id?.field==="amazon"||rank){
      const score=rank?rank(book):String(book.asin||"").trim().toUpperCase()===id.value?0:4;
      if(score<4)matches.push({book,score});
      continue;
    }
    const title = cleanSearchText(book.title), writer = cleanSearchText(book.author);
    const partial = mode === "author" ? writer.includes(query)
      : mode === "title-author" ? title.includes(query) && writer.includes(author)
      : title.includes(query) || writer === query;
    const score = isbn ? (normISBN(book.isbn || "") === isbn ? 0 : 99)
      : mode === "title-author" && title === query && writer === author ? 1
      : title === query ? 2 : partial && query.length >= 3 ? 3 : 99;
    if (score < 99) matches.push({book,score});
  }
  return matches.sort((a,b) => a.score-b.score || a.book.title.localeCompare(b.book.title))
    .slice(0,8);
}

// A source may stall during authentication, transport or JSON decoding.
export async function bounded(task, parent, ms) {
  const controller = new AbortController();
  let timer, cancel;
  const timeout = new Promise((_, reject) => {
    cancel = () => {
      controller.abort();
      reject(Error("Lookup interrupted."));
    };
    timer = setTimeout(cancel, ms);
    parent?.addEventListener("abort", cancel);
  });
  try {
    if (parent?.aborted) cancel();
    return await Promise.race([timeout, Promise.resolve().then(() => {
      if (controller.signal.aborted) throw Error("Cancelled");
      return task(controller.signal);
    })]);
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener("abort", cancel);
  }
}

// Bounded, per-account counters only. Piggyback on the next catalog
// cache miss. Never make a request just to record search statistics.
const counters=new WeakMap();
function recordSearch(account,seen,exact,attempted){
  if(!account?.uid)return;
  const total=counters.get(account)||{searches:0,exact:0,fallback:0,sources:{}};
  if(total.searches>=100)return;
  total.searches++;total.exact+=Number(exact);total.fallback+=Number(attempted);
  for(const [name,outcome] of seen){
    const v=total.sources[name]||[0,0,0,0];
    v[0]++;v[1]+=Number(outcome>0);v[2]+=Number(outcome===2);v[3]+=Number(outcome<0);
    total.sources[name]=v;
  }
  counters.set(account,total);
}
function pendingStats(account){
  const summary=counters.get(account);counters.delete(account);
  return summary?{providerSummary:summary}:{};
}
let googlePause=0;
const pendingGoogle=new WeakMap();
async function googleMiss(account,data,signal){
  if(Date.now()<googlePause||!account?.getIdToken)return [];
  let map=pendingGoogle.get(account);
  if(!map){map=new Map();pendingGoogle.set(account,map)}
  const id=JSON.stringify(data);
  if(map.has(id))return map.get(id);
  const task=(async()=>{
    const token=await account.getIdToken();
    if(signal.aborted)throw Error("Cancelled");
    const r=await firebaseFetch("https://us-central1-thousandth-chapter-dev.cloudfunctions.net/ttcCatalogLookup",{
      method:"POST",signal,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
      body:JSON.stringify({data:{...data,googleFallback:1,freeVersion:2}})});
    if(!r.ok)throw Error("Unavailable");
    const {result}=await r.json();
    if(Number.isFinite(result?.until))googlePause=Math.max(googlePause,result.until);
    if(!Array.isArray(result?.items)||result.unavailable||result.disabled)throw Error("Unavailable");
    return result.items.filter(x=>x?.volumeInfo?.title).map(googleBook).map(b=>({...b,cover:"",referenceSource:"Google Books"}));
  })();
  map.set(id,task);
  try{return await task}finally{map.delete(id)}
}

async function catalogRead(account,data,signal,fresh=false){
  const active=await policy();
  const modern=Number.isSafeInteger(active.routerRevision);
  const scope=data.openISBN?["finna","wikidata","poland","dnb",...(modern?["isbnio","datacite","crossref"]:[])].filter(k=>active[k]):[];
  if(data.externalText===1?false:data.openISBN?!scope.length:!active.catalog)return [];
  return pageReads.read(account,"catalog",[data.isbn,searchCacheIdentity(data.title),searchCacheIdentity(data.author),data.candidatePage||0,data.externalText||0,data.offset||0,data.queryMode||"",searchCacheIdentity(data.query||""),data.cursor||null,active.google,active.open,active.googleArt,active.openArt,active.routerRevision,...(data.editionWork?[data.editionWork]:[]),...scope],async child=>{
    const token=await account.getIdToken();
    if(child.aborted)throw Error("Cancelled");
    const response=await firebaseFetch("https://us-central1-thousandth-chapter-dev.cloudfunctions.net/ttcCatalogLookup",{
      signal:child,method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
      body:JSON.stringify({data:{...data,...pendingStats(account),freeVersion:2,...(modern&&data.openISBN?{router:1}:{})}}),
    });
    if(!response.ok)throw Error("Catalog unavailable.");
    const {result}=await response.json();
    if(!Array.isArray(result?.books))throw Error("Invalid catalog response.");
    if(data.openISBN){
      if(result.incomplete)throw Error("Some open sources unavailable.");
      return result.books.filter(b=>b?.isbn===data.isbn&&scope.includes(b.source)&&typeof b.title==="string"&&b.title.trim())
       .map(b=>({isbn:data.isbn,title:b.title,...(typeof b.author==="string"?{author:b.author}:{}),referenceSource:b.source==="isbnio"&&/^[a-z0-9]{2,20}$/.test(b.origin)?"ISBN.io · "+b.origin:b.source}));
    }
    // Older catalog servers can return approved community uploads. Hide the pixels
    // at the network boundary only. Never mutate personal library photos.
    const rows=result.books.map(book=>{
      if(!book?.catalogCoverApproved&&!String(book?.cover||"").startsWith("data:"))return book;
      const {cover,catalogCoverApproved,...metadata}=book;return metadata;
    });
    if(data.externalText===1)return result.externalText===1?{rows,enabled:result.enabled===true,nextOffset:result.nextOffset}: {rows:[],enabled:false,nextOffset:null};
    if(data.candidatePage===1)return {rows,nextCursor:result.nextCursor||null,modern:Object.hasOwn(result,"nextCursor")};
    return rows;
  },{signal,ttl:300000,fresh});
}
export async function findBooks(account,text,mode,author,offset=0) {
  const page = await lookupPage(account,text,mode,author,{offset});
  if (!page.rows.length && page.failed.length)
    throw Error("Search could not be completed. Try again or use Manual Entry.");
  return page.rows;
}

export async function lookupPage(
  account,
  text,
  mode = "auto",
  author = "",
  {offset=0, previous, evidence, recoverEdition=false, review=false, skipCatalog=false, expand=false, visible=0, retry=false, signal, timeout=12000, onProgress, visibleLimit=10} = {},
) {
  let q = text.trim();
  const
    numericISBN = ["isbn","auto","asin"].includes(mode) &&
      /^[0-9Xx -]+$/.test(q) && validISBN(cleanISBN(q)),
    key = numericISBN ? null : searchIdentifier(q, mode);
  if (!q || (mode === "title-author" && !author.trim()))
    throw Error("Enter the search details.");
  if (key?.invalidLink || (mode === "asin" && !key && !numericISBN))
    throw Error("Check the ASIN or book link.");

  const isbn = numericISBN ? normISBN(q) : "";
  // Declining an exact edition does not mean excluding TTC's other title
  // or author matches. The expanded text result set must retain its catalog.
  skipCatalog=skipCatalog&&!!(isbn||key);
  if (mode === "isbn" && !isbn) throw Error("Check the ISBN before searching.");
  const parts = searchTerms(q, mode, author.trim());
  let autoRank;
  if(mode==="auto"&&!isbn&&!key){
    if(parts.title&&parts.author){
      q=parts.title;author=parts.author;mode="title-author";
      autoRank=resultRanker(q,mode,author);
    }else{
      q=q.replace(/[^\p{L}\p{N}’']+/gu," ").trim();
      if(!q)throw Error("Enter a title or author.");
      autoRank=resultRanker(q,mode,author);
    }
  }
  const relaxedTitle=parts.title?withoutTitleArticle(parts.title):"";
  const relaxedQuery=mode==="auto"&&!parts.author?withoutTitleArticle(q):mode==="title"?withoutTitleArticle(q):q;
  const hasArticle=!isbn&&!key&&mode!=="author"&&(relaxedTitle!==parts.title||relaxedQuery!==q);
  const providerParts=hasArticle?{...parts,title:relaxedTitle}:parts;
  const providerQuery=hasArticle?relaxedQuery:q;
  async function catalog(signal) {
    const data={isbn,title:isbn?"":parts.title||(!parts.author?q:""),author:isbn?"":parts.author||""};
    let found=await catalogRead(account,data,signal,retry);
    // An unqualified Auto search can be a person's name. Try the author
    // index only when the initial title lookup did not find anything.
    if(!found.length&&!review&&!isbn&&mode==="auto"&&!parts.title&&!parts.author)
      found=await catalogRead(account,{isbn:"",title:"",author:q},signal,retry);
    return found.filter(b=>b?.title).map(b=>({...bookSeed(b,true),referenceSource:"TTC Catalog"}));
  }
  async function catalogText(child,start){
    const queryMode=mode==="auto"&&parts.author&&parts.title?"title-author":mode==="author"?"author":mode==="title-author"?"title-author":mode==="title"?"title":"auto";
    const articlePage=hasArticle&&start?.articleFallback===1;
    const requestData=(relaxed,cursor)=>{
      const p=relaxed?providerParts:parts,query=relaxed?providerQuery:q;
      return {isbn:"",title:p.title||(!p.author?query:""),author:p.author||"",candidatePage:1,queryMode,query:queryMode==="auto"?autoCatalogPrefix(query):query,
        ...(cursor&&typeof cursor==="object"?{cursor:{phase:cursor.phase,last:cursor.last}}:{})};
    };
    let data=requestData(articlePage,start),found=await catalogRead(account,data,child,retry),fallback=articlePage;
    if(!found.modern&&!found.rows?.length&&queryMode==="auto")
      found=await catalogRead(account,{...data,title:"",author:q},child,retry);
    // Preserve exact original-title matches and only perform one relaxed
    // lookup when the original initial catalog page is genuinely empty.
    // Cache identity matches a direct search for the stripped title.
    if(hasArticle&&!articlePage&&!start&&!found.rows?.length&&!found.nextCursor){
      fallback=true;found=await catalogRead(account,requestData(true,null),child,retry);
    }
    const rows=(found.rows||[]).filter(b=>b?.title).map(b=>{
      if(b.catalogStatus==="unverified")return {...bookSeed({...b,cover:""}),catalogStatus:"unverified",referenceSource:"TTC Catalog · Unverified"};
      return {...bookSeed(b,true),catalogStatus:"verified",referenceSource:"TTC Catalog"};
    });
    return {rows,count:rows.length,nextCursor:found.nextCursor&&fallback?{...found.nextCursor,articleFallback:1}:found.nextCursor};
  }
  async function openLibraryText(child,start){
    const queryMode=mode==="auto"&&parts.author&&parts.title?"title-author":mode==="author"?"author":mode==="title-author"?"title-author":mode==="title"?"title":"auto";
    const found=await catalogRead(account,{isbn:"",externalText:1,queryMode,query:queryMode==="auto"?autoProviderQuery(providerQuery):providerQuery,title:providerParts.title,author:parts.author,offset:start||0},child,retry);
    const rows=(found.rows||[]).filter(b=>b?.catalogStatus==="external"&&b.title).map(b=>({...bookSeed({...b,cover:""}),catalogStatus:"external",referenceSource:"Open Library",referenceURL:b.referenceURL,workKey:b.workKey,editionKey:b.editionKey}));
    return {rows,count:rows.length,nextOffset:found.nextOffset};
  }
  const flags=await policy();
  const seen=new Map(),rank=resultRanker(q,mode,parts.author||author);
  const exact=b=>isbn?normISBN(b.isbn||"")===isbn:!!rank&&rank(b)===0;
  const measured=expand&&!key&&!previous&&!retry&&!offset&&!skipCatalog;
  function note(name,list){
    const source=({catalogText:"catalog",openAlt:"open",openLibraryText:"open"})[name]||name;
    const score=list===null?-1:list.some(exact)?2:list.length?1:0;
    seen.set(source,Math.max(seen.get(source)??-1,score));
  }
  if(signal?.aborted)throw Error("Search cancelled.");
  const catalogOnly=flags.catalog&&!flags.open&&!flags.google;
  const onlineTextAllowed=!!account?.getIdToken&&!flags.open&&Number.isSafeInteger(flags.routerRevision);
  const enabled=name=>["google","googleAlt","feed"].includes(name)?false:name==="finnaText"&&finnaPaused()?false:name==="openLibraryText"?onlineTextAllowed:(name!=="crossref"||!Number.isSafeInteger(flags.routerRevision))&&!!flags[({catalog:"catalog",catalogText:"catalog",editions:"open",open:"open",openAlt:"open",google:"google",googleAlt:"google",feed:"google",crossref:"crossref",finnaText:"finna",crossrefText:"crossref",dataciteText:"datacite",audioSiloText:"audioSilo"})[name]];
  let catalogUnavailable=false;
  if (review && !skipCatalog && flags.catalog && !key && account?.getIdToken) {
    if(signal?.aborted)throw Error("Search cancelled.");
    const startUID=account.uid;
    const cacheKey=isbn?isbn+":"+[flags.google,flags.open,flags.googleArt,flags.openArt].join(":"):"";
    const cached=verifiedEditions.get(account,cacheKey);
    if(cached){if(measured)recordSearch(account,new Map([["catalog",2]]),true,false);return {candidates:[cached]}}
    let matches = [];
    try {
      matches = (await bounded(catalog,signal,Math.min(timeout,7000)))
        .filter(b => validISBN(cleanISBN(b.isbn || "")) && (!isbn || normISBN(b.isbn) === isbn))
        .slice(0,8);
    } catch {
      catalogUnavailable=true;
      if (signal?.aborted) throw Error("Search cancelled.");
    }
    if(signal?.aborted||startUID!==account.uid)throw Error("Search cancelled.");
    note("catalog",catalogUnavailable?null:matches);
    if(matches.length){
      if(measured)recordSearch(account,seen,matches.some(exact),false);
      if(isbn)verifiedEditions.put(account,cacheKey,matches[0]);
      return {candidates:matches};
    }
  }
  const words = mode === "title-author" ? providerParts.title + " " + parts.author : providerQuery;
  const terms = {q, mode, isbn, ...parts,autoRank};
   const relevant=isbn||key?()=>true:textRelevance(q,mode,parts.author||author);
   const eligible=b=>!!b?.title&&keepSearchEdition(b)&&relevant(b);
  const providerTerms = {q:providerQuery,mode,isbn,...providerParts};
  async function open(child, start, alternate = false) {
    if (isbn && !alternate) {
      const code = "ISBN:" + isbn;
      const found = await fetchJSON(
        "https://openlibrary.org/api/books?jscmd=data&format=json&bibkeys=" + code, child);
      const item = found[code];
      if (!item) return [];
      const ids = [...(item.identifiers?.isbn_13 || []), ...(item.identifiers?.isbn_10 || [])]
        .filter(id => validISBN(cleanISBN(id)));
      if (ids.length && !ids.some(id => normISBN(id) === isbn)) return [];
      return [openLibraryBook(item, isbn)];
    }
    const query = isbn ? {isbn} : alternate
      ? {[parts.title || parts.author ? "q" : "title"]:words}
      : providerParts.title || providerParts.author ? providerParts : {q:autoProviderQuery(providerQuery)};
    const fields = "key,title,author_name,first_publish_year,cover_i,number_of_pages_median,subject,language,publisher,editions,editions.key,editions.title,editions.isbn,editions.cover_i,editions.publish_date,editions.publisher,editions.language";
    const params = Object.entries(query).filter(([,v]) => v)
      .map(([k,v]) => k + "=" + encodeURIComponent(v)).join("&");
    const found = await fetchJSON("https://openlibrary.org/search.json?" +
      params + "&fields=" + fields + "&limit=20&offset=" + start, child);
    const docs = found.docs || [];
    return {rows:docs.flatMap(work => searchEditionRows(work)), count:docs.length,
      total:found.numFound ?? found.num_found};
  }
  const providers = key ? {
    editions: (child, start) => fetchIdentifierEditions(key, start, url => fetchJSON(url, child))
  } : { ...(account?.getIdToken && !isbn && expand && !skipCatalog ? {catalogText} : {}),
    ...(account?.getIdToken && !offset && (!expand||catalogOnly) && !review && !skipCatalog && (isbn||!expand) ? {catalog} : {}), open };
  // Author/title searches use the already authorized open metadata providers
  // as real in-app results, not an external web-search link. These
  // requests only run after the explicit search flow's TTC Catalog step.
  if (!isbn && !key && expand) {
    if(onlineTextAllowed)providers.openLibraryText=openLibraryText;
    for(const [name,fn] of [["finnaText",finnaText],["crossrefText",crossrefText],["dataciteText",dataciteText],["audioSiloText",audioSiloText]]){
      providers[name]=(child,start)=>{
        const request=signal=>fn(providerTerms,start,url=>fetchJSON(url,signal));
        return account?.uid?pageReads.read(account,"publicTextMetadata",[name,mode,searchCacheIdentity(providerQuery),searchCacheIdentity(author),start],request,{signal:child,ttl:300000,fresh:retry}):request(child);
      };
    }
  }
  const cursors = {...(previous?.cursors || Object.fromEntries(
    Object.keys(providers).map(name => [name, offset])
  ))};
  Object.assign(providers, {
    openAlt: (child,start) => open(child,start,true),
    crossref: child => crossrefEdition(isbn,url => fetchJSON(url,child)),
  });
  const failed = retry ? [] : [...(previous?.failed || [])];
  const rows = (previous?.rows || []).filter(b=>isbn||key||eligible(b)).map(b => {
    const copy = {...b};
    catalogImageChoices.set(copy,imageChoices(b));
    return copy;
  });
  let locked=Math.min(visible,rows.length),publishedCount=locked;
  const progressive=typeof onProgress==="function";
  const visibleNow=()=>Math.max(0,Number(typeof visibleLimit==="function"?visibleLimit():visibleLimit)||0);
  function lockBrowsed(){if(progressive&&!autoRank)locked=Math.max(locked,Math.min(publishedCount,visibleNow()));}
  function sortUnseen(){
    if(isbn||key)return;
    lockBrowsed();
    const rest=rows.splice(locked);
    rows.push(...sortSearchRows(rest,terms));
  }
  function publish(){
    if(!progressive||signal?.aborted||!rows.length)return;
    // Auto ranks the current page as results arrive. Prior pages stay fixed.
    sortUnseen();
    // Do not crowd the first screen with unrelated fallback hits just
    // because that database answered first. Weak hits were already excluded.
    const relevantEnd=isbn||key?rows.length:locked+rows.slice(locked).filter(b=>searchRank(b,terms)<4).length;
    if(!relevantEnd)return;
    if(!autoRank)locked=Math.max(locked,Math.min(relevantEnd,visibleNow()));
    publishedCount=relevantEnd;
    const snapshot=rows.slice(0,relevantEnd).map(b=>{
      const copy={...b};
      catalogImageChoices.set(copy,imageChoices(b));
      return copy;
    });
    onProgress({rows:snapshot,cursors:{...cursors},failed:[...failed],
      more:Object.keys(cursors).some(name=>!failed.includes(name))});
  }
  function accept(name,response){
      if(signal?.aborted)return;

      if (response.status === "rejected") {
        note(name,null);failed.push(name);
        return;
      }
      const value = response.value;
      const count = value.count ?? value.length;
      const raw = value.rows ?? value;
      const incoming = isbn||key ? raw : raw.filter(eligible);
      note(name,incoming);
      if(evidence){
        const reviewSource=({catalog:"TTC Catalog",catalogText:"TTC Catalog",openLibraryText:"Open Library",google:"Google Books",open:"Open Library",openAlt:"Open Library",googleAlt:"Google Books",finnaText:"Finna",crossrefText:"Crossref",dataciteText:"DataCite",audioSiloText:"AudioSilo Meta"})[name];
        if(reviewSource)for(const row of incoming)evidence.push({...row,reviewSource});
      }
      mergeSearchBooks(rows, isbn ? incoming.filter(b => normISBN(b.isbn || "") === isbn) : incoming);
      if(name==="openLibraryText"){
        if(Number.isInteger(value.nextOffset)&&value.nextOffset>0)cursors[name]=value.nextOffset;else delete cursors[name];
        return;
      }
      if(name==="catalogText"){
        if(value.nextCursor)cursors[name]=value.nextCursor;else delete cursors[name];
        return;
      }
      // An Open Library work may contain several editions. Advance by works.
      cursors[name] += count;
      if (isbn || name === "catalog" || !count ||
          (Number.isFinite(value.total) ? cursors[name] >= value.total : count < 20))
        delete cursors[name];
  }
  async function batch(names) {
    for(const name of names)if(!enabled(name))delete cursors[name];
    names=names.filter(enabled);
    // Keep TTC at the front of the request order. Opt-in consumers can
    // receive each settled result independently; other consumers retain
    // the deterministic provider priority and final-only contract.
    const requests=names.map(name=>bounded(child=>providers[name](child,cursors[name]),signal,timeout));
    if(progressive){
      await Promise.all(requests.map((request,i)=>request.then(
        value=>({status:"fulfilled",value}),
        reason=>({status:"rejected",reason})
      ).then(response=>{
        if(signal?.aborted)return;
        accept(names[i],response);
        if(response.status==="fulfilled"&&(response.value.rows??response.value).length)publish();
      })));
    }else{
      const responses=await Promise.allSettled(requests);
      if(!signal?.aborted)responses.forEach((response,i)=>accept(names[i],response));
    }
    if(signal?.aborted)throw Error("Search cancelled.");
  }
  await batch(Object.keys(cursors).filter(name =>
    retry ? previous?.failed.includes(name) : !previous?.failed.includes(name)
  ));
  if (recoverEdition && isbn && !rows.length && failed.includes("open")) {
    cursors.openAlt = 0;
    await batch(["openAlt"]);
  }
  if (expand && !key && !previous && !offset &&
      !rows.some(b => isbn ? !!b.author : searchRank(b,terms) === 0)) {
    const extra = [];
    if (isbn || !failed.includes("open")) extra.push("openAlt");

    if (isbn&&!Number.isSafeInteger(flags.routerRevision)) extra.push("crossref");
    for (const name of extra) cursors[name] = 0;
    await batch(extra);
  }
  sortUnseen();
  // v1.24.3 alternate-title exception, original/app.js lines 2774–2786.
  const paperback = "9798329347371";
  if ((flags.open||flags.google) && expand && !previous && !key && !offset &&
      (isbn === paperback || (!isbn && mode !== "author" && mode !== "asin" &&
        /^dead med(?: freida mcfadden)?$/.test(cleanSearchText(q)))) &&
      !rows.some(b => cleanSearchText(b.title) === "dead med")) {
    const matches = isbn ? [] : (await lookupPage(null, paperback, "isbn", "", {signal,timeout})).rows.filter(keepSearchEdition);
    if (!matches.length) matches.push({
      title:"Dead Med",author:"Freida McFadden",isbn:paperback,format:"Physical",
      referenceSource:"Jackson Public Library catalog",referenceURL:"https://jacksonlibrary.org/Record/151629"
    });
    // Preserve partial results already visible if a fallback contributes.
    if(progressive&&locked)mergeSearchBooks(rows,matches);
    else{mergeSearchBooks(matches,rows);rows.splice(0,rows.length,...matches);}
  }
  if(catalogUnavailable&&!expand)failed.push("catalog");
  const supplemental=isbn&&account?.getIdToken&&(flags.isbnio||flags.datacite||(Number.isSafeInteger(flags.routerRevision)&&flags.crossref)||flags.finna||flags.poland||flags.dnb||flags.wikidata);
  if(supplemental&&!rows.length&&!offset&&(!previous||retry)){
    try{
      // The modern server has a hard 8s search budget. Allow 2s for the
      // callable transport/auth overhead, but never extend a shorter caller
      // deadline or the previous installed server's original allowance.
      const serverAllowance=Number.isSafeInteger(flags.routerRevision)?10000:8000;
      const extra=await bounded(child=>catalogRead(account,{isbn,openISBN:true},child,retry),signal,Math.min(timeout,serverAllowance));
      if(signal?.aborted)throw Error("Search cancelled.");
      note("openISBN",extra);mergeSearchBooks(rows,extra);
      if(extra.length)publish();
      if(evidence)for(const b of extra)evidence.push({...b,reviewSource:b.referenceSource});
    }catch{
      if(signal?.aborted)throw Error("Search cancelled.");
      failed.push("openISBN");
    }
  }
  if(measured&&!signal?.aborted){
    const hit=rows.some(exact);
    const attempt=!hit&&flags.googleFallback===true&&account?.getIdToken&&Date.now()>=googlePause;
    if(attempt){
      try{
        const results=await bounded(child=>googleMiss(account,{isbn,title:isbn?"":parts.title||(!parts.author?q:""),author:isbn?"":parts.author||""},child),signal,8000);
        if(signal?.aborted)throw Error("Cancelled");
        const eligible=results.filter(b=>isbn?exact(b):keepSearchEdition(b));
        note("google",eligible);mergeSearchBooks(rows,eligible);sortUnseen();
        if(evidence)for(const row of eligible)evidence.push({...row,reviewSource:"Google Books"});
        if(eligible.length)publish();
      }catch{
        if(signal?.aborted)throw Error("Cancelled");
        note("google",null);
      }
    }
    recordSearch(account,seen,hit,!!attempt);
  }
  const paused=!flags.catalog&&!flags.open&&!flags.google&&!(isbn&&flags.crossref&&!Number.isSafeInteger(flags.routerRevision))&&!supplemental&&!(expand&&!isbn&&!key&&((flags.finna&&!finnaPaused())||flags.crossref||flags.datacite||flags.audioSilo));
  return {rows, cursors, failed, ...(paused?{paused:true}:{}),
    more:Object.keys(cursors).some(name => !failed.includes(name))};
}

export async function matchCatalog(account, query, parent) {
  const q = query.trim();
  const isbn = validISBN(cleanISBN(q)) ? normISBN(q) : "";
  if (!isbn && q.length < 3) throw Error("Enter at least three characters.");
  const terms=searchTerms(q,"auto","");
  return bounded(async signal=>{
  const data={isbn,title:isbn?"":terms.title||(!terms.author?q:""),author:isbn?"":terms.author||""};
  return (await catalogRead(account,data,signal))
    .filter(
      (x) =>
        x.title &&
        validISBN(cleanISBN(x.isbn || "")) &&
        (!isbn || normISBN(x.isbn) === isbn),
    )
    .slice(0, 8)
    .map((b) => ({ ...bookSeed(b,true), sourceId: "catalog" }));
  },parent,7000);
}

// Fill gaps only from an exact ISBN. A confirmed TTC entry needs no extra lookup.
export async function completeEdition(seed, signal) {
  const isbn = cleanISBN(seed.isbn || "");
  if (!validISBN(isbn) || seed.matchingLinks?.some(link => link.source === "catalog") ||
      ttcCatalogFields.every(k => catalogFieldPresent(seed[k]))) return seed;
  if(!(await policy()).enrich)return seed;
  const result = {...seed};
  try {
    const page = await lookupPage(null, normISBN(isbn), "isbn", "", {
      signal, timeout:3500, recoverEdition:true,
    });
    for (const match of page.rows) {
      if (normISBN(match.isbn || "") !== normISBN(isbn)) continue;
      for (const key of ttcCatalogFields) {
        if (catalogFieldPresent(result[key]) || !catalogFieldPresent(match[key])) continue;
        if (key === "cover" && !catalogCoverFromProvider(match[key])) continue;
        result[key] = match[key];
      }
    }
  } catch (error) {
    if (signal.aborted) throw error;
    // An offline provider must not prevent editing an already confirmed book.
  }
  return result;
}

export async function shoppingEdition(account,code,signal) {
  const page=await lookupPage(account,code,"isbn","",{signal,review:true});
  const hit=(page.candidates||page.rows).find(b=>normISBN(b.isbn||"")===normISBN(code)&&typeof b.title==="string"&&b.title.trim());
  if(!hit&&(page.paused||page.failed?.length))throw Error("Edition lookup unavailable.");
  return hit||null;
}




// Explicit action only. Preserve the outer search cursor and source ordering.
// Load one work page per tap, and reuse the existing title/author cache.
export async function discoverEditions(account,group,previous,signal,editionGroups){
  const seed=group.books[0],title=seed.title.trim(),author=seed.author.trim();
  if(!account?.getIdToken||!title||!author||signal.aborted)throw Error("Search unavailable");

  const same=rows=>editionGroups(rows).find(g=>g.key===group.key)?.books||[];
  const query=withoutTitleArticle(title);
  const state={...previous};
  const merged=group.books.map(b=>{const copy={...b};catalogImageChoices.set(copy,imageChoices(b));return copy});
  if(!state.work){
    const result=await lookupPage(account,title,"title-author",author,{expand:true,signal,previous:state.next});
    const hits=same(result.rows);
    mergeSearchBooks(merged,hits);
    state.next=result.more?{rows:[],cursors:result.cursors,failed:result.failed}:null;
    state.partial=!!result.failed.length;
    state.work=hits.find(b=>/^\/works\/OL\d+W$/.test(b.workKey||"")&&!state.completed?.includes(b.workKey))?.workKey;
    state.offset=0;
    if(state.work){
      // Leave space for the shared provider's one-request-per-second policy.
      await new Promise(resolve=>setTimeout(resolve,1100));
    }
  }
  if(signal.aborted)throw Error("Search cancelled");
  let retry=false;
  if(state.work){
    try{
      const data={isbn:"",externalText:1,queryMode:"title-author",query,title:query,author,editionWork:state.work,offset:state.offset};
      const page=await bounded(child=>catalogRead(account,data,child),signal,8000);
      if(!page.enabled)throw Error("Unavailable");
      const editions=page.rows.filter(b=>keepSearchEdition(b)&&b.workKey===state.work&&b.editionKey&&b.catalogStatus==="external")
        .map(b=>({...bookSeed(b),catalogStatus:"external",referenceSource:"Open Library",referenceURL:b.referenceURL,workKey:b.workKey,editionKey:b.editionKey}));
      mergeSearchBooks(merged,same(editions));
      if(Number.isInteger(page.nextOffset)&&page.nextOffset>state.offset)state.offset=page.nextOffset;
      else {state.completed=[...(state.completed||[]),state.work];state.work=null;}
    }catch(e){if(signal.aborted)throw e;retry=true;state.work=null;state.next=null;}
  }
  if(signal.aborted)throw Error("Search cancelled");
  const specific=merged.filter(b=>b.isbn||b.asin||b.editionKey||b.format||b.edition);
  const books=specific.length?merged.filter(b=>specific.includes(b)||!b.workKey):merged;
  const partial=retry||state.partial;
  return {books,state,partial,done:!partial&&!state.work&&!state.next};
}
