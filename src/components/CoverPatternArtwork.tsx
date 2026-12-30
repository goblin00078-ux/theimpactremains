import type { BookThemeKey, ThemeMode } from '../types';
import { CURATED_BOOK_COLORS, normalizeHexColor } from '../lib/colorPalette';

export type CoverMotifId =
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

export const ALL_COVER_MOTIF_IDS: CoverMotifId[] = [
  'brass-sunburst',
  'lapis-arch',
  'cedar-lattice',
  'crimson-rosette',
  'midnight-crescent',
  'olive-laurel',
  'teal-waves',
  'violet-star',
  'leather-filigree',
  'copper-chevrons',
  'gold-compass',
  'slate-columns',
  'emerald-tile',
  'charcoal-stripes',
];

const LEGACY_MOTIF_MAP: Record<string, CoverMotifId> = {
  'brass-lines': 'brass-sunburst',
  'lapis-arch': 'lapis-arch',
  'cedar-grid': 'cedar-lattice',
};

const HEX_MOTIF_MAP: Record<string, CoverMotifId> = Object.fromEntries(
  CURATED_BOOK_COLORS.map((c) => [c.hex.toLowerCase(), c.motifId])
) as Record<string, CoverMotifId>;

function hexToHueSatLight(hex: string): { h: number; s: number; l: number } {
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
  return { h, s, l };
}

function pickMotifForCustomHex(hex: string): CoverMotifId {
  const { h, s, l } = hexToHueSatLight(hex);
  if (s < 0.14) {
    return l < 0.3 ? 'charcoal-stripes' : 'slate-columns';
  }
  if (h >= 340 || h < 12) return 'crimson-rosette';
  if (h < 28) return 'copper-chevrons';
  if (h < 38) return l < 0.35 ? 'leather-filigree' : 'brass-sunburst';
  if (h < 56) return 'gold-compass';
  if (h < 95) return 'olive-laurel';
  if (h < 155) return 'cedar-lattice';
  if (h < 175) return 'emerald-tile';
  if (h < 205) return 'teal-waves';
  if (h < 235) return l < 0.25 ? 'midnight-crescent' : 'lapis-arch';
  if (h < 260) return 'slate-columns';
  return 'violet-star';
}

export function resolveCoverMotifId(opts: {
  customColor?: string | null;
  swatchHex?: string | null;
  motif?: string | null;
}): CoverMotifId {
  const normCustom = normalizeHexColor(opts.customColor);
  if (normCustom) {
    const exact = HEX_MOTIF_MAP[normCustom];
    if (exact) return exact;
    return pickMotifForCustomHex(normCustom);
  }

  if (opts.motif) {
    if (ALL_COVER_MOTIF_IDS.includes(opts.motif as CoverMotifId)) {
      return opts.motif as CoverMotifId;
    }
    const mapped = LEGACY_MOTIF_MAP[opts.motif];
    if (mapped) return mapped;
  }

  const normSwatch = normalizeHexColor(opts.swatchHex);
  if (normSwatch) {
    const exact = HEX_MOTIF_MAP[normSwatch];
    if (exact) return exact;
    return pickMotifForCustomHex(normSwatch);
  }

  return 'brass-sunburst';
}

function darkenHex(hex: string, factor = 0.62): string {
  const clean = hex.replace('#', '');
  const r = Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * factor));
  const g = Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * factor));
  const b = Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * factor));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function lightenHex(hex: string, amount = 0.42): string {
  const clean = hex.replace('#', '');
  const r = Math.min(255, Math.round(parseInt(clean.slice(0, 2), 16) + (255 - parseInt(clean.slice(0, 2), 16)) * amount));
  const g = Math.min(255, Math.round(parseInt(clean.slice(2, 4), 16) + (255 - parseInt(clean.slice(2, 4), 16)) * amount));
  const b = Math.min(255, Math.round(parseInt(clean.slice(4, 6), 16) + (255 - parseInt(clean.slice(4, 6), 16)) * amount));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function getPlaceholderCoverVisual(opts: {
  themeKey?: BookThemeKey;
  customColor?: string | null;
  motif?: string | null;
  theme?: ThemeMode;
}): {
  bg: string;
  foilTop: string;
  foilBottom: string;
  motifId: CoverMotifId;
} {
  const isDark = opts.theme === 'dark';
  const normCustom = normalizeHexColor(opts.customColor);
  if (normCustom) {
    return {
      bg: isDark ? darkenHex(normCustom, 0.54) : darkenHex(normCustom, 0.82),
      foilTop: lightenHex(normCustom, 0.62),
      foilBottom: lightenHex(normCustom, 0.25),
      motifId: resolveCoverMotifId({ customColor: normCustom, motif: opts.motif }),
    };
  }

  switch (opts.themeKey) {
    case 'lapis':
      return {
        bg: isDark ? '#0f2240' : '#173664',
        foilTop: '#e7cf9a',
        foilBottom: '#9f7634',
        motifId: resolveCoverMotifId({ motif: opts.motif || 'lapis-arch' }),
      };
    case 'cedar':
      return {
        bg: isDark ? '#0e2d21' : '#174d38',
        foilTop: '#e2cc98',
        foilBottom: '#9c7d3c',
        motifId: resolveCoverMotifId({ motif: opts.motif || 'cedar-grid' }),
      };
    default:
      return {
        bg: isDark ? '#1c1814' : '#3a2c1c',
        foilTop: '#edd39e',
        foilBottom: '#9f7436',
        motifId: resolveCoverMotifId({ motif: opts.motif || 'brass-lines' }),
      };
  }
}

export function CoverPatternArtwork({
  motifId,
  color,
  className = 'pointer-events-none absolute inset-0 h-full w-full opacity-25',
}: {
  motifId: CoverMotifId;
  color: string;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 200 260"
      preserveAspectRatio="xMidYMid slice"
      className={className}
    >
      {motifId === 'brass-sunburst' && (
        <g stroke={color} fill="none">
          <circle cx="100" cy="126" r="64" strokeWidth="1" opacity="0.65" />
          <circle cx="100" cy="126" r="46" strokeWidth="1.2" />
          <circle cx="100" cy="126" r="24" strokeWidth="1" opacity="0.7" />
          {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => {
            const rad = (deg * Math.PI) / 180;
            const x1 = 100 + Math.cos(rad) * 49;
            const y1 = 126 + Math.sin(rad) * 49;
            const x2 = 100 + Math.cos(rad) * 86;
            const y2 = 126 + Math.sin(rad) * 86;
            return <line key={deg} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth="0.9" opacity="0.65" />;
          })}
          <line x1="28" y1="32" x2="172" y2="32" strokeWidth="1.1" />
          <line x1="28" y1="228" x2="172" y2="228" strokeWidth="1.1" />
        </g>
      )}

      {motifId === 'lapis-arch' && (
        <g stroke={color} fill="none">
          <path
            d="M36 258 V112 C36 60 68 30 100 18 C132 30 164 60 164 112 V258"
            strokeWidth="1.5"
          />
          <path
            d="M52 258 V118 C52 74 76 48 100 38 C124 48 148 74 148 118 V258"
            strokeWidth="1"
            opacity="0.75"
          />
          <circle cx="100" cy="84" r="17" strokeWidth="1.1" />
          <circle cx="100" cy="84" r="7" strokeWidth="0.9" opacity="0.75" />
          <path d="M22 228 H178" strokeWidth="0.8" opacity="0.5" />
        </g>
      )}

      {motifId === 'cedar-lattice' && (
        <g stroke={color} fill="none">
          <polygon points="100,26 160,60 160,198 100,234 40,198 40,60" strokeWidth="1.2" />
          <path d="M100 44 L132 82 L114 82 L140 116 L116 116 L146 154 H54 L84 116 L60 116 L86 82 L68 82 Z" strokeWidth="1.1" />
          <line x1="100" y1="154" x2="100" y2="220" strokeWidth="1.4" />
          <path d="M68 206 H132" strokeWidth="0.9" opacity="0.7" />
        </g>
      )}

      {motifId === 'crimson-rosette' && (
        <g stroke={color} fill="none">
          <circle cx="100" cy="130" r="68" strokeWidth="1.1" strokeDasharray="3 4" />
          <circle cx="100" cy="130" r="52" strokeWidth="1.2" />
          {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => (
            <ellipse
              key={deg}
              cx="100"
              cy="92"
              rx="10"
              ry="24"
              strokeWidth="1"
              opacity="0.75"
              transform={`rotate(${deg} 100 130)`}
            />
          ))}
          <circle cx="100" cy="130" r="14" strokeWidth="1.3" />
        </g>
      )}

      {motifId === 'midnight-crescent' && (
        <g stroke={color} fill="none">
          <path
            d="M118 52 A42 42 0 1 0 144 128 A34 34 0 1 1 118 52 Z"
            strokeWidth="1.4"
            fill={color}
            fillOpacity="0.14"
          />
          {[
            [52, 62, 3],
            [148, 48, 3.5],
            [156, 98, 2.5],
            [42, 168, 2.8],
            [152, 190, 3],
            [76, 42, 2],
            [126, 206, 2.2],
          ].map(([cx, cy, r], i) => (
            <g key={i}>
              <circle cx={cx} cy={cy} r={r} fill={color} stroke="none" opacity="0.8" />
              <line x1={cx - r * 2.2} y1={cy} x2={cx + r * 2.2} y2={cy} strokeWidth="0.6" opacity="0.55" />
              <line x1={cx} y1={cy - r * 2.2} x2={cx} y2={cy + r * 2.2} strokeWidth="0.6" opacity="0.55" />
            </g>
          ))}
          <path d="M24 218 Q100 194 176 218" strokeWidth="1.1" opacity="0.7" />
          <path d="M24 230 Q100 212 176 230" strokeWidth="0.8" opacity="0.45" />
        </g>
      )}

      {motifId === 'olive-laurel' && (
        <g stroke={color} fill="none">
          <path d="M100 228 C54 202 36 154 44 92 C48 64 62 42 82 28" strokeWidth="1.2" />
          <path d="M100 228 C146 202 164 154 156 92 C152 64 138 42 118 28" strokeWidth="1.2" />
          {[58, 86, 114, 142, 170, 196].map((y, i) => (
            <g key={y}>
              <ellipse cx={54 + i * 2} cy={y} rx="12" ry="5" transform={`rotate(-32 ${54 + i * 2} ${y})`} strokeWidth="0.9" />
              <ellipse cx={146 - i * 2} cy={y} rx="12" ry="5" transform={`rotate(32 ${146 - i * 2} ${y})`} strokeWidth="0.9" />
            </g>
          ))}
          <circle cx="100" cy="126" r="28" strokeWidth="1" opacity="0.65" />
        </g>
      )}

      {motifId === 'teal-waves' && (
        <g stroke={color} fill="none">
          <path d="M48 118 C48 66 72 42 100 34 C128 42 152 66 152 118" strokeWidth="1.3" />
          {[140, 160, 180, 200, 220, 240].map((y, i) => (
            <path
              key={y}
              d={`M0 ${y} Q25 ${y - 12} 50 ${y} T100 ${y} T150 ${y} T200 ${y}`}
              strokeWidth={i % 2 === 0 ? '1.2' : '0.8'}
              opacity={0.45 + i * 0.08}
            />
          ))}
          <circle cx="100" cy="96" r="14" strokeWidth="1.1" />
        </g>
      )}

      {motifId === 'violet-star' && (
        <g stroke={color} fill="none">
          <rect x="52" y="82" width="96" height="96" strokeWidth="1.25" />
          <rect x="52" y="82" width="96" height="96" strokeWidth="1.25" transform="rotate(45 100 130)" />
          <rect x="70" y="100" width="60" height="60" strokeWidth="0.9" opacity="0.7" />
          <rect x="70" y="100" width="60" height="60" strokeWidth="0.9" opacity="0.7" transform="rotate(45 100 130)" />
          <circle cx="100" cy="130" r="18" strokeWidth="1.1" />
          <line x1="24" y1="36" x2="176" y2="36" strokeWidth="0.9" opacity="0.55" />
          <line x1="24" y1="224" x2="176" y2="224" strokeWidth="0.9" opacity="0.55" />
        </g>
      )}

      {motifId === 'leather-filigree' && (
        <g stroke={color} fill="none">
          <rect x="20" y="20" width="160" height="220" strokeWidth="1.1" />
          <rect x="26" y="26" width="148" height="208" strokeWidth="0.7" opacity="0.6" />
          <polygon points="100,48 158,130 100,212 42,130" strokeWidth="1.25" />
          <polygon points="100,68 140,130 100,192 60,130" strokeWidth="0.9" opacity="0.75" />
          <path d="M20 48 Q48 48 48 20 M180 48 Q152 48 152 20 M20 212 Q48 212 48 240 M180 212 Q152 212 152 240" strokeWidth="1.1" />
          <circle cx="100" cy="130" r="10" strokeWidth="1" />
        </g>
      )}

      {motifId === 'copper-chevrons' && (
        <g stroke={color} fill="none">
          {[32, 62, 92, 122, 152, 182, 212].map((y, i) => (
            <polyline
              key={y}
              points={`16,${y + 22} 100,${y - 12} 184,${y + 22}`}
              strokeWidth={i % 2 === 0 ? '1.3' : '0.85'}
              opacity={0.45 + (i % 3) * 0.16}
            />
          ))}
          <line x1="100" y1="18" x2="100" y2="242" strokeWidth="0.9" opacity="0.5" />
        </g>
      )}

      {motifId === 'gold-compass' && (
        <g stroke={color} fill="none">
          <circle cx="100" cy="130" r="70" strokeWidth="1" strokeDasharray="6 4" />
          <circle cx="100" cy="130" r="56" strokeWidth="1.2" />
          <polygon points="100,46 110,120 184,130 110,140 100,214 90,140 16,130 90,120" strokeWidth="1.2" />
          <polygon points="100,72 106,124 158,130 106,136 100,188 94,136 42,130 94,124" strokeWidth="0.8" transform="rotate(45 100 130)" opacity="0.7" />
          <circle cx="100" cy="130" r="9" fill={color} fillOpacity="0.22" strokeWidth="1.1" />
        </g>
      )}

      {motifId === 'slate-columns' && (
        <g stroke={color} fill="none">
          <polygon points="34,54 100,22 166,54" strokeWidth="1.2" />
          <line x1="28" y1="62" x2="172" y2="62" strokeWidth="1.3" />
          <line x1="28" y1="216" x2="172" y2="216" strokeWidth="1.3" />
          <line x1="22" y1="228" x2="178" y2="228" strokeWidth="1" opacity="0.65" />
          {[48, 72, 96, 104, 128, 152].map((x) => (
            <line key={x} x1={x} y1="66" x2={x} y2="212" strokeWidth="1" opacity="0.72" />
          ))}
        </g>
      )}

      {motifId === 'emerald-tile' && (
        <g stroke={color} fill="none">
          {[50, 110, 170].map((cx) =>
            [50, 110, 170, 230].map((cy) => (
              <g key={`${cx}-${cy}`} transform={`translate(${cx - 10} ${cy - 10})`}>
                <polygon points="0,-24 24,0 0,24 -24,0" strokeWidth="1" opacity="0.72" />
                <rect x="-12" y="-12" width="24" height="24" strokeWidth="0.8" opacity="0.48" />
                <circle cx="0" cy="0" r="4" strokeWidth="0.8" opacity="0.6" />
              </g>
            ))
          )}
        </g>
      )}

      {motifId === 'charcoal-stripes' && (
        <g stroke={color} fill="none">
          {[28, 40, 52, 148, 160, 172].map((x, i) => (
            <line key={x} x1={x} y1="16" x2={x} y2="244" strokeWidth={i % 3 === 1 ? '1.3' : '0.8'} opacity="0.65" />
          ))}
          <path d="M84 16 V220 L100 202 L116 220 V16" strokeWidth="1.2" opacity="0.85" />
          <line x1="66" y1="60" x2="134" y2="60" strokeWidth="0.9" opacity="0.55" />
          <line x1="66" y1="190" x2="134" y2="190" strokeWidth="0.9" opacity="0.55" />
        </g>
      )}
    </svg>
  );
}
