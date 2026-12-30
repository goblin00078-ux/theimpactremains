import type { BookThemePalette, LibraryBookEntry } from '../types';

export interface CuratedColorOption {
  hex: string;
  nameAr: string;
  themeKeyHint: 'brass' | 'lapis' | 'cedar';
  motifId:
    | 'brass-sunburst'
    | 'lapis-arch'
    | 'cedar-lattice'
    | 'crimson-rosette'
    | 'midnight-crescent'
    | 'olive-laurel'
    | 'teal-waves'
    | 'violet-star'
    | 'leather-filigree'
    | 'copper-chevrons'
    | 'gold-compass'
    | 'slate-columns'
    | 'emerald-tile'
    | 'charcoal-stripes';
}

export const CURATED_BOOK_COLORS: CuratedColorOption[] = [
  { hex: '#9a7038', nameAr: 'نحاسي تراثي', themeKeyHint: 'brass', motifId: 'brass-sunburst' },
  { hex: '#234b8a', nameAr: 'لازوردي ملكي', themeKeyHint: 'lapis', motifId: 'lapis-arch' },
  { hex: '#1f6a4f', nameAr: 'أخضر الأرز', themeKeyHint: 'cedar', motifId: 'cedar-lattice' },
  { hex: '#7b2432', nameAr: 'عنابي قرمزي', themeKeyHint: 'brass', motifId: 'crimson-rosette' },
  { hex: '#1d2d4a', nameAr: 'كحلي ليلي', themeKeyHint: 'lapis', motifId: 'midnight-crescent' },
  { hex: '#4f5e2c', nameAr: 'زيتوني داكن', themeKeyHint: 'cedar', motifId: 'olive-laurel' },
  { hex: '#145d66', nameAr: 'فيروزي بترولي', themeKeyHint: 'lapis', motifId: 'teal-waves' },
  { hex: '#5c2d6e', nameAr: 'بنفسجي ملكي', themeKeyHint: 'lapis', motifId: 'violet-star' },
  { hex: '#5b3a29', nameAr: 'بني جلد فاخر', themeKeyHint: 'brass', motifId: 'leather-filigree' },
  { hex: '#9b4628', nameAr: 'نحاسي محروق', themeKeyHint: 'brass', motifId: 'copper-chevrons' },
  { hex: '#8a6f20', nameAr: 'ذهبي معتّق', themeKeyHint: 'brass', motifId: 'gold-compass' },
  { hex: '#3f4c5c', nameAr: 'رمادي أردوازي', themeKeyHint: 'lapis', motifId: 'slate-columns' },
  { hex: '#1e5b4e', nameAr: 'زمردي عميق', themeKeyHint: 'cedar', motifId: 'emerald-tile' },
  { hex: '#2f3338', nameAr: 'فحمي كلاسيكي', themeKeyHint: 'brass', motifId: 'charcoal-stripes' },
];

export function isValidHexColor(hex: string | null | undefined): boolean {
  if (!hex) return false;
  return /^#[0-9a-fA-F]{6}$/.test(hex.trim());
}

export function normalizeHexColor(raw: string | null | undefined): string {
  if (!raw) return '';
  let s = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(s)) {
    s = s
      .split('')
      .map((c) => c + c)
      .join('');
  }
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return '';
  return `#${s.toLowerCase()}`;
}

interface Hsl {
  h: number; // 0..360
  s: number; // 0..100
  l: number; // 0..100
}

function hexToHsl(hex: string): Hsl {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
        break;
    }
    h *= 60;
  }

  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 100) / 100;
  const lig = clamp(l, 0, 100) / 100;

  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const toHex = (n: number) =>
    Math.round((n + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function hexToRgbString(hex: string): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

/**
 * Generates a complete light/dark literary bookbinding palette from any #RRGGBB hex color.
 * Keeps neutral surfaces legible and ensures strong contrast for buttons and foil trims.
 */
export function buildPaletteFromHex(rawHex: string, customNameAr?: string): BookThemePalette {
  const hex = normalizeHexColor(rawHex) || '#9a7038';
  const { h, s, l } = hexToHsl(hex);
  const matched = CURATED_BOOK_COLORS.find((c) => c.hex.toLowerCase() === hex);
  const nameAr = customNameAr || matched?.nameAr || `لون مخصص (${hex.toUpperCase()})`;

  const lightAccent = hslToHex(h, clamp(s, 18, 78), clamp(l, 26, 42));
  const lightAccentBright = hslToHex(h, clamp(s, 22, 82), clamp(l + 10, 38, 54));
  const lightAccentHover = hslToHex(h, clamp(s, 20, 78), clamp(l - 7, 18, 34));
  const lightRgb = hexToRgbString(lightAccent);

  const darkAccent = hslToHex(h, clamp(s, 24, 78), clamp(l + 22, 56, 70));
  const darkAccentBright = hslToHex(h, clamp(s, 26, 84), clamp(l + 30, 68, 82));
  const darkAccentHover = hslToHex(h, clamp(s, 22, 76), clamp(l + 14, 48, 62));
  const darkRgb = hexToRgbString(darkAccent);

  const tintSat = clamp(s, 6, 22);

  return {
    nameAr,
    swatchHex: hex,
    light: {
      canvas: hslToHex(h, Math.min(tintSat, 14), 96),
      canvasMid: hslToHex(h, Math.min(tintSat, 16), 93),
      canvasDeep: hslToHex(h, Math.min(tintSat, 18), 89),
      surface: 'rgba(255, 253, 249, 0.88)',
      surfaceSolid: '#fffdf9',
      surfaceElevated: hslToHex(h, Math.min(tintSat, 14), 95),
      borderHairline: `rgba(${lightRgb}, 0.16)`,
      borderStrong: `rgba(${lightRgb}, 0.34)`,
      ink: hslToHex(h, Math.min(s, 18), 11),
      inkMuted: hslToHex(h, Math.min(s, 14), 38),
      accent: lightAccent,
      accentBright: lightAccentBright,
      accentHover: lightAccentHover,
      accentSoft: `rgba(${lightRgb}, 0.12)`,
      brassTop: hslToHex(h, clamp(s, 24, 72), clamp(l + 22, 56, 72)),
      brassMid: lightAccentBright,
      brassBottom: hslToHex(h, clamp(s, 22, 76), clamp(l - 4, 24, 38)),
      paperEdge: hslToHex(h, Math.min(tintSat, 12), 94),
      paperEdgeLine: hslToHex(h, Math.min(tintSat, 16), 83),
    },
    dark: {
      canvas: hslToHex(h, Math.min(tintSat, 24), 7),
      canvasMid: hslToHex(h, Math.min(tintSat, 24), 10),
      canvasDeep: hslToHex(h, Math.min(tintSat, 26), 13),
      surface: 'rgba(18, 17, 16, 0.86)',
      surfaceSolid: hslToHex(h, Math.min(tintSat, 22), 11),
      surfaceElevated: hslToHex(h, Math.min(tintSat, 22), 15),
      borderHairline: `rgba(${darkRgb}, 0.18)`,
      borderStrong: `rgba(${darkRgb}, 0.36)`,
      ink: hslToHex(h, Math.min(tintSat, 10), 94),
      inkMuted: hslToHex(h, Math.min(tintSat, 14), 68),
      accent: darkAccent,
      accentBright: darkAccentBright,
      accentHover: darkAccentHover,
      accentSoft: `rgba(${darkRgb}, 0.16)`,
      brassTop: hslToHex(h, clamp(s, 24, 80), clamp(l + 32, 72, 84)),
      brassMid: darkAccent,
      brassBottom: hslToHex(h, clamp(s, 20, 72), clamp(l + 8, 38, 52)),
      paperEdge: hslToHex(h, Math.min(tintSat, 12), 84),
      paperEdgeLine: hslToHex(h, Math.min(tintSat, 14), 64),
    },
  };
}

export function buildCoverVisualFromHex(
  rawHex: string,
  motif: LibraryBookEntry['coverVisual']['motif'] = 'brass-lines'
): LibraryBookEntry['coverVisual'] {
  const hex = normalizeHexColor(rawHex) || '#9a7038';
  const { h, s } = hexToHsl(hex);
  return {
    bgLight: hslToHex(h, clamp(s, 18, 62), 26),
    bgDark: hslToHex(h, clamp(s, 18, 58), 16),
    foilTop: hslToHex(h, clamp(s, 24, 78), 78),
    foilBottom: hslToHex(h, clamp(s, 22, 68), 54),
    motif,
  };
}
