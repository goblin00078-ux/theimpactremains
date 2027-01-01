export type ViewMode = 'auto' | 'single' | 'spread';
export type ThemeMode = 'light' | 'dark';
export type AdminRole = 'super_admin' | 'admin' | 'editor' | 'viewer';
export type CmsBookStatus = 'draft' | 'published' | 'coming-soon' | 'archived';
export type BookThemeKey = 'brass' | 'lapis' | 'cedar';

export interface ChapterEntry {
  id: string;
  title: string;
  pdfPage: number;
  printedPage: number | null;
  section: 'front' | 'chapter' | 'back';
}

export interface BookmarkItem {
  id: string;
  pageNumber: number;
  label: string;
  note: string;
  updatedAtMs: number;
}

export interface ReaderPreferences {
  viewMode: ViewMode;
  theme: ThemeMode;
  soundEnabled: boolean;
  watermarkEnabled?: boolean;
}

export interface SpreadState {
  index: number; // 0 = front cover, interior spreads, last = back cover
  rightPage: number | null; // read first in RTL
  leftPage: number | null; // read second in RTL
  isCoverFront: boolean;
  isCoverBack: boolean;
}

export interface BookThemeTokens {
  canvas: string;
  canvasMid: string;
  canvasDeep: string;
  surface: string;
  surfaceSolid: string;
  surfaceElevated: string;
  borderHairline: string;
  borderStrong: string;
  ink: string;
  inkMuted: string;
  accent: string;
  accentBright: string;
  accentHover: string;
  accentSoft: string;
  brassTop: string;
  brassMid: string;
  brassBottom: string;
  paperEdge: string;
  paperEdgeLine: string;
  btnTextLight?: string;
}

export interface BookThemePalette {
  nameAr: string;
  swatchHex: string;
  light: BookThemeTokens;
  dark: BookThemeTokens;
}

export interface LibraryBookEntry {
  id: string;
  slug: string;
  status: 'available' | 'coming-soon';
  cmsStatus?: CmsBookStatus;
  orderNumber: string;
  sortOrder?: number;
  featuredOnHome?: boolean;
  offlineEnabled?: boolean;
  showPdfDownload?: boolean;
  showShareQr?: boolean;
  isPaid?: boolean;
  price?: number;
  currency?: string;
  whatsappNumber?: string;
  badgeNewEnabled?: boolean;
  badgeNewUntilMs?: number;
  promoEnabled?: boolean;
  promoLabel?: string;
  promoPrice?: number;
  promoStartsAtMs?: number;
  promoEndsAtMs?: number;
  title: string;
  subtitle: string;
  author: string;
  authorShort?: string;
  publisher?: string;
  keywords?: string[];
  language?: string;
  edition: string;
  city: string;
  year: string;
  depositNumber?: string;
  isbn?: string;
  isbnBarcodeUrl?: string;
  pdfDownloadUrl?: string;
  /** Canonical private Supabase Storage path; never a persisted signed URL. */
  pdfStoragePath?: string;
  pdfFilename?: string;
  category: string;
  summary: string;
  totalPages?: number;
  printedPagesCount?: number;
  coverThumbUrl?: string;
  /** Canonical private Supabase path used to renew the catalog cover URL. */
  coverStoragePath?: string;
  coverThumbStoragePath?: string;
  wordmarkDarkUrl?: string;
  wordmarkLightUrl?: string;
  tableOfContents?: ChapterEntry[];
  getPageImageUrl?: (pdfPage: number) => string;
  getPageThumbUrl?: (pdfPage: number) => string;
  getPrintedPageLabel?: (pdfPage: number) => string;
  getChapterForPage?: (pdfPage: number) => ChapterEntry;
  estimateRemainingReadingMinutes?: (pdfPage: number) => number;
  palette: BookThemePalette;
  customColor?: string;
  source?: 'builtin' | 'cloud';
  /** Preview-only backdrop tint for coming-soon typographic covers */
  coverVisual: {
    bgLight: string;
    bgDark: string;
    foilTop: string;
    foilBottom: string;
    motif: 'brass-lines' | 'lapis-arch' | 'cedar-grid';
  };
}

export interface CmsBookRecord {
  id: string;
  slug: string;
  orderNumber: string;
  sortOrder: number;
  status: CmsBookStatus;
  featuredOnHome: boolean;
  offlineEnabled: boolean;
  showPdfDownload: boolean;
  showShareQr: boolean;
  isPaid?: boolean;
  price?: number;
  currency?: string;
  whatsappNumber?: string;
  badgeNewEnabled?: boolean;
  badgeNewUntilMs?: number;
  promoEnabled?: boolean;
  promoLabel?: string;
  promoPrice?: number;
  promoStartsAtMs?: number;
  promoEndsAtMs?: number;
  title: string;
  subtitle: string;
  author: string;
  publisher: string;
  category: string;
  keywords: string[];
  summary: string;
  year: string;
  edition: string;
  city: string;
  language: string;
  isbn: string;
  isbnBarcodeUrl?: string;
  isbnBarcodeStoragePath?: string;
  depositNumber: string;
  totalPages: number;
  printedPagesCount: number;
  coverUrl: string;
  coverThumbUrl: string;
  coverStoragePath: string;
  coverThumbStoragePath: string;
  pdfUrl: string;
  pdfStoragePath: string;
  pdfFilename: string;
  wordmarkDarkUrl: string;
  wordmarkLightUrl: string;
  themeKey: BookThemeKey;
  customColor?: string;
  scheduledPublishAt: string;
  createdBy: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface LibraryDisplayConfig {
  featuredLimit: number;
  shelvesPerPage: number;
  showShelfPagination: boolean;
  updatedBy: string;
  updatedAtMs: number;
}

export interface CmsBookPageRecord {
  id: string;
  bookId: string;
  pageNumber: number;
  imageUrl: string;
  thumbUrl: string;
  storagePath: string;
  thumbStoragePath: string;
  fileName: string;
  sizeBytes: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CmsChapterRecord {
  id: string;
  bookId: string;
  title: string;
  pdfPage: number;
  printedPage: number;
  section: 'front' | 'chapter' | 'back';
  orderIndex: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CmsCategoryRecord {
  id: string;
  name: string;
  slug: string;
  description: string;
  orderIndex: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CmsAuthorRecord {
  id: string;
  name: string;
  bio: string;
  photoUrl: string;
  /** Canonical private Supabase path; photoUrl remains for legacy/external images and hydrated display URLs. */
  photoStoragePath?: string;
  whatsappNumber?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export type AdminMemberStatus = 'active' | 'suspended';
export type AdminInviteStatus = 'pending' | 'accepted' | 'revoked';
export type OwnershipTransferStatus =
  | 'pending_recipient'
  | 'accepted_by_recipient'
  | 'completed'
  | 'cancelled';

export interface OwnershipConfigRecord {
  ownerUid: string;
  ownerEmail: string;
  transferVersion: number;
  initializedBy: string;
  initializedAtMs: number;
  updatedAtMs: number;
}

export interface OwnershipTransferRecord {
  fromUid: string;
  fromEmail: string;
  toEmail: string;
  toUid: string;
  status: OwnershipTransferStatus;
  recipientAcceptedAtMs: number;
  completedAtMs: number;
  createdAtMs: number;
  updatedAtMs: number;
  expiresAtMs: number;
}

export interface AdminInviteRecord {
  id: string;
  email: string;
  displayName: string;
  role: Exclude<AdminRole, 'super_admin'>;
  canPublish: boolean;
  status: AdminInviteStatus;
  invitedByUid: string;
  invitedByEmail: string;
  acceptedByUid: string;
  createdAtMs: number;
  updatedAtMs: number;
  expiresAtMs: number;
}

export interface AdminRoleRecord {
  uid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  status: AdminMemberStatus;
  canPublish: boolean;
  acceptedFromInviteId?: string;
  assignedBy: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export type AuditLogResult = 'success' | 'failed';

export interface AuditLogRecord {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole;
  action: string;
  targetType: string;
  targetId: string;
  targetTitle: string;
  details: string;
  result?: AuditLogResult;
  previousValue?: string;
  nextValue?: string;
  createdAtMs: number;
}

export interface ReleaseSubscriptionRecord {
  id: string;
  ownerId: string;
  bookId: string;
  email: string;
  createdAtMs: number;
}

export type ReleaseAlertStatus = 'draft' | 'scheduled' | 'published' | 'expired' | 'archived';

export interface ReleaseAlertRecord {
  id: string;
  title: string;
  message: string;
  bookId: string;
  status: ReleaseAlertStatus;
  publishAtMs: number;
  expiresAtMs: number;
  createdBy: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export type AnalyticsEventType = 'book_view' | 'read_start' | 'page_view';

export interface AnalyticsEventRecord {
  id: string;
  dateKey: string;
  eventType: AnalyticsEventType;
  bookId: string;
  pageNumber: number;
  visitorKey: string;
  createdAtMs: number;
}

export type CustomerStatus = 'active' | 'suspended';

export interface CustomerRecord {
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string;
  phone: string;
  status: CustomerStatus;
  allowDownload?: boolean;
  notes: string;
  lastPurchaseRequestAtMs?: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export type PurchaseRequestStatus = 'pending' | 'approved' | 'rejected';

export interface BookPurchaseRequestRecord {
  id: string;
  bookId: string;
  bookTitle: string;
  bookPrice: number;
  currency: string;
  userId: string;
  userEmail: string;
  userName: string;
  userPhone: string;
  channel: 'whatsapp';
  status: PurchaseRequestStatus;
  adminNote: string;
  reviewedBy: string;
  reviewedAtMs: number;
  requestCount: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export type BookEntitlementStatus = 'active' | 'revoked';
export type BookEntitlementSource = 'purchase_request' | 'manual_grant';

export interface BookEntitlementRecord {
  id: string;
  bookId: string;
  bookTitle: string;
  userId: string;
  userEmail: string;
  userName: string;
  status: BookEntitlementStatus;
  source: BookEntitlementSource;
  requestId: string;
  grantedBy: string;
  expiresAtMs: number;
  note: string;
  createdAtMs: number;
  updatedAtMs: number;
}

