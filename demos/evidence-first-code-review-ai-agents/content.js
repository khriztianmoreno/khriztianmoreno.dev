// All copy for the practice page, in Spanish and English.
// Code snippets are shared: code reads the same in both languages.

export const SNIPPETS = [
  {
    id: 'A',
    file: 'src/booking/book.ts',
    code: `async function book(slotId: string, patientId: string) {
  const slot = await db.slot.findUnique({ where: { id: slotId } });
  if (slot?.status !== 'available') throw new SlotTakenError();

  await db.slot.update({ where: { id: slotId }, data: { status: 'booked' } });
  return db.appointment.create({ data: { slotId, patientId } });
}`,
  },
  {
    id: 'B',
    file: 'src/booking/routes.ts',
    code: `const BookingBody = z.object({
  slotId: z.string().uuid(),
  patientId: z.string().uuid(),
});

app.post('/appointments', async (req, reply) => {
  const { slotId, patientId } = BookingBody.parse(req.body);
  const appointment = await bookSlot({ slotId, patientId });
  return reply.code(201).send(appointment);
});`,
  },
  {
    id: 'C',
    file: 'tests/booking.test.ts',
    code: `it('books an available slot', async () => {
  const spy = vi
    .spyOn(booking, 'bookSlot')
    .mockResolvedValue(fakeAppointment);

  const result = await booking.bookSlot({ slotId, patientId });

  expect(spy).toHaveBeenCalledOnce();
  expect(result).toEqual(fakeAppointment);
});`,
  },
  {
    id: 'D',
    file: 'src/booking/book-slot.ts',
    code: `const { rowCount } = await client.query(
  \`UPDATE slots SET status = 'booked'
    WHERE id = $1 AND status = 'available'\`,
  [slotId],
);
if (rowCount === 0) throw new SlotTakenError();`,
  },
];

// Files in the mock PR. `flag: true` means a reviewer should stop on it.
export const FILES = [
  { path: 'src/booking/routes.ts', stat: '+48', flag: false },
  { path: 'src/booking/book-slot.ts', stat: '+71', flag: false },
  { path: 'migrations/0042_create_slots.sql', stat: '+22', flag: true },
  { path: 'src/notifications/mailer.ts', stat: '+130 −118', flag: true },
  { path: 'src/shared/date-utils.ts', stat: '+40', flag: true },
  { path: 'vitest.config.ts', stat: '+2 −2', flag: true },
  { path: 'tests/booking.test.ts', stat: '+64', flag: false },
];

const es = {
  htmlLang: 'es',
  docTitle: 'Practica Evidence-First Review con un PR de un agente',
  eyebrow: 'Evidence-First Review · práctica',
  title: 'Revisa un PR escrito por un agente, paso a paso',
  intro:
    'Un agente implementó la reserva de citas médicas para la app de una clínica y abrió un PR. Tu trabajo no es leerlo línea por línea: es decidir qué evidencia necesitas y dónde mirar con tus propios ojos. Todo lo que escribas aquí se queda en tu navegador.',
  langLabel: 'Idioma',
  progressLabel: 'Progreso',
  progressText: (done, total) => `${done} de ${total} pasos completados`,
  stepsNav: 'Pasos de la práctica',
  prev: 'Anterior',
  next: 'Siguiente',
  stepOf: (n, total) => `Paso ${n} de ${total}`,
  done: 'completado',
  correct: 'Correcto.',
  tryAgain: 'Intenta de nuevo.',
  steps: {
    intro: {
      nav: 'Cómo funciona',
      title: 'Cómo funciona esta práctica',
      body: [
        'Vas a recorrer las cinco preguntas del post sobre un PR ficticio. Cada paso tiene un ejercicio corto con su explicación.',
        'Al final vas a practicar la respuesta de entrevista y te llevas una hoja de repaso.',
      ],
      goalsTitle: 'Al terminar deberías poder:',
      goals: [
        'Separar un cambio de comportamiento de una lista de archivos.',
        'Detectar en la lista de archivos lo que el ticket no pidió.',
        'Reconocer una condición de carrera, una identidad que viene del cliente y un test en verde que no prueba nada.',
        'Pedir el paquete de evidencia correcto.',
        'Explicar en dos minutos cómo revisas código de un agente.',
      ],
      questionsTitle: 'Las cinco preguntas',
      questions: [
        '¿Qué hace ahora la aplicación que antes no hacía?',
        '¿Qué decisiones tomó el agente y por qué?',
        '¿Dónde se puede romper?',
        '¿Qué prueba me muestra que no se rompe?',
        '¿Estoy listo para responder por este cambio en producción?',
      ],
    },
    files: {
      nav: 'El PR',
      title: 'El PR y su lista de archivos',
      prTitle: 'feat: reserva de citas en línea',
      ticket: 'Ticket: "Permitir que los pacientes reserven una cita desde la app."',
      summaryTitle: 'Resumen del agente',
      summary: [
        'Agrega la reserva de citas en línea: el paciente elige un horario y recibe una confirmación.',
        'Todos los tests pasan (128/128). ✅',
        'También limpié el módulo de correos y los helpers de fechas.',
        'Ajusté la configuración de cobertura para desbloquear el CI.',
      ],
      instructions:
        'Antes de abrir el diff, marca los archivos en los que te detendrías a preguntar algo. Luego revisa tus marcas.',
      flagLabel: (path) => `Detenerme en ${path}`,
      check: 'Revisar mis marcas',
      result: (ok, total) => `Coincides en ${ok} de ${total} archivos.`,
      shouldFlag: 'Para detenerse',
      fine: 'Esperado',
      notes: {
        'src/booking/routes.ts': 'Esperado para el ticket. Igual lo vas a leer en el paso 3: es la entrada de la petición.',
        'src/booking/book-slot.ts': 'Esperado. Es el camino más riesgoso: escribe en la base de datos.',
        'migrations/0042_create_slots.sql': 'Una tabla nueva es una decisión cara de revertir. Pregunta por qué y qué alternativas había (paso 2).',
        'src/notifications/mailer.ts': 'El ticket no pidió esto. 248 líneas fuera de alcance merecen un "¿por qué?" o un PR aparte.',
        'src/shared/date-utils.ts': 'Fuera de alcance y posible duplicado de un helper que ya existe. Los agentes suelen reinventarlos.',
        'vitest.config.ts': '"Ajusté la cobertura" significa que bajó el umbral de 85 a 60. Debilitar el CI es un bloqueante.',
        'tests/booking.test.ts': 'Esperado, pero no confíes en el número de tests: en el paso 3 vas a ver qué prueba realmente.',
      },
    },
    decisions: {
      nav: 'Qué y por qué',
      title: 'Preguntas 1 y 2: qué cambió y por qué',
      lead: 'El resumen del agente mezcla comportamiento, archivos y afirmaciones. Separa lo que importa.',
      questions: [
        {
          id: 'behavior',
          prompt: '¿Cuál de estas frases describe un cambio de comportamiento?',
          options: [
            { text: 'Se agregaron book-slot.ts y routes.ts.', why: 'Eso es una lista de archivos. GitHub ya te la da.' },
            {
              text: 'Un paciente puede reservar un horario; si ya está ocupado, ve un error y otros horarios disponibles.',
              why: 'Describe lo que la aplicación hace distinto, en términos de usuario. Con esto ya puedes pensar en el blast radius: agenda, recordatorios, cancelaciones.',
              correct: true,
            },
            { text: 'Todos los tests pasan (128/128).', why: 'Es una afirmación sobre el código, no un comportamiento. Y la escribió quien escribió los tests.' },
            { text: 'Se limpió el módulo de correos.', why: 'Es un refactor fuera de alcance, no el cambio que pidió el ticket.' },
          ],
        },
        {
          id: 'decision',
          prompt: '¿Qué decisión discutirías primero con el agente?',
          options: [
            { text: 'Llamar a la función bookSlot en lugar de reserveSlot.', why: 'Es un nit. Se corrige en segundos y no afecta a nadie.' },
            {
              text: 'Crear la tabla slots con una migración que cambia cómo se guarda la disponibilidad.',
              why: 'Es cara de revertir y puede afectar datos existentes. Pregunta por qué, qué alternativas había y cómo se revierte.',
              correct: true,
            },
            { text: 'Usar for...of en lugar de map.', why: 'Rara vez importa en una revisión. Si no hay un problema concreto, déjalo pasar.' },
            { text: 'El orden de los imports.', why: 'Eso lo resuelve el linter, no tu atención.' },
          ],
        },
      ],
    },
    risks: {
      nav: 'Dónde se rompe',
      title: 'Pregunta 3: encuentra el riesgo',
      lead: 'Estos cuatro fragmentos vienen del mismo PR. Uno está bien. Para cada pregunta, elige el fragmento.',
      snippetLabel: (id) => `Fragmento ${id}`,
      choose: (id) => `Elegir el fragmento ${id}`,
      questions: [
        {
          id: 'race',
          prompt: '¿Cuál tiene una condición de carrera?',
          answer: 'A',
          why: 'Lee el estado y después escribe, en dos pasos. Si dos pacientes piden el último horario al mismo tiempo, los dos leen "available" y los dos reciben confirmación. La validación y la escritura tienen que ser una sola operación atómica, como en D.',
        },
        {
          id: 'identity',
          prompt: '¿Cuál deja que cualquiera reserve a nombre de otra persona?',
          answer: 'B',
          why: 'zod valida el formato, pero patientId sigue viniendo del body. Cualquiera lo cambia desde la consola. La identidad tiene que salir de la sesión autenticada: validar no es autorizar.',
        },
        {
          id: 'fake',
          prompt: '¿Cuál es un test en verde que no prueba nada?',
          answer: 'C',
          why: 'Reemplaza bookSlot por un fake, lo llama y verifica que el fake respondió. Pasaría con cualquier bug adentro. Pregúntate siempre: ¿fallaría este test si el bug volviera?',
        },
      ],
      notes: {
        A: 'El fragmento A tiene otro problema: lee y escribe en dos pasos.',
        B: 'El fragmento B tiene otro problema: confía en el patientId del cliente.',
        C: 'El fragmento C tiene otro problema: es un test que mockea lo que prueba.',
        D: 'El fragmento D está bien: el UPDATE atómico solo deja pasar a una petición.',
      },
    },
    evidence: {
      nav: 'Evidencia',
      title: 'Pregunta 4: el paquete de evidencia',
      lead: '"Todos los tests pasan" no es evidencia. Marca lo que le pedirías al agente para este PR y copia la lista para tu prompt o tu plantilla de PR.',
      legend: 'Paquete de evidencia',
      items: [
        'Resumen de los cambios de comportamiento y su blast radius.',
        'Decisiones técnicas (tabla slots, migración) con alternativas y cómo se revierten.',
        'Riesgos: qué pasa si falla, si se ejecuta dos veces, en paralelo o con entrada maliciosa.',
        'Test de concurrencia contra un Postgres real: dos pacientes, un horario, una sola cita.',
        'Comandos exactos y su salida real, no un resumen.',
        'Video o capturas del flujo de reserva, incluido el horario ya ocupado.',
        'Script para que yo lo verifique, con el resultado esperado.',
        'Lo que no se verificó, y por qué.',
      ],
      copy: 'Copiar como lista de Markdown',
      copyHeading: '## Paquete de evidencia',
      copied: 'Copiado al portapapeles.',
      copyFallback: 'No pude copiar automáticamente. Selecciona el texto de abajo y cópialo.',
      fallbackLabel: 'Lista para copiar',
      count: (n, total) => `${n} de ${total} marcados`,
    },
    ownership: {
      nav: 'Responsabilidad',
      title: 'Pregunta 5: ¿estás listo para responder por este cambio?',
      lead: 'Esta pregunta no es para el agente. Respóndela con honestidad.',
      legend: 'Antes de hacer merge',
      items: [
        'Puedo explicar cómo funciona el cambio sin leer el resumen del agente.',
        'Sé qué riesgos tiene y cuál revisé con más cuidado.',
        'Sé qué haría si falla en producción: feature flag, rollback, reversión de la migración.',
      ],
      ready: 'Listo. Puedes responder por este cambio.',
      notReady: 'Todavía no. Si no puedes responder las tres, no hagas merge.',
    },
    interview: {
      nav: 'Entrevista',
      title: 'Practica la respuesta de entrevista',
      question: '"Si un agente te abre un PR que toca decenas de archivos, ¿cómo lo revisas?"',
      instructions:
        'Escribe tu respuesta como la dirías en voz alta, en unos dos minutos. Después revísala con la lista y compárala con la respuesta modelo.',
      answerLabel: 'Tu respuesta',
      placeholder: 'No leo cada archivo línea por línea porque…',
      saved: 'Guardado solo en este navegador.',
      notSaved: 'Este navegador no permite guardar; tu respuesta se pierde al recargar.',
      words: (n) => `${n} palabras`,
      clear: 'Borrar mi respuesta',
      rubricLegend: 'Revisa tu respuesta: ¿mencionaste…',
      rubric: [
        'por qué leer todo no escala y por qué "los tests pasan" no basta?',
        'que le pides al agente un paquete de evidencia?',
        'que recorres el camino más riesgoso con las cuatro preguntas (falla, dos veces, en paralelo, entrada maliciosa)?',
        'que verificas tú mismo: abres tests, ejecutas scripts?',
        'que el responsable del merge eres tú?',
        'un ejemplo concreto, como dos pacientes y el último horario?',
      ],
      show: 'Ver la respuesta modelo',
      hide: 'Ocultar la respuesta modelo',
      model: [
        'No leo línea por línea todos los archivos que genera un agente, porque esa atención no escala y porque el error de un agente no se ve como un error: se ve como código terminado. Uso Evidence-First Review. Antes de revisar, le pido al agente un paquete de evidencia: qué hace distinto la aplicación y qué más se ve afectado, qué decisiones técnicas tomó y qué alternativas había, dónde se puede romper y cómo lo verificó, con tests que fallarían si el bug volviera y la salida real de los comandos.',
        'Después lo contrasto con el código: reviso la lista de archivos buscando cambios fuera de alcance o tests debilitados, reviso el esquema y las interfaces, y recorro con lupa el camino más riesgoso. Por ejemplo, en una reserva de citas me pregunto qué pasa si dos pacientes piden el último horario al mismo tiempo. Los scripts de verificación los ejecuto yo.',
        'Al final me pregunto si puedo explicar el cambio, sus riesgos y qué haría si falla en producción. Si no puedo, no hago merge. Lo escribió el agente, pero el responsable soy yo.',
      ],
    },
    summary: {
      nav: 'Repaso',
      title: 'Hoja de repaso',
      lead: 'Lo esencial de esta práctica en una sola pantalla.',
      blocks: [
        {
          title: 'Las cinco preguntas',
          items: [
            '¿Qué hace ahora la aplicación que antes no hacía?',
            '¿Qué decisiones tomó el agente y por qué?',
            '¿Dónde se puede romper?',
            '¿Qué prueba me muestra que no se rompe?',
            '¿Estoy listo para responder por este cambio en producción?',
          ],
        },
        {
          title: 'En cada punto que toca la base de datos, la red o al usuario',
          items: ['¿Y si falla?', '¿Y si se ejecuta dos veces?', '¿Y si se ejecuta en paralelo?', '¿Y si la entrada es maliciosa?'],
        },
        {
          title: 'Señales de un verde falso',
          items: [
            'Umbrales de cobertura más bajos.',
            'retry o it.skip nuevos.',
            'Un test que mockea lo que dice probar.',
            'as any, ! o @ts-expect-error nuevos.',
            'Una dependencia que no conoces.',
          ],
        },
      ],
      restart: 'Empezar de nuevo',
      restartDone: 'Listo, empezaste de nuevo. Tu respuesta de entrevista se conserva.',
    },
  },
};

const en = {
  htmlLang: 'en',
  docTitle: 'Practice Evidence-First Review on an agent PR',
  eyebrow: 'Evidence-First Review · practice',
  title: 'Review a PR written by an agent, step by step',
  intro:
    "An agent implemented medical appointment booking for a clinic's app and opened a PR. Your job isn't to read it line by line: it's to decide what evidence you need and where to look with your own eyes. Everything you type here stays in your browser.",
  langLabel: 'Language',
  progressLabel: 'Progress',
  progressText: (done, total) => `${done} of ${total} steps completed`,
  stepsNav: 'Practice steps',
  prev: 'Previous',
  next: 'Next',
  stepOf: (n, total) => `Step ${n} of ${total}`,
  done: 'completed',
  correct: 'Correct.',
  tryAgain: 'Try again.',
  steps: {
    intro: {
      nav: 'How it works',
      title: 'How this practice works',
      body: [
        "You'll work through the post's five questions on a fictional PR. Each step has a short exercise with an explanation.",
        "At the end you'll practice the interview answer and take away a cheat sheet.",
      ],
      goalsTitle: 'By the end you should be able to:',
      goals: [
        'Tell a behavior change apart from a file list.',
        "Spot what the ticket didn't ask for in the file list.",
        'Recognize a race condition, an identity that comes from the client, and a green test that proves nothing.',
        'Ask for the right evidence package.',
        'Explain in two minutes how you review an agent\'s code.',
      ],
      questionsTitle: 'The five questions',
      questions: [
        "What does the app do now that it didn't before?",
        'What decisions did the agent make, and why?',
        'Where can it break?',
        "What proof shows it doesn't break?",
        'Am I ready to answer for this change in production?',
      ],
    },
    files: {
      nav: 'The PR',
      title: 'The PR and its file list',
      prTitle: 'feat: online appointment booking',
      ticket: 'Ticket: "Let patients book an appointment from the app."',
      summaryTitle: "Agent's summary",
      summary: [
        'Adds online appointment booking: the patient picks a slot and gets a confirmation.',
        'All tests pass (128/128). ✅',
        'Also cleaned up the mailer module and the date helpers.',
        'Adjusted the coverage config to unblock CI.',
      ],
      instructions: "Before opening the diff, flag the files you'd stop on to ask something. Then check your flags.",
      flagLabel: (path) => `Stop on ${path}`,
      check: 'Check my flags',
      result: (ok, total) => `You match on ${ok} of ${total} files.`,
      shouldFlag: 'Stop here',
      fine: 'Expected',
      notes: {
        'src/booking/routes.ts': "Expected for the ticket. You'll still read it in step 3: it's where the request comes in.",
        'src/booking/book-slot.ts': "Expected. It's the riskiest path: it writes to the database.",
        'migrations/0042_create_slots.sql': 'A new table is an expensive decision to undo. Ask why and what the alternatives were (step 2).',
        'src/notifications/mailer.ts': "The ticket didn't ask for this. 248 out-of-scope lines deserve a \"why?\" or a separate PR.",
        'src/shared/date-utils.ts': 'Out of scope and possibly a duplicate of an existing helper. Agents often reinvent them.',
        'vitest.config.ts': '"Adjusted the coverage" means the threshold dropped from 85 to 60. Weakening CI is a blocker.',
        'tests/booking.test.ts': "Expected, but don't trust the test count: in step 3 you'll see what it actually proves.",
      },
    },
    decisions: {
      nav: 'What and why',
      title: 'Questions 1 and 2: what changed and why',
      lead: "The agent's summary mixes behavior, files and claims. Separate what matters.",
      questions: [
        {
          id: 'behavior',
          prompt: 'Which of these sentences describes a behavior change?',
          options: [
            { text: 'Added book-slot.ts and routes.ts.', why: 'That is a file list. GitHub already gives you that.' },
            {
              text: "A patient can book a slot; if it's already taken, they see an error and other available times.",
              why: 'It describes what the app does differently, in user terms. Now you can think about the blast radius: calendars, reminders, cancellations.',
              correct: true,
            },
            { text: 'All tests pass (128/128).', why: 'That is a claim about the code, not a behavior. And whoever wrote the code also wrote the tests.' },
            { text: 'Cleaned up the mailer module.', why: "That is an out-of-scope refactor, not the change the ticket asked for." },
          ],
        },
        {
          id: 'decision',
          prompt: 'Which decision would you push back on first?',
          options: [
            { text: 'Naming the function bookSlot instead of reserveSlot.', why: "It's a nit. It takes seconds to fix and affects no one." },
            {
              text: 'Creating the slots table with a migration that changes how availability is stored.',
              why: 'It is expensive to undo and can affect existing data. Ask why, what the alternatives were and how it rolls back.',
              correct: true,
            },
            { text: 'Using for...of instead of map.', why: 'It rarely matters in a review. Without a concrete problem, let it go.' },
            { text: 'The order of the imports.', why: 'The linter handles that, not your attention.' },
          ],
        },
      ],
    },
    risks: {
      nav: 'Where it breaks',
      title: 'Question 3: find the risk',
      lead: 'These four snippets come from the same PR. One of them is fine. For each question, pick the snippet.',
      snippetLabel: (id) => `Snippet ${id}`,
      choose: (id) => `Choose snippet ${id}`,
      questions: [
        {
          id: 'race',
          prompt: 'Which one has a race condition?',
          answer: 'A',
          why: 'It reads the state and then writes, in two steps. If two patients request the last slot at the same moment, both read "available" and both get a confirmation. The check and the write must be one atomic operation, like in D.',
        },
        {
          id: 'identity',
          prompt: "Which one lets anyone book in someone else's name?",
          answer: 'B',
          why: 'zod validates the shape, but patientId still comes from the body. Anyone can change it from the console. Identity has to come from the authenticated session: validating is not authorizing.',
        },
        {
          id: 'fake',
          prompt: 'Which one is a green test that proves nothing?',
          answer: 'C',
          why: 'It replaces bookSlot with a fake, calls it, and checks the fake answered. It would pass with any bug inside. Always ask: would this test fail if the bug came back?',
        },
      ],
      notes: {
        A: 'Snippet A has a different problem: it reads and writes in two steps.',
        B: "Snippet B has a different problem: it trusts the client's patientId.",
        C: 'Snippet C has a different problem: it is a test that mocks what it tests.',
        D: 'Snippet D is fine: the atomic UPDATE lets only one request through.',
      },
    },
    evidence: {
      nav: 'Evidence',
      title: 'Question 4: the evidence package',
      lead: '"All tests pass" is not evidence. Tick what you\'d ask the agent for on this PR and copy the list into your prompt or PR template.',
      legend: 'Evidence package',
      items: [
        'Summary of the behavior changes and their blast radius.',
        'Technical decisions (slots table, migration) with alternatives and how to roll them back.',
        'Risks: what happens if it fails, runs twice, runs concurrently or gets hostile input.',
        'A concurrency test against a real Postgres: two patients, one slot, one appointment.',
        'The exact commands and their real output, not a summary.',
        'A video or screenshots of the booking flow, including the already-taken slot.',
        'A script I can run to verify it, with the expected result.',
        "What wasn't verified, and why.",
      ],
      copy: 'Copy as a Markdown list',
      copyHeading: '## Evidence package',
      copied: 'Copied to the clipboard.',
      copyFallback: "I couldn't copy automatically. Select the text below and copy it.",
      fallbackLabel: 'List to copy',
      count: (n, total) => `${n} of ${total} ticked`,
    },
    ownership: {
      nav: 'Ownership',
      title: 'Question 5: are you ready to answer for this change?',
      lead: "This question isn't for the agent. Answer it honestly.",
      legend: 'Before merging',
      items: [
        "I can explain how the change works without reading the agent's summary.",
        'I know what risks it carries and which one I reviewed most carefully.',
        "I know what I'd do if it fails in production: feature flag, rollback, migration reversal.",
      ],
      ready: 'Ready. You can answer for this change.',
      notReady: "Not yet. If you can't answer all three, don't merge.",
    },
    interview: {
      nav: 'Interview',
      title: 'Practice the interview answer',
      question: '"If an agent opens a PR that touches dozens of files, how do you review it?"',
      instructions:
        "Write your answer the way you'd say it out loud, in about two minutes. Then check it against the list and compare it with the model answer.",
      answerLabel: 'Your answer',
      placeholder: "I don't read every file line by line because…",
      saved: 'Saved in this browser only.',
      notSaved: "This browser doesn't allow saving; your answer is lost on reload.",
      words: (n) => `${n} words`,
      clear: 'Clear my answer',
      rubricLegend: 'Check your answer: did you mention…',
      rubric: [
        'why reading everything doesn\'t scale and why "tests pass" isn\'t enough?',
        'that you ask the agent for an evidence package?',
        'that you walk the riskiest path with the four questions (fails, twice, concurrently, hostile input)?',
        'that you verify things yourself: open tests, run scripts?',
        "that you're the one accountable for the merge?",
        'a concrete example, like two patients and the last slot?',
      ],
      show: 'Show the model answer',
      hide: 'Hide the model answer',
      model: [
        "I don't read every file an agent generates line by line, because that kind of attention doesn't scale, and an agent's mistake doesn't look like a mistake: it looks like finished code. I use Evidence-First Review. Before reviewing, I ask the agent for an evidence package: what the app does differently and what else is affected, what technical decisions it made and what the alternatives were, where it can break and how it verified it, with tests that would fail if the bug came back and the real output of the commands.",
        'Then I cross-check that against the code: I scan the file list for out-of-scope changes or weakened tests, review the schema and interfaces, and walk the riskiest path closely. For example, on appointment booking I ask what happens if two patients request the last slot at the same moment. I run the verification scripts myself.',
        "At the end I ask myself whether I can explain the change, its risks, and what I'd do if it fails in production. If I can't, I don't merge. The agent wrote it, but I'm the one accountable.",
      ],
    },
    summary: {
      nav: 'Recap',
      title: 'Cheat sheet',
      lead: 'The essentials of this practice on one screen.',
      blocks: [
        {
          title: 'The five questions',
          items: [
            "What does the app do now that it didn't before?",
            'What decisions did the agent make, and why?',
            'Where can it break?',
            "What proof shows it doesn't break?",
            'Am I ready to answer for this change in production?',
          ],
        },
        {
          title: 'At every point that touches the database, the network or the user',
          items: ['What if it fails?', 'What if it runs twice?', 'What if it runs concurrently?', 'What if the input is hostile?'],
        },
        {
          title: 'Signs of a fake green',
          items: [
            'Lower coverage thresholds.',
            'New retry or it.skip.',
            'A test that mocks what it claims to test.',
            'New as any, ! or @ts-expect-error.',
            "A dependency you don't recognize.",
          ],
        },
      ],
      restart: 'Start over',
      restartDone: 'Done, you started over. Your interview answer is kept.',
    },
  },
};

export const STRINGS = { es, en };
export const STEP_IDS = ['intro', 'files', 'decisions', 'risks', 'evidence', 'ownership', 'interview', 'summary'];
