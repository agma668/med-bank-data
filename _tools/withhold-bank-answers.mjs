// Withhold answers in BANK.jsonl whose option text is empty: the answer cannot be shown,
// so it must not be presented as if it were known. Reversible (answer_withheld_letter).
import fs from 'node:fs';

const BASE = 'D:/MED-BANK';
const BANK = BASE + '/03-questions/BANK.jsonl';
const LETTERS = ['A', 'B', 'C', 'D'];

const rows = fs.readFileSync(BANK, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const withheld = [];
for (const r of rows) {
  if (!r.answer) continue;
  if (String((r.options || {})[r.answer] || '').trim()) continue;
  withheld.push({ id: r.id, letter: r.answer, stem: String(r.stem || '').slice(0, 60) });
  r.answer_withheld = r.answer;
  r.answer_withheld_reason = 'option_text_missing';
  r.answer = null;
  r.answer_source = null;
  r.flags = Array.isArray(r.flags) ? r.flags : [];
  if (!r.flags.includes('answer_option_missing')) r.flags.push('answer_option_missing');
}
fs.writeFileSync(BANK, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');

const four = rows.filter((r) => LETTERS.every((L) => r.options && r.options[L])).length;
const answered = rows.filter((r) => r.answer).length;
fs.writeFileSync(BASE + '/00-manifest/BANK-ANSWERS-WITHHELD.json', JSON.stringify({
  withheld: withheld.length,
  bank: { rows: rows.length, four_option: four, incomplete: rows.length - four, answered },
  rows: withheld,
}, null, 1));
console.log('withheld:', withheld.length, '| bank:', JSON.stringify({ rows: rows.length, four_option: four, incomplete: rows.length - four, answered }));
