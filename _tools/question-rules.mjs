// One definition of "usable question", shared by the cleaner and the audit.
export const LETTERS = ['A', 'B', 'C', 'D'];

const words = (s) => (String(s || '').match(/[a-z]{3,}/gi) || []);
const symbolRatio = (s) => {
  const t = String(s || '');
  if (!t) return 0;
  return (t.match(/[^a-z0-9\s.,;:'"()%°×÷+=<>√π²³₀-₉-]/gi) || []).length / t.length;
};
const hasAlnum = (s) => /\p{L}|\p{N}/u.test(String(s || ''));

export function reasonFor(r) {
  const stem = String((r && r.stem) || '').trim();
  const opts = (r && r.options) || {};
  const filled = LETTERS.filter((L) => String(opts[L] || '').trim());

  if (stem.length < 6) return 'stem_not_text';
  if (symbolRatio(stem) > 0.35) return 'stem_not_text';
  const w = words(stem).length;
  if (w === 0) return 'stem_not_text';
  if (w < 2 && stem.length < 20 && symbolRatio(stem) > 0.2) return 'stem_not_text';

  if (filled.length === 0) return 'no_options';
  if (filled.length === 1) return 'one_option_only';
  const textless = filled.filter((L) => !hasAlnum(opts[L]));
  if (textless.length >= 2) return 'options_not_text';
  return null;
}
