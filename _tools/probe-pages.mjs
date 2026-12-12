import fs from 'node:fs';
import path from 'node:path';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
const index=new Map();
(function walk(d){for(const f of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,f.name);if(f.isDirectory())walk(p);else if(f.name.endsWith('.pdf'))index.set(f.name.replace(/\.pdf$/,''),p);}})('D:/MED-BANK/01-pdfs');
const want=[['P-U03-rotational-circular-fluid',[2,3]],['EP-biology-u1-10',[8]],['C-U07-organic-hydrocarbons',[2,3]],['SW-lr',[1,7]]];
for(const [s,ps] of want){const pdf=index.get(s);if(!pdf){console.log(s,'NO PDF');continue;}
 const doc=await pdfjsLib.getDocument({data:new Uint8Array(fs.readFileSync(pdf))}).promise;
 console.log('====',s,'pages',doc.numPages,path.basename(pdf));
 for(const pn of ps){const pg=await doc.getPage(pn);const tc=await pg.getTextContent();const t=tc.items.map(x=>x.str).join(' ').replace(/\s+/g,' ').trim();console.log('--p'+pn,'len',t.length);console.log(t.slice(0,600));}
 await doc.destroy();}
