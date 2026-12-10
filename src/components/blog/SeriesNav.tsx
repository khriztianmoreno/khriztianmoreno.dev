import Link from 'next/link';
import { Layers } from 'lucide-react';

import { getSeriesTitle } from '@/data/series';
import { getSeriesPosts } from '@/lib/blog/posts';
import { type Lang, type Post } from '@/lib/blog/schema';
import { getBlogTranslations } from './i18n';
import { postHref } from './paths';

interface SeriesNavProps {
  lang: Lang;
  post: Post;
}

const formatPart = (index: number) => String(index + 1).padStart(2, '0');

/**
 * Lists every part of the series the current post belongs to (same
 * language, ordered by `seriesPart`). Renders nothing when the post isn't
 * in a registered series or the series has fewer than two posts in `lang`.
 */
export default function SeriesNav({ lang, post }: SeriesNavProps) {
  const seriesId = post.data.series;
  if (!seriesId || post.data.seriesPart === undefined) return null;

  const title = getSeriesTitle(seriesId, lang);
  const parts = getSeriesPosts(lang, seriesId);
  const currentIndex = parts.findIndex((part) => part.slug === post.slug);
  if (!title || parts.length < 2 || currentIndex === -1) return null;

  const t = getBlogTranslations(lang);
  const progress = t('series.progress')
    .replace('{current}', String(currentIndex + 1))
    .replace('{total}', String(parts.length));

  return (
    <nav
      aria-label={t('series.navLabel')}
      className="glass-card mt-8 p-5 md:p-6"
    >
      <p className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-primary">
        <Layers aria-hidden="true" className="size-4 shrink-0" />
        {t('series.label')}
      </p>
      <p className="mt-2 font-display text-lg font-bold text-on-surface md:text-xl">
        {title}
      </p>
      <ol className="mt-4 flex flex-col gap-1">
        {parts.map((part, index) => {
          const number = formatPart(index);
          if (index === currentIndex) {
            return (
              <li key={part.slug}>
                <span
                  aria-current="page"
                  className="flex gap-3 rounded-r-md border-l-2 border-primary bg-primary/10 px-3 py-2 text-sm text-on-surface"
                >
                  <span className="shrink-0 font-mono text-primary">{number}</span>
                  <span className="min-w-0 break-words font-semibold">
                    {part.data.title}
                  </span>
                </span>
              </li>
            );
          }
          return (
            <li key={part.slug}>
              <Link
                href={postHref(lang, part.slug)}
                className="flex gap-3 rounded-r-md border-l-2 border-transparent px-3 py-2 text-sm text-on-surface-variant transition-colors hover:bg-white/5 hover:text-on-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <span className="shrink-0 font-mono text-outline">{number}</span>
                <span className="min-w-0 break-words">{part.data.title}</span>
              </Link>
            </li>
          );
        })}
      </ol>
      <p className="mt-4 border-t border-white/10 pt-3 font-mono text-xs text-on-surface-variant">
        {progress}
      </p>
    </nav>
  );
}
