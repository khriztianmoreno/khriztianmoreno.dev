# Summarize a document that doesn't fit in the context window — demo

Companion code for the blog post [_Summarizer API: summarize documents that don't fit in the context window_](https://www.khriztianmoreno.dev/blog/summarizer-api-long-documents) (also in [Spanish](https://www.khriztianmoreno.dev/es/blog/summarizer-api-long-documents)), the fifth post in a series on Chrome's built-in AI task APIs.

A long, structured document (the internal regulations of a fictional apartment building, in Spanish, about 40,000 characters in 14 chapters) is summarized on-device with the [Summarizer API](https://developer.chrome.com/docs/ai/summarizer-api). The document is split by structure (sections, then paragraphs, then sentences), the chunks are sized against the model's `inputQuota`, and you pick one of two strategies:

- **Hierarchical:** summarize each chunk, combine the chunk summaries into one summary per section, then combine the section summaries into the overall summary.
- **Refine:** walk the chunks in order, carrying a running summary of everything so far, then write the overall summary from it.

No server, no API key, and the document never leaves the device. There's no build step, like the other demos. Tailwind loads from its browser CDN; everything else is plain ES modules.

## Files

- [`long-document-summarizer.js`](./long-document-summarizer.js) is the reusable part, and what the post walks through:
  - `parseSections(markdown)` splits the document into sections, one per `##` heading.
  - `chunkText(text, fits)` packs a section into chunks that pass `fits()`, cutting between paragraphs first, then between sentences (with `Intl.Segmenter`), and only between words as a last resort.
  - `createEstimator(summarizers, sample)` calibrates a characters-to-tokens estimate with two `measureInputUsage()` calls, against the smallest `inputQuota` of the summarizers involved. With `inputQuota === Infinity` there's nothing to measure, and every input fits.
  - `planChunks(sections, { estimator, maxChunkChars })` splits every section, keeping room for the per-call `context`.
  - `createSummarizers({ outputLanguage, final })` creates the three summarizers the pipeline uses (chunk: `tldr`/`long`/`plain-text`; section: `key-points`/`medium`/`markdown`; final: your choice).
  - `summarizeDocument(doc, { strategy, summarizers, signal, onEvent })` runs either strategy. Every model call goes through a cache keyed by the summarizer's options, the `context`, and the input. A `QuotaExceededError` splits the chunk in two and retries.
- [`main.js`](./main.js) is the UI: availability badge, download progress, the plan, per-section status and summaries, the streamed overall summary, and the **Stop** and **Clear cache** buttons.
- [`reglamento-interno.md`](./reglamento-interno.md) is the document. It's fictional and was written for this demo; the building, the management company, and the amounts don't exist.
- [`index.html`](./index.html) and [`style.css`](./style.css) are the page.

## Running it

ES modules (and `fetch('./reglamento-interno.md')`) need HTTP, not `file://`:

```bash
npx serve .
# or
python3 -m http.server
```

Open it in desktop Chrome 138 or later (Windows 10/11, macOS 13+, Linux, or a Chromebook Plus), on hardware that meets the [requirements](https://developer.chrome.com/docs/ai/get-started) for Gemini Nano. It doesn't work on mobile. If the model isn't on the device yet, the button reads **Download model & summarize**: `create()` needs a user click to start that download.

In browsers without the API, the page says so and the button stays disabled.

## What to look for

- **The plan.** It shows your `inputQuota`, the tokens-per-character estimate, and how many chunks each section needed. If your quota is large (or `Infinity`), every section may fit in one call; set **Chunk size** to **≤ 3,000 chars** to force the splitting.
- **Cross-references.** Chapter VIII prohibits rentals shorter than 30 days, but the fine for doing it is in Chapter XIII. In the hierarchical summary, check whether the section summary for Chapter VIII knows about the fine (it can't: it never saw Chapter XIII).
- **Drift in refine.** With **Refine**, each section shows a snapshot of the running summary when that section ended. Compare the first snapshots with the last ones and see what survived from the early chapters.
- **The cache.** Run once, change **Final type**, and run again: only the last call goes to the model. Press **Stop** in the middle of a run and run again: it resumes from the finished chunks.

The core module was tested in Node against fake `Summarizer` objects (finite quota, `Infinity`, `QuotaExceededError`, and abort), not against Gemini Nano.
