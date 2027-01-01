/**
 * Cloudflare Worker entry template for Dynamic OpenGraph cards per book (?book=<id>),
 * security response headers, and immutable cache headers for static book assets.
 *
 * Wire into wrangler.toml as your Worker entry once deployed alongside built `dist/`.
 */

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

interface OgEntry {
  title: string;
  description: string;
  imagePath: string;
}

const BOOK_OG_CATALOG: Record<string, OgEntry> = {
  'the-impact-remains': {
    title: 'يبقى الأثر — خالد بن محمد البلاهدي',
    description:
      'رحلة امتدت لعقود في دروب الصحافة، بين الخبر والحقيقة وواقع الحاضر وآفاق المستقبل.',
    imagePath: '/og-image.jpg',
  },
};

const DEFAULT_OG: OgEntry = {
  title: 'مكتبة الأثر — خالد بن محمد البلاهدي',
  description: 'مكتبة رقمية تجمع إصدارات خالد بن محمد البلاهدي في تجربة قراءة تفاعلية هادئة.',
  imagePath: '/og-image.jpg',
};

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function applySecurityHeaders(headers: Headers): void {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'SAMEORIGIN');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
}

const STATIC_FILE_EXT_RE = /\.[a-z0-9]{1,8}$/i;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    let assetRes = await env.ASSETS.fetch(request);
    let servedSpaFallback = false;

    const isNavigationMethod = request.method === 'GET' || request.method === 'HEAD';
    const isAdminPath =
      url.pathname === '/admin' ||
      url.pathname === '/admin/' ||
      url.pathname.startsWith('/admin/');
    const looksLikeRoute = !STATIC_FILE_EXT_RE.test(url.pathname);
    const acceptsHtml = (request.headers.get('accept') || '').includes('text/html');

    if (
      isNavigationMethod &&
      looksLikeRoute &&
      (assetRes.status === 404 || (isAdminPath && !assetRes.ok)) &&
      (acceptsHtml || isAdminPath)
    ) {
      const indexReq = new Request(new URL('/index.html', url.origin).toString(), {
        method: request.method,
        headers: request.headers,
      });
      assetRes = await env.ASSETS.fetch(indexReq);
      servedSpaFallback = true;
    }

    const headers = new Headers(assetRes.headers);
    applySecurityHeaders(headers);

    if (isAdminPath) {
      headers.set('X-Robots-Tag', 'noindex, nofollow');
    }

    if (
      url.pathname.startsWith('/book-pages/') ||
      url.pathname.startsWith('/book-thumbs/') ||
      url.pathname.startsWith('/assets/')
    ) {
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      return new Response(assetRes.body, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers,
      });
    }

    const contentType = headers.get('content-type') || '';
    if (!contentType.includes('text/html')) {
      return new Response(assetRes.body, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers,
      });
    }

    const bookId = (url.searchParams.get('book') || '').trim();
    const og = BOOK_OG_CATALOG[bookId] ?? DEFAULT_OG;
    const absImage = `${url.origin}${og.imagePath}`;
    const safeTitle = escapeHtmlAttr(og.title);
    const safeDesc = escapeHtmlAttr(og.description);
    const safeUrl = escapeHtmlAttr(url.toString());

    const safeAbsImage = escapeHtmlAttr(absImage);
    const html = (await assetRes.text())
      .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
      .replace(
        /<meta name="description" content="[^"]*"\s*\/?>/i,
        `<meta name="description" content="${safeDesc}" />`
      )
      .replace(
        /<link rel="canonical" href="[^"]*"\s*\/?>/i,
        `<link rel="canonical" href="${safeUrl}" />`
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
        `<meta property="og:url" content="${safeUrl}" />`
      )
      .replace(
        /<meta property="og:image" content="[^"]*"\s*\/?>/i,
        `<meta property="og:image" content="${safeAbsImage}" />`
      )
      .replace(
        /<meta property="og:image:secure_url" content="[^"]*"\s*\/?>/i,
        `<meta property="og:image:secure_url" content="${safeAbsImage}" />`
      )
      .replace(
        /<meta name="twitter:url" content="[^"]*"\s*\/?>/i,
        `<meta name="twitter:url" content="${safeUrl}" />`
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
        `<meta name="twitter:image" content="${safeAbsImage}" />`
      );

    headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
    return new Response(html, {
      status: servedSpaFallback ? 200 : assetRes.status,
      statusText: servedSpaFallback ? 'OK' : assetRes.statusText,
      headers,
    });
  },
};
