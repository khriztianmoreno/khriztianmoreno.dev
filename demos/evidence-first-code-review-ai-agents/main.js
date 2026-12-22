import { FILES, SNIPPETS, STEP_IDS, STRINGS } from './content.js';
import { resolveLang } from './lang.js';
import { createStore } from './storage.js';

const STATE_KEY = 'efr-practice-state-v1';
const ANSWER_KEY = 'efr-interview-answer-v1';

const store = createStore();
const $ = (id) => document.getElementById(id);

const defaults = () => ({
  step: 0,
  visited: [],
  flags: {},
  flagsChecked: false,
  choices: {},
  evidence: [],
  ownership: [],
  modelShown: false,
});

const state = { ...defaults(), ...store.get(STATE_KEY, {}) };
let lang = resolveLang();
let answer = store.get(ANSWER_KEY, '') || '';

const t = () => STRINGS[lang];
const save = () => store.set(STATE_KEY, state);

/** Small element helper: h('p', { class: 'x', onclick }, 'text', child). */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

const wordCount = (text) => (text.trim() ? text.trim().split(/\s+/).length : 0);

function isComplete(id) {
  switch (id) {
    case 'intro':
    case 'summary':
      return state.visited.includes(id);
    case 'files':
      return state.flagsChecked;
    case 'decisions':
      return t().steps.decisions.questions.every((q) => q.options[state.choices[q.id]]?.correct);
    case 'risks':
      return t().steps.risks.questions.every((q) => state.choices[q.id] === q.answer);
    case 'evidence':
      return state.evidence.length > 0;
    case 'ownership':
      return state.ownership.length === t().steps.ownership.items.length;
    case 'interview':
      return answer.trim().length > 0 && state.modelShown;
    default:
      return false;
  }
}

/* ---------- Chrome: header, language switch, progress, step nav ---------- */

function renderChrome() {
  const s = t();
  document.documentElement.lang = s.htmlLang;
  document.title = s.docTitle;
  $('eyebrow').textContent = s.eyebrow;
  $('title').textContent = s.title;
  $('intro').textContent = s.intro;
  $('lang-label').textContent = s.langLabel;
  for (const button of document.querySelectorAll('[data-lang]')) {
    button.setAttribute('aria-pressed', String(button.dataset.lang === lang));
  }

  const done = STEP_IDS.filter(isComplete).length;
  $('progress-label').textContent = s.progressLabel;
  const bar = $('progress');
  bar.max = STEP_IDS.length;
  bar.value = done;
  $('progress-text').textContent = s.progressText(done, STEP_IDS.length);

  const nav = $('steps-nav');
  nav.setAttribute('aria-label', s.stepsNav);
  const list = h(
    'ol',
    { class: 'step-list' },
    STEP_IDS.map((id, index) => {
      const complete = isComplete(id);
      return h(
        'li',
        {},
        h(
          'button',
          {
            type: 'button',
            id: `nav-${id}`,
            class: 'step-tab',
            'aria-current': index === state.step ? 'step' : null,
            'data-complete': complete ? 'true' : 'false',
            onclick: () => goTo(index),
          },
          h('span', { class: 'step-num', 'aria-hidden': 'true' }, complete ? '✓' : String(index + 1)),
          h('span', {}, s.steps[id].nav),
          complete ? h('span', { class: 'sr-only' }, ` (${s.done})`) : null,
        ),
      );
    }),
  );
  nav.replaceChildren(list);

  $('prev').textContent = `← ${s.prev}`;
  $('next').textContent = `${s.next} →`;
  $('prev').disabled = state.step === 0;
  $('next').disabled = state.step === STEP_IDS.length - 1;
}

/* ---------- Step renderers ---------- */

function choiceQuestion(q, options, renderOption, feedbackFor) {
  const picked = state.choices[q.id];
  const feedback = picked === undefined ? null : feedbackFor(picked);
  return h(
    'fieldset',
    { class: 'panel mt-4' },
    h('legend', { class: 'question' }, q.prompt),
    h(
      'div',
      { class: 'mt-3 grid gap-2', role: 'group' },
      options.map((option, index) => renderOption(option, index, picked)),
    ),
    h(
      'p',
      { class: 'feedback mt-3', role: 'status', 'aria-live': 'polite', 'data-kind': feedback?.kind ?? 'none' },
      feedback?.text ?? '',
    ),
  );
}

const steps = {
  intro(s) {
    return [
      ...s.body.map((p) => h('p', { class: 'lead' }, p)),
      h(
        'div',
        { class: 'mt-5 grid gap-4 sm:grid-cols-2' },
        h('section', { class: 'panel' }, h('h3', { class: 'panel-title' }, s.goalsTitle), h('ul', { class: 'bullets' }, s.goals.map((g) => h('li', {}, g)))),
        h('section', { class: 'panel' }, h('h3', { class: 'panel-title' }, s.questionsTitle), h('ol', { class: 'numbers' }, s.questions.map((q) => h('li', {}, q)))),
      ),
    ];
  },

  files(s) {
    const matches = FILES.filter((f) => Boolean(state.flags[f.path]) === f.flag).length;
    return [
      h(
        'section',
        { class: 'pr-card' },
        h('p', { class: 'pr-title' }, s.prTitle),
        h('p', { class: 'muted mt-1' }, s.ticket),
        h('h3', { class: 'panel-title mt-4' }, s.summaryTitle),
        h('ul', { class: 'bullets' }, s.summary.map((line) => h('li', {}, line))),
      ),
      h('p', { class: 'lead mt-5' }, s.instructions),
      h(
        'ul',
        { class: 'file-list mt-3' },
        FILES.map((file) => {
          const id = `flag-${file.path.replace(/[^a-z0-9]/gi, '-')}`;
          const flagged = Boolean(state.flags[file.path]);
          const verdict = state.flagsChecked ? (file.flag ? s.shouldFlag : s.fine) : null;
          return h(
            'li',
            { class: 'file-row', 'data-match': state.flagsChecked ? String(flagged === file.flag) : null },
            h(
              'div',
              { class: 'file-head' },
              h('input', {
                type: 'checkbox',
                id,
                checked: flagged,
                'aria-label': s.flagLabel(file.path),
                onchange: (e) => {
                  state.flags[file.path] = e.target.checked;
                  save();
                  render();
                },
              }),
              h('label', { for: id, class: 'file-path' }, file.path),
              h('span', { class: 'file-stat' }, file.stat),
              verdict ? h('span', { class: 'pill', 'data-kind': file.flag ? 'warn' : 'ok' }, verdict) : null,
            ),
            state.flagsChecked ? h('p', { class: 'file-note' }, s.notes[file.path]) : null,
          );
        }),
      ),
      h(
        'div',
        { class: 'mt-4 flex flex-wrap items-center gap-3' },
        h(
          'button',
          {
            type: 'button',
            id: 'check-flags',
            class: 'btn btn-primary',
            onclick: () => {
              state.flagsChecked = true;
              save();
              render();
            },
          },
          s.check,
        ),
        h('p', { class: 'muted', role: 'status', 'aria-live': 'polite' }, state.flagsChecked ? s.result(matches, FILES.length) : ''),
      ),
    ];
  },

  decisions(s, root) {
    return [
      h('p', { class: 'lead' }, s.lead),
      ...s.questions.map((q) =>
        choiceQuestion(
          q,
          q.options,
          (option, index, picked) =>
            h(
              'button',
              {
                type: 'button',
                id: `choice-${q.id}-${index}`,
                class: 'option',
                'aria-pressed': String(picked === index),
                'data-result': picked === index ? (option.correct ? 'right' : 'wrong') : null,
                onclick: () => {
                  state.choices[q.id] = index;
                  save();
                  render();
                },
              },
              option.text,
            ),
          (picked) => {
            const option = q.options[picked];
            return option.correct
              ? { kind: 'right', text: `${root.correct} ${option.why}` }
              : { kind: 'wrong', text: `${option.why} ${root.tryAgain}` };
          },
        ),
      ),
    ];
  },

  risks(s, root) {
    return [
      h('p', { class: 'lead' }, s.lead),
      h(
        'div',
        { class: 'mt-4 grid gap-3 lg:grid-cols-2' },
        SNIPPETS.map((snippet) =>
          h(
            'figure',
            { class: 'snippet', id: `snippet-${snippet.id}` },
            h('figcaption', {}, h('strong', {}, s.snippetLabel(snippet.id)), ' · ', h('code', {}, snippet.file)),
            h('pre', { tabindex: '0', 'aria-label': `${s.snippetLabel(snippet.id)}: ${snippet.file}` }, h('code', {}, snippet.code)),
          ),
        ),
      ),
      ...s.questions.map((q) =>
        choiceQuestion(
          q,
          SNIPPETS,
          (snippet, _index, picked) =>
            h(
              'button',
              {
                type: 'button',
                id: `choice-${q.id}-${snippet.id}`,
                class: 'option option-inline',
                'aria-pressed': String(picked === snippet.id),
                'aria-label': s.choose(snippet.id),
                'data-result': picked === snippet.id ? (snippet.id === q.answer ? 'right' : 'wrong') : null,
                onclick: () => {
                  state.choices[q.id] = snippet.id;
                  save();
                  render();
                },
              },
              snippet.id,
            ),
          (picked) =>
            picked === q.answer
              ? { kind: 'right', text: `${root.correct} ${q.why}` }
              : { kind: 'wrong', text: `${s.notes[picked]} ${root.tryAgain}` },
        ),
      ),
    ];
  },

  evidence(s) {
    return [
      h('p', { class: 'lead' }, s.lead),
      h(
        'fieldset',
        { class: 'panel mt-4' },
        h('legend', { class: 'question' }, s.legend),
        h(
          'ul',
          { class: 'checks mt-2' },
          s.items.map((item, index) => {
            const id = `evidence-${index}`;
            return h(
              'li',
              {},
              h('input', {
                type: 'checkbox',
                id,
                checked: state.evidence.includes(index),
                onchange: (e) => {
                  state.evidence = e.target.checked
                    ? [...new Set([...state.evidence, index])].sort((a, b) => a - b)
                    : state.evidence.filter((i) => i !== index);
                  save();
                  render();
                },
              }),
              h('label', { for: id }, item),
            );
          }),
        ),
        h('p', { class: 'muted mt-2' }, s.count(state.evidence.length, s.items.length)),
      ),
      h(
        'div',
        { class: 'mt-4 flex flex-wrap items-center gap-3' },
        h('button', { type: 'button', id: 'copy-evidence', class: 'btn btn-primary', onclick: () => copyEvidence(s) }, s.copy),
        h('p', { id: 'copy-status', class: 'muted', role: 'status', 'aria-live': 'polite' }),
      ),
      h(
        'div',
        { id: 'copy-fallback', class: 'mt-3', hidden: true },
        h('label', { for: 'copy-fallback-text', class: 'muted' }, s.fallbackLabel),
        h('textarea', { id: 'copy-fallback-text', class: 'field mt-1', rows: '10', readonly: true }),
      ),
    ];
  },

  ownership(s) {
    const ready = state.ownership.length === s.items.length;
    return [
      h('p', { class: 'lead' }, s.lead),
      h(
        'fieldset',
        { class: 'panel mt-4' },
        h('legend', { class: 'question' }, s.legend),
        h(
          'ul',
          { class: 'checks mt-2' },
          s.items.map((item, index) => {
            const id = `ownership-${index}`;
            return h(
              'li',
              {},
              h('input', {
                type: 'checkbox',
                id,
                checked: state.ownership.includes(index),
                onchange: (e) => {
                  state.ownership = e.target.checked
                    ? [...new Set([...state.ownership, index])]
                    : state.ownership.filter((i) => i !== index);
                  save();
                  render();
                },
              }),
              h('label', { for: id }, item),
            );
          }),
        ),
      ),
      h('p', { id: 'ownership-verdict', class: 'feedback mt-4', role: 'status', 'aria-live': 'polite', 'data-kind': ready ? 'right' : 'wrong' }, ready ? s.ready : s.notReady),
    ];
  },

  interview(s) {
    return [
      h('blockquote', { class: 'interview-q' }, s.question),
      h('p', { class: 'lead mt-3' }, s.instructions),
      h('label', { for: 'answer', class: 'panel-title mt-4 block' }, s.answerLabel),
      h('textarea', {
        id: 'answer',
        class: 'field mt-1',
        rows: '9',
        placeholder: s.placeholder,
        oninput: (e) => {
          answer = e.target.value;
          if (store.available) store.set(ANSWER_KEY, answer);
          $('answer-meta').textContent = `${s.words(wordCount(answer))} · ${store.available ? s.saved : s.notSaved}`;
          renderChrome();
        },
      }),
      h(
        'div',
        { class: 'mt-2 flex flex-wrap items-center justify-between gap-2' },
        h('p', { id: 'answer-meta', class: 'muted' }, `${s.words(wordCount(answer))} · ${store.available ? s.saved : s.notSaved}`),
        h(
          'button',
          {
            type: 'button',
            id: 'clear-answer',
            class: 'btn btn-small',
            onclick: () => {
              answer = '';
              store.remove(ANSWER_KEY);
              render();
              $('answer')?.focus();
            },
          },
          s.clear,
        ),
      ),
      h(
        'fieldset',
        { class: 'panel mt-4' },
        h('legend', { class: 'question' }, s.rubricLegend),
        h(
          'ul',
          { class: 'checks mt-2' },
          s.rubric.map((item, index) => h('li', {}, h('input', { type: 'checkbox', id: `rubric-${index}` }), h('label', { for: `rubric-${index}` }, item))),
        ),
      ),
      h(
        'button',
        {
          type: 'button',
          id: 'toggle-model',
          class: 'btn mt-4',
          'aria-expanded': String(state.modelShown),
          'aria-controls': 'model-answer',
          onclick: () => {
            state.modelShown = !state.modelShown;
            save();
            render();
          },
        },
        state.modelShown ? s.hide : s.show,
      ),
      h('div', { id: 'model-answer', class: 'model mt-3', hidden: !state.modelShown }, s.model.map((p) => h('p', {}, p))),
    ];
  },

  summary(s) {
    return [
      h('p', { class: 'lead' }, s.lead),
      h(
        'div',
        { class: 'mt-4 grid gap-4 md:grid-cols-3' },
        s.blocks.map((block) =>
          h('section', { class: 'panel' }, h('h3', { class: 'panel-title' }, block.title), h('ul', { class: 'bullets' }, block.items.map((i) => h('li', {}, i)))),
        ),
      ),
      h(
        'div',
        { class: 'mt-5 flex flex-wrap items-center gap-3' },
        h(
          'button',
          {
            type: 'button',
            id: 'restart',
            class: 'btn',
            onclick: () => {
              Object.assign(state, defaults());
              save();
              render();
              $('step-heading')?.focus();
              $('live').textContent = s.restartDone;
            },
          },
          s.restart,
        ),
      ),
    ];
  },
};

async function copyEvidence(s) {
  const lines = s.items.map((item, index) => `- [${state.evidence.includes(index) ? 'x' : ' '}] ${item}`);
  const text = `${s.copyHeading}\n\n${lines.join('\n')}\n`;
  const status = $('copy-status');
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
    await navigator.clipboard.writeText(text);
    status.textContent = s.copied;
    $('copy-fallback').hidden = true;
  } catch {
    const box = $('copy-fallback');
    const area = $('copy-fallback-text');
    area.value = text;
    box.hidden = false;
    area.focus();
    area.select();
    status.textContent = s.copyFallback;
  }
}

/* ---------- Render and navigation ---------- */

function render() {
  const focusedId = document.activeElement?.id;
  const id = STEP_IDS[state.step];
  if (!state.visited.includes(id)) {
    state.visited.push(id);
    save();
  }
  const s = t();
  const stepStrings = s.steps[id];
  const container = $('step');
  container.replaceChildren(
    h('p', { class: 'step-count' }, s.stepOf(state.step + 1, STEP_IDS.length)),
    h('h2', { id: 'step-heading', class: 'step-title', tabindex: '-1' }, stepStrings.title),
    ...steps[id](stepStrings, s),
  );
  const answerBox = $('answer');
  if (answerBox) answerBox.value = answer;
  renderChrome();
  if (focusedId && $(focusedId)) $(focusedId).focus();
}

function goTo(index) {
  state.step = Math.max(0, Math.min(STEP_IDS.length - 1, index));
  save();
  render();
  $('step-heading')?.focus();
}

function setLang(next) {
  if (next === lang) return;
  lang = next;
  render();
}

$('prev').addEventListener('click', () => goTo(state.step - 1));
$('next').addEventListener('click', () => goTo(state.step + 1));
for (const button of document.querySelectorAll('[data-lang]')) {
  button.addEventListener('click', () => setLang(button.dataset.lang));
}

render();
