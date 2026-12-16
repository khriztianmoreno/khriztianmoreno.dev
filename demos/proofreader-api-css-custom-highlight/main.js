import {
  createLiveProofreader,
  createProofreader,
  isProofreaderSupported,
  pickOptions,
} from './live-proofreader.js';
import {
  applyCorrection,
  attachRanges,
  correctionAtSelection,
  createHighlighter,
  currentOffsets,
  pruneStale,
  readText,
} from './proofread-highlighter.js';
import { createSimulatedProofreader, SAMPLE_EN, SAMPLE_ES } from './simulated-proofreader.js';

const $ = (id) => document.getElementById(id);
const editor = $('editor');
const availabilityPill = $('proofreader-availability');
const highlightPill = $('highlight-support');
const typesMode = $('types-mode');
const notice = $('notice');
const noticeText = $('notice-text');
const simulateBtn = $('simulate');
const enableBtn = $('enable');
const downloadBox = $('download');
const downloadProgress = $('download-progress');
const statusEl = $('status');
const checkBtn = $('check');
const acceptAllBtn = $('accept-all');
const summaryEl = $('summary');
const listEl = $('corrections');
const atCaret = $('at-caret');
const busyEl = $('busy');

const CATEGORY_LABELS = {
  spelling: 'Spelling',
  grammar: 'Grammar',
  punctuation: 'Punctuation',
  capitalization: 'Capitalization',
  other: 'Suggestion',
};

const highlighter = createHighlighter();

const state = {
  proofreader: null,
  options: null,
  live: null,
  /** Corrections with live ranges, in document order. */
  corrections: [],
  /** "original→correction" pairs the user dismissed. */
  ignored: new Set(),
  /** The correction shown in the "at caret" card. */
  focused: null,
  lastAnnounced: null,
};

const setPill = (el, kind, text = kind) => {
  el.dataset.kind = kind;
  el.textContent = text;
};
const setStatus = (text) => {
  statusEl.textContent = text;
};
const currentText = () => readText(editor).text;
const ignoreKey = (c) => `${c.original}→${c.correction}`;

function setEditorText(text) {
  editor.textContent = text; // one text node; typing may split it later
  onEdited();
}

// --- Startup ------------------------------------------------------------------

setEditorText(SAMPLE_ES);
setPill(highlightPill, highlighter.supported ? 'supported' : 'unsupported');
if (!highlighter.supported) {
  setStatus('This browser has no CSS Custom Highlight API: suggestions appear in the list only, without underlines.');
}
init();

async function init() {
  const { availability, options } = await pickOptions();
  setPill(availabilityPill, availability);
  state.options = options;
  typesMode.textContent = options ? (options.includeCorrectionTypes ? 'requested' : 'not supported, colors off') : '—';

  if (availability === 'unsupported' || availability === 'unavailable') {
    showNotice(availability);
    return;
  }
  if (availability === 'available') {
    // Already on the device: no download, so no user gesture needed.
    await start(() => createProofreader(options));
    return;
  }
  // "downloadable" or "downloading": create() needs a click.
  enableBtn.hidden = false;
}

function showNotice(availability) {
  noticeText.textContent =
    availability === 'unsupported'
      ? "This browser doesn't expose the Proofreader API. In Chrome it's a developer trial (the origin trial ran in Chrome 141–145): " +
        'on desktop Chrome, enable chrome://flags/#proofreader-api and relaunch. Meanwhile, the simulated mode shows how the ' +
        'highlighting works with a fixed list of mistakes from the sample. It is not the model.'
      : 'The Proofreader API exists here, but Chrome says it is unavailable for these options (device requirements, or a language it ' +
        "doesn't support yet). Try the English sample after reloading, or use the simulated mode, which is not the model.";
  notice.hidden = false;
}

enableBtn.addEventListener('click', () => {
  // create() goes first, inside the click: it may need the user activation.
  const creating = createProofreader(state.options, { onProgress: showProgress });
  enableBtn.hidden = true;
  downloadBox.hidden = false;
  setStatus('Preparing the model…');
  start(() => creating);
});

simulateBtn.addEventListener('click', () => {
  notice.hidden = true;
  setPill(availabilityPill, 'simulated');
  typesMode.textContent = 'simulated';
  start(async () => createSimulatedProofreader());
});

function showProgress(fraction) {
  downloadProgress.value = fraction;
  setStatus(`Downloading the model: ${Math.round(fraction * 100)}%`);
}

async function start(create) {
  try {
    state.proofreader = await create();
  } catch (error) {
    downloadBox.hidden = true;
    setStatus(`Couldn't create the proofreader: ${error.name}: ${error.message}`);
    if (!state.proofreader) enableBtn.hidden = !isProofreaderSupported();
    return;
  }
  downloadBox.hidden = true;
  if (state.proofreader.simulated) setStatus('Simulated mode: a fixed list of mistakes, not the model.');
  else setStatus('Proofreader ready. Edit the text: it is checked as you type.');
  state.live = createLiveProofreader({
    proofreader: state.proofreader,
    getText: currentText,
    onResult: showResults,
    onError: (error) => setStatus(`Proofreading failed: ${error.name}: ${error.message}`),
    // Visual only: announcing every check would talk over the user's typing.
    onBusy: (busy) => {
      busyEl.hidden = !busy;
    },
  });
  checkBtn.disabled = false;
  state.live.now();
}

// --- Results ------------------------------------------------------------------

function showResults(corrections) {
  const visible = corrections.filter((c) => !state.ignored.has(ignoreKey(c)));
  // getText() matched when the result arrived, so offsets map to this DOM.
  state.corrections = attachRanges(editor, visible);
  render();
  const n = state.corrections.length;
  if (state.lastAnnounced !== n) {
    setStatus(n === 0 ? 'No suggestions. Looks good.' : `${n} suggestion${n === 1 ? '' : 's'}.`);
    state.lastAnnounced = n;
  }
}

function render() {
  highlighter.render(state.corrections);
  renderList();
  updateCaretCard();
  const n = state.corrections.length;
  acceptAllBtn.disabled = n === 0;
  acceptAllBtn.textContent = n ? `Accept all (${n})` : 'Accept all';
  summaryEl.textContent = n === 0 ? 'No suggestions.' : `${n} suggestion${n === 1 ? '' : 's'}. Select one to apply it.`;
}

function renderList() {
  listEl.replaceChildren(
    ...state.corrections.map((c) => {
      const li = document.createElement('li');
      li.dataset.category = c.category;

      const apply = document.createElement('button');
      apply.type = 'button';
      apply.className = 'suggestion';
      const label = CATEGORY_LABELS[c.category];
      const from = c.original.trim() ? `“${c.original}”` : 'nothing';
      const to = c.correction ? `“${c.correction}”` : 'nothing';
      apply.setAttribute('aria-label', `${label}: replace ${from} with ${to}`);
      const small = document.createElement('small');
      small.textContent = c.types.length ? c.types.join(', ') : label;
      const del = document.createElement('del');
      del.textContent = c.original || '∅';
      const ins = document.createElement('ins');
      ins.textContent = c.correction || '∅';
      apply.append(small, del, ' → ', ins);
      if (c.explanation) {
        const why = document.createElement('small');
        why.textContent = c.explanation;
        apply.append(why);
      }
      apply.addEventListener('click', () => accept(c));
      apply.addEventListener('mouseenter', () => highlighter.setActive(c));
      apply.addEventListener('mouseleave', () => highlighter.setActive(state.focused));
      apply.addEventListener('focus', () => highlighter.setActive(c));
      apply.addEventListener('blur', () => highlighter.setActive(state.focused));

      const ignore = document.createElement('button');
      ignore.type = 'button';
      ignore.className = 'btn btn-small';
      ignore.textContent = 'Ignore';
      ignore.setAttribute('aria-label', `Ignore ${from}`);
      ignore.addEventListener('click', () => dismiss(c));

      li.append(apply, ignore);
      return li;
    }),
  );
}

// --- Accept / ignore ----------------------------------------------------------

function accept(correction) {
  const ok = applyCorrection(editor, correction);
  state.corrections = state.corrections.filter((c) => c !== correction);
  if (!ok) setStatus('That suggestion no longer matches the text.');
  onEdited();
}

acceptAllBtn.addEventListener('click', () => {
  // Last to first: even if a browser rebuilds text nodes while editing,
  // the corrections still to apply sit before the edit and keep their offsets.
  const segments = readText(editor).segments;
  const ordered = state.corrections
    .map((c) => ({ c, start: currentOffsets(editor, c, segments).startIndex }))
    .sort((a, b) => b.start - a.start)
    .map(({ c }) => c);
  let applied = 0;
  for (const c of ordered) if (applyCorrection(editor, c)) applied++;
  state.corrections = [];
  setStatus(`Applied ${applied} suggestion${applied === 1 ? '' : 's'}.`);
  onEdited();
});

function dismiss(correction) {
  state.ignored.add(ignoreKey(correction));
  state.corrections = state.corrections.filter((c) => c !== correction);
  render();
}

$('at-caret-accept').addEventListener('click', () => state.focused && accept(state.focused));
$('at-caret-ignore').addEventListener('click', () => state.focused && dismiss(state.focused));

// --- Editing ------------------------------------------------------------------

/**
 * After any change to the text: drop the suggestions whose text changed
 * (the live ranges of the rest already moved with the edit), repaint, and
 * schedule a new check.
 */
function onEdited() {
  state.corrections = pruneStale(state.corrections);
  render();
  state.live?.schedule();
}

editor.addEventListener('input', onEdited);

document.addEventListener('selectionchange', updateCaretCard);

function updateCaretCard() {
  const selection = document.getSelection();
  const inEditor = selection?.rangeCount && editor.contains(selection.anchorNode);
  const c = inEditor ? correctionAtSelection(state.corrections, selection) : null;
  if (!c && atCaret.contains(document.activeElement)) return; // keep it while its buttons have focus
  state.focused = c;
  highlighter.setActive(c);
  atCaret.hidden = !c;
  if (!c) return;
  $('at-caret-label').textContent = CATEGORY_LABELS[c.category];
  $('at-caret-original').textContent = c.original || '∅';
  $('at-caret-correction').textContent = c.correction || '∅';
}

$('sample-es').addEventListener('click', () => {
  editor.lang = 'es';
  setEditorText(SAMPLE_ES);
});
$('sample-en').addEventListener('click', () => {
  editor.lang = 'en';
  setEditorText(SAMPLE_EN);
});
$('clear').addEventListener('click', () => {
  setEditorText('');
  editor.focus();
});
checkBtn.addEventListener('click', () => state.live?.now());

addEventListener('pagehide', (event) => {
  if (event.persisted) return; // kept in the back/forward cache: keep everything
  state.live?.cancel();
  state.proofreader?.destroy?.(); // lets Chrome unload the model if nothing else uses it
  highlighter.destroy();
});
