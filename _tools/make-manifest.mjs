// Write 00-manifest/MANIFEST.md: every source PDF with size, page count, and OCR status.
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'D:/MED-BANK';
const PDF = path.join(BASE, '01-pdfs');
const TEXT = path.join(BASE, '02-text');
const OUT = path.join(BASE, '00-manifest', 'MANIFEST.md');

function walk(dir, ext) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p, ext));
    else if (e.name.toLowerCase().endsWith(ext)) out.push(p);
  }
  return out;
}

const rows = [];
let missing = 0;
for (const pdf of walk(PDF, '.pdf').sort()) {
  const rel = path.relative(PDF, pdf).replace(/\\/g, '/');
  const base = path.basename(pdf, '.pdf');
  const dir = path.dirname(rel);
  const txt = path.join(TEXT, dir, base + '.txt');
  const metaFile = path.join(TEXT, dir, base + '.meta.json');
  const size = fs.statSync(pdf).size / 1048576;
  let pages = '';
  let method = '';
  if (fs.existsSync(metaFile)) {
    const m = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    pages = m.total_pages;
    method = m.ocr_pages ? `OCR ${m.dpi}dpi (${m.ocr_pages}p)` : 'text layer';
  } else {
    missing++;
    method = 'PENDING';
  }
  rows.push({ rel, size: size.toFixed(1), pages, method, hasText: fs.existsSync(txt) });
}

const md = ['# Source manifest', '', `Generated ${new Date().toISOString()}`, ''];
md.push('| # | Source PDF | MB | Pages | Extraction |');
md.push('|---|---|---|---|---|');
rows.forEach((r, i) => md.push(`| ${i + 1} | \`${r.rel}\` | ${r.size} | ${r.pages} | ${r.method} |`));
md.push('', `**Total files:** ${rows.length} — extracted: ${rows.length - missing}, pending: ${missing}`);
md.push('');
md.push('## Google Drive origins');
md.push('');
md.push('| Drive folder | Local path |');
md.push('|---|---|');
md.push('| Root `1D-qE87wJ6o3J_Xa0ARYl4O_U3etgFGGN` | all of `01-pdfs/` below |');
md.push('| Repeaters Session/Early Prep `1D6g8VLQ9FHGuDERWztVhnSVG7WnfDIA2` | `01-pdfs/kips-repeaters/` |');
md.push('| Freshers Session/Regular `1D4GgYOQjK61YbqJ0utx53yHgHFbShJ8x` | `01-pdfs/kips-freshers/` |');
md.push('| UHS past papers `1k6mze7my3FN8sWHUDVXDIFUUg3o54lN-` | `01-pdfs/uhs-past-papers/` |');
md.push('| Shortlistings `1zzXh7o4K2tkpWxMmouDevr0JU_d4VVVo` | `01-pdfs/shortlistings/` |');
md.push('| PSets `1kNxuwsE7Xd5Ib3szVgZ_nRh5vQiapCET` (PYQs, PSets) | `01-pdfs/pyqs/` |');
md.push('| KIPS NUMS FLPs `1xNF9kVtH3xrWHjN-hAmiEmRwpxjdCkXb` (Students + Teachers Copy) | `01-pdfs/wave2/kips-nums-flps/` |');
md.push('| KIPS Reconduct 2024 `1Vgbsj4LPD8U38iDzZu_ZqS6qcf6lhF--` (Biology U01–U10) | `01-pdfs/wave2/kips-reconduct/` |');
md.push('| KIPS S.R units `1VnhCraOL5VuV45pkGYirsYHT7vdTk24O` + `1Vs6orH1twxJabFNMcD1mYo6HgrLhP3kc` + `1VzSPI05XLaMg292BsWUqXckVmNoOscQ6` + `1W4E-7aigKWr-3JqX6hSWEvxB-tv3gWc5` + `1W3WUtiF2iA48-qbQ2WAj3DF0aqovuUmP` | `01-pdfs/wave2/kips-sr/` |');
md.push('| STEP Super Batch 2025 `17P_VpQo5yMmPCEyIWlWF9cn1tvWhXI8N` (FLP #1–#2 marked) | `01-pdfs/wave2/step-flps/` |');
md.push('| NUMS solved papers `1vtoe5dRCddTOYEl412If3OfZrHZfKB4x` (Dogars Brothers) | `01-pdfs/wave2/nums-solved/` |');
md.push('');
md.push('Excluded on purpose (notes/books, no MCQs): ');
md.push('- Books `17CmHvaMASqPEEo0FjyrU87FrJIiGQQ89` (official board books)');
md.push('- Mentr `1lEsoPiw9PxoDp_refGacpituYTn1_c8G` (master books)');
md.push('- PREMED pack `1tXItEmip4rHGf-GAlrQ74acXuq-l9xzS` (handouts, formula sheets, mnemonics, vocab)');

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, md.join('\n'));
console.log(`manifest: ${rows.length} sources, ${missing} pending -> ${OUT}`);
