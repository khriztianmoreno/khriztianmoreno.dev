import {
  getAvailability,
  getBaseSession,
  isPromptApiSupported,
  parseOrder,
  parseOrderUnconstrained,
} from './order-parser.js';

const PRESETS = [
  {
    label: 'ES · clean',
    text: 'hola, me mandas 2 empanadas de pollo y una Coca-Cola sin azúcar a la calle 10 #43-21, pago en efectivo',
  },
  {
    label: 'EN · pickup',
    text: "hey! can I get 3 beef tacos, one of them with no onions, and a large horchata? I'll pick it up around 7. paying by card",
  },
  {
    label: 'ES · messy',
    text: 'holaaa 🙌 porfa 1 hamburguesa doble sin pepinillos + 2 papas grandes... ah y otra hamburguesa igual pero sencilla jaja. mándalo a la cra 45 # 26-85 apto 302 torre 2, te transfiero por nequi apenas llegue',
  },
  {
    label: 'EN · no address',
    text: 'send me 2 of the usual pepperoni pizzas to my place pls, cash',
  },
];

const PAYMENT_LABELS = { cash: 'Cash', card: 'Card', transfer: 'Transfer', unknown: 'Not stated' };
const FULFILLMENT_LABELS = { delivery: 'Delivery', pickup: 'Pickup', unknown: 'Not stated' };

const $ = (id) => document.getElementById(id);
const presetsEl = $('presets');
const messageEl = $('message');
const parseBtn = $('parse');
const compareInput = $('compare');
const availabilityEl = $('availability');
const runtimeNote = $('runtime-note');
const downloadBox = $('download');
const downloadProgress = $('download-progress');
const statusEl = $('status');
const rawEl = $('raw');
const verdictEl = $('verdict');
const receiptEl = $('receipt');
const jsonDetails = $('json-details');
const jsonEl = $('json');
const comparePanel = $('compare-panel');
const compareVerdict = $('compare-verdict');
const compareRaw = $('compare-raw');

let controller = null;
let availability = 'pending';
const percent = (n) => `${Math.round(n * 100)}%`;

function el(tag, { className, text } = {}, children = []) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  node.append(...children);
  return node;
}

function setStatus(message) {
  statusEl.textContent = message;
}

function badge(kind, text) {
  const node = el('span', { className: 'badge', text });
  node.dataset.kind = kind;
  return node;
}

const ACTION_LABELS = { retry: 'model error', ask: 'missing info' };

function problemList(problems) {
  return el(
    'ul',
    { className: 'mt-2 space-y-1 text-sm text-red-800 dark:text-red-300' },
    problems.map(({ message, action }) => el('li', {}, [badge(action === 'ask' ? 'warn' : 'error', ACTION_LABELS[action]), ` ${message}`])),
  );
}

// --- Presets ---------------------------------------------------------------

function selectPreset(index) {
  messageEl.value = PRESETS[index].text;
  presetsEl.querySelectorAll('.chip').forEach((chip, i) => chip.setAttribute('aria-pressed', String(i === index)));
}

PRESETS.forEach((preset, i) => {
  const chip = el('button', { className: 'chip', text: preset.label });
  chip.type = 'button';
  chip.setAttribute('aria-pressed', 'false');
  chip.addEventListener('click', () => selectPreset(i));
  presetsEl.append(chip);
});

messageEl.addEventListener('input', () => {
  presetsEl.querySelectorAll('.chip').forEach((chip) => chip.setAttribute('aria-pressed', 'false'));
});

// --- Availability ----------------------------------------------------------

function showAvailability(value) {
  availability = value;
  availabilityEl.dataset.kind = value;
  availabilityEl.textContent = value === 'pending' ? 'checking…' : value;

  const notes = {
    unsupported:
      "LanguageModel isn't defined in this browser. Try desktop Chrome 148 or later (Windows, macOS, Linux, or a Chromebook Plus) on hardware that meets the requirements.",
    unavailable: "The API exists, but this device (or these input/output languages) can't run Gemini Nano.",
    downloadable: 'Gemini Nano needs a one-time download of several GB. The first click on "Download model & parse" starts it (it needs that click).',
    downloading: 'Gemini Nano is already downloading; parsing will start when it finishes.',
  };
  runtimeNote.hidden = !notes[value];
  runtimeNote.textContent = notes[value] ?? '';

  parseBtn.disabled = value === 'unsupported' || value === 'unavailable';
  parseBtn.textContent = value === 'downloadable' ? 'Download model & parse' : 'Parse order';
}

// --- Rendering -------------------------------------------------------------

function renderAttempts(attempts) {
  rawEl.replaceChildren(
    ...attempts.map(({ raw, problems }, i) =>
      el('div', {}, [
        el('p', { className: 'flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500' }, [
          `Attempt ${i + 1}${i > 0 ? ' (with feedback)' : ''}`,
          problems.length ? badge('error', `${problems.length} problem${problems.length > 1 ? 's' : ''}`) : badge('ok', 'valid'),
        ]),
        el('pre', { className: 'raw mt-1 rounded-lg bg-slate-100 p-3 text-xs leading-relaxed dark:bg-slate-950', text: raw }),
      ]),
    ),
  );
}

function renderReceipt(order) {
  const rows = order.items.map((item) =>
    el('li', { className: 'flex gap-3 py-1' }, [
      el('span', { className: 'w-8 shrink-0 text-right font-mono font-semibold', text: `${item.quantity}×` }),
      el('span', {}, [
        el('span', { className: 'font-medium', text: item.name }),
        ...(item.notes ? [el('span', { className: 'block text-xs text-slate-500', text: item.notes })] : []),
      ]),
    ]),
  );

  const facts = [
    ['Fulfillment', FULFILLMENT_LABELS[order.fulfillment] ?? order.fulfillment],
    ['Address', order.address ?? '—'],
    ['Payment', PAYMENT_LABELS[order.paymentMethod] ?? order.paymentMethod],
    ...(order.notes ? [['Notes', order.notes]] : []),
  ];

  receiptEl.replaceChildren(
    el('div', { className: 'receipt' }, [
      el('ul', { className: 'divide-y divide-slate-200 dark:divide-slate-800' }, rows),
      el(
        'dl',
        { className: 'mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t border-slate-200 pt-3 text-sm dark:border-slate-800' },
        facts.flatMap(([term, value]) => [
          el('dt', { className: 'text-slate-500', text: term }),
          el('dd', { text: value }),
        ]),
      ),
    ]),
  );
  receiptEl.hidden = false;
}

function renderResult({ attempts, order, problems }) {
  renderAttempts(attempts);
  jsonEl.textContent = JSON.stringify(order, null, 2);
  jsonDetails.hidden = false;
  renderReceipt(order);

  if (problems.length === 0) {
    const note = attempts.length > 1 ? ' after one retry with feedback' : '';
    verdictEl.replaceChildren(el('p', { className: 'text-sm' }, [badge('ok', 'valid'), ` Schema-valid and passes the semantic checks${note}.`]));
  } else {
    verdictEl.replaceChildren(
      el('p', { className: 'text-sm' }, [badge('error', 'needs a human'), ' Valid JSON, but the order still has problems:']),
      problemList(problems),
    );
  }
}

function renderComparison({ raw, parsed, problems }) {
  compareRaw.textContent = raw;
  if (!parsed) {
    compareVerdict.replaceChildren(el('p', { className: 'text-sm' }, [badge('error', 'not JSON')]), problemList(problems));
  } else if (problems.length) {
    compareVerdict.replaceChildren(
      el('p', { className: 'text-sm' }, [badge('warn', 'parsed, invalid'), ' JSON.parse worked, but the validator found:']),
      problemList(problems),
    );
  } else {
    compareVerdict.replaceChildren(el('p', { className: 'text-sm' }, [badge('ok', 'parsed, valid'), ' This time it worked without a schema.']));
  }
  comparePanel.hidden = false;
}

function resetOutput() {
  rawEl.replaceChildren(el('p', { className: 'text-sm text-slate-500', text: 'Waiting for the model…' }));
  verdictEl.replaceChildren(el('p', { className: 'text-sm text-slate-500', text: 'Waiting for the model…' }));
  receiptEl.hidden = true;
  jsonDetails.hidden = true;
  comparePanel.hidden = true;
}

// --- Main flow -------------------------------------------------------------

async function run() {
  const message = messageEl.value.trim();
  if (!message) {
    setStatus('Write or load a message first.');
    messageEl.focus();
    return;
  }

  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;
  parseBtn.disabled = true;
  setStatus('Loading Gemini Nano… (the first load can take a few seconds)');

  // No await before this call: if the model must be downloaded, create()
  // needs the user activation from this click.
  const sessionPromise = getBaseSession({
    onProgress(fraction) {
      // The spec always fires 0 and 1, even with nothing to download.
      if (availability === 'available') return;
      downloadBox.hidden = false;
      downloadProgress.value = fraction;
      setStatus(`Downloading Gemini Nano… ${percent(fraction)}`);
    },
  });

  try {
    const base = await sessionPromise;
    downloadBox.hidden = true;
    showAvailability('available');
    resetOutput();

    setStatus('Parsing with responseConstraint…');
    const started = performance.now();
    const result = await parseOrder(base, message, { signal });
    renderResult(result);
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    setStatus(`Done in ${seconds} s (${result.attempts.length} attempt${result.attempts.length > 1 ? 's' : ''}).`);

    if (compareInput.checked) {
      setStatus('Now running the same prompt without responseConstraint…');
      renderComparison(await parseOrderUnconstrained(base, message, { signal }));
      setStatus(`Done. Constrained run: ${seconds} s. Comparison below.`);
    }
  } catch (error) {
    downloadBox.hidden = true;
    if (error.name === 'AbortError') return;
    if (error.name === 'NotAllowedError') {
      setStatus('The download needs a user gesture. Press the button again.');
    } else if (error.name === 'NetworkError') {
      setStatus('The model download failed. Check your connection and try again.');
    } else if (error.name === 'SyntaxError') {
      setStatus("The model couldn't produce an answer that matches the schema. Try rephrasing the message.");
    } else if (error.name === 'NotSupportedError') {
      setStatus(`Not supported: ${error.message}`);
    } else {
      setStatus(`Something failed (${error.name}: ${error.message}).`);
    }
    console.error(error);
  } finally {
    parseBtn.disabled = false;
  }
}

parseBtn.addEventListener('click', run);

// Boot
selectPreset(0);
showAvailability(isPromptApiSupported() ? 'pending' : 'unsupported');
getAvailability().then(showAvailability);
