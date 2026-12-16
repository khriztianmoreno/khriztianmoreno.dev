import { BookOpen, House, Mic, Rss, Tags, type LucideIcon } from 'lucide-react';

import { blogIndexHref, tagsIndexHref } from '@/components/blog/paths';

/** A full-width button on the link-in-bio page. */
export interface BioLink {
  /** Stable id, also used for the Umami event name. */
  id: string;
  label: string;
  description: string;
  href: string;
  icon: LucideIcon;
  external?: boolean;
}

/**
 * Site links shown on `/links` (the Instagram "link in bio" page). Copy is
 * Spanish because the page targets the Spanish-speaking Instagram audience.
 */
export const BIO_LINKS: BioLink[] = [
  {
    id: 'blog',
    label: 'Blog',
    description: 'Artículos sobre IA, desarrollo web y JavaScript',
    href: blogIndexHref('es'),
    icon: BookOpen,
  },
  {
    id: 'talks',
    label: 'Charlas y conferencias',
    description: 'Invítame a dar una charla en tu evento',
    href: 'https://sessionize.com/khriztianmoreno/',
    icon: Mic,
    external: true,
  },
  {
    id: 'tags',
    label: 'Temas del blog',
    description: 'Explora los artículos por etiqueta',
    href: tagsIndexHref('es'),
    icon: Tags,
  },
  {
    id: 'home',
    label: 'Sitio web',
    description: 'Portafolio, reconocimientos y trayectoria (en inglés)',
    href: '/',
    icon: House,
  },
  {
    id: 'rss',
    label: 'RSS',
    description: 'Suscríbete al feed de artículos (en inglés)',
    href: '/rss.xml',
    icon: Rss,
  },
];
