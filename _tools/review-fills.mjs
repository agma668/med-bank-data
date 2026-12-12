// Review pass: re-check fills the PDF-OCR pass called "mismatch" against the PDF's
// own text layer (fuzzy token overlap, whole document), and record evidence per fill.
// Read-only: writes 00-manifest/RECOVERY-VERIFY-TEXTLAYER.json, never touches BANK.
import fs from 'node:fs';
import path from 'node:path';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

const BASE = 'D:/MED-BANK';
const REPORT = path.join(BASE, '00-manifest', 'RECOVERY-VERIFY.json');
const OUT = path.join(BASE, '00-manifest', 'RECOVERY-VERIFY-TEXTLAYER.json');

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

// token overlap: share of the option's tokens that appear in the page text,
// plus a small tolerance for OCR/typographic splits (e.g. "electro magnetic").
function overlap(text, pageTokens) {
  const ts = tokens(text);
  if (!ts.length) return 0;
  const set = new Set(pageTokens);
  const pageJoined = pageTokens.join(' ');
  let hit = 0;
  for (const t of ts) {
    if (set.has(t)) hit++;
    else if (pageJoined.includes(t) || pageTokens.some((p) => p.startsWith(t) || t.startsWith(p))) hit++;
  }
  return hit / ts.length;
}

const report = JSON.parse(fs.readFileSync(REPORT, 'utf8'));
const targets = report.details.filter((d) => d.verdict !== 'match' && d.verdict !== 'match-pdf');
const bySource = new Map();
for (const d of targets) {
  if (!bySource.has(d.source_file)) bySource.set(d.source_file, []);
  bySource.get(d.source_file).push(d);
}

const results = [];
let n = 0;
for (const [src, fills] of bySource) {
  const pdf = pdfIndex.get(src);
  if (!pdf) {
    for (const f of fills) results.push({ ...f, best: 0, where: 'no-pdf', textlayer: false });
    continue;
  }
  let doc;
  try {
    doc = await pdfjsLib.getDocument({ data: new Uint8Array(fs.readFileSync(pdf)) }).promise;
  } catch (e) {
    for (const f of fills) results.push({ ...f, best: 0, where: 'pdf-error:' + e.message, textlayer: false });
    continue;
  }
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    try {
      const pg = await doc.getPage(i);
      const tc = await pg.getTextContent();
      const text = norm(tc.items.map((x) => x.str).join(' '));
      pages.push({ page: i, text, tokens: text.split(' ').filter(Boolean) });
      await pg.cleanup();
    } catch {
      pages.push({ page: i, text: '', tokens: [] });
    }
  }
  const hasLayer = pages.some((p) => p.text.length > 50);
  for (const f of fills) {
    const declared = pages.find((p) => p.page === f.source_page);
    const declaredScore = declared ? overlap(f.text, declared.tokens) : 0;
    let bestScore = declaredScore;
    let bestPage = f.source_page;
    for (const p of pages) {
      const s = overlap(f.text, p.tokens);
      if (s > bestScore) { bestScore = s; bestPage = p.page; }
    }
    const p = pages.find((x) => x.page === bestPage);
    const idx = p && p.text ? p.text.indexOf(tokens(f.text)[0] || '\u0000') : -1;
    results.push({
      id: f.id,
      source_file: src,
      source_page: f.source_page,
      q_no: f.q_no,
      letter: f.letter,
      text: f.text,
      declared_page_score: +declaredScore.toFixed(3),
      best: +bestScore.toFixed(3),
      best_page: bestPage,
      where: hasLayer ? 'text-layer' : 'no-text-layer',
      snippet: p && idx >= 0 ? p.text.slice(Math.max(0, idx - 80), idx + 140) : '',
    });
  }
  await doc.destroy();
  n++;
  console.log(`${n}/${bySource.size} ${src}: ${fills.length} fills, textLayer=${hasLayer}`);
}

const confirmed = results.filter((r) => r.best >= 0.85 && r.where === 'text-layer');
const weak = results.filter((r) => r.best >= 0.5 && r.best < 0.85 && r.where === 'text-layer');
const absent = results.filter((r) => r.where === 'text-layer' && r.best < 0.5);
const noLayer = results.filter((r) => r.where !== 'text-layer');
fs.writeFileSync(OUT, JSON.stringify({ generated_at: new Date().toISOString(), counts: { confirmed: confirmed.length, weak: weak.length, absent: absent.length, noLayer: noLayer.length }, results }, null, 2));
console.log('confirmed', confirmed.length, 'weak', weak.length, 'absent', absent.length, 'noLayer', noLayer.length);
for (const r of results.filter((x) => x.where === 'text-layer')) {
  console.log(`${r.best.toFixed(2)} p${r.source_page}->p${r.best_page} ${r.letter} ${JSON.stringify(r.text).slice(0, 46)} | ${r.source_file}#${r.q_no}`);
}
