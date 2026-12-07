import {
  AGENT_LANGUAGE,
  cachedPairs,
  canTranslateWithoutClick,
  destroyTranslators,
  detectMessageLanguage,
  getCachedTranslator,
  getDetectorAvailability,
  getLanguageDetector,
  getPairAvailability,
  getTranslator,
  hasWords,
  isLanguageDetectorSupported,
  isTranslatorSupported,
  nextConversationLanguage,
  planIncoming,
  sameLanguage,
  translateText,
} from './support-translator.js';

const $ = (id) => document.getElementById(id);
const detectorPill = $('detector-availability');
const translatorPill = $('translator-availability');
const runtimeNote = $('runtime-note');
const enableBtn = $('enable');
const endBtn = $('end-chat');
const downloadBox = $('download');
const downloadLabel = $('download-label');
const downloadProgress = $('download-progress');
const statusEl = $('status');
const pairsEl = $('pairs');
const presetsEl = $('presets');
const customerLog = $('customer-log');
const customerForm = $('customer-form');
const customerInput = $('customer-input');
const agentLog = $('agent-log');
const agentForm = $('agent-form');
const agentInput = $('agent-input');
const quickRepliesEl = $('quick-replies');
const languageSelect = $('customer-language');

/** Fictional shop: a small Colombian online coffee roaster. */
const PRESETS = [
  { label: 'English', text: "Hi! I ordered two bags of the Huila beans last Monday and the tracking number hasn't changed in five days. Can you check what's going on?" },
  { label: 'Português', text: 'Olá! O pacote chegou aberto e o café derramou dentro da caixa. Vocês podem enviar outro?' },
  { label: 'Français', text: 'Bonjour, est-ce que vous livrez à Montréal ? Il faut compter combien de jours ?' },
  { label: 'Deutsch', text: 'Hallo, mir wurde die Bestellung zweimal berechnet. Können Sie die zweite Zahlung erstatten?' },
  { label: 'Italiano', text: 'Ciao, avete ancora il caffè macinato per la moka?' },
  { label: '"ok"', text: 'ok' },
  { label: '"hola"', text: 'hola' },
  { label: '"obrigado!!"', text: 'obrigado!!' },
  { label: '"merci"', text: 'merci' },
  { label: '👍', text: '👍' },
  { label: 'Spanglish', text: 'Hi, mi pedido no ha llegado yet' },
];

const QUICK_REPLIES = [
  'Hola, gracias por escribirnos. Ya mismo reviso tu pedido.',
  'Lamentamos mucho lo que pasó. Te enviamos un paquete nuevo sin costo esta semana.',
  '¿Me compartes el número de pedido, por favor?',
];

/** Languages the agent can pick by hand when detection can't decide. */
const PICKABLE_LANGUAGES = ['en', 'pt', 'fr', 'de', 'it', 'ja', 'ko', 'zh', 'ar', 'hi', 'ru', 'nl', 'pl', 'tr'];

const names = new Intl.DisplayNames(['en'], { type: 'language' });
const languageName = (tag) => {
  try {
    return names.of(tag) ?? tag;
  } catch {
    return tag;
  }
};

const state = {
  detector: null,
  detectorAvailability: 'pending',
  /** Last confidently detected customer language. */
  conversationLanguage: null,
  /** Set by the agent in the select; '' means "auto". */
  manualLanguage: '',
  incoming: [],
  nextId: 1,
};

function el(tag, { className, text, lang, attrs } = {}, children = []) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  if (lang) node.lang = lang;
  for (const [k, v] of Object.entries(attrs ?? {})) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

function setStatus(message) {
  statusEl.textContent = message;
}

function customerLanguage() {
  return state.manualLanguage || state.conversationLanguage;
}

function scrollToEnd(log) {
  log.scrollTop = log.scrollHeight;
}

// --- Availability ------------------------------------------------------------

function showPill(pill, value) {
  pill.dataset.kind = value;
  pill.textContent = value === 'pending' ? 'checking…' : value;
}

function renderPairs() {
  const pairs = cachedPairs();
  pairsEl.textContent = pairs.length ? pairs.join(' · ') : 'none yet';
}

async function refreshAvailability() {
  state.detectorAvailability = await getDetectorAvailability();
  showPill(detectorPill, state.detectorAvailability);
  showPill(translatorPill, isTranslatorSupported() ? 'supported' : 'unsupported');

  const notes = [];
  if (!isTranslatorSupported()) {
    notes.push("Translator isn't defined in this browser: messages are shown untranslated. Try desktop Chrome 138 or later.");
  }
  if (!isLanguageDetectorSupported()) {
    notes.push("LanguageDetector isn't defined either: pick the customer's language by hand.");
  }
  runtimeNote.hidden = notes.length === 0;
  runtimeNote.textContent = notes.join(' ');

  // A detector that's already on the device needs no click: create it now.
  if (state.detectorAvailability === 'available') {
    await enableDetection();
  } else {
    enableBtn.hidden = !['downloadable', 'downloading'].includes(state.detectorAvailability);
    enableBtn.textContent = 'Download language detector';
  }
}

// --- Download progress -------------------------------------------------------

function progressReporter(label, availability) {
  return (fraction) => {
    // The spec always fires 0 and 1, even when nothing is downloaded.
    if (availability === 'available') return;
    downloadBox.hidden = fraction >= 1;
    downloadLabel.textContent = label;
    downloadProgress.value = fraction;
  };
}

function hideProgress() {
  downloadBox.hidden = true;
}

// --- Detection ---------------------------------------------------------------

/** Must be the first await of a click handler when the model isn't on the device. */
async function enableDetection() {
  if (state.detector) return state.detector;
  try {
    state.detector = await getLanguageDetector({
      onProgress: progressReporter('Downloading the language detector', state.detectorAvailability),
    });
    hideProgress();
    enableBtn.hidden = true;
    showPill(detectorPill, 'available');
    // Messages that arrived before the detector was ready.
    for (const msg of state.incoming.filter((m) => m.status === 'waiting-detector')) receive(msg);
  } catch (error) {
    hideProgress();
    setStatus(
      error.name === 'NotAllowedError'
        ? 'The detector download needs a click. Press the button again.'
        : `Could not create the language detector (${error.name}).`,
    );
  }
  return state.detector;
}

// --- Incoming: customer → agent ----------------------------------------------------

function customerSends(text) {
  const id = state.nextId++;
  const bubble = el('p', { className: 'bubble bubble-own', text });
  customerLog.append(el('li', { className: 'flex justify-end' }, [bubble]));
  scrollToEnd(customerLog);

  const msg = { id, text, status: 'detecting', decision: null, translation: null, showOriginal: false, customerBubble: bubble };
  state.incoming.push(msg);
  msg.agentItem = el('li', { className: 'flex flex-col items-start gap-1' });
  agentLog.append(msg.agentItem);
  renderIncoming(msg);

  // In a real app this arrives over a WebSocket: no click, no user activation.
  setTimeout(() => receive(msg), 250);
}

async function receive(msg) {
  if (isLanguageDetectorSupported() && !state.detector && hasWords(msg.text)) {
    msg.status = 'waiting-detector';
    return renderIncoming(msg);
  }

  try {
    msg.decision = await detectMessageLanguage(state.detector, msg.text, { conversationLanguage: customerLanguage() });
  } catch (error) {
    msg.status = 'error';
    msg.error = error;
    return renderIncoming(msg);
  }

  const next = nextConversationLanguage(state.conversationLanguage, msg.decision);
  if (next !== state.conversationLanguage) {
    state.conversationLanguage = next;
    renderLanguageSelect();
  }
  // Accessibility (part 1 of the series): the original text gets its own lang,
  // but only when the detector was sure. A wrong lang is worse than none.
  if (msg.decision.source === 'detected') msg.customerBubble.lang = msg.decision.language;

  await translateIncoming(msg);
}

async function translateIncoming(msg) {
  const from = msg.decision.language;
  const plan = planIncoming(msg.decision, msg.text);
  if (plan !== 'translate') {
    msg.status = plan;
  } else if (!isTranslatorSupported()) {
    msg.status = 'no-api';
  } else if (await canTranslateWithoutClick(from, AGENT_LANGUAGE)) {
    return translateNow(msg, getTranslator(from, AGENT_LANGUAGE));
  } else {
    const availability = await getPairAvailability(from, AGENT_LANGUAGE);
    msg.status = availability === 'unavailable' ? 'unsupported' : 'needs-click';
  }
  renderIncoming(msg);
}

async function translateNow(msg, translatorPromise) {
  msg.status = 'translating';
  renderIncoming(msg);
  try {
    const translator = await translatorPromise;
    msg.translation = await translateText(translator, msg.text, {
      onChunk(partial) {
        msg.translation = partial;
        renderIncoming(msg);
      },
    });
    msg.status = 'translated';
  } catch (error) {
    const statuses = { NotSupportedError: 'unsupported', NotAllowedError: 'needs-click' };
    msg.status = statuses[error.name] ?? 'error';
    msg.translation = null;
    msg.error = error;
  }
  renderPairs();
  renderIncoming(msg);
}

/** The agent's click on "Translate pt → es": this is where the pair gets created. */
function translatePairFromClick(from) {
  const availability = 'downloadable'; // why we're here: availability() didn't say "available"
  // No await before create(): it needs this click's user activation.
  const translatorPromise = getTranslator(from, AGENT_LANGUAGE, {
    onProgress: progressReporter(`Preparing ${languageName(from)} → ${languageName(AGENT_LANGUAGE)}`, availability),
  });
  translatorPromise
    .then(() => setStatus(`${languageName(from)} → ${languageName(AGENT_LANGUAGE)} ready on this device.`))
    .catch((error) => {
      setStatus(
        error.name === 'NotAllowedError'
          ? 'Creating a translator needs a fresh click. Press the button again.'
          : `Could not create the translator (${error.name}).`,
      );
    })
    .finally(hideProgress);

  for (const msg of state.incoming) {
    if (msg.status === 'needs-click' && sameLanguage(msg.decision.language, from)) translateNow(msg, translatorPromise);
  }
}

const STATUS_TEXT = {
  detecting: 'Detecting language…',
  'waiting-detector': 'Waiting for the language detector (press "Download language detector" above).',
  translating: 'Translating on-device…',
  unclear: "Language unclear: showing the original. Pick the customer's language above to translate.",
  same: 'Spanish (or close enough): shown as is.',
  nothing: 'Nothing to translate.',
  'no-api': 'No Translator API in this browser: showing the original.',
  unsupported: 'No on-device translation for this language pair: showing the original.',
  error: 'Translation failed: showing the original.',
};

function describeDecision({ language, source, top }) {
  const raw = top ? `${top.detectedLanguage} · ${top.confidence.toFixed(2)}` : 'no letters to detect';
  if (source === 'detected') return `Detected ${languageName(language)} (${raw})`;
  if (source === 'conversation') return `Unsure (${raw}): using the conversation language, ${languageName(language)}`;
  return `Unsure (${raw})`;
}

function renderIncoming(msg) {
  const showTranslation = msg.status === 'translated' || (msg.status === 'translating' && msg.translation);
  const bubble = showTranslation && !msg.showOriginal
    ? el('p', { className: 'bubble', text: msg.translation, lang: AGENT_LANGUAGE })
    : el('p', { className: 'bubble', text: msg.text, lang: msg.decision?.source === 'detected' ? msg.decision.language : undefined });

  const meta = [];
  if (msg.decision) meta.push(el('span', { text: describeDecision(msg.decision) }));
  if (msg.status !== 'translated') meta.push(el('span', { text: STATUS_TEXT[msg.status] ?? '' }));
  if (msg.status === 'error' && msg.error) meta.push(el('span', { text: `(${msg.error.name})` }));

  if (msg.status === 'translated') {
    const toggle = el('button', {
      className: 'link',
      text: msg.showOriginal ? 'Show translation' : 'Show original',
      attrs: { type: 'button', 'aria-pressed': String(msg.showOriginal) },
    });
    toggle.addEventListener('click', () => {
      msg.showOriginal = !msg.showOriginal;
      renderIncoming(msg);
    });
    meta.push(toggle);
    // Translated on a guess: keep the original in sight.
    if (msg.decision.source !== 'detected' && !msg.showOriginal) {
      meta.push(el('span', { className: 'w-full' }, ['Original: ', el('q', { text: msg.text })]));
    }
  }

  if (msg.status === 'needs-click') {
    const from = msg.decision.language;
    const button = el('button', {
      className: 'btn btn-small btn-primary',
      text: `Translate ${languageName(from)} → ${languageName(AGENT_LANGUAGE)}`,
      attrs: { type: 'button' },
    });
    button.addEventListener('click', () => translatePairFromClick(from));
    meta.push(button);
  }

  msg.agentItem.replaceChildren(bubble, el('p', { className: 'meta' }, meta));
  scrollToEnd(agentLog);
}

// --- Outgoing: agent → customer ------------------------------------------------

function agentSends(text) {
  const target = customerLanguage();
  const needsTranslation = Boolean(target) && !sameLanguage(target, AGENT_LANGUAGE) && isTranslatorSupported();

  // Start create() before any await: the Send click (or Enter) is the user
  // activation it may need for a new language pair.
  const translatorPromise = needsTranslation
    ? getTranslator(AGENT_LANGUAGE, target, {
        onProgress: progressReporter(`Preparing ${languageName(AGENT_LANGUAGE)} → ${languageName(target)}`, 'downloadable'),
      })
    : null;

  const meta = el('p', { className: 'meta' });
  agentLog.append(
    el('li', { className: 'flex flex-col items-end gap-1' }, [el('p', { className: 'bubble bubble-own', text, lang: AGENT_LANGUAGE }), meta]),
  );
  scrollToEnd(agentLog);

  deliver(text, target, translatorPromise, meta).finally(hideProgress);
}

async function deliver(text, target, translatorPromise, meta) {
  if (!translatorPromise) {
    meta.textContent = target
      ? sameLanguage(target, AGENT_LANGUAGE)
        ? 'Sent as is (customer writes in Spanish).'
        : 'Sent untranslated (no Translator API).'
      : "Sent untranslated: the customer's language is still unknown.";
    return postToCustomer({ text, lang: AGENT_LANGUAGE });
  }

  meta.textContent = `Translating to ${languageName(target)}…`;
  try {
    const translator = await translatorPromise;
    const translated = await translateText(translator, text);
    renderPairs();

    const parts = [el('span', { className: 'w-full' }, [`Sent in ${languageName(target)}: `, el('q', { text: translated, lang: target })])];

    // Sanity check with the reverse direction, only if it already exists
    // (creating it here would need another click).
    const back = getCachedTranslator(target, AGENT_LANGUAGE);
    if (back) {
      const backTranslation = await translateText(await back, translated);
      parts.push(el('span', { className: 'w-full' }, ['Back-translation: ', el('q', { text: backTranslation, lang: AGENT_LANGUAGE })]));
    }
    meta.replaceChildren(...parts);
    postToCustomer({ text: translated, lang: target, original: text });
  } catch (error) {
    meta.textContent =
      error.name === 'NotAllowedError'
        ? 'Not sent: creating this translator needs a click. Press Send again.'
        : error.name === 'NotSupportedError'
          ? `No on-device translation Spanish → ${languageName(target)}. Not sent.`
          : `Translation failed (${error.name}). Not sent.`;
  }
}

function postToCustomer({ text, lang, original }) {
  const bubble = el('p', { className: 'bubble', text, lang });
  const children = [bubble];
  if (original) {
    let showingOriginal = false;
    const toggle = el('button', { className: 'link', text: 'Show original', attrs: { type: 'button', 'aria-pressed': 'false' } });
    toggle.addEventListener('click', () => {
      showingOriginal = !showingOriginal;
      bubble.textContent = showingOriginal ? original : text;
      bubble.lang = showingOriginal ? AGENT_LANGUAGE : lang;
      toggle.textContent = showingOriginal ? 'Show translation' : 'Show original';
      toggle.setAttribute('aria-pressed', String(showingOriginal));
    });
    children.push(el('p', { className: 'meta' }, [el('span', { text: 'Translated from Spanish on your device.' }), toggle]));
  }
  customerLog.append(el('li', { className: 'flex flex-col items-start gap-1' }, children));
  scrollToEnd(customerLog);
}

// --- Customer language select ---------------------------------------------------

function renderLanguageSelect() {
  const auto = state.conversationLanguage ? `Auto: ${languageName(state.conversationLanguage)}` : 'Auto (not detected yet)';
  languageSelect.replaceChildren(
    el('option', { text: auto, attrs: { value: '' } }),
    ...PICKABLE_LANGUAGES.map((tag) => el('option', { text: `${languageName(tag)} (${tag})`, attrs: { value: tag } })),
  );
  languageSelect.value = state.manualLanguage;
}

languageSelect.addEventListener('change', () => {
  state.manualLanguage = languageSelect.value;
  // Messages nobody could place get a second chance with the agent's choice.
  for (const msg of state.incoming.filter((m) => m.status === 'unclear')) {
    if (!customerLanguage()) continue;
    msg.decision = { ...msg.decision, language: customerLanguage(), source: 'conversation' };
    translateIncoming(msg);
  }
});

// --- Wiring --------------------------------------------------------------------------

presetsEl.replaceChildren(
  ...PRESETS.map(({ label, text }) => {
    const button = el('button', { className: 'chip', text: label, attrs: { type: 'button', title: text } });
    button.addEventListener('click', () => customerSends(text));
    return button;
  }),
);

quickRepliesEl.replaceChildren(
  ...QUICK_REPLIES.map((text) => {
    const button = el('button', { className: 'chip', text, attrs: { type: 'button' } });
    button.addEventListener('click', () => {
      agentInput.value = text;
      agentInput.focus();
    });
    return button;
  }),
);

customerForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const text = customerInput.value.trim();
  if (!text) return;
  customerInput.value = '';
  customerSends(text);
});

agentForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const text = agentInput.value.trim();
  if (!text) return;
  agentInput.value = '';
  agentSends(text);
});

agentInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    agentForm.requestSubmit();
  }
});

enableBtn.addEventListener('click', () => {
  enableDetection(); // first thing in the handler: it may need this click
});

endBtn.addEventListener('click', async () => {
  // The detector is shared by the whole page; only the per-chat translators go.
  await destroyTranslators();
  state.conversationLanguage = null;
  state.manualLanguage = '';
  state.incoming = [];
  customerLog.replaceChildren();
  agentLog.replaceChildren();
  renderLanguageSelect();
  renderPairs();
  setStatus('Chat closed: translators destroyed. The language packs stay on the device.');
});

// Boot
renderLanguageSelect();
renderPairs();
refreshAvailability();
