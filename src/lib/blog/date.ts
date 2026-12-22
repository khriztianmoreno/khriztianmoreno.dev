/**
 * Date helpers ported from the Astro source project's `src/utils/date.ts`,
 * trimmed to what `posts.ts` and `og-image.tsx` actually use.
 */

/** Formats a date as `YYYY-MM-DD`. */
export function getFormattedDate(date: number | string | Date): string {
  return new Date(date).toISOString().slice(0, 10);
}

/**
 * Formats a `YYYY-MM-DD` (or any `Date`-parseable) value as a short,
 * human-readable date in `locale`, e.g. "16 dic 2026" for `es`. Uses UTC so
 * a date-only string never shifts a day depending on the build machine's
 * timezone.
 */
export function formatShortDate(date: string | Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(date));
}

/**
 * Formats a date for the OG image card in `locale`, e.g. "July 16, 2026"
 * for `en-US` or "16 de julio de 2026" for `es`. Uses UTC, like
 * `formatShortDate`.
 */
export function formatDateForOg(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}
