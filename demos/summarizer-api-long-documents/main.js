import {
  CHUNK_OPTIONS,
  baseOptions,
  clearCache,
  createSummarizers,
  getAvailability,
  isSummarizerSupported,
  parseSections,
  summarizeDocument,
} from './long-document-summarizer.js';

const $ = (id) => document.getElementById(id);
const strategySelect = $('strategy');
const chunkSizeSelect = $('chunk-size');
const typeSelect = $('type');
const lengthSelect = $('length');
const languageSelect = $('language');
const runBtn = $('run');
const stopBtn = $('stop');
const clearBtn = $('clear-cache');
const availabilityEl = $('availability');
const runtimeNote = $('runtime-note');
const downloadBox = $('download');
const downloadProgress = $('download-progress');
const statusEl = $('status');
const runProgress = $('run-progress');
const docMetaEl = $('doc-meta');
const planEl = $('plan');
const summaryEl = $('summary');
const sectionsEl = $('sections');
const sectionsNote = $('sections-note');
const documentEl = $('document');

let doc = null;
let controller = null;
let availability = 'pending';
let progress = { done: 0, planned: 1 };
const sectionNodes = new Map();
const percent = (n) => `${Math.round(n * 100)}%`;

function el(tag, { className, text, attrs } = {}, children = []) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  for (const [name, value] of Object.entries(attrs ?? {})) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

function setStatus(message) {
  statusEl.textContent = message;
}

/** Tiny, text-only Markdown: bullets and paragraphs. Never innerHTML model output. */
function renderMarkdown(target, markdown) {
  const nodes = [];
  let list = null;
  const clean = (text) => text.replace(/\*\*(.+?)\*\*/g, '$1');
  for (const line of markdown.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      list = null;
      continue;
    }
    const bullet = trimmed.match(/^(?:[*\-•]|\d+\.)\s+(.*)$/);
    if (bullet) {
      if (!list) nodes.push((list = el('ul', { className: 'list-disc space-y-1 pl-5' })));
      list.append(el('li', { text: clean(bullet[1]) }));
    } else {
      list = null;
      nodes.push(el('p', { className: 'mt-2 first:mt-0', text: clean(trimmed.replace(/^#+\s*/, '')) }));
    }
  }
  target.replaceChildren(...nodes);
}

// --- The document ------------------------------------------------------------

function renderDocument() {
  docMetaEl.textContent = `${doc.title} · ${doc.sections.length} sections · ${doc.sections
    .reduce((n, s) => n + s.text.length, 0)
    .toLocaleString()} characters`;
  documentEl.replaceChildren(
    ...doc.sections.map((section) =>
      el('section', { className: 'source-section', attrs: { id: `source-${section.id}` } }, [
        el('h3', { className: 'text-base font-semibold', text: section.title }),
        ...section.text.split(/\n\s*\n/).map((block) =>
          /^###\s/.test(block)
            ? el('p', { className: 'mt-3 text-sm' }, [
                el('strong', { text: block.split('\n')[0].replace(/^###\s+/, '') }),
                el('span', { text: block.includes('\n') ? ` ${block.slice(block.indexOf('\n') + 1)}` : '' }),
              ])
            : el('p', { className: 'mt-2 text-sm', text: block }),
        ),
      ]),
    ),
  );
}

function renderSectionList() {
  sectionNodes.clear();
  sectionsEl.replaceChildren(
    ...doc.sections.map((section) => {
      const pill = el('span', { className: 'pill', text: 'pending', attrs: { 'data-kind': 'pending' } });
      const meta = el('span', { className: 'text-xs text-slate-500' });
      const summary = el('div', { className: 'summary mt-2 text-sm' }, [el('p', { className: 'text-slate-500', text: 'Not summarized yet.' })]);
      const chunks = el('div', { className: 'mt-2 space-y-2' });
      const node = el('details', { className: 'section-card' }, [
        el('summary', { className: 'flex flex-wrap items-center gap-2' }, [el('span', { className: 'font-medium', text: section.title }), pill, meta]),
        summary,
        el('details', { className: 'mt-2 text-xs' }, [el('summary', { text: 'Chunks and their summaries' }), chunks]),
        el('a', { className: 'mt-2 inline-block text-xs text-indigo-600 underline-offset-2 hover:underline dark:text-indigo-400', text: 'Read this section in the document ↓', attrs: { href: `#source-${section.id}` } }),
      ]);
      sectionNodes.set(section.id, { node, pill, meta, summary, chunks, chunkTexts: [] });
      return node;
    }),
  );
}

function setPill(pill, kind, text = kind) {
  pill.dataset.kind = kind;
  pill.textContent = text;
}

// --- Availability ------------------------------------------------------------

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
  runBtn.disabled = value === 'unsupported' || value === 'unavailable' || !doc || Boolean(controller);
  runBtn.textContent = value === 'downloadable' ? 'Download model & summarize' : 'Summarize document';
}

function refreshAvailability() {
  if (!isSummarizerSupported()) return showAvailability('unsupported');
  showAvailability('pending');
  getAvailability({ ...baseOptions(languageSelect.value), ...CHUNK_OPTIONS }).then(showAvailability);
}

// --- Events from the pipeline -----------------------------------------------------

function planRow(term, value) {
  return [el('dt', { className: 'text-slate-500', text: term }), el('dd', { className: 'font-mono', text: value })];
}

function bumpProgress() {
  progress.done++;
  runProgress.value = Math.min(progress.done / progress.planned, 1);
}

function handleEvent(event) {
  switch (event.type) {
    case 'plan': {
      const chunks = event.sections.reduce((n, s) => n + s.chunks.length, 0);
      progress = {
        done: 0,
        planned:
          event.strategy === 'refine'
            ? chunks + 1
            : event.sections.reduce((n, s) => n + (s.chunks.length > 1 ? s.chunks.length + 1 : 1), 0) + 1,
      };
      const finite = Number.isFinite(event.quota);
      planEl.replaceChildren(
        ...planRow('inputQuota', finite ? `${event.quota.toLocaleString()} tokens` : 'Infinity'),
        ...(finite
          ? [
              ...planRow('Estimate', `${event.perChar.toFixed(3)} tokens/char + ${Math.round(event.overhead)} per call`),
              ...planRow('Chunk budget', `${event.budget.toLocaleString()} tokens (incl. context room)`),
            ]
          : [...planRow('Estimate', 'none: measureInputUsage() returns 0')]),
        ...planRow('Chunks', `${chunks} in ${event.sections.length} sections`),
        ...planRow('Planned calls', `${progress.planned} (${event.strategy})`),
      );
      for (const s of event.sections) {
        const ui = sectionNodes.get(s.id);
        ui.meta.textContent = `${s.chunks.length} chunk${s.chunks.length > 1 ? 's' : ''}`;
        ui.chunks.replaceChildren(
          ...s.chunks.map((c, i) =>
            el('div', { className: 'chunk' }, [
              el('p', { className: 'font-mono text-slate-500', text: `Chunk ${i + 1} · ${c.chars.toLocaleString()} chars${c.tokens ? ` · ~${c.tokens.toLocaleString()} tokens` : ''}` }),
              el('p', { className: 'chunk-summary mt-1 italic text-slate-600 dark:text-slate-400', text: 'No summary yet.' }),
            ]),
          ),
        );
      }
      runProgress.hidden = false;
      runProgress.value = 0;
      setStatus(`Plan ready: ${chunks} chunks, ~${progress.planned} model calls.`);
      break;
    }
    case 'chunk': {
      bumpProgress();
      const ui = sectionNodes.get(event.sectionId);
      setPill(ui.pill, 'working', `chunk ${event.index}/${event.total}`);
      const target = ui.chunks.querySelectorAll('.chunk-summary')[event.index - 1];
      if (target) {
        target.textContent = event.summary;
        target.classList.remove('italic');
      }
      setStatus(`${sectionTitle(event.sectionId)}: chunk ${event.index} of ${event.total}${event.cached ? ' (cached)' : ''}…`);
      break;
    }
    case 'refine-step': {
      bumpProgress();
      const ui = sectionNodes.get(event.sectionId);
      setPill(ui.pill, 'working', `step ${event.step}`);
      renderMarkdown(summaryEl, event.running);
      setStatus(`Refine step ${event.step}: ${sectionTitle(event.sectionId)}${event.cached ? ' (cached)' : ''}…`);
      break;
    }
    case 'section': {
      const ui = sectionNodes.get(event.sectionId);
      if (!event.snapshot) bumpProgress();
      setPill(ui.pill, event.cached ? 'cached' : 'available', event.snapshot ? 'snapshot' : event.cached ? 'cached' : 'done');
      renderMarkdown(ui.summary, event.summary);
      break;
    }
    case 'resplit':
      progress.planned++;
      setStatus(`${sectionTitle(event.sectionId)}: QuotaExceededError, splitting the chunk and retrying…`);
      break;
    case 'reduce':
      progress.planned += event.groups;
      setStatus(`${event.level}: too long for one call, reduce round ${event.round} (${event.inputs} → ${event.groups})…`);
      break;
    case 'final-start':
      setStatus('Writing the overall summary…');
      break;
    case 'final-text':
      renderMarkdown(summaryEl, event.text);
      break;
  }
}

function sectionTitle(id) {
  return doc.sections.find((s) => s.id === id)?.title ?? id;
}

// --- Main flow -----------------------------------------------------------------

async function run() {
  controller = new AbortController();
  const { signal } = controller;
  const strategy = strategySelect.value;
  runBtn.disabled = true;
  stopBtn.disabled = false;
  renderSectionList();
  sectionsNote.textContent =
    strategy === 'refine'
      ? 'Refine has no per-section summaries: each section shows a snapshot of the running summary when that section ended.'
      : 'One summary per section, built from its chunks. Read the source next to it.';
  summaryEl.replaceChildren(el('p', { className: 'text-sm text-slate-500', text: 'Waiting for the model…' }));
  planEl.replaceChildren();
  setStatus('Loading Gemini Nano… (the first load can take a few seconds)');
  const started = performance.now();

  try {
    // No await before this call: if the model must be downloaded, the first
    // create() needs the user activation from this click.
    const summarizers = await createSummarizers({
      outputLanguage: languageSelect.value,
      final: { type: typeSelect.value, length: lengthSelect.value },
      onDownloadProgress(fraction) {
        // The spec always fires 0 and 1, even with nothing to download.
        if (availability === 'available') return;
        downloadBox.hidden = false;
        downloadProgress.value = fraction;
        setStatus(`Downloading Gemini Nano… ${percent(fraction)}`);
      },
    });
    downloadBox.hidden = true;
    if (availability !== 'available') showAvailability('available');
    setStatus('Measuring the document against inputQuota…');

    const { calls, cached } = await summarizeDocument(doc, {
      strategy,
      summarizers,
      maxChunkChars: Number(chunkSizeSelect.value) || Infinity,
      signal,
      onEvent: handleEvent,
    });
    runProgress.value = 1;
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    setStatus(`Done in ${seconds} s · ${calls} model call${calls === 1 ? '' : 's'} · ${cached} from cache.`);
  } catch (error) {
    downloadBox.hidden = true;
    if (error.name === 'AbortError') {
      setStatus('Stopped. Finished chunks stay cached: run again to resume.');
    } else if (error.name === 'NotAllowedError') {
      setStatus('The download needs a user gesture. Press the button again.');
    } else if (error.name === 'NetworkError') {
      setStatus('The model download failed. Check your connection and try again.');
    } else if (error.name === 'NotSupportedError') {
      setStatus(`Not supported with these options (${error.message}). Try another output language.`);
    } else if (error.name === 'QuotaExceededError') {
      setStatus(`A single piece was still too long for the model (${error.requested} > ${error.quota} tokens).`);
    } else {
      setStatus(`Something failed (${error.name}: ${error.message}).`);
    }
    if (error.name !== 'AbortError') console.error(error);
  } finally {
    controller = null;
    runBtn.disabled = false;
    stopBtn.disabled = true;
  }
}

runBtn.addEventListener('click', run);
stopBtn.addEventListener('click', () => controller?.abort());
clearBtn.addEventListener('click', () => {
  clearCache();
  setStatus('Cache cleared: the next run calls the model for every chunk.');
});
languageSelect.addEventListener('change', refreshAvailability);

// Boot
refreshAvailability();
fetch('./reglamento-interno.md')
  .then((response) => response.text())
  .then((markdown) => {
    doc = parseSections(markdown);
    renderDocument();
    renderSectionList();
    showAvailability(availability);
  })
  .catch((error) => {
    docMetaEl.textContent = 'Could not load reglamento-interno.md';
    console.error(error);
  });
