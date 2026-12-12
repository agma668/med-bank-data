import fs from 'node:fs';
function walk(d){let r=[];for(const f of fs.readdirSync(d,{withFileTypes:true})){const p=d+'/'+f.name;if(f.isDirectory())r=r.concat(walk(p));else if(f.name.endsWith('.jsonl'))r.push(p);}return r;}
let mw=[];for(const f of walk('D:/MED-BANK/05-sorted/med-website')) mw=mw.concat(fs.readFileSync(f,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse));
const bank=fs.readFileSync('D:/MED-BANK/03-questions/BANK.jsonl','utf8').trim().split('\n').map(JSON.parse);
const norm=s=>(s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const recovered=bank.filter(r=>r.answer_source==='med-website-crossref');
// deterministic sample: every 30th
const sample=[];
const step=Math.floor(recovered.length/20);
for(let i=0;i<20;i++) sample.push(recovered[Math.min(i*step, recovered.length-1)]);
let hold=0, fail=0;
for(const r of sample){
  const mwMatch=mw.find(m=>m.answer && norm(m.stem)===norm(r.stem));
  const bankOpts=r.options||{};
  const mwOpts=mwMatch?mwMatch.options||{}:{};
  const mwAnsOpt=mwMatch?mwOpts[mwMatch.answer]:null;
  const bankAnsOpt=bankOpts[r.answer];
  const aligned = mwAnsOpt && bankAnsOpt && norm(mwAnsOpt)===norm(bankAnsOpt);
  const exactStem = mwMatch && norm(mwMatch.stem)===norm(r.stem);
  console.log('=====',r.id);
  console.log('STEM (bank):', (r.stem||'').slice(0,120));
  console.log('ANSWER (bank):', r.answer, '|', bankAnsOpt);
  console.log('MW match stem equal:', exactStem, '| MW answer:', mwMatch?mwMatch.answer:'', '| MW ans opt:', mwAnsOpt);
  console.log('OPTIONS bank:', JSON.stringify(bankOpts));
  console.log('OPTIONS mw  :', JSON.stringify(mwOpts));
  console.log('ALIGNED:', aligned);
  if(aligned) hold++; else fail++;
}
console.log('\nSUMMARY: hold=',hold,'fail=',fail,'of',sample.length);
