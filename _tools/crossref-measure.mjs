import fs from 'node:fs';
function walk(d){let r=[];for(const f of fs.readdirSync(d,{withFileTypes:true})){const p=d+'/'+f.name;if(f.isDirectory())r=r.concat(walk(p));else if(f.name.endsWith('.jsonl'))r.push(p);}return r;}
let mw=[];for(const f of walk('D:/MED-BANK/05-sorted/med-website')) mw=mw.concat(fs.readFileSync(f,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse));
const bank=fs.readFileSync('D:/MED-BANK/03-questions/BANK.jsonl','utf8').trim().split('\n').map(JSON.parse);
const unanswered=bank.filter(r=>!r.answer && !r.answer_withheld);
const norm=s=>(s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const toks=s=>norm(s).split(' ').filter(t=>t.length>2);
const mwAns=mw.filter(x=>x.answer);

// exact stem index
const exactIndex=new Map();
for(const m of mwAns){ const k=norm(m.stem); if(!exactIndex.has(k)) exactIndex.set(k,[]); exactIndex.get(k).push(m); }

// inverted token index for fuzzy
const inv=new Map();
for(let i=0;i<mwAns.length;i++){
  for(const t of new Set(toks(mwAns[i].stem))){
    if(!inv.has(t)) inv.set(t,[]);
    inv.get(t).push(i);
  }
}

let exact=0, strong=0, aligned=0;
for(const r of unanswered){
  const k=norm(r.stem);
  // exact
  if(exactIndex.has(k)){
    exact++;
    // option alignment check
    const m=exactIndex.get(k)[0];
    const bankOpts=r.options||{}, mwOpts=m.options||{};
    let optMatch=0,optTotal=0;
    for(const L of ['A','B','C','D']){ if(bankOpts[L]&&mwOpts[L]){optTotal++;if(norm(bankOpts[L])===norm(mwOpts[L]))optMatch++;} }
    if(optTotal>=3 && optMatch>=Math.min(3,optTotal)) aligned++;
    continue;
  }
  // fuzzy: candidate MW rows sharing >=2 tokens
  const rt=new Set(toks(r.stem));
  if(rt.size<5) continue;
  const candSet=new Set();
  for(const t of rt){ const lst=inv.get(t); if(lst) for(const i of lst) candSet.add(i); }
  let bestSim=0, bestIdx=-1;
  for(const i of candSet){
    const mt=new Set(toks(mwAns[i].stem));
    let inter=0; for(const t of rt) if(mt.has(t)) inter++;
    const u=new Set([...rt,...mt]).size;
    const s=inter/u;
    if(s>bestSim){bestSim=s;bestIdx=i;}
  }
  if(bestSim>=0.75){
    strong++;
    const m=mwAns[bestIdx];
    const bankOpts=r.options||{}, mwOpts=m.options||{};
    let optMatch=0,optTotal=0;
    for(const L of ['A','B','C','D']){ if(bankOpts[L]&&mwOpts[L]){optTotal++;if(norm(bankOpts[L])===norm(mwOpts[L]))optMatch++;} }
    if(optTotal>=3 && optMatch>=Math.min(3,optTotal)) aligned++;
  }
}
console.log('unanswered:',unanswered.length);
console.log('exact stem matches:',exact);
console.log('fuzzy strong (>=0.75):',strong);
console.log('total strong:',exact+strong);
console.log('with options aligned:',aligned);
