/**
 * Resolves static asset URLs.
 * Supports optional Cloudflare R2 / CDN migration via VITE_ASSET_BASE_URL
 * while keeping local relative paths working seamlessly out of the box.
 */
const EXTERNAL_ASSET_BASE = (import.meta.env.VITE_ASSET_BASE_URL || '').trim().replace(/\/+$/, '');

export function assetUrl(path: string): string {
  const clean = path.replace(/^\/+/, '');
  if (
    EXTERNAL_ASSET_BASE &&
    /^https:\/\//i.test(EXTERNAL_ASSET_BASE) &&
    (clean.startsWith('book-pages/') || clean.startsWith('book-thumbs/') || clean.startsWith('aistudio/'))
  ) {
    return `${EXTERNAL_ASSET_BASE}/${clean}`;
  }
  return `${import.meta.env.BASE_URL}${clean}`;
}
