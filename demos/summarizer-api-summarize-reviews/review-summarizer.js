/**
 * Reusable helpers: summarize hundreds of customer reviews on-device with
 * Chrome's built-in Summarizer API (Gemini Nano).
 *
 * Hundreds of reviews don't fit in one `summarize()` call, so this is a small
 * map-reduce:
 *   1. map:    pack reviews into batches that fit `inputQuota` (checked with
 *              `measureInputUsage()`), and summarize each batch into key points.
 *   2. reduce: join the partial summaries. If they still don't fit, summarize
 *              them again in batches. Then write the final summary, streaming.
 */

/** Background that applies to every call. Sent once, at create(). */
export const SHARED_CONTEXT =
  'Customer reviews of the "Brisa Pro" wireless earbuds, sold by a small online shop. ' +
  'Each review starts with its star rating out of 5. Reviews are mostly in Spanish, some in English.';

const MAP_CONTEXT = 'A batch of reviews, separated by blank lines. Keep recurring problems and praise; ignore one-off details.';
const REDUCE_CONTEXT = 'Partial summaries of different batches of reviews of the same product, separated by blank lines.';

const SEPARATOR = '\n\n';

/** Leave room for whatever the browser adds around the input (shared context, instructions). */
const QUOTA_SAFETY = 0.9;
const MAX_REDUCE_ROUNDS = 3;

/** Options shared by every summarizer this module creates. */
export function baseOptions(outputLanguage) {
  return {
    expectedInputLanguages: ['es', 'en'],
    expectedContextLanguages: ['en'],
    outputLanguage,
  };
}

/** Batch summaries: as much detail as the API allows, no Markdown to strip later. */
export function mapOptions(outputLanguage) {
  return { ...baseOptions(outputLanguage), type: 'key-points', length: 'long', format: 'plain-text' };
}

export function isSummarizerSupported() {
  return 'Summarizer' in self;
}

/**
 * Returns 'unsupported' when the API doesn't exist, or one of the
 * `availability()` values: 'unavailable' | 'downloadable' | 'downloading' | 'available'.
 * Pass the same core options you'll pass to create().
 */
export async function getAvailability(options) {
  if (!isSummarizerSupported()) return 'unsupported';
  try {
    return await Summarizer.availability(options);
  } catch {
    return 'unavailable';
  }
}

const cache = new Map();

/**
 * One summarizer per set of options. If the model still has to be downloaded,
 * call this from a click: `create()` needs user activation in that case.
 */
export function getSummarizer(options, { onProgress } = {}) {
  const key = JSON.stringify(options);
  if (!cache.has(key)) {
    const promise = Summarizer.create({
      ...options,
      sharedContext: SHARED_CONTEXT,
      // No `signal` here: the instance is cached and shared across runs.
      // Stopping a run aborts its summarize() calls instead.
      monitor(m) {
        // `loaded` is a fraction between 0 and 1 (`total` is always 1).
        m.addEventListener('downloadprogress', (e) => onProgress?.(e.loaded));
      },
    }).catch((error) => {
      cache.delete(key); // allow a retry, e.g. after a click
      throw error;
    });
    cache.set(key, promise);
  }
  return cache.get(key);
}

/** The text the model sees for one review. */
export function formatReview({ rating, text }) {
  return `${rating}/5 stars. ${text}`;
}

const isQuotaError = (error) => error?.name === 'QuotaExceededError';

/**
 * Splits `texts` into batches whose joined text fits the summarizer's quota.
 *
 * Measuring every review would mean one model round-trip each, so it measures
 * a sample to estimate tokens per character, packs greedily with that
 * estimate, and then checks each batch with a real `measureInputUsage()`. A
 * batch that doesn't fit is split in half until it does.
 */
export async function packBatches(summarizer, texts, { context, signal } = {}) {
  const budget = Math.floor(summarizer.inputQuota * QUOTA_SAFETY);
  const measure = (text) => summarizer.measureInputUsage(text, { context, signal });

  const sample = texts.slice(0, 20).join(SEPARATOR);
  const perChar = (await measure(sample)) / Math.max(sample.length, 1);

  const estimated = [];
  let current = [];
  let chars = 0;
  for (const text of texts) {
    const added = text.length + SEPARATOR.length;
    if (current.length && (chars + added) * perChar > budget) {
      estimated.push(current);
      current = [];
      chars = 0;
    }
    current.push(text);
    chars += added;
  }
  if (current.length) estimated.push(current);

  async function fit(batch) {
    const usage = await measure(batch.join(SEPARATOR));
    if (usage <= budget) return [batch];
    if (batch.length === 1) {
      // One text alone is too long: keep the part that fits.
      const keep = Math.floor((batch[0].length * budget) / usage);
      return [[batch[0].slice(0, keep)]];
    }
    const mid = Math.ceil(batch.length / 2);
    return [...(await fit(batch.slice(0, mid))), ...(await fit(batch.slice(mid)))];
  }

  const batches = [];
  for (const batch of estimated) batches.push(...(await fit(batch)));
  return { batches, budget, perChar };
}

/**
 * Summarizes each batch. If the browser still says a batch is too big
 * (`QuotaExceededError`), it splits that batch and tries again.
 */
async function summarizeBatches(summarizer, batches, { context, signal, onBatch }) {
  const summaries = [];
  const queue = [...batches];
  let done = 0;
  while (queue.length) {
    const batch = queue.shift();
    try {
      const summary = await summarizer.summarize(batch.join(SEPARATOR), { context, signal });
      summaries.push(summary.trim());
      onBatch?.({ done: ++done, total: done + queue.length, size: batch.length, summary });
    } catch (error) {
      if (!isQuotaError(error) || batch.length === 1) throw error;
      const mid = Math.ceil(batch.length / 2);
      queue.unshift(batch.slice(0, mid), batch.slice(mid));
    }
  }
  return summaries;
}

/**
 * The whole pipeline.
 *
 * @param {Array<{ rating: number, text: string }>} reviews
 * @param {object} options
 * @param {{ type: string, length: string }} options.final   Options for the summary the user sees.
 * @param {'es' | 'en'} options.outputLanguage
 * @param {(event: object) => void} [options.onEvent]       Progress: 'plan', 'batch', 'reduce', 'chunk'.
 * @param {(fraction: number) => void} [options.onDownloadProgress]
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<{ summary: string, rounds: number, calls: number }>}
 */
export async function summarizeReviews(reviews, { final, outputLanguage, onEvent, onDownloadProgress, signal }) {
  // Must be the first await of the click handler: it may need user activation.
  // Once this create() resolves, the model is on the device, so the second
  // create() below doesn't need activation anymore.
  const mapper = await getSummarizer(mapOptions(outputLanguage), { onProgress: onDownloadProgress });
  const finalizer = await getSummarizer({ ...baseOptions(outputLanguage), ...final, format: 'markdown' });
  signal?.throwIfAborted();

  let texts = reviews.map(formatReview);
  let context = MAP_CONTEXT;
  let rounds = 0;
  let calls = 0;

  // Map, then reduce until the partial summaries fit in one final call.
  while (true) {
    const joined = texts.join(SEPARATOR);
    const usage = await finalizer.measureInputUsage(joined, { context, signal });
    const budget = Math.floor(finalizer.inputQuota * QUOTA_SAFETY);
    if (usage <= budget) break;

    if (rounds >= MAX_REDUCE_ROUNDS) {
      throw new Error(`Still too long after ${rounds} rounds (${usage} > ${budget}).`);
    }

    const plan = await packBatches(mapper, texts, { context, signal });
    onEvent?.({ type: rounds === 0 ? 'plan' : 'reduce', round: rounds + 1, inputs: texts.length, usage, quota: finalizer.inputQuota, batches: plan.batches.length });

    const summaries = await summarizeBatches(mapper, plan.batches, {
      context,
      signal,
      onBatch: (e) => onEvent?.({ type: 'batch', round: rounds + 1, ...e }),
    });
    calls += summaries.length;

    if (summaries.length >= texts.length) {
      throw new Error('Batching made no progress: every input needed its own batch.');
    }

    texts = summaries;
    context = REDUCE_CONTEXT;
    rounds++;
  }

  // The final call, streamed. Each chunk is new text, so append it.
  onEvent?.({ type: 'final', inputs: texts.length, rounds, quota: finalizer.inputQuota });
  let summary = '';
  for await (const chunk of finalizer.summarizeStreaming(texts.join(SEPARATOR), { context, signal })) {
    summary += chunk;
    onEvent?.({ type: 'chunk', summary });
  }
  calls++;

  return { summary, rounds, calls };
}

/** Numbers come from your data, not from the model. */
export function ratingStats(reviews) {
  const counts = [0, 0, 0, 0, 0];
  for (const { rating } of reviews) counts[rating - 1]++;
  const average = reviews.reduce((sum, r) => sum + r.rating, 0) / Math.max(reviews.length, 1);
  return { count: reviews.length, average, counts };
}
