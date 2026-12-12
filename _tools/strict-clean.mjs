import fs from 'node:fs';
const bankPath='D:/MED-BANK/03-questions/BANK.jsonl';
const bakPath='D:/MED-BANK/03-questions/_bak/BANK.pre-crossref.jsonl';
const bank=fs.readFileSync(bankPath,'utf8').trim().split('\n').map(JSON.parse);
const bak=new Map(fs.readFileSync(bakPath,'utf8').trim().split('\n').map(JSON.parse).map(r=>[r.id,r]));
const ALLOW=new Set('DNA RNA ATP ADP NAD FAD GTP AMP GDP cAMP mRNA tRNA rRNA dsRNA pH XX XY XO CT MRI ECG EEG ADH FSH LH ACTH TSH GH PRL MSH HCG HCl NaCl NaOH CO2 H2O O2 N2 CH4 NH3 SO2 NO2 Hz kHz MHz GHz kJ mol kg cm mm nm km mL mg ug mcg mV kV mA'.split(/\s+/).map(s=>s.toUpperCase()));
function stripLead(t){ return t.replace(/^[\s|"'`‘’“”\-–—]+/,'').trim(); }
function isClean(raw){
  const t=stripLead(raw.replace(/\s+/g,' '));
  if(t.length<3||t.length>40) return null;
  if(/[^\x20-\x7E]/.test(t)) return null;
  if(/[{}!@#&|~`^¢\\]/.test(t)) return null;
  if(!/[A-Za-z]{3,}/.test(t)) return null;
  if(/(?:^|[\s|])([A-Da-d])\1?\s*[.)]\s*\S/.test(t)) return null;
  if(/[)\]|]\s*[)\]|]/.test(t)) return null;
  const toks=t.split(/\s+/);
  if(toks.length>6) return null;
  for(const tok of toks){
    const clean=tok.replace(/[,.;:()[\]]+$/,'');
    if(/^[A-Za-z]{1,2}$/.test(clean) && !/^(of|in|is|to|at|by|or|an|as|on|no|up|do|be|it|we|he|me|my|if|so|go|a|i)$/i.test(clean)) return null;
    if(/^[A-Z]{3,}$/.test(clean) && !ALLOW.has(clean.toUpperCase())) return null;
    if(/^[A-Z][a-z]?$/.test(clean) && clean.length<=2) return null;
    if(/[a-z][A-Z]/.test(clean)) return null; // mid-word case flip (Ty, oP, zH) 
  }
  if(/\)\s*$/.test(t) && (t.match(/\(/g)||[]).length!==(t.match(/\)/g)||[]).length) return null;
  if(/[({[]\s*$/.test(t)) return null;
  return t;
}
let reverted=0,cleaned=0;
for(const r of bank){
  const b=bak.get(r.id); if(!b||!r.options) continue;
  for(const L of ['A','B','C','D']){
    if(b.options?.[L]||!r.options[L]) continue;
    const c=isClean(r.options[L]);
    if(c===null){ r.options[L]=null; reverted++; }
    else if(c!==r.options[L]){ r.options[L]=c; cleaned++; }
  }
}
fs.writeFileSync(bankPath,bank.map(r=>JSON.stringify(r)).join('\n')+'\n');
console.log('strict reverted:',reverted,'stripped:',cleaned);
const inc=bank.filter(r=>!['A','B','C','D'].every(L=>r.options&&r.options[L]));
console.log('incomplete:',inc.length,'four-option:',bank.length-inc.length);
