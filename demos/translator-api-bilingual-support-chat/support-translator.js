/**
 * Reusable helpers: real-time bilingual customer support with Chrome's
 * built-in Language Detector and Translator APIs, entirely on-device.
 *
 *   incoming: detect the customer's language → translate into the agent's language
 *   outgoing: translate the agent's reply → into the customer's language
 *
 * Nothing in here touches the DOM, so it can be tested with fake
 * `LanguageDetector` / `Translator` objects.
 */

/** The language the support agents read and write. */
export const AGENT_LANGUAGE = 'es';

/**
 * Below this confidence, a detection isn't trusted and the message inherits
 * the conversation's language instead. A heuristic of mine, not a value from
 * the docs (the explainer's example uses 0.4 to decide whether to translate).
 */
export const DEFAULT_MIN_CONFIDENCE = 0.7;

/** Above this many characters, check `inputQuota` before translating. */
export const LONG_TEXT_CHARS = 1000;

/** Above this many characters, stream the translation when the caller wants chunks. */
export const STREAMING_CHARS = 400;

// --- Feature detection and availability ------------------------------------

export function isTranslatorSupported() {
  return 'Translator' in self;
}

export function isLanguageDetectorSupported() {
  return 'LanguageDetector' in self;
}

/** 'unsupported', or one of 'unavailable' | 'downloadable' | 'downloading' | 'available'. */
export async function getDetectorAvailability() {
  if (!isLanguageDetectorSupported()) return 'unsupported';
  try {
    return await LanguageDetector.availability();
  } catch {
    return 'unavailable';
  }
}

/**
 * Availability of one translation direction. Chrome reports every pair as
 * "downloadable" until this site creates a translator for it (to hide which
 * language packs the user has), so "downloadable" doesn't mean a download
 * will actually happen. It does mean create() will need a user click.
 */
export async function getPairAvailability(sourceLanguage, targetLanguage) {
  if (!isTranslatorSupported()) return 'unsupported';
  try {
    return await Translator.availability({ sourceLanguage, targetLanguage });
  } catch {
    return 'unavailable'; // e.g. an invalid language tag
  }
}

// --- Language tags -----------------------------------------------------------

/** 'pt-BR' → 'pt'. */
export function primaryLanguage(tag) {
  return String(tag ?? '').toLowerCase().split('-')[0];
}

/** Same language for the purposes of "does this need translating?". */
export function sameLanguage(a, b) {
  return Boolean(a && b) && primaryLanguage(a) === primaryLanguage(b);
}

/**
 * The detector can return romanized tags such as 'ar-Latn' or 'hi-Latn'
 * (Arabic or Hindi written in Latin letters). A translator for 'ar' expects
 * Arabic script, so those aren't treated as translatable.
 */
export function toTranslatableLanguage(tag) {
  if (!tag || tag === 'und') return null;
  if (/-latn\b/i.test(tag)) return null;
  return tag;
}

/** "👍", "!!!", "123": nothing to translate. */
export function hasWords(text) {
  return /\p{L}/u.test(text);
}

// --- Language detection --------------------------------------------------------

let detectorPromise = null;

/**
 * One detector for the whole page. If the model must be downloaded, the first
 * call has to happen inside a click handler (user activation).
 */
export function getLanguageDetector({ onProgress } = {}) {
  if (!isLanguageDetectorSupported()) return Promise.resolve(null);

  detectorPromise ??= LanguageDetector.create({
    monitor(m) {
      m.addEventListener('downloadprogress', (e) => onProgress?.(e.loaded));
    },
  }).catch((error) => {
    detectorPromise = null; // allow a retry after another click
    throw error;
  });

  return detectorPromise;
}

/**
 * Decides which language a message is in. Pure, so it's easy to test.
 *
 * - A confident, translatable detection wins: source 'detected'.
 * - Otherwise ("ok", "hola", "👍", mixed languages) the message inherits the
 *   conversation's language: source 'conversation'.
 * - With no conversation language yet: source 'unknown', and the UI asks.
 */
export function pickLanguage(results, { minConfidence = DEFAULT_MIN_CONFIDENCE, conversationLanguage = null } = {}) {
  const top = results?.find((r) => r.detectedLanguage && r.detectedLanguage !== 'und') ?? null;
  const translatable = toTranslatableLanguage(top?.detectedLanguage);

  if (top && translatable && top.confidence >= minConfidence) {
    return { language: translatable, source: 'detected', top };
  }
  if (conversationLanguage) {
    return { language: conversationLanguage, source: 'conversation', top };
  }
  return { language: null, source: 'unknown', top };
}

/**
 * What to do with an incoming message, given the decision above:
 * 'nothing' (no letters), 'unclear', 'same' (no translation needed) or 'translate'.
 */
export function planIncoming(decision, text, agentLanguage = AGENT_LANGUAGE) {
  if (!hasWords(text)) return 'nothing';
  if (!decision.language) return 'unclear';
  if (sameLanguage(decision.language, agentLanguage)) return 'same';
  // Unsure, but the best guess is the agent's own language ("hola" in a
  // Portuguese chat): showing the original costs nothing, a wrong translation does.
  if (decision.source !== 'detected' && sameLanguage(decision.top?.detectedLanguage, agentLanguage)) return 'same';
  return 'translate';
}

/**
 * The conversation's language after this message. Only confident detections
 * move it, and a confident detection of the agent's own language doesn't
 * replace an existing one: "Hi, mi pedido no ha llegado yet" from a customer
 * who has been writing in Portuguese shouldn't switch the replies to Spanish.
 */
export function nextConversationLanguage(current, decision, agentLanguage = AGENT_LANGUAGE) {
  if (decision.source !== 'detected') return current;
  if (current && sameLanguage(decision.language, agentLanguage)) return current;
  return decision.language;
}

/** Detects and decides in one go. Messages with no letters skip the model. */
export async function detectMessageLanguage(detector, text, { minConfidence, conversationLanguage, signal } = {}) {
  if (!detector || !hasWords(text)) {
    return pickLanguage([], { minConfidence, conversationLanguage });
  }
  const results = await detector.detect(text, { signal });
  return pickLanguage(results, { minConfidence, conversationLanguage });
}

// --- Translators: one per direction, cached ------------------------------------

const translators = new Map();

export function pairKey(sourceLanguage, targetLanguage) {
  return `${sourceLanguage.toLowerCase()}→${targetLanguage.toLowerCase()}`;
}

/**
 * A translator only goes one way: 'pt'→'es' and 'es'→'pt' are two objects.
 * Each create() may download a language pack, so cache the promise per
 * direction. If it may download, call this before any `await` in the click
 * handler: create() needs (and consumes) the user activation.
 */
export function getTranslator(sourceLanguage, targetLanguage, { onProgress } = {}) {
  const key = pairKey(sourceLanguage, targetLanguage);
  if (!translators.has(key)) {
    const promise = Translator.create({
      sourceLanguage,
      targetLanguage,
      monitor(m) {
        m.addEventListener('downloadprogress', (e) => onProgress?.(e.loaded));
      },
    }).catch((error) => {
      translators.delete(key); // NotAllowedError, NetworkError…: let the next click retry
      throw error;
    });
    translators.set(key, promise);
  }
  return translators.get(key);
}

/** The cached translator for a direction, or null. Never creates (and never downloads). */
export function getCachedTranslator(sourceLanguage, targetLanguage) {
  return translators.get(pairKey(sourceLanguage, targetLanguage)) ?? null;
}

/** Directions with a translator created (or being created) in this page. */
export function cachedPairs() {
  return [...translators.keys()];
}

/** Frees every translator (e.g. when the chat closes). Language packs stay on disk. */
export async function destroyTranslators() {
  const pending = [...translators.values()];
  translators.clear();
  for (const promise of pending) {
    try {
      (await promise).destroy();
    } catch {
      // it never got created
    }
  }
}

/**
 * Can this direction be used right now without a click? True if this page
 * already has the translator, or availability() says "available" (which, in
 * Chrome, means this site created that pair before).
 */
export async function canTranslateWithoutClick(sourceLanguage, targetLanguage) {
  if (getCachedTranslator(sourceLanguage, targetLanguage)) return true;
  return (await getPairAvailability(sourceLanguage, targetLanguage)) === 'available';
}

// --- Translating ---------------------------------------------------------------

/** Sentences, with Intl.Segmenter when available. */
export function splitSentences(text, language) {
  if (typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(language, { granularity: 'sentence' });
    return [...segmenter.segment(text)].map((s) => s.segment).filter((s) => s.trim());
  }
  return text.split(/(?<=[.!?…])\s+/).filter((s) => s.trim());
}

/**
 * Groups sentences into pieces that fit `inputQuota`, measuring each piece.
 * A single sentence that's still too long goes on its own and may fail.
 */
export async function packForQuota(translator, sentences, { signal } = {}) {
  const quota = translator.inputQuota;
  const pieces = [];
  let current = '';
  for (const sentence of sentences) {
    const candidate = current + sentence;
    if (current && (await translator.measureInputUsage(candidate, { signal })) > quota) {
      pieces.push(current);
      current = sentence;
    } else {
      current = candidate;
    }
  }
  if (current) pieces.push(current);
  return pieces;
}

/**
 * Translates one message.
 *
 * - Short text: a single translate(). No measuring: measureInputUsage() is a
 *   round trip of its own, and chat messages are tiny.
 * - Long text: measure first, and split into sentence groups if it's over
 *   `inputQuota` (which can be Infinity).
 * - A QuotaExceededError anyway → split and retry once.
 * - With `onChunk` and long text: translateStreaming(), chunk by chunk.
 */
export async function translateText(translator, text, { signal, onChunk } = {}) {
  if (!hasWords(text)) return text;

  try {
    if (text.length > LONG_TEXT_CHARS && Number.isFinite(translator.inputQuota)) {
      const usage = await translator.measureInputUsage(text, { signal });
      if (usage > translator.inputQuota) return await translateInPieces(translator, text, { signal, onChunk });
    }
    return await translateWhole(translator, text, { signal, onChunk });
  } catch (error) {
    if (error?.name !== 'QuotaExceededError') throw error;
    return translateInPieces(translator, text, { signal, onChunk });
  }
}

async function translateWhole(translator, text, { signal, onChunk }) {
  if (!onChunk || text.length < STREAMING_CHARS) return translator.translate(text, { signal });

  let translated = '';
  for await (const chunk of translator.translateStreaming(text, { signal })) {
    translated += chunk;
    onChunk(translated);
  }
  return translated;
}

async function translateInPieces(translator, text, { signal, onChunk }) {
  const sentences = splitSentences(text, translator.sourceLanguage);
  const pieces = await packForQuota(translator, sentences, { signal });
  // Translations run one after another anyway ("processed sequentially"),
  // so a for…of loop costs nothing compared to Promise.all.
  const done = [];
  for (const piece of pieces) {
    done.push(await translator.translate(piece, { signal }));
    onChunk?.(done.join(' '));
  }
  return done.join(' ');
}
