# For AI agents: how to use this question bank

This repository is data, not code. Use it to put real MDCAT questions on a website.
Every question comes from a PDF in `01-pdfs/`. Nothing is invented.

**Rule:** do not write a new stem, option, answer or explanation. If a field is empty,
leave it empty. Do not guess.

## File to use first

`03-questions/BANK.jsonl` — one JSON object per line, one line per unique question.
14,428 rows: 11,985 have all four options (A–D), 4,422 have an answer.

If you want questions that are already sorted by subject and chapter, use this instead:

```
05-sorted/bank/<Subject>/<source>.jsonl        # 169 files, 10,417 rows
05-sorted/med-website/<Exam>/<Subject>/<chapter>.jsonl   # 84 files, 15,847 rows
```

`05-sorted/med-website/` is the set the current website uses. `05-sorted/INDEX.md` lists every file
with its row count. Read a file line by line; each line is one question.

## Row format

```json
{"id":"UHS-2008-pastpaper-with-key#12",
 "source_file":"UHS-2008-pastpaper-with-key","source_page":2,
 "section":"BIOLOGY","q_no":12,
 "stem":"Which of the following is the site of ...",
 "options":{"A":"...","B":"...","C":"...","D":"..."},
 "answer":"B","answer_source":"printed_key_page_17",
 "printed_note":null,"explanation":null,"flags":[],
 "duplicate_of":null}
```

- `id` — unique. `#` + question number inside its source.
- `source_file` and `source_page` — the PDF name (without `.pdf`) and page. Trace any question back.
- `stem` — the question text.
- `options` — keys `A` to `D`. A missing key means the option is not readable in the scan.
  Show only the options that exist. Do not fill the missing one.
- `answer` — letter of the correct option, from a printed answer key only. `null` = no answer.
- `answer_withheld` — present and `true` when the row had an answer but the option text is
  missing, so the answer is hidden until a human checks it. Treat it as no answer.
- `flags` — may contain `incomplete_options`, `ocr_noise`, `no_printed_answer`.
- `duplicate_of` — the id of an earlier row with the same stem and options. You can drop these.
- `explanation` — always `null`. These sources do not print explanations.

## Folders

| Folder | What it holds | Rows |
|---|---|---|
| `03-questions/` | `BANK.jsonl` (main), `ALL.jsonl`, `PARSED.jsonl`, `OTHER.jsonl`, `by-source/` | see `STATS.json` |
| `02-text/` | Raw OCR text of every PDF, page-marked `===== PAGE n =====` | — |
| `05-sorted/` | Sorted questions: `bank/`, `med-website/`, `notes/`, `_quarantine/`, `_duplicates/` | 31,754 |
| `05-other-extracts/` | Earlier OCR text libraries (KIPS, AKU/HEC, study notes) | — |
| `00-manifest/` | Crawl logs, provenance, QC reports, audit reports | — |
| `01-pdfs/` | The original PDFs, unmodified | 157 files |
| `04-review/` | Rows a human must check | — |

Inside `05-sorted/`:

- `bank/` and `med-website/` — live, usable questions (26,264 rows).
- `notes/` — study notes, not questions. Do not put these in a quiz.
- `_quarantine/` — rows that are not proper questions (one option, unreadable stem).
- `_duplicates/` — repeats of live rows. Do not put these in a quiz.

## Known limits

- 2,523 live rows have three options. The fourth is not readable in the scan.
- Some stems have OCR noise. If a stem is unreadable, skip the row; do not rewrite it.

## Reports

- `00-manifest/QC.md` — quality counts.
- `00-manifest/SORTED-AUDIT.md` — check of the sorted tree.
- `00-manifest/ANSWER-AUDIT.md` — how answers were read.
