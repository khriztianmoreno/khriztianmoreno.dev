# Evidence-First Review practice — demo

Companion page for the blog post [_Evidence-First Review: How I Review the Code AI Hands Me_](https://www.khriztianmoreno.dev/blog/evidence-first-code-review-ai-agents) (also in [Spanish](https://www.khriztianmoreno.dev/es/blog/evidence-first-code-review-ai-agents)).

A short, lesson-style practice: an agent implemented medical appointment booking for a fictional clinic app and opened a PR. You work through the post's five questions on that PR, one step at a time:

1. **How it works**: goals and the five questions.
2. **The PR**: the agent's summary and file list. Flag the files you'd stop on, then check your flags (out-of-scope refactors, a new migration, a lowered coverage threshold).
3. **What and why**: pick the sentence that describes a behavior change, and the decision worth pushing back on.
4. **Where it breaks**: four snippets from the PR. Find the race condition, the identity taken from the client, and the green test that proves nothing. One snippet is fine.
5. **Evidence**: tick the evidence package you'd ask for and copy it as a Markdown checklist.
6. **Ownership**: the three things you should be able to answer before merging.
7. **Interview**: draft your answer to "how do you review an agent PR that touches dozens of files?", check it against a rubric, then compare it with a model answer.
8. **Recap**: a one-screen cheat sheet.

Every exercise explains each choice, right or wrong. A progress bar tracks completed steps.

There's no build step, like the other demos. Tailwind loads from its browser CDN; everything else is plain ES modules.

## Language

The page is fully in Spanish or English:

- `?lang=es` or `?lang=en` in the URL wins.
- Embedded in the blog (the `<LiveDemo>` iframe, same origin), it reads the parent page's path: posts under `/es/` show Spanish, the rest English.
- Otherwise it follows the browser's language.

The buttons in the header switch languages without losing your progress.

## Privacy

Nothing is sent anywhere. Your progress and your interview answer are saved in `localStorage`, wrapped in `try/catch`; if storage is unavailable (private mode, blocked storage), the page still works and says your answer won't survive a reload. "Clear my answer" and "Start over" remove what's stored.

## Files

- [`content.js`](./content.js): all copy in both languages, the mock PR's files and the code snippets.
- [`lang.js`](./lang.js): `resolveLang()`, which picks the language as described above.
- [`storage.js`](./storage.js): a `localStorage` wrapper that never throws.
- [`main.js`](./main.js): rendering, navigation, exercises, the clipboard copy (with a select-and-copy fallback when the Clipboard API isn't available).
- [`index.html`](./index.html) and [`style.css`](./style.css): the page. Keyboard-navigable, visible focus, light and dark themes, works at phone width.

## Running it

ES modules need HTTP, not `file://`:

```bash
npx serve .
# or
python3 -m http.server
```
