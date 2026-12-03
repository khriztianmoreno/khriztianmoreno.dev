# Summarize 500 reviews on-device — demo

Companion code for the blog post [_Summarizer API: summarize 500 reviews without paying for a single token_](https://www.khriztianmoreno.dev/blog/summarizer-api-summarize-reviews) (also in [Spanish](https://www.khriztianmoreno.dev/es/blog/summarizer-api-summarize-reviews)), the third post in a series on Chrome's built-in AI task APIs.

A fictional product page with 500 customer reviews. Pick a summary type, length, and output language, and Gemini Nano summarizes all of them on-device through the [Summarizer API](https://developer.chrome.com/docs/ai/summarizer-api). 500 reviews don't fit in one call, so the demo packs them into batches that fit the model's `inputQuota`, summarizes each batch, and then summarizes the summaries (map-reduce). No server, no API key, and no review leaves the device.

There's no build step, like the other demos. Tailwind loads from its browser CDN; everything else is plain ES modules.

## Files

- [`review-summarizer.js`](./review-summarizer.js) is the reusable part, and what the post walks through:
  - `getAvailability(options)` wraps `Summarizer.availability()` and adds `'unsupported'` for browsers without the API.
  - `getSummarizer(options, { onProgress })` creates (and caches) one summarizer per set of options, with a `sharedContext` that describes the product and the review format, and reports download progress through `monitor`.
  - `packBatches(summarizer, texts, { context })` splits the input into batches that fit `inputQuota`. It estimates tokens per character from one `measureInputUsage()` call on a sample, packs greedily, and then measures each batch for real, splitting any batch that's over budget.
  - `summarizeReviews(reviews, options)` is the pipeline: map (one `key-points` summary per batch), reduce (repeat on the partial summaries if they still don't fit), and a final call with `summarizeStreaming()` using the type and length you picked. A `QuotaExceededError` on any batch splits it in half and retries.
  - `ratingStats(reviews)` computes the average and the star distribution in plain JavaScript. The model never counts anything.
- [`main.js`](./main.js) is the UI: availability badge, download progress, the batching plan, each batch summary, and the streamed final summary.
- [`reviews.json`](./reviews.json) is the data: 500 synthetic reviews (mostly Spanish, about 10% English) for the fictional "Brisa Pro" wireless earbuds.
- [`generate-reviews.mjs`](./generate-reviews.mjs) generates `reviews.json` from templates with a seeded random generator. Run `node generate-reviews.mjs` to rebuild it; the output is deterministic.
- [`index.html`](./index.html) and [`style.css`](./style.css) are the page.

## Running it

ES modules (and `fetch('./reviews.json')`) need HTTP, not `file://`:

```bash
npx serve .
# or
python3 -m http.server
```

Open it in desktop Chrome 138 or later (Windows 10/11, macOS 13+, Linux, or a Chromebook Plus), on hardware that meets the [requirements](https://developer.chrome.com/docs/ai/get-started) for Gemini Nano. It doesn't work on mobile. If the model isn't on the device yet, the button reads **Download model & summarize**: `create()` needs a user click to start that download.

In browsers without the API, the page says so and the button stays disabled.

## What to look for

The data was generated with a few patterns on purpose, so you can check whether the summary finds them:

- Most people like the **sound**, the **battery**, and the **price**.
- The **microphone** is a recurring complaint in calls, even in 4- and 5-star reviews.
- The **left earbud disconnects** after a firmware update in September, so that complaint is concentrated in the newest reviews. Compare **Latest 50** with **All 500**.
- **Shipping** is mostly fast, with a cluster of delays and some crushed boxes.
- **Fit** depends on ear size: some earbuds fall out while running.

Things to try:

- Switch **Type** between `key-points`, `tldr`, `teaser`, and `headline` with the same reviews.
- Open the batch summaries in the **Map-reduce** panel and see what survives into the final summary and what doesn't.
- Set **Reviews** to **Latest 50**: depending on your device's `inputQuota`, it may fit in a single call, with no batching at all.

Summarizing all 500 reviews means dozens of model calls, so it takes a while. The **Stop** button aborts the run.
