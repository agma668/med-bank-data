// Remove repeated questions from the sorted tree. One copy stays in place; the others are
// moved to 05-sorted/_duplicates/ with duplicate_of pointing at the copy that stayed.
// If a copy has an answer and the kept copy does not, and both have the same options by
// letter, the answer is carried over and marked with its source id.
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'D:/MED-BANK';
const ROOT = path.join(BASE, '05-sorted');
const DUP = path.join(ROOT, '_duplicates');
const LETTERS = ['A', 'B', 'C', 'D'];
const DAY = new Date().toISOString().slice(0, 10);

const readJsonl = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const writeJsonl = (f, rows) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
};
function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (e.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
}
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const optKey = (o) => LETTERS.map((L) => norm(o && o[L])).join('|');

const files = [...walk(path.join(ROOT, 'bank')), ...walk(path.join(ROOT, 'med-website'))];
const byFile = new Map();
const groups = new Map();
for (const f of files) {
  const rows = readJsonl(f);
  byFile.set(f, rows);
  for (const r of rows) {
    const k = norm(r.stem);
    if (k.length <= 15) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push({ f, r });
  }
}

const score = ({ f, r }) => {
  const filled = LETTERS.filter((L) => String((r.options || {})[L] || '').trim()).length;
  let s = filled * 100;
  if (r.answer) s += 200;
  if (r.origin === 'bank' || r.source_file) s += 10;
  if (!f.includes('_unsorted')) s += 5;
  if (r.explanation) s += 2;
  s -= String(f).length / 1000;
  return s;
};

const keepIds = new Set();
const removed = [];
const answersCarried = [];
for (const [, list] of groups) {
  if (list.length < 2) continue;
  const sorted = [...list].sort((a, b) => score(b) - score(a) || a.r.id.localeCompare(b.r.id));
  const keeper = sorted[0];
  keepIds.add(keeper.r.id);

  if (!keeper.r.answer) {
    const donor = sorted.find((x) => x.r.answer && optKey(x.r.options) === optKey(keeper.r.options));
    if (donor) {
      keeper.r.answer = donor.r.answer;
      keeper.r.answer_source = 'duplicate:' + donor.r.id;
      keeper.r.flags = Array.isArray(keeper.r.flags) ? keeper.r.flags : [];
      keeper.r.flags.push('answer_from_duplicate');
      answersCarried.push({ id: keeper.r.id, answer: keeper.r.answer, from: donor.r.id });
    }
  }
  for (const dup of sorted.slice(1)) {
    removed.push({ f: dup.f, r: dup.r, of: keeper.r.id, ofFile: path.relative(ROOT, keeper.f).replace(/\\/g, '/') });
  }
}

const removeSet = new Map(); // file -> Set(ids)
for (const x of removed) {
  if (!removeSet.has(x.f)) removeSet.set(x.f, new Set());
  removeSet.get(x.f).add(x.r.id);
}

for (const [f, ids] of removeSet) {
  const rows = byFile.get(f);
  const kept = rows.filter((r) => !ids.has(r.id));
  const gone = rows.filter((r) => ids.has(r.id));
  for (const r of gone) {
    const meta = removed.find((x) => x.r.id === r.id && x.f === f);
    removed.find((x) => x.r.id === r.id && x.f === f).of = meta.of;
    r.duplicate_of = meta.of;
    r.duplicate_of_file = meta.ofFile;
    r.deduped_at = DAY;
  }
  const rel = path.relative(ROOT, f);
  const target = path.join(DUP, rel);
  const prev = fs.existsSync(target) ? readJsonl(target) : [];
  const byId = new Map(prev.map((r) => [r.id, r]));
  for (const r of gone) byId.set(r.id, r);
  writeJsonl(target, [...byId.values()]);
  if (kept.length) writeJsonl(f, kept);
  else fs.unlinkSync(f);
}

// rewrite files that only gained an answer
const answerFiles = new Set();
for (const [, list] of groups) {
  if (list.length < 2) continue;
  answerFiles.add([...list].sort((a, b) => score(b) - score(a) || a.r.id.localeCompare(b.r.id))[0].f);
}
for (const f of answerFiles) {
  if (removeSet.has(f)) continue; // already rewritten above with keeper edits
  writeJsonl(f, byFile.get(f));
}

const summary = {
  date: DAY,
  duplicate_rows_moved: removed.length,
  duplicate_groups: [...groups.values()].filter((l) => l.length > 1).length,
  answers_carried_over: answersCarried.length,
  duplicates_folder: path.relative(ROOT, DUP).replace(/\\/g, '/'),
};
fs.writeFileSync(path.join(BASE, '00-manifest', 'SORTED-DEDUPE.json'), JSON.stringify({ ...summary, answers: answersCarried, removed: removed.map((x) => ({ file: path.relative(ROOT, x.f).replace(/\\/g, '/'), id: x.r.id, kept: x.of })) }, null, 1));
console.log(JSON.stringify(summary, null, 1));
