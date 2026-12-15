import Link from 'next/link';
import { Layers } from 'lucide-react';

import { getPlannedParts, getSeriesTitle } from '@/data/series';
import { getSeriesPosts } from '@/lib/blog/posts';
import { type Lang, type Post } from '@/lib/blog/schema';
import { getBlogTranslations } from './i18n';
import { postHref } from './paths';

interface SeriesNavProps {
  lang: Lang;
  post: Post;
}

type Entry =
  | { kind: 'post'; part: number; post: Post }
  | { kind: 'planned'; part: number; title: string };

const formatPart = (index: number) => String(index + 1).padStart(2, '0');

/**
 * Lists every part of the series the current post belongs to (same
 * language, ordered by `seriesPart`), followed by the parts announced in the
 * registry that don't have a post yet, shown without a link. Renders nothing
 * when the post isn't in a registered series or the series has fewer than
 * two entries in `lang`.
 */
export default function SeriesNav({ lang, post }: SeriesNavProps) {
  const seriesId = post.data.series;
  if (!seriesId || post.data.seriesPart === undefined) return null;

  const title = getSeriesTitle(seriesId, lang);
  const posts = getSeriesPosts(lang, seriesId);
  const planned = getPlannedParts(
    seriesId,
    lang,
    posts.map((part) => part.data.seriesPart ?? 0),
  );
  const entries: Entry[] = [
    ...posts.map((part) => ({ kind: 'post' as const, part: part.data.seriesPart ?? 0, post: part })),
    ...planned.map((part) => ({ kind: 'planned' as const, ...part })),
  ].sort((a, b) => a.part - b.part);

  const currentIndex = entries.findIndex(
    (entry) => entry.kind === 'post' && entry.post.slug === post.slug,
  );
  if (!title || entries.length < 2 || currentIndex === -1) return null;

  const t = getBlogTranslations(lang);
  const progress = t('series.progress')
    .replace('{current}', String(currentIndex + 1))
    .replace('{total}', String(entries.length));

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
        {entries.map((entry, index) => {
          const number = formatPart(index);
          if (entry.kind === 'planned') {
            return (
              <li key={`planned-${entry.part}`}>
                <span className="flex gap-3 border-l-2 border-transparent px-3 py-2 text-sm text-outline">
                  <span className="shrink-0 font-mono">{number}</span>
                  <span className="min-w-0 break-words">
                    {entry.title}
                    <span className="ml-2 inline-block rounded-full border border-white/10 px-2 py-0.5 align-middle font-mono text-[0.65rem] uppercase tracking-wider">
                      {t('series.upcoming')}
                    </span>
                  </span>
                </span>
              </li>
            );
          }
          if (index === currentIndex) {
            return (
              <li key={entry.post.slug}>
                <span
                  aria-current="page"
                  className="flex gap-3 rounded-r-md border-l-2 border-primary bg-primary/10 px-3 py-2 text-sm text-on-surface"
                >
                  <span className="shrink-0 font-mono text-primary">{number}</span>
                  <span className="min-w-0 break-words font-semibold">
                    {entry.post.data.title}
                  </span>
                </span>
              </li>
            );
          }
          return (
            <li key={entry.post.slug}>
              <Link
                href={postHref(lang, entry.post.slug)}
                className="flex gap-3 rounded-r-md border-l-2 border-transparent px-3 py-2 text-sm text-on-surface-variant transition-colors hover:bg-white/5 hover:text-on-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <span className="shrink-0 font-mono text-outline">{number}</span>
                <span className="min-w-0 break-words">{entry.post.data.title}</span>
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
