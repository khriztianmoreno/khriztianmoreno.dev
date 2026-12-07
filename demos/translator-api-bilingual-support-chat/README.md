# Bilingual support chat, on-device — demo

Companion code for the blog post [_Translator API: customer support in any language, without leaving the browser_](https://www.khriztianmoreno.dev/blog/translator-api-bilingual-support-chat) (also in [Spanish](https://www.khriztianmoreno.dev/es/blog/translator-api-bilingual-support-chat)), the fourth post in a series on Chrome's built-in AI task APIs.

A two-pane support chat for a fictional Colombian coffee shop. The customer writes in any language; the agent only speaks Spanish. Each incoming message goes through the [Language Detector API](https://developer.chrome.com/docs/ai/language-detection) and then the [Translator API](https://developer.chrome.com/docs/ai/translator-api) into Spanish, and each reply is translated back into the customer's language. Everything runs on the device: no server, no API key, no per-character bill.

There's no build step, like the other demos. Tailwind loads from its browser CDN; everything else is plain ES modules.

## Files

- [`support-translator.js`](./support-translator.js) is the reusable part, and what the post walks through. It never touches the DOM:
  - `getDetectorAvailability()` and `getPairAvailability(source, target)` wrap the `availability()` calls and add `'unsupported'` for browsers without the APIs.
  - `getLanguageDetector({ onProgress })` creates one detector for the whole page.
  - `pickLanguage(results, { minConfidence, conversationLanguage })` decides which language a message is in. A confident detection wins; short or ambiguous messages ("ok", "hola", "👍") inherit the conversation's language; with no conversation language yet, it answers `unknown` and the UI asks the agent.
  - `getTranslator(source, target, { onProgress })` creates and caches **one translator per direction** (`pt→es` and `es→pt` are two objects). A failed `create()` isn't cached, so the next click can retry.
  - `canTranslateWithoutClick(source, target)` tells whether a direction can be used without a user gesture.
  - `translateText(translator, text, { onChunk })` translates one message: `translate()` for chat-sized text, `measureInputUsage()` against `inputQuota` for long text (split by sentences with `Intl.Segmenter` when it doesn't fit), `translateStreaming()` when the caller wants chunks, and a split-and-retry on `QuotaExceededError`.
  - `destroyTranslators()` frees every translator when the chat ends.
- [`main.js`](./main.js) is the UI: the two panes, presets, the "Translate pt → es" buttons, the back-translation check, and download progress.
- [`index.html`](./index.html) and [`style.css`](./style.css) are the page.

## Running it

ES modules need HTTP, not `file://`:

```bash
npx serve .
# or
python3 -m http.server
```

Open it in desktop Chrome 138 or later (Windows, macOS, Linux, or ChromeOS). The Translator and Language Detector APIs don't work on mobile. In browsers without them, the chat still works: messages are shown untranslated and the page says why.

## What to look for

- **Every new language pair needs a click.** Chrome reports every pair as `downloadable` until this site creates a translator for it, so the first `Portuguese → Spanish` message shows a **Translate** button. After that click, later Portuguese messages translate on their own.
- **The reply direction is a separate translator.** `es → pt` is created inside the agent's **Send** click (or Enter), before any `await`, because that's the user activation it may need.
- **Short messages.** Send Portuguese first, then `ok`, `obrigado!!`, or `👍`. They don't pass the confidence threshold (or have no letters), so they inherit the conversation's language. Send `ok` in a fresh chat and the agent gets asked to pick the language.
- **Spanglish.** `Hi, mi pedido no ha llegado yet` splits the detector's confidence between two languages.
- **Back-translation.** Once both directions exist, each reply shows the translation and a back-translation into Spanish: a cheap sanity check, not a guarantee.
- **Show original.** Both sides can always see the untranslated text.

The 0.7 confidence threshold, the conversation-language fallback, and the back-translation are choices made for this demo, not recommendations from the docs.
