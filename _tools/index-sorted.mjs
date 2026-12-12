// Write 05-sorted/INDEX.md from the tree as it is now.
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'D:/MED-BANK';
const ROOT = path.join(BASE, '05-sorted');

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
const rowsOf = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).length;

const md = ['# Sorted question bank', '', `Generated ${new Date().toISOString().slice(0, 10)}`, '',
  'Every folder holds JSONL files with one question per line. Source of truth stays `03-questions/BANK.jsonl` and the website `content/`.', ''];

let grand = 0;
for (const section of ['bank', 'med-website', 'notes', '_quarantine']) {
  const dir = path.join(ROOT, section);
  const files = walk(dir);
  const rows = files.reduce((a, f) => a + rowsOf(f), 0);
  grand += section === 'notes' || section === '_quarantine' ? 0 : rows;
  md.push(`## ${section}/ — ${rows} rows in ${files.length} files`, '');
  const byGroup = new Map();
  for (const f of files) {
    const rel = path.relative(dir, f).replace(/\\/g, '/');
    const parts = rel.split('/');
    const group = parts.length > 1 ? parts[0] + '/' : '(root)';
    if (!byGroup.has(group)) byGroup.set(group, []);
    byGroup.get(group).push({ name: parts[parts.length - 1].replace('.jsonl', ''), rows: rowsOf(f) });
  }
  for (const [group, list] of [...byGroup.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const total = list.reduce((a, x) => a + x.rows, 0);
    md.push(`- **${group}** — ${total} rows in ${list.length} file${list.length === 1 ? '' : 's'}`);
    const shown = list.sort((a, b) => b.rows - a.rows).slice(0, 12);
    md.push('  ' + shown.map((x) => `${x.name} (${x.rows})`).join(', ') + (list.length > shown.length ? `, +${list.length - shown.length} more` : ''));
  }
  md.push('');
}
md.push('## Totals', '', `- questions ready to use: ${grand} rows`, '');
fs.writeFileSync(path.join(ROOT, 'INDEX.md'), md.join('\n'));
console.log('INDEX.md written, questions:', grand);
