import { type Metadata } from 'next';

import LinkInBio, { type BioPost } from '@/components/links/LinkInBio';
import { ogImageHref, postHref } from '@/components/blog/paths';
import { formatShortDate } from '@/lib/blog/date';
import { getAllSlugs, getSnapshots } from '@/lib/blog/posts';

const LATEST_POSTS_COUNT = 3;

// Same brand card the root layout uses; repeated because a page-level
// `openGraph`/`twitter` object replaces the parent's instead of merging.
const SHARE_IMAGE =
  'https://res.cloudinary.com/khriztianmoreno/image/upload/v1591324325/KM-brand/card/kristian%20moreno-6_card-front%402x-assets/card-front.png';

const TITLE = 'Khriztian Moreno — Enlaces';
const DESCRIPTION =
  'Últimos artículos, charlas y redes de Khriztian Moreno: AI Fullstack Engineer, Google Developer Expert y creador de comunidad.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: {
    canonical: '/links',
  },
  openGraph: {
    type: 'website',
    url: '/links',
    title: TITLE,
    description: DESCRIPTION,
    locale: 'es_ES',
    images: [SHARE_IMAGE],
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESCRIPTION,
    creator: '@khriztianmoreno',
    images: [SHARE_IMAGE],
  },
};

/**
 * The newest Spanish posts, read at build time. `getSnapshots('es')` falls
 * back to English for slugs without a Spanish translation, and those have
 * no `/es/blog/[slug]` page — so keep only slugs that exist in `es`.
 */
function getLatestSpanishPosts(): BioPost[] {
  const spanishSlugs = new Set(getAllSlugs('es'));

  return getSnapshots('es')
    .filter((snapshot) => spanishSlugs.has(snapshot.slug))
    .slice(0, LATEST_POSTS_COUNT)
    .map((snapshot) => ({
      slug: snapshot.slug,
      title: snapshot.title,
      href: postHref('es', snapshot.slug),
      isoDate: snapshot.date,
      displayDate: formatShortDate(snapshot.date, 'es'),
      imageSrc: ogImageHref('es', snapshot.slug),
    }));
}

export default function LinksPage() {
  return <LinkInBio posts={getLatestSpanishPosts()} />;
}
