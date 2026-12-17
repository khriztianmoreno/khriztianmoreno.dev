/**
 * A small word-level diff, to show what a rewrite changed next to the
 * original. Longest common subsequence over word and whitespace tokens:
 * plenty for a message or an email, not meant for whole documents.
 */

/** Words and runs of whitespace, in order: joining the tokens gives the text back. */
export function tokenize(text) {
  return text.match(/\s+|[^\s]+/g) ?? [];
}

/**
 * Diffs `before` against `after` and returns parts like
 * `{ type: 'same' | 'del' | 'ins', text }`, with adjacent parts of the same
 * type merged. Joining the `same` and `del` parts gives `before` back;
 * joining `same` and `ins` gives `after`.
 *
 * Returns `null` when the texts are too long for the table (`maxCells`
 * token pairs), so the caller can show them without a diff.
 */
export function diffWords(before, after, { maxCells = 1_000_000 } = {}) {
  const a = tokenize(before);
  const b = tokenize(after);
  const n = a.length;
  const m = b.length;
  if ((n + 1) * (m + 1) > maxCells) return null;

  // lcs[i][j]: length of the LCS of a[i..] and b[j..], stored row by row.
  const width = m + 1;
  const lcs = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * width + j] =
        a[i] === b[j] ? lcs[(i + 1) * width + j + 1] + 1 : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
    }
  }

  const parts = [];
  const push = (type, text) => {
    const last = parts[parts.length - 1];
    if (last?.type === type) last.text += text;
    else parts.push({ type, text });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      push('same', a[i]);
      i++;
      j++;
    } else if (lcs[(i + 1) * width + j] >= lcs[i * width + j + 1]) {
      push('del', a[i++]);
    } else {
      push('ins', b[j++]);
    }
  }
  while (i < n) push('del', a[i++]);
  while (j < m) push('ins', b[j++]);
  return parts;
}

/** How much changed, roughly: the share of `after`'s words that are new. */
export function changedShare(parts) {
  if (!parts) return null;
  const words = (type) =>
    parts.filter((p) => p.type === type).reduce((sum, p) => sum + (p.text.match(/[^\s]+/g)?.length ?? 0), 0);
  const total = words('same') + words('ins');
  return total === 0 ? 0 : words('ins') / total;
}
