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

export interface BookBadgePromoFields {
  isPaid?: boolean;
  price?: number;
  currency?: string;
  badgeNewEnabled?: boolean;
  badgeNewUntilMs?: number;
  promoEnabled?: boolean;
  promoLabel?: string;
  promoPrice?: number;
  promoStartsAtMs?: number;
  promoEndsAtMs?: number;
}

export function isNewBadgeActive(
  book: BookBadgePromoFields | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!book?.badgeNewEnabled) return false;
  const until = typeof book.badgeNewUntilMs === 'number' && Number.isFinite(book.badgeNewUntilMs)
    ? book.badgeNewUntilMs
    : 0;
  return until === 0 || until > nowMs;
}

export function isPromoActive(
  book: BookBadgePromoFields | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!book?.promoEnabled) return false;
  const start =
    typeof book.promoStartsAtMs === 'number' && Number.isFinite(book.promoStartsAtMs)
      ? book.promoStartsAtMs
      : 0;
  const end =
    typeof book.promoEndsAtMs === 'number' && Number.isFinite(book.promoEndsAtMs)
      ? book.promoEndsAtMs
      : 0;
  if (start > 0 && nowMs < start) return false;
  if (end > 0 && nowMs > end) return false;
  return true;
}

export function formatRemainingDurationAr(
  endsAtMs?: number,
  nowMs: number = Date.now()
): string {
  if (!endsAtMs || !Number.isFinite(endsAtMs) || endsAtMs <= 0) return '';
  const diff = endsAtMs - nowMs;
  if (diff <= 0) return 'منتهي';
  const totalMinutes = Math.floor(diff / 60_000);
  const totalHours = Math.floor(diff / 3_600_000);
  const days = Math.floor(diff / 86_400_000);
  if (days >= 2) return `متبقٍ ${days} أيام`;
  if (days === 1) return 'متبقٍ يوم واحد';
  if (totalHours >= 2) return `متبقٍ ${totalHours} ساعات`;
  if (totalHours === 1) return 'متبقٍ ساعة واحدة';
  if (totalMinutes >= 1) return `متبقٍ ${totalMinutes} دقيقة`;
  return 'أقل من دقيقة';
}

export interface EffectiveBookPriceInfo {
  originalPrice: number;
  currentPrice: number;
  hasDiscount: boolean;
  discountPct: number;
  promoActive: boolean;
  promoLabel: string;
  promoEndsAtMs: number;
  remainingLabelAr: string;
}

export function getEffectiveBookPrice(
  book: BookBadgePromoFields | null | undefined,
  nowMs: number = Date.now()
): EffectiveBookPriceInfo {
  const originalPrice = book?.isPaid ? normalizeBookPrice(book.price) : 0;
  const promoActive = isPromoActive(book, nowMs);
  const rawPromoPrice = normalizeBookPrice(book?.promoPrice);
  const hasDiscount =
    Boolean(book?.isPaid) &&
    promoActive &&
    originalPrice > 0 &&
    rawPromoPrice > 0 &&
    rawPromoPrice < originalPrice;
  const currentPrice = hasDiscount ? rawPromoPrice : originalPrice;
  const discountPct = hasDiscount
    ? Math.max(1, Math.min(99, Math.round(((originalPrice - currentPrice) / originalPrice) * 100)))
    : 0;
  const promoLabel = String(book?.promoLabel || '').trim() || (hasDiscount ? `خصم ${discountPct}%` : 'عرض خاص');
  const promoEndsAtMs =
    typeof book?.promoEndsAtMs === 'number' && Number.isFinite(book.promoEndsAtMs)
      ? book.promoEndsAtMs
      : 0;
  return {
    originalPrice,
    currentPrice,
    hasDiscount,
    discountPct,
    promoActive,
    promoLabel,
    promoEndsAtMs,
    remainingLabelAr: promoActive && promoEndsAtMs > 0 ? formatRemainingDurationAr(promoEndsAtMs, nowMs) : '',
  };
}

