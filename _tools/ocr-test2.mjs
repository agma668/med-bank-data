import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import Tesseract from 'tesseract.js';

const pdfPath = process.argv[2];
const pageNum = parseInt(process.argv[3] || '1', 10);
const outPng = process.argv[4] || 'D:/MED-BANK/02-text/_probe/kp2.png';

const data = new Uint8Array(fs.readFileSync(pdfPath));
const doc = await pdfjsLib.getDocument({ data }).promise;
const page = await doc.getPage(pageNum);
const scale = 300 / 72;
const viewport = page.getViewport({ scale });
const canvas = createCanvas(viewport.width, viewport.height);
const ctx = canvas.getContext('2d');
ctx.fillStyle = '#ffffff';
ctx.fillRect(0, 0, canvas.width, canvas.height);
await page.render({ canvasContext: ctx, viewport }).promise;

// upscale 2x
const c2 = createCanvas(canvas.width*2, canvas.height*2);
const ctx2 = c2.getContext('2d');
ctx2.imageSmoothingEnabled = true;
ctx2.drawImage(canvas, 0, 0, c2.width, c2.height);
const pngBuf = c2.toBuffer('image/png');
fs.writeFileSync(outPng, pngBuf);
console.log('saved', outPng, c2.width, 'x', c2.height);

const { data: ocr } = await Tesseract.recognize(pngBuf, 'eng', {
  tessedit_pageseg_mode: 6,
  tessedit_ocr_engine_mode: 1,
  tessedit_char_whitelist: '0123456789ABCD ',
});
console.log('===== PSM6 OEM1 WHITELIST | confidence', ocr.confidence, '=====');
console.log(ocr.text);
