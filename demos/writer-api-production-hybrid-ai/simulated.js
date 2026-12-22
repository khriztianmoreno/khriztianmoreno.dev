/**
 * Sample products, and SIMULATED writers for browsers without on-device AI
 * and for the cloud tier (this demo has no backend and no API keys).
 *
 * The simulation is not a model. It knows the three sample products and,
 * for each one, four descriptions I wrote by hand (formal, neutral and
 * casual at short length, plus neutral at medium length). It returns them
 * through the same surface as a real `Writer`, so routing, download
 * progress, streaming, Stop and fallback can be tried in any browser. Any
 * other notes or combination are rejected: there is nothing to make up.
 */

/** Notes a weaver of a (fictional) cooperative jots down for each new product. */
export const SAMPLES = [
  {
    id: 'poncho',
    label: 'Poncho',
    notes: `Poncho de lana de oveja. Tinte natural: nogal y cochinilla. Tejido en telar de pedal. 1,40 x 1,20 m. Lo tejió Rosa Elena en tres semanas. Lavar a mano con agua fría.`,
  },
  {
    id: 'tapestry',
    label: 'Wall tapestry',
    notes: `Tapiz de pared con un cóndor sobre las montañas. Lana de alpaca y algodón. 80 x 60 cm. Rojo, negro y crema. Trae una varilla de madera para colgarlo.`,
  },
  {
    id: 'sash',
    label: 'Sash (chumbi)',
    notes: `Faja tradicional (chumbi). 3 m de largo, 6 cm de ancho. Algodón, varios colores. Tejida a mano en telar de cintura. Sirve para amarrar el anaco o como adorno.`,
  },
];

/** Per-call context the demo sends by default. */
export const DEFAULT_CONTEXT = 'Va en la ficha del producto, debajo de la foto.';

/** The writing task: what we ask the writer for, with the weaver's notes. */
export function buildTask(notes) {
  return `Descripción para la tienda en línea, a partir de estas notas de la tejedora:\n${notes.trim()}`;
}

const CANNED = {
  poncho: {
    'formal|short':
      'Poncho elaborado en lana de oveja y teñido con tintes naturales de nogal y cochinilla. Fue tejido en telar de pedal por la artesana Rosa Elena, en un proceso de tres semanas. Mide 1,40 x 1,20 m. Para su cuidado, se recomienda lavarlo a mano con agua fría.',
    'neutral|short':
      'Poncho de lana de oveja, teñido con nogal y cochinilla, dos tintes naturales. Rosa Elena lo tejió en telar de pedal durante tres semanas. Mide 1,40 x 1,20 m. Lávalo a mano, con agua fría.',
    'casual|short':
      '¿Frío? Este poncho de lana de oveja lo resuelve. Rosa Elena lo tejió en telar de pedal, con calma: tres semanas. Los colores salen del nogal y la cochinilla, nada de químicos. Mide 1,40 x 1,20 m. Un consejo: lávalo a mano y con agua fría.',
    'neutral|medium':
      'Este poncho está hecho con lana de oveja y teñido con dos tintes naturales: el nogal, que da los tonos marrones, y la cochinilla, que da los rojos.\n\nLo tejió Rosa Elena, una de las tejedoras de la cooperativa, en un telar de pedal. Le llevó tres semanas de trabajo. Cada pieza hecha así es distinta de la anterior, así que el que recibas puede tener pequeñas variaciones de color respecto de la foto.\n\nMide 1,40 x 1,20 m.\n\nCuidado: lávalo a mano con agua fría, sin retorcerlo, y déjalo secar a la sombra.',
  },
  tapestry: {
    'formal|short':
      'Tapiz de pared que representa un cóndor sobre la cordillera, elaborado en lana de alpaca y algodón. Su paleta combina rojo, negro y crema. Dimensiones: 80 x 60 cm. Incluye una varilla de madera para su instalación.',
    'neutral|short':
      'Tapiz de pared con un cóndor volando sobre las montañas, tejido en lana de alpaca y algodón. Los colores son rojo, negro y crema. Mide 80 x 60 cm y viene con una varilla de madera para colgarlo.',
    'casual|short':
      'Un cóndor sobre las montañas, en rojo, negro y crema, para tu pared. Está tejido en lana de alpaca y algodón, mide 80 x 60 cm y trae su varilla de madera: lo sacas de la caja y lo cuelgas.',
    'neutral|medium':
      'Este tapiz muestra un cóndor volando sobre las montañas, una de las imágenes más presentes en el tejido andino.\n\nEstá hecho con lana de alpaca y algodón. Los colores son rojo, negro y crema, con el cóndor en negro sobre un fondo de montañas.\n\nMide 80 x 60 cm, un tamaño que funciona bien sobre un sofá, una cama o un escritorio.\n\nViene con una varilla de madera ya colocada, así que solo necesitas un clavo o un gancho para colgarlo.',
  },
  sash: {
    'formal|short':
      'Faja tradicional (chumbi) tejida a mano en telar de cintura. Confeccionada en algodón de varios colores, mide 3 m de largo por 6 cm de ancho. Se utiliza para sujetar el anaco y también como pieza decorativa.',
    'neutral|short':
      'Chumbi, la faja tradicional, tejida a mano en telar de cintura. Es de algodón, en varios colores, y mide 3 m de largo por 6 cm de ancho. Se usa para amarrar el anaco o como adorno.',
    'casual|short':
      'Tres metros de colores tejidos a mano: esto es un chumbi, la faja tradicional. Es de algodón, mide 6 cm de ancho y sale de un telar de cintura. Sirve para amarrar el anaco, o para lo que se te ocurra: cinturón, adorno, cinta para el pelo.',
    'neutral|medium':
      'El chumbi es la faja tradicional que se usa para amarrar el anaco, la falda de la vestimenta tradicional. También funciona como adorno.\n\nEsta está tejida a mano en telar de cintura, un telar que la tejedora sostiene con el propio cuerpo, por eso el trabajo es lento y cada faja tiene su propio ritmo.\n\nEs de algodón, en varios colores. Mide 3 m de largo y 6 cm de ancho.',
  },
};

export class SimulatedNotFoundError extends Error {
  name = 'SimulatedNotFoundError';
}

const normalize = (text) => text.replace(/\s+/g, ' ').trim();

/** The hand-written description for this task and these options, or throws. */
export function lookupCanned(task, { tone = 'neutral', length = 'short' } = {}) {
  const sample = SAMPLES.find((s) => normalize(buildTask(s.notes)) === normalize(task));
  if (!sample) {
    throw new SimulatedNotFoundError(
      'The simulation only knows the three sample notes, unedited. With a real model, any notes would work.',
    );
  }
  const output = CANNED[sample.id][`${tone}|${length}`];
  if (!output) {
    throw new SimulatedNotFoundError(
      `The simulation has no hand-written text for tone=${tone}, length=${length}. It has formal, neutral and casual at short length, and neutral at medium.`,
    );
  }
  return output;
}

// --- Plumbing -----------------------------------------------------------------

const abortError = () => new DOMException('The operation was aborted.', 'AbortError');

export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? abortError());
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason ?? abortError());
      },
      { once: true },
    );
  });
}

/** Streams `text` word by word, as deltas, like `writeStreaming()`. */
function streamWords(text, { signal, delayMs }) {
  const words = text.match(/\S+\s*/g) ?? [];
  let index = 0;
  return new ReadableStream({
    async pull(controller) {
      try {
        if (index >= words.length) return controller.close();
        await sleep(delayMs, signal);
        controller.enqueue(words[index]);
        index += 1;
      } catch (error) {
        controller.error(error);
      }
    },
  });
}

function fireProgress(monitor, loaded) {
  const event = new Event('downloadprogress');
  event.loaded = loaded;
  event.total = 1;
  monitor.dispatchEvent(event);
}

/** Same surface as a real Writer, minus the model. */
export function simulatedWriter(options, { delayMs = 30, firstChunkMs = 0, fail } = {}) {
  const { tone = 'neutral', length = 'short', format = 'markdown', sharedContext = '' } = options;
  let destroyed = false;
  const assertAlive = () => {
    if (destroyed) throw new DOMException('The writer has been destroyed.', 'InvalidStateError');
  };
  return {
    simulated: true,
    tone,
    length,
    format,
    sharedContext,
    expectedInputLanguages: options.expectedInputLanguages ?? null,
    expectedContextLanguages: options.expectedContextLanguages ?? null,
    outputLanguage: options.outputLanguage ?? null,
    inputQuota: Infinity,
    async measureInputUsage() {
      return 0;
    },
    async write(task, { signal } = {}) {
      assertAlive();
      await fail?.();
      await sleep(firstChunkMs + delayMs * 10, signal);
      return lookupCanned(task, { tone, length });
    },
    writeStreaming(task, { signal } = {}) {
      assertAlive();
      const text = lookupCanned(task, { tone, length });
      const words = streamWords(text, { signal, delayMs });
      if (!firstChunkMs && !fail) return words;
      // Wait (network round trip, or a failure) before the first word.
      const reader = words.getReader();
      let started = false;
      return new ReadableStream({
        async pull(controller) {
          try {
            if (!started) {
              started = true;
              await fail?.();
              await sleep(firstChunkMs, signal);
            }
            const { value, done } = await reader.read();
            if (done) controller.close();
            else controller.enqueue(value);
          } catch (error) {
            controller.error(error);
          }
        },
        cancel(reason) {
          return reader.cancel(reason);
        },
      });
    },
    destroy() {
      destroyed = true;
    },
  };
}

/**
 * A simulated on-device API (static `availability()` and `create()`), with a
 * first download that takes `downloadMs` and needs a user activation, like
 * Chrome. `initial` is its starting availability.
 */
export function simulatedOnDeviceApi({ initial = 'downloadable', downloadMs = 1500, steps = 10, delayMs = 30 } = {}) {
  let state = initial;
  let download = null;
  const listeners = new Set();

  function startDownload() {
    state = 'downloading';
    download ??= (async () => {
      for (let i = 0; i <= steps; i += 1) {
        for (const monitor of listeners) fireProgress(monitor, i / steps);
        if (i < steps) await sleep(downloadMs / steps);
      }
      state = 'available';
    })();
    return download;
  }

  return {
    async availability() {
      return state;
    },
    async create(options = {}) {
      const monitor = new EventTarget();
      options.monitor?.(monitor);
      if (state === 'downloadable') {
        const activation = globalThis.navigator?.userActivation;
        // Spec: a download needs sticky activation (any earlier interaction).
        if (activation && !activation.hasBeenActive) {
          throw new DOMException('The download needs a user activation first.', 'NotAllowedError');
        }
      }
      if (state !== 'available') {
        listeners.add(monitor);
        try {
          await startDownload();
        } finally {
          listeners.delete(monitor);
        }
      } else {
        fireProgress(monitor, 0);
        fireProgress(monitor, 1);
      }
      return simulatedWriter(options, { delayMs });
    },
    get state() {
      return state;
    },
  };
}

/**
 * The simulated cloud backend: no network, no keys. It waits
 * `roundTripMs` before the first word, like a request would. When
 * `offline()` is true it fails the way `fetch()` does.
 */
export function simulatedCloudBackend({ roundTripMs = 700, delayMs = 15, offline = () => false } = {}) {
  return {
    async create(options) {
      return simulatedWriter(options, {
        delayMs,
        firstChunkMs: roundTripMs,
        fail: async () => {
          if (offline()) {
            await sleep(200);
            throw new TypeError('Failed to fetch (simulated: the cloud tier is offline)');
          }
        },
      });
    },
  };
}
