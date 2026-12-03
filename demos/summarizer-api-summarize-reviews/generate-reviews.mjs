/**
 * Generates `reviews.json`: 500 synthetic customer reviews for one fictional
 * product (the "Brisa Pro" wireless earbuds). Deterministic (seeded PRNG), so
 * running it again produces the same file.
 *
 *   node generate-reviews.mjs
 *
 * The data is fake, but it's built to have something real to find:
 * - Most people like the sound, the battery and the price.
 * - The microphone is a recurring complaint in calls, even in 4-star reviews.
 * - The left earbud starts disconnecting after a firmware update in September,
 *   so that complaint is concentrated in the most recent reviews.
 * - Shipping is mostly fine, with a cluster of delays and a few crushed boxes.
 * - Fit depends on ear size: some people's earbuds fall out while running.
 */

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const COUNT = 500;
const FIRMWARE_UPDATE = '2026-09-15';

// mulberry32: tiny seeded PRNG, good enough for fake data.
function prng(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = prng(20261207);
const pick = (list) => list[Math.floor(random() * list.length)];
const chance = (p) => random() < p;

function weighted(entries) {
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let r = random() * total;
  for (const [value, w] of entries) {
    if ((r -= w) < 0) return value;
  }
  return entries.at(-1)[0];
}

const FIRST = ['Camila', 'Andrés', 'Valentina', 'Juan', 'Mariana', 'Santiago', 'Lucía', 'Mateo', 'Daniela', 'Sebastián', 'Sofía', 'Diego', 'Paula', 'Nicolás', 'Laura', 'Tomás', 'Isabella', 'Felipe', 'Ana', 'Martín', 'Carolina', 'Julián', 'Gabriela', 'Emilio', 'Natalia', 'Ricardo', 'Fernanda', 'Pablo', 'Jimena', 'Alejandro', 'Sara', 'Kevin', 'Emily', 'Chris', 'Megan', 'David'];
const LAST_INITIAL = 'ABCDEFGHIJLMNOPRSTVZ';

// Each theme: [positive sentences, negative sentences], Spanish and English.
const THEMES = {
  sound: {
    es: [
      ['El sonido es muy bueno, los graves se sienten sin tapar las voces.', 'Para el precio suenan increíble, escucho podcasts y música sin problema.', 'La calidad de audio me sorprendió, mucho mejor que mis auriculares anteriores.', 'Suenan claros y con buen volumen, en el gimnasio los subo a la mitad y alcanza.'],
      ['El sonido es bastante plano, le faltan graves.', 'A volumen alto distorsionan un poco.', 'Esperaba más calidad de sonido, son correctos y nada más.'],
    ],
    en: [
      ['Sound is great for the price, punchy bass and clear vocals.', 'Audio quality surprised me, much better than my old earbuds.'],
      ['Sound is pretty flat, not much bass.', 'They distort a bit at high volume.'],
    ],
  },
  battery: {
    es: [
      ['La batería dura todo el día, unas 6 horas seguidas y con el estuche me alcanza para la semana.', 'Cargo el estuche una vez por semana y listo.', 'La batería rinde muchísimo, los uso en el bus ida y vuelta y sobra.', 'La carga rápida funciona: 10 minutos y tengo para una hora.'],
      ['La batería del estuche se descarga sola aunque no los use.', 'Después de tres meses la batería dura bastante menos que al principio.', 'Con la cancelación de ruido activada la batería no pasa de 4 horas.'],
    ],
    en: [
      ['Battery life is excellent, I charge the case once a week.', 'Easily lasts a full workday.'],
      ['The case drains even when I am not using them.', 'Battery got noticeably worse after a few months.'],
    ],
  },
  mic: {
    es: [
      ['El micrófono cumple para llamadas en casa.'],
      ['En las llamadas no me escuchan bien, sobre todo en la calle o con viento.', 'El micrófono es lo peor: en las videollamadas del trabajo me dicen que sueno lejos.', 'Para llamadas no sirven mucho, termino sacando el celular.', 'El micrófono capta todo el ruido de alrededor, en la calle es imposible hablar.', 'Mis compañeros se quejan de que en las reuniones sueno como en un túnel.'],
    ],
    en: [
      ['Mic is fine for calls at home.'],
      ['People can barely hear me on calls, especially outside.', 'The microphone is the weak point, I sound far away in meetings.'],
    ],
  },
  disconnect: {
    es: [
      ['Se conectan solos al abrir el estuche, súper práctico.'],
      ['Desde la última actualización el auricular izquierdo se desconecta solo cada tanto.', 'El izquierdo se corta varias veces al día desde que actualicé el firmware.', 'Funcionaban perfecto hasta la actualización de septiembre, ahora el izquierdo pierde la conexión.', 'El auricular izquierdo se desconecta y tengo que guardarlo en el estuche para que vuelva.'],
    ],
    en: [
      ['They pair instantly when I open the case.'],
      ['Since the latest firmware update the left earbud keeps disconnecting.', 'Left bud drops out randomly after the September update.'],
    ],
  },
  shipping: {
    es: [
      ['El envío llegó en dos días, bien empacado.', 'Llegó antes de lo prometido.', 'Envío rápido y la caja en perfecto estado.'],
      ['El envío tardó casi dos semanas, y nadie me avisaba nada.', 'La caja llegó aplastada, por suerte los auriculares estaban bien.', 'Tardaron 12 días en llegar a Medellín, el seguimiento no se actualizaba.', 'El envío se demoró muchísimo más de lo que decía la página.'],
    ],
    en: [
      ['Shipping was fast, arrived in two days.'],
      ['Shipping took almost two weeks with no tracking updates.', 'The box arrived crushed, luckily the earbuds were fine.'],
    ],
  },
  fit: {
    es: [
      ['Son cómodos, los uso horas sin que me duelan los oídos.', 'Vienen tres tamaños de almohadillas y con las chicas me quedan perfectos.', 'No se me caen ni corriendo.'],
      ['Se me caen al correr, tengo las orejas chicas.', 'Después de una hora me empiezan a molestar los oídos.', 'Son un poco grandes, en mis orejas no terminan de calzar bien.', 'Ni con las almohadillas más chicas quedan firmes, se salen solos.'],
    ],
    en: [
      ['Very comfortable, I wear them for hours.'],
      ['They fall out when I run, I have small ears.', 'They get uncomfortable after an hour.'],
    ],
  },
  case: {
    es: [
      ['El estuche es lindo y cierra con un imán firme.', 'El estuche entra en cualquier bolsillo.'],
      ['El estuche es grande para el bolsillo del jean.', 'La tapa del estuche quedó floja a las pocas semanas.', 'El estuche se raya muy fácil.'],
    ],
    en: [
      ['The case feels solid and the magnet is strong.'],
      ['The case is too bulky for jeans pockets.', 'The case lid got loose after a few weeks.'],
    ],
  },
  anc: {
    es: [
      ['La cancelación de ruido funciona bien en el bus y en la oficina.', 'El modo ambiente es útil para escuchar los anuncios en el metro.'],
      ['La cancelación de ruido es bastante floja, no esperen milagros.', 'Con la cancelación de ruido se escucha un siseo leve.'],
    ],
    en: [
      ['Noise cancelling works well on the bus.'],
      ['Noise cancelling is weak, don’t expect miracles.'],
    ],
  },
  price: {
    es: [
      ['Por este precio no se puede pedir más.', 'Excelente relación calidad-precio.', 'Los compré en oferta y valen cada peso.'],
      ['Por lo que cuestan esperaba mejor calidad.', 'Hay opciones más baratas que hacen lo mismo.'],
    ],
    en: [
      ['Great value for the money.'],
      ['Overpriced for what you get.'],
    ],
  },
  support: {
    es: [
      ['Tuve un problema con el izquierdo y soporte me cambió la unidad sin vueltas.', 'La tienda respondió rapidísimo por WhatsApp.'],
      ['Escribí a soporte por el problema y nunca me respondieron.', 'Para hacer la garantía me pidieron mil fotos y videos.'],
    ],
    en: [
      ['Support replaced my unit with no hassle.'],
      ['Support never answered my emails.'],
    ],
  },
  app: {
    es: [
      ['La app permite ajustar el ecualizador y los controles táctiles.'],
      ['La app pide crear cuenta solo para cambiar el ecualizador.', 'Los controles táctiles se activan solos cuando me acomodo el auricular.'],
    ],
    en: [
      ['The app lets you tweak the EQ and touch controls.'],
      ['Touch controls trigger by accident when adjusting the fit.'],
    ],
  },
};

const OPENERS = {
  es: {
    pos: ['Muy contento con la compra.', 'Los uso todos los días desde hace un mes.', '¡Me encantaron!', 'Llevo dos semanas con ellos.', 'Segunda vez que compro en esta tienda.', 'Los compré para el gimnasio.'],
    neg: ['No los recomiendo.', 'Qué decepción.', 'Los compré con muchas expectativas.', 'Llevo un mes usándolos y no estoy conforme.'],
    mid: ['Tienen cosas buenas y cosas malas.', 'Están bien, sin más.', 'Los uso para trabajar desde casa.'],
  },
  en: {
    pos: ['Really happy with these.', 'Been using them daily for a month.'],
    neg: ['Would not recommend.', 'Pretty disappointed.'],
    mid: ['Mixed feelings.', 'They are okay.'],
  },
};

const CLOSERS = {
  es: {
    pos: ['Los recomiendo.', 'Volvería a comprarlos.', '10/10.', 'Muy buena compra 👌'],
    neg: ['Voy a pedir la devolución.', 'No los volvería a comprar.', 'Una lástima.'],
    mid: ['Por el precio, están bien.', 'Si arreglan eso, serían perfectos.', 'Les doy tres estrellas por ahora.'],
  },
  en: {
    pos: ['Recommended.', 'Would buy again.'],
    neg: ['Returning them.', 'Not buying this brand again.'],
    mid: ['Fine for the price.', 'If they fix that, they would be great.'],
  },
};

// How likely each theme is to come up at all (before ratings shift the tone).
const THEME_WEIGHTS = [
  ['sound', 7],
  ['battery', 6],
  ['fit', 5],
  ['shipping', 5],
  ['price', 4],
  ['case', 3],
  ['anc', 3],
  ['app', 2],
  ['support', 1.5],
];

function randomDate() {
  // Spread over Jun 1 – Nov 30, 2026, with more reviews in recent months.
  const start = Date.UTC(2026, 5, 1);
  const end = Date.UTC(2026, 10, 30);
  const t = start + Math.sqrt(random()) * (end - start);
  return new Date(t).toISOString().slice(0, 10);
}

function sentence(theme, lang, positive) {
  const [pos, neg] = THEMES[theme][lang];
  return pick(positive ? pos : neg);
}

function makeReview(id) {
  const rating = weighted([[5, 36], [4, 25], [3, 14], [2, 10], [1, 15]]);
  const lang = chance(0.1) ? 'en' : 'es';
  const date = randomDate();
  const afterUpdate = date >= FIRMWARE_UPDATE;
  const tone = rating >= 4 ? 'pos' : rating <= 2 ? 'neg' : 'mid';
  // Probability that any given theme sentence is positive.
  const pPositive = { 5: 0.92, 4: 0.75, 3: 0.5, 2: 0.25, 1: 0.1 }[rating];

  const themes = new Set();
  const howMany = weighted([[1, 3], [2, 5], [3, 3], [4, 1]]);
  while (themes.size < howMany) themes.add(weighted(THEME_WEIGHTS));

  const parts = [...themes].map((theme) => sentence(theme, lang, chance(pPositive)));

  // Recurring problems that cut across ratings.
  if (chance(rating >= 4 ? 0.12 : 0.3)) parts.push(sentence('mic', lang, false));
  if (chance(afterUpdate ? (rating <= 3 ? 0.45 : 0.15) : 0.02)) parts.push(sentence('disconnect', lang, false));

  // Shuffle the middle a little so reviews don't all read alike.
  for (let i = parts.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [parts[i], parts[j]] = [parts[j], parts[i]];
  }

  if (chance(0.45)) parts.unshift(pick(OPENERS[lang][tone]));
  if (chance(0.4)) parts.push(pick(CLOSERS[lang][tone]));

  let text = parts.join(' ');
  if (chance(0.12)) text = text[0].toLowerCase() + text.slice(1);
  if (chance(0.05)) text = text.replace(/\.$/, '!!');

  return {
    id,
    author: `${pick(FIRST)} ${LAST_INITIAL[Math.floor(random() * LAST_INITIAL.length)]}.`,
    rating,
    date,
    verified: chance(0.85),
    text,
  };
}

const reviews = Array.from({ length: COUNT }, (_, i) => makeReview(i + 1)).sort((a, b) => b.date.localeCompare(a.date));

const product = {
  name: 'Brisa Pro',
  description: 'Wireless earbuds with active noise cancelling and a charging case.',
  shop: 'Tienda Nube Sur (fictional)',
};

const out = fileURLToPath(new URL('./reviews.json', import.meta.url));
writeFileSync(out, `${JSON.stringify({ product, reviews }, null, 1)}\n`);
console.log(`Wrote ${reviews.length} reviews to ${out}`);
