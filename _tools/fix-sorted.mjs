// Clean the sorted tree after a build: separate notes from questions, put rows in the
// right subject folder, quarantine rows that are not usable questions.
// Never invents content. Missing option text stays missing; such rows are set aside.
import fs from 'node:fs';
import path from 'node:path';
import { reasonFor } from './question-rules.mjs';

const BASE = 'D:/MED-BANK';
const ROOT = path.join(BASE, '05-sorted');
const BANK = path.join(ROOT, 'bank');
const MW = path.join(ROOT, 'med-website');
const QUAR = path.join(ROOT, '_quarantine');
const NOTES = path.join(ROOT, 'notes');
const DAY = new Date().toISOString().slice(0, 10);
const LETTERS = ['A', 'B', 'C', 'D'];

const readJsonl = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const writeJsonl = (f, rows) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
};
function walk(dir, ext) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p, ext));
    else if (e.name.endsWith(ext)) out.push(p);
  }
  return out;
}

// ---------- 1. whole files that are study notes, not questions ----------
const NOTE_FILES = new Set([
  'OTHER-MCQ-OCR__HEC English Notes.jsonl',
  'OTHER-Study-OCR__curriculum-biology.jsonl',
  'OTHER-Study-OCR__curriculum-chemistry.jsonl',
  'OTHER-Study-OCR__MedAngle Premed -AKU Reasoning Guide.jsonl',
]);
const movedNotes = [];
for (const f of walk(BANK, '.jsonl')) {
  if (!NOTE_FILES.has(path.basename(f))) continue;
  const rows = readJsonl(f);
  writeJsonl(path.join(NOTES, path.basename(f)), rows);
  fs.unlinkSync(f);
  movedNotes.push({ file: path.basename(f), rows: rows.length });
}

// ---------- 2. subject moves for whole files ----------
const FILE_MOVES = [
  ['Physics-set1-part2.jsonl', 'Physics'],
  ['Physics-set1-test.jsonl', 'Physics'],
  ['Physics-set2-test.jsonl', 'Physics'],
  ['OTHER-MCQ-OCR__HEC Sentence Completion.jsonl', 'English'],
  ['OTHER-MCQ-OCR__HEC Synonyms.jsonl', 'English'],
];
const movedFiles = [];
for (const [name, subject] of FILE_MOVES) {
  for (const f of walk(BANK, '.jsonl')) {
    if (path.basename(f) !== name) continue;
    const dest = path.join(BANK, subject, name);
    if (path.resolve(f) === path.resolve(dest)) continue;
    writeJsonl(dest, readJsonl(f));
    fs.unlinkSync(dest === f ? f : f);
    movedFiles.push({ from: path.relative(ROOT, f), to: path.relative(ROOT, dest) });
  }
}

// ---------- 3. split a mixed paper by its own section tag ----------
const SECTION_SUBJECT = { BIOLOGY: 'Biology', CHEMISTRY: 'Chemistry', PHYSICS: 'Physics', ENGLISH: 'English', LOGICAL_REASONING: 'Logical Reasoning', REASONING: 'Logical Reasoning', ANALOGY: 'English' };
const splitRows = [];
for (const name of ['SET1-bio-chem.jsonl']) {
  const src = walk(BANK, '.jsonl').find((f) => path.basename(f) === name);
  if (!src) continue;
  const buckets = new Map();
  for (const r of readJsonl(src)) {
    const subj = SECTION_SUBJECT[String(r.section || '').toUpperCase()] || null;
    const key = subj || '_untagged';
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(r);
  }
  for (const [subj, list] of buckets) {
    const dest = subj === '_untagged'
      ? path.join(BANK, '_unsorted', 'SET1-bio-chem-untagged.jsonl')
      : path.join(BANK, subj, `SET1-bio-chem-${subj.toLowerCase()}.jsonl`);
    writeJsonl(dest, list);
    splitRows.push({ file: path.relative(ROOT, dest), rows: list.length });
  }
  fs.unlinkSync(src);
}

// ---------- 4. per-row cleanup: option labels, duplicate option text, leaked markdown ----------
const stripLabel = (s) => (typeof s === 'string' ? s.replace(/^\s*\(?([A-Da-d])\)?\s*[.)\-–:]\s+/, '') : s);
let labelStrips = 0, dupOpts = 0, markdownFixes = 0;
for (const f of [...walk(BANK, '.jsonl'), ...walk(MW, '.jsonl')]) {
  const rows = readJsonl(f);
  let touched = false;
  for (const r of rows) {
    if (typeof r.stem === 'string' && r.stem.includes('##')) {
      r.stem = r.stem.split('##')[0].trim();
      markdownFixes++; touched = true;
    }
    if (!r.options) continue;
    for (const L of LETTERS) {
      const v = r.options[L];
      if (typeof v !== 'string' || !v) continue;
      const s = stripLabel(v).trim();
      if (s !== v) { r.options[L] = s; touched = true; labelStrips++; }
    }
    const seen = new Set();
    for (const L of LETTERS) {
      const v = r.options[L];
      if (!v) continue;
      const k = String(v).toLowerCase().replace(/[^a-z0-9]+/g, '');
      if (!k) continue;
      if (seen.has(k)) {
        r.options[L] = null;
        if (r.answer === L) { r.answer = null; r.answer_source = null; }
        dupOpts++; touched = true;
      } else seen.add(k);
    }
  }
  if (touched) writeJsonl(f, rows);
}

// ---------- 5. answers that point at an empty slot ----------
let answersWithheld = 0;
for (const f of [...walk(BANK, '.jsonl'), ...walk(MW, '.jsonl')]) {
  const rows = readJsonl(f);
  let touched = false;
  for (const r of rows) {
    if (!r.answer) continue;
    if (String((r.options || {})[r.answer] || '').trim()) continue;
    r.answer = null;
    r.answer_source = null;
    r.flags = Array.isArray(r.flags) ? r.flags : [];
    if (!r.flags.includes('answer_option_missing')) r.flags.push('answer_option_missing');
    answersWithheld++;
    touched = true;
  }
  if (touched) writeJsonl(f, rows);
}

// ---------- 6. quarantine rows that are not usable questions ----------

const quarantined = [];
for (const [root, label] of [[BANK, 'bank'], [MW, 'med-website']]) {
  for (const f of walk(root, '.jsonl')) {
    const rows = readJsonl(f);
    const keepRows = [];
    const bad = [];
    for (const r of rows) {
      const reason = reasonFor(r);
      if (reason) bad.push({ ...r, quarantine_reason: reason, quarantined_at: DAY });
      else keepRows.push(r);
    }
    if (!bad.length) continue;
    const rel = path.relative(ROOT, f).replace(/\\/g, '/');
    const qf = path.join(QUAR, rel);
    // merge with anything already quarantined from this file, so a re-run never drops rows
    const prev = fs.existsSync(qf) ? readJsonl(qf) : [];
    const byId = new Map(prev.map((r) => [r.id, r]));
    for (const r of bad) byId.set(r.id, r);
    writeJsonl(qf, [...byId.values()]);
    if (keepRows.length) writeJsonl(f, keepRows);
    else fs.unlinkSync(f);
    for (const r of bad) quarantined.push({ file: rel, id: r.id, reason: r.quarantine_reason });
  }
}

// ---------- 6. summary ----------
const count = (dir) => {
  let files = 0, rows = 0;
  for (const f of walk(dir, '.jsonl')) { files++; rows += fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).length; }
  return { files, rows };
};
const summary = {
  date: DAY,
  notes_moved: movedNotes,
  files_moved: movedFiles,
  mixed_paper_split: splitRows,
  option_labels_stripped: labelStrips,
  duplicate_option_text_nulled: dupOpts,
  markdown_fixes: markdownFixes,
  answers_withheld_empty_slot: answersWithheld,
  quarantined: quarantined.length,
  quarantine_by_reason: quarantined.reduce((m, q) => ((m[q.reason] = (m[q.reason] || 0) + 1), m), {}),
  bank: count(BANK),
  med_website: count(MW),
  notes: count(NOTES),
  quarantine: count(QUAR),
};
fs.writeFileSync(path.join(BASE, '00-manifest', 'SORTED-CLEANUP.json'), JSON.stringify({ ...summary, quarantine_rows: quarantined }, null, 1));
console.log(JSON.stringify(summary, null, 1));

fs.mkdirSync(QUAR, { recursive: true });
fs.writeFileSync(path.join(QUAR, 'README.md'), [
  '# Quarantined rows', '',
  `Set aside on ${DAY} while checking that every file in \`05-sorted\` holds usable questions.`,
  'Nothing was deleted. Each row keeps its id and gains `quarantine_reason`:', '',
  '- `stem_not_text` — the stem is OCR noise or symbols, or has no real word (shorter than 6 characters).',
  '- `no_options` — no option text at all (picture-only questions cannot work as text MCQs).',
  '- `one_option_only` — only one option has text, so the question cannot be answered.',
  '- `options_not_text` — two or more options are OCR symbols with no letter or digit.', '',
  'The source rows are unchanged in `03-questions/BANK.jsonl` and the website `content/`.',
  `Rows: ${summary.quarantined} in ${summary.quarantine.files} files.`, '',
].join('\n'));
