// Assemble the question bank: attach answers from separate key files, dedupe, QC, review queue, index.
// Usage: node build-bank.mjs <parsed.jsonl> <outdir> <textdir>
import fs from 'node:fs';
import path from 'node:path';

const [inJsonl, outDir, textDir] = process.argv.slice(2);
if (!inJsonl || !outDir || !textDir) {
  console.error('usage: node build-bank.mjs <parsed.jsonl> <outdir> <textdir>');
  process.exit(2);
}
fs.mkdirSync(outDir, { recursive: true });

function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name.startsWith('_')) continue;
      out.push(...walk(p));
    } else if (e.name.endsWith('.txt')) out.push(p);
  }
  return out;
}

const rows = fs.readFileSync(inJsonl, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

// ---------- attach answers from separate key files ----------
const texts = new Map();
for (const f of walk(textDir)) texts.set(path.basename(f, '.txt'), fs.readFileSync(f, 'utf8'));

const stripKeyWord = (s) =>
  s
    .toLowerCase()
    .replace(/-keys?$|\banswer keys?\b|\bkeys?\b|\bms\b/g, ' ')
    .replace(/[^a-z0-9]+/g, '');
// A paper whose name ends in "-with-key" contains its key inline; it is not a separate
// key document. Treating it as one made parsePairs scrape option letters out of the
// paper itself and attach them as answers.
const isKeyFile = (b) => /\bwith[- ]?keys?$/i.test(b.trim()) ? false : /-keys?$|\banswer keys?\b|\bms$/i.test(b.trim());

const keyFiles = [...texts.keys()].filter(isKeyFile);
const keyByTarget = new Map();
for (const k of keyFiles) keyByTarget.set(stripKeyWord(k), { base: k, text: texts.get(k) });

function parsePairs(text) {
  const map = new Map();
  const re = /(?<!\d)(\d{1,3})\s*[.):-]?\s*([A-D])(?![A-Za-z])/g;
  let m;
  while ((m = re.exec(text))) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 400 && !map.has(n)) map.set(n, m[2]);
  }
  return map;
}

const keyCache = new Map();
let answersFromKeys = 0;
for (const r of rows) {
  if (r.answer) continue;
  const target = stripKeyWord(r.source_file);
  if (!keyByTarget.has(target)) continue;
  const k = keyByTarget.get(target);
  if (!keyCache.has(k.base)) keyCache.set(k.base, parsePairs(k.text));
  const m = keyCache.get(k.base);
  if (m.has(r.q_no)) {
    r.answer = m.get(r.q_no);
    r.answer_source = `keys_file:${k.base}`;
    answersFromKeys++;
  }
}

// ---------- dedupe ----------
const norm = (s) =>
  (s || '')
    .toLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d]/g, "'")
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const fp = (r) => norm(r.stem) + '||' + ['A', 'B', 'C', 'D'].map((L) => norm(r.options[L])).join('|');
const loose = (r) => norm(r.stem).split(' ').slice(0, 12).join(' ');

const seen = new Map();
const looseSeen = new Map();
let dupExact = 0;
let dupNear = 0;
for (const r of rows) {
  const f = fp(r);
  const l = loose(r);
  r.duplicate_of = null;
  if (seen.has(f)) {
    r.duplicate_of = seen.get(f);
    r.duplicate_kind = 'exact';
    dupExact++;
  } else if (l.length > 40 && looseSeen.has(l)) {
    r.duplicate_of = looseSeen.get(l);
    r.duplicate_kind = 'near';
    dupNear++;
  } else {
    seen.set(f, r.id);
    if (l.length > 40) looseSeen.set(l, r.id);
  }
}

// ---------- QC flags ----------
const hasOptions = (r) => ['A', 'B', 'C', 'D'].every((L) => r.options[L]);
const ocrNoise = (r) => {
  const t = r.stem + ' ' + ['A', 'B', 'C', 'D'].map((L) => r.options[L] || '').join(' ');
  const bad = (t.match(/[|\[\]{}<>~^`]/g) || []).length;
  return bad > 4;
};
// One PDF can hold several papers that each restart at Q1, so the same
// "<file>#<n>" id can repeat. Make every id unique and keep the order.
const idCount = new Map();
for (const r of rows) {
  const n = (idCount.get(r.id) || 0) + 1;
  idCount.set(r.id, n);
  if (n > 1) r.id = `${r.id}~${n}`;
}

for (const r of rows) {
  const f = new Set(r.flags || []);
  if (!hasOptions(r)) f.add('incomplete_options');
  if (!r.answer) f.add('no_printed_answer');
  // A key letter whose option text never parsed: the answer is still the
  // source's, but it cannot be shown against an option, so it is flagged.
  if (r.answer && !r.options[r.answer]) f.add('answer_option_missing');
  if (ocrNoise(r)) f.add('ocr_noise');
  r.flags = [...f];
}

// ---------- outputs ----------
const byFile = new Map();
for (const r of rows) {
  if (!byFile.has(r.source_file)) byFile.set(r.source_file, []);
  byFile.get(r.source_file).push(r);
}
// A row is only a question if it has at least one option and a readable stem.
// Everything else (key-table debris, page furniture) is kept in ALL/REVIEW only.
const isQuestion = (r) =>
  ['A', 'B', 'C', 'D'].some((L) => r.options[L]) && (r.stem || '').trim().length >= 10;
for (const r of rows) if (!isQuestion(r) && !r.flags.includes('not_a_question')) r.flags.push('not_a_question');
const usable = (r) => !r.duplicate_of && isQuestion(r);
const unique = rows.filter(usable);

const fileStats = [...byFile.entries()]
  .map(([file, rs]) => {
    const u = rs.filter(usable);
    return {
      file,
      questions: rs.length,
      unique: u.length,
      with_all_options: u.filter(hasOptions).length,
      answered: u.filter((r) => r.answer).length,
      needs_redo: u.length > 0 ? u.filter(hasOptions).length / u.length < 0.85 : false,
    };
  })
  .sort((a, b) => a.file.localeCompare(b.file));

fs.writeFileSync(path.join(outDir, 'ALL.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
fs.writeFileSync(path.join(outDir, 'BANK.jsonl'), unique.map((r) => JSON.stringify(r)).join('\n') + '\n');
const reviewDir = path.join(path.dirname(outDir), '04-review');
fs.mkdirSync(reviewDir, { recursive: true });
fs.writeFileSync(
  path.join(reviewDir, 'REVIEW.jsonl'),
  rows
    .filter((r) => !r.duplicate_of && (!isQuestion(r) || !hasOptions(r) || r.flags.includes('ocr_noise')))
    .map((r) => JSON.stringify(r))
    .join('\n') + '\n'
);
fs.writeFileSync(
  path.join(outDir, 'REVIEW.jsonl'),
  rows
    .filter((r) => !r.duplicate_of && (!isQuestion(r) || !hasOptions(r) || r.flags.includes('ocr_noise')))
    .map((r) => JSON.stringify(r))
    .join('\n') + '\n'
);

const srcDir = path.join(outDir, 'by-source');
fs.rmSync(srcDir, { recursive: true, force: true });
fs.mkdirSync(srcDir, { recursive: true });
for (const [file, rs] of byFile) {
  fs.writeFileSync(path.join(srcDir, file + '.jsonl'), rs.filter(usable).map((r) => JSON.stringify(r)).join('\n') + '\n');
}

const stats = {
  generated_at: new Date().toISOString(),
  parsed_rows: rows.length,
  unique_questions: unique.length,
  duplicates_exact: dupExact,
  duplicates_near: dupNear,
  with_all_four_options: unique.filter(hasOptions).length,
  answered_total: unique.filter((r) => r.answer).length,
  answered_from_separate_key_files: answersFromKeys,
  answered_pct: unique.length ? +((unique.filter((r) => r.answer).length / unique.length) * 100).toFixed(1) : 0,
  sources: byFile.size,
  files_needing_redo: fileStats.filter((f) => f.needs_redo).map((f) => f.file),
};
fs.writeFileSync(path.join(outDir, 'STATS.json'), JSON.stringify({ stats, fileStats }, null, 2));
fs.writeFileSync(path.join(outDir, 'FILES-NEEDING-REDO.txt'), stats.files_needing_redo.join('\n') + '\n');

const md = ['# Question bank index', '', `Generated ${stats.generated_at}`, ''];
md.push('| Source file | Questions | Unique | 4 options | Answered | Redo? |');
md.push('|---|---|---|---|---|---|');
for (const f of fileStats) {
  md.push(`| ${f.file} | ${f.questions} | ${f.unique} | ${f.with_all_options} | ${f.answered} | ${f.needs_redo ? 'YES' : ''} |`);
}
md.push('', '## Totals', '');
for (const [k, v] of Object.entries(stats)) if (k !== 'files_needing_redo') md.push(`- **${k}**: ${Array.isArray(v) ? v.join(', ') : v}`);
fs.writeFileSync(path.join(outDir, 'INDEX.md'), md.join('\n'));

console.log(JSON.stringify(stats, null, 2));
