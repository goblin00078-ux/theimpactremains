/**
 * Cloudflare Worker edge SEO, dynamic OpenGraph/Twitter cards, robots.txt,
 * dynamic sitemap.xml, RSS feed.xml, llms.txt, pre-JS crawlable HTML injection,
 * real HTTP 404 responses, and security/cache headers for «مكتبة الأثر».
 *
 * Security guarantee:
 * - Reads ONLY publicly permitted Firestore records (books with status
 *   'published' or 'coming-soon', plus public authors/categories metadata).
 * - Never exposes drafts, private books, paid content, PDFs, book pages,
 *   user records, or expiring signed storage URLs.
 */

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  FIREBASE_PROJECT_ID?: string;
  FIRESTORE_DATABASE_ID?: string;
  SITE_URL?: string;
}

interface PublicSeoBook {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  author: string;
  authorSlug: string;
  category: string;
  summary: string;
  edition: string;
  year: string;
  isbn: string;
  totalPages?: number;
  status: 'published' | 'coming-soon';
  isPaid: boolean;
  priceAmount: number;
  currency: string;
  updatedAtIso?: string;
  publicImageUrl?: string;
}

interface PublicSeoAuthor {
  slug: string;
  name: string;
  bio: string;
}

interface PublicCatalogSnapshot {
  books: PublicSeoBook[];
  authors: PublicSeoAuthor[];
  categories: string[];
  fetchedFromFirestore: boolean;
  expiresAtMs: number;
}

const DEFAULT_PROJECT_ID = 'uplifted-climber-r3zd3';
const DEFAULT_DB_ID = 'ai-studio-586a6bd3-c4c1-42f4-8fc3-97de37086931';
const SITE_NAME = 'مكتبة الأثر';
const SITE_TITLE = 'مكتبة الأثر — خالد بن محمد البلاهدي | إصدارات رقمية تفاعلية';
const SITE_DESCRIPTION =
  'مكتبة الأثر: مكتبة رقمية عربية تجمع إصدارات خالد بن محمد البلاهدي في تجربة قراءة تفاعلية هادئة بتقليب صفحات واقعي من اليمين إلى اليسار.';
const DEFAULT_AUTHOR_NAME = 'خالد بن محمد البلاهدي';
const DEFAULT_AUTHOR_SLUG = 'khaled-albalahdi';
const CACHE_TTL_MS = 5 * 60 * 1000;
const STATIC_FILE_EXT_RE = /\.[a-z0-9]{1,8}$/i;

const FALLBACK_BOOKS: PublicSeoBook[] = [
  {
    id: 'the-impact-remains',
    slug: 'the-impact-remains',
    title: 'يبقى الأثر',
    subtitle: 'حياتي في عالم الصحافة',
    author: DEFAULT_AUTHOR_NAME,
    authorSlug: DEFAULT_AUTHOR_SLUG,
    category: 'سيرة ومذكرات صحفية',
    summary:
      'رحلة امتدت لعقود في دروب الصحافة، بين الخبر والحقيقة وواقع الحاضر وآفاق المستقبل.',
    edition: 'الطبعة الأولى',
    year: '2026',
    isbn: '978-603-06-9645-1',
    totalPages: 90,
    status: 'published',
    isPaid: false,
    priceAmount: 0,
    currency: 'SAR',
    updatedAtIso: '2026-01-01T00:00:00.000Z',
    publicImageUrl: '/og-image.jpg',
  },
];

const FALLBACK_AUTHORS: PublicSeoAuthor[] = [
  {
    slug: DEFAULT_AUTHOR_SLUG,
    name: DEFAULT_AUTHOR_NAME,
    bio: 'كاتب وإعلامي ومؤلف إصدارات مكتبة الأثر.',
  },
];

let cachedCatalog: PublicCatalogSnapshot | null = null;

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll("'", '&#39;');
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function safeJsonLdString(data: Record<string, unknown>): string {
  return JSON.stringify(data).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');
}

function parseCategories(raw: string): string[] {
  return (raw || '')
    .split(/[،,]/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function slugifyCategory(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[،,]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'general'
  );
}

function slugifyAuthor(name: string, id?: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed === DEFAULT_AUTHOR_NAME || trimmed.includes('البلاهدي')) {
    return DEFAULT_AUTHOR_SLUG;
  }
  if (id && /^[a-z0-9][a-z0-9_-]{1,64}$/i.test(id)) {
    return id.toLowerCase();
  }
  return slugifyCategory(trimmed);
}

function decodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

function resolvePublicImage(raw: unknown, origin: string): string {
  const fallback = `${origin}/og-image.jpg`;
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  // Never expose short-lived signed storage URLs or tokenised private links
  if (/token=|signature=|x-amz-|\/object\/sign\//i.test(trimmed)) {
    return fallback;
  }
  if (trimmed.startsWith('/')) return `${origin}${trimmed}`;
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  return fallback;
}

function readFsString(fields: Record<string, Record<string, unknown>>, key: string): string {
  const v = fields[key]?.stringValue;
  return typeof v === 'string' ? v.trim() : '';
}

function readFsNumber(fields: Record<string, Record<string, unknown>>, key: string): number {
  const d = fields[key]?.doubleValue;
  if (typeof d === 'number' && Number.isFinite(d)) return d;
  const i = fields[key]?.integerValue;
  if (typeof i === 'string' || typeof i === 'number') {
    const parsed = Number(i);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function readFsBool(fields: Record<string, Record<string, unknown>>, key: string): boolean {
  return fields[key]?.booleanValue === true;
}

function readFsTimestamp(fields: Record<string, Record<string, unknown>>, key: string): string | undefined {
  const t = fields[key]?.timestampValue;
  return typeof t === 'string' && !Number.isNaN(Date.parse(t)) ? t : undefined;
}

function applySecurityHeaders(headers: Headers): void {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'SAMEORIGIN');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
}

function buildOrigin(request: Request, env: Env): string {
  const configured = (env.SITE_URL || '').trim().replace(/\/+$/, '');
  if (/^https:\/\/[^/]+$/i.test(configured)) {
    return configured;
  }
  return new URL(request.url).origin;
}

async function fetchPublicCatalog(env: Env): Promise<PublicCatalogSnapshot> {
  const now = Date.now();
  if (cachedCatalog && cachedCatalog.expiresAtMs > now) {
    return cachedCatalog;
  }

  const projectId = env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID;
  const databaseId = env.FIRESTORE_DATABASE_ID || DEFAULT_DB_ID;
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);

  try {
    // Strictly obeys firestore.rules: only 'published' and 'coming-soon' books are queried
    const queryRes = await fetch(`${baseUrl}:runQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'books' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'IN',
              value: {
                arrayValue: {
                  values: [{ stringValue: 'published' }, { stringValue: 'coming-soon' }],
                },
              },
            },
          },
          limit: 100,
        },
      }),
    });

    if (!queryRes.ok) {
      throw new Error(`books query failed: ${queryRes.status}`);
    }

    const parsedPayload = (await queryRes.json()) as unknown;
    if (!Array.isArray(parsedPayload)) {
      throw new Error('books query returned non-array payload');
    }
    const rows = parsedPayload as Array<{
      document?: { name?: string; fields?: Record<string, Record<string, unknown>> };
    }>;

    // Firestore is strictly authoritative on success: never pre-seed FALLBACK_BOOKS
    // so deleted, missing, or draft books can never be resurrected.
    const booksMap = new Map<string, PublicSeoBook>();

    for (const row of rows) {
      const doc = row.document;
      if (!doc?.name || !doc.fields) continue;
      const fields = doc.fields;
      const statusRaw = readFsString(fields, 'status');
      if (statusRaw !== 'published' && statusRaw !== 'coming-soon') continue;

      const docId = doc.name.split('/').pop() || '';
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(docId)) continue;

      const rawSlug = readFsString(fields, 'slug').toLowerCase();
      const slug = /^[a-z0-9][a-z0-9_-]{0,96}$/.test(rawSlug) ? rawSlug : docId.toLowerCase();
      const title = readFsString(fields, 'title');
      if (!title) continue;

      const author = readFsString(fields, 'author') || DEFAULT_AUTHOR_NAME;
      const category = readFsString(fields, 'category') || 'عام';
      const coverUrl = readFsString(fields, 'coverUrl') || readFsString(fields, 'coverThumbUrl');

      booksMap.set(docId, {
        id: docId,
        slug,
        title,
        subtitle: readFsString(fields, 'subtitle'),
        author,
        authorSlug: slugifyAuthor(author),
        category,
        summary: readFsString(fields, 'summary') || SITE_DESCRIPTION,
        edition: readFsString(fields, 'edition'),
        year: readFsString(fields, 'year'),
        isbn: readFsString(fields, 'isbn'),
        totalPages: readFsNumber(fields, 'totalPages') || undefined,
        status: statusRaw,
        isPaid: readFsBool(fields, 'isPaid'),
        priceAmount: readFsNumber(fields, 'priceAmount'),
        currency: readFsString(fields, 'currency') || 'SAR',
        updatedAtIso: readFsTimestamp(fields, 'updatedAt') || readFsTimestamp(fields, 'createdAt'),
        publicImageUrl: coverUrl || '/og-image.jpg',
      });
    }

    const books = Array.from(booksMap.values());
    const authorsMap = new Map<string, PublicSeoAuthor>();
    for (const a of FALLBACK_AUTHORS) {
      authorsMap.set(a.slug, a);
    }

    try {
      const authorsRes = await fetch(`${baseUrl}/authors?pageSize=50`, {
        signal: controller.signal,
      });
      if (authorsRes.ok) {
        const authorsJson = (await authorsRes.json()) as {
          documents?: Array<{ name?: string; fields?: Record<string, Record<string, unknown>> }>;
        };
        for (const doc of authorsJson.documents ?? []) {
          if (!doc.name || !doc.fields) continue;
          const id = doc.name.split('/').pop() || '';
          const name = readFsString(doc.fields, 'name');
          if (!name) continue;
          const slug = slugifyAuthor(name, id);
          authorsMap.set(slug, {
            slug,
            name,
            bio: readFsString(doc.fields, 'bio') || `مؤلفات وإصدارات ${name} في ${SITE_NAME}.`,
          });
        }
      }
    } catch {
      // Optional authors enrichment; book authors remain available
    }

    for (const b of books) {
      if (!authorsMap.has(b.authorSlug)) {
        authorsMap.set(b.authorSlug, {
          slug: b.authorSlug,
          name: b.author,
          bio: `مؤلفات وإصدارات ${b.author} في ${SITE_NAME}.`,
        });
      }
    }

    const categories = Array.from(
      new Set(
        books
          .filter((b) => b.status === 'published')
          .flatMap((b) => parseCategories(b.category))
      )
    );

    const snapshot: PublicCatalogSnapshot = {
      books,
      authors: Array.from(authorsMap.values()),
      categories,
      fetchedFromFirestore: true,
      expiresAtMs: now + CACHE_TTL_MS,
    };
    cachedCatalog = snapshot;
    return snapshot;
  } catch {
    // If a previous Firestore snapshot succeeded, retain it with a short retry TTL
    // so transient outages never resurrect deleted or draft books via FALLBACK_BOOKS.
    if (cachedCatalog?.fetchedFromFirestore) {
      const retained: PublicCatalogSnapshot = {
        ...cachedCatalog,
        expiresAtMs: now + 30 * 1000,
      };
      cachedCatalog = retained;
      return retained;
    }

    // Cold-start outage only (no prior confirmed Firestore state in this isolate).
    const coldFallback: PublicCatalogSnapshot = {
      books: FALLBACK_BOOKS,
      authors: FALLBACK_AUTHORS,
      categories: ['سيرة ومذكرات صحفية'],
      fetchedFromFirestore: false,
      expiresAtMs: now + 30 * 1000,
    };
    return coldFallback;
  } finally {
    clearTimeout(timer);
  }
}

function buildRobotsTxt(origin: string): string {
  return [
    'User-agent: *',
    'Allow: /',
    'Allow: /books/',
    'Allow: /authors/',
    'Allow: /categories/',
    'Allow: /sitemap.xml',
    'Allow: /feed.xml',
    'Allow: /llms.txt',
    'Disallow: /admin',
    'Disallow: /admin/',
    'Disallow: /api/',
    'Disallow: /oauth/',
    '',
    'User-agent: OAI-SearchBot',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /api/',
    'Disallow: /oauth/',
    '',
    'User-agent: PerplexityBot',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /api/',
    'Disallow: /oauth/',
    '',
    'User-agent: Claude-SearchBot',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /api/',
    'Disallow: /oauth/',
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n');
}

function buildSitemapXml(origin: string, catalog: PublicCatalogSnapshot): string {
  const urls: Array<{ loc: string; lastmod?: string; changefreq: string; priority: string }> = [
    { loc: `${origin}/`, changefreq: 'daily', priority: '1.0' },
  ];

  for (const b of catalog.books) {
    if (b.status !== 'published') continue;
    urls.push({
      loc: `${origin}/books/${encodeURIComponent(b.slug)}`,
      lastmod: b.updatedAtIso?.slice(0, 10),
      changefreq: 'weekly',
      priority: '0.9',
    });
  }

  for (const a of catalog.authors) {
    urls.push({
      loc: `${origin}/authors/${encodeURIComponent(a.slug)}`,
      changefreq: 'weekly',
      priority: '0.7',
    });
  }

  for (const c of catalog.categories) {
    urls.push({
      loc: `${origin}/categories/${encodeURIComponent(slugifyCategory(c))}`,
      changefreq: 'weekly',
      priority: '0.7',
    });
  }

  const body = urls
    .map(
      (u) =>
        `  <url>\n    <loc>${escapeXml(u.loc)}</loc>${
          u.lastmod ? `\n    <lastmod>${escapeXml(u.lastmod)}</lastmod>` : ''
        }\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

function buildRssFeed(origin: string, catalog: PublicCatalogSnapshot): string {
  const published = catalog.books.filter((b) => b.status === 'published');
  const items = published
    .map((b) => {
      const link = `${origin}/books/${encodeURIComponent(b.slug)}`;
      const pubDate = b.updatedAtIso
        ? new Date(b.updatedAtIso).toUTCString()
        : new Date('2026-01-01T00:00:00.000Z').toUTCString();
      const cats = parseCategories(b.category)
        .map((c) => `      <category>${escapeXml(c)}</category>`)
        .join('\n');
      return [
        '    <item>',
        `      <title>${escapeXml(b.title)}${b.subtitle ? ` — ${escapeXml(b.subtitle)}` : ''}</title>`,
        `      <link>${escapeXml(link)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
        `      <description>${escapeXml(b.summary)}</description>`,
        `      <author>${escapeXml(b.author)}</author>`,
        `      <pubDate>${escapeXml(pubDate)}</pubDate>`,
        cats,
        '    </item>',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escapeXml(SITE_NAME)} — أحدث الإصدارات</title>`,
    `    <link>${escapeXml(origin)}/</link>`,
    `    <description>${escapeXml(SITE_DESCRIPTION)}</description>`,
    '    <language>ar</language>',
    `    <atom:link href="${escapeXml(origin)}/feed.xml" rel="self" type="application/rss+xml" />`,
    items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}

function buildLlmsTxt(origin: string, catalog: PublicCatalogSnapshot): string {
  const lines: string[] = [
    `# ${SITE_NAME}`,
    '',
    `> ${SITE_DESCRIPTION}`,
    '',
    '## الإصدارات العامة المتاحة',
  ];

  for (const b of catalog.books.filter((x) => x.status === 'published')) {
    const link = `${origin}/books/${encodeURIComponent(b.slug)}`;
    lines.push(
      `- [${b.title}${b.subtitle ? `: ${b.subtitle}` : ''}](${link}): ${b.summary} — تأليف ${b.author}${
        b.isbn ? ` (ISBN: ${b.isbn})` : ''
      }.`
    );
  }

  lines.push('', '## المؤلفون');
  for (const a of catalog.authors) {
    lines.push(`- [${a.name}](${origin}/authors/${encodeURIComponent(a.slug)}): ${a.bio}`);
  }

  if (catalog.categories.length > 0) {
    lines.push('', '## التصنيفات');
    for (const c of catalog.categories) {
      lines.push(`- [${c}](${origin}/categories/${encodeURIComponent(slugifyCategory(c))})`);
    }
  }

  lines.push(
    '',
    '## خرائط الفهرسة',
    `- [خريطة الموقع XML](${origin}/sitemap.xml)`,
    `- [خلاصة RSS](${origin}/feed.xml)`,
    '',
    '## الخصوصية والحدود',
    '- تقتصر هذه القائمة على البيانات الوصفية العامة المنشورة فقط.',
    '- المسودات والكتب المدفوعة غير المصرح بها وملفات PDF الخاصة ولوحة الإدارة (`/admin`) محمية وغير متاحة للفهرسة.',
    ''
  );
  return lines.join('\n');
}

function injectHeadAndRoot(
  baseHtml: string,
  opts: {
    title: string;
    description: string;
    canonicalUrl: string;
    robots: string;
    ogType: string;
    imageUrl: string;
    imageAlt: string;
    jsonLd: Record<string, unknown>;
    preJsHtml: string;
  }
): string {
  const safeTitle = escapeHtmlAttr(opts.title);
  const safeDesc = escapeHtmlAttr(opts.description);
  const safeCanonical = escapeHtmlAttr(opts.canonicalUrl);
  const safeImage = escapeHtmlAttr(opts.imageUrl);
  const safeImageAlt = escapeHtmlAttr(opts.imageAlt);
  const safeRobots = escapeHtmlAttr(opts.robots);
  const safeOgType = escapeHtmlAttr(opts.ogType);
  const jsonLdScript = `<script id="athar-jsonld" type="application/ld+json">${safeJsonLdString(
    opts.jsonLd
  )}</script>`;

  let html = baseHtml
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
    .replace(
      /<meta name="description" content="[^"]*"\s*\/?>/i,
      `<meta name="description" content="${safeDesc}" />`
    )
    .replace(
      /<meta name="robots" content="[^"]*"\s*\/?>/i,
      `<meta name="robots" content="${safeRobots}" />`
    )
    .replace(
      /<link rel="canonical" href="[^"]*"\s*\/?>/i,
      `<link rel="canonical" href="${safeCanonical}" />`
    )
    .replace(
      /<meta property="og:type" content="[^"]*"\s*\/?>/i,
      `<meta property="og:type" content="${safeOgType}" />`
    )
    .replace(
      /<meta property="og:title" content="[^"]*"\s*\/?>/i,
      `<meta property="og:title" content="${safeTitle}" />`
    )
    .replace(
      /<meta property="og:description" content="[^"]*"\s*\/?>/i,
      `<meta property="og:description" content="${safeDesc}" />`
    )
    .replace(
      /<meta property="og:url" content="[^"]*"\s*\/?>/i,
      `<meta property="og:url" content="${safeCanonical}" />`
    )
    .replace(
      /<meta property="og:image" content="[^"]*"\s*\/?>/i,
      `<meta property="og:image" content="${safeImage}" />`
    )
    .replace(
      /<meta property="og:image:secure_url" content="[^"]*"\s*\/?>/i,
      `<meta property="og:image:secure_url" content="${safeImage}" />`
    )
    .replace(
      /<meta property="og:image:alt" content="[^"]*"\s*\/?>/i,
      `<meta property="og:image:alt" content="${safeImageAlt}" />`
    )
    .replace(
      /<meta name="twitter:url" content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:url" content="${safeCanonical}" />`
    )
    .replace(
      /<meta name="twitter:title" content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:title" content="${safeTitle}" />`
    )
    .replace(
      /<meta name="twitter:description" content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:description" content="${safeDesc}" />`
    )
    .replace(
      /<meta name="twitter:image" content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:image" content="${safeImage}" />`
    )
    .replace(
      /<meta name="twitter:image:alt" content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:image:alt" content="${safeImageAlt}" />`
    )
    .replace(
      /<script id="athar-jsonld" type="application\/ld\+json">[\s\S]*?<\/script>/i,
      jsonLdScript
    )
    .replace(
      /<!--athar-root-start-->[\s\S]*?<!--athar-root-end-->/i,
      `<!--athar-root-start--><div id="root">${opts.preJsHtml}</div><!--athar-root-end-->`
    );

  if (!html.includes('name="robots"')) {
    html = html.replace('</head>', `  <meta name="robots" content="${safeRobots}" />\n  </head>`);
  }
  return html;
}

function renderPreJsShell(heading: string, bodyHtml: string): string {
  return `<div dir="rtl" style="max-width:900px;margin:0 auto;padding:2rem 1.25rem;font-family:system-ui,-apple-system,sans-serif;color:#171614;line-height:1.75;"><header><h1>${escapeHtmlAttr(
    heading
  )}</h1></header><main>${bodyHtml}</main></div>`;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = buildOrigin(request, env);
    const pathname = url.pathname;
    const cleanPath = pathname.replace(/\/+$/, '') || '/';
    const isNavigationMethod = request.method === 'GET' || request.method === 'HEAD';

    // Dynamic SEO endpoints
    if (isNavigationMethod && cleanPath === '/robots.txt') {
      const headers = new Headers({
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      });
      applySecurityHeaders(headers);
      return new Response(request.method === 'HEAD' ? null : buildRobotsTxt(origin), {
        status: 200,
        headers,
      });
    }

    if (isNavigationMethod && cleanPath === '/sitemap.xml') {
      const catalog = await fetchPublicCatalog(env);
      const headers = new Headers({
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      });
      applySecurityHeaders(headers);
      return new Response(request.method === 'HEAD' ? null : buildSitemapXml(origin, catalog), {
        status: 200,
        headers,
      });
    }

    if (isNavigationMethod && cleanPath === '/feed.xml') {
      const catalog = await fetchPublicCatalog(env);
      const headers = new Headers({
        'Content-Type': 'application/rss+xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      });
      applySecurityHeaders(headers);
      return new Response(request.method === 'HEAD' ? null : buildRssFeed(origin, catalog), {
        status: 200,
        headers,
      });
    }

    if (isNavigationMethod && cleanPath === '/llms.txt') {
      const catalog = await fetchPublicCatalog(env);
      const headers = new Headers({
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      });
      applySecurityHeaders(headers);
      return new Response(request.method === 'HEAD' ? null : buildLlmsTxt(origin, catalog), {
        status: 200,
        headers,
      });
    }

    const isAdminPath =
      cleanPath === '/admin' || cleanPath.startsWith('/admin/');

    // Fast immutable static assets
    if (
      pathname.startsWith('/book-pages/') ||
      pathname.startsWith('/book-thumbs/') ||
      pathname.startsWith('/assets/')
    ) {
      const assetRes = await env.ASSETS.fetch(request);
      const headers = new Headers(assetRes.headers);
      applySecurityHeaders(headers);
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      return new Response(assetRes.body, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers,
      });
    }

    // Serve real static files directly
    if (STATIC_FILE_EXT_RE.test(cleanPath) && cleanPath !== '/index.html') {
      const assetRes = await env.ASSETS.fetch(request);
      const headers = new Headers(assetRes.headers);
      applySecurityHeaders(headers);
      if (isAdminPath) headers.set('X-Robots-Tag', 'noindex, nofollow');
      return new Response(assetRes.body, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers,
      });
    }

    // Fetch SPA HTML shell for navigation routes
    const indexReq = new Request(new URL('/index.html', url.origin).toString(), {
      method: 'GET',
      headers: request.headers,
    });
    const indexRes = await env.ASSETS.fetch(indexReq);
    if (!indexRes.ok) {
      return env.ASSETS.fetch(request);
    }

    const baseHtml = await indexRes.text();
    const headers = new Headers(indexRes.headers);
    applySecurityHeaders(headers);
    headers.set('Content-Type', 'text/html; charset=utf-8');
    headers.set('Cache-Control', 'public, max-age=0, must-revalidate');

    if (isAdminPath) {
      headers.set('X-Robots-Tag', 'noindex, nofollow');
      const html = injectHeadAndRoot(baseHtml, {
        title: `لوحة الإدارة — ${SITE_NAME}`,
        description: 'منطقة إدارة خاصة غير مخصصة للفهرسة.',
        canonicalUrl: `${origin}/admin`,
        robots: 'noindex, nofollow',
        ogType: 'website',
        imageUrl: `${origin}/og-image.jpg`,
        imageAlt: SITE_NAME,
        jsonLd: { '@context': 'https://schema.org', '@type': 'WebPage', name: 'Admin' },
        preJsHtml: renderPreJsShell('لوحة الإدارة', '<p>يرجى تسجيل الدخول للمتابعة.</p>'),
      });
      return new Response(request.method === 'HEAD' ? null : html, {
        status: 200,
        headers,
      });
    }

    const catalog = await fetchPublicCatalog(env);

    // Match route: legacy ?book=, /books/:slug, /authors/:slug, /categories/:slug, /, or 404
    const queryBook = (url.searchParams.get('book') || '').trim();
    const bookPathMatch = cleanPath.match(/^\/books\/([^/]+)$/);
    const authorPathMatch = cleanPath.match(/^\/authors\/([^/]+)$/);
    const categoryPathMatch = cleanPath.match(/^\/categories\/([^/]+)$/);

    if (bookPathMatch || (cleanPath === '/' && queryBook)) {
      const requestedKey = decodeSegment(bookPathMatch ? bookPathMatch[1] : queryBook).toLowerCase();
      const book = catalog.books.find(
        (b) => b.slug.toLowerCase() === requestedKey || b.id.toLowerCase() === requestedKey
      );

      if (!book) {
        if (catalog.fetchedFromFirestore || bookPathMatch) {
          headers.set('X-Robots-Tag', 'noindex, nofollow');
          const html = injectHeadAndRoot(baseHtml, {
            title: `الكتاب غير موجود (404) — ${SITE_NAME}`,
            description: 'الإصدار المطلوب غير متوفر في مكتبة الأثر.',
            canonicalUrl: `${origin}${cleanPath}`,
            robots: 'noindex, nofollow',
            ogType: 'website',
            imageUrl: `${origin}/og-image.jpg`,
            imageAlt: SITE_NAME,
            jsonLd: { '@context': 'https://schema.org', '@type': 'WebPage', name: '404' },
            preJsHtml: renderPreJsShell(
              'الصفحة غير موجودة (404)',
              `<p>الإصدار المطلوب غير متاح. <a href="/">العودة إلى ${escapeHtmlAttr(SITE_NAME)}</a></p>`
            ),
          });
          return new Response(request.method === 'HEAD' ? null : html, {
            status: 404,
            statusText: 'Not Found',
            headers,
          });
        }
      } else {
        const canonicalUrl = `${origin}/books/${encodeURIComponent(book.slug)}`;
        const title = `${book.title}${book.subtitle ? ` — ${book.subtitle}` : ''} | ${book.author} — ${SITE_NAME}`;
        const description = book.summary || SITE_DESCRIPTION;
        const imageUrl = resolvePublicImage(book.publicImageUrl, origin);
        const cats = parseCategories(book.category);
        const jsonLd: Record<string, unknown> = {
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'Book',
              '@id': `${canonicalUrl}#book`,
              name: book.title,
              alternateName: book.subtitle || undefined,
              url: canonicalUrl,
              image: imageUrl,
              inLanguage: 'ar',
              description,
              isbn: book.isbn || undefined,
              bookEdition: book.edition || undefined,
              numberOfPages: book.totalPages || undefined,
              genre: cats.length > 0 ? cats : undefined,
              author: {
                '@type': 'Person',
                name: book.author,
                url: `${origin}/authors/${encodeURIComponent(book.authorSlug)}`,
              },
              publisher: { '@type': 'Organization', name: SITE_NAME, url: `${origin}/` },
              ...(book.status === 'published'
                ? {
                    offers: {
                      '@type': 'Offer',
                      url: canonicalUrl,
                      priceCurrency: book.currency,
                      price: book.isPaid ? book.priceAmount : 0,
                      availability: 'https://schema.org/InStock',
                    },
                  }
                : {}),
            },
            {
              '@type': 'BreadcrumbList',
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: SITE_NAME, item: `${origin}/` },
                { '@type': 'ListItem', position: 2, name: book.title, item: canonicalUrl },
              ],
            },
          ],
        };

        const catLinks = cats
          .map(
            (c) =>
              `<a href="/categories/${encodeURIComponent(slugifyCategory(c))}">${escapeHtmlAttr(c)}</a>`
          )
          .join(' · ');

        const preJsHtml = renderPreJsShell(
          book.title,
          `<article><p>${escapeHtmlAttr(description)}</p><p>المؤلف: <a href="/authors/${encodeURIComponent(
            book.authorSlug
          )}">${escapeHtmlAttr(book.author)}</a>${
            book.isbn ? ` · ISBN: ${escapeHtmlAttr(book.isbn)}` : ''
          }${catLinks ? ` · التصنيف: ${catLinks}` : ''}</p><p><a href="/">العودة إلى ${escapeHtmlAttr(
            SITE_NAME
          )}</a></p></article>`
        );

        const html = injectHeadAndRoot(baseHtml, {
          title,
          description,
          canonicalUrl,
          robots:
            book.status === 'published'
              ? 'index, follow, max-image-preview:large, max-snippet:-1'
              : 'noindex, follow',
          ogType: 'book',
          imageUrl,
          imageAlt: `غلاف كتاب ${book.title} — ${book.author}`,
          jsonLd,
          preJsHtml,
        });
        return new Response(request.method === 'HEAD' ? null : html, {
          status: 200,
          headers,
        });
      }
    }

    if (authorPathMatch) {
      const slug = decodeSegment(authorPathMatch[1]);
      const author = catalog.authors.find((a) => a.slug === slug);
      if (!author) {
        headers.set('X-Robots-Tag', 'noindex, nofollow');
        const html = injectHeadAndRoot(baseHtml, {
          title: `المؤلف غير موجود (404) — ${SITE_NAME}`,
          description: 'صفحة المؤلف المطلوبة غير متوفرة.',
          canonicalUrl: `${origin}${cleanPath}`,
          robots: 'noindex, nofollow',
          ogType: 'website',
          imageUrl: `${origin}/og-image.jpg`,
          imageAlt: SITE_NAME,
          jsonLd: { '@context': 'https://schema.org', '@type': 'WebPage', name: '404' },
          preJsHtml: renderPreJsShell(
            'المؤلف غير موجود (404)',
            `<p><a href="/">العودة إلى ${escapeHtmlAttr(SITE_NAME)}</a></p>`
          ),
        });
        return new Response(request.method === 'HEAD' ? null : html, {
          status: 404,
          statusText: 'Not Found',
          headers,
        });
      }

      const authorBooks = catalog.books.filter((b) => b.authorSlug === author.slug);
      const canonicalUrl = `${origin}/authors/${encodeURIComponent(author.slug)}`;
      const title = `${author.name} — المؤلفات والإصدارات | ${SITE_NAME}`;
      const description = author.bio || `جميع مؤلفات وإصدارات ${author.name} في ${SITE_NAME}.`;
      const booksHtml = authorBooks
        .map(
          (b) =>
            `<li><a href="/books/${encodeURIComponent(b.slug)}">${escapeHtmlAttr(
              b.title
            )}</a> — ${escapeHtmlAttr(b.summary)}</li>`
        )
        .join('');
      const jsonLd: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'ProfilePage',
            url: canonicalUrl,
            name: title,
            inLanguage: 'ar',
            mainEntity: { '@type': 'Person', name: author.name, url: canonicalUrl, description },
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: SITE_NAME, item: `${origin}/` },
              { '@type': 'ListItem', position: 2, name: author.name, item: canonicalUrl },
            ],
          },
        ],
      };

      const html = injectHeadAndRoot(baseHtml, {
        title,
        description,
        canonicalUrl,
        robots: 'index, follow, max-image-preview:large, max-snippet:-1',
        ogType: 'profile',
        imageUrl: `${origin}/og-image.jpg`,
        imageAlt: author.name,
        jsonLd,
        preJsHtml: renderPreJsShell(
          author.name,
          `<p>${escapeHtmlAttr(description)}</p><ul>${booksHtml}</ul><p><a href="/">العودة إلى ${escapeHtmlAttr(
            SITE_NAME
          )}</a></p>`
        ),
      });
      return new Response(request.method === 'HEAD' ? null : html, {
        status: 200,
        headers,
      });
    }

    if (categoryPathMatch) {
      const slug = decodeSegment(categoryPathMatch[1]);
      const category = catalog.categories.find((c) => slugifyCategory(c) === slug || c === slug);
      if (!category) {
        headers.set('X-Robots-Tag', 'noindex, nofollow');
        const html = injectHeadAndRoot(baseHtml, {
          title: `التصنيف غير موجود (404) — ${SITE_NAME}`,
          description: 'صفحة التصنيف المطلوبة غير متوفرة.',
          canonicalUrl: `${origin}${cleanPath}`,
          robots: 'noindex, nofollow',
          ogType: 'website',
          imageUrl: `${origin}/og-image.jpg`,
          imageAlt: SITE_NAME,
          jsonLd: { '@context': 'https://schema.org', '@type': 'WebPage', name: '404' },
          preJsHtml: renderPreJsShell(
            'التصنيف غير موجود (404)',
            `<p><a href="/">العودة إلى ${escapeHtmlAttr(SITE_NAME)}</a></p>`
          ),
        });
        return new Response(request.method === 'HEAD' ? null : html, {
          status: 404,
          statusText: 'Not Found',
          headers,
        });
      }

      const catBooks = catalog.books.filter(
        (b) => b.status === 'published' && parseCategories(b.category).includes(category)
      );
      const canonicalUrl = `${origin}/categories/${encodeURIComponent(slugifyCategory(category))}`;
      const title = `${category} — تصنيفات ${SITE_NAME}`;
      const description = `تصفّح إصدارات تصنيف «${category}» (${catBooks.length} إصدار) في ${SITE_NAME}.`;
      const booksHtml = catBooks
        .map(
          (b) =>
            `<li><a href="/books/${encodeURIComponent(b.slug)}">${escapeHtmlAttr(
              b.title
            )}</a> — ${escapeHtmlAttr(b.author)}</li>`
        )
        .join('');
      const jsonLd: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'CollectionPage',
            url: canonicalUrl,
            name: title,
            inLanguage: 'ar',
            description,
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: SITE_NAME, item: `${origin}/` },
              { '@type': 'ListItem', position: 2, name: category, item: canonicalUrl },
            ],
          },
        ],
      };

      const html = injectHeadAndRoot(baseHtml, {
        title,
        description,
        canonicalUrl,
        robots: 'index, follow, max-image-preview:large, max-snippet:-1',
        ogType: 'website',
        imageUrl: `${origin}/og-image.jpg`,
        imageAlt: category,
        jsonLd,
        preJsHtml: renderPreJsShell(
          category,
          `<p>${escapeHtmlAttr(description)}</p><ul>${booksHtml}</ul><p><a href="/">العودة إلى ${escapeHtmlAttr(
            SITE_NAME
          )}</a></p>`
        ),
      });
      return new Response(request.method === 'HEAD' ? null : html, {
        status: 200,
        headers,
      });
    }

    // Homepage (/)
    if (cleanPath === '/' || cleanPath === '/index.html') {
      const published = catalog.books.filter((b) => b.status === 'published');
      const booksListHtml = published
        .slice(0, 20)
        .map(
          (b) =>
            `<li><a href="/books/${encodeURIComponent(b.slug)}">${escapeHtmlAttr(
              b.title
            )}</a> — ${escapeHtmlAttr(b.author)} (${escapeHtmlAttr(b.category)})</li>`
        )
        .join('');
      const catsListHtml = catalog.categories
        .slice(0, 20)
        .map(
          (c) =>
            `<a href="/categories/${encodeURIComponent(slugifyCategory(c))}">${escapeHtmlAttr(c)}</a>`
        )
        .join(' · ');

      const jsonLd: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'WebSite',
            '@id': `${origin}/#website`,
            name: SITE_NAME,
            url: `${origin}/`,
            inLanguage: 'ar',
            description: SITE_DESCRIPTION,
          },
          {
            '@type': 'Organization',
            '@id': `${origin}/#organization`,
            name: SITE_NAME,
            url: `${origin}/`,
            logo: `${origin}/apple-touch-icon.png`,
          },
          {
            '@type': 'CollectionPage',
            url: `${origin}/`,
            name: SITE_NAME,
            inLanguage: 'ar',
            description: SITE_DESCRIPTION,
            mainEntity: {
              '@type': 'ItemList',
              numberOfItems: published.length,
              itemListElement: published.slice(0, 20).map((b, i) => ({
                '@type': 'ListItem',
                position: i + 1,
                url: `${origin}/books/${encodeURIComponent(b.slug)}`,
                name: b.title,
              })),
            },
          },
        ],
      };

      const html = injectHeadAndRoot(baseHtml, {
        title: SITE_TITLE,
        description: SITE_DESCRIPTION,
        canonicalUrl: `${origin}/`,
        robots: 'index, follow, max-image-preview:large, max-snippet:-1',
        ogType: 'website',
        imageUrl: `${origin}/og-image.jpg`,
        imageAlt: SITE_TITLE,
        jsonLd,
        preJsHtml: renderPreJsShell(
          SITE_NAME,
          `<p>${escapeHtmlAttr(SITE_DESCRIPTION)}</p><h2>الإصدارات المتاحة</h2><ul>${booksListHtml}</ul>${
            catsListHtml ? `<nav aria-label="التصنيفات">${catsListHtml}</nav>` : ''
          }<p><a href="/authors/${DEFAULT_AUTHOR_SLUG}">صفحة المؤلف: ${escapeHtmlAttr(
            DEFAULT_AUTHOR_NAME
          )}</a> · <a href="/sitemap.xml">خريطة الموقع</a> · <a href="/feed.xml">RSS</a></p>`
        ),
      });
      return new Response(request.method === 'HEAD' ? null : html, {
        status: 200,
        headers,
      });
    }

    // Any unknown route -> real HTTP 404 (fixes Soft 404!)
    headers.set('X-Robots-Tag', 'noindex, nofollow');
    const html = injectHeadAndRoot(baseHtml, {
      title: `الصفحة غير موجودة (404) — ${SITE_NAME}`,
      description: 'الصفحة المطلوبة غير موجودة في مكتبة الأثر.',
      canonicalUrl: `${origin}${cleanPath}`,
      robots: 'noindex, nofollow',
      ogType: 'website',
      imageUrl: `${origin}/og-image.jpg`,
      imageAlt: SITE_NAME,
      jsonLd: { '@context': 'https://schema.org', '@type': 'WebPage', name: '404' },
      preJsHtml: renderPreJsShell(
        'الصفحة غير موجودة (404)',
        `<p>الرابط المطلوب غير متوفر. <a href="/">العودة إلى ${escapeHtmlAttr(SITE_NAME)}</a></p>`
      ),
    });
    return new Response(request.method === 'HEAD' ? null : html, {
      status: 404,
      statusText: 'Not Found',
      headers,
    });
  },
};
