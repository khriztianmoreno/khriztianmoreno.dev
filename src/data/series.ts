import { type Lang } from '@/lib/blog/schema';

type Localized = Record<Lang, string>;

interface PlannedPart {
  part: number;
  title: Localized;
}

interface Series {
  title: Localized;
  /**
   * Parts announced but not written yet. They render without a link and are
   * dropped automatically once a post with the same `seriesPart` exists.
   */
  planned?: PlannedPart[];
}

/**
 * Registry of multi-post series. Posts opt in with `series: <id>` and
 * `seriesPart: <n>` in their frontmatter; the id must match a key here.
 */
export const SERIES: Record<string, Series> = {
  webmcp: {
    title: {
      es: 'WebMCP en la práctica',
      en: 'WebMCP in practice',
    },
  },
  'chrome-built-in-ai': {
    title: {
      es: 'APIs de IA integradas en Chrome',
      en: 'Chrome built-in AI APIs',
    },
    planned: [
      {
        part: 6,
        title: {
          es: 'Proofreader API: corrección en vivo con CSS Custom Highlight API',
          en: 'Proofreader API: live corrections with the CSS Custom Highlight API',
        },
      },
      {
        part: 7,
        title: {
          es: 'Rewriter API: "hacelo más formal" sin salir del navegador',
          en: 'Rewriter API: "make it more formal" without leaving the browser',
        },
      },
      {
        part: 8,
        title: {
          es: 'Writer API en producción: polyfill e IA híbrida',
          en: 'Writer API in production: polyfill and hybrid AI',
        },
      },
    ],
  },
};

export function getSeriesTitle(id: string, lang: Lang): string | undefined {
  return SERIES[id]?.title[lang];
}

/** Planned parts of a series that don't have a post yet, by part number. */
export function getPlannedParts(
  id: string,
  lang: Lang,
  publishedParts: number[],
): { part: number; title: string }[] {
  return (SERIES[id]?.planned ?? [])
    .filter(({ part }) => !publishedParts.includes(part))
    .map(({ part, title }) => ({ part, title: title[lang] }));
}
