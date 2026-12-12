# MED-BANK — MDCAT question extraction (USB)

Everything here was extracted from Miss Khushbakht's Google Drive folders plus the PYQ question
library, on 2026-12-04/05. No question, option, answer or explanation was invented: every row
points back to the exact source PDF and page it came from.

## Folder map

| Folder | Contents |
|---|---|
| `00-manifest/` | Crawl + run logs, folder → local path provenance, `QC.md`, `ANSWER-AUDIT.md` |
| `01-pdfs/` | Original PDFs, byte-for-byte as downloaded (never modified) |
| `01-pdfs/uhs-past-papers/` | UHS MDCAT 2008–2024 + year-wise compilation, each with the printed key |
| `01-pdfs/kips-freshers/` | KIPS CTS (A+) Regular Session: Physics/Chemistry/Biology/English/LR units, swifts, combined tests |
| `01-pdfs/kips-repeaters/` | KIPS Early Prep (Repeaters) complete sets, SOS tests, LR units |
| `01-pdfs/pyqs/` | Chapter-wise PYQs + separate answer keys (digital text, no OCR loss) |
| `01-pdfs/shortlistings/` | One-page shortlistings / notes (few or no MCQs — kept for the notes phase) |
| `01-pdfs/wave2/kips-nums-flps/` | KIPS NUMS FLP #1–#5 academic papers (with key) + teacher copies |
| `01-pdfs/wave2/kips-reconduct/` | KIPS Reconduct Session 2024 Biology Units 01–10 |
| `01-pdfs/wave2/kips-sr/` | KIPS S.R units: Chemistry U1–U2, Physics U1–U2, LR U1, English U1 |
| `01-pdfs/wave2/step-flps/` | STEP Super Batch 2025 FLP #1–#2 (marked) |
| `01-pdfs/wave2/nums-solved/` | NUMS MDCAT solved papers (Dogars Brothers) |
| `01-pdfs/wave3/` | ETEA 2023/2024 (+ reconducted), SZABMU reconducted 2024, National MDCAT 2020 (PLS), AKU solved papers (PLS 1–2) |
| `01-pdfs/reocr/` | Originals re-fetched from Drive for the rejected OCR-library files (HEC papers, KIPS Biology units), used at 600 DPI |
| `02-text/` | Raw extracted text per PDF, page-marked (`===== PAGE n =====`) + `.meta.json` |
| `03-questions/` | `BANK.jsonl` (unique MCQs), `by-source/`, `INDEX.md`, `STATS.json`, `REVIEW.jsonl` |
| `04-review/` | Rows needing a human look (missing options or OCR noise) |
| `05-sorted/` | Consolidated sorted store: `bank/` (subject → chapter/source) + `med-website/` (exam → subject → chapter); see `05-sorted/INDEX.md` |
| `05-other-extracts/` | Earlier OCR text libraries (KIPS, AKU/HEC, study material) copied from the laptop and merged into the bank — see its own `README.md` |
| `_tools/` | Portable extractor, parser and builder (Node + Tesseract WASM, no admin install) |

Deliberately **not** downloaded (no MCQs to mine, or theory books per the scope decision):
KIPS 2025 4th-edition practice books, AIMS Physics/Chemistry skill books, the MedQuack
Practice Course 2026 video lectures, Mentr master books and the PTB board books.

## Row format (`03-questions/BANK.jsonl`)

```json
{"id":"UHS-2008-pastpaper-with-key#12","source_file":"UHS-2008-pastpaper-with-key",
 "source_page":2,"section":"BIOLOGY","q_no":12,"stem":"...",
 "options":{"A":"...","B":"...","C":"...","D":"..."},
 "answer":"B","answer_source":"printed_key_page_17","printed_note":null,
 "explanation":null,"flags":[],"duplicate_of":null}
```

- `answer` comes from a printed key only: either a key page inside the same PDF, or a separate
  `…KEYS` / `…Answer Keys` / `…ms` file matched by name. If OCR could not read a letter clearly,
  the value stays `null` rather than being guessed.
- `explanation` is `null` throughout: none of these sources print explanations.
- `flags` may contain `incomplete_options`, `ocr_noise`, `no_printed_answer`.
- `duplicate_of` marks a row that repeats an earlier one (same stem and options) across sources
  such as the year-wise compilation or the complete-set reprints.

## Re-running

```bash
cd _tools
node extract.mjs <input.pdf> <outdir> [--pages 1-20] [--dpi 400] [--psm 6] [--whitelist "…"]
bash run-queue.sh                      # resumable: skips PDFs that already have text
node parse-questions.mjs <textdir> <out.jsonl>
node build-bank.mjs <out.jsonl> <03-questions> <textdir>
node prep-other.mjs                    # normalise 05-other-extracts into 02-text/_other
node merge-other.mjs ../03-questions/OTHER.jsonl   # merge earlier OCR libraries (backs up BANK)
node merge-pdf.mjs <parsed.jsonl> <batch> [--min-ratio 0.5]   # append a PDF batch (backs up BANK)
bash wave3-extract.sh                  # OCR the wave3 papers (400 DPI, column split)
bash reocr-extract.sh                  # re-OCR the Drive re-fetch set (600 DPI)
node make-manifest.mjs                 # refresh 00-manifest/MANIFEST.md and 03-questions/INDEX.md
node qc.mjs                            # integrity audit -> 00-manifest/QC.md
node repair-bank.mjs [--dry]           # withhold unbacked answers, normalise sections
node pick-best.mjs                     # after a re-OCR wave: keep the pass with more option lines
```

`_tools` has its own `package.json` and `node_modules`; it needs no system installs.

## Current status (2026-12-12)

| Measure | Value |
|---|---|
| Source PDFs on the USB, byte-verified against Drive | 156 |
| Sources with questions in the bank | 165 (137 PDFs + 28 OCR-library texts) |
| Unique questions (`BANK.jsonl`) | 14,428 |
| Questions with all four options | 11,985 |
| Questions with a printed answer | 4,422 (30.6%) |
| Answers withheld because no readable key backs them (see `00-manifest/ANSWER-AUDIT.md`) | 813 |
| Rows kept for review (`04-review/REVIEW.jsonl`) | 2,619 |
| Duplicate ids / unknown sources / bad answer letters | 0 / 0 / 0 |

### MDCAT papers from Drive (2026-12-06)

ETEA, SZABMU, National 2020 and the AKU PakLearningSpot solved papers were pulled into
`01-pdfs/wave3/` and OCR'd at 400 DPI with automatic two-column splitting (the extractor finds
the vertical gutter the text never crosses and reads each column separately, so a two-column
page no longer produces questions spliced across the gutter):

- **+290 questions**, 197 of them with a printed answer, from **ETEA MDCAT 2024** (198 Q, full key on
  page 11), **ETEA reconducted 2023** (94 Q, key on page 16) and **SZABMU reconducted 2024**.
- Rejected by the quality gate: both AKU PakLearningSpot books (answer text sits in a separate
  solution block, only ~30% of questions parse to four options), **ETEA MDCAT 2023** (written over
  by hand throughout, no key page in the file) and **National MDCAT 2020** (the file is almost all
  key table).

### Re-OCR of the rejected library files (2026-12-06)

The 89 files the earlier merge rejected were matched back to their originals. Drive holds **8 KIPS
Biology unit papers** (CTS A+ session) and the **HEC paper set**; it holds no chapter-wise question
bank and no Biology Early-Prep unit PDFs, so those rejections have no obtainable source. The
originals were re-OCRed at **600 DPI** with column splitting:

- **+143 questions** net, bank 14,285 → 14,428. Eleven rows whose option text had picked up the
  next question (`Q.12 …`) were removed, and `merge-pdf.mjs` now rejects that pattern outright.
- Best recovery: KIPS Unit#1 (13 of 16 with four options, against 12 of 56 from the old text),
  Unit#9 (18 of 27) and Unit#8 (10 of 15).
- Two files stay rejected as non-question material: the HEC antonyms list and the HEC guidance
  document — they are word lists and prose, not MCQs.
- The remaining ~60 rejections are unreadable *inside* their sources, not because of DPI: those
  scans print option letters that OCR reads as digits (`3 Carbohydrates`, `13. The fact that ice
  floats`), so a quarter of their options cannot be identified without guessing, which this bank
  does not do.
- `merge-pdf.mjs --min-ratio 0.2` was used for this batch only: the default 0.5 floor exists to keep
  damaged OCR out, and a verified 600-DPI scan of a known paper may pass a lower one. Rows missing
  options stay flagged `incomplete_options`.

### Targeted re-OCR of incomplete options (2026-12-07)

The 2,451 rows still missing option text were mapped to their source PDF pages and only those
pages were re-rendered at 300 DPI with Otsu binarisation and re-OCR'd (`_tools/reocr-incomplete.mjs`,
resumable via `_tools/reocr-progress.json`). Recovered option text was merged **only into empty
slots** — no existing option and no answer was ever overwritten.

- 71 rows gained clean option text (e.g. UHS-2022/2023 and EP papers: `Progesterone`, `Nucleic acid`,
  `Repolarization`, `Cyanobacteria`, `Ester linkage`). Four-option rows 11,977 → 12,023.
- The raw merge filled more slots, but OCR on the remaining low-resolution scans produced garbled or
  bleeding text (`BENNO`, `Solute potentia`, `Globes DEAD`). Those fills were reverted through
  `_tools/clean-options.mjs` → `strict-clean.mjs` → `vocab-clean.mjs` → `revert-manual.mjs`, which
  require ASCII text, real dictionary words, no swallowed next-option markers and no bleed.
- Blanket re-OCR cannot finish the rest: the incomplete-option rows come from scans where OCR
  confidence is 53–89 and option letters/formulas are frequently misread, so the remaining rows stay
  flagged `incomplete_options` rather than carry invented text.
- **2026-12-12 — fills re-checked against the page.** Every fill the re-OCR pass added was OCR'd again
  at 300 DPI, PSM 3, and the fill had to sit inside its own question block (the 420 characters after
  its `q <n>` marker). 13 fills passed and stayed (`Chalcogens`, `Lateral meristem`, `Tautomers`,
  `m/e value`, …). 103 did not: they matched a neighbouring question on the same page. Those slots
  were emptied again. Four-option rows 12,088 → 11,985. Report: `00-manifest/RECOVERY-VERIFY-ATTACHED.json`,
  keep list `00-manifest/fills-keep.json`.

### Sorted tree check and dedupe (2026-12-12)

`05-sorted/` was audited row by row and cleaned (`_tools/audit-sorted.mjs`,
`_tools/fix-sorted.mjs`, `_tools/dedupe-sorted.mjs`; rules live in `_tools/question-rules.mjs`).

- Four study-note files (446 rows) moved from `bank/Other/` to `05-sorted/notes/`.
- Five misfiled files moved to their subject: the three Physics sets to `Physics/`, HEC Synonyms and
  HEC Sentence Completion to `English/`. `SET1-bio-chem` was split: 111 tagged BIOLOGY rows to
  `Biology/`, 229 untagged rows to `_unsorted/`.
- 531 rows set aside in `05-sorted/_quarantine/` with a reason field: one option only, unreadable
  stem, symbol-only options, or no options at all. 4,513 repeats moved to `05-sorted/_duplicates/`,
  each with `duplicate_of`. Quarantine and duplicate rows are kept, not deleted.
- 76 answers in the sorted copy, and 106 in the bank, were withheld because the option they point at
  has no text. Bank answered 4,528 → 4,422.
- Result: 26,264 live questions (10,417 from the bank, 15,847 from the website), 23,741 with all four
  options. Checks that return zero now: misplaced rows, duplicate stems, junk stems, one-option rows,
  duplicate options, answers on empty options. The 2,523 three-option rows stay as they are: the
  missing option is not on the scan, and filling it would be invented text.
- Every row is accounted for: 26,264 live + 446 notes + 531 quarantine + 4,513 duplicates = 31,754.

### Added from the earlier OCR libraries (2026-12-06)

The three text libraries built on the laptop before this USB existed (`KIPS OCR`, `MCQ OCR`,
`Study OCR`) were copied into `05-other-extracts/` and merged with `_tools/merge-other.mjs`:

- **1,306 new questions** (1,301 exact and 28 near duplicates skipped, because the KIPS unit tests
  here repeat the papers already mined from PDFs). 454 of the new rows carry a printed answer.
- **87 files rejected** and **431 rows dropped** as column-merge debris — pages whose OCR read
  across the two-column gutter, so the text holds fragments of several questions at once.
  Per-file verdicts: `03-questions/OTHER-REPORT.json`.
- New rows use ids like `OTHER-<file>#<n>` and `source_file: "OTHER:<file>"`; they have no PDF on
  the USB, so a row's provenance is the text file in `05-other-extracts/`, not a page scan.

Every PDF has a text file and `.meta.json` in `02-text/`. OCR pages are rendered at 400 DPI.
The 49 files first done at 300 DPI were re-OCR'd at 400 DPI; `pick-best.mjs` then kept, per file,
whichever pass detected more option lines (21 kept 400 DPI, 28 reverted to the 300 DPI text).
`02-text/_bak300/` holds the pre-redo text for those files.

### Answer provenance repair (2026-12-06)

A letter-spread check (A 31% / B 26% / C 25% / D 20%) exposed two answer defects, both in
provenance rather than OCR — full write-up in `00-manifest/ANSWER-AUDIT.md`:

- **404 answers were invented by name matching.** `/-keys?$/` matched papers named
  `…-with-key`, so the paper's own text was parsed as a key table and letters were scraped from the
  option lists. `build-bank.mjs` no longer treats such a paper as a separate key document.
- **409 answers sat on ambiguous question numbers.** 47 sources repeat question numbers, so a key
  letter applied by number lands on two different questions. Answers printed beside their own
  question were kept.
- 707 answers withheld in total (106 rows hit both rules); the letter is preserved in
  `answer_withheld` with its reason, so nothing is lost and the decision is reversible.
- The `section` field was carrying page furniture (`WHATSAPP CHANNEL`, `MULTAN CAMPUS`) and OCR
  debris; it now holds 16 real subjects, and anything unrecognisable is `null` rather than a fake
  topic (1,423 relabelled, 1,813 cleared).

Known limits, not defects: KIPS unit PDFs and most FLP files print no answer key, so their answers
stay `null` (9,900 rows still have no answer at all, 707 of them withheld above); UHS key pages are
low-resolution scans (~32%
recoverable); 106 answered rows point at a letter whose option text the OCR could not read (flagged
in the bank).
