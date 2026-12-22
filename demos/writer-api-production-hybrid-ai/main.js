import { coreOptions, describeError } from './writer-core.js';
import { cloudTier, createHybridWriter, createMetrics, nativeWriterTier, promptApiTier } from './hybrid-writer.js';
import {
  buildTask,
  DEFAULT_CONTEXT,
  SAMPLES,
  SimulatedNotFoundError,
  simulatedCloudBackend,
  simulatedOnDeviceApi,
} from './simulated.js';

/**
 * Captured before anything can install the polyfill: from then on,
 * `self.Writer` could be the polyfill (it marks itself with `__isPolyfill`).
 */
const NATIVE_WRITER = 'Writer' in self && !self.Writer.__isPolyfill ? self.Writer : null;

/** The official polyfill, pinned. Loaded only where `LanguageModel` exists. */
const POLYFILL_URL = 'https://cdn.jsdelivr.net/npm/writer-rewriter-polyfills@1.0.2/dist/writer.js';

const $ = (id) => document.getElementById(id);
const notesEl = $('notes');
const contextEl = $('context');
const writeBtn = $('write');
const stopBtn = $('stop');
const streamToggle = $('stream');
const statusEl = $('status');
const outputEl = $('output');
const sourceEl = $('source');
const useBtn = $('use');
const descriptionEl = $('description');
const downloadBox = $('download');
const downloadText = $('download-text');
const downloadBtn = $('download-btn');

const switches = {
  allowCloud: $('allow-cloud'),
  simDevice: $('sim-device'),
  hideNative: $('hide-native'),
  hidePrompt: $('hide-prompt'),
  cloudOffline: $('cloud-offline'),
  failNext: $('fail-next'),
};

const TIER_INFO = {
  native: 'Chrome: developer trial behind a flag, proposed for removal. Edge: developer preview behind a flag.',
  'prompt-api': 'writer-rewriter-polyfills on window.LanguageModel (Prompt API, Chrome desktop).',
  cloud: 'Simulated here: no network, hand-written text. In a real app, your server or Firebase AI Logic.',
  none: 'No AI. The button steps aside and the description field stays yours.',
};

const SOURCE_LABEL = {
  native: 'Written on this device (native Writer API)',
  'prompt-api': 'Written on this device (Prompt API, via the polyfill)',
  cloud: 'Written in the cloud',
};

const metrics = createMetrics();
const state = { hybrid: null, tiers: [], proposal: null, routeSeq: 0, pending: null };

// --- Tiers ----------------------------------------------------------------------

function realTiers() {
  return [
    nativeWriterTier({ getWriter: () => NATIVE_WRITER }),
    promptApiTier({
      getLanguageModel: () => self.LanguageModel,
      loadPolyfill: async () => {
        log(`Loading the polyfill from ${POLYFILL_URL}`);
        const module = await import(POLYFILL_URL);
        return module.Writer;
      },
    }),
    cloudTier({
      label: 'Cloud (simulated)',
      allowed: () => switches.allowCloud.checked,
      backend: simulatedCloudBackend({ offline: () => switches.cloudOffline.checked }),
    }),
  ];
}

function simulatedTiers() {
  const native = simulatedOnDeviceApi({ initial: 'downloadable', downloadMs: 2000 });
  const prompt = simulatedOnDeviceApi({ initial: 'available' });
  const tiers = realTiers();
  tiers[0] = { ...nativeWriterTier({ getWriter: () => native }), label: 'Native Writer API (simulated)' };
  tiers[1] = {
    ...promptApiTier({ getLanguageModel: () => true, loadPolyfill: async () => prompt }),
    label: 'Writer polyfill on the Prompt API (simulated)',
  };
  return tiers;
}

function buildHybrid() {
  state.hybrid?.stop();
  state.hybrid?.destroyAll();
  const simulatedDevice = switches.simDevice.checked;
  state.tiers = simulatedDevice ? simulatedTiers() : realTiers();
  state.hybrid = createHybridWriter({
    tiers: state.tiers,
    metrics,
    skip: (tier) =>
      (tier.id === 'native' && switches.hideNative.checked) || (tier.id === 'prompt-api' && switches.hidePrompt.checked),
    beforeCall(tier) {
      if (tier.kind !== 'on-device' || !switches.failNext.checked) return;
      switches.failNext.checked = false;
      log(`${tier.label}: injected UnknownError`);
      throw new DOMException(`Simulated runtime failure in ${tier.label}`, 'UnknownError');
    },
    isSimulated: (tier) => tier.kind === 'cloud' || simulatedDevice,
  });
  buildTierRows();
}

// --- Routing panel ---------------------------------------------------------------

const rows = {};

function buildTierRows() {
  const list = $('tiers');
  list.replaceChildren();
  const entries = [...state.tiers.map((t) => [t.id, t.label]), ['none', 'Nobody (write it yourself)']];
  entries.forEach(([id, label], index) => {
    const item = document.createElement('li');
    item.className = 'tier';
    item.dataset.tier = id;
    const head = document.createElement('div');
    head.className = 'flex flex-wrap items-center justify-between gap-2';
    const name = document.createElement('p');
    name.className = 'text-sm font-medium';
    name.textContent = `${index + 1}. ${label}`;
    const pill = document.createElement('span');
    pill.className = 'pill';
    pill.textContent = id === 'none' ? 'always' : 'checking…';
    head.append(name, pill);
    const info = document.createElement('p');
    info.className = 'mt-1 text-xs text-slate-500';
    info.textContent = TIER_INFO[id];
    const progress = document.createElement('progress');
    progress.className = 'mt-2 w-full';
    progress.max = 1;
    progress.value = 0;
    progress.hidden = true;
    progress.setAttribute('aria-label', `${label}: model download`);
    item.append(head, info, progress);
    list.append(item);
    rows[id] = { item, pill, progress };
  });
}

function currentOptions() {
  return coreOptions({ tone: radioValue('tone'), length: radioValue('length') });
}

async function refreshRouting() {
  const seq = ++state.routeSeq;
  const decision = await state.hybrid.route(currentOptions());
  if (seq !== state.routeSeq) return decision; // a newer check is on its way
  for (const { tier, state: availability } of decision.report) {
    rows[tier.id].pill.textContent = availability;
    rows[tier.id].pill.dataset.kind = availability;
  }
  const chosenId = decision.chosen?.tier.id ?? 'none';
  for (const [id, row] of Object.entries(rows)) row.item.dataset.chosen = String(id === chosenId);
  state.pending = decision.pendingDownload;
  downloadBox.hidden = !state.pending;
  if (state.pending) {
    downloadText.textContent = `${state.pending.tier.label} says "${state.pending.state}". Requests go to ${
      decision.chosen.tier.label
    } meanwhile. Downloading the model is your call: it's large, and it happens once per device.`;
  }
  return decision;
}

// --- Writing -------------------------------------------------------------------

const setStatus = (text) => (statusEl.textContent = text);
const radioValue = (name) => document.querySelector(`input[name="${name}"]:checked`).value;

let frame = 0;
let pendingText = null;
function schedulePaint(text) {
  pendingText = text;
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    if (pendingText !== null) outputEl.textContent = pendingText;
    pendingText = null;
  });
}
function paintNow(text) {
  cancelAnimationFrame(frame);
  frame = 0;
  pendingText = null;
  outputEl.textContent = text;
}

function showSource(tier) {
  sourceEl.hidden = !tier;
  if (!tier) return;
  sourceEl.dataset.kind = tier.kind === 'cloud' ? 'cloud' : 'available';
  const simulated = tier.label.includes('simulated') || tier.kind === 'cloud';
  sourceEl.textContent = `${SOURCE_LABEL[tier.id]}${simulated ? ' · simulated' : ''}`;
}

writeBtn.addEventListener('click', () => run());
stopBtn.addEventListener('click', () => state.hybrid.stop());

async function run() {
  const notes = notesEl.value;
  if (!notes.trim()) {
    setStatus('Write some notes first.');
    return;
  }
  const options = currentOptions();
  const context = contextEl.value.trim() || undefined;
  state.proposal = null;
  useBtn.disabled = true;
  paintNow('');
  showSource(null);
  outputEl.setAttribute('aria-busy', 'true');
  stopBtn.disabled = false;
  setStatus('Choosing who writes…');

  const result = await state.hybrid.run({
    task: buildTask(notes),
    options,
    context,
    stream: streamToggle.checked,
    onAttempt(tier, availability) {
      log(`Trying ${tier.label} (${availability})`);
      for (const [id, row] of Object.entries(rows)) row.item.dataset.chosen = String(id === tier.id);
      showSource(tier);
      setStatus(
        availability === 'available'
          ? `Writing with ${tier.label}…`
          : `${tier.label} needs a model download first. Downloading (progress above)…`,
      );
    },
    onProgress(tier, fraction) {
      const row = rows[tier.id];
      row.progress.hidden = fraction >= 1;
      row.progress.value = fraction;
    },
    onChunk: (_chunk, soFar) => schedulePaint(soFar),
  });

  if (result.status === 'superseded') return;
  stopBtn.disabled = true;
  outputEl.setAttribute('aria-busy', 'false');
  for (const attempt of result.attempts ?? []) {
    log(`${attempt.tier.label} failed: ${attempt.error.name}. ${result.status === 'done' ? 'Fell back.' : ''}`);
  }

  switch (result.status) {
    case 'done': {
      paintNow(result.output);
      showSource(result.tier);
      state.proposal = { notes, output: result.output };
      useBtn.disabled = false;
      const fellBack = result.attempts.length ? ` after ${result.attempts.length} failed attempt(s)` : '';
      setStatus(`Done: ${result.tier.label}${fellBack}. Read it, then press "Use this text" if it's right.`);
      break;
    }
    case 'stopped':
      paintNow(result.output);
      setStatus('Stopped. A partial text can\'t be used; write again for a full one.');
      break;
    case 'no-ai':
      paintNow('');
      showSource(null);
      setStatus(
        result.attempts.length
          ? 'Every allowed tier failed. Your notes are still here: write the description yourself, or try again.'
          : 'Nobody can write here: no on-device model, and the cloud is not allowed. Write the description yourself; your notes are still here.',
      );
      descriptionEl.focus();
      break;
    case 'error': {
      const message =
        result.error instanceof SimulatedNotFoundError ? result.error.message : describeError(result.error);
      setStatus(`${result.tier.label}: ${message}`);
      log(`${result.tier.label}: ${result.error.name}: ${result.error.message}`);
      break;
    }
  }
  renderMetrics();
  void refreshRouting();
}

useBtn.addEventListener('click', () => {
  if (!state.proposal) return;
  if (state.proposal.notes !== notesEl.value) {
    setStatus('The notes changed after this text was written. Write again for the current notes.');
    return;
  }
  descriptionEl.value = state.proposal.output;
  setStatus('Copied to the shop description. You can still edit it.');
});

downloadBtn.addEventListener('click', async () => {
  const pending = state.pending;
  if (!pending) return;
  downloadBtn.disabled = true;
  log(`Downloading for ${pending.tier.label}`);
  try {
    // Inside the click: a download needs a user activation.
    await state.hybrid.prepare(pending.tier.id, currentOptions(), {
      onProgress(fraction) {
        rows[pending.tier.id].progress.hidden = fraction >= 1;
        rows[pending.tier.id].progress.value = fraction;
      },
    });
    log(`${pending.tier.label}: model ready`);
  } catch (error) {
    setStatus(`${pending.tier.label}: ${describeError(error)}`);
  } finally {
    downloadBtn.disabled = false;
    void refreshRouting();
  }
});

// --- Counters and log --------------------------------------------------------------

function renderMetrics() {
  const snap = metrics.snapshot();
  const body = $('metrics-rows');
  body.replaceChildren(
    ...state.tiers.map((tier) => {
      const t = snap.tiers[tier.id] ?? { ok: 0, failed: 0, lastMs: null, lastFirstChunkMs: null, simulated: false };
      const tag = t.simulated ? ' (simulated)' : '';
      const ms = (value) => (value == null ? '—' : `${value} ms${tag}`);
      const tr = document.createElement('tr');
      for (const value of [tier.label, t.ok, t.failed, ms(t.lastMs), ms(t.lastFirstChunkMs)]) {
        const td = document.createElement('td');
        td.textContent = String(value);
        tr.append(td);
      }
      return tr;
    }),
  );
  $('metrics-totals').textContent = `fallbacks: ${snap.fallbacks} · evicted writers: ${snap.evictions} · requests nobody could answer: ${snap.noAi}`;
}

function log(text) {
  const item = document.createElement('li');
  item.textContent = `${new Date().toLocaleTimeString()}  ${text}`;
  $('log').prepend(item);
  while ($('log').children.length > 50) $('log').lastChild.remove();
}

// --- Samples and switches ------------------------------------------------------------

function loadSample(sample) {
  notesEl.value = sample.notes;
  contextEl.value = DEFAULT_CONTEXT;
}
for (const button of document.querySelectorAll('[data-sample]')) {
  button.addEventListener('click', () => loadSample(SAMPLES.find((s) => s.id === button.dataset.sample)));
}

switches.simDevice.addEventListener('change', () => {
  log(`Simulated device ${switches.simDevice.checked ? 'ON' : 'OFF'}: writers destroyed, tiers rebuilt`);
  buildHybrid();
  renderMetrics();
  void refreshRouting();
});
for (const key of ['allowCloud', 'hideNative', 'hidePrompt', 'cloudOffline']) {
  switches[key].addEventListener('change', () => void refreshRouting());
}
for (const input of document.querySelectorAll('input[name="tone"], input[name="length"]')) {
  input.addEventListener('change', () => void refreshRouting());
}
$('recheck').addEventListener('click', () => void refreshRouting());

addEventListener('pagehide', (event) => {
  if (!event.persisted) state.hybrid.destroyAll();
});

// --- Start -----------------------------------------------------------------------

loadSample(SAMPLES[0]);
buildHybrid();
renderMetrics();
// availability() is fine on load; create() waits for a click.
refreshRouting().then((decision) => {
  const chosen = decision.chosen?.tier;
  setStatus(
    chosen
      ? `Ready: requests go to ${chosen.label}.`
      : 'No on-device model here, and the cloud is not allowed. Allow the cloud, or simulate a device with on-device AI, to see the routing.',
  );
  log(`Native Writer: ${NATIVE_WRITER ? 'present' : 'absent'} · LanguageModel: ${'LanguageModel' in self ? 'present' : 'absent'}`);
});
