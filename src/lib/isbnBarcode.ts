/**
 * Pure zero-dependency ISBN-10 / ISBN-13 / EAN-13 normalization and barcode module encoder.
 * Produces standard 95-module GS1 EAN-13 bar patterns suitable for scannable SVG rendering.
 */

export interface NormalizedIsbn {
  valid: boolean;
  ean13: string | null;
  digitsOnly: string;
  wasConvertedFromIsbn10: boolean;
  checkDigitOk: boolean;
  expectedCheckDigit: string | null;
  formattedDisplay: string;
  errorAr: string | null;
}

export interface Ean13BarData {
  ean13: string;
  modules: string; // length 95: '1' = black bar, '0' = white space
  firstDigit: string;
  leftText: string; // 6 digits
  rightText: string; // 6 digits
}

const L_CODES = [
  '0001101', '0011001', '0010011', '0111101', '0100011',
  '0110001', '0101111', '0111011', '0110111', '0001011',
];

const G_CODES = [
  '0100111', '0110011', '0011011', '0100001', '0011101',
  '0111001', '0000101', '0010001', '0001001', '0010111',
];

const R_CODES = [
  '1110010', '1100110', '1101100', '1000010', '1011100',
  '1001110', '1010000', '1000100', '1001000', '1110100',
];

const PARITY_PATTERNS = [
  'LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG',
  'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL',
];

export function computeEan13CheckDigit(first12: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = first12.charCodeAt(i) - 48;
    sum += i % 2 === 0 ? d : d * 3;
  }
  return String((10 - (sum % 10)) % 10);
}

export function isValidIsbn10CheckDigit(isbn10: string): boolean {
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const ch = isbn10[i];
    const val = i === 9 && ch === 'X' ? 10 : ch.charCodeAt(0) - 48;
    if (val < 0 || val > 10) return false;
    sum += val * (10 - i);
  }
  return sum % 11 === 0;
}

export function normalizeIsbnToEan13(raw: string): NormalizedIsbn {
  const trimmed = (raw || '').trim();
  const digitsOnly = trimmed.replace(/[^0-9xX]/g, '').toUpperCase();

  if (!digitsOnly) {
    return {
      valid: false,
      ean13: null,
      digitsOnly: '',
      wasConvertedFromIsbn10: false,
      checkDigitOk: false,
      expectedCheckDigit: null,
      formattedDisplay: '',
      errorAr: null,
    };
  }

  // ISBN-10 (9 digits + digit or X) -> convert to 978 + 9 digits + EAN-13 check digit
  if (/^[0-9]{9}[0-9X]$/.test(digitsOnly)) {
    const isbn10Ok = isValidIsbn10CheckDigit(digitsOnly);
    const body = `978${digitsOnly.slice(0, 9)}`;
    const check = computeEan13CheckDigit(body);
    const ean13 = `${body}${check}`;
    return {
      valid: isbn10Ok,
      ean13,
      digitsOnly,
      wasConvertedFromIsbn10: true,
      checkDigitOk: isbn10Ok,
      expectedCheckDigit: check,
      formattedDisplay: trimmed,
      errorAr: isbn10Ok
        ? null
        : 'رقم التحقق في ISBN-10 غير مطابق؛ تم توليد باركود ISBN-13 تلقائياً بعد التصحيح.',
    };
  }

  // Standard 13-digit ISBN-13 / EAN-13
  if (/^[0-9]{13}$/.test(digitsOnly)) {
    const expected = computeEan13CheckDigit(digitsOnly.slice(0, 12));
    const ok = digitsOnly[12] === expected;
    return {
      valid: ok,
      ean13: digitsOnly,
      digitsOnly,
      wasConvertedFromIsbn10: false,
      checkDigitOk: ok,
      expectedCheckDigit: expected,
      formattedDisplay: trimmed,
      errorAr: ok
        ? null
        : `رقم التحقق الأخير غير مطابق (المفترض: ${expected} بدلاً من ${digitsOnly[12]}).`,
    };
  }

  return {
    valid: false,
    ean13: null,
    digitsOnly,
    wasConvertedFromIsbn10: false,
    checkDigitOk: false,
    expectedCheckDigit: null,
    formattedDisplay: trimmed,
    errorAr: 'أدخل رقماً معيارياً من 10 أو 13 خانة لتوليد باركود EAN-13 تلقائياً.',
  };
}

export function encodeEan13Bars(ean13: string): Ean13BarData | null {
  if (!/^[0-9]{13}$/.test(ean13)) return null;
  const firstIdx = ean13.charCodeAt(0) - 48;
  const parity = PARITY_PATTERNS[firstIdx];
  const leftText = ean13.slice(1, 7);
  const rightText = ean13.slice(7, 13);

  let modules = '101'; // left guard (3)
  for (let i = 0; i < 6; i++) {
    const d = leftText.charCodeAt(i) - 48;
    modules += parity[i] === 'L' ? L_CODES[d] : G_CODES[d];
  }
  modules += '01010'; // center guard (5)
  for (let i = 0; i < 6; i++) {
    const d = rightText.charCodeAt(i) - 48;
    modules += R_CODES[d];
  }
  modules += '101'; // right guard (3)

  return {
    ean13,
    modules,
    firstDigit: ean13[0],
    leftText,
    rightText,
  };
}

export function buildEan13SvgMarkup(rawIsbn: string): string | null {
  const info = normalizeIsbnToEan13(rawIsbn);
  if (!info.ean13) return null;
  const bars = encodeEan13Bars(info.ean13);
  if (!bars) return null;

  const rects: string[] = [];
  const quietLeft = 11;
  const topY = 12;
  const dataBarH = 38;
  const guardBarH = 44;

  let i = 0;
  while (i < bars.modules.length) {
    if (bars.modules[i] === '1') {
      const start = i;
      while (i < bars.modules.length && bars.modules[i] === '1') i++;
      const width = i - start;
      const isGuard =
        (start >= 0 && start < 3) ||
        (start >= 45 && start < 50) ||
        (start >= 92 && start < 95);
      rects.push(
        `<rect x="${quietLeft + start}" y="${topY}" width="${width}" height="${
          isGuard ? guardBarH : dataBarH
        }" fill="#111111"/>`
      );
    } else {
      i++;
    }
  }

  const labelText = info.formattedDisplay || info.ean13;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 116 64" width="348" height="192" role="img" aria-label="ISBN ${info.ean13}">`,
    `<rect width="116" height="64" rx="2" fill="#FFFFFF"/>`,
    `<text x="58" y="9" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="6.4" font-weight="600" fill="#111111">ISBN ${labelText.replace(/[<>&"]/g, '')}</text>`,
    ...rects,
    `<text x="5.5" y="59" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="7.5" fill="#111111">${bars.firstDigit}</text>`,
    `<text x="35.5" y="59" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="7.5" letter-spacing="0.8" fill="#111111">${bars.leftText}</text>`,
    `<text x="81.5" y="59" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="7.5" letter-spacing="0.8" fill="#111111">${bars.rightText}</text>`,
    `</svg>`,
  ].join('');
}
