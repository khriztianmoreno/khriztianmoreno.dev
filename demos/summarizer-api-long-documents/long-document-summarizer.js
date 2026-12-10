/**
 * Reusable helpers: summarize a document that doesn't fit in one call to
 * Chrome's built-in Summarizer API (Gemini Nano).
 *
 * 1. Structure: split the Markdown document into sections (one per `##`
 *    heading), and each section into chunks along paragraph and sentence
 *    boundaries, sized against `inputQuota` with `measureInputUsage()`.
 * 2. Strategy, one of:
 *    - hierarchical: summarize every chunk, combine them into one summary per
 *      section, then combine the section summaries into the overall summary.
 *    - refine: walk the chunks in order, carrying a running summary of
 *      everything so far, then write the overall summary from it.
 * 3. Every model call is cached by (summarizer options, context, input), so
 *    re-running with another final type/length only redoes the final call,
 *    and a stopped run resumes where it stopped.
 */

/** Background that applies to every call. Sent once, at create(). */
export const SHARED_CONTEXT =
  'The internal regulations (reglamento interno) of a residential apartment building in Argentina, written in Spanish. ' +
  'Readers are residents who need their rights, obligations, deadlines, and fines.';

/** Chunk summaries and refine steps: as much detail as the API allows, no Markdown. */
export const CHUNK_OPTIONS = { type: 'tldr', length: 'long', format: 'plain-text' };
/** Section summaries: what the reader sees under each heading. */
export const SECTION_OPTIONS = { type: 'key-points', length: 'medium', format: 'markdown' };

const SEPARATOR = '\n\n';
/** The token estimate comes from a sample, so leave room for its error. */
const ESTIMATE_SAFETY = 0.9;
/** Hierarchical: how much of the previous chunk travels in `context`. */
const OVERLAP_CHARS = 400;
/** Refine: room kept in every chunk for the running summary (a long tldr). */
const CARRY_RESERVE_CHARS = 1500;
/** Room for the per-call context sentences and the section title. */
const CONTEXT_RESERVE_CHARS = 400;
const MAX_REDUCE_ROUNDS = 3;

export function baseOptions(outputLanguage) {
  return {
    expectedInputLanguages: ['es'],
    expectedContextLanguages: ['en'],
    outputLanguage,
  };
}

export function isSummarizerSupported() {
  return 'Summarizer' in self;
}

/**
 * 'unsupported' when the API doesn't exist, otherwise one of the
 * `availability()` values. Pass the same core options you'll pass to create().
 */
export async function getAvailability(options) {
  if (!isSummarizerSupported()) return 'unsupported';
  try {
    return await Summarizer.availability(options);
  } catch {
    return 'unavailable';
  }
}

const instances = new Map();

/** One summarizer per set of options, cached as a promise. */
export function getSummarizer(options, { onProgress } = {}) {
  const key = JSON.stringify(options);
  if (!instances.has(key)) {
    const promise = Summarizer.create({
      ...options,
      sharedContext: SHARED_CONTEXT,
      monitor(m) {
        m.addEventListener('downloadprogress', (e) => onProgress?.(e.loaded));
      },
    }).catch((error) => {
      instances.delete(key); // allow a retry, e.g. after a click
      throw error;
    });
    instances.set(key, promise);
  }
  return instances.get(key);
}

/**
 * The three summarizers the pipeline needs (create() options can't change).
 * Call it with no await before it in a click handler: the first create() may
 * download the model, and that needs user activation.
 */
export async function createSummarizers({ outputLanguage, final, onDownloadProgress }) {
  const base = baseOptions(outputLanguage);
  const chunk = await getSummarizer({ ...base, ...CHUNK_OPTIONS }, { onProgress: onDownloadProgress });
  const section = await getSummarizer({ ...base, ...SECTION_OPTIONS });
  const finalSummarizer = await getSummarizer({ ...base, ...final, format: 'markdown' });
  return { chunk, section, final: finalSummarizer };
}

// --- Structure ---------------------------------------------------------------

/**
 * Splits a Markdown document into sections, one per `##` heading. Text before
 * the first `##` becomes a "Preámbulo" section. `###` headings stay inside
 * their section.
 */
export function parseSections(markdown) {
  let title = '';
  const sections = [];
  let current = { title: 'Preámbulo', lines: [] };
  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^#\s/.test(line) && !title) {
      title = line.replace(/^#\s+/, '').trim();
    } else if (/^##\s/.test(line)) {
      sections.push(current);
      current = { title: line.replace(/^##\s+/, '').trim(), lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  sections.push(current);
  return {
    title,
    sections: sections
      .map((s) => ({ title: s.title, text: s.lines.join('\n').trim() }))
      .filter((s) => s.text)
      .map((s, i) => ({ id: `section-${i + 1}`, ...s })),
  };
}

/** Paragraphs, with a heading line kept together with the paragraph after it. */
export function splitBlocks(text) {
  const blocks = [];
  let pendingHeading = '';
  for (const raw of text.split(/\n\s*\n/)) {
    const block = raw.trim();
    if (!block) continue;
    if (/^#{1,6}\s/.test(block) && !block.includes('\n')) {
      pendingHeading = pendingHeading ? `${pendingHeading}\n${block}` : block;
      continue;
    }
    blocks.push(pendingHeading ? `${pendingHeading}\n${block}` : block);
    pendingHeading = '';
  }
  if (pendingHeading) blocks.push(pendingHeading);
  return blocks;
}

export function splitSentences(text, locale = 'es') {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    const segmenter = new Intl.Segmenter(locale, { granularity: 'sentence' });
    return [...segmenter.segment(text)].map((s) => s.segment.trim()).filter(Boolean);
  }
  return text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
}

/** Last resort for a single sentence that doesn't fit: cut between words. */
function splitWords(text, fits) {
  const parts = [];
  let current = '';
  for (const word of text.split(/\s+/)) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && !fits(candidate)) {
      parts.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) parts.push(current);
  return parts;
}

/**
 * Packs a section's text into chunks that pass `fits(text)`. Cuts fall
 * between paragraphs; a paragraph that's too long is cut between sentences,
 * and only a sentence that's too long is cut between words.
 */
export function chunkText(text, fits, locale = 'es') {
  const pieces = []; // { text, sep }: sep is what goes before it when joined
  for (const block of splitBlocks(text)) {
    if (fits(block)) {
      pieces.push({ text: block, sep: SEPARATOR });
      continue;
    }
    splitSentences(block, locale).forEach((sentence, i) => {
      const sep = i === 0 ? SEPARATOR : ' ';
      if (fits(sentence)) pieces.push({ text: sentence, sep });
      else splitWords(sentence, fits).forEach((part, j) => pieces.push({ text: part, sep: j === 0 ? sep : ' ' }));
    });
  }

  const chunks = [];
  let current = '';
  for (const { text: piece, sep } of pieces) {
    const candidate = current ? current + sep + piece : piece;
    if (current && !fits(candidate)) {
      chunks.push(current);
      current = piece;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/** The last sentences of `text`, up to `maxChars`: the overlap with the next chunk. */
export function tailSentences(text, maxChars = OVERLAP_CHARS, locale = 'es') {
  const sentences = splitSentences(text, locale);
  let tail = '';
  for (let i = sentences.length - 1; i >= 0; i--) {
    const candidate = tail ? `${sentences[i]} ${tail}` : sentences[i];
    if (candidate.length > maxChars) break;
    tail = candidate;
  }
  if (!tail && sentences.length) {
    const last = sentences[sentences.length - 1];
    tail = last.slice(last.length - maxChars).replace(/^\S*\s/, '');
  }
  return tail;
}

/** Cuts a chunk in two at a sentence boundary near the middle. */
export function splitInHalf(text, locale = 'es') {
  const sentences = splitSentences(text, locale);
  if (sentences.length < 2) {
    const mid = text.lastIndexOf(' ', Math.floor(text.length / 2));
    const at = mid > 0 ? mid : Math.floor(text.length / 2);
    return [text.slice(0, at).trim(), text.slice(at).trim()].filter(Boolean);
  }
  let left = '';
  let i = 0;
  while (i < sentences.length - 1 && left.length < text.length / 2) {
    left = left ? `${left} ${sentences[i]}` : sentences[i];
    i++;
  }
  return [left, sentences.slice(i).join(' ')];
}

// --- Measuring ---------------------------------------------------------------

/**
 * Estimates tokens from character counts, calibrated with two
 * `measureInputUsage()` calls on a sample (a short and a long slice). Two
 * points give a slope (tokens per character) and an intercept (whatever the
 * browser adds to every call: shared context, a wrapper prompt…).
 *
 * With `inputQuota === Infinity`, `measureInputUsage()` always returns 0, so
 * there's nothing to calibrate: every input "fits".
 */
export async function createEstimator(summarizers, sample, { signal } = {}) {
  const quota = Math.min(...summarizers.map((s) => s.inputQuota));
  if (!Number.isFinite(quota)) {
    return { finite: false, quota, perChar: 0, overhead: 0, tokens: () => 0, fits: () => true };
  }
  const measurer = summarizers.find((s) => s.inputQuota === quota);
  const long = sample.slice(0, 3000);
  // Calibrate once per summarizer and sample: re-runs don't pay for it again.
  const cacheKeyForSample = `${quota}|${hash(long)}`;
  const known = estimators.get(measurer)?.get(cacheKeyForSample);
  if (known) return known;
  const short = long.slice(0, 1000);
  const a = await measurer.measureInputUsage(short, { signal });
  const b = await measurer.measureInputUsage(long, { signal });
  let perChar = (b - a) / Math.max(long.length - short.length, 1);
  let overhead = a - perChar * short.length;
  if (!(perChar > 0)) {
    perChar = b / Math.max(long.length, 1);
    overhead = 0;
  }
  overhead = Math.max(0, overhead);
  const tokens = (chars) => Math.ceil(overhead + perChar * chars);
  const budget = (scale = 1) => Math.floor(quota * ESTIMATE_SAFETY * scale);
  const estimator = {
    finite: true,
    quota,
    perChar,
    overhead,
    tokens,
    budget,
    fits: (input, context = '', scale = 1) => tokens(input.length + context.length) <= budget(scale),
  };
  if (!estimators.has(measurer)) estimators.set(measurer, new Map());
  estimators.get(measurer).set(cacheKeyForSample, estimator);
  return estimator;
}

/** Calibrations, per summarizer instance. */
const estimators = new WeakMap();

/**
 * Splits every section into chunks. The same plan serves both strategies,
 * so it keeps room for the largest context either one sends (refine's
 * running summary), and both strategies see exactly the same chunks.
 */
export function planChunks(sections, { estimator, maxChunkChars = Infinity, locale = 'es' }) {
  const reserve = CONTEXT_RESERVE_CHARS + Math.max(OVERLAP_CHARS, CARRY_RESERVE_CHARS);
  const fits = (text) => text.length <= maxChunkChars && (!estimator.finite || estimator.tokens(text.length + reserve) <= estimator.budget());
  if (!fits('x')) throw new Error('The input quota is too small for even the context of a call.');
  return sections.map((section) => {
    const chunks = chunkText(section.text, fits, locale);
    return {
      ...section,
      chunks: chunks.map((text) => ({ text, chars: text.length, tokens: estimator.finite ? estimator.tokens(text.length) : null })),
    };
  });
}

// --- Calling the model, with a cache -------------------------------------------

const results = new Map();

function hash(text) {
  // FNV-1a, 32 bits: enough to key a cache in a demo (the length goes in the key too).
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

function cacheKey(summarizer, input, context) {
  // A real Summarizer exposes its create() options as read-only attributes.
  const { type, format, length, outputLanguage, sharedContext } = summarizer;
  return [type, format, length, outputLanguage, hash(sharedContext ?? ''), hash(context ?? ''), hash(input), input.length].join('|');
}

export function clearCache() {
  results.clear();
}

export const isQuotaError = (error) => error?.name === 'QuotaExceededError';

// --- The pipeline ----------------------------------------------------------------

/**
 * @param {{ title: string, sections: Array<{ id: string, title: string, text: string }> }} doc  From parseSections().
 * @param {object} options
 * @param {'hierarchical' | 'refine'} options.strategy
 * @param {{ chunk: Summarizer, section: Summarizer, final: Summarizer }} options.summarizers  From createSummarizers().
 * @param {number} [options.maxChunkChars]   Optional cap on top of what the quota allows.
 * @param {(event: object) => void} [options.onEvent]
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<{ summary: string, sections: Array<{ id: string, title: string, summary: string }>, calls: number, cached: number }>}
 */
export async function summarizeDocument(doc, { strategy, summarizers, maxChunkChars = Infinity, onEvent, signal, locale = 'es' }) {
  const emit = (event) => onEvent?.(event);
  const stats = { calls: 0, cached: 0 };

  /** One model call through the cache. Aborts are checked even on cache hits. */
  async function call(summarizer, input, context, { stream = false } = {}) {
    signal?.throwIfAborted();
    const key = cacheKey(summarizer, input, context);
    if (results.has(key)) {
      stats.cached++;
      const text = results.get(key);
      if (stream) emit({ type: 'final-text', text });
      return { text, cached: true };
    }
    let text = '';
    if (stream) {
      for await (const piece of summarizer.summarizeStreaming(input, { context, signal })) {
        text += piece; // each piece is new text: append it
        emit({ type: 'final-text', text });
      }
    } else {
      text = await summarizer.summarize(input, { context, signal });
    }
    text = text.trim();
    stats.calls++;
    results.set(key, text);
    return { text, cached: false };
  }

  /**
   * Summarizes `texts` into one call to `combiner`. If they don't fit, groups
   * them, summarizes each group with `reducer`, and tries again (a bounded
   * summary of summaries).
   */
  async function combine(texts, { combiner, reducer, context, reduceContext, stream = false, level }) {
    let scale = 1;
    for (let round = 0; ; round++) {
      const joined = texts.join(SEPARATOR);
      if (estimator.fits(joined, context, scale)) {
        try {
          return await call(combiner, joined, context, { stream });
        } catch (error) {
          if (!isQuotaError(error) || texts.length === 1) throw error;
          scale /= 2; // the estimate was too optimistic: group more aggressively
        }
      }
      if (round >= MAX_REDUCE_ROUNDS) throw new Error(`${level}: still too long after ${round} reduce rounds.`);

      const groups = [];
      let current = [];
      for (const text of texts) {
        if (current.length && !estimator.fits([...current, text].join(SEPARATOR), reduceContext, scale)) {
          groups.push(current);
          current = [];
        }
        current.push(text);
      }
      if (current.length) groups.push(current);
      if (groups.length >= texts.length) throw new Error(`${level}: grouping made no progress.`);

      emit({ type: 'reduce', level, round: round + 1, inputs: texts.length, groups: groups.length });
      const next = [];
      for (const group of groups) next.push((await call(reducer, group.join(SEPARATOR), reduceContext)).text);
      texts = next;
    }
  }

  // 1. Measure and plan.
  const estimator = await createEstimator([summarizers.chunk, summarizers.section, summarizers.final], doc.sections.map((s) => s.text).join(SEPARATOR), { signal });
  const plan = planChunks(doc.sections, { estimator, maxChunkChars, locale });
  emit({
    type: 'plan',
    strategy,
    quota: estimator.quota,
    perChar: estimator.perChar,
    overhead: estimator.overhead,
    budget: estimator.finite ? estimator.budget() : Infinity,
    sections: plan.map(({ id, title, chunks }) => ({ id, title, chunks: chunks.map(({ chars, tokens }) => ({ chars, tokens })) })),
  });

  const finalContext = `Summaries of the ${plan.length} sections of "${doc.title}", in document order.`;

  if (strategy === 'refine') {
    // 2a. Refine: one pass, in order, carrying the running summary in the input.
    let running = '';
    let step = 0;
    for (const section of plan) {
      const queue = section.chunks.map((c) => c.text);
      while (queue.length) {
        const chunk = queue.shift();
        const input = running ? `SUMMARY SO FAR:\n${running}\n\nNEXT PART:\n${chunk}` : chunk;
        const context = running
          ? `The input starts with a summary of "${doc.title}" up to this point, followed by the next part, from the section "${section.title}". Write an updated summary of everything so far; keep earlier rules, numbers, and deadlines.`
          : `The first part of "${doc.title}", from the section "${section.title}".`;
        try {
          const { text, cached } = await call(summarizers.chunk, input, context);
          running = text;
          step++;
          emit({ type: 'refine-step', sectionId: section.id, step, running, cached });
        } catch (error) {
          if (!isQuotaError(error)) throw error;
          const halves = splitInHalf(chunk, locale);
          if (halves.length < 2) throw error;
          emit({ type: 'resplit', sectionId: section.id });
          queue.unshift(...halves);
        }
      }
      emit({ type: 'section', sectionId: section.id, summary: running, snapshot: true });
    }
    emit({ type: 'final-start' });
    const { text } = await call(summarizers.final, running, `A running summary of the whole "${doc.title}".`, { stream: true });
    return { summary: text, sections: [], ...stats };
  }

  // 2b. Hierarchical: chunk summaries → one summary per section → overall summary.
  const sectionSummaries = [];
  for (const section of plan) {
    let chunks = section.chunks.map((c) => c.text);
    let summary = null;

    if (chunks.length === 1) {
      // A section that fits in one call skips the chunk level.
      try {
        summary = await call(summarizers.section, chunks[0], `The full text of the section "${section.title}".`);
      } catch (error) {
        if (!isQuotaError(error)) throw error;
        chunks = splitInHalf(chunks[0], locale);
        emit({ type: 'resplit', sectionId: section.id });
      }
    }

    if (!summary) {
      const partials = [];
      const queue = chunks.map((text, i) => ({ text, overlap: i > 0 ? tailSentences(chunks[i - 1], OVERLAP_CHARS, locale) : '' }));
      let total = queue.length;
      while (queue.length) {
        const { text, overlap } = queue.shift();
        const index = partials.length + 1;
        const context =
          `Part ${index} of the section "${section.title}".` +
          (overlap ? ` For continuity only (it was already covered, don't summarize it again), the previous part ended with: "${overlap}"` : '');
        try {
          const result = await call(summarizers.chunk, text, context);
          partials.push(result.text);
          emit({ type: 'chunk', sectionId: section.id, index, total, summary: result.text, cached: result.cached });
        } catch (error) {
          if (!isQuotaError(error)) throw error;
          const halves = splitInHalf(text, locale);
          if (halves.length < 2) throw error;
          emit({ type: 'resplit', sectionId: section.id });
          queue.unshift({ text: halves[0], overlap }, { text: halves[1], overlap: tailSentences(halves[0], OVERLAP_CHARS, locale) });
          total++;
        }
      }
      summary = await combine(partials, {
        combiner: summarizers.section,
        reducer: summarizers.chunk,
        context: `Summaries of consecutive parts of the section "${section.title}", in order.`,
        reduceContext: `Summaries of consecutive parts of the section "${section.title}", in order.`,
        level: section.title,
      });
    }

    sectionSummaries.push({ id: section.id, title: section.title, summary: summary.text });
    emit({ type: 'section', sectionId: section.id, summary: summary.text, cached: summary.cached });
  }

  emit({ type: 'final-start' });
  const final = await combine(
    sectionSummaries.map((s) => `${s.title}\n${s.summary}`),
    {
      combiner: summarizers.final,
      reducer: summarizers.section,
      context: finalContext,
      reduceContext: `Summaries of consecutive sections of "${doc.title}", in document order.`,
      stream: true,
      level: 'Overall summary',
    },
  );
  return { summary: final.text, sections: sectionSummaries, ...stats };
}
