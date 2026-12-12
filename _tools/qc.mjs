// Integrity audit for 03-questions/BANK.jsonl. Writes 00-manifest/QC.md.
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'D:/MED-BANK';
const rows = fs
  .readFileSync(path.join(BASE, '03-questions', 'BANK.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l));

const pdfs = new Set();
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.toLowerCase().endsWith('.pdf')) pdfs.add(path.basename(p, '.pdf'));
  }
})(path.join(BASE, '01-pdfs'));

const ids = new Set();
const dupIds = [];
const problems = {
  unknown_source: [],
  bad_answer_letter: [],
  answer_without_option: [],
  duplicate_id: [],
  empty_stem: [],
  no_options: [],
};

// Rows merged from the earlier OCR text libraries have no PDF on the USB; they are
// tracked separately rather than counted as unknown sources.
const isOther = (r) => r.source_file.startsWith('OTHER:');

for (const r of rows) {
  if (!isOther(r) && !pdfs.has(r.source_file)) problems.unknown_source.push(r.id);
  if (r.answer && !/^[A-D]$/.test(r.answer)) problems.bad_answer_letter.push(`${r.id}=${r.answer}`);
  if (r.answer && !r.options[r.answer]) problems.answer_without_option.push(`${r.id}:${r.answer}`);
  if (ids.has(r.id)) problems.duplicate_id.push(r.id);
  ids.add(r.id);
  if (!r.stem || r.stem.trim().length < 10) problems.empty_stem.push(r.id);
  if (!['A', 'B', 'C', 'D'].some((L) => r.options[L])) problems.no_options.push(r.id);
}

const answered = rows.filter((r) => r.answer);
const four = rows.filter((r) => ['A', 'B', 'C', 'D'].every((L) => r.options[L]));
const bySource = new Map();
for (const r of rows) bySource.set(r.source_file, (bySource.get(r.source_file) || 0) + 1);

const md = [];
md.push('# Bank integrity audit', '', `Generated ${new Date().toISOString()}`, '');
md.push('| Check | Result |');
md.push('|---|---|');
md.push(`| Rows in BANK | ${rows.length} |`);
md.push(`| Distinct source files | ${bySource.size} |`);
md.push(`| Source PDFs on disk | ${pdfs.size} |`);
md.push(`| Rows whose source_file has no PDF | ${problems.unknown_source.length} |`);
md.push(`| Rows from OCR text libraries (no PDF) | ${rows.filter(isOther).length} |`);
md.push(`| Answer letters outside A–D | ${problems.bad_answer_letter.length} |`);
md.push(`| Answers whose option text is empty | ${problems.answer_without_option.length} |`);
md.push(`| Duplicate ids | ${problems.duplicate_id.length} |`);
md.push(`| Stems shorter than 10 chars | ${problems.empty_stem.length} |`);
md.push(`| Rows with zero options | ${problems.no_options.length} |`);
md.push(`| Answered rows | ${answered.length} (${((answered.length / rows.length) * 100).toFixed(1)}%) |`);
md.push(`| Rows with all four options | ${four.length} (${((four.length / rows.length) * 100).toFixed(1)}%) |`);
md.push('');

const sources = [...bySource.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15);
md.push('## Largest sources', '', '| Source | Questions |', '|---|---|');
for (const [s, n] of sources) md.push(`| ${s} | ${n} |`);
md.push('');

const sample = (arr, n = 10) => arr.slice(0, n).map((x) => `- ${x}`).join('\n');
for (const [k, v] of Object.entries(problems)) {
  if (!v.length) continue;
  md.push(`## ${k} (${v.length})`, '', sample(v), '');
}

fs.writeFileSync(path.join(BASE, '00-manifest', 'QC.md'), md.join('\n'));
console.log(md.slice(3, 16).join('\n'));
