import { type Lang } from '@/lib/blog/schema';

/**
 * Registry of multi-post series. Posts opt in with `series: <id>` and
 * `seriesPart: <n>` in their frontmatter; the id must match a key here.
 */
export const SERIES: Record<string, Record<Lang, string>> = {
  webmcp: {
    es: 'WebMCP en la práctica',
    en: 'WebMCP in practice',
  },
  'chrome-built-in-ai': {
    es: 'APIs de IA integradas en Chrome',
    en: 'Chrome built-in AI APIs',
  },
};

export function getSeriesTitle(id: string, lang: Lang): string | undefined {
  return SERIES[id]?.[lang];
}
