import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

// Export generation is entirely on-device. No library data is sent to a PDF service.
const text=value=>String(value??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');
const dollars=value=>value===null||value===undefined||value===''?'Not Estimated':Number(value).toLocaleString('en-US',{style:'currency',currency:'USD'});

export async function createInsurancePdf(report,fontBytes){
  const pdf=await PDFDocument.create();pdf.registerFontkit(fontkit);
  if(!fontBytes){const response=await fetch('insurance-sans.ttf');if(!response.ok)throw Error('The report font is unavailable. Reopen the app while connected and retry.');fontBytes=await response.arrayBuffer();}
  const font=await pdf.embedFont(fontBytes,{subset:true});
  const supported=new Set(font.getCharacterSet()),missing=new Set();
  const printable=value=>Array.from(text(value)).map(ch=>{if(supported.has(ch.codePointAt(0))||ch==='\n')return ch;missing.add(ch);return '□';}).join('');
  const width=792,height=612,margin=30,bottom=34,ink=rgb(.12,.13,.16),muted=rgb(.36,.36,.4),accent=rgb(.34,.26,.44);
  let page,y;
  const wrap=(value,size,maxWidth)=>{
    const lines=[];
    for(const paragraph of printable(value).split(/\r?\n/)){
      let line='';for(const word of paragraph.split(/\s+/)){
        const candidate=line?line+' '+word:word;
        if(font.widthOfTextAtSize(candidate,size)<=maxWidth){line=candidate;continue;}
        if(line){lines.push(line);line='';}
        for(const ch of word){if(line&&font.widthOfTextAtSize(line+ch,size)>maxWidth){lines.push(line);line='';}line+=ch;}
      }lines.push(line);
    }return lines;
  };
  function newPage(){page=pdf.addPage([width,height]);y=height-margin;page.drawText('The Thousandth Chapter · Insurance Inventory',{x:margin,y,font,size:10,color:accent});y-=18;}
  function line(value,size=9,color=ink,indent=0){const lines=wrap(value,size,width-margin*2-indent);for(const item of lines){if(y<bottom+size)newPage();page.drawText(item,{x:margin+indent,y,font,size,color});y-=size+4;}}
  function gap(amount=7){y-=amount;}
  newPage();line(report.libraryName||'My Personal Library',17,accent);line('Prepared '+report.preparedAt,9,muted);
  line(report.summary,10);line('USD. Purchase prices and replacement estimates are separate. Missing estimates are excluded from the total. Estimates are not appraisals; coverage depends on your policy.',8,muted);gap();
  const columns=[['Title / Author',210],['ISBN / Edition',137],['Condition / Features',135],['Purchase',83],['Replacement',101]];
  function heading(){if(y<bottom+45)newPage();let x=margin;for(const [label,w]of columns){page.drawRectangle({x,y:y-7,width:w,height:20,color:rgb(.93,.91,.95)});page.drawText(label,{x:x+5,y,font,size:8,color:accent});x+=w;}y-=24;}
  heading();
  for(const book of report.books){
    const values=[book.title+'\n'+book.author,[book.isbn,book.edition].filter(Boolean).join('\n'),[book.condition,book.features].filter(Boolean).join('\n'),dollars(book.price),dollars(book.replacementValue)];
    const cells=values.map((value,i)=>wrap(value,8,columns[i][1]-10));let remaining=Math.max(...cells.map(x=>x.length));let offset=0;
    while(remaining>0){if(y<bottom+23){newPage();heading();}const count=Math.min(remaining,Math.max(1,Math.floor((y-bottom-9)/11)));let x=margin;for(let i=0;i<cells.length;i++){for(let j=0;j<count&&offset+j<cells[i].length;j++)page.drawText(cells[i][offset+j],{x:x+5,y:y-j*11,font,size:8,color:ink});x+=columns[i][1];}y-=count*11+7;page.drawLine({start:{x:margin,y:y+9},end:{x:margin+columns.reduce((n,c)=>n+c[1],0),y:y+9},color:rgb(.85,.85,.87),thickness:.5});remaining-=count;offset+=count;}
  }
  if(report.books.some(book=>book.details?.length)){
    newPage();line('Valuation Sources And Supporting Records',15,accent);line('Private records entered by the library owner. Attached documents are available from the book in Insurance Center.',8,muted);gap();
    for(const book of report.books){if(!book.details?.length)continue;if(y<bottom+75)newPage();line(book.title+' · '+book.author,11,accent);for(const detail of book.details)line(detail,8);gap(10);}
  }
  if(missing.size){gap();line('Some characters are unavailable in the report font and appear as □. The spreadsheet export preserves the original text.',8,muted);}
  const pages=pdf.getPages();pages.forEach((p,i)=>p.drawText('Page '+(i+1)+' Of '+pages.length,{x:margin,y:17,font,size:8,color:muted}));
  pdf.setTitle('Insurance Inventory');pdf.setAuthor('The Thousandth Chapter');pdf.setSubject('Private Physical Library Inventory');pdf.setCreationDate(new Date());
  return pdf.save();
}

function base64(bytes){let s='';for(let i=0;i<bytes.length;i+=32768)s+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(s);}
export async function saveFile(name,data,type,{current=()=>true,native=globalThis.Capacitor?.isNativePlatform?.(),filesystem=Filesystem,share=Share,title='Insurance Inventory',dialogTitle='Save Or Share Your Inventory'}={}){
  if(!current())throw Error('Account changed. Create the report again.');
  const blob=data instanceof Blob?data:new Blob([data],{type});
  if(native){
    // Cache is already shareable on Android and requires no storage permission.
    const bytes=new Uint8Array(await blob.arrayBuffer());if(!current())throw Error('Account changed. Create the report again.');
    const safeName=String(name).replace(/[^a-zA-Z0-9._-]/g,'_'),path='insurance-exports/'+Date.now()+'-'+Math.random().toString(36).slice(2)+'-'+safeName;
    const written=await filesystem.writeFile({path,data:base64(bytes),directory:Directory.Cache,recursive:true});
    try{if(!current())throw Error('Account changed. Create the report again.');await share.share({title,files:[written.uri],dialogTitle});}
    finally{await filesystem.deleteFile({path,directory:Directory.Cache}).catch(()=>{});}
    return;
  }
  const url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download=name;document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
