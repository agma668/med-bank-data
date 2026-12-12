import fs from 'node:fs';
const bankPath='D:/MED-BANK/03-questions/BANK.jsonl';
const bakPath='D:/MED-BANK/03-questions/_bak/BANK.pre-crossref.jsonl';
const bank=fs.readFileSync(bankPath,'utf8').trim().split('\n').map(JSON.parse);
const bak=new Map(fs.readFileSync(bakPath,'utf8').trim().split('\n').map(JSON.parse).map(r=>[r.id,r]));

function stripLead(t){ return t.replace(/^[\s|"'`‘’“”\-–—]+/,'').trim(); }
function isClean(raw){
  const t=stripLead(raw.replace(/\s+/g,' '));
  if(t.length<2) return null;
  if(t.length>50) return null;                       // bleed
  if(/[^\x20-\x7E]/.test(t)) return null;            // non-ascii OCR noise
  if(/[~`^¢|]/.test(t)) return null;
  if(!/[A-Za-z]{3,}/.test(t)) return null;           // needs a real word
  if(/(?:^|[\s|])([A-Da-d])\1?\s*[.)]\s*\S/.test(t)) return null; // swallowed next option
  if(/[)\]|]\s*[)\]|]/.test(t)) return null;         // stray bracket noise
  if(/(?:\s+[a-z]{1,2}\s+){2,}/i.test(t)) return null; // fragment bleed
  if(t.split(/\s+/).length>8) return null;           // too many words = bleed
  return t;
}

let reverted=0, cleaned=0;
for(const r of bank){
  const b=bak.get(r.id); if(!b||!r.options) continue;
  for(const L of ['A','B','C','D']){
    const wasNull=!b.options?.[L];
    const now=r.options[L];
    if(!wasNull || !now) continue;
    const c=isClean(now);
    if(c===null){ r.options[L]=null; reverted++; }
    else if(c!==now){ r.options[L]=c; cleaned++; }
  }
}
fs.writeFileSync(bankPath,bank.map(r=>JSON.stringify(r)).join('\n')+'\n');
console.log('reverted garbage fills:',reverted,'stripped-noise fills:',cleaned);
const inc=bank.filter(r=>!['A','B','C','D'].every(L=>r.options&&r.options[L]));
console.log('incomplete now:',inc.length,'four-option:',bank.length-inc.length);
