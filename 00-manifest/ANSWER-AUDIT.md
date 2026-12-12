# Answer audit and repair — 2026-12-06

Triggered by a skew check: the whole bank answered A 31% / B 26% / C 25% / D 20%, which a real
exam key would not produce. Two defects were found, both in answer *provenance* rather than OCR.

## 1. A paper was used as its own answer key (404 answers)

`build-bank.mjs` decided what counts as a separate key file with `/-keys?$|answer keys?|\bms$/i`.
A paper named `UHS-2018-pastpaper-with-key` ends in `-key`, so it matched: the paper's own text was
parsed as a key table and letters were scraped out of the option lists. Every such answer was
invented by pattern-matching, not read from a key.

Affected: all 14 UHS papers, all 5 KIPS NUMS FLPs, the year-wise compilation — 404 answers.

`answer_source` recorded `keys_file:<the same file>`, which is what made this detectable.

## 2. Keys applied to ambiguous question numbers (409 answers)

47 sources contain repeated question numbers, so `"<file>#<n>"` can name two different questions
and a key letter applied by number lands on both. The same letter cannot be correct for two
different questions, and there is no way to tell which one it belongs to.

Answers printed beside their own question (`printed_inline_answer`) are unaffected and were kept.

## What was done

`_tools/repair-bank.mjs` (idempotent, backs up first):

- 707 answers withheld in total (404 self-key + 409 numbering, 106 rows in both groups).
- The withheld letter is kept in `answer_withheld` with `answer_withheld_reason`, and the row gets
  the `answer_withheld` flag — nothing is destroyed, the decision is reversible.
- `build-bank.mjs` now refuses to treat a `…with-key` paper as a separate key document, so a
  rebuild cannot recreate this.

| Measure | Before | After |
|---|---|---|
| Answered rows | 4,626 | 3,919 |
| Answer letters A : B : C : D | 31 : 26 : 25 : 20 | 29 : 26 : 24 : 20 |
| Rows with a section | 6,106 | 4,293 |
| Distinct section values | 61 | 16 |

## Section vocabulary

`section` had absorbed page furniture: `WHATSAPP CHANNEL` (377), `MULTAN CAMPUS` (332),
`COMPILED BY NASRULLAH` (160), plus OCR debris (`DEES ST SE`, `OH QC,H,`, `CY BTR TY`). Values are
now mapped to 16 real subjects (typos such as `PHYSIS` → `PHYSICS`, `BIOLOGY MDCAT` → `BIOLOGY`);
anything unrecognisable became `null` rather than a fake topic. 1,423 relabelled, 1,813 cleared.

## Still open

- UHS key pages are low-resolution scans; only 15–55 of 200 answers are readable per paper. Fixing
  that needs image work on the key page, not a parser change.
- 4,509 rows still carry no answer at all. The orphan-key candidates that exist on the USB
  (`PYQ-forces-motion` ↔ `PYQ-force-motion-KEYS`, `Physics-set1-test`) cannot be linked honestly:
  their question numbers repeat or run 401–601 while the key runs 1–45.
