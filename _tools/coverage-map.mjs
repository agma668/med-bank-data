// Render 00-manifest/COVERAGE-MAP.md from the sorted bank tree and the MED website content.
// Usage: node coverage-map.mjs
import fs from 'node:fs';
import path from 'node:path';

const BANK_ROOT = 'D:/MED-BANK/05-sorted/bank';
const MW_ROOT = 'C:/Users/admin/Downloads/projects/MED website/content/mdcat/mcqs';
const OUT = 'D:/MED-BANK/00-manifest/COVERAGE-MAP.md';
const PREFERRED = ['Biology', 'Chemistry', 'Physics', 'English', 'Logical Reasoning'];

const dirs = (d) => fs.readdirSync(d, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name);
const rowsIn = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).length;
const totalRows = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((a, f) => {
  const p = path.join(dir, f.name);
  if (f.isDirectory()) return a + totalRows(p);
  return a + (f.name.endsWith('.jsonl') ? rowsIn(p) : 0);
}, 0);
const byPreferred = (a, b) => {
  const ia = PREFERRED.indexOf(a);
  const ib = PREFERRED.indexOf(b);
  if (ia === -1 && ib === -1) return a.localeCompare(b);
  return (ia === -1 ? PREFERRED.length : ia) - (ib === -1 ? PREFERRED.length : ib);
};

// --- bank curated chapters, grouped by subject directory ---
const bankSubjects = dirs(BANK_ROOT).filter((s) => s !== '_unsorted').sort(byPreferred);
const bankChapters = {};
for (const s of bankSubjects) {
  const dir = path.join(BANK_ROOT, s);
  bankChapters[s] = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl'))
    .map((f) => ({ chapter: f.replace('.jsonl', ''), count: rowsIn(path.join(dir, f)) }));
}
const bankTotal = totalRows(BANK_ROOT);

// --- MED website chapters ---
const mwSubjects = dirs(MW_ROOT).sort();
const mwChapters = {};
for (const s of mwSubjects) {
  mwChapters[s] = dirs(path.join(MW_ROOT, s)).map((c) => {
    const qf = path.join(MW_ROOT, s, c, 'questions.json');
    let count = 0;
    if (fs.existsSync(qf)) {
      try {
        const j = JSON.parse(fs.readFileSync(qf, 'utf8'));
        count = Array.isArray(j) ? j.length : -1;
      } catch {
        count = -1;
      }
    }
    return { chapter: c, count };
  });
}

// --- unsorted bank rows ---
const unsortedDir = path.join(BANK_ROOT, '_unsorted');
const unsorted = fs.existsSync(unsortedDir)
  ? fs.readdirSync(unsortedDir).filter((f) => f.endsWith('.jsonl'))
      .map((f) => ({ source: f.replace('.jsonl', ''), count: rowsIn(path.join(unsortedDir, f)) }))
  : [];
const unsortedTotal = unsorted.reduce((a, u) => a + u.count, 0);

// --- markdown ---
let md = `# MDCAT Curriculum Coverage Map\n\nGenerated from 05-sorted/bank (${bankTotal} rows) and MED website content (mdcat/mcqs).\n\n`;
md += '## Bank curated chapters (by subject)\n\n';
for (const s of bankSubjects) {
  const ch = bankChapters[s];
  const total = ch.reduce((a, c) => a + c.count, 0);
  md += `### ${s} — ${total} rows across ${ch.length} chapters\n\n| Chapter | Rows |\n|---|---|\n`;
  for (const c of ch.sort((a, b) => b.count - a.count)) md += `| ${c.chapter} | ${c.count} |\n`;
  md += '\n';
}

md += '## MED website chapters (by subject)\n\n';
for (const s of mwSubjects) {
  const ch = mwChapters[s];
  const total = ch.reduce((a, c) => a + c.count, 0);
  md += `### ${s} — ${total} questions across ${ch.length} chapters\n\n| Chapter | Questions |\n|---|---|\n`;
  for (const c of ch.sort((a, b) => b.count - a.count)) md += `| ${c.chapter} | ${c.count} |\n`;
  md += '\n';
}

md += `## Unsorted bank rows — ${unsortedTotal} rows across ${unsorted.length} sources\n\nThese lack a subject tag; mostly mixed past papers.\n\n| Source | Rows |\n|---|---|\n`;
for (const u of unsorted.sort((a, b) => b.count - a.count)) md += `| ${u.source} | ${u.count} |\n`;
md += '\n';

fs.writeFileSync(OUT, md);
console.log('written; bank subjects:', bankSubjects.length, 'mw subjects:', mwSubjects.length, 'unsorted:', unsortedTotal);
