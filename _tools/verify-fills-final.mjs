// Final verification of re-OCR option fills against the source PDF.
// CamScanner scans have no usable text layer, so each candidate page is rendered at
// 300 DPI and OCR'd with PSM 3 (full page auto layout), cached under 00-manifest/ocr-pages.
// A fill is confirmed when its option text appears on the declared page, the page after
// it (options often spill over) or the page before it, judged by token overlap.
// Usage: node verify-fills-final.mjs [--revert]
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import Tesseract from 'tesseract.js';

const BASE = 'D:/MED-BANK';
const BANK = path.join(BASE, '03-questions', 'BANK.jsonl');
const REPORT = path.join(BASE, '00-manifest', 'RECOVERY-VERIFY.json');
const OUT = path.join(BASE, '00-manifest', 'RECOVERY-VERIFY-FINAL.json');
const CACHE = path.join(BASE, '00-manifest', 'ocr-pages');
const revert = process.argv.includes('--revert');
fs.mkdirSync(CACHE, { recursive: true });

const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
const tokens = (s) => norm(s).split(' ').filter((t) => t.length >= 3);
function overlap(text, pageText) {
  const ts = tokens(text);
  if (!ts.length) return 0;
  const pageTokens = new Set(pageText.split(' ').filter(Boolean));
  let hit = 0;
  for (const t of ts) if (pageTokens.has(t)) hit++;
  return hit / ts.length;
}

const bank = fs.readFileSync(BANK, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const byId = new Map(bank.map((r) => [r.id, r]));

const pdfIndex = new Map();
(function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else if (f.name.endsWith('.pdf')) pdfIndex.set(f.name.replace(/\.pdf$/, ''), p);
  }
})(path.join(BASE, '01-pdfs'));

const report = JSON.parse(fs.readFileSync(REPORT, 'utf8'));
const targets = report.details.filter((d) => d.verdict !== 'match' && d.verdict !== 'match-pdf');
console.log('fills to verify:', targets.length);

const worker = await Tesseract.createWorker('eng');
await worker.setParameters({ tessedit_pageseg_mode: '3' });

const docs = new Map();
async function getDoc(src) {
  if (!docs.has(src)) {
    const pdf = pdfIndex.get(src);
    docs.set(src, pdf ? await pdfjsLib.getDocument({ data: new Uint8Array(fs.readFileSync(pdf)) }).promise : null);
  }
  return docs.get(src);
}
async function pageText(src, pageNum) {
  const cacheFile = path.join(CACHE, `${src}__p${pageNum}.txt`);
  if (fs.existsSync(cacheFile)) return fs.readFileSync(cacheFile, 'utf8');
  const doc = await getDoc(src);
  if (!doc || pageNum < 1 || pageNum > doc.numPages) return '';
  const page = await doc.getPage(pageNum);
  const vp = page.getViewport({ scale: 300 / 72 });
  const canvas = createCanvas(vp.width, vp.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  const { data } = await worker.recognize(canvas.toBuffer('image/png'));
  const text = norm(data.text);
  fs.writeFileSync(cacheFile, text);
  await page.cleanup();
  console.log(`  ocr ${src} p${pageNum}: ${text.length} chars, conf ${data.confidence}`);
  return text;
}

const results = [];
let i = 0;
for (const f of targets) {
  i++;
  const q = byId.get(f.id);
  const stem = q ? q.stem || q.question || '' : '';
  const pages = [f.source_page - 1, f.source_page, f.source_page + 1].filter((p) => p >= 1);
  const scores = [];
  for (const p of pages) {
    const text = await pageText(f.source_file, p);
    scores.push({ page: p, option: +overlap(f.text, text).toFixed(3), stem: +overlap(stem, text).toFixed(3) });
  }
  const bestOption = Math.max(...scores.map((s) => s.option));
  const bestStem = Math.max(...scores.map((s) => s.stem));
  // garbage guard: bare alphanumeric codes are watermarks, never options
  const isCode = !/\s/.test(f.text) && /\d/.test(f.text) && f.text.length >= 6;
  const verdict = isCode ? 'garbage' : bestOption >= 0.75 ? 'confirmed' : bestOption >= 0.5 ? 'unclear' : 'not-found';
  results.push({ ...f, stem: stem.slice(0, 90), scores, bestOption, bestStem, verdict });
  console.log(`${i}/${targets.length} ${verdict} opt=${bestOption.toFixed(2)} stem=${bestStem.toFixed(2)} ${f.letter} ${JSON.stringify(f.text).slice(0, 40)} ${f.source_file}#${f.q_no} p${f.source_page}`);
  fs.writeFileSync(OUT, JSON.stringify({ generated_at: new Date().toISOString(), results }, null, 2));
}
await worker.terminate();

const counts = results.reduce((a, r) => ((a[r.verdict] = (a[r.verdict] || 0) + 1), a), {});
fs.writeFileSync(OUT, JSON.stringify({ generated_at: new Date().toISOString(), counts, results }, null, 2));
console.log('verdicts:', JSON.stringify(counts));

if (revert) {
  const bad = new Set(results.filter((r) => r.verdict === 'not-found' || r.verdict === 'garbage').map((r) => r.id + '\u0000' + r.letter));
  let rn = 0;
  for (const r of bank) {
    if (!r.options) continue;
    for (const L of ['A', 'B', 'C', 'D']) if (bad.has(r.id + '\u0000' + L)) { r.options[L] = null; rn++; }
  }
  fs.writeFileSync(BANK, bank.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const inc = bank.filter((r) => !['A', 'B', 'C', 'D'].every((L) => r.options && r.options[L]));
  console.log('reverted:', rn, '| incomplete:', inc.length, '| four-option:', bank.length - inc.length);
}
