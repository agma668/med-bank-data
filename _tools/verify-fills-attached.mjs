// Definitive check for re-OCR option fills: an option is only trustworthy if its text
// appears inside its own question's block on the source page (the window after that
// question's number), not merely somewhere on the page. Pages come from the
// 00-manifest/ocr-pages cache (300 DPI, PSM 3) and are OCR'd on demand.
// Usage: node verify-fills-attached.mjs [--revert]
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import Tesseract from 'tesseract.js';

const BASE = 'D:/MED-BANK';
const BANK = path.join(BASE, '03-questions', 'BANK.jsonl');
const REPORT = path.join(BASE, '00-manifest', 'RECOVERY-VERIFY.json');
const OUT = path.join(BASE, '00-manifest', 'RECOVERY-VERIFY-ATTACHED.json');
const CACHE = path.join(BASE, '00-manifest', 'ocr-pages');
const revert = process.argv.includes('--revert');
fs.mkdirSync(CACHE, { recursive: true });

const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
const tokens = (s) => norm(s).split(' ').filter((t) => t.length >= 3);
const tolerance = (t) => (t.length >= 10 ? 2 : t.length >= 6 ? 1 : 0);
function editDistance(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 3) return 99;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
function matchToken(t, pageTokens) {
  if (pageTokens.has(t)) return true;
  const tol = tolerance(t);
  if (!tol) return false;
  for (const p of pageTokens) if (Math.abs(p.length - t.length) <= tol && editDistance(t, p) <= tol) return true;
  return false;
}
function scoreIn(text, windowText) {
  const ts = tokens(text);
  if (!ts.length) return 0;
  const set = new Set(windowText.split(' ').filter(Boolean));
  return +(ts.filter((t) => matchToken(t, set)).length / ts.length).toFixed(3);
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
const targets = report.details;
console.log('fills to check:', targets.length);

let worker = null;
let currentSrc = null;
let currentDoc = null;
async function pageText(src, pageNum) {
  const cacheFile = path.join(CACHE, `${src}__p${pageNum}.txt`);
  if (fs.existsSync(cacheFile)) return fs.readFileSync(cacheFile, 'utf8');
  if (!pdfIndex.has(src)) return '';
  if (!worker) {
    worker = await Tesseract.createWorker('eng');
    await worker.setParameters({ tessedit_pageseg_mode: '3' });
  }
  if (src !== currentSrc) {
    if (currentDoc) await currentDoc.destroy();
    currentDoc = await pdfjsLib.getDocument({ data: new Uint8Array(fs.readFileSync(pdfIndex.get(src))) }).promise;
    currentSrc = src;
  }
  const doc = currentDoc;
  if (pageNum < 1 || pageNum > doc.numPages) return '';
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
  console.log(`  ocr ${src} p${pageNum}: ${text.length} chars`);
  return text;
}

const results = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')).results || [] : [];
const done = new Set(results.map((r) => r.id + '\u0000' + r.letter));
const todo = targets.filter((f) => !done.has(f.id + '\u0000' + f.letter));
console.log('resuming, already done:', results.length, 'todo:', todo.length);
let i = 0;
for (const f of todo) {
  i++;
  const q = byId.get(f.id);
  const stem = (q && q.stem) || '';
  let best = { score: 0, page: null, window: '' };
  for (const p of [f.source_page - 1, f.source_page, f.source_page + 1].filter((x) => x >= 1)) {
    const text = await pageText(f.source_file, p);
    if (!text) continue;
    const re = new RegExp(`(?:^|\\s)q?\\.?\\s*0*${f.q_no}(?!\\d)`, 'g');
    let m;
    const starts = [];
    while ((m = re.exec(text))) starts.push(m.index);
    for (const st of starts) {
      const windowText = text.slice(st, st + 420);
      const s = scoreIn(f.text, windowText);
      if (s > best.score) best = { score: s, page: p, window: windowText.slice(0, 160) };
    }
  }
  const isCode = !/\s/.test(f.text) && /\d/.test(f.text) && f.text.length >= 6;
  const verdict = isCode ? 'garbage' : best.score >= 0.75 ? 'attached' : 'not-attached';
  results.push({ id: f.id, source_file: f.source_file, source_page: f.source_page, q_no: f.q_no, letter: f.letter, text: f.text, stem: stem.slice(0, 80), page: best.page, score: best.score, window: best.window, verdict });
  console.log(`${i}/${todo.length} ${verdict} ${best.score.toFixed(2)} ${f.letter} ${JSON.stringify(f.text).slice(0, 38)} ${f.source_file}#${f.q_no}`);
  fs.writeFileSync(OUT, JSON.stringify({ generated_at: new Date().toISOString(), results }, null, 2));
}
if (worker) await worker.terminate();
if (currentDoc) await currentDoc.destroy();

const counts = results.reduce((a, r) => ((a[r.verdict] = (a[r.verdict] || 0) + 1), a), {});
fs.writeFileSync(OUT, JSON.stringify({ generated_at: new Date().toISOString(), counts, results }, null, 2));
console.log('verdicts:', JSON.stringify(counts));

if (revert) {
  const bad = new Set(results.filter((r) => r.verdict !== 'attached').map((r) => r.id + '\u0000' + r.letter));
  let rn = 0;
  for (const row of bank) {
    if (!row.options) continue;
    for (const L of ['A', 'B', 'C', 'D']) if (bad.has(row.id + '\u0000' + L)) { row.options[L] = null; rn++; }
  }
  fs.writeFileSync(BANK, bank.map((row) => JSON.stringify(row)).join('\n') + '\n');
  const inc = bank.filter((row) => !['A', 'B', 'C', 'D'].every((L) => row.options && row.options[L]));
  console.log('reverted:', rn, '| incomplete:', inc.length, '| four-option:', bank.length - inc.length);
}
