import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import Tesseract from 'tesseract.js';

const pdfPath = process.argv[2];
const pageNum = parseInt(process.argv[3] || '1', 10);
const dpi = parseInt(process.argv[4] || '300', 10);
const outPng = process.argv[5] || 'D:/MED-BANK/02-text/_probe/keypage.png';

const data = new Uint8Array(fs.readFileSync(pdfPath));
const doc = await pdfjsLib.getDocument({ data }).promise;
console.log('pages:', doc.numPages, 'rendering page', pageNum, 'at', dpi, 'dpi');

const page = await doc.getPage(pageNum);
const scale = dpi / 72;
const viewport = page.getViewport({ scale });
const canvas = createCanvas(viewport.width, viewport.height);
const ctx = canvas.getContext('2d');
// white background
ctx.fillStyle = '#ffffff';
ctx.fillRect(0, 0, canvas.width, canvas.height);
await page.render({ canvasContext: ctx, viewport }).promise;

const pngBuf = canvas.toBuffer('image/png');
fs.writeFileSync(outPng, pngBuf);
console.log('saved', outPng, pngBuf.length, 'bytes', canvas.width, 'x', canvas.height);

// OCR
const { data: ocr } = await Tesseract.recognize(pngBuf, 'eng', {
  logger: (m) => { if (m.status === 'recognizing text') process.stderr.write('\r' + Math.round(m.progress * 100) + '%'); }
});
process.stderr.write('\n');
console.log('===== OCR TEXT =====');
console.log(ocr.text);
console.log('===== CONFIDENCE:', ocr.confidence);
