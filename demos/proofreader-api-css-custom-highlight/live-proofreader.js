/**
 * Reusable helpers: proofread text while the user types with Chrome's
 * built-in Proofreader API (Gemini Nano), entirely on-device.
 *
 * - Availability and creation, with download progress and a fallback when
 *   the browser rejects correction types.
 * - Paragraph-level proofreading with a cache: typing in one paragraph only
 *   re-proofreads that paragraph.
 * - A scheduler that debounces keystrokes, aborts the request that's still
 *   running when new text arrives, and never delivers results for text that
 *   has changed since.
 * - Normalization of the result: offsets checked against the input, sorted,
 *   overlaps and no-op corrections dropped, `types` always an array.
 *
 * Nothing in here touches the DOM, so it can be tested with a fake
 * `Proofreader`.
 */

/** The demo proofreads Spanish. */
export const BASE_OPTIONS = { expectedInputLanguages: ['es'] };

/**
 * Labels per correction (spelling, grammar…) are what lets the UI color
 * errors by kind. The explainer defines this option, but Chrome's docs say
 * it isn't supported yet, so `createOptionsCandidates()` falls back to
 * creating without it. Explanations aren't requested: the explainer itself
 * warns they're much slower than real time on an on-device model.
 */
export const TYPED_OPTIONS = { ...BASE_OPTIONS, includeCorrectionTypes: true };

export const DEBOUNCE_MS = 700;

export const CORRECTION_TYPES = ['spelling', 'punctuation', 'capitalization', 'preposition', 'missing-words', 'grammar'];

// --- Feature detection, availability, creation ------------------------------

export function isProofreaderSupported() {
  return 'Proofreader' in globalThis;
}

/**
 * The first set of options the browser doesn't call "unavailable", and its
 * availability. Tries correction types first, then plain options.
 * Returns `{ availability: 'unsupported' }` when the API doesn't exist.
 */
export async function pickOptions(candidates = [TYPED_OPTIONS, BASE_OPTIONS]) {
  if (!isProofreaderSupported()) return { availability: 'unsupported', options: null };
  let last = 'unavailable';
  for (const options of candidates) {
    try {
      const availability = await Proofreader.availability(options);
      if (availability !== 'unavailable') return { availability, options };
      last = availability;
    } catch {
      last = 'unavailable'; // e.g. NotSupportedError for an option or a language
    }
  }
  return { availability: last, options: null };
}

/**
 * Creates the proofreader. If the model is "downloadable", this needs a
 * recent user gesture: call it from a click handler, before any other await.
 * `onProgress(fraction)` gets 0…1 while the model downloads.
 */
export async function createProofreader(options, { onProgress, signal } = {}) {
  return Proofreader.create({
    ...options,
    signal,
    monitor(m) {
      m.addEventListener('downloadprogress', (e) => onProgress?.(e.loaded));
    },
  });
}

// --- Result normalization ---------------------------------------------------

/**
 * Makes a `ProofreadResult` safe to paint over `input`:
 * - `startIndex`/`endIndex` must be integers with 0 ≤ start ≤ end ≤ length;
 * - sorted by `startIndex` (the explainer promises it; checking is cheap);
 * - a correction that overlaps the previous one is dropped;
 * - a correction whose replacement equals the original text is dropped;
 * - `types` is always an array: `type` (singular) is accepted too, as
 *   Google's own playground does, and `[]` means "no label".
 * Adds `original`, the slice of `input` the correction replaces.
 */
export function normalizeCorrections(input, corrections = []) {
  const valid = [];
  for (const c of corrections ?? []) {
    const { startIndex: start, endIndex: end } = c ?? {};
    if (!Number.isInteger(start) || !Number.isInteger(end)) continue;
    if (start < 0 || end < start || end > input.length) continue;
    const original = input.slice(start, end);
    const correction = typeof c.correction === 'string' ? c.correction : '';
    if (correction === original) continue;
    const types = Array.isArray(c.types) ? c.types : c.type ? [c.type] : [];
    valid.push({
      startIndex: start,
      endIndex: end,
      original,
      correction,
      types: types.filter((t) => typeof t === 'string'),
      explanation: typeof c.explanation === 'string' ? c.explanation : undefined,
    });
  }
  valid.sort((a, b) => a.startIndex - b.startIndex || a.endIndex - b.endIndex);
  const result = [];
  for (const c of valid) {
    const prev = result[result.length - 1];
    if (prev && c.startIndex < prev.endIndex) continue;
    result.push(c);
  }
  return result;
}

// --- Paragraphs ---------------------------------------------------------------

/**
 * Splits text into paragraphs (separated by one or more blank lines) and
 * returns `{ start, text }` for each non-blank one. The explainer scopes the
 * API to "short phrases/sentences/paragraphs", and the Proofreader exposes no
 * `inputQuota`, so a paragraph is the unit sent to the model.
 */
export function splitParagraphs(text) {
  const paragraphs = [];
  const re = /\n(?:[ \t]*\n)+/g;
  let start = 0;
  for (let m = re.exec(text); ; m = re.exec(text)) {
    const end = m ? m.index : text.length;
    const chunk = text.slice(start, end);
    if (chunk.trim()) paragraphs.push({ start, text: chunk });
    if (!m) break;
    start = m.index + m[0].length;
  }
  return paragraphs;
}

/**
 * Proofreads `text` paragraph by paragraph, reusing `cache` (a Map from
 * paragraph text to normalized corrections) for paragraphs it has already
 * seen. Returns corrections with offsets relative to the whole `text`.
 * `onParagraph({ done, total, cached })` reports progress.
 */
export async function proofreadText(proofreader, text, { cache = new Map(), signal, onParagraph } = {}) {
  const paragraphs = splitParagraphs(text);
  const all = [];
  let done = 0;
  for (const p of paragraphs) {
    signal?.throwIfAborted(); // cache hits never reach the model, so check here
    let corrections = cache.get(p.text);
    const cached = Boolean(corrections);
    if (!corrections) {
      const result = await proofreader.proofread(p.text, { signal });
      corrections = normalizeCorrections(p.text, result?.corrections);
      cache.set(p.text, corrections);
    }
    for (const c of corrections) {
      all.push({ ...c, startIndex: c.startIndex + p.start, endIndex: c.endIndex + p.start });
    }
    onParagraph?.({ done: ++done, total: paragraphs.length, cached });
  }
  return all;
}

// --- Live scheduling ----------------------------------------------------------

/**
 * Debounced, abortable proofreading for an editor.
 *
 *   const live = createLiveProofreader({ proofreader, getText, onResult });
 *   editor.addEventListener('input', () => live.schedule());
 *
 * - `schedule()` restarts the debounce timer on every keystroke.
 * - When the timer fires, any request still running is aborted, and a new
 *   one starts with the text `getText()` returns at that moment.
 * - `onResult(corrections, text)` is called only if `getText()` still
 *   returns that same text when the result arrives. Otherwise the result is
 *   thrown away: its offsets point into text that no longer exists.
 */
export function createLiveProofreader({
  proofreader,
  getText,
  onResult,
  onError,
  onBusy,
  onParagraph,
  debounceMs = DEBOUNCE_MS,
  cache = new Map(),
  maxCacheEntries = 200,
}) {
  let timer = null;
  let controller = null;
  let runId = 0;

  async function run() {
    timer = null;
    controller?.abort();
    const current = new AbortController();
    controller = current;
    const id = ++runId;
    const text = getText();
    onBusy?.(true);
    try {
      if (cache.size > maxCacheEntries) cache.clear();
      const corrections = await proofreadText(proofreader, text, { cache, signal: current.signal, onParagraph });
      if (id !== runId || getText() !== text) return; // stale: the user kept typing
      onResult(corrections, text);
    } catch (error) {
      if (error?.name === 'AbortError') return;
      onError?.(error);
    } finally {
      if (id === runId) {
        controller = null;
        onBusy?.(false);
      }
    }
  }

  return {
    schedule() {
      clearTimeout(timer);
      timer = setTimeout(run, debounceMs);
    },
    /** Proofread right away (first load, "Check now"). */
    now() {
      clearTimeout(timer);
      return run();
    },
    /** Stops the timer and aborts the request in flight. */
    cancel() {
      clearTimeout(timer);
      timer = null;
      runId++;
      controller?.abort();
      controller = null;
      onBusy?.(false);
    },
    get pending() {
      return timer !== null || controller !== null;
    },
  };
}
