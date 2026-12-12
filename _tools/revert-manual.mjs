import fs from 'node:fs';
const bankPath='D:/MED-BANK/03-questions/BANK.jsonl';
const bank=fs.readFileSync(bankPath,'utf8').trim().split('\n').map(JSON.parse);
const byId=new Map(bank.map(r=>[r.id,r]));
const bad=[
 ['C-U01-fundamental-concepts#1','D'],
 ['LR-U06-critical-thinking#11','C'],
 ['EP-biology-u1-10#0~2','C'],
 ['UHS-2023-pastpaper-with-key#34','D'],
 ['UHS-2023-pastpaper-with-key#37','B'],
 ['UHS-2023-pastpaper-with-key#119','D'],
 ['UHS-2023-pastpaper-with-key#136','B'],
 ['UHS-2023-pastpaper-with-key#180','D'],
 ['UHS-2023-pastpaper-with-key#180~2','D'],
 ['UHS-2023-pastpaper-with-key#48~2','B'],
 ['NUMS-Dogars-solved-papers#54','C'],
 ['HEC-2018-past-paper-with-key#11','B'],
 ['HEC-2018-past-paper-with-key#69','A'],
];
let n=0;
for(const [id,L] of bad){ const r=byId.get(id); if(r&&r.options&&r.options[L]){ r.options[L]=null; n++; } }
const bak=new Map(fs.readFileSync('D:/MED-BANK/03-questions/_bak/BANK.pre-crossref.jsonl','utf8').trim().split('\n').map(JSON.parse).map(r=>[r.id,r]));
let dup=0;
for(const r of bank){
  const b=bak.get(r.id); if(!b||!r.options) continue;
  const filledL=['A','B','C','D'].filter(L=>!b.options?.[L]&&r.options[L]);
  const others=['A','B','C','D'].filter(L=>b.options?.[L]);
  for(const L of filledL){
    const t=r.options[L].toLowerCase();
    for(const O of others){
      if(r.options[O] && r.options[O].toLowerCase()===t){ r.options[L]=null; dup++; break; }
    }
  }
}
fs.writeFileSync(bankPath,bank.map(r=>JSON.stringify(r)).join('\n')+'\n');
console.log('manual reverted:',n,'duplicate reverted:',dup);
const inc=bank.filter(r=>!['A','B','C','D'].every(L=>r.options&&r.options[L]));
console.log('incomplete:',inc.length,'four-option:',bank.length-inc.length);
