export interface CurrencyOption {
  code: string;
  label: string;
  shortLabel: string;
}

export const CURRENCY_OPTIONS: CurrencyOption[] = [
  { code: 'SAR', label: 'ريال سعودي (SAR)', shortLabel: 'ر.س' },
  { code: 'USD', label: 'دولار أمريكي (USD)', shortLabel: '$' },
  { code: 'AED', label: 'درهم إماراتي (AED)', shortLabel: 'د.إ' },
  { code: 'EGP', label: 'جنيه مصري (EGP)', shortLabel: 'ج.م' },
  { code: 'KWD', label: 'دينار كويتي (KWD)', shortLabel: 'د.ك' },
];

export const DEFAULT_CURRENCY = 'SAR';

export function normalizeBookCurrency(raw?: string): string {
  const clean = String(raw || '').trim().toUpperCase().slice(0, 12);
  return clean || DEFAULT_CURRENCY;
}

export function normalizeBookPrice(raw?: number | string): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(100000, Math.round(num * 100) / 100);
}

export function getCurrencyShortLabel(code?: string): string {
  const norm = normalizeBookCurrency(code);
  const found = CURRENCY_OPTIONS.find((opt) => opt.code === norm);
  return found ? found.shortLabel : norm;
}

export function formatBookPrice(price?: number, currency?: string): string {
  const safePrice = normalizeBookPrice(price);
  if (safePrice <= 0) return 'مدفوع';
  const formatted = Number.isInteger(safePrice)
    ? safePrice.toLocaleString('en-US')
    : safePrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${formatted} ${getCurrencyShortLabel(currency)}`;
}
