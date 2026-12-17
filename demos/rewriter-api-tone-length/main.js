import {
  checkAvailability,
  coreOptions,
  createRewriterCache,
  createRewriteSession,
  describeError,
} from './message-rewriter.js';
import { createSimulatedRewriter, lookupCanned, SAMPLES, SimulatedNotFoundError } from './simulated-rewriter.js';
import { changedShare, diffWords } from './word-diff.js';

const $ = (id) => document.getElementById(id);
const original = $('original');
const contextInput = $('context');
const recipient = $('recipient');
const availabilityPill = $('rewriter-availability');
const cacheSizeEl = $('cache-size');
const inputQuotaEl = $('input-quota');
const notice = $('notice');
const noticeText = $('notice-text');
const simulateBtn = $('simulate');
const downloadBox = $('download');
const downloadProgress = $('download-progress');
const statusEl = $('status');
const rewriteBtn = $('rewrite');
const stopBtn = $('stop');
const streamToggle = $('stream');
const beforeEl = $('before');
const afterEl = $('after');
const proposalOptionsEl = $('proposal-options');
const acceptBtn = $('accept');
const regenerateBtn = $('regenerate');
const undoBtn = $('undo');
const diffToggle = $('show-diff');
const changedEl = $('changed');

const state = {
  /** 'pending' | 'unsupported' | 'unavailable' | 'downloadable' | 'downloading' | 'available' | 'simulated' */
  mode: 'pending',
  cache: createRewriterCache(),
  session: null,
  /** The last finished rewrite: { text, output, options, context }. */
  proposal: null,
  /** The inputs of the last run, for Regenerate. */
  lastRequest: null,
  /** What the message said before each Accept, newest last. */
  undoStack: [],
};
state.session = createRewriteSession({ cache: state.cache });

const setStatus = (text) => {
  statusEl.textContent = text;
};
const setPill = (kind, text = kind) => {
  availabilityPill.dataset.kind = kind;
  availabilityPill.textContent = text;
};
const radioValue = (name) => document.querySelector(`input[name="${name}"]:checked`).value;
const setRadio = (name, value) => {
  document.querySelector(`input[name="${name}"][value="${value}"]`).checked = true;
};
const describeOptions = ({ tone, length, format }) => `tone=${tone} · length=${length} · format=${format}`;

// --- Startup ------------------------------------------------------------------

loadSample(SAMPLES[0]);
init();

async function init() {
  const availability = await checkAvailability(coreOptions());
  state.mode = availability;
  setPill(availability);
  if (availability === 'unsupported' || availability === 'unavailable') {
    showNotice(availability);
    return;
  }
  if (availability === 'available') {
    setStatus('The model is on this device. Pick a tone and a length, and press Rewrite.');
  } else {
    // "downloadable" or "downloading": the first Rewrite click starts or joins the download.
    setStatus('The model is not on this device yet. Your first Rewrite downloads it: Chrome needs that click.');
  }
}

function showNotice(availability) {
  noticeText.textContent =
    availability === 'unsupported'
      ? "This browser doesn't expose the Rewriter API. In Chrome it's a developer trial (its origin trial has ended): on desktop " +
        'Chrome, enable chrome://flags/#rewriter-api and relaunch. Meanwhile, the simulated mode shows the whole flow with rewrites of ' +
        'the three samples written by hand. It is not the model.'
      : 'The Rewriter API exists here, but Chrome says it is unavailable for these options (device requirements, or Spanish not ' +
        'supported in this build). You can try the simulated mode, which is not the model.';
  notice.hidden = false;
  rewriteBtn.disabled = true;
}

simulateBtn.addEventListener('click', () => {
  notice.hidden = true;
  state.mode = 'simulated';
  setPill('simulated');
  state.cache.destroyAll();
  state.cache = createRewriterCache({ create: (options) => createSimulatedRewriter(options) });
  state.session = createRewriteSession({ cache: state.cache });
  rewriteBtn.disabled = false;
  setStatus('Simulated mode: hand-written rewrites of the three samples, not the model.');
});

// --- Samples ------------------------------------------------------------------

function loadSample(sample) {
  original.value = sample.text;
  contextInput.value = sample.context;
  recipient.textContent = sample.to;
  setRadio('tone', sample.suggested.tone);
  setRadio('length', sample.suggested.length);
  onMessageEdited();
}

for (const button of document.querySelectorAll('[data-sample]')) {
  button.addEventListener('click', () => loadSample(SAMPLES.find((s) => s.id === button.dataset.sample)));
}

$('clear').addEventListener('click', () => {
  original.value = '';
  contextInput.value = '';
  recipient.textContent = '';
  onMessageEdited();
  original.focus();
});

// --- Rewrite, regenerate, stop -------------------------------------------------

rewriteBtn.addEventListener('click', () => {
  const options = coreOptions({ tone: radioValue('tone'), length: radioValue('length'), format: radioValue('format') });
  run({ text: original.value, options, context: contextInput.value.trim() || undefined, stream: streamToggle.checked });
});

regenerateBtn.addEventListener('click', () => {
  // Same options and context as last time, on the message as it is now.
  if (state.lastRequest) run({ ...state.lastRequest, text: original.value, stream: streamToggle.checked });
});

stopBtn.addEventListener('click', () => state.session.stop());

/**
 * Starts a rewrite. Called straight from a click: `session.run()` reaches
 * `create()` before its first await, so a model download still has the
 * user activation.
 */
async function run(request) {
  if (!request.text.trim()) {
    setStatus('Write or load a message first.');
    return;
  }
  const needsDownload = !state.cache.has(request.options) && state.mode !== 'available' && state.mode !== 'simulated';
  const pending = state.session.run({
    ...request,
    onChunk: (_, soFar) => scheduleOutput(soFar),
    onProgress: needsDownload ? showProgress : undefined,
  });

  state.lastRequest = { text: request.text, options: request.options, context: request.context };
  state.proposal = null;
  beforeEl.textContent = request.text;
  afterEl.textContent = '';
  afterEl.setAttribute('aria-busy', 'true');
  proposalOptionsEl.textContent = describeOptions(request.options);
  changedEl.textContent = '';
  setBusy(true);
  setStatus(needsDownload ? 'Preparing the model…' : 'Rewriting…');
  if (state.mode === 'simulated') noteCanned(request);

  const result = await pending;
  if (result.status === 'superseded') return; // a newer run owns the UI now
  setBusy(false);
  downloadBox.hidden = true;
  afterEl.setAttribute('aria-busy', 'false');
  updateCacheInfo(result.rewriter);

  if (result.status === 'done') {
    if (state.mode === 'downloadable' || state.mode === 'downloading') {
      state.mode = 'available';
      setPill('available');
    }
    state.proposal = { text: result.text, output: result.output, options: result.options, context: result.context };
    renderProposal();
    setStatus('Rewrite ready. Compare it with your message, then Accept it or Regenerate.');
  } else if (result.status === 'stopped') {
    flushOutput(result.output);
    setStatus('Stopped. A partial rewrite can’t be accepted: press Rewrite or Regenerate to get a complete one.');
  } else {
    afterEl.textContent = '';
    setStatus(
      result.error instanceof SimulatedNotFoundError ? result.error.message : `Couldn’t rewrite: ${describeError(result.error)}`,
    );
  }
  updateButtons();
}

/** In simulated mode, says when there's no hand-written text for the exact combination. */
function noteCanned({ text, options }) {
  try {
    const { key, exact } = lookupCanned(text, options);
    if (exact) return;
    const [tone, length] = key.split('|');
    setStatus(`Simulated mode has no hand-written text for this combination; showing tone=${tone}, length=${length}.`);
  } catch {
    // Not a sample: run() reports it when the rewrite fails.
  }
}

function showProgress(fraction) {
  downloadBox.hidden = false;
  downloadProgress.value = fraction;
  setStatus(`Downloading the model: ${Math.round(fraction * 100)}%`);
}

function setBusy(busy) {
  rewriteBtn.textContent = busy ? 'Rewrite again' : 'Rewrite';
  stopBtn.disabled = !busy;
  if (busy) {
    acceptBtn.disabled = true;
    regenerateBtn.disabled = true;
  }
}

function updateCacheInfo(rewriter) {
  cacheSizeEl.textContent = String(state.cache.size);
  if (rewriter) inputQuotaEl.textContent = Number.isFinite(rewriter.inputQuota) ? String(rewriter.inputQuota) : '∞';
}

// --- Streaming output without a repaint per chunk -----------------------------

let pendingText = null;
let frame = 0;

/** Chunks can arrive faster than frames: paint at most once per frame. */
function scheduleOutput(text) {
  pendingText = text;
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    if (pendingText !== null) afterEl.textContent = pendingText;
    pendingText = null;
  });
}

function flushOutput(text) {
  cancelAnimationFrame(frame);
  frame = 0;
  pendingText = null;
  afterEl.textContent = text;
}

// --- Preview, accept, undo ----------------------------------------------------

function renderProposal() {
  const proposal = state.proposal;
  if (!proposal) return;
  flushOutput(proposal.output);
  beforeEl.textContent = proposal.text;
  changedEl.textContent = '';
  if (!diffToggle.checked) return;
  const parts = diffWords(proposal.text, proposal.output);
  if (!parts) {
    changedEl.textContent = 'Too long to diff: showing both texts as they are.';
    return;
  }
  beforeEl.replaceChildren(...parts.filter((p) => p.type !== 'ins').map((p) => partNode(p, 'del')));
  afterEl.replaceChildren(...parts.filter((p) => p.type !== 'del').map((p) => partNode(p, 'ins')));
  const share = changedShare(parts);
  changedEl.textContent = `${Math.round(share * 100)}% of the rewritten words are new.`;
}

function partNode(part, changedTag) {
  if (part.type === 'same') return document.createTextNode(part.text);
  const el = document.createElement(changedTag);
  el.textContent = part.text;
  return el;
}

diffToggle.addEventListener('change', renderProposal);

acceptBtn.addEventListener('click', () => {
  const proposal = state.proposal;
  if (!proposal) return;
  if (original.value !== proposal.text) {
    setStatus('Your message changed after this rewrite. Regenerate to rewrite the current text.');
    updateButtons();
    return;
  }
  state.undoStack.push(original.value);
  original.value = proposal.output;
  state.proposal = null;
  setStatus('Accepted. Your message now has the rewritten text; Undo brings back the previous one.');
  updateButtons();
  original.focus();
});

undoBtn.addEventListener('click', () => {
  const previous = state.undoStack.pop();
  if (previous === undefined) return;
  original.value = previous;
  setStatus('Undone. Your message is back to what it was before the last Accept.');
  updateButtons();
  original.focus();
});

function onMessageEdited() {
  updateButtons();
}

original.addEventListener('input', onMessageEdited);

function updateButtons() {
  const running = state.session.running;
  const fresh = state.proposal && original.value === state.proposal.text;
  acceptBtn.disabled = running || !fresh;
  acceptBtn.title = state.proposal && !fresh ? 'Your message changed after this rewrite' : '';
  regenerateBtn.disabled = running || !state.lastRequest;
  undoBtn.disabled = state.undoStack.length === 0;
}

addEventListener('pagehide', (event) => {
  if (event.persisted) return; // kept in the back/forward cache: keep everything
  state.session.stop();
  state.cache.destroyAll(); // lets Chrome unload the model if nothing else uses it
});
