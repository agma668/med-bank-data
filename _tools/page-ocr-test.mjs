import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import Tesseract from 'tesseract.js';
const index=new Map();
(function walk(d){for(const f of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,f.name);if(f.isDirectory())walk(p);else if(f.name.endsWith('.pdf'))index.set(f.name.replace(/\.pdf$/,''),p);}})('D:/MED-BANK/01-pdfs');
async function ocrPage(src,pageNum,dpi,psm){
  const pdf=index.get(src); const task=pdfjsLib.getDocument({data:new Uint8Array(fs.readFileSync(pdf))}); const doc=await task.promise;
  const page=await doc.getPage(pageNum); const vp=page.getViewport({scale:dpi/72});
  const canvas=createCanvas(vp.width,vp.height); const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff'; ctx.fillRect(0,0,canvas.width,canvas.height);
  await page.render({canvasContext:ctx,viewport:vp}).promise;
  const w=await Tesseract.createWorker('eng');
  await w.setParameters({tessedit_pageseg_mode:String(psm)});
  const {data}=await w.recognize(canvas.toBuffer('image/png'));
  await w.terminate(); await page.cleanup(); await task.destroy();
  return data;
}
const [src,pg]=['P-U03-rotational-circular-fluid',3];
const a=await ocrPage(src,Number(pg),300,3);

console.log('PSM3 len',a.text.length,'conf',a.confidence);
console.log(a.text.slice(0,500));
const t=a.text.toLowerCase().replace(/\s+/g,' ');
console.log('has pressure:',t.includes('pressure'),'has power:',t.includes('power'));
