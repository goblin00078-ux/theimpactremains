import type { CmsAuthorRecord, LibraryBookEntry } from '../types';
import { getEffectiveBookPrice } from './bookPricing';

export const DEFAULT_SITE_URL = 'https://theimpactremains.goblin00078.workers.dev';
export const SITE_NAME = 'مكتبة الأثر';
export const SITE_TITLE = 'مكتبة الأثر — خالد بن محمد البلاهدي | إصدارات رقمية تفاعلية';
export const SITE_DESCRIPTION =
  'مكتبة الأثر: مكتبة رقمية عربية تجمع إصدارات خالد بن محمد البلاهدي في تجربة قراءة تفاعلية هادئة بتقليب صفحات واقعي من اليمين إلى اليسار.';
export const DEFAULT_AUTHOR_NAME = 'خالد بن محمد البلاهدي';
export const DEFAULT_AUTHOR_SLUG = 'khaled-albalahdi';
export const DEFAULT_OG_IMAGE_PATH = '/og-image.jpg';

export function resolveClientSiteOrigin(): string {
  if (typeof window !== 'undefined' && /^https?:\/\//i.test(window.location.origin)) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return DEFAULT_SITE_URL;
}

export function slugifyCategory(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[،,]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || 'general';
}

export function slugifyAuthor(name: string, id?: string): string {
  const trimmed = name.trim();
  if (!trimmed) return DEFAULT_AUTHOR_SLUG;
  if (trimmed === DEFAULT_AUTHOR_NAME || trimmed.includes('البلاهدي')) {
    return DEFAULT_AUTHOR_SLUG;
  }
  if (id && /^[a-z0-9][a-z0-9_-]{1,64}$/i.test(id)) {
    return id.toLowerCase();
  }
  return slugifyCategory(trimmed);
}

export function parseBookCategoryNames(raw: string): string[] {
  return (raw || '')
    .split(/[،,]/)
    .map((t) => t.trim())
    .filter(Boolean);
}

export function getBookCanonicalSlug(book: Pick<LibraryBookEntry, 'id' | 'slug'>): string {
  const candidate = (book.slug || book.id || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,96}$/.test(candidate) ? candidate : book.id;
}

export function resolveSafeOgImageUrl(book: Pick<LibraryBookEntry, 'coverThumbUrl'> | null, origin: string): string {
  const fallback = `${origin}${DEFAULT_OG_IMAGE_PATH}`;
  const raw = (book?.coverThumbUrl || '').trim();
  if (!raw) return fallback;
  // Never emit short-lived private signed storage URLs to social scrapers or search indexes
  if (/token=|signature=|x-amz-|\/object\/sign\//i.test(raw)) {
    return fallback;
  }
  if (raw.startsWith('/')) {
    return `${origin}${raw}`;
  }
  if (/^https:\/\//i.test(raw)) {
    return raw;
  }
  return fallback;
}

export interface PageSeoConfig {
  title: string;
  description: string;
  canonicalPath: string;
  robots?: string;
  ogType?: 'website' | 'book' | 'profile';
  imageUrl?: string;
  imageAlt?: string;
  jsonLd?: Record<string, unknown>;
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertLink(rel: string, href: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export function applyPageSeo(config: PageSeoConfig): void {
  if (typeof document === 'undefined') return;
  const origin = resolveClientSiteOrigin();
  const normalizedPath = config.canonicalPath.startsWith('/')
    ? config.canonicalPath
    : `/${config.canonicalPath}`;
  const canonicalUrl = `${origin}${normalizedPath}`;
  const robots = config.robots ?? 'index, follow, max-image-preview:large, max-snippet:-1';
  const imageUrl = config.imageUrl || `${origin}${DEFAULT_OG_IMAGE_PATH}`;
  const imageAlt = config.imageAlt || config.title;
  const ogType = config.ogType ?? 'website';

  document.title = config.title;
  upsertMeta('name', 'description', config.description);
  upsertMeta('name', 'robots', robots);
  upsertLink('canonical', canonicalUrl);

  upsertMeta('property', 'og:site_name', SITE_NAME);
  upsertMeta('property', 'og:locale', 'ar_SA');
  upsertMeta('property', 'og:type', ogType);
  upsertMeta('property', 'og:url', canonicalUrl);
  upsertMeta('property', 'og:title', config.title);
  upsertMeta('property', 'og:description', config.description);
  upsertMeta('property', 'og:image', imageUrl);
  upsertMeta('property', 'og:image:secure_url', imageUrl);
  upsertMeta('property', 'og:image:alt', imageAlt);

  upsertMeta('name', 'twitter:card', 'summary_large_image');
  upsertMeta('name', 'twitter:url', canonicalUrl);
  upsertMeta('name', 'twitter:title', config.title);
  upsertMeta('name', 'twitter:description', config.description);
  upsertMeta('name', 'twitter:image', imageUrl);
  upsertMeta('name', 'twitter:image:alt', imageAlt);

  const scriptId = 'athar-jsonld';
  let script = document.getElementById(scriptId) as HTMLScriptElement | null;
  if (config.jsonLd) {
    if (!script) {
      script = document.createElement('script');
      script.id = scriptId;
      script.type = 'application/ld+json';
      document.head.appendChild(script);
    }
    script.textContent = JSON.stringify(config.jsonLd);
  } else if (script) {
    script.remove();
  }
}

export function buildHomeJsonLd(books: LibraryBookEntry[]): Record<string, unknown> {
  const origin = resolveClientSiteOrigin();
  const published = books.filter((b) => b.status === 'available');
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${origin}/#website`,
        name: SITE_NAME,
        url: `${origin}/`,
        inLanguage: 'ar',
        description: SITE_DESCRIPTION,
        publisher: { '@id': `${origin}/#organization` },
      },
      {
        '@type': 'Organization',
        '@id': `${origin}/#organization`,
        name: SITE_NAME,
        url: `${origin}/`,
        logo: `${origin}/apple-touch-icon.png`,
      },
      {
        '@type': 'Person',
        '@id': `${origin}/authors/${DEFAULT_AUTHOR_SLUG}#person`,
        name: DEFAULT_AUTHOR_NAME,
        url: `${origin}/authors/${DEFAULT_AUTHOR_SLUG}`,
      },
      {
        '@type': 'CollectionPage',
        '@id': `${origin}/#catalog`,
        url: `${origin}/`,
        name: SITE_NAME,
        inLanguage: 'ar',
        description: SITE_DESCRIPTION,
        isPartOf: { '@id': `${origin}/#website` },
        mainEntity: {
          '@type': 'ItemList',
          numberOfItems: published.length,
          itemListElement: published.slice(0, 20).map((b, idx) => ({
            '@type': 'ListItem',
            position: idx + 1,
            url: `${origin}/books/${getBookCanonicalSlug(b)}`,
            name: b.title,
          })),
        },
      },
    ],
  };
}

export function buildBookJsonLd(book: LibraryBookEntry): Record<string, unknown> {
  const origin = resolveClientSiteOrigin();
  const slug = getBookCanonicalSlug(book);
  const url = `${origin}/books/${slug}`;
  const authorSlug = slugifyAuthor(book.author);
  const image = resolveSafeOgImageUrl(book, origin);
  const categories = parseBookCategoryNames(book.category);

  const bookNode: Record<string, unknown> = {
    '@type': 'Book',
    '@id': `${url}#book`,
    name: book.title,
    alternateName: book.subtitle || undefined,
    url,
    image,
    inLanguage: 'ar',
    description: book.summary || SITE_DESCRIPTION,
    bookEdition: book.edition || undefined,
    isbn: book.isbn && book.isbn.trim() ? book.isbn.trim() : undefined,
    numberOfPages: book.totalPages || undefined,
    genre: categories.length > 0 ? categories : undefined,
    author: {
      '@type': 'Person',
      name: book.author || DEFAULT_AUTHOR_NAME,
      url: `${origin}/authors/${authorSlug}`,
    },
    publisher: {
      '@type': 'Organization',
      name: SITE_NAME,
      url: `${origin}/`,
    },
  };

  if (book.status === 'available') {
    bookNode.offers = {
      '@type': 'Offer',
      url,
      priceCurrency: book.currency || 'SAR',
      price: book.isPaid ? getEffectiveBookPrice(book).currentPrice : 0,
      availability: 'https://schema.org/InStock',
    };
  }

  return {
    '@context': 'https://schema.org',
    '@graph': [
      bookNode,
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: SITE_NAME, item: `${origin}/` },
          ...(categories[0]
            ? [
                {
                  '@type': 'ListItem',
                  position: 2,
                  name: categories[0],
                  item: `${origin}/categories/${encodeURIComponent(slugifyCategory(categories[0]))}`,
                },
                { '@type': 'ListItem', position: 3, name: book.title, item: url },
              ]
            : [{ '@type': 'ListItem', position: 2, name: book.title, item: url }]),
        ],
      },
    ],
  };
}

export function buildAuthorJsonLd(
  authorName: string,
  authorSlug: string,
  books: LibraryBookEntry[],
  authorRecord?: CmsAuthorRecord | null
): Record<string, unknown> {
  const origin = resolveClientSiteOrigin();
  const url = `${origin}/authors/${encodeURIComponent(authorSlug)}`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'ProfilePage',
        url,
        name: `${authorName} — ${SITE_NAME}`,
        inLanguage: 'ar',
        mainEntity: {
          '@type': 'Person',
          name: authorName,
          url,
          description: authorRecord?.bio || `مؤلفات وإصدارات ${authorName} في ${SITE_NAME}.`,
          image:
            authorRecord?.photoUrl && /^https:\/\//i.test(authorRecord.photoUrl) && !/token=|signature=/i.test(authorRecord.photoUrl)
              ? authorRecord.photoUrl
              : undefined,
        },
      },
      {
        '@type': 'ItemList',
        name: `مؤلفات ${authorName}`,
        numberOfItems: books.length,
        itemListElement: books.slice(0, 30).map((b, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          url: `${origin}/books/${getBookCanonicalSlug(b)}`,
          name: b.title,
        })),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: SITE_NAME, item: `${origin}/` },
          { '@type': 'ListItem', position: 2, name: authorName, item: url },
        ],
      },
    ],
  };
}

export function buildCategoryJsonLd(
  categoryName: string,
  categorySlug: string,
  books: LibraryBookEntry[]
): Record<string, unknown> {
  const origin = resolveClientSiteOrigin();
  const url = `${origin}/categories/${encodeURIComponent(categorySlug)}`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        url,
        name: `${categoryName} — ${SITE_NAME}`,
        inLanguage: 'ar',
        description: `تصفّح إصدارات تصنيف «${categoryName}» في ${SITE_NAME}.`,
        mainEntity: {
          '@type': 'ItemList',
          numberOfItems: books.length,
          itemListElement: books.slice(0, 30).map((b, idx) => ({
            '@type': 'ListItem',
            position: idx + 1,
            url: `${origin}/books/${getBookCanonicalSlug(b)}`,
            name: b.title,
          })),
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: SITE_NAME, item: `${origin}/` },
          { '@type': 'ListItem', position: 2, name: categoryName, item: url },
        ],
      },
    ],
  };
}
