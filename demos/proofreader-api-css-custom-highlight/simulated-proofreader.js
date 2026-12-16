/**
 * Sample texts, and a SIMULATED proofreader for browsers without the
 * Proofreader API.
 *
 * The simulation is not a model: it looks for a fixed list of mistakes that
 * appear in the sample text and returns them in the same shape as
 * `proofread()` (`{ correctedInput, corrections }`). It exists so you can try
 * the highlighting, the corrections list, and accept/accept all anywhere.
 * Google's own Proofreader playground does the same with a static JSON file.
 */

/** A cover letter for a receptionist job at a fictional hotel. */
export const SAMPLE_ES = `Señores del hotel brisas del Mar:

Me llamo Daniela Rojas y quisiera postularme al puesto recepcionista. Aunque no e trabajado en un hotel, tengo experiencia atendiendo clientes en la papeleria de mi tia, donde trabaje dos años. Se manejar caja, responder correos y hablar ingles basico.

Me gustaria trabajar con ustedes porque siempre e admirado la atencion que le dan a los huespedes. Pienso de que puedo aprender rapido, y si me dan la oportunidad aria todo lo posible para hacerlo bien. No creo que haiga nadie con mas ganas que yo.

Quedo atenta a su respuesta, muchas gracias por su tiempo.`;

/** For builds whose proofreader only accepts English. */
export const SAMPLE_EN = `Dear hiring team,

My name is Daniela Rojas and I would like to apply for the receptionist position. Although I have never work in a hotel, I has experience serving customers at my aunts stationery store, where i worked for two years.

I am confident that I can learn quick, and I would be greatful for the oportunity to join your team.`;

/**
 * Each rule: a `phrase` to find (whole words), the `target` inside it that's
 * wrong (defaults to the whole phrase), its `correction`, and the `types`
 * the real API could label it with.
 */
export const SIMULATED_RULES = [
  { phrase: 'hotel brisas', target: 'brisas', correction: 'Brisas', types: ['capitalization'] },
  { phrase: 'puesto recepcionista', target: 'puesto', correction: 'puesto de', types: ['missing-words'] },
  { phrase: 'no e trabajado', target: 'e', correction: 'he', types: ['spelling'] },
  { phrase: 'siempre e admirado', target: 'e', correction: 'he', types: ['spelling'] },
  { phrase: 'papeleria', correction: 'papelería', types: ['spelling'] },
  { phrase: 'mi tia', target: 'tia', correction: 'tía', types: ['spelling'] },
  { phrase: 'donde trabaje', target: 'trabaje', correction: 'trabajé', types: ['spelling'] },
  { phrase: 'Se manejar', target: 'Se', correction: 'Sé', types: ['spelling'] },
  { phrase: 'ingles', correction: 'inglés', types: ['spelling'] },
  { phrase: 'basico', correction: 'básico', types: ['spelling'] },
  { phrase: 'gustaria', correction: 'gustaría', types: ['spelling'] },
  { phrase: 'atencion', correction: 'atención', types: ['spelling'] },
  { phrase: 'huespedes', correction: 'huéspedes', types: ['spelling'] },
  { phrase: 'Pienso de que', target: 'Pienso de que', correction: 'Pienso que', types: ['preposition'] },
  { phrase: 'rapido', correction: 'rápido', types: ['spelling'] },
  { phrase: 'oportunidad aria', target: 'aria', correction: 'haría', types: ['spelling'] },
  { phrase: 'haiga', correction: 'haya', types: ['grammar'] },
  { phrase: 'con mas', target: 'mas', correction: 'más', types: ['spelling'] },
  { phrase: 'respuesta, muchas', target: ', m', correction: '. M', types: ['punctuation', 'capitalization'] },
  // English sample
  { phrase: 'never work', target: 'work', correction: 'worked', types: ['grammar'] },
  { phrase: 'I has', target: 'has', correction: 'have', types: ['grammar'] },
  { phrase: 'my aunts', target: 'aunts', correction: "aunt's", types: ['punctuation'] },
  { phrase: 'where i', target: 'i', correction: 'I', types: ['capitalization'] },
  { phrase: 'learn quick', target: 'quick', correction: 'quickly', types: ['grammar'] },
  { phrase: 'greatful', correction: 'grateful', types: ['spelling'] },
  { phrase: 'oportunity', correction: 'opportunity', types: ['spelling'] },
];

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wholeWord = (s) => new RegExp(`(?<![\\p{L}\\p{N}])${escape(s)}(?![\\p{L}\\p{N}])`, 'gu');

/** Where `target` sits inside `phrase`: as a whole word if it is one ("e" in "siempre e"). */
function targetOffset(phrase, target) {
  const m = wholeWord(target).exec(phrase);
  return m ? m.index : phrase.indexOf(target);
}

/** Finds every rule in `input`, as Proofreader-style corrections. */
export function findSimulatedCorrections(input, rules = SIMULATED_RULES) {
  const corrections = [];
  for (const rule of rules) {
    const target = rule.target ?? rule.phrase;
    const inPhrase = targetOffset(rule.phrase, target);
    for (const m of input.matchAll(wholeWord(rule.phrase))) {
      const startIndex = m.index + inPhrase;
      corrections.push({ startIndex, endIndex: startIndex + target.length, correction: rule.correction, types: rule.types });
    }
  }
  corrections.sort((a, b) => a.startIndex - b.startIndex);
  return corrections;
}

/** Applies corrections from the last to the first, so offsets stay valid. */
export function applyAll(input, corrections) {
  let output = input;
  for (const c of [...corrections].sort((a, b) => b.startIndex - a.startIndex)) {
    output = output.slice(0, c.startIndex) + c.correction + output.slice(c.endIndex);
  }
  return output;
}

/** Same surface as a real Proofreader, minus the model. */
export function createSimulatedProofreader({ delayMs = 250, includeTypes = true } = {}) {
  return {
    simulated: true,
    includeCorrectionTypes: includeTypes,
    expectedInputLanguages: ['es', 'en'],
    async proofread(input, { signal } = {}) {
      signal?.throwIfAborted();
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, delayMs);
        signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            reject(signal.reason);
          },
          { once: true },
        );
      });
      const found = findSimulatedCorrections(input);
      const corrections = includeTypes ? found : found.map(({ types, ...rest }) => rest);
      return { correctedInput: applyAll(input, found), corrections };
    },
    destroy() {},
  };
}
