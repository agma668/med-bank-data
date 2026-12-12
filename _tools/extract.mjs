// Extract text from a PDF: native text layer when present, 400 DPI render + OCR when scanned.
// Usage: node extract.mjs <input.pdf> <outdir> [--pages 1-20] [--dpi 300] [--force-ocr]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createWorker } from 'tesseract.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STD_FONTS = path.join(HERE, 'node_modules', 'pdfjs-dist', 'standard_fonts') + path.sep;
const CACHE = path.join(HERE, 'tessdata');

const argv = process.argv.slice(2);
const input = argv[0];
const outdir = argv[1];
if (!input || !outdir) {
  console.error('usage: node extract.mjs <input.pdf> <outdir> [--pages 1-20] [--dpi 300] [--force-ocr]');
  process.exit(2);
}
const flag = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i === -1 ? dflt : argv[i + 1];
};
const has = (name) => argv.includes('--' + name);
const dpi = Number(flag('dpi', 400));
const psm = flag('psm', null);
const whitelist = flag('whitelist', null);
const forceOcr = has('force-ocr');
const splitCols = has('split-columns');
const pageRange = flag('pages', null);

const MIN_TEXT_CHARS = 120; // below this a page is treated as a scan

// Two-column papers break OCR when it reads straight across the gutter: the "stem"
// then holds fragments of several questions. Find the vertical white band that the
// text never crosses and OCR each side separately, in reading order.
function findGutter(canvas) {
  const w = canvas.width;
  const h = canvas.height;
  const { data } = canvas.getContext('2d').getImageData(0, 0, w, h);
  const runs = new Int32Array(w);
  const prev = new Int32Array(w).fill(-999);
  for (let y = 0; y < h; y++) {
    const off = y * w * 4;
    for (let x = 0; x < w; x++) {
      const i = off + x * 4;
      const lum = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
      if (lum < 160) {
        if (y - prev[x] > 6) runs[x]++; // a new vertical segment
        prev[x] = y;
      }
    }
  }
  // Body text crosses dozens of lines, so a text column holds many short vertical
  // segments. A pen stroke, staple, table rule or page border is one long segment,
  // so it is not text and cannot hide the gutter.
  const isText = (x) => runs[x] >= 5;
  const lo = Math.floor(w * 0.28);
  const hi = Math.ceil(w * 0.72);
  let best = null;
  let start = -1;
  for (let x = lo; x <= hi; x++) {
    const clear = !isText(x);
    if (clear && start < 0) start = x;
    if ((!clear || x === hi) && start >= 0) {
      const end = clear ? x : x - 1;
      const width = end - start + 1;
      if (width >= w * 0.008 && (!best || width > best.width)) best = { start, end, width };
      start = -1;
    }
  }
  if (!best) return null;
  const textShare = (a, b) => {
    if (b <= a) return 0;
    let n = 0;
    for (let x = a; x < b; x++) if (isText(x)) n++;
    return n / (b - a);
  };
  if (textShare(Math.floor(w * 0.05), best.start) < 0.2) return null;
  if (textShare(best.end + 1, Math.floor(w * 0.98)) < 0.2) return null;
  return { start: best.start, end: best.end };
}

function parseRange(spec, total) {
  if (!spec) return [1, total];
  const [a, b] = spec.split('-').map(Number);
  return [Math.max(1, a || 1), Math.min(total, b || a || total)];
}

async function main() {
  fs.mkdirSync(outdir, { recursive: true });
  const base = path.basename(input).replace(/\.pdf$/i, '');
  const data = new Uint8Array(fs.readFileSync(input));
  const doc = await pdfjs.getDocument({
    data,
    standardFontDataUrl: STD_FONTS,
    useSystemFonts: false,
    isEvalSupported: false,
  }).promise;

  const [first, last] = parseRange(pageRange, doc.numPages);
  let worker = null;
  const pages = [];

  for (let n = first; n <= last; n++) {
    const page = await doc.getPage(n);
    let text = '';
    try {
      const tc = await page.getTextContent();
      // Rebuild lines from item positions so option rows stay on one line.
      let lastY = null;
      const parts = [];
      for (const it of tc.items) {
        if (!('str' in it)) continue;
        const y = it.transform[5];
        if (lastY !== null && Math.abs(y - lastY) > 3) parts.push('\n');
        else if (parts.length && !parts[parts.length - 1].endsWith(' ')) parts.push(' ');
        parts.push(it.str);
        lastY = y;
      }
      text = parts.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    } catch {
      text = '';
    }

    let method = 'text';
    let note = '';
    let pageColumns = 1;
    if (forceOcr || text.length < MIN_TEXT_CHARS) {
      method = 'ocr';
      if (!worker) {
        worker = await createWorker('eng', 1, {
          cachePath: CACHE,
          logger: (m) => {
            if (m.status === 'recognizing text') return;
            if (m.status && m.progress === 1) process.stderr.write(`[tess] ${m.status}\n`);
          },
        });
        await worker.setParameters({
          preserve_interword_spaces: '1',
          ...(psm ? { tessedit_pageseg_mode: psm } : {}),
          ...(whitelist ? { tessedit_char_whitelist: whitelist } : {}),
        });
      }
      const viewport = page.getViewport({ scale: dpi / 72 });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      let ocrText = '';
      let confidence = 0;
      const gutter = splitCols ? findGutter(canvas) : null;
      if (gutter) {
        // Left column first, then right: the order the paper is read in.
        pageColumns = 2;
        await worker.setParameters({ tessedit_pageseg_mode: '6' });
        const halves = [[0, gutter.start], [gutter.end + 1, canvas.width]];
        const texts = [];
        for (const [x0, x1] of halves) {
          const cw = x1 - x0;
          const half = createCanvas(cw, canvas.height);
          const hx = half.getContext('2d');
          hx.fillStyle = '#ffffff';
          hx.fillRect(0, 0, cw, canvas.height);
          hx.drawImage(canvas, x0, 0, cw, canvas.height, 0, 0, cw, canvas.height);
          const hr = await worker.recognize(half.toBuffer('image/png'));
          texts.push((hr.data.text || '').trim());
          confidence += hr.data.confidence ?? 0;
          half.width = 0;
          half.height = 0;
        }
        ocrText = texts.filter(Boolean).join('\n');
        confidence /= halves.length;
        await worker.setParameters({ tessedit_pageseg_mode: psm || '3' });
      } else {
        const res = await worker.recognize(canvas.toBuffer('image/png'));
        ocrText = (res.data.text || '').trim();
        confidence = res.data.confidence ?? 0;
      }
      note = `ocr_conf=${Math.round(confidence)}`;
      if (ocrText.length > text.length) text = ocrText;
      else if (text.length) method = 'text+ocr';
      canvas.width = 0;
      canvas.height = 0;
    }

    if (pageColumns > 1 && method === 'ocr') method = 'ocr-2col';
    pages.push({ page: n, method, note, chars: text.length, columns: pageColumns });
    process.stderr.write(`  p${n}/${last} ${method} ${text.length}ch\n`);
    fs.appendFileSync(path.join(outdir, base + '.txt.part'), `\n\n===== PAGE ${n} [${method}] =====\n${text}`);
  }

  if (worker) await worker.terminate();
  const partial = path.join(outdir, base + '.txt.part');
  const finalTxt = path.join(outdir, base + '.txt');
  const body = fs.existsSync(partial) ? fs.readFileSync(partial, 'utf8') : '';
  fs.writeFileSync(finalTxt, `# source: ${input}\n# pages: ${first}-${last} of ${doc.numPages}\n` + body);
  if (fs.existsSync(partial)) fs.unlinkSync(partial);

  const ocrPages = pages.filter((p) => p.method !== 'text').length;
  const meta = {
    source: input,
    base,
    total_pages: doc.numPages,
    extracted_pages: pages.length,
    ocr_pages: ocrPages,
    total_chars: pages.reduce((a, p) => a + p.chars, 0),
    dpi,
    split_columns: splitCols,
    pages,
    generated_at: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(outdir, base + '.meta.json'), JSON.stringify(meta, null, 2));
  await doc.destroy();
  console.log(JSON.stringify({ base, pages: pages.length, ocr_pages: ocrPages, chars: meta.total_chars }));
}

main().catch((e) => {
  console.error('FAIL', input, e && e.message ? e.message : e);
  process.exit(1);
});
