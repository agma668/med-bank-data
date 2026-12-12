// Audit 05-sorted/: (1) is each row a usable MCQ, (2) is each row in the right folder.
// Report only. Writes 00-manifest/SORTED-AUDIT.md + .json
import fs from 'node:fs';
import path from 'node:path';
import { reasonFor } from './question-rules.mjs';

const BASE = 'D:/MED-BANK';
const ROOT = path.join(BASE, '05-sorted');
const OUT_MD = path.join(BASE, '00-manifest', 'SORTED-AUDIT.md');
const OUT_JSON = path.join(BASE, '00-manifest', 'SORTED-AUDIT.json');

const LETTERS = ['A', 'B', 'C', 'D'];
const readJsonl = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function walk(dir, ext) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p, ext));
    else if (e.name.endsWith(ext)) out.push(p);
  }
  return out;
}

const SOURCE_PREFIXES = new Set(['UHS', 'ETEA', 'KIPS', 'NUMS', 'STEP', 'SET', 'SET1', 'SL', 'PYQ', 'HEC', 'SZABMU', 'NATIONAL', 'DOGAR', 'AKU']);
const isSource = (b) => SOURCE_PREFIXES.has(b.split('-')[0].toUpperCase());
const SUBJECT_BY_PREFIX = {
  B: 'Biology', BIO: 'Biology', C: 'Chemistry', CHEM: 'Chemistry', P: 'Physics', PHY: 'Physics',
  E: 'English', ENG: 'English', LR: 'Logical Reasoning', SW: 'Short (SW)', COMB: 'Combined',
};
function normalizeSection(s) {
  if (!s) return null;
  const u = String(s).toUpperCase();
  if (u.includes('PSYCHOLOGY')) return 'Psychology';
  if (u.includes('BIO')) return 'Biology';
  if (u.includes('CHEM')) return 'Chemistry';
  if (u.includes('PHYS')) return 'Physics';
  if (u.includes('ENGLISH') || u.includes('GRAMMAR') || u.includes('VERBAL')) return 'English';
  if (u.includes('LOGIC') || u.includes('REASONING') || u.includes('ANALOGY') || u.includes('QUANTITATIVE') || u.includes('MATHEMATICAL')) return 'Logical Reasoning';
  return null;
}

// ---------- per-row quality ----------
const bad = {
  empty_stem: [], short_stem: [], junk_stem: [], no_options: [], one_option: [], symbol_options: [],
  dup_options: [], empty_slot: [], answer_missing_slot: [], bad_answer: [],
  dup_question: [], question_number_only: [],
};
const seenStem = new Map(); // normalized stem -> count
const rowsAll = [];
const LIVE = [path.join(ROOT, 'bank'), path.join(ROOT, 'med-website')];
const files = LIVE.flatMap((d) => walk(d, '.jsonl'));
const otherFiles = ['notes', '_quarantine'].flatMap((d) => walk(path.join(ROOT, d), '.jsonl'));

for (const f of files) {
  const rel = path.relative(ROOT, f).replace(/\\/g, '/');
  const rows = readJsonl(f);
  for (const r of rows) {
    const tag = `${rel} :: ${r.id}`;
    const stem = String(r.stem || '').trim();
    const opts = r.options || {};
    const filled = LETTERS.filter((L) => String(opts[L] || '').trim());
    const values = filled.map((L) => String(opts[L] || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')).filter(Boolean);
    rowsAll.push({ rel, r });

    if (!stem) bad.empty_stem.push(tag);
    else if (stem.length < 10) bad.short_stem.push(tag);
    if (/^q\s*\d+$/i.test(stem) || /^(question\s*)?\d+[.)]?$/i.test(stem)) bad.question_number_only.push(tag);

    const why = reasonFor(r);
    if (why === 'stem_not_text') bad.junk_stem.push(tag);
    if (why === 'no_options' || filled.length === 0) bad.no_options.push(tag);
    if (why === 'options_not_text') bad.symbol_options.push(tag);
    if (why === 'one_option_only') bad.one_option.push(tag);
    if (new Set(values).size !== values.length) bad.dup_options.push(tag);
    if (filled.length < 4) bad.empty_slot.push(tag);

    if (r.answer) {
      if (!/^[A-D]$/.test(r.answer)) bad.bad_answer.push(`${tag} = ${r.answer}`);
      else if (!String(opts[r.answer] || '').trim()) bad.answer_missing_slot.push(`${tag} = ${r.answer}`);
    }

    const key = norm(stem);
    if (key.length > 15) {
      if (!seenStem.has(key)) seenStem.set(key, []);
      seenStem.get(key).push(tag);
    }
  }
}
let dupWithinFile = 0, dupAcrossFiles = 0;
for (const [, list] of seenStem) {
  if (list.length < 2) continue;
  bad.dup_question.push(...list);
  const fileIds = new Set(list.map((t) => t.split(' :: ')[0]));
  if (fileIds.size < list.length) dupWithinFile += list.length;
  if (fileIds.size > 1) dupAcrossFiles += list.length;
}

// ---------- sorting ----------
const misSorted = { bank_section_mismatch: [], unsorted_has_section: [], mw_subject_mismatch: [], chapter_id_mismatch: [], med_website_non_mcat_ok: [] };

for (const { rel, r } of rowsAll) {
  const parts = rel.split('/');
  if (parts[0] === 'bank') {
    const subjectDir = parts[1];
    const base = path.basename(rel, '.jsonl');
    if (subjectDir === '_unsorted') {
      const s = normalizeSection(r.section);
      if (s) misSorted.unsorted_has_section.push(`${rel} :: ${r.id} (section=${r.section})`);
      continue;
    }
    if (isSource(base)) {
      const s = normalizeSection(r.section);
      if (s !== subjectDir) misSorted.bank_section_mismatch.push(`${rel} :: ${r.id} (section=${r.section || 'none'} -> ${s})`);
    } else {
      if (!r.id.startsWith(base + '#')) misSorted.chapter_id_mismatch.push(`${rel} :: ${r.id} (id not from this chapter)`);
    }
  } else if (parts[0] === 'med-website') {
    const subjectDir = parts[2];
    const rsubj = String(r.subject || '').toLowerCase();
    if (rsubj && !rsubj.includes(subjectDir.split('-')[0]) && !subjectDir.includes(rsubj.split(/[\s_-]/)[0])) {
      misSorted.mw_subject_mismatch.push(`${rel} :: ${r.id} (row.subject=${r.subject})`);
    }
  }
}

// ---------- report ----------
const name = {
  empty_stem: 'Empty stem', short_stem: 'Stem shorter than 10 chars', junk_stem: 'Stem is mostly symbols (OCR junk)',
  question_number_only: 'Stem is only a question number', no_options: 'No options at all', one_option: 'Only one option',
  symbol_options: 'Options are OCR symbols only',
  dup_options: 'Two or more identical options', empty_slot: 'Missing one or more of the four options',
  bad_answer: 'Answer letter outside A-D', answer_missing_slot: 'Answer points at an empty option',
  dup_question: 'Same stem appears more than once', bank_section_mismatch: 'Bank past-paper row in wrong subject folder (section tag disagrees)',
  unsorted_has_section: 'Row in _unsorted but it has a subject tag', mw_subject_mismatch: 'med-website row subject disagrees with folder',
  chapter_id_mismatch: 'Chapter file holds rows from another chapter', med_website_non_mcat_ok: '',
};
const notesRows = otherFiles.filter((f) => f.includes('notes')).length;
const md = ['# Sorted folder audit', '', `Generated ${new Date().toISOString()}`, '',
  `Question files: ${files.length} · question rows: ${rowsAll.length}`, '',
  `Set aside: ${walk(path.join(ROOT, '_quarantine'), '.jsonl').length} quarantine files, ${walk(path.join(ROOT, 'notes'), '.jsonl').length} note files (not counted below).`, '',
  '| Problem | Rows |', '|---|---|'];
for (const [k, v] of Object.entries(bad)) md.push(`| ${name[k]} | ${v.length} |`);
for (const [k, v] of Object.entries(misSorted)) if (name[k]) md.push(`| ${name[k]} | ${v.length} |`);
md.push('');
for (const [k, v] of Object.entries(bad)) {
  if (!v.length) continue;
  md.push(`## ${name[k]} (${v.length})`, '', v.slice(0, 25).map((x) => `- ${x}`).join('\n'), '');
}
for (const [k, v] of Object.entries(misSorted)) {
  if (!v.length || !name[k]) continue;
  md.push(`## ${name[k]} (${v.length})`, '', v.slice(0, 25).map((x) => `- ${x}`).join('\n'), '');
}
fs.writeFileSync(OUT_MD, md.join('\n'));
fs.writeFileSync(OUT_JSON, JSON.stringify({ files: files.length, rows: rowsAll.length, dupWithinFile, dupAcrossFiles, bad, misSorted }, null, 1));
console.log(md.slice(3, 24).join('\n'));
