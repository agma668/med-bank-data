import fs from 'node:fs';
import path from 'node:path';

const BASE = 'D:/MED-BANK';
const QDIR = path.join(BASE, '03-questions');
const MW_ROOT = 'C:/Users/admin/Downloads/projects/MED website/content';
const OUT = path.join(BASE, '05-sorted');
// clean output dirs
for (const sub of ['bank', 'med-website']) {
  const d = path.join(OUT, sub);
  if (fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
}

const readJsonl = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const writeJsonl = (f, rows) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : '')); };

// ---------- 1. Regenerate by-source/ from current bank ----------
const bank = readJsonl(path.join(QDIR, 'BANK.jsonl'));
const bySourceDir = path.join(QDIR, 'by-source');
for (const f of fs.readdirSync(bySourceDir)) if (f.endsWith('.jsonl')) fs.unlinkSync(path.join(bySourceDir, f));
const byChapter = new Map();
for (const r of bank) {
  const key = r.id.split('#')[0];
  if (!byChapter.has(key)) byChapter.set(key, []);
  byChapter.get(key).push(r);
}
for (const [k, rows] of byChapter) writeJsonl(path.join(bySourceDir, k + '.jsonl'), rows);
console.log('by-source regenerated:', byChapter.size, 'files,', bank.length, 'rows');

// ---------- subject mapping ----------
const SOURCE_PREFIXES = new Set(['UHS', 'ETEA', 'KIPS', 'NUMS', 'STEP', 'SET', 'SL', 'PYQ', 'HEC', 'SZABMU', 'NATIONAL', 'DOGAR', 'AKU']);
const isSource = (basename) => SOURCE_PREFIXES.has(basename.split('-')[0].toUpperCase());

const SUBJECT_BY_PREFIX = {
  B: 'Biology', BIO: 'Biology',
  C: 'Chemistry', CHEM: 'Chemistry',
  P: 'Physics', PHY: 'Physics',
  E: 'English', ENG: 'English',
  LR: 'Logical Reasoning',
  SW: 'Short (SW)',
  SOS: 'SOS Early Prep',
  COMB: 'Combined',
};
const EP_SUBJECT = (basename) => {
  const t = (basename.split('-')[1] || '').toLowerCase();
  if (t === 'biology') return 'Biology';
  if (t === 'chemistry') return 'Chemistry';
  if (t === 'english') return 'English';
  if (t === 'physics') return 'Physics';
  return 'Early Prep';
};
const normalizeSection = (s) => {
  if (!s) return null;
  const u = String(s).toUpperCase();
  if (u.includes('BIO')) return 'Biology';
  if (u.includes('CHEM')) return 'Chemistry';
  if (u.includes('PHYS')) return 'Physics';
  if (u.includes('ENGLISH') || u.includes('GRAMMAR')) return 'English';
  if (u.includes('LOGIC') || u.includes('REASONING') || u.includes('ANALOGY') || u.includes('QUANTITATIVE') || u.includes('MATHEMATICAL')) return 'Logical Reasoning';
  if (u.includes('PSYCHOLOGY')) return 'Psychology';
  return null;
};

// ---------- 2. Build bank sorted tree ----------
const bankRoot = path.join(OUT, 'bank');

// curated chapters: subject from id prefix
const curated = new Map(); // subject -> Map(chapter -> rows)
for (const [basename, rows] of byChapter) {
  if (isSource(basename)) continue;
  let subject = SUBJECT_BY_PREFIX[basename.split('-')[0].toUpperCase()] || null;
  if (subject === null && basename.toUpperCase().startsWith('EP-')) subject = EP_SUBJECT(basename);
  if (!subject) subject = 'Other';
  if (!curated.has(subject)) curated.set(subject, new Map());
  curated.get(subject).set(basename, rows);
}

// sources: split rows by section
const sourceBySubject = new Map(); // subject -> Map(source -> rows)
const unsortedBySource = new Map(); // source -> rows (null section)
for (const [basename, rows] of byChapter) {
  if (!isSource(basename)) continue;
  const src = basename;
  for (const r of rows) {
    const subj = normalizeSection(r.section);
    if (!subj) {
      if (!unsortedBySource.has(src)) unsortedBySource.set(src, []);
      unsortedBySource.get(src).push(r);
    } else {
      if (!sourceBySubject.has(subj)) sourceBySubject.set(subj, new Map());
      const m = sourceBySubject.get(subj);
      if (!m.has(src)) m.set(src, []);
      m.get(src).push(r);
    }
  }
}

// write curated
for (const [subj, chapters] of curated) {
  for (const [chap, rows] of chapters) writeJsonl(path.join(bankRoot, subj, chap + '.jsonl'), rows);
}
// write source splits (per subject)
for (const [subj, sources] of sourceBySubject) {
  for (const [src, rows] of sources) writeJsonl(path.join(bankRoot, subj, '_past-papers', src + '.jsonl'), rows);
}
// write unsorted
for (const [src, rows] of unsortedBySource) writeJsonl(path.join(bankRoot, '_unsorted', src + '.jsonl'), rows);

// ---------- 3. Build med-website sorted tree ----------
function walk(dir) {
  const out = [];
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) out.push(...walk(p));
    else if (f.name === 'questions.json') out.push(p);
  }
  return out;
}
const mwFiles = walk(MW_ROOT);
const mwByExam = new Map();
for (const f of mwFiles) {
  const rel = path.relative(MW_ROOT, f).replace(/\\/g, '/');
  const parts = rel.split('/');
  const exam = parts[0];
  const kind = parts[1];
  let subject, chapter;
  if (kind === 'past-papers') { chapter = parts[2]; subject = parts[3]; }
  else { subject = parts[2]; chapter = parts.slice(3, -1).join('/') || 'misc'; }
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  const arr = Array.isArray(j) ? j : (j.questions || j.mcqs || j.items || []);
  if (!mwByExam.has(exam)) mwByExam.set(exam, new Map());
  const examMap = mwByExam.get(exam);
  const subjKey = subject || 'misc';
  if (!examMap.has(subjKey)) examMap.set(subjKey, new Map());
  const chapMap = examMap.get(subjKey);
  if (!chapMap.has(chapter)) chapMap.set(chapter, []);
  const target = chapMap.get(chapter);
  arr.forEach((q, i) => {
    target.push({
      id: 'MW-' + (q.key || (exam + '-' + subject + '-' + chapter + '-' + i)),
      origin: 'med-website',
      exam, kind,
      subject: q.subject || subject,
      chapter: q.chapter || chapter,
      stem: q.question_text || q.question || '',
      options: { A: q.option_a, B: q.option_b, C: q.option_c, D: q.option_d },
      answer: q.correct_answer || null,
      answer_source: q.correct_answer ? 'med-website-curated' : null,
      source: q.source || null,
      explanation: q.explanation || null,
      difficulty: q.difficulty || null,
      topic: q.topic || null,
      source_file: 'MED-WEBSITE:' + rel,
      flags: [],
    });
  });
}

const mwRoot = path.join(OUT, 'med-website');
for (const [exam, examMap] of mwByExam) {
  for (const [subj, chapMap] of examMap) {
    for (const [chap, rows] of chapMap) {
      const safeChap = chap.replace(/[<>:"/\\|?*]/g, '_');
      writeJsonl(path.join(mwRoot, exam, subj, safeChap + '.jsonl'), rows);
    }
  }
}

// ---------- 4. INDEX.md ----------
const countFiles = (dir) => {
  let files = 0, rows = 0;
  if (!fs.existsSync(dir)) return { files, rows };
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) { const c = countFiles(p); files += c.files; rows += c.rows; }
    else if (f.name.endsWith('.jsonl')) { files++; rows += fs.readFileSync(p, 'utf8').trim().split('\n').filter(Boolean).length; }
  }
  return { files, rows };
};
const bankCount = countFiles(bankRoot);
const mwCount = countFiles(mwRoot);

const curatedRows = [...curated.values()].reduce((a, m) => a + [...m.values()].reduce((x, y) => x + y.length, 0), 0);
const sourceRows = [...sourceBySubject.values()].reduce((a, m) => a + [...m.values()].reduce((x, y) => x + y.length, 0), 0);
const unsortedRows = [...unsortedBySource.values()].reduce((a, b) => a + b.length, 0);

let idx = '# Sorted question bank — ' + new Date().toISOString().slice(0, 10) + '\n\n';
idx += `Consolidated from MED-BANK (${bankCount.rows} rows) and the MED website content (${mwCount.rows} questions).\n`;
idx += 'Originals are untouched: `03-questions/BANK.jsonl` and `content/` remain the sources of truth.\n\n';
idx += '## bank/  — ' + bankCount.rows + ' rows in ' + bankCount.files + ' files\n\n';
idx += '### Curated MDCAT chapters (subject / chapter) — ' + curatedRows + ' rows\n';
for (const subj of [...curated.keys()].sort()) {
  idx += `- **${subj}** (${[...curated.get(subj).values()].reduce((a, b) => a + b.length, 0)} rows): ` + [...curated.get(subj).keys()].join(', ') + '\n';
}
idx += '\n### Past papers / FLPs split by subject — ' + sourceRows + ' rows\n';
for (const subj of [...sourceBySubject.keys()].sort()) {
  idx += `- **${subj}** (${[...sourceBySubject.get(subj).values()].reduce((a, b) => a + b.length, 0)} rows): ` + [...sourceBySubject.get(subj).keys()].join(', ') + '\n';
}
idx += '\n### _unsorted (no subject tag) — ' + unsortedRows + ' rows\n';
idx += [...unsortedBySource.keys()].map((s) => '- ' + s + ' (' + unsortedBySource.get(s).length + ')').join('\n') + '\n';
idx += '\n## med-website/  — ' + mwCount.rows + ' rows in ' + mwCount.files + ' files\n';
idx += 'Normalized to the bank schema (origin=med-website). Organized exam -> subject -> chapter.\n\n';
for (const [exam, examMap] of [...mwByExam.entries()].sort()) {
  const n = [...examMap.values()].reduce((a, m) => a + [...m.values()].reduce((x, y) => x + y.length, 0), 0);
  idx += `- **${exam}** (${n} rows): ` + [...examMap.keys()].join(', ') + '\n';
}
idx += '\n## Totals\n';
idx += `- bank: ${bankCount.rows} rows\n`;
idx += `- med-website: ${mwCount.rows} rows\n`;
idx += `- combined: ${bankCount.rows + mwCount.rows} rows\n`;
fs.writeFileSync(path.join(OUT, 'INDEX.md'), idx);

console.log('DONE. bank:', bankCount, 'med-website:', mwCount, 'total:', bankCount.rows + mwCount.rows);
console.log('curated:', curatedRows, 'source-split:', sourceRows, 'unsorted:', unsortedRows);
