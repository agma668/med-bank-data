# Earlier OCR libraries

Three text libraries that were built on this laptop before the USB bank existed, copied here
byte-for-byte on 2026-12-06 so the whole extraction history lives in one place.

| Folder | Files | What it holds |
|---|---|---|
| `KIPS-OCR/` | 33 | KIPS Biology unit tests (Fresher CTS, Regular, Early Prep repeaters) + the 2025 complete set, page-marked OCR text |
| `MCQ-OCR/` | 94 | AKU past papers, AKU practice material, HEC USAT papers/samples, KIPS chapterwise, Math and Reasoning, HEC English/Verbal drills |
| `Study-OCR/` | 65 | Study material: AKU files, HEC English notes, curriculum text, master notes, interview guide |

Counts include each library's `00 - Index.txt` (skipped by the parser) and are the `.txt` files only.

`SOURCES.json` maps every text file back to the exact path it was copied from on `C:`.

These are **text transcriptions, not PDFs** — the originals stayed on the laptop. Rows taken from
them are therefore marked `source_file: "OTHER:<name>"` and carry no PDF page on the USB.

## What was merged into the bank

Normalised into page-marked text in `02-text/_other/` (`_tools/prep-other.mjs`), parsed with the
same parser as every other source, then merged with `_tools/merge-other.mjs`:

- **1,306 rows added** to `03-questions/BANK.jsonl` (12,689 → 13,995), of which 454 carry a
  printed answer and 1,014 have all four options.
- **1,301 exact + 28 near duplicates skipped** — the KIPS unit tests here are the same papers the
  bank already holds from the PDFs, so they collapse instead of doubling.
- **431 rows dropped as column-merge debris**: two-column papers read across the gutter produce a
  "stem" containing fragments of several questions. Those are unrecoverable, so they were removed
  rather than guessed at.
- **87 files rejected outright** for the same reason at file level (mostly the scanned HEC/USAT
  papers and the Anees Hussain books, whose OCR is too damaged to yield four readable options).
  The full per-file verdict is in `03-questions/OTHER-REPORT.json`.

Scanner watermarks (`CamScanner`, `Scanned with…`) were stripped from the new rows only; the
wording of every stem and option is otherwise untouched.

## Re-running

```bash
cd _tools
node prep-other.mjs                                        # 05-other-extracts -> 02-text/_other
node parse-questions.mjs ../02-text/_other ../03-questions/OTHER.jsonl
node merge-other.mjs ../03-questions/OTHER.jsonl           # backs up BANK first, then merges
node qc.mjs                                                # refresh 00-manifest/QC.md
```

`merge-other.mjs` copies the current bank to `03-questions/_bak/` before writing, so a bad merge
can be undone by copying that file back over `BANK.jsonl`.
