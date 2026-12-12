// Repair pass: remove answers that cannot be traced to a real key table, and clean the
// section vocabulary. Nothing is deleted: a withheld answer is kept in `answer_withheld`
// so the decision is reversible, and every row keeps its flags.
// Usage: node repair-bank.mjs [--dry]
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'D:/MED-BANK';
const QDIR = path.join(BASE, '03-questions');
const dry = process.argv.includes('--dry');

const rows = fs
  .readFileSync(path.join(QDIR, 'BANK.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l));

const before = {
  rows: rows.length,
  answered: rows.filter((r) => r.answer).length,
  sectioned: rows.filter((r) => r.section).length,
};

const byId = new Map(rows.map((r) => [r.id, r]));
const reasonById = new Map();
let selfKeyCount = 0;
let numberingCount = 0;

// ---- 1. A paper that contains its own key must never be used as a separate key file.
// build-bank treated "...-with-key" as a key because the name ends in "-key"; the
// parser then scraped option letters from the paper itself. Those answers are invented.
for (const r of rows) {
  if (r.answer && r.answer_source === `keys_file:${r.source_file}`) {
    selfKeyCount++;
    reasonById.set(r.id, 'paper_used_as_its_own_key');
  }
}

// ---- 2. A source whose question numbers repeat cannot have a key applied by number:
// the same letter would land on two different questions. Answers that came from a key
// document (by number) are withheld there; an answer printed beside its own question
// is unaffected.
const qCount = new Map();
for (const r of rows) {
  const k = `${r.source_file}\u0000${r.q_no}`;
  qCount.set(k, (qCount.get(k) || 0) + 1);
}
const dupSources = new Set();
for (const [k, c] of qCount) if (c > 1) dupSources.add(k.split('\u0000')[0]);
for (const r of rows) {
  if (!r.answer) continue;
  const src = r.answer_source || '';
  const byNumber = src.startsWith('keys_file:') || src.startsWith('printed_key_page_');
  if (!byNumber || !dupSources.has(r.source_file)) continue;
  numberingCount++;
  if (!reasonById.has(r.id)) reasonById.set(r.id, 'ambiguous_question_numbering');
}

// Withhold once, keeping the stated reason (self-key wins when a row hits both rules).
for (const [id, reason] of reasonById) {
  const r = byId.get(id);
  r.answer_withheld = r.answer;
  r.answer_withheld_reason = reason;
  r.answer = null;
  r.answer_source = null;
  const f = new Set(r.flags || []);
  f.add('answer_withheld');
  f.add('no_printed_answer');
  r.flags = [...f];
}

// ---- 3. Section vocabulary. Map what is recognisably a subject; anything else was page
// furniture or OCR debris and becomes null rather than a fake topic.
const SUBJECTS = [
  [/GRAMMAR|TENSES|FORM OF VERB/i, 'ENGLISH GRAMMAR'],
  [/PREPOSITION/i, 'PREPOSITIONS'],
  [/NOUN|DETERMINER/i, 'NOUNS & DETERMINERS'],
  [/PRONOUN|COMPREHENSION/i, 'PRONOUNS & COMPREHENSION'],
  [/ANALOG/i, 'ANALOGY'],
  [/ANTONYM/i, 'ANTONYMS'],
  [/SYNONYM/i, 'SYNONYMS'],
  [/QUANTITATIVE\s*REASONING/i, 'QUANTITATIVE REASONING'],
  [/MATHEMATICAL\s*REASONING/i, 'MATHEMATICAL REASONING'],
  [/SCIENCE\s*REASONING/i, 'SCIENCE REASONING'],
  [/VERBAL\s*REASONING/i, 'VERBAL REASONING'],
  [/LOGICAL\s*REASONING/i, 'LOGICAL REASONING'],
  [/PSYCHOLOG/i, 'PSYCHOLOGY'],
  [/BIOLOG/i, 'BIOLOGY'],
  [/PHYSI/i, 'PHYSICS'],
  [/CHEMIS/i, 'CHEMISTRY'],
  [/ENGLISH/i, 'ENGLISH'],
];
let sectionFixed = 0;
let sectionCleared = 0;
for (const r of rows) {
  if (!r.section) continue;
  const raw = r.section.trim();
  const hit = SUBJECTS.find(([re]) => re.test(raw));
  const next = hit ? hit[1] : null;
  if (next === raw) continue;
  if (next) sectionFixed++;
  else sectionCleared++;
  r.section = next;
}

const after = {
  rows: rows.length,
  answered: rows.filter((r) => r.answer).length,
  sectioned: rows.filter((r) => r.section).length,
};

const report = {
  generated_at: new Date().toISOString(),
  dry_run: dry,
  before,
  after,
  withheld_answers: reasonById.size,
  withheld_self_key: selfKeyCount,
  withheld_numbering: numberingCount,
  sources_with_duplicate_q_no: dupSources.size,
  section_values_changed: sectionFixed,
  section_values_cleared: sectionCleared,
  section_vocabulary_after: [...new Set(rows.map((r) => r.section).filter(Boolean))].sort(),
};

if (!dry) {
  const bakDir = path.join(QDIR, '_bak');
  fs.mkdirSync(bakDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  fs.copyFileSync(path.join(QDIR, 'BANK.jsonl'), path.join(bakDir, `BANK-prerepair-${stamp}.jsonl`));
  fs.writeFileSync(path.join(QDIR, 'BANK.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  fs.writeFileSync(path.join(QDIR, 'ANSWER-REPAIR.json'), JSON.stringify(report, null, 2));
}
console.log(JSON.stringify(report, null, 2));
