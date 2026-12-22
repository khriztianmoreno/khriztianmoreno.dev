/**
 * The Writer API part, with no idea of where the writer comes from.
 *
 * Everything here works the same with a native `Writer`, with the official
 * polyfill (`writer-rewriter-polyfills`, backed by the Prompt API), or with
 * any object that has the same surface (`write()`, `writeStreaming()`,
 * `destroy()`), like the simulated writers and the cloud adapter.
 *
 * Nothing in here touches the DOM, so it can be tested with fakes.
 */

export const TONES = ['formal', 'neutral', 'casual'];
export const LENGTHS = ['short', 'medium', 'long'];

/**
 * The shop's description field is plain text. Always pass `format`: the spec
 * default is "markdown", and the official polyfill defaults to "plain-text".
 */
export const FORMAT = 'plain-text';

/** Spanish in, Spanish context, Spanish out. */
export const LANGUAGE_OPTIONS = Object.freeze({
  expectedInputLanguages: ['es'],
  expectedContextLanguages: ['es'],
  outputLanguage: 'es',
});

/** Background for every description. Fixed per instance, like tone and length. */
export const SHARED_CONTEXT =
  'Tienda en línea de una cooperativa de tejedoras de Otavalo, Ecuador. La leen turistas y clientes de otras ciudades.';

// --- Options ------------------------------------------------------------------

/**
 * The options `availability()` and `create()` share. Tone and length are
 * fixed when the writer is created: per call, the spec only accepts
 * `context` and `signal`.
 */
export function coreOptions({ tone = 'neutral', length = 'short' } = {}, languages = LANGUAGE_OPTIONS) {
  if (!TONES.includes(tone)) throw new TypeError(`Unknown tone: ${tone}`);
  if (!LENGTHS.includes(length)) throw new TypeError(`Unknown length: ${length}`);
  return { tone, length, format: FORMAT, ...languages };
}

/** A stable cache key: same options in any property order, same key. */
export function optionsKey(options, sharedContext = '') {
  const sorted = (list) => (list ? [...list].sort() : null);
  return JSON.stringify([
    options.tone ?? 'neutral',
    options.format ?? 'markdown',
    options.length ?? 'short',
    sorted(options.expectedInputLanguages),
    sorted(options.expectedContextLanguages),
    options.outputLanguage ?? null,
    sharedContext,
  ]);
}

// --- One writer per option combination ---------------------------------------

/**
 * Caches writer *promises* by options, so two clicks share one `create()`.
 * A failed `create()` leaves the cache so the next click can retry; past
 * `maxEntries`, the least recently used writer is destroyed. `evict()`
 * destroys one entry, for a writer that failed at runtime.
 *
 * `create(options)` is called synchronously from `get()`, so when `get()` is
 * called from a click, `create()` runs in the click's task.
 */
export function createWriterCache({ create, sharedContext = SHARED_CONTEXT, maxEntries = 3 } = {}) {
  const entries = new Map();
  const destroyLater = (promise) =>
    promise.then(
      (writer) => writer?.destroy?.(),
      () => {},
    );

  function trim() {
    while (entries.size > maxEntries) {
      const [key, promise] = entries.entries().next().value;
      entries.delete(key);
      destroyLater(promise);
    }
  }

  return {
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
        if (entries.get(key) === promise) entries.delete(key);
        throw error;
      });
      entries.set(key, promise);
      trim();
      return promise;
    },
    /** Destroys and forgets the writer for these options. Returns whether there was one. */
    evict(options) {
      const key = optionsKey(options, sharedContext);
      const promise = entries.get(key);
      if (!promise) return false;
      entries.delete(key);
      destroyLater(promise);
      return true;
    },
    has(options) {
      return entries.has(optionsKey(options, sharedContext));
    },
    get size() {
      return entries.size;
    },
    destroyAll() {
      for (const promise of entries.values()) destroyLater(promise);
      entries.clear();
    },
  };
}

// --- Writing ------------------------------------------------------------------

export const isAbortError = (error) => error?.name === 'AbortError';

/** A promise that rejects when `signal` aborts. Never resolves. */
function whenAborted(signal) {
  const promise = new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  promise.catch(() => {});
  return promise;
}

/**
 * Writes from `task` and resolves to the full text.
 *
 * - `stream: true` uses `writeStreaming()` and calls `onChunk(chunk, soFar)`
 *   for every piece. Chunks are deltas: new text to append.
 * - `stream: false` uses `write()` and calls `onChunk` once at the end.
 * - Only `context` and `signal` go to the call. Anything else is ignored by
 *   a native writer (per the spec), so it never goes there.
 */
export async function writeText(writer, task, { context, signal, stream = true, onChunk } = {}) {
  signal?.throwIfAborted();
  if (!task.trim()) return '';
  const callOptions = context ? { context, signal } : { signal };

  if (!stream) {
    const output = await writer.write(task, callOptions);
    onChunk?.(output, output);
    return output;
  }

  const reader = writer.writeStreaming(task, callOptions).getReader();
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

// --- Errors -------------------------------------------------------------------

/**
 * Errors after which the same request may go to the next tier, as long as
 * nothing has been shown to the user yet. Not on the list:
 * - AbortError: the user stopped it.
 * - NotReadableError: the output was filtered as harmful. Asking another
 *   model until one says yes would defeat the filter.
 */
const FALLBACK_ERRORS = new Set([
  'UnknownError',
  'InvalidStateError',
  'OperationError',
  'NotSupportedError',
  'NotAllowedError',
  'QuotaExceededError',
  'NetworkError',
  'TypeError', // fetch() failing in a cloud backend
]);

export function canFallBack(error) {
  return FALLBACK_ERRORS.has(error?.name);
}

/**
 * Errors that can leave a cached writer broken, so it gets destroyed and
 * recreated on the next call. Validation-type errors (too long, unsupported
 * language, filtered output) don't break the instance.
 */
export function breaksInstance(error) {
  return ['UnknownError', 'InvalidStateError', 'OperationError'].includes(error?.name);
}

/**
 * A message for the errors the spec lists for writing. Check `error.name`,
 * never `instanceof QuotaExceededError`: the official polyfill replaces the
 * global `QuotaExceededError` with `DOMException` when it installs itself.
 */
export function describeError(error) {
  switch (error?.name) {
    case 'QuotaExceededError': {
      const { requested, quota } = error;
      return Number.isFinite(requested) && Number.isFinite(quota)
        ? `The notes are too long for this writer: they need ${requested} units of input and it takes ${quota}.`
        : 'The notes are too long for this writer.';
    }
    case 'NotAllowedError':
      return 'The browser refused: the model download needs an interaction with the page first, or writing is disabled by the user or by policy.';
    case 'NotSupportedError':
      return "This writer doesn't support these options or languages here.";
    case 'NotReadableError':
      return 'The output was filtered (flagged as harmful or nonsensical). Change the notes and try again.';
    case 'InvalidStateError':
      return 'This writer was destroyed. Try again to create a new one.';
    case 'AbortError':
      return 'Stopped.';
    case 'TypeError':
      return `The request failed: ${error.message}`;
    default:
      return `${error?.name ?? 'Error'}: ${error?.message ?? String(error)}`;
  }
}
