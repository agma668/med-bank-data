# Quarantined rows

Set aside on 2026-12-12 while checking that every file in `05-sorted` holds usable questions.
Nothing was deleted. Each row keeps its id and gains `quarantine_reason`:

- `stem_not_text` — the stem is OCR noise or symbols, or has no real word (shorter than 6 characters).
- `no_options` — no option text at all (picture-only questions cannot work as text MCQs).
- `one_option_only` — only one option has text, so the question cannot be answered.
- `options_not_text` — two or more options are OCR symbols with no letter or digit.

The source rows are unchanged in `03-questions/BANK.jsonl` and the website `content/`.
Rows: 531 in 127 files.
