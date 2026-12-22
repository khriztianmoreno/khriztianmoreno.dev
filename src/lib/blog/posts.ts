import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';

import { getDescFromMdString } from './markdown';
import { getFormattedDate } from './date';
import {
  type Lang,
  type Post,
  type PostFrontmatter,
  type PostSnapshot,
  PostFrontmatterSchema,
} from './schema';

export type { Lang, Post, PostFrontmatter, PostSnapshot } from './schema';

const DEFAULT_LANG: Lang = 'en';
const SUPPORTED_LANGS: Lang[] = ['en', 'es'];

const CONTENT_ROOT = path.join(process.cwd(), 'content', 'posts');

function postsDirForLang(lang: Lang): string {
  return path.join(CONTENT_ROOT, lang);
}

/** Derives a slug from a post's filename (basename minus `.mdx`). No
 * encoding/escaping is applied here — filenames may contain characters
 * like `(`, `)`, `:`, `"`, `'` and `fs.readdirSync`/`path.basename` pass
 * them through untouched. Callers that build URLs must percent-encode the
 * slug themselves (e.g. via `encodeURIComponent`) rather than assume it is
 * already URL-safe. */
function slugFromFilename(filename: string): string {
  return filename.slice(0, -path.extname(filename).length);
}

let cache: Map<Lang, Post[]> | null = null;

/** Reads and validates every post MDX file for a given language. Results are cached per-process (this only runs at build time / on the server). */
function readPostsForLang(lang: Lang): Post[] {
  const dir = postsDirForLang(lang);
  if (!fs.existsSync(dir)) {
    return [];
  }

  const filenames = fs.readdirSync(dir).filter((name) => name.endsWith('.mdx'));

  return filenames.map((filename) => {
    const fullPath = path.join(dir, filename);
    const raw = fs.readFileSync(fullPath, 'utf-8');
    const { data, content } = matter(raw);

    let frontmatter: PostFrontmatter;
    try {
      frontmatter = PostFrontmatterSchema.parse(data);
    } catch (error) {
      throw new Error(
        `Invalid frontmatter in ${path.relative(process.cwd(), fullPath)}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }

    return {
      lang,
      slug: slugFromFilename(filename),
      data: frontmatter,
      body: content,
    } satisfies Post;
  });
}

function getAllPostsCached(): Map<Lang, Post[]> {
  if (!cache) {
    cache = new Map(SUPPORTED_LANGS.map((lang) => [lang, readPostsForLang(lang)]));
  }
  return cache;
}

/** Groups posts across all languages by their shared slug. Mirrors Astro's `classifyByLangs`, keyed by slug instead of the lang-prefixed slug (language is now a directory, not part of the slug). */
export function classifyByLangs(posts: Post[]): Map<string, Post[]> {
  const map = new Map<string, Post[]>();
  for (const post of posts) {
    map.set(post.slug, [...(map.get(post.slug) ?? []), post]);
  }
  return map;
}

/**
 * Picks one post per unique slug, in fallback order:
 * 1. The post in the requested language.
 * 2. The post in the default language (English).
 * 3. Whatever language exists first.
 *
 * Ported from Astro's `makeUniqueByLang`.
 */
export function makeUniqueByLang(posts: Post[], expectedLang: Lang): Post[] {
  const classified = classifyByLangs(posts);

  return Array.from(classified.keys()).map((slug) => {
    const versions = classified.get(slug)!;
    return (
      versions.find((version) => version.lang === expectedLang) ||
      versions.find((version) => version.lang === DEFAULT_LANG) ||
      versions[0]
    );
  });
}

/** Returns a Map of tags with lowercased keys and occurrence counts as values. Ported from Astro's `getUniqueLowerCaseTagMap`. */
export function getUniqueLowerCaseTagMap(tags: string[]): Map<string, number> {
  const tagCounts = new Map<string, number>();
  for (const tag of tags) {
    const lowercaseTag = tag.toLowerCase();
    tagCounts.set(lowercaseTag, (tagCounts.get(lowercaseTag) ?? 0) + 1);
  }
  return tagCounts;
}

function toSnapshot(post: Post): PostSnapshot {
  return {
    href: `/${post.lang}/posts/${post.slug}`,
    title: post.data.title,
    date: getFormattedDate(post.data.date),
    description: getDescFromMdString(post.body),
    slug: post.slug,
    tags: Array.from(getUniqueLowerCaseTagMap(post.data.tags).keys()),
  };
}

/** All posts across every language (unfiltered), from the in-process cache. */
function allPostsFlat(): Post[] {
  return Array.from(getAllPostsCached().values()).flat();
}

/**
 * Newest publish date first. `updated` is deliberately ignored so that
 * editing an old post doesn't move it to the top. Ties are broken
 * deterministically: higher series part first within the same series,
 * otherwise by slug.
 */
function compareByPublishDate(a: Post, b: Post): number {
  const byDate = b.data.date.getTime() - a.data.date.getTime();
  if (byDate !== 0) return byDate;
  if (a.data.series && a.data.series === b.data.series) {
    return (b.data.seriesPart ?? 0) - (a.data.seriesPart ?? 0);
  }
  return a.slug.localeCompare(b.slug);
}

/**
 * Returns every post for `lang`, falling back to English (then any
 * available language) for slugs missing a translation — sorted by
 * publish date descending.
 */
export function getAllPosts(lang: Lang): Post[] {
  return makeUniqueByLang(allPostsFlat(), lang).sort(compareByPublishDate);
}

/** Returns a single post by exact `lang` + `slug` match, or `undefined` if it doesn't exist in that language. */
export function getPostBySlug(lang: Lang, slug: string): Post | undefined {
  return getAllPostsCached()
    .get(lang)
    ?.find((post) => post.slug === slug);
}

/** Returns every slug available for `lang` — for `generateStaticParams`. */
export function getAllSlugs(lang: Lang): string[] {
  return (getAllPostsCached().get(lang) ?? []).map((post) => post.slug);
}

/** Returns listing snapshots (title, description, tags, href, date) for `lang`, unique per slug and sorted by date descending. Ported from Astro's `getSnapshots`. */
export function getSnapshots(lang: Lang): PostSnapshot[] {
  return getAllPosts(lang).map(toSnapshot);
}

/** Returns the `n` most recent post snapshots for `lang` — for the homepage teaser (replaces the old RSS-feed fetch). */
export function getLatestPosts(lang: Lang, n: number): PostSnapshot[] {
  return getSnapshots(lang).slice(0, n);
}

/** Returns a Map of lowercased tag -> occurrence count across all posts for `lang`. */
export function getAllTags(lang: Lang): Map<string, number> {
  const tagCounts = new Map<string, number>();
  for (const post of getAllPosts(lang)) {
    for (const [tag, count] of getUniqueLowerCaseTagMap(post.data.tags)) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + count);
    }
  }
  return tagCounts;
}

/** Returns snapshots for posts tagged with `tag` (case-insensitive) in `lang`, sorted by date descending. */
export function getPostsByTag(lang: Lang, tag: string): PostSnapshot[] {
  const lowerTag = tag.toLowerCase();
  return getSnapshots(lang).filter((snapshot) =>
    snapshot.tags.some((t) => t.toLowerCase() === lowerTag)
  );
}

/**
 * Returns every post in `lang` (exact language, no fallback) that belongs to
 * the series `seriesId` and declares a `seriesPart`, sorted by part ascending.
 */
export function getSeriesPosts(lang: Lang, seriesId: string): Post[] {
  return (getAllPostsCached().get(lang) ?? [])
    .filter(
      (post) =>
        post.data.series === seriesId && post.data.seriesPart !== undefined
    )
    .sort((a, b) => a.data.seriesPart! - b.data.seriesPart!);
}
