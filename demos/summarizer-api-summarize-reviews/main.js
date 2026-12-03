import { getAvailability, isSummarizerSupported, mapOptions, ratingStats, summarizeReviews } from './review-summarizer.js';

const $ = (id) => document.getElementById(id);
const avgEl = $('avg');
const countEl = $('count');
const histogramEl = $('histogram');
const sampleSelect = $('sample');
const typeSelect = $('type');
const lengthSelect = $('length');
const languageSelect = $('language');
const runBtn = $('run');
const stopBtn = $('stop');
const availabilityEl = $('availability');
const runtimeNote = $('runtime-note');
const downloadBox = $('download');
const downloadProgress = $('download-progress');
const statusEl = $('status');
const planEl = $('plan');
const batchProgress = $('batch-progress');
const batchesEl = $('batches');
const summaryEl = $('summary');
const reviewsEl = $('reviews');

let allReviews = [];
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

// --- Data ------------------------------------------------------------------

function selectedReviews() {
  return allReviews.slice(0, Number(sampleSelect.value));
}

function renderStats() {
  const { count, average, counts } = ratingStats(selectedReviews());
  avgEl.textContent = average.toFixed(1);
  countEl.textContent = `${count} reviews`;
  histogramEl.replaceChildren(
    ...[5, 4, 3, 2, 1].map((stars) => {
      const n = counts[stars - 1];
      const bar = el('span', { className: 'bar' });
      bar.style.setProperty('--fill', String(n / Math.max(count, 1)));
      return el('li', { className: 'flex items-center gap-2' }, [
        el('span', { className: 'w-6 text-right font-mono', text: `${stars}★` }),
        bar,
        el('span', { className: 'w-8 font-mono text-slate-500', text: String(n) }),
      ]);
    }),
  );
}

function renderReviews() {
  reviewsEl.replaceChildren(
    ...selectedReviews().map((r) =>
      el('li', { className: 'border-b border-slate-200 pb-2 dark:border-slate-800' }, [
        el('p', { className: 'text-xs text-slate-500', text: `${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)} · ${r.author} · ${r.date}` }),
        el('p', { text: r.text }),
      ]),
    ),
  );
}

// --- Availability ----------------------------------------------------------

function showAvailability(value) {
  availability = value;
  availabilityEl.dataset.kind = value;
  availabilityEl.textContent = value === 'pending' ? 'checking…' : value;

  const notes = {
    unsupported:
      "Summarizer isn't defined in this browser. Try desktop Chrome 138 or later (Windows, macOS, Linux, or a Chromebook Plus) on hardware that meets the requirements.",
    unavailable: "The API exists, but this device (or this output language) can't run it.",
    downloadable: 'Gemini Nano needs a one-time download of several GB. The first click on "Download model & summarize" starts it (it needs that click).',
    downloading: 'Gemini Nano is already downloading; the summary will start when it finishes.',
  };
  runtimeNote.hidden = !notes[value];
  runtimeNote.textContent = notes[value] ?? '';

  runBtn.disabled = value === 'unsupported' || value === 'unavailable' || allReviews.length === 0;
  runBtn.textContent = value === 'downloadable' ? 'Download model & summarize' : 'Summarize reviews';
}

function refreshAvailability() {
  if (!isSummarizerSupported()) return showAvailability('unsupported');
  showAvailability('pending');
  getAvailability(mapOptions(languageSelect.value)).then(showAvailability);
}

// --- Rendering -------------------------------------------------------------

/** Tiny, text-only Markdown: bullets and paragraphs. Never innerHTML model output. */
function renderMarkdown(markdown) {
  const nodes = [];
  let list = null;
  for (const line of markdown.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      list = null;
      continue;
    }
    const clean = (text) => text.replace(/\*\*(.+?)\*\*/g, '$1');
    const bullet = trimmed.match(/^(?:[*\-•]|\d+\.)\s+(.*)$/);
    if (bullet) {
      if (!list) nodes.push((list = el('ul', { className: 'list-disc space-y-1 pl-5' })));
      list.append(el('li', { text: clean(bullet[1]) }));
    } else {
      list = null;
      nodes.push(el('p', { className: 'mt-2', text: clean(trimmed.replace(/^#+\s*/, '')) }));
    }
  }
  summaryEl.replaceChildren(...nodes);
}

function planRow(term, value) {
  return [el('dt', { className: 'text-slate-500', text: term }), el('dd', { className: 'font-mono', text: value })];
}

function handleEvent(event) {
  switch (event.type) {
    case 'plan':
    case 'reduce': {
      const label = event.type === 'plan' ? 'Map' : `Reduce, round ${event.round}`;
      planEl.append(
        ...planRow(`${label}: input`, `${event.inputs} texts · ${event.usage.toLocaleString()} of ${event.quota.toLocaleString()} tokens`),
        ...planRow(`${label}: batches`, String(event.batches)),
      );
      if (event.type === 'plan') batchesEl.replaceChildren();
      batchProgress.hidden = false;
      batchProgress.value = 0;
      setStatus(`${label}: summarizing ${event.batches} batches…`);
      break;
    }
    case 'batch': {
      batchProgress.value = event.done / event.total;
      setStatus(`Round ${event.round}: batch ${event.done} of ${event.total} (${event.size} texts)…`);
      batchesEl.append(
        el('details', { className: 'text-xs' }, [
          el('summary', { text: `Round ${event.round} · batch ${event.done} · ${event.size} texts` }),
          el('pre', { className: 'raw mt-1 rounded-lg bg-slate-100 p-2 leading-relaxed dark:bg-slate-950', text: event.summary }),
        ]),
      );
      break;
    }
    case 'final':
      batchProgress.hidden = true;
      if (event.rounds === 0) {
        planEl.append(
          ...planRow('inputQuota', Number.isFinite(event.quota) ? `${event.quota.toLocaleString()} tokens` : 'Infinity'),
          ...planRow('Batches', 'none: everything fit in one call'),
        );
        batchesEl.replaceChildren(el('p', { className: 'text-sm text-slate-500', text: 'No batching needed.' }));
      }
      setStatus(`Writing the final summary from ${event.inputs} text${event.inputs > 1 ? 's' : ''}…`);
      break;
    case 'chunk':
      renderMarkdown(event.summary);
      break;
  }
}

function resetOutput() {
  planEl.replaceChildren();
  batchesEl.replaceChildren(el('p', { className: 'text-sm text-slate-500', text: 'Measuring…' }));
  summaryEl.replaceChildren(el('p', { className: 'text-sm text-slate-500', text: 'Waiting for the model…' }));
  batchProgress.hidden = true;
}

// --- Main flow -------------------------------------------------------------

async function run() {
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;
  runBtn.disabled = true;
  stopBtn.disabled = false;
  resetOutput();
  setStatus('Loading Gemini Nano… (the first load can take a few seconds)');

  const started = performance.now();
  // No await before this call: if the model must be downloaded, create()
  // needs the user activation from this click.
  const resultPromise = summarizeReviews(selectedReviews(), {
    final: { type: typeSelect.value, length: lengthSelect.value },
    outputLanguage: languageSelect.value,
    signal,
    onEvent: handleEvent,
    onDownloadProgress(fraction) {
      // The spec always fires 0 and 1, even with nothing to download.
      if (availability === 'available') return;
      downloadBox.hidden = false;
      downloadProgress.value = fraction;
      setStatus(`Downloading Gemini Nano… ${percent(fraction)}`);
    },
  });

  try {
    const { rounds, calls } = await resultPromise;
    downloadBox.hidden = true;
    showAvailability('available');
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    setStatus(`Done in ${seconds} s · ${calls} summarize call${calls > 1 ? 's' : ''} · ${rounds} batching round${rounds === 1 ? '' : 's'}.`);
  } catch (error) {
    downloadBox.hidden = true;
    batchProgress.hidden = true;
    if (error.name === 'AbortError') {
      setStatus('Stopped.');
    } else if (error.name === 'NotAllowedError') {
      setStatus('The download needs a user gesture. Press the button again.');
    } else if (error.name === 'NetworkError') {
      setStatus('The model download failed. Check your connection and try again.');
    } else if (error.name === 'NotSupportedError') {
      setStatus(`Not supported with these options (${error.message}). Try another output language.`);
    } else if (error.name === 'QuotaExceededError') {
      setStatus('A single input was still too long for the model, even after splitting.');
    } else {
      setStatus(`Something failed (${error.name}: ${error.message}).`);
    }
    console.error(error);
  } finally {
    runBtn.disabled = false;
    stopBtn.disabled = true;
  }
}

runBtn.addEventListener('click', run);
stopBtn.addEventListener('click', () => controller?.abort());
sampleSelect.addEventListener('change', () => {
  renderStats();
  renderReviews();
});
languageSelect.addEventListener('change', refreshAvailability);

// Boot
refreshAvailability();
fetch('./reviews.json')
  .then((response) => response.json())
  .then(({ reviews }) => {
    allReviews = reviews;
    renderStats();
    renderReviews();
    showAvailability(availability);
  })
  .catch((error) => {
    countEl.textContent = 'Could not load reviews.json';
    console.error(error);
  });
