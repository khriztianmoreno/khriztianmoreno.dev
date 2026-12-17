/**
 * Reusable helpers for Chrome's built-in Rewriter API (Gemini Nano):
 * rewrite text the user already wrote, entirely on-device.
 *
 * - Availability that takes the options into account (tone, length, format
 *   and languages all change the answer).
 * - A cache with one rewriter per option combination: tone, length, format,
 *   languages and sharedContext are fixed when the rewriter is created, so
 *   changing any of them means another instance.
 * - `rewriteText()`: `rewrite()` or `rewriteStreaming()` behind one call,
 *   with an AbortSignal that also stops a stream that's mid-read.
 * - `createRewriteSession()`: one rewrite at a time. Starting a new one
 *   aborts the previous one, and results from a superseded run never reach
 *   the UI.
 *
 * Nothing in here touches the DOM, so it can be tested with a fake
 * `Rewriter`.
 */

export const TONES = ['as-is', 'more-formal', 'more-casual'];
export const LENGTHS = ['as-is', 'shorter', 'longer'];
export const FORMATS = ['as-is', 'plain-text', 'markdown'];

/**
 * Spanish in, Spanish context, Spanish out. The explainer strongly
 * recommends setting `outputLanguage`: without it, the output follows the
 * input's language, and mixed or undetectable input may be rejected.
 */
export const LANGUAGE_OPTIONS = Object.freeze({
  expectedInputLanguages: ['es'],
  expectedContextLanguages: ['es'],
  outputLanguage: 'es',
});

/** Background for every rewrite in this demo. Fixed per instance, like tone. */
export const SHARED_CONTEXT =
  'Mensajes que escribe un maestro de obra en Colombia para clientes, proveedores y vecinos de la obra.';

// --- Options ------------------------------------------------------------------

/**
 * The options `availability()` and `create()` share. Every value defaults to
 * "as-is", like in the spec: a rewriter created with no options is asked to
 * keep tone, length, and format as they are.
 */
export function coreOptions({ tone = 'as-is', length = 'as-is', format = 'as-is' } = {}, languages = LANGUAGE_OPTIONS) {
  if (!TONES.includes(tone)) throw new TypeError(`Unknown tone: ${tone}`);
  if (!LENGTHS.includes(length)) throw new TypeError(`Unknown length: ${length}`);
  if (!FORMATS.includes(format)) throw new TypeError(`Unknown format: ${format}`);
  return { tone, length, format, ...languages };
}

/** A stable cache key: same options in any property order, same key. */
export function optionsKey(options, sharedContext = '') {
  const sorted = (list) => (list ? [...list].sort() : null);
  return JSON.stringify([
    options.tone ?? 'as-is',
    options.length ?? 'as-is',
    options.format ?? 'as-is',
    sorted(options.expectedInputLanguages),
    sorted(options.expectedContextLanguages),
    options.outputLanguage ?? null,
    sharedContext,
  ]);
}

// --- Feature detection and availability --------------------------------------

export function isRewriterSupported() {
  return 'Rewriter' in globalThis;
}

/**
 * `'unsupported'` when the API doesn't exist; otherwise what
 * `Rewriter.availability(options)` says: `'unavailable'`, `'downloadable'`,
 * `'downloading'` or `'available'`. A rejection (e.g. an invalid language
 * tag) counts as `'unavailable'`.
 */
export async function checkAvailability(options = coreOptions()) {
  if (!isRewriterSupported()) return 'unsupported';
  try {
    return await globalThis.Rewriter.availability(options);
  } catch {
    return 'unavailable';
  }
}

// --- One rewriter per option combination -------------------------------------

/**
 * Caches rewriter *promises* by options, so two clicks in a row share one
 * `create()`. A failed `create()` leaves the cache, so the next click can
 * retry. Past `maxEntries`, the least recently used rewriter is destroyed.
 * That's safe here because the demo runs one rewrite at a time, always on
 * the most recently used instance.
 *
 * No `signal` is passed to `create()`: the instance outlives any single
 * rewrite. Stopping a rewrite aborts the rewrite, not the rewriter.
 */
export function createRewriterCache({
  sharedContext = SHARED_CONTEXT,
  maxEntries = 4,
  create = (options) => globalThis.Rewriter.create(options),
} = {}) {
  const entries = new Map();

  function evict() {
    while (entries.size > maxEntries) {
      const [key, promise] = entries.entries().next().value;
      entries.delete(key);
      promise.then(
        (rewriter) => rewriter.destroy?.(),
        () => {},
      );
    }
  }

  return {
    /**
     * The rewriter for these options, created on first use. If the model
     * still has to be downloaded, call this from a click handler before any
     * other await: `create()` needs a user activation in that case.
     * `onProgress(fraction)` gets 0…1 while the model downloads.
     */
    get(options, { onProgress } = {}) {
      const key = optionsKey(options, sharedContext);
      const cached = entries.get(key);
      if (cached) {
        entries.delete(key); // re-insert: the Map's order is the LRU order
        entries.set(key, cached);
        return cached;
      }
      let created;
      try {
        // Synchronously, in the caller's task: that's where the click lives.
        created = Promise.resolve(
          create({
            ...options,
            sharedContext,
            monitor(m) {
              m.addEventListener('downloadprogress', (e) => onProgress?.(e.loaded));
            },
          }),
        );
      } catch (error) {
        created = Promise.reject(error);
      }
      const promise = created.catch((error) => {
        if (entries.get(key) === promise) entries.delete(key); // let the next click retry
        throw error;
      });
      entries.set(key, promise);
      evict();
      return promise;
    },
    has(options) {
      return entries.has(optionsKey(options, sharedContext));
    },
    get size() {
      return entries.size;
    },
    /** Destroys every rewriter, e.g. on pagehide. */
    destroyAll() {
      for (const promise of entries.values()) {
        promise.then(
          (rewriter) => rewriter.destroy?.(),
          () => {},
        );
      }
      entries.clear();
    },
  };
}

// --- Rewriting ----------------------------------------------------------------

export const isAbortError = (error) => error?.name === 'AbortError';

/** A promise that rejects when `signal` aborts. Never resolves. */
function whenAborted(signal) {
  const promise = new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  promise.catch(() => {}); // nobody may be listening when it rejects
  return promise;
}

/**
 * Rewrites `text` and resolves to the full result.
 *
 * - `stream: true` uses `rewriteStreaming()` and calls
 *   `onChunk(chunk, textSoFar)` for every piece. Chunks are deltas: each one
 *   is new text to append, not the whole output so far.
 * - `stream: false` uses `rewrite()` and calls `onChunk` once at the end.
 * - `context` is per call; `signal` aborts the call (and a stream mid-read).
 * - Empty or blank input resolves to `''` without calling the model; the
 *   spec says the result of rewriting an empty string is an empty string.
 */
export async function rewriteText(rewriter, text, { context, signal, stream = true, onChunk } = {}) {
  signal?.throwIfAborted();
  if (!text.trim()) return '';
  const callOptions = context ? { context, signal } : { signal };

  if (!stream) {
    const output = await rewriter.rewrite(text, callOptions);
    onChunk?.(output, output);
    return output;
  }

  const reader = rewriter.rewriteStreaming(text, callOptions).getReader();
  const aborted = signal ? whenAborted(signal) : null;
  let output = '';
  try {
    while (true) {
      const { value, done } = await (aborted ? Promise.race([reader.read(), aborted]) : reader.read());
      if (done) break;
      output += value;
      onChunk?.(value, output);
    }
  } catch (error) {
    reader.cancel(error).catch(() => {});
    throw error;
  }
  return output;
}

/**
 * One rewrite at a time, for a UI with Rewrite, Regenerate, and Stop.
 *
 *   const session = createRewriteSession({ cache });
 *   const result = await session.run({ text, options, context, onChunk });
 *
 * `run()` resolves (never rejects) to one of:
 * - `{ status: 'done', output, text, options, context, rewriter }`
 * - `{ status: 'stopped', output }`: `stop()` was called; `output` is the
 *   partial text that arrived before it.
 * - `{ status: 'superseded' }`: a newer `run()` started; ignore this one.
 * - `{ status: 'error', error }`
 *
 * The rewriter is fetched first, so when `run()` is called from a click, the
 * `create()` that may download the model still has the user activation.
 */
export function createRewriteSession({ cache }) {
  let controller = null;
  let runId = 0;

  async function run({ text, options, context, stream = true, onChunk, onProgress }) {
    controller?.abort();
    const current = new AbortController();
    controller = current;
    const id = ++runId;
    let partial = '';
    try {
      const rewriter = await cache.get(options, { onProgress });
      const output = await rewriteText(rewriter, text, {
        context,
        stream,
        signal: current.signal,
        onChunk(chunk, soFar) {
          partial = soFar;
          if (id === runId) onChunk?.(chunk, soFar);
        },
      });
      if (id !== runId) return { status: 'superseded' };
      return { status: 'done', output, text, options, context, rewriter };
    } catch (error) {
      if (id !== runId) return { status: 'superseded' };
      if (isAbortError(error) || current.signal.aborted) return { status: 'stopped', output: partial };
      return { status: 'error', error };
    } finally {
      if (id === runId) controller = null;
    }
  }

  return {
    run,
    /** Aborts the rewrite in flight, if any. */
    stop() {
      controller?.abort();
    },
    get running() {
      return controller !== null;
    },
  };
}

// --- Errors -------------------------------------------------------------------

/**
 * A human-readable message for the errors the spec lists for rewriting.
 * `QuotaExceededError` carries `requested` and `quota` in the current spec;
 * older builds may throw a plain DOMException with that name and neither.
 */
export function describeError(error) {
  switch (error?.name) {
    case 'QuotaExceededError': {
      const { requested, quota } = error;
      return Number.isFinite(requested) && Number.isFinite(quota)
        ? `The text is too long for one rewrite: it needs ${requested} units of input and this rewriter takes ${quota}. Split it or shorten it first.`
        : 'The text is too long for one rewrite. Split it or shorten it first.';
    }
    case 'NotAllowedError':
      return 'Chrome refused: the model download needs a click on the page, or rewriting is disabled by the user or by policy.';
    case 'NotSupportedError':
      return "This combination of options or languages isn't supported here.";
    case 'NotReadableError':
      return 'Chrome filtered the output (it was flagged as harmful or nonsensical). Try different text or options.';
    case 'InvalidStateError':
      return 'This rewriter was destroyed. Try again to create a new one.';
    case 'AbortError':
      return 'Stopped.';
    default:
      return `${error?.name ?? 'Error'}: ${error?.message ?? String(error)}`;
  }
}
