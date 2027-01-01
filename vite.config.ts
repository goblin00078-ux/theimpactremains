import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

function resolveSiteUrl(): string {
  const explicit = (process.env.VITE_SITE_URL || process.env.SITE_URL || '').trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  const cnamePath = path.resolve(import.meta.dirname, 'public/CNAME');
  if (fs.existsSync(cnamePath)) {
    const raw = fs.readFileSync(cnamePath, 'utf8').trim().split(/\s+/)[0] || '';
    const cleaned = raw.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(cleaned)) {
      return `https://${cleaned}`;
    }
  }
  return 'https://theimpactremains.goblin00078.workers.dev';
}

export default defineConfig(() => {
  const siteUrl = resolveSiteUrl();
  return {
    base: '/',
    plugins: [
      {
        name: 'inject-absolute-og-urls',
        transformIndexHtml(html: string): string {
          return html.replaceAll('__SITE_URL__', siteUrl);
        },
      },
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [],
        includeManifestIcons: false,
        manifest: {
          id: '/',
          name: 'مكتبة الأثر — خالد بن محمد البلاهدي',
          short_name: 'مكتبة الأثر',
          description: 'مكتبة رقمية عربية تجمع إصدارات خالد بن محمد البلاهدي في تجربة قراءة تفاعلية هادئة.',
          lang: 'ar',
          dir: 'rtl',
          theme_color: '#111316',
          background_color: '#111316',
          display: 'standalone',
          display_override: ['standalone'],
          orientation: 'any',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          globIgnores: [
            '**/assets/AdminDashboard-*.js',
            '**/assets/pdf-*.js',
            '**/assets/pdf.worker*.mjs',
            '**/assets/vendor-pdf-lib-*.js',
            '**/assets/FlipBook-*.js',
            '**/assets/vendor-qrcode-*.js',
            '**/assets/ShareQrModal-*.js',
            '**/404.html',
          ],
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          skipWaiting: true,
          clientsClaim: true,
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/oauth\/google\/(?:start|authorize|callback)(?:[/?]|$)/,
            /^\/robots\.txt$/,
            /^\/sitemap\.xml$/,
            /^\/feed\.xml$/,
            /^\/llms\.txt$/,
            /^\/og\//,
          ],
          runtimeCaching: [
            {
              urlPattern: /\/book-pages\/.*\.(webp|jpg)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'book-pages-cache',
                expiration: {
                  maxEntries: 100,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\/book-thumbs\/.*\.(webp|jpg)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'book-thumbs-cache',
                expiration: {
                  maxEntries: 100,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      target: 'es2020',
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (id.includes('/node_modules/pdf-lib/') || id.includes('/node_modules/@pdf-lib/')) {
              return 'vendor-pdf-lib';
            }
            if (id.includes('/node_modules/firebase/')) {
              if (id.includes('/firebase/auth')) return 'vendor-firebase-auth';
              if (id.includes('/firebase/firestore')) return 'vendor-firebase-firestore';
              if (id.includes('/firebase/app-check')) return 'vendor-firebase-app-check';
              if (id.includes('/firebase/app')) return 'vendor-firebase-core';
            }

            if (id.includes('/node_modules/@firebase/')) {
              if (id.includes('/@firebase/firestore')) return 'vendor-firebase-firestore';
              if (id.includes('/@firebase/auth')) return 'vendor-firebase-auth';
              if (id.includes('/@firebase/app-check')) return 'vendor-firebase-app-check';
              if (
                id.includes('/@firebase/component') ||
                id.includes('/@firebase/util') ||
                id.includes('/@firebase/logger') ||
                id.includes('/@firebase/installations')
              ) return 'vendor-firebase-core';
            }

            if (id.includes('node_modules/framer-motion')) return 'vendor-motion';
            if (id.includes('node_modules/qrcode')) return 'vendor-qrcode';
            if (
              /\/node_modules\/(react|react-dom|scheduler)\//.test(id)
            ) {
              return 'vendor-react';
            }
            if (id.includes('node_modules/lucide-react')) return 'vendor-icons';
            return undefined;
          },
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
