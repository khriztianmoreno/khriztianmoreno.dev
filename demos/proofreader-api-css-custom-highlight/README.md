# Live proofreading with highlights, on-device — demo

Companion code for the blog post [_Proofreader API: live corrections with the CSS Custom Highlight API_](https://www.khriztianmoreno.dev/blog/proofreader-api-css-custom-highlight) (also in [Spanish](https://www.khriztianmoreno.dev/es/blog/proofreader-api-css-custom-highlight)), the sixth post in a series on Chrome's built-in AI task APIs.

A cover-letter field for a fictional hotel's careers page, with a sample letter in Spanish full of everyday mistakes. The [Proofreader API](https://developer.chrome.com/docs/ai/proofreader-api) checks it on the device while you type, and the [CSS Custom Highlight API](https://developer.mozilla.org/docs/Web/API/CSS_Custom_Highlight_API) underlines each mistake by kind, without adding a single element to the editor. A list next to it has the same suggestions, accessible to screen readers, with Accept, Ignore, and Accept all.

There's no build step, like the other demos. Tailwind loads from its browser CDN; everything else is plain ES modules.

## Status of the APIs (December 2026)

- **Proofreader API: not stable.** Chrome's docs list it as a developer trial. Its origin trial ran from Chrome 141 to 145. To try it, use desktop Chrome, enable `chrome://flags/#proofreader-api`, and relaunch. Chrome's docs also say `includeCorrectionTypes` and `includeCorrectionExplanations` aren't supported yet: the demo asks for types and falls back to creating without them, and then every mistake is painted as "unlabeled".
- **CSS Custom Highlight API: Baseline.** Chrome/Edge 105, Safari 17.2, Firefox 140 (Firefox supports every `::highlight()` property from 149).

Without the Proofreader API, the page says so and offers a **simulated mode**: a fixed list of the sample's mistakes in the same shape that `proofread()` returns. It is not the model; it's there so you can try the highlighting anywhere.

## Files

- [`proofread-highlighter.js`](./proofread-highlighter.js): the DOM part, and the heart of the post. It knows nothing about the Proofreader API:
  - `readText(root)` flattens the editor into one string (text nodes, plus `"\n"` per `<br>`) and remembers where each part came from. That string is the one that gets proofread, so the offsets line up.
  - `rangeFromOffsets(root, start, end)` and `offsetOf(root, node, offset)` convert between string offsets and DOM boundary points, across several text nodes.
  - `attachRanges(root, corrections)` gives each correction a live `Range` and a category; `pruneStale(corrections)` drops the ones whose text changed.
  - `createHighlighter()` keeps one `Highlight` per category in `CSS.highlights`, with `type` (`spelling-error` / `grammar-error`) and `priority`.
  - `applyCorrection(root, correction)` replaces one range: `execCommand('insertText')` to keep native undo, `Text.replaceData()` as a fallback.
  - `correctionAtSelection(corrections, selection)` finds the suggestion under the caret.
- [`live-proofreader.js`](./live-proofreader.js): the Proofreader API part. It never touches the DOM:
  - `pickOptions()` returns `'unsupported'` when the API is missing, and otherwise tries options with correction types first, then without.
  - `createProofreader(options, { onProgress })` creates it with a `monitor` for the download.
  - `normalizeCorrections(input, corrections)` validates offsets, sorts, drops overlaps and no-ops, and accepts `type` as well as `types`.
  - `proofreadText(proofreader, text, { cache })` proofreads paragraph by paragraph and caches each one.
  - `createLiveProofreader({ ... })` debounces keystrokes, aborts the request in flight, and drops results for text that changed in the meantime.
- [`simulated-proofreader.js`](./simulated-proofreader.js): the sample texts and the simulated proofreader.
- [`main.js`](./main.js): the UI. [`index.html`](./index.html) and [`style.css`](./style.css): the page, including the `::highlight()` rules.

## Running it

ES modules need HTTP, not `file://`:

```bash
npx serve .
# or
python3 -m http.server
```

Open it in desktop Chrome with the flag above for the real API, or in any recent browser for the simulated mode.

## What to look for

- **The DOM doesn't change.** Open DevTools on the editor: it's plain text, with no `<span>`s, however many mistakes are underlined.
- **Type inside an underlined word.** Its highlight disappears right away (its text no longer matches), and the paragraph is checked again after you stop typing.
- **Type before an underlined word.** The underline moves with it: ranges are live.
- **Put the caret in a mistake.** A card under the editor shows the suggestion; Accept and Ignore work from there or from the list.
- **Undo after Accept.** An accepted suggestion goes through `execCommand('insertText')`, the edit path that browsers record in a contenteditable's undo history, so Ctrl/Cmd+Z should bring the mistake back.
- **Accept all.** Applies every suggestion from the last to the first.

The debounce (700 ms), the paragraph-level cache, the category colors, and painting a missing-word correction over the previous character are choices made for this demo, not recommendations from the docs. Tested in Node with jsdom and a fake `Proofreader`, not against Gemini Nano.
