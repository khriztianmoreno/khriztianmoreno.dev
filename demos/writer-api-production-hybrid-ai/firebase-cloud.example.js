/**
 * REFERENCE ONLY. NOT IMPORTED BY THE DEMO. UNTESTED.
 *
 * What the cloud tier could look like with Firebase AI Logic instead of the
 * simulated backend in simulated.js. It needs a bundler (or an import map)
 * for the `firebase` package, a Firebase project, and App Check, which the
 * Firebase setup flow enforces for AI Logic. This demo ships no keys and
 * makes no network calls on purpose.
 *
 * Two ways to use Firebase here:
 *
 * A) `createFirebaseCloudBackend()`: a cloud-only tier behind the demo's own
 *    router. The Writer options (tone, length, format, languages) become a
 *    system instruction, and the object returned has the Writer surface, so
 *    hybrid-writer.js doesn't change. Routing and consent stay yours.
 *
 * B) `createFirebaseHybridModel()`: Firebase's own hybrid inference.
 *    With InferenceMode.PREFER_ON_DEVICE the SDK uses Chrome's Prompt API
 *    when it can and the cloud otherwise, so it replaces tiers 2 and 3. You
 *    write the prompt yourself, and the SDK decides when the text leaves the
 *    device (per the docs, it also goes to the cloud while the on-device
 *    model is still downloading).
 */
import { initializeApp } from 'firebase/app';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from 'firebase/ai';

const firebaseApp = initializeApp({
  apiKey: 'YOUR_API_KEY',
  authDomain: 'YOUR_PROJECT.firebaseapp.com',
  projectId: 'YOUR_PROJECT',
  appId: 'YOUR_APP_ID',
});

const ai = getAI(firebaseApp, { backend: new GoogleAIBackend() });

const WORDS = { short: 100, medium: 300, long: 500 }; // the spec's limits per length

function systemInstruction({ tone, length, format, outputLanguage, sharedContext }) {
  return [
    `Write the text the user asks for. Output only that text.`,
    `Tone: ${tone}. At most ${WORDS[length]} words. Format: ${format === 'markdown' ? 'Markdown' : 'plain text, no Markdown'}.`,
    outputLanguage ? `Write in the language with BCP 47 tag "${outputLanguage}".` : '',
    sharedContext ? `Background: ${sharedContext}` : '',
    `Use only facts from the user's notes. Do not invent details.`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** A) Cloud-only tier with the Writer surface. */
export function createFirebaseCloudBackend({ model = 'gemini-3.5-flash-lite' } = {}) {
  return {
    async create(options) {
      const generative = getGenerativeModel(ai, { model, systemInstruction: systemInstruction(options) });
      const prompt = (task, context) => (context ? `Context: ${context}\n\n${task}` : task);
      return {
        async write(task, { context, signal } = {}) {
          signal?.throwIfAborted();
          const result = await generative.generateContent(prompt(task, context));
          return result.response.text();
        },
        writeStreaming(task, { context, signal } = {}) {
          return new ReadableStream({
            async start(controller) {
              try {
                const { stream } = await generative.generateContentStream(prompt(task, context));
                for await (const chunk of stream) {
                  signal?.throwIfAborted();
                  controller.enqueue(chunk.text());
                }
                controller.close();
              } catch (error) {
                controller.error(error);
              }
            },
          });
        },
        destroy() {},
      };
    },
  };
}

/** B) Firebase's hybrid inference: Prompt API on the device, Gemini in the cloud. */
export function createFirebaseHybridModel() {
  const model = getGenerativeModel(ai, { mode: InferenceMode.PREFER_ON_DEVICE });
  return {
    /** Call from a click, before the first request: it may start the model download. */
    initialize: (onProgress) => model.initializeDeviceModel(onProgress),
    async write(prompt) {
      const result = await model.generateContent(prompt);
      // 'ON_DEVICE' or 'IN_CLOUD' (SDK 12.5.0+): show it, and log it.
      return { text: result.response.text(), source: result.response.inferenceSource };
    },
  };
}
