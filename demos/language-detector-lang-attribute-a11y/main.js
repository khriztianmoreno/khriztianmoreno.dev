import {
  DEFAULT_MIN_CONFIDENCE,
  applyLang,
  getAvailability,
  getLanguageDetector,
  isLanguageDetectorSupported,
  observeUgc,
} from './lang-detector.js';

const COMMENTS = [
  { author: 'Dana', text: "This finally fixed the hydration warning I'd been chasing for two days. Thanks for the detailed write-up!" },
  { author: 'Lucía', text: 'Lo probé en mi proyecto y funciona perfecto. ¿Sabes si también aplica a formularios que validan del lado del servidor?' },
  { author: 'João', text: 'Excelente artigo! Eu não sabia que o leitor de tela mudava a pronúncia só por causa do atributo lang.' },
  { author: 'Camille', text: "Merci pour l'explication. Est-ce que ça fonctionne aussi dans Firefox, ou seulement dans Chrome ?" },
  { author: 'Jonas', text: 'Sehr hilfreich, danke! Genau das habe ich für unser Kommentarsystem gesucht.' },
  { author: 'Sam', text: 'ok 👍' },
];

const $ = (id) => document.getElementById(id);
const thread = $('thread');
const template = $('comment-template');
const detectBtn = $('detect');
const clearBtn = $('clear');
const availabilityEl = $('availability');
const runtimeNote = $('runtime-note');
const downloadBox = $('download');
const downloadProgress = $('download-progress');
const thresholdInput = $('threshold');
const thresholdValue = $('threshold-value');
const statusEl = $('status');
const markupEl = $('markup');
const form = $('new-comment');
const formText = $('new-comment-text');

const pageLang = document.documentElement.lang;
/** Last ranked results per comment paragraph, so the threshold can be re-applied. */
const resultsByElement = new Map();
let stopObserving = null;

const threshold = () => Number(thresholdInput.value);
const percent = (n) => `${Math.round(n * 100)}%`;

function addComment({ author, text }) {
  const node = template.content.firstElementChild.cloneNode(true);
  node.querySelector('[data-author]').textContent = author;
  node.querySelector('[data-ugc]').textContent = text;
  thread.append(node);
}

function renderComment(ugcEl) {
  const article = ugcEl.closest('article');
  const badge = article.querySelector('[data-badge]');
  const details = article.querySelector('[data-details]');
  const list = article.querySelector('[data-results]');
  const results = resultsByElement.get(ugcEl);

  if (!results) {
    badge.dataset.kind = 'idle';
    badge.textContent = 'not analyzed';
    details.hidden = true;
    return;
  }

  const [top] = results;
  if (ugcEl.hasAttribute('lang')) {
    badge.dataset.kind = 'set';
    badge.textContent = `lang="${ugcEl.lang}" · ${percent(top.confidence)}`;
  } else {
    badge.dataset.kind = 'kept';
    badge.textContent = `kept page lang · best guess ${top.detectedLanguage} ${percent(top.confidence)}`;
  }

  list.replaceChildren(
    ...results.map(({ detectedLanguage, confidence }) => {
      const li = document.createElement('li');
      li.textContent = `${detectedLanguage}  ${confidence.toFixed(4)}`;
      return li;
    }),
  );
  details.hidden = false;
}

function renderMarkup() {
  const lines = [`<html lang="${pageLang}">`, '  …'];
  for (const el of thread.querySelectorAll('[data-ugc]')) {
    const text = el.textContent.length > 48 ? `${el.textContent.slice(0, 48)}…` : el.textContent;
    const lang = el.hasAttribute('lang') ? ` lang="${el.lang}"` : '';
    lines.push(`  <p data-ugc${lang}>${text}</p>`);
  }
  markupEl.textContent = lines.join('\n');
}

function renderAll() {
  thread.querySelectorAll('[data-ugc]').forEach(renderComment);
  renderMarkup();
}

function setStatus(message) {
  statusEl.textContent = message;
}

function showAvailability(value) {
  availabilityEl.dataset.kind = value;
  availabilityEl.textContent = value === 'pending' ? 'checking…' : value;

  const notes = {
    unsupported:
      "LanguageDetector isn't defined in this browser. The comments still render and inherit the page's lang=\"en\"; nothing breaks. Try desktop Chrome 138 or later.",
    unavailable: "The API exists, but this device can't run the language detector. Comments keep the page's lang.",
    downloadable: 'The model needs a one-time download. The first click on "Download model & detect" starts it (it needs that click).',
    downloading: 'The model is already downloading; detection will start when it finishes.',
  };
  runtimeNote.hidden = !notes[value];
  runtimeNote.textContent = notes[value] ?? '';

  const canRun = value !== 'unsupported' && value !== 'unavailable';
  detectBtn.disabled = !canRun;
  detectBtn.textContent = value === 'downloadable' ? 'Download model & detect' : 'Detect languages';
}

async function runDetection() {
  detectBtn.disabled = true;
  setStatus('Preparing the language detector…');

  // No await before this call: when the model has to be downloaded, create()
  // needs the transient user activation from this click.
  const detectorPromise = getLanguageDetector({
    onProgress(fraction) {
      downloadBox.hidden = false;
      downloadProgress.value = fraction;
      setStatus(`Downloading the model… ${percent(fraction)}`);
    },
  });

  try {
    const detector = await detectorPromise;
    downloadBox.hidden = true;
    showAvailability('available');

    stopObserving?.();
    resultsByElement.clear();
    let pending = thread.querySelectorAll('[data-ugc]').length;
    setStatus(`Detecting ${pending} comments…`);

    stopObserving = observeUgc(thread, detector, {
      minConfidence: threshold(),
      onResult(el, results, error) {
        if (results) {
          resultsByElement.set(el, results);
          applyLang(el, results, threshold()); // the slider may have moved meanwhile
        } else if (error) {
          resultsByElement.delete(el);
        }
        renderComment(el);
        renderMarkup();
        if (pending > 0 && --pending === 0) {
          const set = thread.querySelectorAll('[data-ugc][lang]').length;
          setStatus(`Done. ${set} of ${thread.querySelectorAll('[data-ugc]').length} comments got a lang attribute.`);
        }
      },
    });
  } catch (error) {
    downloadBox.hidden = true;
    if (error.name === 'NotAllowedError') {
      setStatus('The download needs a user gesture. Press the button again.');
    } else if (error.name === 'NetworkError') {
      setStatus('The model download failed. Check your connection and try again.');
    } else {
      setStatus(`Couldn't create the detector (${error.name}: ${error.message}). Comments keep the page language.`);
    }
    console.error(error);
  } finally {
    detectBtn.disabled = false;
  }
}

detectBtn.addEventListener('click', runDetection);

clearBtn.addEventListener('click', () => {
  stopObserving?.();
  stopObserving = null;
  resultsByElement.clear();
  thread.querySelectorAll('[data-ugc]').forEach((el) => el.removeAttribute('lang'));
  renderAll();
  setStatus('Removed every lang attribute. All comments inherit lang="en" again.');
});

thresholdInput.addEventListener('input', () => {
  thresholdValue.value = threshold().toFixed(2);
  for (const [el, results] of resultsByElement) applyLang(el, results, threshold());
  renderAll();
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const text = formText.value.trim();
  if (!text) return;
  addComment({ author: 'You', text });
  formText.value = '';
  renderMarkup();
  if (!stopObserving) setStatus('Comment added. Run detection to annotate it.');
});

// Boot
thresholdInput.value = String(DEFAULT_MIN_CONFIDENCE);
thresholdValue.value = DEFAULT_MIN_CONFIDENCE.toFixed(2);
COMMENTS.forEach(addComment);
renderAll();
showAvailability(isLanguageDetectorSupported() ? 'pending' : 'unsupported');
getAvailability().then(showAvailability);
