// Parse extracted paper text into structured MCQs.
// Usage: node parse-questions.mjs <textdir-or-txt> <out.jsonl>
// Rules: never invent options, answers or explanations. Anything uncertain is flagged, not guessed.
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const input = argv[0];
const outPath = argv[1];
if (!input || !outPath) {
  console.error('usage: node parse-questions.mjs <textdir-or-txt> <out.jsonl>');
  process.exit(2);
}

function walkTxt(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name.startsWith('_')) continue; // scratch/test outputs
      out.push(...walkTxt(p));
    } else if (e.name.endsWith('.txt')) out.push(p);
  }
  return out;
}

// Answer-key documents are input for build-bank, never question sources.
const KEY_DOC = /-KEYS$|\banswer keys$|\bms$/i;

const files = (fs.statSync(input).isDirectory() ? walkTxt(input).sort() : [input]).filter(
  (f) => !KEY_DOC.test(path.basename(f, '.txt').trim())
);

const PAGE_MARK = /^===== PAGE (\d+) \[[^\]]*\] =====$/;

// OCR muddles only the number prefix; we never touch option or stem text.
const NUM_FIX = [
  [/^[Ss]\s*[.)]\s+/, '5. '],
  [/^[lI|]\s*[.)]\s+/, '1. '],
  [/^[Oo]\s*[.)]\s+/, '0. '],
];
const fixNumberPrefix = (line) => {
  for (const [re, rep] of NUM_FIX) if (re.test(line)) return line.replace(re, rep);
  return line;
};

// "Q1", "Q.2", "1.", "12)" all start a question.
const Q_START = /^\s*(?:Q\s*[.:]?\s*)?(\d{1,3})\s*[.):\]]\s*(?=\S)/;
const Q_QFORM = /^\s*Q\s*[.:]?\s*(\d{1,3})\b/;
// Leading junk (a scan rule or bracket) and a doubled letter ("BB. Golgi") are common
// OCR artefacts on option prefixes; the option itself is still unambiguous.
const OPT_CELL = /^[\s|\\[(]*([A-Da-d])\1?\s*[.):\],]\s*(.*)$/;
// Some papers print "A Plant cell" with no separator after the letter.
const OPT_LOOSE = /^([A-Da-d])\s+(\S.*)$/;
// Handwritten ticks and margin marks make OCR read an option line as
// "A A. Viral envelope" or "… is: @ “ = A. Brains Cells". When the strict form
// does not match, the first "<letter>." token still identifies the option.
const OPT_ANY = /\b([A-Da-d])\s*[.)\]]\s+(?=\S)/;
const ANS_NOTE = /^\s*(?:Ans|Answer)\s*[:.]\s*(.+)$/i;
const INLINE_ANS = /\b(?:Answer|Ans)\s*[:.]\s*\(?([A-D])\)?(?![A-Za-z0-9])/i;

function splitColumns(line) {
  return line.split(/\s{3,}/).map((s) => s.trim()).filter(Boolean);
}

// Some papers put all four options on one line separated by a single space
// ("A. Insulin  B. FSH  C. Oxytocin  D. Aldosterone"). Column splitting by whitespace
// misses those entirely: option A swallowed the rest of the line and B–D were lost.
const OPT_MARK = /(?:^|[\s|])([A-D])\s*[.)\]]\s+/g;
function splitOptionRuns(line) {
  const marks = [];
  OPT_MARK.lastIndex = 0;
  let m;
  while ((m = OPT_MARK.exec(line))) {
    const lead = m[0].length - m[0].replace(/^[\s|]+/, '').length;
    marks.push({ letter: m[1], start: m.index + lead });
  }
  if (marks.length < 2) return null;
  // Only a run that climbs A → B → C → D is an option list, not prose.
  for (let i = 1; i < marks.length; i++) {
    if (marks[i].letter.charCodeAt(0) <= marks[i - 1].letter.charCodeAt(0)) return null;
  }
  const cells = [];
  for (let i = 0; i < marks.length; i++) {
    const end = i + 1 < marks.length ? marks[i + 1].start : line.length;
    cells.push(line.slice(marks[i].start, end).trim());
  }
  return cells;
}

function parseOptions(lines) {
  const opts = {};
  const extra = [];
  let pending = null;
  for (const raw of lines) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line) continue;
    if (ANS_NOTE.test(raw)) continue;
    const cells = splitOptionRuns(raw) || splitColumns(raw);
    // A separator-less letter only counts as an option when this same line already
    // holds a strict option ("A Plant cell      C. Animal cell"), so a stem that
    // begins "A cell with..." is never mistaken for option A.
    const lineHasStrict = cells.some((c) => OPT_CELL.test(c));
    let matchedAny = false;
    for (const cell of cells) {
      const m = cell.match(OPT_CELL) || (lineHasStrict ? cell.match(OPT_LOOSE) : null);
      if (!m) continue;
      const letter = m[1].toUpperCase();
      const text = m[2].replace(/\s*[|:]+\s*$/, '').replace(/[,\s]+$/, (s) => (s.includes(',') ? ',' : '')).trim();
      matchedAny = true;
      if (text) {
        if (!(letter in opts)) opts[letter] = text;
        else if (!opts[letter]) opts[letter] = text;
        pending = null;
      } else {
        pending = letter;
      }
    }
    if (matchedAny) continue;
    const am = line.match(OPT_ANY);
    if (am) {
      const letter = am[1].toUpperCase();
      const before = line.slice(0, am.index).trim();
      const text = line.slice(am.index + am[0].length).trim();
      if (before) extra.push(before);
      if (text) {
        if (!(letter in opts)) opts[letter] = text;
        else if (!opts[letter]) opts[letter] = text;
        pending = null;
      } else {
        pending = letter;
      }
      continue;
    }
    if (pending) {
      opts[pending] = line;
      pending = null;
    } else {
      const keys = Object.keys(opts);
      if (keys.length) opts[keys[keys.length - 1]] += ' ' + line;
      else extra.push(line);
    }
  }
  return { opts, extra };
}

// ---------- answer key ----------
// Printed as a multi-column table: "| 1 | B | [46 | C | [92 | D | ...". OCR corrupts the
// separators and some letters, so we accept a letter only when it is unambiguous.
function parseKeyText(keyText) {
  const map = new Map();
  const conflicts = [];
  const tokens = keyText
    .split(/[\n|]+/)
    .flatMap((c) => c.split(/\s+/))
    .map((t) => t.replace(/^[^0-9A-Za-z]+|[^0-9A-Za-z]+$/g, ''))
    .filter(Boolean);
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (!/^\d{1,3}$/.test(t)) {
      i++;
      continue;
    }
    const n = Number(t);
    if (n < 1 || n > 300) {
      i++;
      continue;
    }
    let letter = null;
    let look = i + 1;
    let guard = 0;
    while (look < tokens.length && guard < 3) {
      const w = tokens[look];
      if (/^\d{1,3}$/.test(w)) break; // next pair already
      let m = w.match(/^([A-Da-d])$/);
      if (m) letter = m[1].toUpperCase();
      else if ((m = w.match(/^([A-Da-d])\1+$/))) letter = m[1].toUpperCase();
      else if ((m = w.match(/^([A-Da-d])[_\-.]$/))) letter = m[1].toUpperCase();
      if (letter) break;
      look++;
      guard++;
    }
    if (letter) {
      if (map.has(n) && map.get(n) !== letter) {
        // Two different letters for the same number: trust neither.
        conflicts.push(n);
        map.delete(n);
      } else if (!map.has(n)) map.set(n, letter);
    }
    i = letter ? look + 1 : i + 1;
  }
  return { map, conflicts };
}

function splitDoc(raw) {
  const lines = raw.split(/\r?\n/);
  const pages = new Map();
  let page = 0;
  for (const line of lines) {
    const pm = line.match(PAGE_MARK);
    if (pm) {
      page = Number(pm[1]);
      if (!pages.has(page)) pages.set(page, []);
      continue;
    }
    if (!pages.has(page)) pages.set(page, []);
    pages.get(page).push(line);
  }
  return pages;
}

function parseFile(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const source = path.basename(file).replace(/\.txt$/, '');
  const pages = splitDoc(raw);
  const pageNums = [...pages.keys()].sort((a, b) => a - b);

  // The answer key marks the end of the question section; everything after is key material.
  let keyStart = null;
  for (const p of pageNums) {
    const t = pages.get(p).join('\n');
    if (/ANSWER\s*KEY|ANS\s*KEY/i.test(t)) {
      keyStart = p;
      break;
    }
  }
  const questionPages = pageNums.filter((p) => keyStart === null || p < keyStart);
  const keyText = pageNums.filter((p) => keyStart !== null && p >= keyStart).map((p) => pages.get(p).join('\n')).join('\n');
  const { map: answers, conflicts } = parseKeyText(keyText);

  const rows = [];
  let cur = null;
  let lastNo = 0;

  const flush = () => {
    if (!cur) return;
    const { opts, extra } = parseOptions(cur.body);
    let stem = (cur.stem.join(' ') + (extra.length ? ' ' + extra.join(' ') : '')).replace(/\s+/g, ' ').trim();
    const flags = [];
    if (!stem || stem.length < 10) flags.push('empty_stem');
    const present = ['A', 'B', 'C', 'D'].filter((L) => opts[L]);
    if (present.length === 0) flags.push('no_options');
    for (const L of ['A', 'B', 'C', 'D']) if (!opts[L]) flags.push('missing_' + L);
    if (present.length === 4 && new Set(present.map((L) => opts[L])).size < 4) flags.push('duplicate_option_text');
    // Some papers print the key inline ("Answer: C") instead of on a key page.
    // Only a single unambiguous letter is taken; anything else stays a note.
    const noteLetter = (() => {
      const m = (cur.ansNote || '').match(/^[([]?([A-D])[)\].]?\b/);
      return m ? m[1] : null;
    })();
    const keyFromPage = answers.get(cur.no) ?? null;
    const answer = keyFromPage ?? noteLetter;
    const row = {
      id: `${source}#${cur.no}`,
      source_file: cur.file,
      source_page: cur.page,
      section: cur.section,
      q_no: cur.no,
      stem,
      options: { A: opts.A ?? null, B: opts.B ?? null, C: opts.C ?? null, D: opts.D ?? null },
      answer,
      answer_source: keyFromPage
        ? `printed_key_page_${keyStart}`
        : noteLetter
          ? 'printed_inline_answer'
          : null,
      printed_note: cur.ansNote || null,
      explanation: null,
      flags,
    };
    rows.push(row);
    cur = null;
  };

  const headings = [];
  for (const p of questionPages) {
    const pageLines = pages.get(p);
    for (const rawLine of pageLines) {
      const line = fixNumberPrefix(rawLine);
      const mq = line.match(Q_QFORM);
      const m = mq || line.match(Q_START);
      if (m) {
        const no = Number(m[1]);
        const plausible = mq ? true : cur === null || no === lastNo + 1 || no === cur.no || (no > lastNo && no <= lastNo + 3);
        if (cur && no === cur.no) {
          cur.body.push(line);
          continue;
        }
        if (plausible && (cur === null || no > lastNo - 1)) {
          flush();
          const asked = line.slice(m[0].length).trim();
          let section = null;
          for (let k = headings.length - 1; k >= 0; k--) {
            const s = headings[k].trim();
            if (s && /^[A-Z][A-Z &,\-/]{3,40}$/.test(s) && !/^\d/.test(s)) {
              section = s;
              break;
            }
          }
          cur = { no, page: p, file: source, stem: [asked], body: [], section, ansNote: null };
          lastNo = no;
          continue;
        }
      }
      if (cur) {
        const an = rawLine.match(ANS_NOTE);
        if (an) {
          cur.ansNote = an[1].trim();
          continue;
        }
        // Papers that print "…bond? Answer: C" at the end of a line.
        let bodyLine = rawLine;
        const ia = bodyLine.match(INLINE_ANS);
        if (ia) {
          if (!cur.ansNote) cur.ansNote = ia[1].toUpperCase();
          bodyLine = bodyLine.replace(INLINE_ANS, ' ').trimEnd();
        }
        cur.body.push(bodyLine);
      } else if (rawLine.trim()) {
        headings.push(rawLine);
        if (headings.length > 30) headings.shift();
      }
    }
    flush();
  }

  return { rows, keyStart, answerCount: answers.size, conflicts };
}

const all = [];
const perFile = [];
for (const f of files) {
  const { rows, keyStart, answerCount, conflicts } = parseFile(f);
  all.push(...rows);
  perFile.push({
    file: path.basename(f),
    questions: rows.length,
    answered: rows.filter((r) => r.answer).length,
    key_page: keyStart,
    key_entries: answerCount,
    key_conflicts: conflicts.length,
  });
  console.log(
    `${path.basename(f).padEnd(45)} q=${String(rows.length).padStart(4)} ans=${String(rows.filter((r) => r.answer).length).padStart(4)} key[p${keyStart}] entries=${answerCount} conflicts=${conflicts.length}`
  );
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, all.map((r) => JSON.stringify(r)).join('\n') + '\n');
fs.writeFileSync(outPath.replace(/\.jsonl$/, '.report.json'), JSON.stringify({ perFile, totals: {
  questions: all.length,
  answered: all.filter((r) => r.answer).length,
  complete_options: all.filter((r) => !r.flags.some((f) => f.startsWith('missing_'))).length,
  flagged: all.filter((r) => r.flags.length).length,
} }, null, 2));
const t = {
  outPath,
  total: all.length,
  answered: all.filter((r) => r.answer).length,
  complete_options: all.filter((r) => !r.flags.some((f) => f.startsWith('missing_'))).length,
  flagged: all.filter((r) => r.flags.length).length,
};
console.log(JSON.stringify(t));
