import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import Tesseract from 'tesseract.js';

const BASE='D:/MED-BANK';
const bankPath=BASE+'/03-questions/BANK.jsonl';
const progressPath=BASE+'/_tools/reocr-progress.json';
let bank=fs.readFileSync(bankPath,'utf8').trim().split('\n').map(JSON.parse);
let progress=fs.existsSync(progressPath)?JSON.parse(fs.readFileSync(progressPath,'utf8')):[];
const done=new Set(progress);

function findPdf(src){
  function walk(d){for(const f of fs.readdirSync(d,{withFileTypes:true})){const p=d+'/'+f.name;if(f.isDirectory()){const r=walk(p);if(r)return r;}else if(f.name===src+'.pdf')return p;}return null;}
  return walk(BASE+'/01-pdfs');
}

const OPT_MARK = /(?:^|[\s|])([A-D])\s*[.)\]]\s+/g;
function splitOptionRuns(line){
  const marks=[]; OPT_MARK.lastIndex=0; let m;
  while((m=OPT_MARK.exec(line))){ const lead=m[0].length-m[0].replace(/^[\s|]+/,'').length; marks.push({letter:m[1],start:m.index+lead}); }
  if(marks.length<2) return null;
  for(let i=1;i<marks.length;i++) if(marks[i].letter.charCodeAt(0)<=marks[i-1].letter.charCodeAt(0)) return null;
  const cells=[]; for(let i=0;i<marks.length;i++){ const end=i+1<marks.length?marks[i+1].start:line.length; cells.push(line.slice(marks[i].start,end).trim()); }
  return cells;
}
const OPT_CELL=/^[\s|\\[(]*([A-Da-d])\1?\s*[.):,]\s*(.*)$/;
function parseOptionsFromText(text){
  const lines=text.split('\n');
  const out=[]; let cur=null;
  for(const raw of lines){
    const line=raw.replace(/\s+/g,' ').trim();
    if(!line) continue;
    const qm=line.match(/^\s*(?:Q\s*[.:]?\s*)?(\d{1,3})\s*[.):\]]\s*(?=\S)/);
    if(qm){ if(cur) out.push(cur); cur={qno:parseInt(qm[1]), options:{}}; continue; }
    if(!cur) continue;
    const cells=splitOptionRuns(raw)||[raw];
    for(const cell of cells){
      const m=cell.match(OPT_CELL);
      if(!m) continue;
      const L=m[1].toUpperCase(); const t=m[2].replace(/\s*[|:]+\s*$/,'').trim();
      if(t && !(L in cur.options)) cur.options[L]=t;
    }
  }
  if(cur) out.push(cur);
  return out;
}

function writeProgress(){fs.writeFileSync(progressPath,JSON.stringify([...done],null,0));}
function writeBank(){fs.writeFileSync(bankPath,bank.map(r=>JSON.stringify(r)).join('\n')+'\n');}

const only=process.argv[2] && !process.argv[2].startsWith('--') ? [process.argv[2]] : null;
const limit=parseInt((process.argv.find(a=>a.startsWith('--limit='))||'').split('=')[1]||'999');
const pdfSources=fs.readdirSync(BASE+'/01-pdfs',{withFileTypes:true});
// collect all sources with incomplete rows
const allSrcs=[...new Set(bank.filter(r=>!['A','B','C','D'].every(L=>r.options&&r.options[L])).map(r=>r.source_file))];
const todo=only||allSrcs.filter(s=>!done.has(s));

let totalFilled=0, nProcessed=0;
for(const src of todo){
  if(nProcessed>=limit) break;
  const pdf=findPdf(src);
  if(!pdf){ console.log('SKIP (no pdf):',src); continue; }
  const incomp=bank.filter(r=>r.source_file===src && !['A','B','C','D'].every(L=>r.options&&r.options[L]));
  if(incomp.length===0){ done.add(src); writeProgress(); continue; }
  const targetQs=new Set(incomp.map(r=>r.q_no));
  const pagesToOcr=new Set(incomp.map(r=>r.source_page).filter(Boolean));
  console.log(`\n=== ${src}: ${incomp.length} incomplete, ${pagesToOcr.size} pages ===`);
  let doc;
  try { const data=new Uint8Array(fs.readFileSync(pdf)); doc=await pdfjsLib.getDocument({data}).promise; }
  catch(e){ console.log('  PDF ERROR',e.message); continue; }
  // group target qs by page
  const qToPage=new Map();
  for(const r of incomp) if(r.source_page) qToPage.set(r.q_no,r.source_page);
  const recoveredByQ=new Map();
  for(const pageNum of [...pagesToOcr].sort((a,b)=>a-b)){
    try {
      const page=await doc.getPage(pageNum);
      const scale=300/72;
      const vp=page.getViewport({scale});
      const canvas=createCanvas(vp.width,vp.height);
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#ffffff'; ctx.fillRect(0,0,canvas.width,canvas.height);
      await page.render({canvasContext:ctx,viewport:vp}).promise;
      const img=ctx.getImageData(0,0,canvas.width,canvas.height);
      const d=img.data;
      const gray=new Uint8ClampedArray(canvas.width*canvas.height);
      for(let i=0;i<gray.length;i++){const j=i*4;gray[i]=Math.round(0.299*d[j]+0.587*d[j+1]+0.114*d[j+2]);}
      const hist=new Array(256).fill(0); for(let i=0;i<gray.length;i++)hist[gray[i]]++;
      const total=gray.length; let sum=0; for(let i=0;i<256;i++)sum+=i*hist[i];
      let sumB=0,wB=0,maxVar=0,thr=128;
      for(let t=0;t<256;t++){wB+=hist[t];if(wB===0)continue;const wF=total-wB;if(wF===0)break;sumB+=t*hist[t];const mB=sumB/wB,mF=(sum-sumB)/wF;const between=wB*wF*(mB-mF)**2;if(between>maxVar){maxVar=between;thr=t;}}
      for(let i=0;i<gray.length;i++){const v=gray[i]>thr?255:0;const j=i*4;d[j]=d[j+1]=d[j+2]=v;d[j+3]=255;}
      ctx.putImageData(img,0,0);
      const pngBuf=canvas.toBuffer('image/png');
      const {data:ocr}=await Tesseract.recognize(pngBuf,'eng',{tessedit_pageseg_mode:6});
      const parsed=parseOptionsFromText(ocr.text);
      for(const q of parsed){ if(targetQs.has(q.qno)) recoveredByQ.set(q.qno,q.options); }
      process.stdout.write(`  page ${pageNum}: ${parsed.length} qs, conf ${ocr.confidence}\n`);
    } catch(e){ console.log('  page',pageNum,'ERROR',e.message); }
  }
  let filled=0;
  for(const r of bank){
    if(r.source_file!==src) continue;
    if(!targetQs.has(r.q_no)) continue;
    const rec=recoveredByQ.get(r.q_no);
    if(!rec) continue;
    if(!r.options) r.options={};
    for(const L of ['A','B','C','D']){
      if(!r.options[L] && rec[L]){ r.options[L]=rec[L]; filled++; }
    }
  }
  totalFilled+=filled; nProcessed++;
  done.add(src); writeProgress(); writeBank();
  console.log(`  merged: filled ${filled} slots from ${recoveredByQ.size} recovered qs (saved)`);
}
console.log('\nTOTAL FILLED THIS RUN:',totalFilled,' sources processed:',nProcessed);
