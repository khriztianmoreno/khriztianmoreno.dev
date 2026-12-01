/**
 * Reusable helpers: turn a free-form chat message into a validated order
 * object with Chrome's built-in Prompt API (Gemini Nano) and a JSON Schema
 * passed as `responseConstraint`.
 *
 * The schema constrains the *shape* of the output. `validateOrder()` checks
 * what the schema can't: that the answer makes sense and is grounded in the
 * original message.
 */

/** The output contract. Keep it a plain object literal: it's sent to the model as-is. */
export const ORDER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items', 'fulfillment', 'address', 'paymentMethod', 'notes'],
  properties: {
    items: {
      type: 'array',
      minItems: 1,
      maxItems: 20,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['quantity', 'name', 'notes'],
        properties: {
          quantity: { type: 'integer', minimum: 1, maximum: 99 },
          name: { type: 'string', minLength: 1, maxLength: 80 },
          notes: { type: 'string', maxLength: 120 },
        },
      },
    },
    fulfillment: { enum: ['delivery', 'pickup', 'unknown'] },
    address: { type: ['string', 'null'], maxLength: 160 },
    paymentMethod: { enum: ['cash', 'card', 'transfer', 'unknown'] },
    notes: { type: 'string', maxLength: 200 },
  },
};

export const SYSTEM_PROMPT = `You turn customer chat messages into food orders.
Rules:
- One entry per distinct item. "quantity" is a whole number.
- Put modifiers such as "no onions" or "large" in the item's "notes"; use "" when there are none.
- Copy the delivery address exactly as written. Use null when the message has no address. Never invent one.
- "fulfillment" is "pickup" if the customer will pick it up, "delivery" if it must be sent, otherwise "unknown".
- "paymentMethod" is "unknown" unless the message states it. Bank or app transfers are "transfer".
- "notes" is for anything else relevant to the whole order, or "".`;

/** Same options for availability() and create(), as the docs ask. */
export const SESSION_OPTIONS = {
  expectedInputs: [{ type: 'text', languages: ['en', 'es'] }],
  expectedOutputs: [{ type: 'text', languages: ['en', 'es'] }],
};

export function isPromptApiSupported() {
  return 'LanguageModel' in self;
}

/**
 * Returns 'unsupported' when the API doesn't exist, or one of the
 * `availability()` values: 'unavailable' | 'downloadable' | 'downloading' | 'available'.
 */
export async function getAvailability() {
  if (!isPromptApiSupported()) return 'unsupported';
  try {
    return await LanguageModel.availability(SESSION_OPTIONS);
  } catch {
    return 'unavailable';
  }
}

let baseSessionPromise = null;

/**
 * One base session per page, with the system prompt already processed. Each
 * parse runs on a clone, so orders never leak into each other's context.
 * If the model still has to be downloaded, call this from a click: `create()`
 * needs user activation in that case.
 *
 * @param {{ onProgress?: (fraction: number) => void }} [options]
 */
export function getBaseSession({ onProgress } = {}) {
  if (!isPromptApiSupported()) return Promise.resolve(null);

  baseSessionPromise ??= LanguageModel.create({
    ...SESSION_OPTIONS,
    initialPrompts: [{ role: 'system', content: SYSTEM_PROMPT }],
    monitor(m) {
      // `loaded` is a fraction between 0 and 1 (`total` is always 1).
      m.addEventListener('downloadprogress', (e) => onProgress?.(e.loaded));
    },
  }).catch((error) => {
    baseSessionPromise = null; // allow a retry, e.g. after a click
    throw error;
  });

  return baseSessionPromise;
}

export function buildPrompt(message) {
  return `Extract the order from this WhatsApp message:\n\n"""\n${message}\n"""`;
}

/**
 * Parses `message` into an order and validates it. Problems the model can fix
 * (an invented address, a duplicated line) get one retry with feedback.
 * Missing information never does: no prompt can fix what the customer didn't
 * write, so those go straight to a human.
 *
 * @param {LanguageModel} baseSession
 * @param {string} message
 * @param {{ signal?: AbortSignal, maxRetries?: number }} [options]
 * @returns {Promise<{ attempts: Array<{ raw: string, problems: Problem[] }>, order: object, problems: Problem[] }>}
 */
export async function parseOrder(baseSession, message, { signal, maxRetries = 1 } = {}) {
  const session = await baseSession.clone({ signal });
  const attempts = [];
  try {
    let input = buildPrompt(message);
    for (let attempt = 0; ; attempt++) {
      const raw = await session.prompt(input, { responseConstraint: ORDER_SCHEMA, signal });
      // With a schema, the spec guarantees a JSON.parse-able string (or a SyntaxError rejection).
      const order = JSON.parse(raw);
      const problems = validateOrder(order, message);
      attempts.push({ raw, problems });

      const fixable = problems.filter((p) => p.action === 'retry');
      if (fixable.length === 0 || attempt >= maxRetries) return { attempts, order, problems };

      input = `Your previous answer has these problems:\n${fixable.map((p) => `- ${p.message}`).join('\n')}\n` +
        'Fix only these, using only information from the original message, and answer again.';
    }
  } finally {
    session.destroy();
  }
}

/**
 * The same prompt without `responseConstraint`, for comparison. Returns the
 * raw text and what a naive `JSON.parse` makes of it.
 *
 * @param {LanguageModel} baseSession
 * @param {string} message
 * @param {{ signal?: AbortSignal }} [options]
 */
export async function parseOrderUnconstrained(baseSession, message, { signal } = {}) {
  const session = await baseSession.clone({ signal });
  try {
    const raw = await session.prompt(`${buildPrompt(message)}\n\nReply with JSON only.`, { signal });
    try {
      const value = JSON.parse(raw);
      return { raw, parsed: true, problems: validateOrder(value, message) };
    } catch (error) {
      return { raw, parsed: false, problems: [{ message: `JSON.parse failed: ${error.message}`, action: 'retry' }] };
    }
  } finally {
    session.destroy();
  }
}

// ---------------------------------------------------------------------------
// Validation: structure first (cheap insurance), then meaning.
// ---------------------------------------------------------------------------

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Lowercase, strip accents and punctuation, so "Azúcar" matches "azucar". */
export function normalize(text) {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Words of `text`, with a naive plural strip so "pizza" matches "pizzas". */
function tokens(text) {
  return normalize(text)
    .split(' ')
    .filter(Boolean)
    .map((t) => (t.length > 3 ? t.replace(/s$/, '') : t));
}

/**
 * @typedef {{ message: string, action: 'retry' | 'ask' }} Problem
 * 'retry': the model got it wrong and can fix it from the message.
 * 'ask': the message lacks the information; a human has to ask the customer.
 */

/**
 * Returns the problems found (empty means valid). The structural checks
 * mirror ORDER_SCHEMA; the semantic ones are rules a JSON Schema can't express.
 *
 * @param {unknown} order
 * @param {string} message the original chat message, to check grounding
 * @returns {Problem[]}
 */
export function validateOrder(order, message) {
  const problems = [];
  const retry = (text) => problems.push({ message: text, action: 'retry' });
  const ask = (text) => problems.push({ message: text, action: 'ask' });

  // 1. Structure: cheap insurance (and what catches the no-schema path).
  if (!isObject(order)) return [{ message: 'The answer is not a JSON object.', action: 'retry' }];

  const allowed = Object.keys(ORDER_SCHEMA.properties);
  for (const key of Object.keys(order)) {
    if (!allowed.includes(key)) retry(`Unexpected field "${key}".`);
  }
  for (const key of ORDER_SCHEMA.required) {
    if (!(key in order)) retry(`Missing field "${key}".`);
  }

  const { items, fulfillment, address, paymentMethod } = order;
  if (!Array.isArray(items) || items.length === 0) {
    retry('"items" must be a non-empty array.');
  } else {
    items.forEach((item, i) => {
      if (!isObject(item)) return retry(`items[${i}] is not an object.`);
      if (!Number.isInteger(item.quantity) || item.quantity < 1) {
        retry(`items[${i}].quantity must be a whole number of at least 1.`);
      }
      if (typeof item.name !== 'string' || !item.name.trim()) retry(`items[${i}].name is empty.`);
      if (typeof item.notes !== 'string') retry(`items[${i}].notes must be a string.`);
    });
  }
  if (!ORDER_SCHEMA.properties.fulfillment.enum.includes(fulfillment)) {
    retry(`"fulfillment" must be one of ${ORDER_SCHEMA.properties.fulfillment.enum.join(', ')}.`);
  }
  if (!ORDER_SCHEMA.properties.paymentMethod.enum.includes(paymentMethod)) {
    retry(`"paymentMethod" must be one of ${ORDER_SCHEMA.properties.paymentMethod.enum.join(', ')}.`);
  }
  if (address !== null && typeof address !== 'string') retry('"address" must be a string or null.');
  if (problems.length > 0) return problems; // no point checking meaning on the wrong shape

  // 2. Meaning: valid JSON, but does it make sense?
  const source = new Set(tokens(message));
  if (address?.trim()) {
    const addressTokens = tokens(address);
    const found = addressTokens.filter((t) => source.has(t)).length;
    if (found / addressTokens.length < 0.6) {
      retry(`The address "${address}" doesn't appear in the message. Use null if there is none.`);
    } else if (fulfillment === 'pickup') {
      retry('"fulfillment" is "pickup", but there is a delivery address. If the customer asked to send it there, it is "delivery".');
    }
  } else if (fulfillment === 'delivery') {
    ask('This is a delivery, but the message has no address. Ask the customer for it.');
  }

  const seen = new Map();
  items.forEach((item, i) => {
    const grounded = tokens(item.name).some((t) => t.length >= 3 && source.has(t));
    if (!grounded) retry(`items[${i}] "${item.name}" doesn't appear in the message.`);

    // Same name and same notes twice: one line, with the total quantity.
    const key = `${normalize(item.name)}|${normalize(item.notes)}`;
    if (seen.has(key)) {
      retry(`items[${seen.get(key)}] and items[${i}] are the same item. Use one entry with the quantity the customer asked for.`);
    } else {
      seen.set(key, i);
    }
  });

  return problems;
}
