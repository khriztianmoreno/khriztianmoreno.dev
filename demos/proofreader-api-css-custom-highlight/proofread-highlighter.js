/**
 * Reusable helpers: paint proofreading corrections over an editable element
 * with the CSS Custom Highlight API, without wrapping anything in <span>s.
 *
 * 1. Text model: `readText(root)` flattens the element into one string (text
 *    nodes, plus "\n" for every <br>) and remembers which DOM node each part
 *    came from. Proofread exactly that string, so the offsets line up.
 * 2. Offsets → ranges: `rangeFromOffsets()` turns string offsets (what the
 *    Proofreader API returns) into live DOM `Range`s, even when the text is
 *    split across several text nodes.
 * 3. Painting: `createHighlighter()` keeps one `Highlight` per category in
 *    `CSS.highlights`, styled in CSS with `::highlight(name)`.
 * 4. Edits: ranges are live, so they follow the text as the user types.
 *    `pruneStale()` drops the ones whose text no longer matches, and
 *    `applyCorrection()` replaces one range in place.
 *
 * Nothing in here knows about the Proofreader API, so it works with any
 * source of { startIndex, endIndex } corrections.
 */

/** Highlight categories, in painting order (higher priority paints on top). */
export const CATEGORIES = {
  spelling: { name: 'pr-spelling', type: 'spelling-error', priority: 4 },
  grammar: { name: 'pr-grammar', type: 'grammar-error', priority: 3 },
  punctuation: { name: 'pr-punctuation', type: 'grammar-error', priority: 2 },
  capitalization: { name: 'pr-capitalization', type: 'grammar-error', priority: 1 },
  other: { name: 'pr-other', type: 'grammar-error', priority: 0 },
};

/** The correction the user is looking at (list hover/focus, or the caret). */
export const ACTIVE_HIGHLIGHT = { name: 'pr-active', priority: 10 };

/**
 * Which category paints a correction. The Proofreader API can label one
 * correction with several types ("thatd" → "That's" is spelling,
 * capitalization, and punctuation); overlapping wavy lines are unreadable,
 * so one category wins. "preposition" and "missing-words" are grammar.
 */
export function categoryOf(types = []) {
  if (types.includes('spelling')) return 'spelling';
  if (types.some((t) => t === 'grammar' || t === 'preposition' || t === 'missing-words')) return 'grammar';
  if (types.includes('punctuation')) return 'punctuation';
  if (types.includes('capitalization')) return 'capitalization';
  return 'other';
}

// --- Text model -------------------------------------------------------------

/**
 * Flattens `root` into a string plus a list of segments:
 * `{ node, start, end }`, where `node` is a Text node or a <br> (which counts
 * as one "\n"). Offsets are UTF-16 code units, the same unit as
 * `String.prototype.slice()` and as `Range` offsets inside a Text node.
 */
export function readText(root) {
  const doc = root.ownerDocument;
  const NodeFilter = doc.defaultView.NodeFilter;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (node) =>
      node.nodeType === 3 || node.nodeName === 'BR' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
  });
  const segments = [];
  let text = '';
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const value = node.nodeType === 3 ? node.data : '\n';
    if (!value) continue;
    segments.push({ node, start: text.length, end: text.length + value.length });
    text += value;
  }
  return { text, segments };
}

/**
 * A DOM boundary point for a string offset. `bias` decides which side wins
 * when the offset falls exactly between two segments: a range start should
 * land at the beginning of the next node, a range end at the end of the
 * previous one.
 */
export function pointAt(root, segments, offset, bias = 'start') {
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const inside = bias === 'start' ? offset >= seg.start && offset < seg.end : offset > seg.start && offset <= seg.end;
    if (!inside) continue;
    if (seg.node.nodeType === 3) return { node: seg.node, offset: offset - seg.start };
    // A <br>: point before it (start) or after it (end), in its parent.
    const parent = seg.node.parentNode;
    const index = Array.prototype.indexOf.call(parent.childNodes, seg.node);
    return { node: parent, offset: offset === seg.start ? index : index + 1 };
  }
  // Empty text, or an offset at the very end (or start) of everything.
  const last = segments[segments.length - 1];
  if (last && offset >= last.end) {
    return last.node.nodeType === 3 ? { node: last.node, offset: last.node.data.length } : pointAfter(last.node);
  }
  const first = segments[0];
  if (first && offset <= first.start) return first.node.nodeType === 3 ? { node: first.node, offset: 0 } : pointBefore(first.node);
  return { node: root, offset: offset <= 0 ? 0 : root.childNodes.length };
}

function pointBefore(node) {
  const parent = node.parentNode;
  return { node: parent, offset: Array.prototype.indexOf.call(parent.childNodes, node) };
}

function pointAfter(node) {
  const { node: parent, offset } = pointBefore(node);
  return { node: parent, offset: offset + 1 };
}

/** A live Range over [start, end) of the flattened text of `root`. */
export function rangeFromOffsets(root, start, end, segments = readText(root).segments) {
  const range = root.ownerDocument.createRange();
  const a = pointAt(root, segments, start, 'start');
  const b = start === end ? a : pointAt(root, segments, end, 'end');
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  return range;
}

/** The inverse: the string offset of a DOM boundary point inside `root`. */
export function offsetOf(root, node, offset, segments = readText(root).segments) {
  if (node.nodeType === 3) {
    const seg = segments.find((s) => s.node === node);
    if (seg) return seg.start + Math.min(offset, seg.end - seg.start);
  }
  // An element boundary (or an empty text node): count every segment that
  // starts before the point.
  const probe = root.ownerDocument.createRange();
  probe.setStart(node, offset);
  let total = 0;
  for (const seg of segments) {
    const [container, index] = seg.node.nodeType === 3 ? [seg.node, 0] : [seg.node.parentNode, indexIn(seg.node)];
    if (probe.comparePoint(container, index) < 0) total = seg.end;
    else break;
  }
  return total;
}

function indexIn(node) {
  return Array.prototype.indexOf.call(node.parentNode.childNodes, node);
}

// --- Corrections ↔ ranges ---------------------------------------------------

/**
 * Gives every correction a live `range` and the `category` it paints with.
 * Corrections must have `startIndex`, `endIndex`, and `original` (the text
 * they replace), and refer to the text `readText(root)` returns right now.
 *
 * A zero-length correction (a missing word) has nothing to underline, so its
 * `paintRange` covers the character before it; `range` stays collapsed, which
 * is where the insertion goes.
 */
export function attachRanges(root, corrections) {
  const { text, segments } = readText(root);
  return corrections.map((c) => {
    const range = rangeFromOffsets(root, c.startIndex, c.endIndex, segments);
    let paintRange = range;
    if (c.startIndex === c.endIndex) {
      const from = Math.max(0, c.startIndex - 1);
      const to = Math.min(text.length, Math.max(c.startIndex, from + 1));
      paintRange = from < to ? rangeFromOffsets(root, from, to, segments) : range;
    }
    return { ...c, range, paintRange, category: categoryOf(c.types) };
  });
}

/**
 * Corrections that still point at the text they were made for. Ranges are
 * live: typing elsewhere moves them along, but typing *inside* one changes
 * its text (or collapses it), and then the suggestion no longer applies.
 */
export function pruneStale(corrections) {
  return corrections.filter((c) => {
    if (!c.range.startContainer.isConnected) return false;
    return c.range.toString() === c.original;
  });
}

/** Current string offsets of a correction, read back from its live range. */
export function currentOffsets(root, correction, segments = readText(root).segments) {
  const { range } = correction;
  return {
    startIndex: offsetOf(root, range.startContainer, range.startOffset, segments),
    endIndex: offsetOf(root, range.endContainer, range.endOffset, segments),
  };
}

/** The correction whose range contains the caret (or the start of the selection). */
export function correctionAtSelection(corrections, selection) {
  if (!selection || selection.rangeCount === 0) return null;
  const { startContainer, startOffset } = selection.getRangeAt(0);
  return (
    corrections.find((c) => {
      const r = c.paintRange ?? c.range;
      try {
        return r.comparePoint(startContainer, startOffset) === 0;
      } catch {
        return false; // a point in another document or a doctype
      }
    }) ?? null
  );
}

/**
 * Replaces the correction's range with its suggestion. Prefers
 * `execCommand('insertText')` over the selection, because that's the edit
 * path that keeps the browser's own undo history (Ctrl/Cmd+Z) in a
 * contenteditable. It's deprecated but still the only way to get that; when
 * it's missing or refuses, falls back to a direct DOM edit (no undo step).
 * Returns false when the correction is stale.
 */
export function applyCorrection(root, correction) {
  const { range } = correction;
  if (range.toString() !== correction.original) return false;
  const doc = root.ownerDocument;
  const selection = doc.getSelection?.();
  if (selection && typeof doc.execCommand === 'function') {
    root.focus?.({ preventScroll: true });
    selection.removeAllRanges();
    selection.addRange(range.cloneRange());
    let done = false;
    try {
      done = correction.correction
        ? doc.execCommand('insertText', false, correction.correction)
        : doc.execCommand('delete', false);
    } catch {
      done = false;
    }
    if (done) return true;
  }
  // Fallback. Within one text node, replaceData() is the edit that the DOM
  // spec defines live-range updates for, so every other correction's range
  // moves along with it.
  const { startContainer: node, startOffset, endOffset } = range;
  if (node === range.endContainer && node.nodeType === 3) {
    node.replaceData(startOffset, endOffset - startOffset, correction.correction);
    return true;
  }
  range.deleteContents();
  if (correction.correction) range.insertNode(doc.createTextNode(correction.correction));
  return true;
}

// --- Painting ---------------------------------------------------------------

/**
 * One `Highlight` per category, registered once in `registry`
 * (`CSS.highlights`). `render()` swaps their ranges; nothing in the DOM
 * changes. `HighlightImpl` and `registry` are injectable for tests.
 */
export function createHighlighter({ registry = globalThis.CSS?.highlights, HighlightImpl = globalThis.Highlight } = {}) {
  const supported = Boolean(registry && HighlightImpl);
  const highlights = new Map();
  let active = null;

  if (supported) {
    for (const [key, { name, type, priority }] of Object.entries(CATEGORIES)) {
      const highlight = new HighlightImpl();
      highlight.type = type; // tells assistive tech what kind of mark this is
      highlight.priority = priority;
      registry.set(name, highlight);
      highlights.set(key, highlight);
    }
    active = new HighlightImpl();
    active.priority = ACTIVE_HIGHLIGHT.priority;
    registry.set(ACTIVE_HIGHLIGHT.name, active);
  }

  return {
    supported,
    render(corrections) {
      if (!supported) return;
      for (const highlight of highlights.values()) highlight.clear();
      for (const c of corrections) highlights.get(c.category ?? 'other').add(c.paintRange ?? c.range);
    },
    setActive(correction) {
      if (!supported) return;
      active.clear();
      if (correction) active.add(correction.paintRange ?? correction.range);
    },
    clear() {
      if (!supported) return;
      for (const highlight of highlights.values()) highlight.clear();
      active.clear();
    },
    destroy() {
      if (!supported) return;
      for (const { name } of Object.values(CATEGORIES)) registry.delete(name);
      registry.delete(ACTIVE_HIGHLIGHT.name);
    },
  };
}
