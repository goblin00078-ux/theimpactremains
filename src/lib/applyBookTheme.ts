import type { BookThemePalette, ThemeMode } from '../types';

/**
 * Applies a book's (or library home's) light/dark identity tokens directly to
 * CSS custom properties on <html> so buttons, rails, progress bars, borders,
 * and backgrounds smoothly shift while the publisher crest remains fixed.
 */
export function applyBookThemePalette(palette: BookThemePalette, mode: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const t = mode === 'dark' ? palette.dark : palette.light;

  root.style.setProperty('--canvas', t.canvas);
  root.style.setProperty('--canvas-mid', t.canvasMid);
  root.style.setProperty('--canvas-deep', t.canvasDeep);
  root.style.setProperty('--surface', t.surface);
  root.style.setProperty('--surface-solid', t.surfaceSolid);
  root.style.setProperty('--surface-elevated', t.surfaceElevated);
  root.style.setProperty('--border-hairline', t.borderHairline);
  root.style.setProperty('--border-strong', t.borderStrong);
  root.style.setProperty('--ink', t.ink);
  root.style.setProperty('--ink-muted', t.inkMuted);
  root.style.setProperty('--accent', t.accent);
  root.style.setProperty('--accent-bright', t.accentBright);
  root.style.setProperty('--accent-hover', t.accentHover);
  root.style.setProperty('--accent-soft', t.accentSoft);
  root.style.setProperty('--brass-top', t.brassTop);
  root.style.setProperty('--brass-mid', t.brassMid);
  root.style.setProperty('--brass-bottom', t.brassBottom);
  root.style.setProperty('--paper-edge', t.paperEdge);
  root.style.setProperty('--paper-edge-line', t.paperEdgeLine);
}
