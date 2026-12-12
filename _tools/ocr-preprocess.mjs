// Probe a single PDF page: binarise it and try a few Tesseract page-segmentation modes.
// Usage: node ocr-preprocess.mjs <pdf> <page> [dpi] [none|otsu|invert] [out.png]
import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import Tesseract from 'tesseract.js';

const pdfPath = process.argv[2];
const pageNum = parseInt(process.argv[3] || '1', 10);
const dpi = parseInt(process.argv[4] || '300', 10);
const mode = process.argv[5] || 'otsu'; // none | otsu | invert
const outPng = process.argv[6] || 'D:/MED-BANK/02-text/_probe/kp.png';

function otsuThreshold(gray) {
  const hist = new Array(256).fill(0);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = 128;
  let maxVar = 0;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > maxVar) { maxVar = between; best = t; }
  }
  return best;
}

const data = new Uint8Array(fs.readFileSync(pdfPath));
const doc = await pdfjsLib.getDocument({ data }).promise;
const page = await doc.getPage(pageNum);
const viewport = page.getViewport({ scale: dpi / 72 });
const canvas = createCanvas(viewport.width, viewport.height);
const ctx = canvas.getContext('2d');
ctx.fillStyle = '#ffffff';
ctx.fillRect(0, 0, canvas.width, canvas.height);
await page.render({ canvasContext: ctx, viewport }).promise;

const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
const d = img.data;
const gray = new Uint8ClampedArray(canvas.width * canvas.height);
for (let i = 0; i < gray.length; i++) {
  const j = i * 4;
  gray[i] = Math.round(0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]);
}

const threshold = mode === 'otsu' ? otsuThreshold(gray) : 128;
for (let i = 0; i < gray.length; i++) {
  let v = gray[i];
  if (mode === 'otsu') v = v > threshold ? 255 : 0;
  if (mode === 'invert') v = 255 - v;
  const j = i * 4;
  d[j] = d[j + 1] = d[j + 2] = v;
  d[j + 3] = 255;
}
ctx.putImageData(img, 0, 0);

const pngBuf = canvas.toBuffer('image/png');
fs.writeFileSync(outPng, pngBuf);
console.log('saved', outPng, canvas.width, 'x', canvas.height, 'threshold', threshold, 'mode', mode);

for (const psm of [3, 4, 6, 11]) {
  const { data: ocr } = await Tesseract.recognize(pngBuf, 'eng', { tessedit_pageseg_mode: psm });
  console.log(`\n===== PSM ${psm} | confidence ${ocr.confidence} =====`);
  console.log(ocr.text.slice(0, 600));
}
