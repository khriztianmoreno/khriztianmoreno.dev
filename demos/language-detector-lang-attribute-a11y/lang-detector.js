/**
 * Reusable helpers: detect the language of user-generated content with
 * Chrome's built-in Language Detector API and mirror it into the `lang`
 * attribute, so screen readers pronounce it with the right voice
 * (WCAG 3.1.2 Language of Parts).
 *
 * Everything here is progressive enhancement: if the API is missing, or the
 * detector isn't confident enough, the element keeps the language it inherits
 * from the page.
 */

/** Below this confidence, keep the inherited `lang`. Tune it for your content. */
export const DEFAULT_MIN_CONFIDENCE = 0.7;

export function isLanguageDetectorSupported() {
  return 'LanguageDetector' in self;
}

/**
 * Returns 'unsupported' when the API doesn't exist, or one of the
 * `availability()` values: 'unavailable' | 'downloadable' | 'downloading' | 'available'.
 */
export async function getAvailability() {
  if (!isLanguageDetectorSupported()) return 'unsupported';
  try {
    return await LanguageDetector.availability();
  } catch {
    return 'unavailable';
  }
}

let detectorPromise = null;

/**
 * One shared detector per page. If the model still has to be downloaded,
 * call this from a user gesture (a click): `create()` needs transient user
 * activation in that case and rejects with `NotAllowedError` without it.
 *
 * @param {{ onProgress?: (fraction: number) => void }} [options]
 */
export function getLanguageDetector({ onProgress } = {}) {
  if (!isLanguageDetectorSupported()) return Promise.resolve(null);

  detectorPromise ??= LanguageDetector.create({
    monitor(m) {
      // `loaded` is a fraction between 0 and 1 (the spec fixes `total` at 1).
      m.addEventListener('downloadprogress', (e) => onProgress?.(e.loaded));
    },
  }).catch((error) => {
    detectorPromise = null; // allow a retry, e.g. after a click
    throw error;
  });

  return detectorPromise;
}

/**
 * Like `getLanguageDetector()`, but never starts a download: resolves to the
 * shared detector if it already exists or the model is already on the
 * device, and to null otherwise. Safe to call outside a user gesture
 * (e.g. while rendering a list).
 */
export async function getReadyLanguageDetector() {
  if (!detectorPromise && (await getAvailability()) !== 'available') return null;
  return getLanguageDetector().catch(() => null);
}

/** Frees the model's memory. Call it when the page no longer needs detection. */
export async function destroyLanguageDetector() {
  const detector = await detectorPromise?.catch(() => null);
  detector?.destroy();
  detectorPromise = null;
}

/**
 * Detects the language of `element`'s text and, if the top result is
 * confident enough, sets `element.lang`. Returns the full ranked result list
 * (the last entry is always `und`), or null for empty text.
 *
 * @param {HTMLElement} element
 * @param {LanguageDetector} detector
 * @param {{ minConfidence?: number }} [options]
 */
export async function annotateLang(element, detector, { minConfidence = DEFAULT_MIN_CONFIDENCE } = {}) {
  const text = element.textContent.trim();
  if (!text) return null;

  const results = await detector.detect(text);
  applyLang(element, results, minConfidence);
  return results;
}

/**
 * The decision, split out so it can be re-applied (e.g. with a different
 * threshold) without running the model again.
 */
export function applyLang(element, results, minConfidence = DEFAULT_MIN_CONFIDENCE) {
  const [top] = results;
  if (top && top.detectedLanguage !== 'und' && top.confidence >= minConfidence) {
    element.lang = top.detectedLanguage; // the one line
    return top.detectedLanguage;
  }
  element.removeAttribute('lang'); // not sure: inherit the page language
  return null;
}

/**
 * Annotates every `[data-ugc]` element under `root` now, and every one added
 * later. Returns a function that stops observing.
 *
 * @param {ParentNode} root
 * @param {LanguageDetector} detector
 * @param {{ minConfidence?: number, onResult?: (el: HTMLElement, results: object[] | null, error?: unknown) => void }} [options]
 */
export function observeUgc(root, detector, { minConfidence, onResult } = {}) {
  const run = async (el) => {
    try {
      onResult?.(el, await annotateLang(el, detector, { minConfidence }));
    } catch (error) {
      console.warn('Language detection failed for', el, error);
      onResult?.(el, null, error);
    }
  };

  root.querySelectorAll('[data-ugc]').forEach(run);

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        if (node.matches('[data-ugc]')) run(node);
        node.querySelectorAll('[data-ugc]').forEach(run);
      }
    }
  });
  observer.observe(root, { childList: true, subtree: true });

  return () => observer.disconnect();
}
