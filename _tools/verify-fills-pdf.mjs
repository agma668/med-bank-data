// Second verification pass: for fills the 02-text check could not confirm, render the
// source PDF page at 400 DPI, binarise and OCR it, then look for the option text there.
// Resumable: the report is written after every page and already-checked fills are skipped.
// Usage: node verify-fills-pdf.mjs [--revert]
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import Tesseract from 'tesseract.js';

const BASE = 'D:/MED-BANK';
const BANK = path.join(BASE, '03-questions', 'BANK.jsonl');
const REPORT = path.join(BASE, '00-manifest', 'RECOVERY-VERIFY.json');
const revert = process.argv.includes('--revert');

const report = JSON.parse(fs.readFileSync(REPORT, 'utf8'));

const pdfIndex = new Map();
(function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else if (f.name.endsWith('.pdf')) pdfIndex.set(f.name.replace(/\.pdf$/, ''), p);
  }
})(path.join(BASE, '01-pdfs'));

const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
const tokens = (s) => norm(s).split(' ').filter((t) => t.length >= 3);
function check(text, pageNorm) {
  const n = norm(text);
  if (!n) return false;
  if (pageNorm.includes(n)) return true;
  const ts = tokens(text);
  return ts.length > 0 && ts.every((t) => pageNorm.includes(t));
}
function otsu(gray) {
  const hist = new Array(256).fill(0);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 128, maxVar = 0;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > maxVar) { maxVar = between; best = t; }
  }
  return best;
}
const save = () => fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));

const pending = report.details.filter((d) => d.verdict !== 'match' && !d.pdf);
const byPage = new Map();
for (const d of pending) {
  const key = d.source_file + '#' + d.source_page;
  if (!byPage.has(key)) byPage.set(key, []);
  byPage.get(key).push(d);
}
console.log('pages to check:', byPage.size);

const worker = await Tesseract.createWorker('eng');
await worker.setParameters({ tessedit_pageseg_mode: '6' });

let n = 0;
for (const [key, fills] of byPage) {
  const [src, pageStr] = key.split('#');
  const pageNum = parseInt(pageStr, 10);
  const pdf = pdfIndex.get(src);
  if (!pdf || !pageNum) {
    for (const d of fills) { d.verdict = 'no-pdf'; d.pdf = true; }
    save();
    continue;
  }
  try {
    const task = pdfjsLib.getDocument({ data: new Uint8Array(fs.readFileSync(pdf)) });
    const doc = await task.promise;
    const page = await doc.getPage(pageNum);
    const vp = page.getViewport({ scale: 400 / 72 });
    const canvas = createCanvas(vp.width, vp.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = img.data;
    const gray = new Uint8ClampedArray(canvas.width * canvas.height);
    for (let i = 0; i < gray.length; i++) { const j = i * 4; gray[i] = Math.round(0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]); }
    const thr = otsu(gray);
    for (let i = 0; i < gray.length; i++) { const j = i * 4; const v = gray[i] > thr ? 255 : 0; d[j] = d[j + 1] = d[j + 2] = v; d[j + 3] = 255; }
    ctx.putImageData(img, 0, 0);
    const { data: ocr } = await worker.recognize(canvas.toBuffer('image/png'));
    const pageNorm = norm(ocr.text);
    for (const f of fills) { f.verdict = check(f.text, pageNorm) ? 'match-pdf' : 'mismatch'; f.pdf = true; }
    await page.cleanup();
    await task.destroy();
    n++;
    console.log(`page ${n}/${byPage.size} ${src} p${pageNum}: ${fills.length} fills, conf ${ocr.confidence}`);
  } catch (e) {
    console.log('ERROR', key, e.message);
    for (const d of fills) { d.verdict = 'unreadable'; d.pdf = true; }
  }
  save();
}
await worker.terminate();

const counts = report.details.reduce((a, r) => ((a[r.verdict] = (a[r.verdict] || 0) + 1), a), {});
report.counts = counts;
report.pdf_pass_at = new Date().toISOString();
save();
console.log('final counts:', JSON.stringify(counts));

if (revert) {
  const bank = fs.readFileSync(BANK, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const bad = new Set(report.details.filter((d) => d.verdict !== 'match' && d.verdict !== 'match-pdf').map((d) => d.id + '\u0000' + d.letter));
  let rn = 0;
  for (const r of bank) {
    if (!r.options) continue;
    for (const L of ['A', 'B', 'C', 'D']) if (bad.has(r.id + '\u0000' + L)) { r.options[L] = null; rn++; }
  }
  fs.writeFileSync(BANK, bank.map((r) => JSON.stringify(r)).join('\n') + '\n');
  console.log('reverted:', rn);
  const inc = bank.filter((r) => !['A', 'B', 'C', 'D'].every((L) => r.options && r.options[L]));
  console.log('incomplete:', inc.length, 'four-option:', bank.length - inc.length);
}
