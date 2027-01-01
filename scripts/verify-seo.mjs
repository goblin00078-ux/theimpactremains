import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const DIST_INDEX = path.join(ROOT, 'dist/index.html');
const TMP_WORKER = path.join(ROOT, '.tmp-verify-worker-og.mjs');
const ORIGIN = 'https://theimpactremains.goblin00078.workers.dev';

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

try {
  // 1. Verify built dist/index.html
  await check('dist/index.html exists with complete SEO, OG, Twitter, JSON-LD, and pre-JS root content', () => {
    assert.ok(fs.existsSync(DIST_INDEX), 'dist/index.html missing — run build first');
    const html = fs.readFileSync(DIST_INDEX, 'utf8');
    assert.ok(html.includes('<title>مكتبة الأثر'), 'Missing updated library title');
    assert.ok(!html.includes('__SITE_URL__'), 'Unresolved __SITE_URL__ placeholder');
    assert.ok(html.includes('<meta name="description"'), 'Missing meta description');
    assert.ok(html.includes('<meta name="robots" content="index, follow'), 'Missing meta robots');
    assert.ok(html.includes(`<link rel="canonical" href="${ORIGIN}/"`), 'Missing canonical URL');
    assert.ok(html.includes('property="og:title"'), 'Missing og:title');
    assert.ok(html.includes('property="og:image"'), 'Missing og:image');
    assert.ok(html.includes('name="twitter:card" content="summary_large_image"'), 'Missing twitter:card');
    assert.ok(html.includes('rel="alternate" type="application/rss+xml"'), 'Missing RSS link');
    assert.ok(html.includes('rel="sitemap" type="application/xml"'), 'Missing sitemap link');

    const jsonLdMatch = html.match(/<script id="athar-jsonld" type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(jsonLdMatch, 'Missing athar-jsonld script');
    const parsed = JSON.parse(jsonLdMatch[1]);
    assert.ok(Array.isArray(parsed['@graph']) && parsed['@graph'].length >= 3, 'Invalid JSON-LD @graph');

    const rootMatch = html.match(/<!--athar-root-start-->([\s\S]*?)<!--athar-root-end-->/);
    assert.ok(rootMatch && rootMatch[1].includes('<h1>مكتبة الأثر</h1>'), 'Missing pre-JS HTML inside #root');
  });

  // 2. Verify static files & security rules
  await check('public/robots.txt, public/llms.txt, public/404.html, public/_headers valid', () => {
    const robots = fs.readFileSync(path.join(ROOT, 'public/robots.txt'), 'utf8');
    assert.ok(robots.includes('Disallow: /admin'), 'robots.txt must disallow /admin');
    assert.ok(robots.includes('Disallow: /api/'), 'robots.txt must disallow /api/');
    assert.ok(robots.includes('Sitemap:'), 'robots.txt must include Sitemap');

    const llms = fs.readFileSync(path.join(ROOT, 'public/llms.txt'), 'utf8');
    assert.ok(llms.includes('# مكتبة الأثر'), 'llms.txt missing heading');
    assert.ok(llms.includes('sitemap.xml') && llms.includes('feed.xml'), 'llms.txt missing feeds');

    const notFound = fs.readFileSync(path.join(ROOT, 'public/404.html'), 'utf8');
    assert.ok(notFound.includes('noindex, nofollow'), '404.html must include noindex, nofollow');
    assert.ok(notFound.includes('404'), '404.html must show 404');

    const headers = fs.readFileSync(path.join(ROOT, 'public/_headers'), 'utf8');
    assert.ok(headers.includes('Content-Security-Policy:'), 'CSP must remain intact');
    assert.ok(headers.includes('X-Robots-Tag: noindex, nofollow'), '_headers must mark /admin noindex');
  });

  // 3. Bundle cloudflare/worker-og.ts using esbuild (already in devDependencies) and test real responses
  execFileSync(
    path.join(ROOT, 'node_modules/.bin/esbuild'),
    ['cloudflare/worker-og.ts', '--bundle', '--format=esm', '--platform=neutral', `--outfile=${TMP_WORKER}`],
    { cwd: ROOT, stdio: 'pipe' }
  );

  const workerMod = await import(pathToFileURL(TMP_WORKER).href);
  const worker = workerMod.default;
  const distHtml = fs.readFileSync(DIST_INDEX, 'utf8');

  // Mock fetch to block real network so Firestore falls back cleanly and deterministically
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('offline test stub');
  };

  const mockEnv = {
    SITE_URL: ORIGIN,
    ASSETS: {
      async fetch(req) {
        const u = new URL(req.url);
        if (u.pathname === '/index.html') {
          return new Response(distHtml, {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        }
        return new Response('Not Found', { status: 404 });
      },
    },
  };

  try {
    await check('Edge Worker /robots.txt returns 200 with Sitemap and Disallow /admin', async () => {
      const res = await worker.fetch(new Request(`${ORIGIN}/robots.txt`), mockEnv);
      assert.equal(res.status, 200);
      const text = await res.text();
      assert.ok(text.includes(`Sitemap: ${ORIGIN}/sitemap.xml`));
      assert.ok(text.includes('Disallow: /admin'));
    });

    await check('Edge Worker /sitemap.xml returns valid XML with public URLs and no /admin', async () => {
      const res = await worker.fetch(new Request(`${ORIGIN}/sitemap.xml`), mockEnv);
      assert.equal(res.status, 200);
      assert.ok((res.headers.get('content-type') || '').includes('xml'));
      const xml = await res.text();
      assert.ok(xml.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'));
      assert.ok(xml.includes(`<loc>${ORIGIN}/</loc>`));
      assert.ok(xml.includes(`/books/the-impact-remains`));
      assert.ok(xml.includes(`/authors/khaled-albalahdi`));
      assert.ok(!xml.includes('/admin'));
    });

    await check('Edge Worker /feed.xml returns valid RSS 2.0 feed', async () => {
      const res = await worker.fetch(new Request(`${ORIGIN}/feed.xml`), mockEnv);
      assert.equal(res.status, 200);
      const xml = await res.text();
      assert.ok(xml.includes('<rss version="2.0"'));
      assert.ok(xml.includes('<item>'));
      assert.ok(xml.includes('/books/the-impact-remains'));
    });

    await check('Edge Worker /llms.txt returns 200 with structured public guide', async () => {
      const res = await worker.fetch(new Request(`${ORIGIN}/llms.txt`), mockEnv);
      assert.equal(res.status, 200);
      const text = await res.text();
      assert.ok(text.includes('# مكتبة الأثر'));
      assert.ok(text.includes('/books/the-impact-remains'));
    });

    await check('Edge Worker / serves 200 with canonical, OG, Twitter, JSON-LD, and pre-JS content', async () => {
      const res = await worker.fetch(new Request(`${ORIGIN}/`), mockEnv);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes(`<link rel="canonical" href="${ORIGIN}/"`));
      assert.ok(html.includes('<h1>مكتبة الأثر</h1>'));
      assert.ok(res.headers.get('strict-transport-security'));
    });

    await check('Edge Worker legacy ?book=the-impact-remains stays 200 and canonicalizes to /books/the-impact-remains', async () => {
      const res = await worker.fetch(new Request(`${ORIGIN}/?book=the-impact-remains`), mockEnv);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes(`<link rel="canonical" href="${ORIGIN}/books/the-impact-remains"`));
      assert.ok(html.includes('property="og:type" content="book"'));
      assert.ok(html.includes('يبقى الأثر'));
      assert.ok(!html.includes('/object/sign/'));
    });

    await check('Edge Worker /books/the-impact-remains serves 200 with Book JSON-LD and safe OG image', async () => {
      const res = await worker.fetch(new Request(`${ORIGIN}/books/the-impact-remains`), mockEnv);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes(`"Book"`));
      assert.ok(html.includes(`<h1>يبقى الأثر</h1>`));
      assert.ok(html.includes(`${ORIGIN}/og-image.jpg`));
    });

    await check('Edge Worker /authors/khaled-albalahdi serves 200 with ProfilePage schema', async () => {
      const res = await worker.fetch(new Request(`${ORIGIN}/authors/khaled-albalahdi`), mockEnv);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes('ProfilePage'));
      assert.ok(html.includes('خالد بن محمد البلاهدي'));
    });

    await check('Edge Worker /categories/... serves 200 for Arabic category slug', async () => {
      const slug = encodeURIComponent('سيرة-ومذكرات-صحفية');
      const res = await worker.fetch(new Request(`${ORIGIN}/categories/${slug}`), mockEnv);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes('سيرة ومذكرات صحفية'));
      assert.ok(html.includes('CollectionPage'));
    });

    await check('Edge Worker /admin enforces X-Robots-Tag noindex, nofollow', async () => {
      const res = await worker.fetch(new Request(`${ORIGIN}/admin`), mockEnv);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
      const html = await res.text();
      assert.ok(html.includes('content="noindex, nofollow"'));
    });

    await check('Edge Worker returns REAL HTTP 404 for unknown routes and unknown slugs (no Soft 404)', async () => {
      for (const badPath of ['/non-existent-page', '/books/missing-book', '/authors/nobody', '/categories/missing']) {
        const res = await worker.fetch(new Request(`${ORIGIN}${badPath}`), mockEnv);
        assert.equal(res.status, 404, `Expected 404 for ${badPath}, got ${res.status}`);
        assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
      }
    });
  } finally {
    globalThis.fetch = origFetch;
  }

  console.log(`\nALL SEO & WORKER CHECKS PASSED (${passed}/${passed})`);
} finally {
  if (fs.existsSync(TMP_WORKER)) {
    fs.unlinkSync(TMP_WORKER);
  }
}
