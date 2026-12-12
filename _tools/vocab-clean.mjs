import fs from 'node:fs';
const bankPath='D:/MED-BANK/03-questions/BANK.jsonl';
const bakPath='D:/MED-BANK/03-questions/_bak/BANK.pre-crossref.jsonl';
const bank=fs.readFileSync(bankPath,'utf8').trim().split('\n').map(JSON.parse);
const bakAll=fs.readFileSync(bakPath,'utf8').trim().split('\n').map(JSON.parse);
const bak=new Map(bakAll.map(r=>[r.id,r]));

const words=(s)=>(s||'').toLowerCase().match(/[a-z]{2,}/g)||[];
const vocab=new Set();
for(const r of bakAll){
  for(const w of words(r.stem)) vocab.add(w);
  for(const L of ['A','B','C','D']) for(const w of words(r.options?.[L])) vocab.add(w);
}
const COMMON=new Set('of the in is to at by or an as on no up do be it we he me my if so go a i and for with from that this these those all none true false both same different acid acids oxide copper silver gold iron water carbon oxygen hydrogen nitrogen sodium potassium calcium magnesium chloride sulphate nitrate carbonate phosphate hydroxide reaction solution compound element mixture'.split(/\s+/));
const CHEM=/^[A-Z0-9()\[\];+\-–]+$/;

function stripLead(t){ return t.replace(/^[\s|"'`‘’“”\-–—]+/,'').trim(); }
function ok(raw){
  const t=stripLead(raw.replace(/\s+/g,' '));
  if(t.length<3||t.length>45) return null;
  if(/[^\x20-\x7E]/.test(t)) return null;
  if(/[{}!@#&|~`^¢\\]/.test(t)) return null;
  if(!/[A-Za-z]{3,}/.test(t)) return null;
  if(/(?:^|[\s|])([A-Da-d])\1?\s*[.)]\s*\S/.test(t)) return null;
  if(/[)\]|]\s*[)\]|]/.test(t)) return null;
  const toks=t.split(/\s+/);
  if(toks.length>6) return null;
  for(const tok of toks){
    if(CHEM.test(tok)) continue;
    const lw=tok.replace(/[^A-Za-z]/g,'').toLowerCase();
    if(lw.length<3) {
      if(lw.length>=1 && !COMMON.has(lw) && !/^(of|in|is|to|at|by|or|an|as|on|no|up|do|be|it|we|he|me|my|if|so|go|a|i|ph|ml|mg|cm|mm|nm|kg|kj)$/i.test(lw)) return null;
      continue;
    }
    if(!vocab.has(lw) && !COMMON.has(lw)) return null;
  }
  if(/[({[]\s*$/.test(t)) return null;
  return t;
}
let reverted=0,kept=0;
for(const r of bank){
  const b=bak.get(r.id); if(!b||!r.options) continue;
  for(const L of ['A','B','C','D']){
    if(b.options?.[L]||!r.options[L]) continue;
    const c=ok(r.options[L]);
    if(c===null){ r.options[L]=null; reverted++; }
    else { if(c!==r.options[L]) r.options[L]=c; kept++; }
  }
}
fs.writeFileSync(bankPath,bank.map(r=>JSON.stringify(r)).join('\n')+'\n');
console.log('vocab reverted:',reverted,'kept fills:',kept);
const inc=bank.filter(r=>!['A','B','C','D'].every(L=>r.options&&r.options[L]));
console.log('incomplete:',inc.length,'four-option:',bank.length-inc.length);
