# Writer API in production: polyfill and hybrid AI — demo

Companion code for the blog post [_Writer API in production: polyfill and hybrid AI_](https://www.khriztianmoreno.dev/blog/writer-api-production-hybrid-ai) (also in [Spanish](https://www.khriztianmoreno.dev/es/blog/writer-api-production-hybrid-ai)), the eighth and last post in a series on Chrome's built-in AI task APIs.

The product page editor of a fictional weavers' cooperative's online shop. A weaver jots down notes about a new product (in Spanish), and a "Write description" button turns them into a description with the [Writer API](https://developer.chrome.com/docs/ai/writer-api) surface: `tone`, `length`, `format`, `sharedContext`, `context`, streaming, Stop. The same call is routed to whoever can answer on this device:

1. **The native Writer API**, if the browser has it and `availability()` says it can be used.
2. **The official Writer polyfill on top of the Prompt API** ([`writer-rewriter-polyfills`](https://github.com/GoogleChromeLabs/web-ai-demos/tree/main/writer-rewriter-polyfills#readme), loaded from jsDelivr, pinned to 1.0.2), but only where `window.LanguageModel` exists.
3. **A cloud tier**, only if the user allows it, because the notes leave the device there. In this demo it's **simulated**: no network, no keys, hand-written text.
4. **Nobody**: the button steps aside and the description field stays the user's.

There's no build step, like the other demos. Tailwind loads from its browser CDN; everything else is plain ES modules.

## Status of the API (December 2026)

- **Writer API: not shipping, and proposed for removal.** Chrome Status lists it as "In developer trial (Behind a flag)". Its origin trial (`AIWriterAPI`) ran from Chrome 137 to 142, extended to 145. On November 26, 2026, Chrome posted an [Intent to Deprecate and Remove](https://www.mail-archive.com/blink-dev@chromium.org/msg18085.html) the Writer and Rewriter APIs in favor of the Prompt API, with removal starting in Chrome 161 at the earliest. The polyfill above is the migration path Chrome points to.
- **Prompt API (`LanguageModel`):** Chrome 148 on desktop (Windows, macOS, Linux, ChromeOS on Chromebook Plus). Not on Android or iOS.
- **Microsoft Edge:** Summarizer, Writer and Rewriter as a developer preview behind `edge://flags`, from Edge 158, with its own model.

## Files

- [`writer-core.js`](./writer-core.js): the Writer API part, with no idea of where the writer comes from. `coreOptions()`, a cache with one writer per option combination (`createWriterCache()`), `writeText()` (streaming or not, with an AbortSignal that also ends a stuck stream), and the error policy: `canFallBack()`, `breaksInstance()`, `describeError()`.
- [`hybrid-writer.js`](./hybrid-writer.js): the tiers (`nativeWriterTier()`, `promptApiTier()`, `cloudTier()`), `routeTiers()`, `createMetrics()` and `createHybridWriter()`: one request at a time, routed, with fallback to the next tier only when nothing has been shown yet.
- [`simulated.js`](./simulated.js): the sample products, and the simulated writers: a simulated on-device API (with a download that needs a user activation) and the simulated cloud backend. They only know the three sample notes, unedited, with four hand-written descriptions each.
- [`firebase-cloud.example.js`](./firebase-cloud.example.js): **reference only, not imported, untested.** What the cloud tier could look like with Firebase AI Logic, both as a cloud-only tier behind this router and with Firebase's own hybrid inference (`InferenceMode.PREFER_ON_DEVICE`).
- [`main.js`](./main.js): the UI. [`index.html`](./index.html) and [`style.css`](./style.css): the page.

## Running it

ES modules need HTTP, not `file://`:

```bash
npx serve .
# or
python3 -m http.server
```

In a browser without built-in AI, you'll see tiers 1 and 2 as `unsupported` and the cloud as `disabled`. Tick **Allow the cloud fallback** or **A device with on-device AI** to see the routing.

## What to look for

- **No consent, no model:** "Write description" doesn't break. It says nobody can write here and leaves the description field to you.
- **Simulated device:** the native tier says `downloadable` and the Prompt API tier says `available`. Requests go to the ready tier, and the download is offered, not forced. Press "Download the on-device model" and requests move to the native tier.
- **The next on-device call fails:** with the cloud allowed, the same request is answered by the cloud, the broken writer is destroyed (evicted writers: 1), and the next on-device call creates a fresh one.
- **Stop in the middle:** the partial text stays visible, but "Use this text" stays disabled.
- **The medium-length descriptions** in the simulation include, on purpose, details that aren't in the notes. Read before you press "Use this text".

The tier order, the cache size (3), never falling back after text has been shown, not falling back on `NotReadableError`, and Spanish as the only language are choices made for this demo, not recommendations from the docs. Tested in Node with fakes, with the real `writer-rewriter-polyfills@1.0.2` on top of a fake `LanguageModel`, and in jsdom with the simulated tiers. Not tested against Gemini Nano.
