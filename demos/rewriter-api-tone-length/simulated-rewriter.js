/**
 * Sample messages, and a SIMULATED rewriter for browsers without the
 * Rewriter API.
 *
 * The simulation is not a model. It knows the three sample messages and,
 * for each one, a few rewrites written by hand for some tone/length
 * combinations. It returns them through the same surface as a real
 * `Rewriter` (`rewrite()`, `rewriteStreaming()`, `destroy()`…), so the
 * preview, the diff, Accept/Undo/Regenerate, and Stop can be tried in any
 * browser. Any other text is rejected: there is nothing to make up.
 */

/** Messages a (fictional) foreman writes from the site office. */
export const SAMPLES = [
  {
    id: 'complaint',
    label: 'Angry complaint',
    to: 'To: the hardware store that supplies the cement',
    context: 'Es un reclamo a un proveedor. Tiene que sonar firme, pero respetuoso.',
    suggested: { tone: 'more-formal', length: 'as-is' },
    text: `Otra vez lo mismo!!! Les pedí 40 bultos de cemento para el lunes a las 7 y a las 11 todavía no había llegado nada, ni una llamada, nada. Tuve seis hombres parados toda la mañana y eso lo pago yo, no ustedes. Ya es la tercera vez este mes. Si el jueves no llega el pedido completo y a tiempo me busco otro proveedor, así de sencillo. Y que no me vuelvan a decir que el camión se varó.`,
  },
  {
    id: 'client',
    label: 'Too casual for a client',
    to: 'To: the architect who hired the job (and her boss, in copy)',
    context: 'Va para la arquitecta, que es la clienta de la obra.',
    suggested: { tone: 'more-formal', length: 'as-is' },
    text: `Arqui buenas, le cuento q el cemento no llegó otra vez 🙄 entonces toca correr el vaciado de la placa pal jueves. Tranqui q eso no afecta la entrega, igual ya hablé con los de la ferretería y les canté la tabla. Cualquier cosa me timbra`,
  },
  {
    id: 'email',
    label: 'Rambling email',
    to: 'To: the building manager next door',
    context: 'Correo para la administradora del edificio vecino a la obra.',
    suggested: { tone: 'as-is', length: 'shorter' },
    text: `Buenas tardes, señora administradora. Le escribo porque, como seguramente ya sabe, estamos haciendo la obra de la casa de al lado, la del número 45, y bueno, la verdad es que la semana pasada nos llegaron varios comentarios de vecinos del edificio sobre el ruido, y yo entiendo perfectamente, porque uno también vive en un edificio y sabe lo que es. Entonces quería contarle que la próxima semana, del martes al viernes, vamos a estar demoliendo un muro del segundo piso, que es la parte que más ruido hace, y que decidimos trabajar en eso solo de 8 de la mañana a 12 del día, para no molestar en la tarde, que es cuando más gente está en la casa, según nos dijeron. También quería decirle que si algún vecino tiene alguna queja o algún problema, por ejemplo con el polvo, que también nos lo han mencionado, me puede escribir a mí directamente a este correo o llamarme, y nosotros miramos cómo lo solucionamos lo más rápido posible. Bueno, eso era todo, muchas gracias por su atención y por la paciencia, y disculpe la molestia.

Ramiro Duarte
Maestro de obra`,
  },
];

/**
 * Hand-written rewrites, keyed by sample id and then by `tone|length`.
 * Written for this demo; not produced by any model.
 */
export const CANNED = {
  complaint: {
    'more-formal|as-is': `Buenos días. Les escribo para dejar constancia de un nuevo incumplimiento: pedí 40 bultos de cemento para el lunes a las 7:00 a. m. y a las 11:00 a. m. todavía no habían llegado, sin que nadie me avisara. Seis trabajadores estuvieron sin poder avanzar toda la mañana, y ese costo lo asumo yo. Es la tercera vez que ocurre este mes. Necesito que el pedido completo llegue el jueves a la hora acordada; de lo contrario, tendré que buscar otro proveedor. Les agradezco que esta vez me confirmen la entrega con anticipación.`,
    'more-formal|shorter': `Buenos días. El lunes, el pedido de 40 bultos de cemento no llegó a la hora acordada ni recibí aviso, y es la tercera vez este mes. Si el pedido completo no llega el jueves a tiempo, buscaré otro proveedor. Quedo atento a su confirmación.`,
    'more-casual|as-is': `Hola, ¿cómo van? Les cuento que el lunes el cemento no llegó: eran 40 bultos para las 7 y a las 11 todavía nada, y nadie me avisó. Tuve a seis muchachos parados toda la mañana y eso me sale caro. Ya van tres veces este mes. Porfa, que el jueves llegue todo completo y a tiempo, porque si no me va a tocar buscar otro proveedor.`,
    'as-is|shorter': `Otra vez: pedí 40 bultos de cemento para el lunes a las 7 y a las 11 no había llegado nada, sin aviso. Seis hombres parados toda la mañana, a mi costo, y es la tercera vez este mes. Si el jueves no llega completo y a tiempo, cambio de proveedor.`,
  },
  client: {
    'more-formal|as-is': `Buenos días, arquitecta. Le informo que el cemento no llegó nuevamente, por lo que debemos reprogramar el vaciado de la placa para el jueves. Este cambio no afecta la fecha de entrega. Ya hablé con el proveedor para que no se repita. Quedo atento a cualquier inquietud; puede llamarme cuando lo necesite.`,
    'more-formal|shorter': `Buenos días, arquitecta. Por un retraso del proveedor, el vaciado de la placa pasa al jueves. La fecha de entrega se mantiene. Quedo atento.`,
    'more-casual|as-is': `¡Arqui, buenas! Le cuento que el cemento no llegó otra vez, así que el vaciado de la placa queda para el jueves. Tranquila, que la entrega sigue igual; ya hablé con los de la ferretería. Cualquier cosa me timbra.`,
    'as-is|shorter': `Arqui buenas, el cemento no llegó otra vez y el vaciado pasa pal jueves. La entrega no se afecta. Cualquier cosa me timbra.`,
  },
  email: {
    'more-formal|as-is': `Buenas tardes, señora administradora:

Me dirijo a usted en relación con la obra que adelantamos en la casa vecina, ubicada en el número 45. La semana pasada recibimos comentarios de algunos residentes del edificio sobre el ruido, y comprendemos plenamente su incomodidad. Por ello, le informo que entre el martes y el viernes de la próxima semana demoleremos un muro del segundo piso, que es la labor más ruidosa, y que hemos decidido realizarla únicamente de 8:00 a. m. a 12:00 m., para no afectar las horas de la tarde, cuando hay más personas en casa. Asimismo, si algún residente tiene una queja o un inconveniente, por ejemplo con el polvo, puede comunicarse directamente conmigo por este medio o por teléfono, y buscaremos una solución lo antes posible. Le agradezco su atención y la paciencia de los residentes, y ofrezco disculpas por las molestias.

Ramiro Duarte
Maestro de obra`,
    'more-formal|shorter': `Buenas tardes, señora administradora:

Le escribo por la obra de la casa vecina (número 45). Sabemos que algunos residentes se han quejado del ruido y del polvo. Del martes al viernes de la próxima semana demoleremos un muro del segundo piso, y haremos ese trabajo solo de 8:00 a. m. a 12:00 m. Si algún vecino tiene una queja, puede escribirme a este correo o llamarme, y la atenderemos lo antes posible.

Gracias por su paciencia.

Ramiro Duarte
Maestro de obra`,
    'more-casual|as-is': `¡Hola! ¿Cómo está? Le escribo por la obra de la casa de al lado, la del 45. La semana pasada varios vecinos del edificio se quejaron del ruido, y los entiendo, uno también vive en edificio y sabe lo que es. Le cuento que la otra semana, de martes a viernes, vamos a tumbar un muro del segundo piso, que es lo que más ruido hace, y lo vamos a hacer solo de 8 a 12 del día, para no molestar en la tarde, que es cuando más gente hay en las casas. Y si algún vecino tiene una queja, por ejemplo por el polvo, que me escriba o me llame directamente, y lo arreglamos lo más rápido que podamos. Mil gracias por la paciencia, y qué pena la molestia.

Ramiro Duarte
Maestro de obra`,
    'as-is|shorter': `Buenas tardes, señora administradora. Por los comentarios de los vecinos sobre el ruido de la obra del número 45: del martes al viernes de la próxima semana vamos a demoler un muro del segundo piso, solo de 8 de la mañana a 12 del día. Si algún vecino tiene una queja, por ejemplo por el polvo, me puede escribir a este correo o llamarme. Muchas gracias por la paciencia.

Ramiro Duarte
Maestro de obra`,
  },
};

export class SimulatedNotFoundError extends Error {
  name = 'SimulatedNotFoundError';
}

const normalize = (text) => text.replace(/\s+/g, ' ').trim();

/** The sample whose text is exactly `input` (ignoring whitespace), if any. */
export function findSample(input) {
  const wanted = normalize(input);
  return SAMPLES.find((s) => normalize(s.text) === wanted) ?? null;
}

/**
 * Which canned rewrite answers `input` with these options:
 * `{ sample, key, exact, output }`. Falls back to the same tone with
 * length "as-is", then to the same length with tone "as-is". With tone and
 * length both "as-is", the "rewrite" is the original. Throws
 * `SimulatedNotFoundError` for text that isn't a sample.
 */
export function lookupCanned(input, { tone = 'as-is', length = 'as-is' } = {}) {
  const sample = findSample(input);
  if (!sample) {
    throw new SimulatedNotFoundError(
      'The simulated mode only has hand-written rewrites for the three sample messages, unedited. Load a sample, or use the real API.',
    );
  }
  const wanted = `${tone}|${length}`;
  if (wanted === 'as-is|as-is') return { sample, key: wanted, exact: true, output: sample.text };
  const table = CANNED[sample.id];
  for (const key of [wanted, `${tone}|as-is`, `as-is|${length}`]) {
    if (key !== 'as-is|as-is' && table[key]) return { sample, key, exact: key === wanted, output: table[key] };
  }
  return { sample, key: 'as-is|as-is', exact: false, output: sample.text };
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

/** A ReadableStream of word-sized deltas, like rewriteStreaming(). */
function streamWords(text, { signal, delayMs }) {
  const pieces = text.match(/\s*\S+/g) ?? [];
  let i = 0;
  return new ReadableStream({
    async pull(controller) {
      try {
        await sleep(delayMs, signal);
      } catch (error) {
        controller.error(error);
        return;
      }
      if (i < pieces.length) controller.enqueue(pieces[i++]);
      else controller.close();
    },
  });
}

/**
 * Same surface as a real Rewriter, minus the model. Pass it as the `create`
 * of `createRewriterCache()`.
 */
export function createSimulatedRewriter(options = {}, { delayMs = 35, createDelayMs = 150 } = {}) {
  const { tone = 'as-is', length = 'as-is', format = 'as-is', sharedContext = '' } = options;
  const rewriter = {
    simulated: true,
    tone,
    length,
    format,
    sharedContext,
    expectedInputLanguages: options.expectedInputLanguages ?? null,
    expectedContextLanguages: options.expectedContextLanguages ?? null,
    outputLanguage: options.outputLanguage ?? null,
    // No limits in the simulation. The spec says that means inputQuota is
    // +Infinity and measureInputUsage() returns 0.
    inputQuota: Infinity,
    async measureInputUsage() {
      return 0;
    },
    /** Which canned text this instance would return for `input`. */
    describe(input) {
      return lookupCanned(input, { tone, length });
    },
    async rewrite(input, { signal } = {}) {
      await sleep(delayMs * 8, signal);
      return lookupCanned(input, { tone, length }).output;
    },
    rewriteStreaming(input, { signal } = {}) {
      return streamWords(lookupCanned(input, { tone, length }).output, { signal, delayMs });
    },
    destroy() {},
  };
  // Like create(): fire the download progress events the explainer promises
  // (0 and 1, even with nothing to download), then resolve.
  return (async () => {
    const monitor = new EventTarget();
    options.monitor?.(monitor);
    const progress = (loaded) => {
      const event = new Event('downloadprogress');
      event.loaded = loaded;
      event.total = 1;
      monitor.dispatchEvent(event);
    };
    progress(0);
    await sleep(createDelayMs, options.signal);
    progress(1);
    return rewriter;
  })();
}
