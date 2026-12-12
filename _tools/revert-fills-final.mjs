// Revert the re-OCR option fills that failed the attachment check, keeping only the
// fills verified by hand (matched by option text + letter, since the report keys by chapter id).
import fs from 'node:fs';

const BASE = 'D:/MED-BANK';
const BANK = BASE + '/03-questions/BANK.jsonl';
const REPORT = BASE + '/00-manifest/RECOVERY-VERIFY-ATTACHED.json';
const KEEP = BASE + '/00-manifest/fills-keep.json';
const LOG = BASE + '/00-manifest/RECOVERY-VERIFY-REVERTED.json';

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const report = JSON.parse(fs.readFileSync(REPORT, 'utf8')).results;
const keep = JSON.parse(fs.readFileSync(KEEP, 'utf8')).keep;
const keepKeys = new Set(keep.map((k) => k.letter + '|' + norm(k.text)));

const rows = fs.readFileSync(BANK, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const byId = new Map(rows.map((r) => [r.id, r]));

const reverted = [];
let missing = 0;
for (const f of report) {
  const key = f.letter + '|' + norm(f.text);
  if (keepKeys.has(key)) continue;
  const row = byId.get(f.id);
  if (!row) { missing++; continue; }
  const cur = row.options && row.options[f.letter];
  if (!cur) continue; // already empty
  if (norm(cur) !== norm(f.text)) { missing++; continue; } // slot changed since the report
  row.options[f.letter] = null;
  if (row.answer === f.letter) {
    row.answer = null;
    row.answer_source = null;
  }
  reverted.push({ id: f.id, letter: f.letter, text: f.text, verdict: f.verdict });
}

fs.writeFileSync(BANK, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');

const four = rows.filter((r) => ['A', 'B', 'C', 'D'].every((L) => r.options && r.options[L])).length;
const answered = rows.filter((r) => r.answer).length;
const summary = {
  reverted: reverted.length,
  kept: report.length - reverted.length,
  slot_changed_or_missing: missing,
  bank: { rows: rows.length, four_option: four, incomplete: rows.length - four, answered },
  rows: reverted,
};
fs.writeFileSync(LOG, JSON.stringify(summary, null, 1));
console.log('reverted:', reverted.length, 'kept:', summary.kept, 'skipped:', missing);
console.log('bank:', JSON.stringify(summary.bank));
