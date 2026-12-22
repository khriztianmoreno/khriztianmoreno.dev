/**
 * Hybrid routing for the Writer API: who writes this description?
 *
 *   1. The native Writer API, if this browser has it and the model is usable.
 *   2. The official Writer polyfill on top of the Prompt API (LanguageModel),
 *      the path Chrome recommends now that it plans to remove the Writer API.
 *   3. A cloud backend, only if the user allowed it.
 *   4. Nobody: the feature steps aside and the user writes it by hand.
 *
 * A tier is a plain object:
 *
 *   {
 *     id, label,
 *     kind: 'on-device' | 'cloud',
 *     availability(options) → 'unsupported' | 'unavailable' | 'disabled'
 *                            | 'downloadable' | 'downloading' | 'available',
 *     create(options) → Promise<writer>,   // same surface as a Writer
 *   }
 *
 * Nothing in here touches the DOM.
 */
import { breaksInstance, canFallBack, createWriterCache, isAbortError, writeText } from './writer-core.js';

const NEEDS_DOWNLOAD = new Set(['downloadable', 'downloading']);

// --- Tiers --------------------------------------------------------------------

/** `availability()` that never rejects: a rejection means "unavailable". */
async function safeAvailability(api, options) {
  try {
    return await api.availability(options);
  } catch {
    return 'unavailable';
  }
}

/**
 * Tier 1. `getWriter()` returns the NATIVE `Writer`, or null. Capture it
 * before loading the polyfill: once installed, the polyfill is `self.Writer`.
 */
export function nativeWriterTier({ getWriter }) {
  return {
    id: 'native',
    label: 'Native Writer API',
    kind: 'on-device',
    async availability(options) {
      const Writer = getWriter();
      return Writer ? safeAvailability(Writer, options) : 'unsupported';
    },
    create: (options) => getWriter().create(options),
  };
}

/**
 * Tier 2. The polyfill only makes sense where `LanguageModel` exists: it's
 * backed exclusively by it and reports "unavailable" otherwise. So it is
 * loaded lazily, and only then. `loadPolyfill()` resolves to the polyfill's
 * `Writer` class.
 */
export function promptApiTier({ getLanguageModel, loadPolyfill }) {
  let loading = null;
  const polyfill = () => {
    loading ??= loadPolyfill().catch((error) => {
      loading = null; // let a later check retry (e.g. the CDN was down)
      throw error;
    });
    return loading;
  };
  return {
    id: 'prompt-api',
    label: 'Writer polyfill on the Prompt API',
    kind: 'on-device',
    async availability(options) {
      if (!getLanguageModel()) return 'unsupported';
      try {
        return await safeAvailability(await polyfill(), options);
      } catch {
        return 'unavailable';
      }
    },
    create: async (options) => (await polyfill()).create(options),
  };
}

/**
 * Tier 3. `backend.create(options)` returns a writer-like object that calls
 * your server or Firebase AI Logic. `allowed()` is the user's consent: the
 * notes leave the device on this tier.
 */
export function cloudTier({ backend, allowed, label = 'Cloud' }) {
  return {
    id: 'cloud',
    label,
    kind: 'cloud',
    async availability() {
      return allowed() ? 'available' : 'disabled';
    },
    create: (options) => backend.create(options),
  };
}

// --- Routing ------------------------------------------------------------------

/**
 * Asks every tier, in order, and ranks the usable ones: tiers that are ready
 * now first, then tiers that would need a model download. A request is never
 * blocked on a multi-gigabyte download when another allowed tier can answer
 * now; `pendingDownload` names the on-device tier the user could download.
 */
export async function routeTiers(tiers, options, { skip = () => false } = {}) {
  const report = [];
  for (const tier of tiers) {
    const state = skip(tier) ? 'disabled' : await tier.availability(options);
    report.push({ tier, state });
  }
  const ready = report.filter((r) => r.state === 'available');
  const later = report.filter((r) => NEEDS_DOWNLOAD.has(r.state));
  const candidates = [...ready, ...later];
  const chosen = candidates[0] ?? null;
  const pendingDownload =
    report.find((r) => r.tier.kind === 'on-device' && NEEDS_DOWNLOAD.has(r.state) && r !== chosen) ?? null;
  return { report, candidates, chosen, pendingDownload };
}

// --- Metrics ------------------------------------------------------------------

/** Counters per tier. `simulated` marks numbers that come from a simulation. */
export function createMetrics() {
  const tiers = {};
  const totals = { fallbacks: 0, evictions: 0, noAi: 0 };
  const forTier = (id) => (tiers[id] ??= { ok: 0, failed: 0, lastMs: null, lastFirstChunkMs: null, simulated: false });
  return {
    success(id, { ms, firstChunkMs, simulated = false }) {
      const t = forTier(id);
      t.ok += 1;
      t.lastMs = Math.round(ms);
      t.lastFirstChunkMs = firstChunkMs == null ? null : Math.round(firstChunkMs);
      t.simulated = simulated;
    },
    failure(id) {
      forTier(id).failed += 1;
    },
    fallback() {
      totals.fallbacks += 1;
    },
    eviction() {
      totals.evictions += 1;
    },
    noAi() {
      totals.noAi += 1;
    },
    snapshot() {
      return structuredClone({ tiers, ...totals });
    },
  };
}

// --- The hybrid writer ---------------------------------------------------------

/**
 * One request at a time, routed across tiers, with fallback.
 *
 *   const hybrid = createHybridWriter({ tiers, metrics });
 *   const result = await hybrid.run({ task, options, context, onChunk });
 *
 * `run()` never rejects. It resolves to one of:
 * - `{ status: 'done', output, tier, attempts }`
 * - `{ status: 'stopped', output, tier }`: `stop()` was called.
 * - `{ status: 'superseded' }`: a newer `run()` started; ignore this one.
 * - `{ status: 'no-ai', attempts }`: no tier could answer.
 * - `{ status: 'error', error, tier, attempts }`
 *
 * On a failure, the request goes to the next candidate only if nothing was
 * streamed to the user yet (two models' text never gets spliced together)
 * and the error allows it (`canFallBack`). A failure that can break the
 * instance destroys it, so the next call creates a fresh one.
 *
 * Options:
 * - `skip(tier)`: true to leave a tier out (the demo's "simulate" switches).
 * - `beforeCall(tier)`: runs right before each call; the demo uses it to
 *   inject a failure.
 * - `isSimulated(tier)`: marks that tier's metrics as simulated.
 */
export function createHybridWriter({
  tiers,
  metrics = createMetrics(),
  maxEntries = 3,
  skip = () => false,
  beforeCall = () => {},
  isSimulated = () => false,
  now = () => performance.now(),
}) {
  const caches = new Map(tiers.map((tier) => [tier.id, createWriterCache({ create: tier.create, maxEntries })]));
  let controller = null;
  let runId = 0;

  const route = (options) => routeTiers(tiers, options, { skip });

  async function run({ task, options, context, stream = true, onChunk, onProgress, onAttempt }) {
    controller?.abort();
    const current = new AbortController();
    controller = current;
    const id = ++runId;
    const attempts = [];
    let shown = '';
    let tier = null;

    try {
      const { candidates } = await route(options);
      for (const candidate of candidates) {
        tier = candidate.tier;
        if (id !== runId) return { status: 'superseded' };
        onAttempt?.(tier, candidate.state);
        const startedAt = now();
        let firstChunkAt = null;
        try {
          const writer = await caches.get(tier.id).get(options, { onProgress: (f) => onProgress?.(tier, f) });
          await beforeCall(tier);
          const writeStartedAt = now();
          const output = await writeText(writer, task, {
            context,
            stream,
            signal: current.signal,
            onChunk(chunk, soFar) {
              firstChunkAt ??= now();
              shown = soFar;
              if (id === runId) onChunk?.(chunk, soFar, tier);
            },
          });
          if (id !== runId) return { status: 'superseded' };
          metrics.success(tier.id, {
            ms: now() - startedAt,
            firstChunkMs: stream && firstChunkAt != null ? firstChunkAt - writeStartedAt : null,
            simulated: isSimulated(tier),
          });
          return { status: 'done', output, tier, attempts };
        } catch (error) {
          if (id !== runId) return { status: 'superseded' };
          if (isAbortError(error) || current.signal.aborted) return { status: 'stopped', output: shown, tier };
          metrics.failure(tier.id);
          if (breaksInstance(error) && caches.get(tier.id).evict(options)) metrics.eviction();
          attempts.push({ tier, error });
          if (shown || !canFallBack(error)) return { status: 'error', error, tier, attempts };
          metrics.fallback();
        }
      }
      metrics.noAi();
      return { status: 'no-ai', attempts };
    } finally {
      if (id === runId) controller = null;
    }
  }

  return {
    route,
    run,
    /**
     * Creates (and so downloads) the writer of one tier without writing
     * anything. Call it from a click: a download needs a user activation.
     */
    prepare(tierId, options, { onProgress } = {}) {
      return caches.get(tierId).get(options, { onProgress });
    },
    stop() {
      controller?.abort();
    },
    get running() {
      return controller !== null;
    },
    cacheSize(tierId) {
      return caches.get(tierId).size;
    },
    destroyAll() {
      for (const cache of caches.values()) cache.destroyAll();
    },
  };
}
