'use client';

import Image from 'next/image';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { motion, useReducedMotion, type Variants } from 'framer-motion';

import { SOCIAL_PROFILES } from '@/components/common/assets/data';
import { BIO_LINKS, type BioLink } from './data';

// Animated avatar, pre-cropped to a square and resized to 192px (2x the rendered size).
const AVATAR_SRC = '/avatar-coding.gif';

/** Serializable post summary prepared on the server by `/links/page.tsx`. */
export interface BioPost {
  slug: string;
  title: string;
  href: string;
  /** Machine-readable `YYYY-MM-DD`, for `<time dateTime>`. */
  isoDate: string;
  /** Human-readable, already localized date. */
  displayDate: string;
  imageSrc: string;
}

interface LinkInBioProps {
  posts: BioPost[];
}

/** Accessible display names for the shared `SOCIAL_PROFILES` ids. */
const SOCIAL_LABELS: Record<string, string> = {
  linkedin: 'LinkedIn',
  github: 'GitHub',
  twitter: 'X (Twitter)',
  youtube: 'YouTube',
  instagram: 'Instagram',
  facebook: 'Facebook',
};

const containerVariants: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.06, delayChildren: 0.05 } },
};

const itemVariants: Variants = {
  hidden: { opacity: 0, y: 12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.4, ease: [0.16, 1, 0.3, 1] },
  },
};

const cardClass =
  'glass-card flex min-h-14 items-center gap-4 px-4 py-3 text-on-surface transition-colors hover:border-primary/40 hover:shadow-neon focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

function SiteLinkButton({ link }: { link: BioLink }) {
  const Icon = link.icon;
  const content = (
    <>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Icon size={20} aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-display text-base font-bold">{link.label}</span>
        <span className="text-sm leading-snug text-on-surface-variant">
          {link.description}
        </span>
      </span>
      {link.external && (
        <ArrowUpRight
          size={18}
          aria-hidden="true"
          className="shrink-0 text-on-surface-variant"
        />
      )}
    </>
  );

  const umamiEvent = `links-${link.id}-click`;

  // Route handlers (`/rss.xml`) and external URLs aren't Next pages, so they
  // get a plain anchor instead of client-side navigation.
  if (link.external || link.href.endsWith('.xml')) {
    return (
      <a
        href={link.href}
        className={cardClass}
        data-umami-event={umamiEvent}
        {...(link.external && { target: '_blank', rel: 'noopener noreferrer' })}
      >
        {content}
      </a>
    );
  }

  return (
    <Link href={link.href} className={cardClass} data-umami-event={umamiEvent}>
      {content}
    </Link>
  );
}

function PostLink({ post }: { post: BioPost }) {
  return (
    <Link
      href={post.href}
      className={`${cardClass} p-2!`}
      data-umami-event="links-post-click"
    >
      <Image
        src={post.imageSrc}
        alt=""
        width={120}
        height={63}
        className="h-[63px] w-[120px] shrink-0 rounded-md object-cover"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-1 pr-2">
        <time
          dateTime={post.isoDate}
          className="font-mono text-xs uppercase tracking-widest text-primary"
        >
          {post.displayDate}
        </time>
        <span className="line-clamp-2 text-sm font-bold leading-snug">
          {post.title}
        </span>
      </span>
    </Link>
  );
}

const LinkInBio = ({ posts }: LinkInBioProps) => {
  const shouldReduceMotion = useReducedMotion();
  // With reduced motion, render the final state directly (no entrance).
  const initial = shouldReduceMotion ? false : 'hidden';

  return (
    <main lang="es" className="mx-auto flex min-h-screen w-full max-w-120 flex-col px-4 pt-12 pb-10">
      <motion.div
        className="flex flex-col gap-8"
        variants={containerVariants}
        initial={initial}
        animate="visible"
      >
        <motion.header
          variants={itemVariants}
          className="flex flex-col items-center gap-3 text-center"
        >
          <Image
            src={AVATAR_SRC}
            alt="Khriztian Moreno"
            width={96}
            height={96}
            priority
            unoptimized
            className="h-24 w-24 rounded-full border-2 border-primary/60 bg-surface-container object-cover shadow-neon"
          />
          <div className="flex flex-col gap-1">
            <h1 className="font-display text-2xl font-extrabold leading-tight">
              Khriztian Moreno
            </h1>
            <p className="font-mono text-sm text-primary">@khriztianmoreno</p>
          </div>
          <p className="max-w-80 text-sm leading-relaxed text-on-surface-variant">
            AI Fullstack Engineer · GDE en Web Technologies · Creador de
            comunidad
          </p>
        </motion.header>

        {posts.length > 0 && (
          <section aria-labelledby="links-latest-posts" className="flex flex-col gap-3">
            <motion.h2
              variants={itemVariants}
              id="links-latest-posts"
              className="font-mono text-xs uppercase tracking-[0.2em] text-on-surface-variant"
            >
              Últimos artículos
            </motion.h2>
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {posts.map((post) => (
                <motion.li key={post.slug} variants={itemVariants}>
                  <PostLink post={post} />
                </motion.li>
              ))}
            </ul>
          </section>
        )}

        <nav aria-labelledby="links-site" className="flex flex-col gap-3">
          <motion.h2
            variants={itemVariants}
            id="links-site"
            className="font-mono text-xs uppercase tracking-[0.2em] text-on-surface-variant"
          >
            Enlaces
          </motion.h2>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {BIO_LINKS.map((link) => (
              <motion.li key={link.id} variants={itemVariants}>
                <SiteLinkButton link={link} />
              </motion.li>
            ))}
          </ul>
        </nav>

        <motion.ul
          variants={itemVariants}
          aria-label="Redes sociales"
          className="m-0 flex list-none flex-wrap justify-center gap-2 p-0"
        >
          {SOCIAL_PROFILES.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.name}>
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={SOCIAL_LABELS[item.name] ?? item.name}
                  data-umami-event={`links-social-${item.name}-click`}
                  className="flex h-12 w-12 items-center justify-center rounded-full text-xl text-on-surface-variant transition-colors hover:bg-white/5 hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <Icon />
                </a>
              </li>
            );
          })}
        </motion.ul>

        <motion.footer variants={itemVariants} className="text-center">
          <Link
            href="/"
            className="font-mono text-xs uppercase tracking-widest text-on-surface-variant transition-colors hover:text-primary"
          >
            khriztianmoreno.dev
          </Link>
        </motion.footer>
      </motion.div>
    </main>
  );
};

export default LinkInBio;
