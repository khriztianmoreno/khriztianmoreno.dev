# Rewrite a message's tone and length, on-device — demo

Companion code for the blog post [_Rewriter API: "make it more formal" without leaving the browser_](https://www.khriztianmoreno.dev/blog/rewriter-api-tone-length) (also in [Spanish](https://www.khriztianmoreno.dev/es/blog/rewriter-api-tone-length)), the seventh post in a series on Chrome's built-in AI task APIs.

A message composer for the site office of a fictional construction job, with three sample messages in Spanish: an angry complaint to a supplier, a message that's too casual for a client, and an email that rambles. The [Rewriter API](https://developer.chrome.com/docs/ai/rewriter-api) rewrites them on the device with the tone, length, and format you pick. The rewrite streams in next to the original, with the changes marked, and it only replaces your text when you press Accept. Undo brings the previous text back, Regenerate asks again, and Stop aborts the rewrite in flight.

There's no build step, like the other demos. Tailwind loads from its browser CDN; everything else is plain ES modules.

## Status of the API (December 2026)

- **Rewriter API: not stable.** Chrome's docs list it as a **developer trial**, for the web and for extensions. Chrome Status says "In developer trial (Behind a flag)". Its origin trial (`AIRewriterAPI`, shared with the Writer API) has ended: Chrome Status lists Chrome 137 to 142, extended to 145, and the API page says 137 to 148.
- **To try it:** desktop Chrome, set `chrome://flags/#rewriter-api` to **Enabled** or **Enabled Multilingual**, and relaunch. Chrome Status says Spanish (and Japanese) were added in Chrome 140; before that, only English.
- **Not on Android or iOS**, and not in Web Workers.

Without the API, the page says so and offers a **simulated mode**: rewrites of the three samples that I wrote by hand, for four tone/length combinations each, returned through the same surface as a real `Rewriter`. It is not the model. It rejects any text that isn't an unedited sample.

## Files

- [`message-rewriter.js`](./message-rewriter.js): the Rewriter API part. It never touches the DOM:
  - `coreOptions({ tone, length, format })` validates the values and adds the language options (`es` in, `es` context, `es` out).
  - `checkAvailability(options)` returns `'unsupported'` when the API is missing, and otherwise what `Rewriter.availability(options)` says.
  - `createRewriterCache()` keeps **one rewriter per option combination** (tone, length, format, languages, and `sharedContext` are fixed per instance), shares the `create()` promise between clicks, drops failed creations so they can be retried, and destroys the least recently used one past `maxEntries`.
  - `rewriteText(rewriter, text, { context, signal, stream, onChunk })` uses `rewriteStreaming()` or `rewrite()`. Stream chunks are deltas; the abort signal also ends a stream that's waiting for its next chunk.
  - `createRewriteSession({ cache })` runs one rewrite at a time: a new one aborts the previous one, and a superseded run never reaches the UI.
  - `describeError(error)` turns `QuotaExceededError` (with `requested` and `quota`), `NotAllowedError`, `NotSupportedError`, and `NotReadableError` into messages.
- [`word-diff.js`](./word-diff.js): a word-level diff (longest common subsequence) for the preview.
- [`simulated-rewriter.js`](./simulated-rewriter.js): the sample messages and the simulated rewriter.
- [`main.js`](./main.js): the UI. [`index.html`](./index.html) and [`style.css`](./style.css): the page.

## Running it

ES modules need HTTP, not `file://`:

```bash
npx serve .
# or
python3 -m http.server
```

Open it in desktop Chrome with the flag above for the real API, or in any recent browser for the simulated mode.

## What to look for

- **Nothing is replaced on its own.** The rewrite appears in the preview; the message only changes on Accept.
- **Change the tone, then rewrite.** "Cached rewriters" goes up: a different tone is a different rewriter. Go back to a combination you already used and it doesn't.
- **Edit the message after a rewrite.** Accept is disabled: that rewrite belongs to text that no longer exists. Regenerate rewrites the current text with the same options.
- **Stop.** The partial rewrite stays visible, but can't be accepted.
- **The first Rewrite, if the model isn't on the device.** That click starts the download, and the progress bar shows it.

The cache size (4), painting the streamed text at most once per frame, and Spanish as the only language are choices made for this demo, not recommendations from the docs. Tested in Node with a fake `Rewriter` and in jsdom with the simulated mode and fakes, not against Gemini Nano.
