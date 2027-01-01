import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  Layers,
  List,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  BookThemeKey,
  CmsAuthorRecord,
  CmsBookPageRecord,
  CmsBookRecord,
  CmsBookStatus,
  CmsCategoryRecord,
  CmsChapterRecord,
  LibraryBookEntry,
} from '../../types';
import {
  canEditContent,
  canManageAdminActions,
  canPublishContent,
  cleanupReplacedCoverPath,
  cleanupReplacedPagePaths,
  cleanupReplacedPdfPath,
  deleteAllBookPages,
  deleteBookChapter,
  deleteBookPage,
  listBookChapters,
  listBookPages,
  reorderBookChapters,
  reorderBookPages,
  saveBookChapter,
  saveCatalogBook,
  saveCategory,
  STATUS_LABELS_AR,
  uploadFileToStorage,
  upsertBookPage,
  upsertBookPagesBatch,
  writeAuditLog,
  type ActiveUploadHandle,
  type AdminActor,
} from '../../lib/cmsService';
import { isFirestoreNetworkError, isFirestoreQuotaError } from '../../lib/firebase';
import { convertCmsBookToLibraryEntry, THEME_PALETTES } from '../../data/library';
import { extractPageNumberHint, naturalCompareFilenames } from '../../lib/bookPagination';
import { buildBookShareUrl } from '../../lib/routing';
import {
  buildSafePdfStoragePath,
  formatBytesAr,
  mapStorageUploadErrorAr,
  sanitizePdfDownloadFilename,
  validatePdfMetadata,
} from '../../lib/pdfValidation';
import { buildCanonicalStoragePath } from '../../lib/storagePaths';
import {
  destroyPdfDocument,
  inspectPdfFile,
  openPdfFromUrl,
  renderPdfPageWithThumb,
} from '../../lib/pdfEngine';
import {
  compressImageForUpload,
  compressImageWithThumb,
  compressPdfForUpload,
  computeCompressionMetrics,
  formatCompressionStatsAr,
} from '../../lib/mediaCompression';
import {
  CURATED_BOOK_COLORS,
  isValidHexColor,
  normalizeHexColor,
} from '../../lib/colorPalette';
import { normalizeIsbnToEan13 } from '../../lib/isbnBarcode';
import {
  createBatchUploadUrls,
  signSupabaseReadUrl,
  signSupabaseReadUrls,
  uploadBlobToSignedUrl,
} from '../../lib/supabaseStorage';
import {
  CURRENCY_OPTIONS,
  DEFAULT_CURRENCY,
  formatRemainingDurationAr,
  isNewBadgeActive,
  isPromoActive,
} from '../../lib/bookPricing';
import { IsbnBarcode } from '../IsbnBarcode';
import { CoverPatternArtwork, getPlaceholderCoverVisual } from '../CoverPatternArtwork';
import { AdminDateTimePicker } from './AdminDateTimePicker';

function msToLocalDatetimeInput(ms?: number): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localDatetimeInputToMs(val: string): number {
  const trimmed = val.trim();
  if (!trimmed) return 0;
  const parsed = new Date(trimmed).getTime();
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

type EditorTab = 'metadata' | 'assets' | 'pages' | 'chapters';

interface UploadQueueItem {
  id: string;
  fileName: string;
  pageNumber: number;
  status: 'pending' | 'uploading' | 'done' | 'error';
  progress: number;
  error?: string;
}

interface AdminBookEditorProps {
  actor: AdminActor;
  initialBook: CmsBookRecord | null;
  categories: CmsCategoryRecord[];
  authors: CmsAuthorRecord[];
  existingCount: number;
  onBack: () => void;
  onSaved: (book: CmsBookRecord) => void;
  onPreviewBook: (entry: LibraryBookEntry) => void;
  onRequestDelete: (book: CmsBookRecord, pageCount: number, chapterCount: number) => void;
  onToast: (message: string, kind?: 'success' | 'error' | 'info') => void;
}

export function createEmptyBook(nextOrder: number): CmsBookRecord {
  const padded = String(nextOrder).padStart(2, '0');
  return {
    id: '',
    slug: '',
    orderNumber: padded,
    sortOrder: nextOrder,
    status: 'draft',
    featuredOnHome: false,
    offlineEnabled: true,
    showPdfDownload: true,
    showShareQr: true,
    isPaid: false,
    price: 0,
    currency: DEFAULT_CURRENCY,
    whatsappNumber: '',
    title: '',
    subtitle: '',
    author: 'خالد بن محمد البلاهدي',
    publisher: 'مكتبة الأثر',
    category: 'سيرة ومذكرات صحفية',
    keywords: [],
    summary: '',
    year: String(new Date().getFullYear()),
    edition: 'الطبعة الأولى',
    city: 'الرياض',
    language: 'ar',
    isbn: '',
    isbnBarcodeUrl: '',
    isbnBarcodeStoragePath: '',
    depositNumber: '',
    totalPages: 0,
    printedPagesCount: 0,
    coverUrl: '',
    coverThumbUrl: '',
    coverStoragePath: '',
    coverThumbStoragePath: '',
    pdfUrl: '',
    pdfStoragePath: '',
    pdfFilename: '',
    wordmarkDarkUrl: '',
    wordmarkLightUrl: '',
    themeKey: 'brass',
    customColor: '',
    scheduledPublishAt: '',
    createdBy: '',
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
  };
}

function sanitizeBookIdDraft(val: string): string {
  return val
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 64);
}

export function AdminBookEditor({
  actor,
  initialBook,
  categories,
  authors,
  existingCount,
  onBack,
  onSaved,
  onPreviewBook,
  onRequestDelete,
  onToast,
}: AdminBookEditorProps) {
  const isNewInitial = !initialBook || !initialBook.id;
  const [isNew, setIsNew] = useState(isNewInitial);
  const [activeTab, setActiveTab] = useState<EditorTab>('metadata');
  const [form, setForm] = useState<CmsBookRecord>(
    () => initialBook ?? createEmptyBook(existingCount + 1)
  );
  const [priceInput, setPriceInput] = useState(
    () => String(initialBook?.price ?? 0)
  );
  const [promoPriceInput, setPromoPriceInput] = useState(
    () => (initialBook?.promoPrice && initialBook.promoPrice > 0 ? String(initialBook.promoPrice) : '')
  );
  const [keywordsText, setKeywordsText] = useState(
    () => (initialBook?.keywords ?? []).join('، ')
  );
  const [saving, setSaving] = useState(false);

  const [pages, setPages] = useState<CmsBookPageRecord[]>([]);
  const [chapters, setChapters] = useState<CmsChapterRecord[]>([]);
  const [loadingSub, setLoadingSub] = useState(false);
  const [previewPage, setPreviewPage] = useState<CmsBookPageRecord | null>(null);

  const [coverUploadPct, setCoverUploadPct] = useState<number | null>(null);
  const [removingCover, setRemovingCover] = useState(false);
  const [confirmRemoveCover, setConfirmRemoveCover] = useState(false);
  const [barcodeUploadPct, setBarcodeUploadPct] = useState<number | null>(null);
  const [customHexDraft, setCustomHexDraft] = useState<string>(
    () => initialBook?.customColor || ''
  );
  const [pdfUploadPct, setPdfUploadPct] = useState<number | null>(null);
  const [removingPdf, setRemovingPdf] = useState(false);
  const [confirmRemovePdf, setConfirmRemovePdf] = useState(false);
  const [deletingAllPages, setDeletingAllPages] = useState(false);
  const [confirmDeleteAllPages, setConfirmDeleteAllPages] = useState(false);
  const [confirmPublishWithoutPages, setConfirmPublishWithoutPages] = useState(false);
  const [confirmConvertReplace, setConfirmConvertReplace] = useState(false);
  const [pendingDeletePageId, setPendingDeletePageId] = useState<string | null>(null);
  const [pendingDeleteChapterId, setPendingDeleteChapterId] = useState<string | null>(null);
  const [deletePagesProgress, setDeletePagesProgress] = useState<{ done: number; total: number } | null>(null);
  const [pdfUploadState, setPdfUploadState] = useState<
    'idle' | 'validating' | 'uploading' | 'paused' | 'saving' | 'success' | 'error' | 'canceled'
  >('idle');
  const [pdfBytesTransferred, setPdfBytesTransferred] = useState(0);
  const [pdfTotalBytes, setPdfTotalBytes] = useState(0);
  const [pdfErrorMsg, setPdfErrorMsg] = useState<string | null>(null);
  const [pdfDetectedPages, setPdfDetectedPages] = useState<number | null>(null);
  const [pdfDragActive, setPdfDragActive] = useState(false);
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [convertingPdf, setConvertingPdf] = useState(false);
  const [convertProgress, setConvertProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const cancelConvertRef = useRef(false);
  const lastPdfFileRef = useRef<File | null>(null);
  const activePdfUploadRef = useRef<ActiveUploadHandle | null>(null);
  const pdfUploadStateRef = useRef(pdfUploadState);
  pdfUploadStateRef.current = pdfUploadState;

  // Dynamic mobile save bar visibility (IntersectionObserver + unsaved-changes tracking)
  const topBarRef = useRef<HTMLDivElement | null>(null);
  const bottomSentinelRef = useRef<HTMLDivElement | null>(null);
  const [topBarVisible, setTopBarVisible] = useState(true);
  const [nearBottom, setNearBottom] = useState(false);

  const buildDirtySnapshot = useCallback(
    (
      book: CmsBookRecord,
      priceDraft: string,
      promoDraft: string,
      keywordsDraft: string
    ): string => {
      const { updatedAtMs: _u, createdAtMs: _c, ...rest } = book;
      return JSON.stringify({
        book: rest,
        priceDraft: priceDraft.trim(),
        promoDraft: promoDraft.trim(),
        keywordsDraft: keywordsDraft.trim(),
      });
    },
    []
  );

  const [savedSnapshot, setSavedSnapshot] = useState<string>(() => {
    const base = initialBook ?? createEmptyBook(existingCount + 1);
    const { updatedAtMs: _u, createdAtMs: _c, ...rest } = base;
    return JSON.stringify({
      book: rest,
      priceDraft: String(initialBook?.price ?? 0).trim(),
      promoDraft: (
        initialBook?.promoPrice && initialBook.promoPrice > 0
          ? String(initialBook.promoPrice)
          : ''
      ).trim(),
      keywordsDraft: (initialBook?.keywords ?? []).join('، ').trim(),
    });
  });
  const lastObservedUpdatedAtRef = useRef<number>(form.updatedAtMs);

  const currentSnapshot = useMemo(
    () => buildDirtySnapshot(form, priceInput, promoPriceInput, keywordsText),
    [buildDirtySnapshot, form, priceInput, promoPriceInput, keywordsText]
  );

  // When a server-persisted media action updates `form.updatedAtMs`, refresh the clean baseline.
  useEffect(() => {
    if (form.updatedAtMs && form.updatedAtMs !== lastObservedUpdatedAtRef.current) {
      lastObservedUpdatedAtRef.current = form.updatedAtMs;
      setSavedSnapshot(buildDirtySnapshot(form, priceInput, promoPriceInput, keywordsText));
    }
  }, [buildDirtySnapshot, form, priceInput, promoPriceInput, keywordsText]);

  const isDirty = currentSnapshot !== savedSnapshot;

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const topEl = topBarRef.current;
    const bottomEl = bottomSentinelRef.current;

    const topObserver = topEl
      ? new IntersectionObserver(
          ([entry]) => {
            setTopBarVisible(entry.isIntersecting);
          },
          { threshold: 0.1 }
        )
      : null;
    if (topEl && topObserver) topObserver.observe(topEl);

    const bottomObserver = bottomEl
      ? new IntersectionObserver(
          ([entry]) => {
            setNearBottom(entry.isIntersecting);
          },
          { rootMargin: '0px 0px 140px 0px', threshold: 0 }
        )
      : null;
    if (bottomEl && bottomObserver) bottomObserver.observe(bottomEl);

    return () => {
      topObserver?.disconnect();
      bottomObserver?.disconnect();
    };
  }, [activeTab]);

  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [batchUploading, setBatchUploading] = useState(false);
  const [autoGenerateThumbs, setAutoGenerateThumbs] = useState(true);
  const [expectedPageCount, setExpectedPageCount] = useState<number>(
    initialBook?.totalPages ?? 0
  );
  const cancelBatchRef = useRef(false);
  const batchSignedUploadSupportedRef = useRef<boolean | null>(null);

  // Chapter draft form
  const [editingChapterId, setEditingChapterId] = useState<string | null>(null);
  const [chapterTitle, setChapterTitle] = useState('');
  const [chapterPdfPage, setChapterPdfPage] = useState(1);
  const [chapterPrintedPage, setChapterPrintedPage] = useState(0);
  const [chapterSection, setChapterSection] = useState<'front' | 'chapter' | 'back'>('chapter');
  const [savingChapter, setSavingChapter] = useState(false);

  const isSuperAdmin = actor.role === 'super_admin';
  const canEdit = canEditContent(actor.role);
  const canPublish = canPublishContent(actor.role, Boolean(actor.canPublish));
  const canArchiveOrDelete = canManageAdminActions(actor.role);
  const canEditPricing = isSuperAdmin;
  const isPaidLockedForActor = Boolean((initialBook?.isPaid ?? form.isPaid) && !isSuperAdmin);

  const loadSubcollections = useCallback(async (bookId: string) => {
    if (!bookId) return;
    if (isPaidLockedForActor) {
      setPages([]);
      setChapters([]);
      setLoadingSub(false);
      return;
    }
    setLoadingSub(true);
    try {
      const [loadedPages, loadedChapters] = await Promise.all([
        listBookPages(bookId, { isPaid: Boolean(initialBook?.isPaid ?? form.isPaid) }),
        listBookChapters(bookId),
      ]);
      setPages(loadedPages);
      setChapters(loadedChapters);
      if (loadedPages.length > 0) {
        setExpectedPageCount((prev) => Math.max(prev, loadedPages.length));
      }
    } catch (err) {
      console.error('[AdminBookEditor] Failed to load subcollections:', bookId, err);
      if (isFirestoreQuotaError(err)) {
        onToast('تعذر تحميل الصفحات أو الفهرس مؤقتًا لبلوغ الحد اليومي المجاني للقراءات.', 'error');
      } else if (isFirestoreNetworkError(err)) {
        onToast('تعذر تحميل الصفحات أو الفهرس بسبب انقطاع أو بطء الاتصال بقاعدة البيانات.', 'error');
      } else {
        onToast('تعذر تحميل الصفحات أو الفهرس لهذا الكتاب.', 'error');
      }
    } finally {
      setLoadingSub(false);
    }
  }, [onToast, isPaidLockedForActor, initialBook?.isPaid]);

  useEffect(() => {
    if (initialBook?.id) {
      void loadSubcollections(initialBook.id);
    }
  }, [initialBook?.id, loadSubcollections]);

  useEffect(() => {
    const handleOffline = () => {
      setIsOffline(true);
      if (pdfUploadStateRef.current === 'uploading' && activePdfUploadRef.current) {
        const paused = activePdfUploadRef.current.pause();
        if (paused) {
          setPdfUploadState('paused');
          setPdfErrorMsg('انقطع الاتصال بالإنترنت. تم إيقاف الرفع مؤقتاً ويمكنك الاستئناف فور عودة الاتصال.');
        }
      }
    };
    const handleOnline = () => {
      setIsOffline(false);
      if (pdfUploadStateRef.current === 'paused') {
        setPdfErrorMsg(null);
        onToast('عاد الاتصال بالإنترنت. يمكنك الضغط على «استئناف الرفع» لإكمال رفع PDF.', 'info');
      }
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [onToast]);

  const missingPages = useMemo(() => {
    if (pages.length === 0) return [];
    const maxNum = Math.max(
      expectedPageCount || 0,
      pages[pages.length - 1]?.pageNumber ?? 0
    );
    const present = new Set(pages.map((p) => p.pageNumber));
    const gaps: number[] = [];
    for (let i = 1; i <= maxNum; i++) {
      if (!present.has(i)) gaps.push(i);
    }
    return gaps;
  }, [pages, expectedPageCount]);

  const parsedKeywords = useMemo(
    () =>
      keywordsText
        .split(/[,،]+/)
        .map((k) => k.trim())
        .filter(Boolean)
        .slice(0, 20),
    [keywordsText]
  );

  const handleSaveBook = async (
    overrideStatus?: CmsBookStatus,
    skipEmptyPagesConfirm = false
  ): Promise<CmsBookRecord | null> => {
    const safeId = sanitizeBookIdDraft(form.id);
    if (!safeId) {
      onToast('أدخل معرّفاً إنجليزياً صالحاً للكتاب (مثال: my-new-book).', 'error');
      setActiveTab('metadata');
      return null;
    }
    if (!form.title.trim()) {
      onToast('عنوان الكتاب مطلوب.', 'error');
      setActiveTab('metadata');
      return null;
    }
    if (!form.author.trim()) {
      onToast('اسم المؤلف مطلوب.', 'error');
      setActiveTab('metadata');
      return null;
    }

    const parsedPrice = Number(priceInput.trim().replace(',', '.'));
    const safePrice = Number.isFinite(parsedPrice)
      ? Math.max(0, Math.min(100000, parsedPrice))
      : 0;

    const nextStatus = overrideStatus ?? form.status;
    if (!canPublish && nextStatus === 'published' && form.status !== 'published') {
      onToast('لا تملك صلاحية النشر. احفظ الكتاب كمسودة ليراجعه المدير أو المالك.', 'error');
      return null;
    }
    if (!canArchiveOrDelete && (nextStatus === 'archived' || form.status === 'archived')) {
      onToast('أرشفة الكتب أو تعديل كتاب مؤرشف يتطلب صلاحية مدير أو المالك.', 'error');
      return null;
    }
    if (
      !canPublish &&
      form.status === 'published' &&
      nextStatus !== 'published'
    ) {
      onToast('لا تملك صلاحية تغيير حالة كتاب منشور. يتطلب هذا الإجراء صلاحية النشر أو مدير.', 'error');
      return null;
    }
    if (
      nextStatus === 'published' &&
      pages.length === 0 &&
      safeId !== 'the-impact-remains' &&
      !skipEmptyPagesConfirm
    ) {
      setConfirmPublishWithoutPages(true);
      return null;
    }
    setConfirmPublishWithoutPages(false);

    const parsedPromoPrice = promoPriceInput.trim()
      ? Number(promoPriceInput.trim().replace(',', '.'))
      : 0;
    const safePromoPrice = Number.isFinite(parsedPromoPrice)
      ? Math.max(0, Math.min(100000, parsedPromoPrice))
      : 0;

    setSaving(true);
    try {
      const effectiveIsPaid = canEditPricing ? form.isPaid : Boolean(initialBook?.isPaid ?? false);
      const effectivePrice = canEditPricing
        ? (effectiveIsPaid ? safePrice : 0)
        : (initialBook?.price ?? 0);
      const effectiveCurrency = canEditPricing
        ? form.currency
        : (initialBook?.currency ?? DEFAULT_CURRENCY);
      const effectiveWhatsapp = canEditPricing
        ? form.whatsappNumber
        : (initialBook?.whatsappNumber ?? '');
      const lockPromoPricing = effectiveIsPaid && !canEditPricing;
      const saved = await saveCatalogBook(
        actor,
        {
          ...form,
          isPaid: effectiveIsPaid,
          price: effectivePrice,
          currency: effectiveCurrency,
          whatsappNumber: effectiveWhatsapp,
          promoEnabled: lockPromoPricing ? Boolean(initialBook?.promoEnabled) : Boolean(form.promoEnabled),
          promoPrice: lockPromoPricing
            ? (initialBook?.promoPrice ?? 0)
            : (effectiveIsPaid ? safePromoPrice : 0),
          promoStartsAtMs: lockPromoPricing ? (initialBook?.promoStartsAtMs ?? 0) : (form.promoStartsAtMs ?? 0),
          promoEndsAtMs: lockPromoPricing ? (initialBook?.promoEndsAtMs ?? 0) : (form.promoEndsAtMs ?? 0),
          ...(isPaidLockedForActor && initialBook
            ? {
                pdfStoragePath: initialBook.pdfStoragePath,
                pdfUrl: initialBook.pdfUrl,
                pdfFilename: initialBook.pdfFilename,
                totalPages: initialBook.totalPages,
                printedPagesCount: initialBook.printedPagesCount,
              }
            : {
                totalPages: pages.length > 0 ? pages.length : form.totalPages,
                printedPagesCount:
                  form.printedPagesCount > 0 ? form.printedPagesCount : pages.length || form.totalPages,
              }),
          id: safeId,
          slug: sanitizeBookIdDraft(form.slug || safeId) || safeId,
          keywords: parsedKeywords,
          status: nextStatus,
        },
        isNew
      );
      setForm(saved);
      setPriceInput(String(saved.price ?? 0));
      lastObservedUpdatedAtRef.current = saved.updatedAtMs;
      setSavedSnapshot(
        buildDirtySnapshot(saved, String(saved.price ?? 0), promoPriceInput, keywordsText)
      );
      setIsNew(false);
      const savedCategoryName = (saved.category || '').trim();
      if (
        savedCategoryName &&
        canEdit &&
        !categories.some((c) => c.name.trim() === savedCategoryName)
      ) {
        const asciiSlug = savedCategoryName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 40);
        const catId = asciiSlug || `cat-${Date.now()}`;
        try {
          await saveCategory(
            actor,
            {
              id: catId,
              name: savedCategoryName,
              slug: catId,
              description: '',
              orderIndex: categories.length,
            },
            true
          );
        } catch {
          // Do not block book saving if category auto-registration fails.
        }
      }
      onSaved(saved);
      onToast(
        saved.status === 'published' && overrideStatus === 'published'
          ? 'تم نشر الكتاب وإتاحته في المكتبة.'
          : saved.status === 'archived'
          ? 'تمت أرشفة الكتاب وإخفاؤه من الرف العام.'
          : saved.status === 'coming-soon'
          ? 'تم حفظ الكتاب ضمن قسم الإصدارات القادمة (قريباً).'
          : saved.status === 'draft'
          ? 'تم حفظ الكتاب كمسودة.'
          : 'تم حفظ بيانات الكتاب بنجاح.',
        'success'
      );
      return saved;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر حفظ الكتاب.';
      onToast(msg.length > 240 ? 'تعذر الحفظ: تحقق من الصلاحيات أو البيانات المدخلة.' : msg, 'error');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const ensureBookSavedBeforeUpload = async (): Promise<CmsBookRecord | null> => {
    if (!isNew && form.id) return form;
    return handleSaveBook();
  };

  const handleCoverUpload = async (file: File | undefined) => {
    if (!file) return;
    if (coverUploadPct !== null) {
      onToast('يوجد غلاف قيد الرفع حالياً، انتظر حتى يكتمل.', 'info');
      return;
    }
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      onToast('يُسمح فقط بصور JPG أو PNG أو WebP للغلاف.', 'error');
      return;
    }
    if (file.size <= 0) {
      onToast('ملف صورة الغلاف فارغ أو تالف.', 'error');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      onToast('حجم صورة الغلاف يجب أن لا يتجاوز 15 ميجابايت.', 'error');
      return;
    }
    const saved = await ensureBookSavedBeforeUpload();
    if (!saved) return;

    const previousCoverPath = saved.coverStoragePath || '';
    const previousThumbPath = saved.coverThumbStoragePath || '';
    const stamp = Date.now();
    setCoverUploadPct(0);
    try {
      let mainCompressed;
      let thumbCompressed = null;
      if (autoGenerateThumbs) {
        const pair = await compressImageWithThumb(file, 'cover', 'cover-thumb');
        mainCompressed = pair.main;
        thumbCompressed = pair.thumb;
      } else {
        mainCompressed = await compressImageForUpload(file, 'cover');
      }

      const coverPath = buildCanonicalStoragePath({
        category: 'covers',
        entityId: saved.id,
        fileName: `cover-${stamp}.${mainCompressed.ext}`,
      });
      const coverPromise = uploadFileToStorage(
        coverPath,
        mainCompressed.blob,
        mainCompressed.contentType,
        (pct) => {
          setCoverUploadPct(pct);
        }
      ).promise;

      const thumbPromise = thumbCompressed
        ? uploadFileToStorage(
            buildCanonicalStoragePath({
              category: 'covers',
              entityId: saved.id,
              fileName: `thumb-${stamp}.${thumbCompressed.ext}`,
            }),
            thumbCompressed.blob,
            thumbCompressed.contentType
          ).promise.catch(() => null)
        : Promise.resolve(null);

      const [coverRes, thumbRes] = await Promise.all([coverPromise, thumbPromise]);
      const thumbUrl = thumbRes?.downloadUrl || coverRes.downloadUrl;
      const thumbPath = thumbRes?.storagePath || '';

      const updated: CmsBookRecord = {
        ...saved,
        coverUrl: coverRes.downloadUrl,
        coverStoragePath: coverRes.storagePath,
        coverThumbUrl: thumbUrl,
        coverThumbStoragePath: thumbPath,
      };
      const persisted = await saveCatalogBook(actor, updated, false);
      setForm(persisted);
      setConfirmRemoveCover(false);
      onSaved(persisted);
      let cleanupWarn = false;
      if (previousCoverPath && previousCoverPath !== coverRes.storagePath) {
        const res = await cleanupReplacedCoverPath(actor, previousCoverPath, coverRes.storagePath);
        if (!res.deleted && !res.skipped) cleanupWarn = true;
      }
      if (previousThumbPath && previousThumbPath !== thumbPath) {
        const res = await cleanupReplacedCoverPath(actor, previousThumbPath, thumbPath);
        if (!res.deleted && !res.skipped) cleanupWarn = true;
      }
      const savingsNote = formatCompressionStatsAr(mainCompressed);
      onToast(
        cleanupWarn
          ? `تم رفع الغلاف الجديد ${savingsNote}، لكن تعذر حذف الملف القديم من التخزين.`
          : `تم رفع الغلاف وتوليد الصورة المصغرة ${savingsNote}.`,
        cleanupWarn ? 'info' : 'success'
      );
    } catch (err) {
      const mapped = mapStorageUploadErrorAr(err, 'صورة الغلاف');
      onToast(mapped.message, mapped.canceled ? 'info' : 'error');
    } finally {
      setCoverUploadPct(null);
    }
  };

  const handleRemoveCover = async () => {
    if (removingCover || coverUploadPct !== null) return;
    const prevCover = {
      coverUrl: form.coverUrl,
      coverThumbUrl: form.coverThumbUrl,
      coverStoragePath: form.coverStoragePath,
      coverThumbStoragePath: form.coverThumbStoragePath,
    };
    const clearedFields = {
      coverUrl: '',
      coverThumbUrl: '',
      coverStoragePath: '',
      coverThumbStoragePath: '',
    };
    setConfirmRemoveCover(false);
    setForm((prev) => ({ ...prev, ...clearedFields }));

    if (isNew || !form.id) {
      onToast('تمت إزالة صورة الغلاف.', 'success');
      return;
    }

    setRemovingCover(true);
    try {
      const persisted = await saveCatalogBook(
        actor,
        { ...form, ...clearedFields },
        false
      );
      setForm(persisted);
      onSaved(persisted);

      let cleanupWarn = false;
      if (prevCover.coverStoragePath) {
        const res = await cleanupReplacedCoverPath(actor, prevCover.coverStoragePath, '');
        if (!res.deleted && !res.skipped) cleanupWarn = true;
      }
      if (prevCover.coverThumbStoragePath && prevCover.coverThumbStoragePath !== prevCover.coverStoragePath) {
        const res = await cleanupReplacedCoverPath(actor, prevCover.coverThumbStoragePath, '');
        if (!res.deleted && !res.skipped) cleanupWarn = true;
      }
      onToast(
        cleanupWarn
          ? 'تم حذف صورة الغلاف، لكن تعذر حذف الملف القديم من التخزين.'
          : 'تم حذف صورة الغلاف بنجاح.',
        cleanupWarn ? 'info' : 'success'
      );
    } catch (err) {
      setForm((prev) => ({ ...prev, ...prevCover }));
      const msg = err instanceof Error ? err.message : 'تعذر حذف صورة الغلاف.';
      onToast(msg, 'error');
    } finally {
      setRemovingCover(false);
    }
  };

  const handleBarcodeUpload = async (file: File | undefined) => {
    if (!file) return;
    if (barcodeUploadPct !== null) {
      onToast('يوجد باركود قيد الرفع حالياً، انتظر حتى يكتمل.', 'info');
      return;
    }
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      onToast('يُسمح فقط بصور JPG أو PNG أو WebP لباركود ISBN.', 'error');
      return;
    }
    if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
      onToast('حجم صورة الباركود يجب أن لا يتجاوز 5 ميجابايت.', 'error');
      return;
    }
    const saved = await ensureBookSavedBeforeUpload();
    if (!saved) return;

    const previousBarcodePath = saved.isbnBarcodeStoragePath || '';
    const stamp = Date.now();
    setBarcodeUploadPct(0);
    try {
      const compressed = await compressImageForUpload(file, 'barcode');
      const barcodePath = buildCanonicalStoragePath({
        category: 'covers',
        entityId: saved.id,
        fileName: `barcode-${stamp}.${compressed.ext}`,
      });
      const handle = uploadFileToStorage(
        barcodePath,
        compressed.blob,
        compressed.contentType,
        (pct) => {
          setBarcodeUploadPct(pct);
        }
      );
      const res = await handle.promise;
      const updated: CmsBookRecord = {
        ...saved,
        isbnBarcodeUrl: res.downloadUrl,
        isbnBarcodeStoragePath: res.storagePath,
      };
      const persisted = await saveCatalogBook(actor, updated, false);
      setForm(persisted);
      onSaved(persisted);
      if (previousBarcodePath && previousBarcodePath !== res.storagePath) {
        const del = await cleanupReplacedCoverPath(actor, previousBarcodePath, res.storagePath);
        if (!del.deleted && !del.skipped) {
          onToast('تم رفع الباركود الجديد، لكن تعذر حذف الصورة القديمة من التخزين.', 'info');
          return;
        }
      }
      onToast(
        `تم رفع صورة باركود ISBN ${formatCompressionStatsAr(compressed)}.`,
        'success'
      );
    } catch (err) {
      const mapped = mapStorageUploadErrorAr(err, 'صورة الباركود');
      onToast(mapped.message, mapped.canceled ? 'info' : 'error');
    } finally {
      setBarcodeUploadPct(null);
    }
  };

  const handleRemoveCustomBarcode = async () => {
    const oldPath = form.isbnBarcodeStoragePath || '';
    setForm((prev) => ({
      ...prev,
      isbnBarcodeUrl: '',
      isbnBarcodeStoragePath: '',
    }));
    if (!isNew && form.id) {
      try {
        const persisted = await saveCatalogBook(
          actor,
          { ...form, isbnBarcodeUrl: '', isbnBarcodeStoragePath: '' },
          false
        );
        setForm(persisted);
        onSaved(persisted);
        if (oldPath) {
          const cleanup = await cleanupReplacedCoverPath(actor, oldPath, '');
          if (!cleanup.deleted && !cleanup.skipped) {
            onToast('تمت إزالة صورة الباركود، لكن تعذر حذف الملف القديم من التخزين.', 'info');
            return;
          }
        }
        onToast('تمت إزالة صورة الباركود المخصصة والعودة للتوليد التلقائي.', 'success');
      } catch {
        onToast('تعذر حفظ إزالة صورة الباركود.', 'error');
      }
    }
  };

  const handlePdfUpload = async (file: File | undefined) => {
    if (isPaidLockedForActor) {
      onToast('رفع أو استبدال ملفات الكتب المدفوعة متاح للمالك الأساسي فقط.', 'error');
      return;
    }
    if (!file) return;
    if (pdfUploadState === 'uploading' || pdfUploadState === 'validating' || pdfUploadState === 'saving') {
      onToast('يوجد ملف PDF قيد الرفع حالياً. انتظر اكتماله أو قم بإلغائه أولاً.', 'info');
      return;
    }

    setPdfErrorMsg(null);
    const metaCheck = validatePdfMetadata({ name: file.name, type: file.type, size: file.size });
    if (!metaCheck.ok) {
      setPdfUploadState('error');
      setPdfErrorMsg(metaCheck.error || 'ملف PDF غير صالح.');
      onToast(metaCheck.error || 'ملف PDF غير صالح.', 'error');
      return;
    }

    lastPdfFileRef.current = file;
    setPdfTotalBytes(file.size);
    setPdfBytesTransferred(0);
    setPdfUploadState('validating');

    let detectedPages: number | null = null;
    try {
      const inspected = await inspectPdfFile(file);
      detectedPages = inspected.pageCount > 0 ? inspected.pageCount : null;
      setPdfDetectedPages(detectedPages);
      await destroyPdfDocument(inspected.doc);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر التحقق من بنية ملف PDF.';
      setPdfUploadState('error');
      setPdfErrorMsg(msg);
      onToast(msg, 'error');
      return;
    }

    // Automatic client-side PDF optimization (strictly fail-safe: preserves original on any issue)
    const pdfCompression = await compressPdfForUpload(file);
    const canUseOptimized =
      !pdfCompression.keptOriginal &&
      (!detectedPages || pdfCompression.pageCount === detectedPages);
    const uploadFile = canUseOptimized ? pdfCompression.file : file;
    const effectivePdfMetrics = canUseOptimized
      ? pdfCompression
      : computeCompressionMetrics(file.size, file.size, true);

    lastPdfFileRef.current = uploadFile;
    setPdfTotalBytes(uploadFile.size);

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      setPdfUploadState('error');
      setPdfErrorMsg('لا يوجد اتصال بالإنترنت حالياً. عند عودة الاتصال اضغط «إعادة المحاولة».');
      onToast('لا يوجد اتصال بالإنترنت لرفع ملف PDF.', 'error');
      return;
    }

    const saved = await ensureBookSavedBeforeUpload();
    if (!saved) {
      setPdfUploadState('idle');
      return;
    }

    const previousPdfPath = saved.pdfStoragePath || '';
    const stamp = Date.now();
    const pdfPath = buildSafePdfStoragePath(saved.id, stamp);
    const cleanFilename = sanitizePdfDownloadFilename(uploadFile.name, saved.slug || saved.id);

    setPdfUploadPct(0);
    setPdfUploadState('uploading');

    const handle = uploadFileToStorage(pdfPath, uploadFile, 'application/pdf', (pct, info) => {
      setPdfUploadPct(pct);
      if (info) {
        setPdfBytesTransferred(info.bytesTransferred);
        setPdfTotalBytes(info.totalBytes || uploadFile.size);
        if (info.state === 'paused') {
          setPdfUploadState('paused');
        } else if (info.state === 'running') {
          setPdfUploadState('uploading');
        }
      }
    });
    activePdfUploadRef.current = handle;

    try {
      const res = await handle.promise;
      setPdfUploadState('saving');

      const nextTotalPages =
        pages.length > 0 ? pages.length : detectedPages ?? saved.totalPages;
      const nextPrintedCount =
        saved.printedPagesCount > 0
          ? saved.printedPagesCount
          : detectedPages ?? nextTotalPages;

      const updated: CmsBookRecord = {
        ...saved,
        // Signed URLs are short-lived bearer credentials. Persist only the canonical path.
        pdfUrl: '',
        pdfStoragePath: res.storagePath,
        pdfFilename: cleanFilename,
        totalPages: nextTotalPages,
        printedPagesCount: nextPrintedCount,
      };
      const persisted = await saveCatalogBook(actor, updated, false);
      setForm(persisted);
      onSaved(persisted);
      if (detectedPages && detectedPages > 0) {
        setExpectedPageCount((prev) => Math.max(prev, detectedPages));
      }
      await writeAuditLog(
        actor,
        'pdf_uploaded',
        'book',
        saved.id,
        saved.title,
        `File: ${cleanFilename}, Size: ${formatBytesAr(uploadFile.size)}${
          effectivePdfMetrics.keptOriginal
            ? ''
            : ` (compressed -${effectivePdfMetrics.savedPercent}% from ${formatBytesAr(file.size)})`
        }${detectedPages ? `, Pages: ${detectedPages}` : ''}`
      );
      let oldPdfCleanupFailed = false;
      if (previousPdfPath && previousPdfPath !== res.storagePath) {
        const cleanup = await cleanupReplacedPdfPath(actor, previousPdfPath, res.storagePath);
        oldPdfCleanupFailed = !cleanup.deleted && !cleanup.skipped;
      }
      setPdfUploadPct(100);
      setPdfUploadState('success');
      setPdfErrorMsg(null);
      const pdfSavingsNote = formatCompressionStatsAr(effectivePdfMetrics);
      onToast(
        oldPdfCleanupFailed
          ? `تم رفع ملف PDF الجديد ${pdfSavingsNote}، لكن تعذر حذف النسخة القديمة من التخزين.`
          : detectedPages
            ? `تم رفع ملف PDF (${detectedPages} صفحة) ${pdfSavingsNote}.`
            : `تم رفع ملف PDF وربطه بالكتاب ${pdfSavingsNote}.`,
        oldPdfCleanupFailed ? 'info' : 'success'
      );
    } catch (err) {
      const mapped = mapStorageUploadErrorAr(err);
      if (mapped.canceled) {
        setPdfUploadState('canceled');
        setPdfErrorMsg(null);
        setPdfUploadPct(null);
        onToast(mapped.message, 'info');
      } else {
        setPdfUploadState('error');
        setPdfErrorMsg(mapped.message);
        onToast(mapped.message, 'error');
      }
    } finally {
      activePdfUploadRef.current = null;
    }
  };

  const handlePausePdfUpload = () => {
    if (!activePdfUploadRef.current) return;
    if (activePdfUploadRef.current.pause()) {
      setPdfUploadState('paused');
    }
  };

  const handleResumePdfUpload = () => {
    if (!activePdfUploadRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      onToast('لا يزال الاتصال بالإنترنت مقطوعاً.', 'error');
      return;
    }
    setPdfErrorMsg(null);
    if (activePdfUploadRef.current.resume()) {
      setPdfUploadState('uploading');
    }
  };

  const handleRemovePdfLink = async () => {
    if (isPaidLockedForActor) {
      onToast('إزالة أو تعديل ملفات الكتب المدفوعة متاح للمالك الأساسي فقط.', 'error');
      return;
    }
    if (removingPdf || (!form.pdfUrl && !form.pdfStoragePath)) return;
    setConfirmRemovePdf(false);
    setRemovingPdf(true);
    try {
      const saved = await ensureBookSavedBeforeUpload();
      if (!saved) return;
      const oldPath = saved.pdfStoragePath;
      const updated: CmsBookRecord = {
        ...saved,
        pdfUrl: '',
        pdfStoragePath: '',
        pdfFilename: '',
      };
      const persisted = await saveCatalogBook(actor, updated, false);
      setForm(persisted);
      onSaved(persisted);
      let oldPdfCleanupFailed = false;
      if (oldPath) {
        const cleanup = await cleanupReplacedPdfPath(actor, oldPath, '');
        oldPdfCleanupFailed = !cleanup.deleted && !cleanup.skipped;
      }
      lastPdfFileRef.current = null;
      setPdfUploadState('idle');
      setPdfUploadPct(null);
      setPdfDetectedPages(null);
      setPdfErrorMsg(null);
      onToast(
        oldPdfCleanupFailed
          ? 'تم حذف ملف PDF من الكتاب، لكن تعذر حذف النسخة القديمة من التخزين.'
          : 'تم حذف ملف PDF من الكتاب بنجاح.',
        oldPdfCleanupFailed ? 'info' : 'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تحديث بيانات الكتاب لحذف ملف PDF.';
      onToast(msg, 'error');
    } finally {
      setRemovingPdf(false);
    }
  };

  interface PreparedImageUpload {
    path: string;
    blob: Blob | File;
    contentType: string;
  }

  interface UploadedImageOutcome {
    storagePath: string;
    downloadUrl: string;
  }

  /**
   * Uploads a batch of image blobs (up to 50) efficiently:
   * - Prefers ONE `create-upload-urls` Edge Function call + parallel direct PUT uploads (concurrency 4).
   * - Safely falls back to bounded parallel FormData uploads (concurrency 3) if the deployed
   *   Edge Function has not yet been redeployed with `create-upload-urls`.
   * - Auth/RBAC failures (401/403) always throw immediately (fail closed).
   */
  const uploadPreparedImagesChunk = async (
    items: PreparedImageUpload[],
    options?: {
      shouldCancel?: () => boolean;
      signForPreview?: boolean;
      onItemComplete?: (index: number, outcome: UploadedImageOutcome) => void;
      onItemError?: (index: number, err: unknown) => void;
    }
  ): Promise<Map<number, UploadedImageOutcome>> => {
    const results = new Map<number, UploadedImageOutcome>();
    if (items.length === 0) return results;

    let useBatchDirect = batchSignedUploadSupportedRef.current !== false;
    let batchUrls: Array<{ signedUrl: string; storagePath: string }> | null = null;

    if (useBatchDirect) {
      const batchRes = await createBatchUploadUrls(
        items.map((it) => ({
          path: it.path,
          contentType: it.contentType,
          sizeBytes: it.blob.size,
        }))
      );
      if (batchRes.supported) {
        batchSignedUploadSupportedRef.current = true;
        batchUrls = batchRes.items.map((u) => ({
          signedUrl: u.signedUrl,
          storagePath: u.storagePath || u.path,
        }));
      } else {
        batchSignedUploadSupportedRef.current = false;
        useBatchDirect = false;
      }
    }

    const concurrency = useBatchDirect ? 4 : 3;
    let cursor = 0;
    const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (!options?.shouldCancel?.()) {
        const idx = cursor++;
        if (idx >= items.length) break;
        const item = items[idx];
        try {
          if (useBatchDirect && batchUrls) {
            const target = batchUrls[idx];
            await uploadBlobToSignedUrl(target.signedUrl, item.blob, item.contentType);
            const outcome: UploadedImageOutcome = {
              storagePath: target.storagePath,
              downloadUrl: '',
            };
            results.set(idx, outcome);
            options?.onItemComplete?.(idx, outcome);
          } else {
            const res = await uploadFileToStorage(item.path, item.blob, item.contentType).promise;
            const outcome: UploadedImageOutcome = {
              storagePath: res.storagePath,
              downloadUrl: res.downloadUrl,
            };
            results.set(idx, outcome);
            options?.onItemComplete?.(idx, outcome);
          }
        } catch (err) {
          options?.onItemError?.(idx, err);
        }
      }
    });
    await Promise.all(workers);

    if (useBatchDirect && options?.signForPreview !== false && results.size > 0) {
      const uploadedPaths = Array.from(results.values()).map((r) => r.storagePath);
      try {
        const signedMap = await signSupabaseReadUrls(uploadedPaths);
        results.forEach((outcome) => {
          outcome.downloadUrl = signedMap.get(outcome.storagePath) || '';
        });
      } catch {
        // Preview URLs are optional; canonical storagePath is already safely stored
      }
    }

    return results;
  };

  const handleConvertPdfToPages = async (skipReplaceConfirm = false) => {
    if (isPaidLockedForActor) {
      onToast('تحويل صفحات الكتب المدفوعة متاح للمالك الأساسي فقط.', 'error');
      return;
    }
    const localFile = lastPdfFileRef.current;
    const remoteUrl = form.pdfUrl.trim();
    const remoteStoragePath = form.pdfStoragePath.trim();
    if (!localFile && !remoteUrl && !remoteStoragePath) {
      onToast('ارفع ملف PDF أو أدخل رابطه أولاً قبل استخراج الصفحات.', 'error');
      return;
    }
    const saved = await ensureBookSavedBeforeUpload();
    if (!saved) return;

    if (pages.length > 0 && !skipReplaceConfirm) {
      setConfirmConvertReplace(true);
      return;
    }
    setConfirmConvertReplace(false);

    setConvertingPdf(true);
    cancelConvertRef.current = false;
    setConvertProgress({ done: 0, total: 0 });

    let localDocToDestroy: Awaited<ReturnType<typeof inspectPdfFile>>['doc'] | null = null;
    try {
      let pdfDoc;
      if (localFile) {
        const inspected = await inspectPdfFile(localFile);
        pdfDoc = inspected.doc;
        localDocToDestroy = inspected.doc;
      } else {
        const sourceUrl = remoteStoragePath
          ? await signSupabaseReadUrl(remoteStoragePath)
          : remoteUrl;
        if (!sourceUrl) {
          throw new Error('تعذر إنشاء رابط قراءة مؤقت لملف PDF. تحقق من صلاحية الوصول ثم أعد المحاولة.');
        }
        pdfDoc = await openPdfFromUrl(sourceUrl);
      }

      const total = pdfDoc.numPages;
      if (total <= 0) {
        throw new Error('ملف PDF لا يحتوي أي صفحات.');
      }
      setExpectedPageCount(total);
      setPdfDetectedPages(total);
      setConvertProgress({ done: 0, total });

      const stamp = Date.now();
      const nextPages: CmsBookPageRecord[] = [...pages];
      const existingPageIds = new Set<string>(pages.map((p) => p.id));
      let successCount = 0;
      let totalExtractedBytes = 0;

      // Chunk size of 20 pages -> at most 40 images per batch (safely under server limit of 50)
      const CHUNK_SIZE = 20;

      for (let chunkStart = 1; chunkStart <= total; chunkStart += CHUNK_SIZE) {
        if (cancelConvertRef.current) break;
        const chunkEnd = Math.min(total, chunkStart + CHUNK_SIZE - 1);

        // 1) Render each page ONCE on canvas with adaptive text/color WebP compression
        const renderedPages: Array<{
          pageNum: number;
          pageDocId: string;
          mainExt: 'webp' | 'jpg';
          mainSizeBytes: number;
          mainUploadIdx: number;
          thumbUploadIdx: number | null;
        }> = [];
        const uploadItems: PreparedImageUpload[] = [];

        for (let pageNum = chunkStart; pageNum <= chunkEnd; pageNum++) {
          if (cancelConvertRef.current) break;
          const { main, thumb } = await renderPdfPageWithThumb(pdfDoc, pageNum, {
            maxWidth: 1280,
            quality: 0.78,
            includeThumb: autoGenerateThumbs,
            thumbMaxWidth: 320,
            thumbQuality: 0.66,
            adaptive: true,
          });
          totalExtractedBytes += main.blob.size + (thumb?.blob.size || 0);
          const padded = String(pageNum).padStart(4, '0');
          const pageDocId = `p-${padded}`;
          const mainPath = buildCanonicalStoragePath({
            category: 'books',
            entityId: saved.id,
            subfolder: 'pages',
            fileName: `page-${padded}-${stamp}.${main.ext}`,
          });
          const mainUploadIdx = uploadItems.length;
          uploadItems.push({ path: mainPath, blob: main.blob, contentType: main.contentType });

          let thumbUploadIdx: number | null = null;
          if (thumb) {
            const thumbPath = buildCanonicalStoragePath({
              category: 'books',
              entityId: saved.id,
              subfolder: 'thumbs',
              fileName: `thumb-${padded}-${stamp}.${thumb.ext}`,
            });
            thumbUploadIdx = uploadItems.length;
            uploadItems.push({ path: thumbPath, blob: thumb.blob, contentType: thumb.contentType });
          }

          renderedPages.push({
            pageNum,
            pageDocId,
            mainExt: main.ext,
            mainSizeBytes: main.blob.size,
            mainUploadIdx,
            thumbUploadIdx,
          });
        }

        if (renderedPages.length === 0) break;

        // 2) Upload all rendered images in this chunk in ONE auth batch + bounded parallel PUTs
        let chunkCompletedPages = 0;
        let fatalUploadErr: unknown = null;
        const uploadedMainSet = new Set<number>();

        const uploadResults = await uploadPreparedImagesChunk(uploadItems, {
          shouldCancel: () => cancelConvertRef.current,
          signForPreview: true,
          onItemComplete: (idx) => {
            if (renderedPages.some((p) => p.mainUploadIdx === idx)) {
              uploadedMainSet.add(idx);
              chunkCompletedPages = uploadedMainSet.size;
              setConvertProgress({
                done: Math.min(total, successCount + chunkCompletedPages),
                total,
              });
            }
          },
          onItemError: (idx, err) => {
            if (renderedPages.some((p) => p.mainUploadIdx === idx) && !fatalUploadErr) {
              fatalUploadErr = err;
            }
          },
        });

        // 3) Batch-write metadata to Firestore (0 per-page getDoc reads, 1 writeBatch commit)
        const batchRecords: Array<Omit<CmsBookPageRecord, 'createdAtMs' | 'updatedAtMs'>> = [];
        for (const p of renderedPages) {
          const mainOut = uploadResults.get(p.mainUploadIdx);
          if (!mainOut) continue;
          const thumbOut = p.thumbUploadIdx !== null ? uploadResults.get(p.thumbUploadIdx) : undefined;
          batchRecords.push({
            id: p.pageDocId,
            bookId: saved.id,
            pageNumber: p.pageNum,
            imageUrl: mainOut.downloadUrl,
            thumbUrl: thumbOut?.downloadUrl || mainOut.downloadUrl,
            storagePath: mainOut.storagePath,
            thumbStoragePath: thumbOut?.storagePath || '',
            fileName: `pdf-page-${String(p.pageNum).padStart(4, '0')}.${p.mainExt}`,
            sizeBytes: p.mainSizeBytes,
          });
        }

        if (batchRecords.length > 0) {
          await upsertBookPagesBatch(actor, saved.id, batchRecords, existingPageIds);
          const nowMs = Date.now();
          for (const record of batchRecords) {
            existingPageIds.add(record.id);
            const fullRec: CmsBookPageRecord = {
              ...record,
              createdAtMs: nowMs,
              updatedAtMs: nowMs,
            };
            const idx = nextPages.findIndex((x) => x.id === record.id);
            if (idx >= 0) nextPages[idx] = fullRec;
            else nextPages.push(fullRec);
          }
          successCount += batchRecords.length;
          setConvertProgress({ done: Math.min(total, successCount), total });
        }

        if (fatalUploadErr && batchRecords.length < renderedPages.length) {
          throw fatalUploadErr;
        }
      }

      nextPages.sort((a, b) => a.pageNumber - b.pageNumber);
      setPages(nextPages);

      if (successCount > 0) {
        const updatedBook = await saveCatalogBook(
          actor,
          {
            ...form,
            ...saved,
            totalPages: nextPages.length,
            printedPagesCount:
              saved.printedPagesCount > 0 ? saved.printedPagesCount : nextPages.length,
            coverUrl:
              form.coverUrl ||
              saved.coverUrl ||
              (!saved.isPaid ? nextPages[0]?.imageUrl || '' : ''),
            coverThumbUrl:
              form.coverThumbUrl ||
              saved.coverThumbUrl ||
              (!saved.isPaid ? nextPages[0]?.thumbUrl || '' : ''),
          },
          false
        );
        setForm(updatedBook);
        onSaved(updatedBook);
        await writeAuditLog(
          actor,
          'pdf_pages_converted',
          'book',
          saved.id,
          saved.title,
          `Converted ${successCount}/${total} PDF pages to adaptive WebP images (${formatBytesAr(totalExtractedBytes)})`
        );
        onToast(
          cancelConvertRef.current
            ? `تم إيقاف التحويل بعد حفظ ${successCount} من أصل ${total} صفحة.`
            : `تم تحويل وضغط ${successCount} صفحة تلقائياً (الحجم الكلي: ${formatBytesAr(totalExtractedBytes)}).`,
          'success'
        );
      }
    } catch (err) {
      const mapped = mapStorageUploadErrorAr(err);
      const msg =
        mapped.code && mapped.code.startsWith('storage/')
          ? mapped.message
          : err instanceof Error
          ? err.message
          : 'تعذر استخراج صفحات PDF.';
      onToast(msg, 'error');
    } finally {
      await destroyPdfDocument(localDocToDestroy);
      setConvertingPdf(false);
    }
  };

  const handleBatchPagesUpload = async (fileList: FileList | null) => {
    if (isPaidLockedForActor) {
      onToast('رفع صفحات الكتب المدفوعة متاح للمالك الأساسي فقط.', 'error');
      return;
    }
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).filter((f) => /^image\/(jpeg|png|webp)$/i.test(f.type));
    if (files.length === 0) {
      onToast('لم يتم اختيار صور صالحة (JPG / PNG / WebP).', 'error');
      return;
    }
    const saved = await ensureBookSavedBeforeUpload();
    if (!saved) return;

    // Sort naturally by numeric filename (page-2 before page-10)
    const sortedFiles = [...files].sort((a, b) => naturalCompareFilenames(a.name, b.name));
    const existingMax = pages.reduce((m, p) => Math.max(m, p.pageNumber), 0);

    const queue: UploadQueueItem[] = sortedFiles.map((f, idx) => {
      const hint = extractPageNumberHint(f.name);
      const targetNum =
        pages.length === 0 && hint !== null ? hint : existingMax + idx + 1;
      return {
        id: `q-${Date.now()}-${idx}`,
        fileName: f.name,
        pageNumber: targetNum,
        status: 'pending',
        progress: 0,
      };
    });

    setUploadQueue(queue);
    setBatchUploading(true);
    cancelBatchRef.current = false;

    let uploadedCount = 0;
    let totalOriginalBytes = 0;
    let totalCompressedBytes = 0;
    const nextPages = [...pages];
    const existingPageIds = new Set<string>(pages.map((p) => p.id));
    const CHUNK_SIZE = 20;

    for (let start = 0; start < sortedFiles.length; start += CHUNK_SIZE) {
      if (cancelBatchRef.current) break;
      const end = Math.min(sortedFiles.length, start + CHUNK_SIZE);
      const stamp = Date.now();

      const validEntries: Array<{
        file: File;
        item: UploadQueueItem;
        pageDocId: string;
        mainSizeBytes: number;
        mainUploadIdx: number;
        thumbUploadIdx: number | null;
      }> = [];
      const uploadItems: PreparedImageUpload[] = [];
      const chunkQueueIds = new Set<string>();

      for (let i = start; i < end; i++) {
        const file = sortedFiles[i];
        const item = queue[i];
        if (file.size > 15 * 1024 * 1024) {
          setUploadQueue((prev) =>
            prev.map((q) =>
              q.id === item.id ? { ...q, status: 'error', error: 'تجاوز 15 ميجابايت' } : q
            )
          );
          continue;
        }
        chunkQueueIds.add(item.id);
      }

      if (chunkQueueIds.size > 0) {
        setUploadQueue((prev) =>
          prev.map((q) => (chunkQueueIds.has(q.id) ? { ...q, status: 'uploading', progress: 5 } : q))
        );
      }

      // Single-decode compression for main page + thumbnail in bounded parallel (avoids RAM spikes)
      const compressedMap = new Map<
        number,
        {
          mainBlob: Blob;
          mainType: string;
          mainExt: string;
          thumbBlob: Blob | null;
          thumbType: string;
          thumbExt: string;
        }
      >();
      let cCursor = start;
      await Promise.all(
        Array.from({ length: Math.min(3, end - start) }, async () => {
          while (!cancelBatchRef.current) {
            const i = cCursor++;
            if (i >= end) break;
            const file = sortedFiles[i];
            if (file.size > 15 * 1024 * 1024) continue;
            try {
              if (autoGenerateThumbs) {
                const pair = await compressImageWithThumb(file, 'page', 'page-thumb');
                compressedMap.set(i, {
                  mainBlob: pair.main.blob,
                  mainType: pair.main.contentType,
                  mainExt: pair.main.ext,
                  thumbBlob: pair.thumb.blob,
                  thumbType: pair.thumb.contentType,
                  thumbExt: pair.thumb.ext,
                });
              } else {
                const single = await compressImageForUpload(file, 'page');
                compressedMap.set(i, {
                  mainBlob: single.blob,
                  mainType: single.contentType,
                  mainExt: single.ext,
                  thumbBlob: null,
                  thumbType: '',
                  thumbExt: '',
                });
              }
            } catch {
              const fallbackExt =
                file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
              compressedMap.set(i, {
                mainBlob: file,
                mainType: file.type,
                mainExt: fallbackExt,
                thumbBlob: null,
                thumbType: '',
                thumbExt: '',
              });
            }
          }
        })
      );

      for (let i = start; i < end; i++) {
        const file = sortedFiles[i];
        const item = queue[i];
        if (file.size > 15 * 1024 * 1024) continue;
        const prepared = compressedMap.get(i);
        if (!prepared) continue;
        const padded = String(item.pageNumber).padStart(4, '0');
        const pageDocId = `p-${padded}`;
        const mainPath = buildCanonicalStoragePath({
          category: 'books',
          entityId: saved.id,
          subfolder: 'pages',
          fileName: `page-${padded}-${stamp}.${prepared.mainExt}`,
        });
        const mainUploadIdx = uploadItems.length;
        uploadItems.push({
          path: mainPath,
          blob: prepared.mainBlob,
          contentType: prepared.mainType,
        });

        let thumbUploadIdx: number | null = null;
        if (prepared.thumbBlob) {
          const thumbPath = buildCanonicalStoragePath({
            category: 'books',
            entityId: saved.id,
            subfolder: 'thumbs',
            fileName: `thumb-${padded}-${stamp}.${prepared.thumbExt}`,
          });
          thumbUploadIdx = uploadItems.length;
          uploadItems.push({
            path: thumbPath,
            blob: prepared.thumbBlob,
            contentType: prepared.thumbType,
          });
        }

        validEntries.push({
          file,
          item,
          pageDocId,
          mainSizeBytes: prepared.mainBlob.size,
          mainUploadIdx,
          thumbUploadIdx,
        });
      }

      if (validEntries.length === 0) continue;

      const mainIdxToItem = new Map<number, UploadQueueItem>();
      for (const e of validEntries) {
        mainIdxToItem.set(e.mainUploadIdx, e.item);
      }

      let uploadResults = new Map<number, UploadedImageOutcome>();
      try {
        uploadResults = await uploadPreparedImagesChunk(uploadItems, {
          shouldCancel: () => cancelBatchRef.current,
          signForPreview: true,
          onItemComplete: (idx) => {
            const qItem = mainIdxToItem.get(idx);
            if (qItem) {
              setUploadQueue((prev) =>
                prev.map((q) => (q.id === qItem.id ? { ...q, status: 'done', progress: 100 } : q))
              );
            }
          },
          onItemError: (idx, err) => {
            const qItem = mainIdxToItem.get(idx);
            if (qItem) {
              const message = err instanceof Error ? err.message : 'فشل الرفع';
              setUploadQueue((prev) =>
                prev.map((q) =>
                  q.id === qItem.id ? { ...q, status: 'error', error: message.slice(0, 80) } : q
                )
              );
            }
          },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'فشل الرفع';
        setUploadQueue((prev) =>
          prev.map((q) =>
            chunkQueueIds.has(q.id) ? { ...q, status: 'error', error: message.slice(0, 80) } : q
          )
        );
        continue;
      }

      const batchRecords: Array<Omit<CmsBookPageRecord, 'createdAtMs' | 'updatedAtMs'>> = [];
      for (const entry of validEntries) {
        const mainOut = uploadResults.get(entry.mainUploadIdx);
        if (!mainOut) continue;
        totalOriginalBytes += entry.file.size;
        totalCompressedBytes += entry.mainSizeBytes;
        const thumbOut =
          entry.thumbUploadIdx !== null ? uploadResults.get(entry.thumbUploadIdx) : undefined;
        batchRecords.push({
          id: entry.pageDocId,
          bookId: saved.id,
          pageNumber: entry.item.pageNumber,
          imageUrl: mainOut.downloadUrl,
          thumbUrl: thumbOut?.downloadUrl || mainOut.downloadUrl,
          storagePath: mainOut.storagePath,
          thumbStoragePath: thumbOut?.storagePath || '',
          fileName: entry.file.name.slice(0, 180),
          sizeBytes: entry.mainSizeBytes,
        });
      }

      if (batchRecords.length > 0) {
        try {
          await upsertBookPagesBatch(actor, saved.id, batchRecords, existingPageIds);
          const nowMs = Date.now();
          for (const record of batchRecords) {
            existingPageIds.add(record.id);
            const fullRec: CmsBookPageRecord = {
              ...record,
              createdAtMs: nowMs,
              updatedAtMs: nowMs,
            };
            const existingIdx = nextPages.findIndex((p) => p.id === record.id);
            if (existingIdx >= 0) nextPages[existingIdx] = fullRec;
            else nextPages.push(fullRec);
          }
          uploadedCount += batchRecords.length;
        } catch (err) {
          const message = err instanceof Error ? err.message : 'فشل حفظ بيانات الصفحات';
          const savedIds = new Set(batchRecords.map((r) => r.id));
          const failedQueueIds = new Set(
            validEntries.filter((e) => savedIds.has(e.pageDocId)).map((e) => e.item.id)
          );
          setUploadQueue((prev) =>
            prev.map((q) =>
              failedQueueIds.has(q.id) ? { ...q, status: 'error', error: message.slice(0, 80) } : q
            )
          );
        }
      }
    }

    nextPages.sort((a, b) => a.pageNumber - b.pageNumber);
    setPages(nextPages);
    setBatchUploading(false);

    if (uploadedCount > 0) {
      const batchMetrics = computeCompressionMetrics(
        totalOriginalBytes,
        totalCompressedBytes,
        totalCompressedBytes >= totalOriginalBytes
      );
      const updatedBook = await saveCatalogBook(
        actor,
        {
          ...saved,
          totalPages: nextPages.length,
          printedPagesCount: saved.printedPagesCount || nextPages.length,
          coverUrl:
            saved.coverUrl || (!saved.isPaid ? nextPages[0]?.imageUrl || '' : ''),
          coverThumbUrl:
            saved.coverThumbUrl || (!saved.isPaid ? nextPages[0]?.thumbUrl || '' : ''),
        },
        false
      );
      setForm(updatedBook);
      onSaved(updatedBook);
      await writeAuditLog(
        actor,
        'pages_uploaded',
        'book',
        saved.id,
        saved.title,
        `Uploaded ${uploadedCount}/${sortedFiles.length} pages (${formatBytesAr(totalOriginalBytes)} -> ${formatBytesAr(totalCompressedBytes)}, -${batchMetrics.savedPercent}%)`
      );
      onToast(
        `تم رفع ${uploadedCount} صفحة من أصل ${sortedFiles.length} ${formatCompressionStatsAr(batchMetrics)}.`,
        'success'
      );
    } else {
      onToast('فشل رفع الصفحات. تحقق من إعدادات Supabase Storage ودالة library-storage.', 'error');
    }
  };

  const handleReplaceSinglePage = async (page: CmsBookPageRecord, file: File | undefined) => {
    if (isPaidLockedForActor) {
      onToast('استبدال صفحات الكتب المدفوعة متاح للمالك الأساسي فقط.', 'error');
      return;
    }
    if (!file || !form.id) return;
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      onToast('صيغة الصورة غير مدعومة.', 'error');
      return;
    }
    try {
      const stamp = Date.now();
      const padded = String(page.pageNumber).padStart(4, '0');
      let mainCompressed;
      let thumbCompressed = null;
      if (autoGenerateThumbs) {
        const pair = await compressImageWithThumb(file, 'page', 'page-thumb');
        mainCompressed = pair.main;
        thumbCompressed = pair.thumb;
      } else {
        mainCompressed = await compressImageForUpload(file, 'page');
      }

      const storagePath = buildCanonicalStoragePath({
        category: 'books',
        entityId: form.id,
        subfolder: 'pages',
        fileName: `page-${padded}-${stamp}.${mainCompressed.ext}`,
      });
      const mainUploadPromise = uploadFileToStorage(
        storagePath,
        mainCompressed.blob,
        mainCompressed.contentType
      ).promise;
      const thumbUploadPromise = thumbCompressed
        ? uploadFileToStorage(
            buildCanonicalStoragePath({
              category: 'books',
              entityId: form.id,
              subfolder: 'thumbs',
              fileName: `thumb-${padded}-${stamp}.${thumbCompressed.ext}`,
            }),
            thumbCompressed.blob,
            thumbCompressed.contentType
          ).promise.catch(() => null)
        : Promise.resolve(null);
      const [res, tRes] = await Promise.all([mainUploadPromise, thumbUploadPromise]);
      const thumbUrl = tRes?.downloadUrl || res.downloadUrl;
      const thumbStoragePath = tRes?.storagePath || '';

      const nextPageRecord: CmsBookPageRecord = {
        ...page,
        imageUrl: res.downloadUrl,
        thumbUrl,
        storagePath: res.storagePath,
        thumbStoragePath,
        fileName: file.name.slice(0, 180),
        sizeBytes: mainCompressed.blob.size,
        updatedAtMs: Date.now(),
      };
      await upsertBookPage(actor, nextPageRecord, { knownExists: true });
      setPages((prev) => prev.map((p) => (p.id === page.id ? nextPageRecord : p)));
      const cleanupResults = await cleanupReplacedPagePaths(
        actor,
        page.storagePath,
        page.thumbStoragePath,
        res.storagePath,
        thumbStoragePath
      );
      const cleanupFailed = cleanupResults.some((r) => !r.deleted && !r.skipped);
      const savingsNote = formatCompressionStatsAr(mainCompressed);
      onToast(
        cleanupFailed
          ? `تم استبدال الصفحة ${page.pageNumber} ${savingsNote}، لكن تعذر حذف الملف القديم من التخزين.`
          : `تم استبدال الصفحة ${page.pageNumber} ${savingsNote}.`,
        cleanupFailed ? 'info' : 'success'
      );
    } catch (err) {
      const mapped = mapStorageUploadErrorAr(err, 'صورة الصفحة');
      onToast(mapped.message, mapped.canceled ? 'info' : 'error');
    }
  };

  const handleDeleteSinglePage = async (page: CmsBookPageRecord) => {
    if (isPaidLockedForActor) {
      onToast('حذف صفحات الكتب المدفوعة متاح للمالك الأساسي فقط.', 'error');
      return;
    }
    setPendingDeletePageId(null);
    try {
      await deleteBookPage(actor, form.id, page);
      const remaining = pages.filter((p) => p.id !== page.id);
      setPages(remaining);
      onToast(`تم حذف الصفحة ${page.pageNumber}.`, 'success');
    } catch {
      onToast('تعذر حذف الصفحة.', 'error');
    }
  };

  const handleDeleteAllPages = async () => {
    if (isPaidLockedForActor) {
      onToast('حذف صفحات الكتب المدفوعة متاح للمالك الأساسي فقط.', 'error');
      return;
    }
    if (deletingAllPages || batchUploading || convertingPdf || pages.length === 0 || !form.id) return;
    setConfirmDeleteAllPages(false);
    setDeletingAllPages(true);
    setDeletePagesProgress({ done: 0, total: pages.length });
    try {
      const result = await deleteAllBookPages(actor, form.id, pages, (done, total) => {
        setDeletePagesProgress({ done, total });
      });
      setPages([]);
      setPreviewPage(null);
      onToast(
        result.failedStorageDeletes > 0
          ? `تم حذف ${result.deletedPages} صفحة، لكن تعذر حذف ${result.failedStorageDeletes} ملف من التخزين.`
          : `تم حذف جميع الصفحات (${result.deletedPages} صفحة) بنجاح.`,
        result.failedStorageDeletes > 0 ? 'info' : 'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر حذف جميع الصفحات.';
      onToast(msg, 'error');
      await loadSubcollections(form.id);
    } finally {
      setDeletingAllPages(false);
      setDeletePagesProgress(null);
    }
  };

  const handleMovePage = async (index: number, direction: -1 | 1) => {
    if (isPaidLockedForActor) {
      onToast('إعادة ترتيب صفحات الكتب المدفوعة متاحة للمالك الأساسي فقط.', 'error');
      return;
    }
    const target = index + direction;
    if (target < 0 || target >= pages.length) return;
    const reordered = [...pages];
    const temp = reordered[index];
    reordered[index] = reordered[target];
    reordered[target] = temp;
    const renumbered = reordered.map((p, idx) => ({ ...p, pageNumber: idx + 1 }));
    setPages(renumbered);
    try {
      await reorderBookPages(actor, form.id, renumbered);
      onToast('تم تحديث ترتيب الصفحات.', 'success');
    } catch {
      onToast('تعذر حفظ الترتيب الجديد.', 'error');
    }
  };

  const handleSaveChapter = async () => {
    if (isPaidLockedForActor) {
      onToast('تعديل فهرس الكتب المدفوعة متاح للمالك الأساسي فقط.', 'error');
      return;
    }
    if (!chapterTitle.trim()) {
      onToast('أدخل عنوان الفصل.', 'error');
      return;
    }
    const saved = await ensureBookSavedBeforeUpload();
    if (!saved) return;
    setSavingChapter(true);
    try {
      const isNewChapter = !editingChapterId;
      const chapterId = editingChapterId || `ch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const existingIdx = chapters.findIndex((c) => c.id === chapterId);
      const orderIndex = existingIdx >= 0 ? existingIdx : chapters.length;
      await saveBookChapter(
        actor,
        saved.id,
        {
          id: chapterId,
          title: chapterTitle.trim(),
          pdfPage: Math.max(1, Math.min(2000, chapterPdfPage || 1)),
          printedPage: Math.max(0, Math.min(2000, chapterPrintedPage || 0)),
          section: chapterSection,
          orderIndex,
        },
        isNewChapter
      );
      setEditingChapterId(null);
      setChapterTitle('');
      setChapterPdfPage(1);
      setChapterPrintedPage(0);
      setChapterSection('chapter');
      await loadSubcollections(saved.id);
      onToast(isNewChapter ? 'تمت إضافة الفصل للفهرس.' : 'تم تحديث الفصل.', 'success');
    } catch {
      onToast('تعذر حفظ الفصل.', 'error');
    } finally {
      setSavingChapter(false);
    }
  };

  const handleMoveChapter = async (index: number, direction: -1 | 1) => {
    if (isPaidLockedForActor) {
      onToast('إعادة ترتيب فهرس الكتب المدفوعة متاحة للمالك الأساسي فقط.', 'error');
      return;
    }
    const target = index + direction;
    if (target < 0 || target >= chapters.length) return;
    const reordered = [...chapters];
    const tmp = reordered[index];
    reordered[index] = reordered[target];
    reordered[target] = tmp;
    const indexed = reordered.map((c, idx) => ({ ...c, orderIndex: idx }));
    setChapters(indexed);
    try {
      await reorderBookChapters(actor, form.id, indexed);
      onToast('تم تحديث ترتيب الفهرس.', 'success');
    } catch {
      onToast('تعذر حفظ ترتيب الفهرس.', 'error');
    }
  };

  const handleDeleteChapter = async (ch: CmsChapterRecord) => {
    if (isPaidLockedForActor) {
      onToast('حذف فصول الكتب المدفوعة متاح للمالك الأساسي فقط.', 'error');
      return;
    }
    setPendingDeleteChapterId(null);
    try {
      await deleteBookChapter(actor, form.id, ch.id, ch.title);
      setChapters((prev) => prev.filter((c) => c.id !== ch.id));
      onToast('تم حذف الفصل.', 'success');
    } catch {
      onToast('تعذر حذف الفصل.', 'error');
    }
  };

  const handleOpenPreview = () => {
    const entry = convertCmsBookToLibraryEntry(form, pages, chapters);
    onPreviewBook(entry);
  };

  const shareUrl = form.id ? buildBookShareUrl(form.slug || form.id) : '';

  return (
    <div className="w-full max-w-full min-w-0 space-y-4 overflow-x-hidden pb-24 sm:space-y-6 md:pb-0">
      {/* Top sticky action bar */}
      <div
        ref={topBarRef}
        className="luxury-panel brass-hairline-top flex min-w-0 flex-col gap-3 rounded-2xl p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-6 sm:py-3.5"
      >
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={onBack}
            className="icon-btn h-9 w-9 shrink-0 rounded-xl"
            aria-label="العودة لقائمة الكتب"
          >
            <ArrowRight className="h-4 w-4" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-bold text-[var(--ink)] sm:text-lg">
              {isNew ? 'إضافة كتاب جديد' : `تعديل: ${form.title || form.id}`}
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--ink-muted)] sm:text-xs">
              <span className="inline-flex shrink-0 items-center rounded-md border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2 py-0.5 font-medium text-[var(--ink)]">
                {STATUS_LABELS_AR[form.status]}
              </span>
              {form.id && <span dir="ltr" className="truncate max-w-[160px] sm:max-w-none">{form.id}</span>}
              {pages.length > 0 && <span className="shrink-0">• {pages.length} صفحة</span>}
            </div>
          </div>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {!isNew && (
            <button
              type="button"
              onClick={handleOpenPreview}
              className="inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-medium text-[var(--ink)] transition hover:border-[var(--border-strong)] sm:flex-none sm:px-3.5"
            >
              <Eye className="h-3.5 w-3.5 shrink-0" />
              <span className="sm:whitespace-nowrap">معاينة</span>
              <span className="hidden sm:inline">القارئ</span>
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => void handleSaveBook()}
              disabled={saving}
              className="inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-2 text-xs font-semibold text-[var(--accent)] transition hover:opacity-90 disabled:opacity-60 sm:flex-none sm:whitespace-nowrap sm:px-3.5"
            >
              <Save className="h-3.5 w-3.5 shrink-0" />
              {saving ? 'جارٍ الحفظ...' : 'حفظ التغييرات'}
            </button>
          )}
          {canPublish &&
            (form.status !== 'published' ? (
              <button
                type="button"
                onClick={() => void handleSaveBook('published')}
                disabled={saving}
                className="admin-btn-primary w-full justify-center sm:w-auto sm:whitespace-nowrap"
              >
                <BookOpen className="h-3.5 w-3.5 shrink-0" />
                نشر في المكتبة
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSaveBook('draft')}
                disabled={saving}
                className="admin-btn min-w-0 flex-1 justify-center sm:flex-none sm:whitespace-nowrap"
              >
                إرجاع لمسودة
              </button>
            ))}
          {!isNew && canArchiveOrDelete && (
            <div className="flex shrink-0 items-center gap-1.5">
              {form.status !== 'archived' && (
                <button
                  type="button"
                  onClick={() => void handleSaveBook('archived')}
                  disabled={saving}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-hairline)] text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  title="أرشفة الكتاب"
                  aria-label="أرشفة الكتاب"
                >
                  <Archive className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onRequestDelete(form, pages.length, chapters.length)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-red-600/30 bg-red-500/8 text-xs text-red-700 hover:bg-red-500/15 dark:text-red-400"
                title="حذف الكتاب"
                aria-label="حذف الكتاب"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {confirmPublishWithoutPages && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-amber-600/35 bg-amber-500/10 px-4 py-3 text-xs text-[var(--ink)] sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>هذا الكتاب لا يحتوي صفحات مرفوعة بعد. هل تريد نشره ككتاب متاح رغم ذلك؟</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveBook('published', true)}
              className="rounded-xl bg-amber-600 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-amber-700 disabled:opacity-60"
            >
              تأكيد النشر
            </button>
            <button
              type="button"
              onClick={() => setConfirmPublishWithoutPages(false)}
              className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-1.5 text-[11px] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              إلغاء
            </button>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="quiet-scroll flex w-full max-w-full min-w-0 gap-1.5 overflow-x-auto border-b border-[var(--border-hairline)] pb-2 sm:flex-wrap sm:gap-2">
        {(
          [
            { id: 'metadata', label: 'البيانات الأساسية', icon: FileText },
            { id: 'assets', label: 'الغلاف وملف PDF', icon: ImageIcon },
            { id: 'pages', label: `الصفحات (${pages.length})`, icon: Layers },
            { id: 'chapters', label: `الفهرس (${chapters.length})`, icon: List },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-semibold transition sm:px-4 ${
                active
                  ? 'bg-[var(--accent)] text-white shadow-sm'
                  : 'text-[var(--ink-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: METADATA */}
      {activeTab === 'metadata' && (
        <div className="grid w-full min-w-0 gap-4 sm:gap-5 lg:grid-cols-3">
          <div className="luxury-panel min-w-0 space-y-4 overflow-hidden rounded-2xl p-3.5 sm:p-5 lg:col-span-2">
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  عنوان الكتاب *
                </label>
                <input
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="مثال: يبقى الأثر"
                  className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  العنوان الفرعي
                </label>
                <input
                  value={form.subtitle}
                  onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                  placeholder="وصف مختصر يظهر أسفل العنوان"
                  className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  المعرّف البرمجي (Book ID / Slug) *
                </label>
                <input
                  dir="ltr"
                  disabled={!isNew}
                  value={form.id}
                  onChange={(e) => {
                    const clean = sanitizeBookIdDraft(e.target.value);
                    setForm({ ...form, id: clean, slug: clean });
                  }}
                  placeholder="e.g. memories-of-journalism"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:opacity-60"
                />
                <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                  أحرف إنجليزية وأرقام وشرطة (-) فقط، ويُستخدم في الرابط المباشر للكتاب.
                </p>
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  اسم المؤلف *
                </label>
                <input
                  list="cms-authors-list"
                  value={form.author}
                  onChange={(e) => setForm({ ...form, author: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
                <datalist id="cms-authors-list">
                  {authors.map((a) => (
                    <option key={a.id} value={a.name} />
                  ))}
                </datalist>
                {(() => {
                  const matchedAuthor = authors.find(
                    (a) => a.name.trim() === form.author.trim()
                  );
                  if (matchedAuthor) {
                    return (
                      <p className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                        مرتبط بسيرة المؤلف ({matchedAuthor.bio ? 'مع سيرة' : 'بدون سيرة'}
                        {matchedAuthor.photoUrl ? ' وصورة' : ''}) — تظهر في بيانات الكتاب للقراء.
                      </p>
                    );
                  }
                  if (form.author.trim()) {
                    return (
                      <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                        أضف هذا المؤلف في قسم «المؤلفون» لعرض صورته وسيرته داخل بيانات الكتاب.
                      </p>
                    );
                  }
                  return null;
                })()}
                {(() => {
                  const author = authors.find(
                    (a) => a.name.trim() === form.author.trim()
                  );
                  return author?.whatsappNumber ? (
                    <p dir="ltr" className="mt-2 text-[11px] text-[var(--ink-muted)] text-right">
                      رقم واتساب المؤلف الافتراضي: {author.whatsappNumber}
                    </p>
                  ) : null;
                })()}
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  التصنيف
                </label>
                <input
                  list="cms-categories-list"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
                <datalist id="cms-categories-list">
                  {categories.map((c) => (
                    <option key={c.id} value={c.name} />
                  ))}
                </datalist>
                {form.category.trim() && (
                  <p
                    className={`mt-1 text-[11px] ${
                      categories.some((c) => c.name.trim() === form.category.trim())
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {categories.some((c) => c.name.trim() === form.category.trim())
                      ? 'مرتبط بدليل التصنيفات.'
                      : 'سيُضاف تلقائياً إلى دليل التصنيفات عند حفظ الكتاب.'}
                  </p>
                )}
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  دار النشر / الجهة
                </label>
                <input
                  value={form.publisher}
                  onChange={(e) => setForm({ ...form, publisher: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                الوصف والنبذة
              </label>
              <textarea
                rows={4}
                value={form.summary}
                onChange={(e) => setForm({ ...form, summary: e.target.value })}
                placeholder="نبذة تعريفية تظهر في الرف وبطاقة معلومات الكتاب..."
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="grid min-w-0 gap-4 sm:grid-cols-3">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  سنة الإصدار
                </label>
                <input
                  value={form.year}
                  onChange={(e) => setForm({ ...form, year: e.target.value })}
                  className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  الطبعة
                </label>
                <input
                  value={form.edition}
                  onChange={(e) => setForm({ ...form, edition: e.target.value })}
                  className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  مدينة النشر
                </label>
                <input
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="min-w-0 sm:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  الترقيم الدولي (ISBN) والباركود
                </label>
                <input
                  dir="ltr"
                  value={form.isbn}
                  onChange={(e) => setForm({ ...form, isbn: e.target.value })}
                  placeholder="978-603-04-0000-0"
                  className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
                {(() => {
                  const isbnInfo = normalizeIsbnToEan13(form.isbn);
                  return (
                    <div className="mt-2.5 flex w-full min-w-0 flex-col items-start gap-3 overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]/70 p-3 sm:flex-row sm:flex-wrap sm:items-center">
                      {form.isbnBarcodeUrl ? (
                        <div className="flex flex-col items-center gap-1.5 self-center sm:self-auto">
                          <div className="rounded-lg border border-black/10 bg-white p-1.5">
                            <img
                              src={form.isbnBarcodeUrl}
                              alt={`ISBN ${form.isbn}`}
                              className="h-auto w-[148px] max-w-full object-contain"
                            />
                          </div>
                          <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                            صورة باركود مخصصة مرفوعة
                          </span>
                        </div>
                      ) : isbnInfo.ean13 ? (
                        <div className="self-center sm:self-auto">
                          <IsbnBarcode isbn={form.isbn} compact showDownload />
                        </div>
                      ) : null}

                      <div className="w-full min-w-0 flex-1 space-y-2 text-[11px] text-[var(--ink-muted)] sm:w-auto">
                        {isbnInfo.ean13 && !form.isbnBarcodeUrl && (
                          <div className={isbnInfo.checkDigitOk ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-300'}>
                            {isbnInfo.wasConvertedFromIsbn10
                              ? `تم التحويل تلقائياً من ISBN-10 إلى EAN-13: ${isbnInfo.ean13}`
                              : isbnInfo.checkDigitOk
                              ? `باركود EAN-13 صالح وجاهز للمسح (${isbnInfo.ean13})`
                              : isbnInfo.errorAr}
                          </div>
                        )}
                        {!isbnInfo.ean13 && form.isbn.trim() && (
                          <div className="text-amber-700 dark:text-amber-300">
                            {isbnInfo.errorAr}
                          </div>
                        )}
                        {!form.isbn.trim() && !form.isbnBarcodeUrl && (
                          <div>
                            أدخل رقم ISBN من 10 أو 13 خانة لتوليد باركود EAN-13 تلقائياً، أو ارفع صورة باركود جاهزة.
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-2">
                          <label
                            className={`inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] ${
                              barcodeUploadPct !== null ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                            }`}
                          >
                            <Upload className="h-3 w-3" />
                            {barcodeUploadPct !== null
                              ? `جارٍ الرفع ${barcodeUploadPct}%`
                              : form.isbnBarcodeUrl
                              ? 'استبدال صورة الباركود'
                              : 'رفع صورة باركود جاهزة'}
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              disabled={barcodeUploadPct !== null}
                              className="hidden"
                              onChange={(e) => {
                                const chosen = e.target.files?.[0];
                                e.target.value = '';
                                void handleBarcodeUpload(chosen);
                              }}
                            />
                          </label>
                          {form.isbnBarcodeUrl && (
                            <button
                              type="button"
                              onClick={() => void handleRemoveCustomBarcode()}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 px-2.5 py-1.5 text-[11px] font-medium text-red-700 hover:bg-red-500/10 dark:text-red-400"
                            >
                              <Trash2 className="h-3 w-3" />
                              العودة للتوليد التلقائي
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  رقم الإيداع
                </label>
                <input
                  dir="ltr"
                  value={form.depositNumber}
                  onChange={(e) => setForm({ ...form, depositNumber: e.target.value })}
                  className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  اللغة
                </label>
                <select
                  value={form.language}
                  onChange={(e) => setForm({ ...form, language: e.target.value })}
                  className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                >
                  <option value="ar">العربية</option>
                  <option value="en">الإنجليزية</option>
                  <option value="bilingual">ثنائي اللغة</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                الكلمات المفتاحية (مفصولة بفاصلة، حد أقصى 20)
              </label>
              <input
                value={keywordsText}
                onChange={(e) => setKeywordsText(e.target.value)}
                placeholder="مذكرات، صحافة، تاريخ، الرياض"
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>

          <div className="min-w-0 space-y-4 sm:space-y-5">
            <div className="luxury-panel min-w-0 space-y-4 rounded-2xl p-3.5 sm:p-5">
              <h3 className="text-sm font-bold text-[var(--ink)]">النشر والعرض</h3>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  حالة الإصدار
                </label>
                <select
                  value={form.status}
                  disabled={!canEdit}
                  onChange={(e) => setForm({ ...form, status: e.target.value as CmsBookStatus })}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:opacity-60"
                >
                  <option value="draft">مسودة (مخفي عن الزوار)</option>
                  <option value="coming-soon">قريباً (يظهر للتشويق والتنبيه)</option>
                  {(canPublish || form.status === 'published') && (
                    <option value="published">منشور (متاح للقراءة فوراً)</option>
                  )}
                  {(canArchiveOrDelete || form.status === 'archived') && (
                    <option value="archived">مؤرشف</option>
                  )}
                </select>
              </div>

              <div className="grid min-w-0 grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                    الرقم التسلسلي
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={form.orderNumber}
                    onChange={(e) => setForm({ ...form, orderNumber: e.target.value })}
                    className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                    ترتيب الرف
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    value={form.sortOrder}
                    onChange={(e) =>
                      setForm({ ...form, sortOrder: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  جدولة نشر اختيارية (معلوماتي)
                </label>
                <AdminDateTimePicker
                  mode="date"
                  value={form.scheduledPublishAt}
                  disabled={!canEdit}
                  onChange={(next) => setForm({ ...form, scheduledPublishAt: next })}
                  label="جدولة نشر اختيارية"
                  placeholder="اختر تاريخ النشر المخطط"
                />
              </div>

              {/* Pricing: Free vs Paid */}
              <div className="space-y-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]/70 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--ink)]">
                    تسعير الكتاب
                  </span>
                  <div
                    role="group"
                    aria-label="نوع تسعير الكتاب"
                    className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] p-0.5"
                  >
                    <button
                      type="button"
                      disabled={!canEdit || !canEditPricing}
                      onClick={() => {
                        setForm({
                          ...form,
                          isPaid: false,
                          price: 0,
                          currency: form.currency || DEFAULT_CURRENCY,
                        });
                        setPriceInput('0');
                      }}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-60 ${
                        !form.isPaid
                          ? 'bg-[var(--accent)] text-white dark:text-[#111316]'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      مجاني
                    </button>
                    <button
                      type="button"
                      disabled={!canEdit || !canEditPricing}
                      onClick={() =>
                        setForm({
                          ...form,
                          isPaid: true,
                          currency: form.currency || DEFAULT_CURRENCY,
                        })
                      }
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-60 ${
                        form.isPaid
                          ? 'bg-[var(--accent)] text-white dark:text-[#111316]'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      مدفوع
                    </button>
                  </div>
                </div>
                {!canEditPricing && (
                  <p className="text-[11px] leading-relaxed text-amber-700 dark:text-amber-300">
                    إعدادات تسعير الكتاب ونوعه (مجاني / مدفوع) مقفولة ومتاحة للمالك الأساسي فقط.
                  </p>
                )}

                {form.isPaid && (
                  <>
                    <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--ink-muted)]">
                        السعر
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        dir="ltr"
                        disabled={!canEdit || !canEditPricing}
                        value={priceInput}
                        onChange={(e) => setPriceInput(e.target.value)}
                        placeholder="0.00"
                        className="font-mono-num w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-3 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--ink-muted)]">
                        العملة
                      </label>
                      <select
                        disabled={!canEdit || !canEditPricing}
                        value={form.currency || DEFAULT_CURRENCY}
                        onChange={(e) => setForm({ ...form, currency: e.target.value })}
                        className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:opacity-60"
                      >
                        {CURRENCY_OPTIONS.map((opt) => (
                          <option key={opt.code} value={opt.code}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="pt-2">
                    <label className="mb-1.5 block text-[11px] font-semibold text-[var(--ink-muted)]">
                      رقم واتساب مخصص لهذا الكتاب (اختياري)
                    </label>
                    <input
                      type="tel"
                      inputMode="tel"
                      dir="ltr"
                      disabled={!canEdit || !canEditPricing}
                      value={form.whatsappNumber || ''}
                      onChange={(e) =>
                        setForm({ ...form, whatsappNumber: e.target.value })
                      }
                      placeholder="اتركه فارغًا لاستخدام رقم المؤلف"
                      className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:opacity-60"
                    />
                    <p className="mt-1 text-[10px] text-[var(--ink-muted)]">
                      عند تركه فارغًا يُستخدم رقم المؤلف، ثم رقم المطور كاحتياطي.
                      أدخل الرقم مع مفتاح الدولة.
                    </p>
                  </div>
                </>
                  )}
              </div>

              <label className="flex items-start gap-2.5 text-xs leading-relaxed text-[var(--ink)]">
                <input
                  type="checkbox"
                  checked={form.featuredOnHome}
                  onChange={(e) => setForm({ ...form, featuredOnHome: e.target.checked })}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
                />
                <span className="min-w-0">إبراز الكتاب في الصفحة الرئيسية</span>
              </label>

              <label className="flex items-start gap-2.5 text-xs leading-relaxed text-[var(--ink)]">
                <input
                  type="checkbox"
                  checked={form.offlineEnabled}
                  disabled={!canEdit}
                  onChange={(e) => setForm({ ...form, offlineEnabled: e.target.checked })}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
                />
                <span className="min-w-0">إتاحة تحميل الكتاب للقراءة بدون إنترنت (Offline)</span>
              </label>

              <label className="flex items-start gap-2.5 text-xs leading-relaxed text-[var(--ink)]">
                <input
                  type="checkbox"
                  checked={form.showPdfDownload !== false}
                  disabled={!canEdit}
                  onChange={(e) => setForm({ ...form, showPdfDownload: e.target.checked })}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
                />
                <span className="min-w-0">إظهار زر تحميل النسخة الكاملة (PDF) للزوار</span>
              </label>

              <label className="flex items-start gap-2.5 text-xs leading-relaxed text-[var(--ink)]">
                <input
                  type="checkbox"
                  checked={form.showShareQr !== false}
                  disabled={!canEdit}
                  onChange={(e) => setForm({ ...form, showShareQr: e.target.checked })}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
                />
                <span className="min-w-0">إظهار أزرار المشاركة ورمز QR للزوار</span>
              </label>
            </div>

            {/* New Badge & Promotional Offer / Price Drop Duration Controls */}
            <div className="luxury-panel min-w-0 space-y-4 rounded-2xl p-3.5 sm:p-5">
              <div className="flex items-center gap-2">
                <Tag className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                <h3 className="text-sm font-bold text-[var(--ink)]">الشارات والعروض الترويجية</h3>
              </div>

              {/* "New" Badge */}
              <div className="space-y-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3 sm:p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-xs font-bold text-[var(--ink)]">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={Boolean(form.badgeNewEnabled)}
                      onChange={(e) =>
                        setForm({ ...form, badgeNewEnabled: e.target.checked })
                      }
                      className="h-4 w-4 accent-emerald-600"
                    />
                    <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>إظهار شارة «جديد»</span>
                  </label>
                  {form.badgeNewEnabled && (
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                        isNewBadgeActive(form)
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      {isNewBadgeActive(form)
                        ? form.badgeNewUntilMs
                          ? formatRemainingDurationAr(form.badgeNewUntilMs)
                          : 'نشطة دائماً'
                        : 'منتهية'}
                    </span>
                  )}
                </div>

                {form.badgeNewEnabled && (
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--ink-muted)]">
                      تاريخ انتهاء شارة «جديد» (اختياري — اتركه فارغاً لتبقى دائمة)
                    </label>
                    <AdminDateTimePicker
                      mode="datetime"
                      disabled={!canEdit}
                      value={msToLocalDatetimeInput(form.badgeNewUntilMs)}
                      onChange={(val) =>
                        setForm({ ...form, badgeNewUntilMs: localDatetimeInputToMs(val) })
                      }
                      placeholder="اختر موعد انتهاء الشارة"
                      compact
                    />
                  </div>
                )}
              </div>

              {/* Promotional Offer & Price Drop */}
              <div className="space-y-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3 sm:p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-xs font-bold text-[var(--ink)]">
                    <input
                      type="checkbox"
                      disabled={!canEdit || (Boolean(form.isPaid) && !canEditPricing)}
                      checked={Boolean(form.promoEnabled)}
                      onChange={(e) =>
                        setForm({ ...form, promoEnabled: e.target.checked })
                      }
                      className="h-4 w-4 accent-rose-600"
                    />
                    <Tag className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                    <span>تفعيل عرض ترويجي / تخفيض سعر</span>
                  </label>
                  {form.promoEnabled && (
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                        isPromoActive(form)
                          ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          : form.promoStartsAtMs && form.promoStartsAtMs > Date.now()
                          ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                          : 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      {isPromoActive(form)
                        ? form.promoEndsAtMs
                          ? formatRemainingDurationAr(form.promoEndsAtMs)
                          : 'نشط الآن'
                        : form.promoStartsAtMs && form.promoStartsAtMs > Date.now()
                        ? 'مجدول'
                        : 'منتهي'}
                    </span>
                  )}
                </div>

                {form.isPaid && !canEditPricing && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    تعديل عروض وتخفيضات الكتب المدفوعة متاح للمالك الأساسي فقط.
                  </p>
                )}

                {form.promoEnabled && (
                  <div className="space-y-2.5 pt-1">
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--ink-muted)]">
                        نص شارة العرض (مثال: عرض خاص، خصم الإطلاق، لفترة محدودة)
                      </label>
                      <input
                        disabled={!canEdit}
                        maxLength={40}
                        value={form.promoLabel || ''}
                        onChange={(e) => setForm({ ...form, promoLabel: e.target.value })}
                        placeholder="عرض خاص"
                        className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-3 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:opacity-60"
                      />
                    </div>

                    {form.isPaid && (
                      <div>
                        <label className="mb-1 block text-[11px] text-[var(--ink-muted)]">
                          السعر المخفّض أثناء العرض (أقل من السعر الأصلي)
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            dir="ltr"
                            disabled={!canEdit || !canEditPricing}
                            value={promoPriceInput}
                            onChange={(e) => setPromoPriceInput(e.target.value)}
                            placeholder="مثال: 49"
                            className="font-mono-num w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-3 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:opacity-60"
                          />
                          {(() => {
                            const orig = Number(priceInput.trim().replace(',', '.'));
                            const disc = Number(promoPriceInput.trim().replace(',', '.'));
                            if (Number.isFinite(orig) && orig > 0 && Number.isFinite(disc) && disc > 0 && disc < orig) {
                              const pct = Math.round(((orig - disc) / orig) * 100);
                              return (
                                <span className="shrink-0 rounded-lg bg-rose-500/15 px-2.5 py-1.5 font-mono-num text-xs font-bold text-rose-700 dark:text-rose-300">
                                  -{pct}%
                                </span>
                              );
                            }
                            return null;
                          })()}
                        </div>
                      </div>
                    )}

                    <div className="grid min-w-0 gap-2.5 sm:grid-cols-2">
                      <div className="min-w-0">
                        <label className="mb-1 block text-[11px] text-[var(--ink-muted)]">
                          بداية العرض (اختياري)
                        </label>
                        <AdminDateTimePicker
                          mode="datetime"
                          disabled={!canEdit || (Boolean(form.isPaid) && !canEditPricing)}
                          value={msToLocalDatetimeInput(form.promoStartsAtMs)}
                          onChange={(val) =>
                            setForm({ ...form, promoStartsAtMs: localDatetimeInputToMs(val) })
                          }
                          placeholder="فوراً"
                          compact
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="mb-1 block text-[11px] text-[var(--ink-muted)]">
                          نهاية العرض (اختياري)
                        </label>
                        <AdminDateTimePicker
                          mode="datetime"
                          disabled={!canEdit || (Boolean(form.isPaid) && !canEditPricing)}
                          value={msToLocalDatetimeInput(form.promoEndsAtMs)}
                          onChange={(val) =>
                            setForm({ ...form, promoEndsAtMs: localDatetimeInputToMs(val) })
                          }
                          placeholder="بدون انتهاء"
                          compact
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="luxury-panel min-w-0 space-y-3.5 rounded-2xl p-3.5 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[var(--ink)]">الهوية اللونية للكتاب</h3>
                {form.customColor && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomHexDraft('');
                      setForm({ ...form, customColor: '' });
                    }}
                    className="text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--accent)]"
                  >
                    إعادة للون الأساسي
                  </button>
                )}
              </div>

              {/* Expanded curated bookbinding palette */}
              <div className="grid grid-cols-5 gap-2 sm:grid-cols-7">
                {CURATED_BOOK_COLORS.map((swatch) => {
                  const activeHex = (form.customColor || THEME_PALETTES[form.themeKey].swatchHex).toLowerCase();
                  const selected = activeHex === swatch.hex.toLowerCase();
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      title={swatch.nameAr}
                      aria-label={swatch.nameAr}
                      onClick={() => {
                        setCustomHexDraft(swatch.hex);
                        setForm({
                          ...form,
                          themeKey: swatch.themeKeyHint,
                          customColor: swatch.hex,
                        });
                      }}
                      className={`group relative flex h-8 w-full items-center justify-center rounded-lg border transition ${
                        selected
                          ? 'scale-105 border-[var(--ink)] ring-2 ring-[var(--accent)]/40'
                          : 'border-black/15 hover:scale-105'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    >
                      {selected && (
                        <span className="h-2 w-2 rounded-full bg-white shadow" />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Custom color picker + manual HEX input */}
              <div className="flex items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-2.5">
                <input
                  type="color"
                  aria-label="اختيار لون مخصص"
                  value={
                    isValidHexColor(form.customColor)
                      ? form.customColor!
                      : THEME_PALETTES[form.themeKey].swatchHex
                  }
                  onChange={(e) => {
                    const hex = e.target.value.toLowerCase();
                    setCustomHexDraft(hex);
                    setForm({ ...form, customColor: hex });
                  }}
                  className="h-9 w-11 shrink-0 cursor-pointer rounded-lg border border-[var(--border-hairline)] bg-transparent p-0.5"
                />
                <div className="min-w-0 flex-1">
                  <label className="block text-[10px] font-medium text-[var(--ink-muted)]">
                    كود اللون (HEX)
                  </label>
                  <input
                    dir="ltr"
                    value={customHexDraft}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setCustomHexDraft(raw);
                      const normalized = normalizeHexColor(raw);
                      if (normalized) {
                        setForm({ ...form, customColor: normalized });
                      } else if (!raw.trim()) {
                        setForm({ ...form, customColor: '' });
                      }
                    }}
                    placeholder={THEME_PALETTES[form.themeKey].swatchHex.toUpperCase()}
                    className="w-full bg-transparent font-mono text-xs font-semibold text-[var(--ink)] outline-none"
                  />
                </div>
                <span
                  className="h-7 w-7 shrink-0 rounded-full border border-black/15 shadow-inner"
                  style={{
                    backgroundColor: isValidHexColor(form.customColor)
                      ? form.customColor!
                      : THEME_PALETTES[form.themeKey].swatchHex,
                  }}
                  title="معاينة اللون المختار"
                />
              </div>

              {/* Live patterned cover preview for selected color (shown before uploading a cover image) */}
              {(() => {
                const pv = getPlaceholderCoverVisual({
                  themeKey: form.themeKey,
                  customColor: form.customColor,
                });
                const matchedColor = CURATED_BOOK_COLORS.find(
                  (c) =>
                    c.hex.toLowerCase() ===
                    (form.customColor || THEME_PALETTES[form.themeKey].swatchHex).toLowerCase()
                );
                return (
                  <div className="flex items-center gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]/70 p-2.5">
                    <div
                      className="relative flex h-20 w-14 shrink-0 flex-col items-center justify-center overflow-hidden rounded-[4px] border border-black/15 shadow-sm"
                      style={{
                        background: `radial-gradient(ellipse 90% 60% at 50% 0%, rgba(255,255,255,0.14) 0%, transparent 62%), ${pv.bg}`,
                      }}
                    >
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-[3px] rounded-[2px] border border-dashed"
                        style={{ borderColor: `${pv.foilTop}66` }}
                      />
                      <CoverPatternArtwork
                        motifId={pv.motifId}
                        color={pv.foilTop}
                        className="pointer-events-none absolute inset-0 h-full w-full opacity-40"
                      />
                    </div>
                    <div className="min-w-0 text-[11px]">
                      <div className="font-semibold text-[var(--ink)]">
                        {matchedColor ? `رسمة الغلاف: ${matchedColor.nameAr}` : 'رسمة غلاف تلقائية للون المخصص'}
                      </div>
                      <p className="mt-0.5 leading-relaxed text-[var(--ink-muted)]">
                        تظهر هذه الزخرفة تلقائياً على غلاف الكتاب حتى يتم رفع صورة غلاف خاصة.
                      </p>
                    </div>
                  </div>
                );
              })()}

              {/* Base palette preset selector (kept for backward compatibility) */}
              <div className="grid grid-cols-3 gap-1.5 pt-1">
                {(['brass', 'lapis', 'cedar'] as BookThemeKey[]).map((key) => {
                  const palette = THEME_PALETTES[key];
                  const selected = !form.customColor && form.themeKey === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setCustomHexDraft('');
                        setForm({ ...form, themeKey: key, customColor: '' });
                      }}
                      className={`rounded-lg border px-2 py-1.5 text-[10px] font-medium transition ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border-hairline)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {palette.nameAr}
                    </button>
                  );
                })}
              </div>
            </div>

            {shareUrl && (
              <div className="luxury-panel min-w-0 overflow-hidden rounded-2xl p-3.5 text-xs sm:p-4">
                <div className="font-semibold text-[var(--ink)]">رابط المشاركة المباشر</div>
                <div
                  dir="ltr"
                  className="mt-1.5 w-full min-w-0 truncate rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-[var(--ink-muted)]"
                >
                  {shareUrl}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ASSETS */}
      {activeTab === 'assets' && (
        <div className="grid w-full min-w-0 gap-4 sm:gap-5 lg:grid-cols-2">
          <div className="luxury-panel min-w-0 space-y-4 overflow-hidden rounded-2xl p-3.5 sm:p-5">
            <h3 className="text-sm font-bold text-[var(--ink)]">صورة الغلاف والمصغرة</h3>
            <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
              <div className="relative flex h-44 w-32 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]">
                {form.coverThumbUrl || form.coverUrl ? (
                  <>
                    <img
                      src={form.coverThumbUrl || form.coverUrl}
                      alt="معاينة الغلاف"
                      className="h-full w-full object-cover"
                    />
                    {confirmRemoveCover ? (
                      <div
                        role="group"
                        aria-label="تأكيد حذف صورة الغلاف"
                        className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-black/75 p-2 text-center backdrop-blur-[2px]"
                      >
                        <span className="text-[11px] font-bold leading-snug text-white">
                          حذف صورة الغلاف؟
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={removingCover}
                            onClick={() => void handleRemoveCover()}
                            className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
                          >
                            {removingCover ? '...' : 'حذف'}
                          </button>
                          <button
                            type="button"
                            disabled={removingCover}
                            onClick={() => setConfirmRemoveCover(false)}
                            className="rounded-lg border border-white/30 bg-white/10 px-2 py-1 text-[11px] font-medium text-white transition hover:bg-white/20 disabled:opacity-60"
                          >
                            إلغاء
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={removingCover || coverUploadPct !== null}
                        onClick={() => setConfirmRemoveCover(true)}
                        aria-label="حذف صورة الغلاف"
                        title="حذف صورة الغلاف"
                        className="absolute left-1.5 top-1.5 z-10 flex h-7 w-7 items-center justify-center rounded-lg border border-white/25 bg-black/65 text-white shadow-sm backdrop-blur-sm transition hover:border-red-400/60 hover:bg-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </>
                ) : (
                  (() => {
                    const pv = getPlaceholderCoverVisual({
                      themeKey: form.themeKey,
                      customColor: form.customColor,
                    });
                    return (
                      <div
                        className="relative flex h-full w-full flex-col items-center justify-between overflow-hidden p-2.5 text-white"
                        style={{
                          background: `radial-gradient(ellipse 90% 60% at 50% 0%, rgba(255,255,255,0.14) 0%, transparent 62%), ${pv.bg}`,
                        }}
                      >
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-[5px] rounded-[4px] border border-dashed"
                          style={{ borderColor: `${pv.foilTop}66` }}
                        />
                        <CoverPatternArtwork
                          motifId={pv.motifId}
                          color={pv.foilTop}
                          className="pointer-events-none absolute inset-0 h-full w-full opacity-35"
                        />
                        <span
                          className="font-mono-num relative z-10 text-[9px] opacity-80"
                          style={{ color: pv.foilTop }}
                        >
                          {form.orderNumber || '01'}
                        </span>
                        <span className="relative z-10 line-clamp-2 text-center text-[10px] font-bold leading-snug text-white/90">
                          {form.title || 'غلاف مؤقت'}
                        </span>
                        <span className="relative z-10 flex items-center gap-1 text-[9px] text-white/65">
                          <ImageIcon className="h-2.5 w-2.5" />
                          بانتظار الصورة
                        </span>
                      </div>
                    );
                  })()
                )}
              </div>
              <div className="w-full min-w-0 flex-1 space-y-3">
                <label
                  className={`admin-btn-primary w-full justify-center text-center sm:w-auto ${
                    coverUploadPct !== null ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" />
                  {coverUploadPct !== null ? 'جارٍ رفع الغلاف...' : 'رفع صورة غلاف (JPG / PNG / WebP)'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={coverUploadPct !== null}
                    className="hidden"
                    onChange={(e) => {
                      const chosen = e.target.files?.[0];
                      e.target.value = '';
                      void handleCoverUpload(chosen);
                    }}
                  />
                </label>
                {coverUploadPct !== null && (
                  <div className="space-y-1">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--border-hairline)]">
                      <div
                        className="h-full bg-[var(--accent)] transition-all"
                        style={{ width: `${coverUploadPct}%` }}
                      />
                    </div>
                    <div className="text-[11px] text-[var(--ink-muted)]">
                      جارٍ الرفع: {coverUploadPct}%
                    </div>
                  </div>
                )}
                <label className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                  <input
                    type="checkbox"
                    checked={autoGenerateThumbs}
                    onChange={(e) => setAutoGenerateThumbs(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  توليد صورة مصغرة WebP تلقائياً عند الرفع
                </label>
              </div>
            </div>

            <div className="space-y-3 pt-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  رابط الغلاف المباشر (اختياري — HTTPS / CDN / R2)
                </label>
                <input
                  dir="ltr"
                  value={form.coverUrl}
                  onChange={(e) => setForm({ ...form, coverUrl: e.target.value })}
                  placeholder="https://..."
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  رابط المصغرة (اختياري)
                </label>
                <input
                  dir="ltr"
                  value={form.coverThumbUrl}
                  onChange={(e) => setForm({ ...form, coverThumbUrl: e.target.value })}
                  placeholder="https://..."
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>
          </div>

          <div
            className={`luxury-panel min-w-0 space-y-4 overflow-hidden rounded-2xl p-3.5 transition sm:p-5 ${
              pdfDragActive ? 'ring-2 ring-[var(--accent)] bg-[var(--accent-soft)]/30' : ''
            }`}
            onDragOver={(e) => {
              e.preventDefault();
              setPdfDragActive(true);
            }}
            onDragLeave={() => setPdfDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setPdfDragActive(false);
              const dropped = e.dataTransfer.files?.[0];
              if (dropped) void handlePdfUpload(dropped);
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--ink)]">رفع ملف PDF للكتاب</h3>
              {isOffline && (
                <span className="inline-flex items-center gap-1 rounded-md border border-amber-600/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  <WifiOff className="h-3 w-3" />
                  غير متصل
                </span>
              )}
            </div>
            <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
              اسحب وأفلت ملف PDF هنا أو اختره من جهازك (حتى 45 ميجابايت للرفعات الجديدة حفاظاً على الخطة المجانية). يدعم الإيقاف المؤقت والاستئناف وتحويل الصفحات تلقائياً للقارئ.
            </p>
            {isPaidLockedForActor && (
              <p className="rounded-lg border border-amber-600/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
                محتوى هذا الكتاب المدفوع وملفاته (الصفحات والفهرس وPDF) متاحة للمالك الأساسي فقط. يمكنك متابعة تعديل البيانات الوصفية المسموحة.
              </p>
            )}

            {/* Drop zone & primary action */}
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-elevated)]/70 px-4 py-5 text-center">
              <FileText className="h-7 w-7 text-[var(--accent)] opacity-85" />
              <div className="max-w-full break-all text-xs text-[var(--ink-muted)]">
                {lastPdfFileRef.current
                  ? `${lastPdfFileRef.current.name} (${formatBytesAr(lastPdfFileRef.current.size)})`
                  : 'يتم فحص نوع الملف وحجمه وبنيته (%PDF-) تلقائياً قبل الرفع'}
              </div>
              <div className="flex w-full flex-wrap items-center justify-center gap-2 sm:w-auto">
                <label
                  className={`admin-btn-primary w-full justify-center cursor-pointer sm:w-auto ${
                    pdfUploadState === 'uploading' ||
                    pdfUploadState === 'validating' ||
                    pdfUploadState === 'saving' ||
                    convertingPdf
                      ? 'pointer-events-none opacity-60'
                      : ''
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" />
                  {form.pdfUrl || form.pdfStoragePath ? 'استبدال ملف PDF' : 'اختيار ورفع ملف PDF'}
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    className="hidden"
                    onChange={(e) => {
                      const selected = e.target.files?.[0];
                      e.target.value = '';
                      void handlePdfUpload(selected);
                    }}
                  />
                </label>

                {(pdfUploadState === 'uploading' || pdfUploadState === 'paused') && (
                  <>
                    {pdfUploadState === 'uploading' ? (
                      <button
                        type="button"
                        onClick={handlePausePdfUpload}
                        className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-medium text-[var(--ink)]"
                      >
                        <Pause className="h-3.5 w-3.5" />
                        إيقاف مؤقت
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleResumePdfUpload}
                        className="inline-flex items-center gap-1 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-2 text-xs font-semibold text-[var(--accent)]"
                      >
                        <Play className="h-3.5 w-3.5" />
                        استئناف
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => activePdfUploadRef.current?.cancel()}
                      className="rounded-xl border border-red-600/30 px-3 py-2 text-xs text-red-700 dark:text-red-400"
                    >
                      إلغاء
                    </button>
                  </>
                )}

                {(pdfUploadState === 'error' || pdfUploadState === 'canceled') &&
                  lastPdfFileRef.current && (
                    <button
                      type="button"
                      onClick={() => void handlePdfUpload(lastPdfFileRef.current ?? undefined)}
                      className="inline-flex items-center gap-1 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-2 text-xs font-semibold text-[var(--accent)]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      إعادة المحاولة
                    </button>
                  )}
              </div>
            </div>

            {/* Live PDF upload progress */}
            {(pdfUploadState === 'validating' ||
              pdfUploadState === 'uploading' ||
              pdfUploadState === 'paused' ||
              pdfUploadState === 'saving') && (
              <div className="space-y-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3">
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-medium text-[var(--ink)]">
                  <span>
                    {pdfUploadState === 'validating' && 'جارٍ فحص ملف PDF وضغطه تلقائياً مع الحفاظ على الجودة...'}
                    {pdfUploadState === 'uploading' &&
                      `جارٍ الرفع إلى Supabase Storage (${pdfUploadPct ?? 0}%)`}
                    {pdfUploadState === 'paused' &&
                      `الرفع متوقف مؤقتاً (${pdfUploadPct ?? 0}%)`}
                    {pdfUploadState === 'saving' && 'جارٍ حفظ رابط PDF وبياناته في Firestore...'}
                  </span>
                  {pdfTotalBytes > 0 && (
                    <span className="font-mono-num text-[var(--ink-muted)]" dir="ltr">
                      {formatBytesAr(pdfBytesTransferred)} / {formatBytesAr(pdfTotalBytes)}
                    </span>
                  )}
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--border-hairline)]">
                  <div
                    className={`h-full transition-all duration-150 ${
                      pdfUploadState === 'paused' ? 'bg-amber-500' : 'bg-[var(--accent)]'
                    }`}
                    style={{
                      width: `${
                        pdfUploadState === 'validating'
                          ? 12
                          : pdfUploadState === 'saving'
                          ? 100
                          : pdfUploadPct ?? 0
                      }%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Success / Error status banners */}
            {pdfUploadState === 'success' && !pdfErrorMsg && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-600/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  تم رفع ملف PDF وحفظه وربطه بالكتاب بنجاح
                  {pdfDetectedPages ? ` (${pdfDetectedPages} صفحة)` : ''}.
                </span>
              </div>
            )}

            {pdfErrorMsg && (
              <div className="flex items-start gap-2 rounded-xl border border-red-600/30 bg-red-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-red-800 dark:text-red-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{pdfErrorMsg}</span>
              </div>
            )}

            {/* Attached PDF summary & optional conversion to fast WebP FlipBook pages */}
            {(form.pdfUrl || form.pdfStoragePath || lastPdfFileRef.current) && (
              <div className="space-y-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3.5 text-xs">
                <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="break-all font-semibold text-[var(--ink)] sm:truncate">
                      {form.pdfFilename || lastPdfFileRef.current?.name || 'ملف PDF مرفق'}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                      {pdfDetectedPages || form.totalPages > 0
                        ? `عدد الصفحات: ${pdfDetectedPages || form.totalPages}`
                        : 'عدد الصفحات غير محدد بعد'}
                      {form.pdfStoragePath ? ' • محفوظ في Supabase Storage' : form.pdfUrl ? ' • رابط خارجي' : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {form.pdfUrl &&
                      (form.pdfUrl.trim().startsWith('https://') ||
                        form.pdfUrl.trim().startsWith('/') ||
                        form.pdfUrl.trim().startsWith('./')) && (
                      <a
                        href={form.pdfUrl.trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--accent)]"
                      >
                        <ExternalLink className="h-3 w-3" />
                        فتح PDF
                      </a>
                    )}
                    {canArchiveOrDelete && !isPaidLockedForActor && (form.pdfUrl || form.pdfStoragePath) && (
                      confirmRemovePdf ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={removingPdf}
                            onClick={() => void handleRemovePdfLink()}
                            className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
                          >
                            <Trash2 className="h-3 w-3" />
                            {removingPdf ? 'جارٍ الحذف...' : 'تأكيد حذف PDF'}
                          </button>
                          <button
                            type="button"
                            disabled={removingPdf}
                            onClick={() => setConfirmRemovePdf(false)}
                            className="rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-60"
                          >
                            إلغاء
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={removingPdf}
                          onClick={() => setConfirmRemovePdf(true)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-600/35 bg-red-500/8 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 transition hover:bg-red-500/15 disabled:opacity-60 dark:text-red-400"
                          title="حذف ملف PDF من الكتاب"
                        >
                          <Trash2 className="h-3 w-3" />
                          حذف PDF
                        </button>
                      )
                    )}
                  </div>
                </div>

                <div className="flex flex-col items-stretch gap-2.5 border-t border-[var(--border-hairline)] pt-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <span className="text-[11px] leading-relaxed text-[var(--ink-muted)] sm:flex-1">
                    يعرض القارئ ملف PDF تلقائياً، أو يمكنك تحويل صفحاته لصور WebP لأسرع تصفح وقراءة أوفلاين.
                  </span>
                  {convertingPdf ? (
                    <button
                      type="button"
                      onClick={() => {
                        cancelConvertRef.current = true;
                      }}
                      className="w-full rounded-lg border border-red-600/30 px-3 py-2 text-[11px] font-semibold text-red-700 sm:w-auto sm:py-1.5 dark:text-red-400"
                    >
                      إيقاف التحويل
                    </button>
                  ) : confirmConvertReplace ? (
                    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                      <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                        استبدال {pages.length} صفحة حالية؟
                      </span>
                      <button
                        type="button"
                        disabled={isPaidLockedForActor}
                        onClick={() => void handleConvertPdfToPages(true)}
                        className="rounded-lg bg-amber-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-amber-700 disabled:opacity-50"
                      >
                        تأكيد التحويل
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmConvertReplace(false)}
                        className="rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isPaidLockedForActor}
                      onClick={() => void handleConvertPdfToPages()}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-2 text-[11px] font-semibold text-[var(--accent)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:py-1.5"
                    >
                      <Layers className="h-3.5 w-3.5 shrink-0" />
                      تحويل صفحات PDF إلى صور للقارئ
                    </button>
                  )}
                </div>

                {convertingPdf && convertProgress && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
                      <span>جارٍ استخراج ورفع الصفحات...</span>
                      <span className="font-mono-num">
                        {convertProgress.done} / {convertProgress.total || '...'}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--border-hairline)]">
                      <div
                        className="h-full bg-[var(--accent)] transition-all duration-150"
                        style={{
                          width: `${
                            convertProgress.total > 0
                              ? Math.round((convertProgress.done / convertProgress.total) * 100)
                              : 5
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  رابط تحميل PDF (مباشر — اختياري)
                </label>
                <input
                  dir="ltr"
                  disabled={!canEdit || isPaidLockedForActor || form.isPaid}
                  value={form.isPaid ? '' : form.pdfUrl}
                  onChange={(e) => setForm({ ...form, pdfUrl: e.target.value })}
                  placeholder={
                    form.isPaid
                      ? 'الكتب المدفوعة تستخدم ملفات Supabase المحمية فقط ولا تقبل روابط خارجية'
                      : 'https://...'
                  }
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-60"
                />
                {form.isPaid && (
                  <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                    يُمنع ربط الكتاب المدفوع بروابط PDF خارجية؛ ارفع الملف إلى التخزين المحمي فقط (للمالك الأساسي).
                  </p>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  اسم الملف عند التنزيل
                </label>
                <input
                  disabled={!canEdit || isPaidLockedForActor}
                  value={form.pdfFilename}
                  onChange={(e) => setForm({ ...form, pdfFilename: e.target.value })}
                  placeholder="book-title.pdf"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PAGES */}
      {activeTab === 'pages' && (
        <div className="w-full min-w-0 space-y-5">
          {isPaidLockedForActor && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-600/35 bg-amber-500/10 px-4 py-3 text-xs text-[var(--ink)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span className="min-w-0">
                محتوى الكتاب المدفوع وملفاته (الصفحات والفهرس وPDF) متاحة للمالك الأساسي فقط. تم تعطيل الرفع والاستبدال والترتيب والحذف لحسابك، مع استمرار إمكانية تعديل البيانات الوصفية المسموحة.
              </span>
            </div>
          )}
          <div className="luxury-panel flex min-w-0 flex-col gap-3.5 rounded-2xl p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4 sm:p-5">
            <div className="min-w-0 space-y-1">
              <h3 className="text-sm font-bold text-[var(--ink)]">
                مدير صفحات الكتاب (يدعم أي عدد صفحات)
              </h3>
              <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
                ارفع دفعة صور (JPG / PNG / WebP) وسيتم ترتيبها تلقائياً حسب الرقم وتوليد مصغرات WebP خفيفة.
              </p>
            </div>
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:gap-2.5">
              <label className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                العدد المتوقع:
                <input
                  type="number"
                  min={0}
                  max={2000}
                  value={expectedPageCount}
                  onChange={(e) => setExpectedPageCount(Math.max(0, Number(e.target.value) || 0))}
                  className="w-20 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2 py-1.5 text-center text-xs text-[var(--ink)] sm:py-1"
                />
              </label>
              <label
                className={`admin-btn-primary w-full justify-center cursor-pointer sm:w-auto ${
                  batchUploading || isPaidLockedForActor ? 'pointer-events-none opacity-60' : ''
                }`}
              >
                <Upload className="h-3.5 w-3.5 shrink-0" />
                رفع صفحات (متعدد)
                <input
                  type="file"
                  multiple
                  disabled={isPaidLockedForActor}
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    void handleBatchPagesUpload(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
              {batchUploading && (
                <button
                  type="button"
                  onClick={() => {
                    cancelBatchRef.current = true;
                  }}
                  className="rounded-xl border border-red-600/30 px-3 py-2 text-xs text-red-700 dark:text-red-400"
                >
                  إيقاف الدفعة
                </button>
              )}
              {pages.length > 0 && canArchiveOrDelete && !isPaidLockedForActor && (
                confirmDeleteAllPages ? (
                  <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-red-600/35 bg-red-500/10 px-3 py-2 text-xs sm:w-auto sm:justify-start sm:py-1.5">
                    <span className="font-semibold text-red-800 dark:text-red-300">
                      حذف جميع الصفحات ({pages.length}) نهائياً؟
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={deletingAllPages}
                        onClick={() => void handleDeleteAllPages()}
                        className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
                      >
                        {deletingAllPages
                          ? `جارٍ الحذف (${deletePagesProgress?.done ?? 0}/${deletePagesProgress?.total ?? pages.length})`
                          : 'نعم، احذف الكل'}
                      </button>
                      <button
                        type="button"
                        disabled={deletingAllPages}
                        onClick={() => setConfirmDeleteAllPages(false)}
                        className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-60"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={batchUploading || convertingPdf || deletingAllPages}
                    onClick={() => setConfirmDeleteAllPages(true)}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-red-600/35 bg-red-500/8 px-3 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-500/15 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto dark:text-red-400"
                    title="حذف جميع صفحات الكتاب"
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" />
                    {deletingAllPages
                      ? `جارٍ حذف الصفحات (${deletePagesProgress?.done ?? 0}/${deletePagesProgress?.total ?? pages.length})`
                      : `حذف جميع الصفحات (${pages.length})`}
                  </button>
                )
              )}
            </div>
          </div>

          {missingPages.length > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-600/30 bg-amber-500/10 px-4 py-3 text-xs text-[var(--ink)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <strong>تنبيه نقص صفحات:</strong> الأرقام المفقودة (
                {missingPages.slice(0, 20).join('، ')}
                {missingPages.length > 20 ? ` ... (+${missingPages.length - 20})` : ''}).
              </div>
            </div>
          )}

          {uploadQueue.length > 0 && (
            <div className="luxury-panel space-y-2 rounded-2xl p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--ink)]">
                <span>حالة رفع الدفعة ({uploadQueue.filter((q) => q.status === 'done').length}/{uploadQueue.length})</span>
                {!batchUploading && (
                  <button
                    type="button"
                    onClick={() => setUploadQueue([])}
                    className="text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  >
                    إخفاء
                  </button>
                )}
              </div>
              <div className="quiet-scroll max-h-48 space-y-1.5 overflow-y-auto pl-1">
                {uploadQueue.map((q) => (
                  <div
                    key={q.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs"
                  >
                    <span className="min-w-0 flex-1 truncate text-[var(--ink)]">
                      ص {q.pageNumber} — {q.fileName}
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      {q.status === 'uploading' && (
                        <span className="text-[var(--accent)]">{q.progress}%</span>
                      )}
                      {q.status === 'done' && (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      )}
                      {q.status === 'error' && (
                        <span className="text-red-600">{q.error || 'خطأ'}</span>
                      )}
                      {q.status === 'pending' && (
                        <span className="text-[var(--ink-muted)]">انتظار</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {loadingSub ? (
            <div className="py-12 text-center text-xs text-[var(--ink-muted)]">
              جارٍ تحميل الصفحات...
            </div>
          ) : pages.length === 0 ? (
            <div className="luxury-panel rounded-2xl py-12 text-center text-sm text-[var(--ink-muted)]">
              لا توجد صفحات مرفوعة في Firestore لهذا الكتاب بعد.
              {form.id === 'the-impact-remains' && (
                <div className="mt-2 text-xs">
                  كتاب «يبقى الأثر» يستخدم صفحاته المحلية/CDN الحالية (90 صفحة) تلقائياً دون الحاجة لإعادة الرفع.
                </div>
              )}
            </div>
          ) : (
            <div className="grid w-full min-w-0 grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {pages.map((page, idx) => (
                <div
                  key={page.id}
                  className="luxury-panel group min-w-0 overflow-hidden rounded-xl border border-[var(--border-hairline)]"
                >
                  <button
                    type="button"
                    onClick={() => setPreviewPage(page)}
                    className="relative block aspect-[3/4] w-full overflow-hidden bg-[var(--surface-elevated)]"
                  >
                    <img
                      src={page.thumbUrl || page.imageUrl}
                      alt={`صفحة ${page.pageNumber}`}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover transition group-hover:scale-105"
                    />
                    <span className="absolute right-1.5 top-1.5 rounded-md bg-black/65 px-2 py-0.5 text-[10px] font-bold text-white">
                      {page.pageNumber}
                    </span>
                  </button>
                  <div className="border-t border-[var(--border-hairline)] px-1.5 py-1.5 sm:py-1">
                    {pendingDeletePageId === page.id ? (
                      <div className="flex flex-wrap items-center justify-center gap-1.5 py-0.5">
                        <button
                          type="button"
                          onClick={() => void handleDeleteSinglePage(page)}
                          className="rounded bg-red-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-red-700"
                          aria-label={`تأكيد حذف الصفحة ${page.pageNumber}`}
                        >
                          تأكيد
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeletePageId(null)}
                          className="rounded border border-[var(--border-hairline)] px-2 py-1 text-[10px] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                        >
                          إلغاء
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-0.5">
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0 || isPaidLockedForActor}
                            onClick={() => void handleMovePage(idx, -1)}
                            className="rounded p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-30 sm:p-1"
                            title="تقديم"
                            aria-label={`تقديم الصفحة ${page.pageNumber}`}
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === pages.length - 1 || isPaidLockedForActor}
                            onClick={() => void handleMovePage(idx, 1)}
                            className="rounded p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-30 sm:p-1"
                            title="تأخير"
                            aria-label={`تأخير الصفحة ${page.pageNumber}`}
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="flex items-center gap-0.5">
                          <label
                            className={`rounded p-1.5 text-[var(--ink-muted)] sm:p-1 ${
                              isPaidLockedForActor
                                ? 'pointer-events-none opacity-30'
                                : 'cursor-pointer hover:text-[var(--accent)]'
                            }`}
                            title="استبدال الصورة"
                            aria-label={`استبدال الصفحة ${page.pageNumber}`}
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            <input
                              type="file"
                              disabled={isPaidLockedForActor}
                              accept="image/jpeg,image/png,image/webp"
                              className="hidden"
                              onChange={(e) => {
                                void handleReplaceSinglePage(page, e.target.files?.[0]);
                                e.target.value = '';
                              }}
                            />
                          </label>
                          {canArchiveOrDelete && !isPaidLockedForActor && (
                            <button
                              type="button"
                              onClick={() => setPendingDeletePageId(page.id)}
                              className="rounded p-1.5 text-[var(--ink-muted)] hover:text-red-600 sm:p-1"
                              title="حذف الصفحة"
                              aria-label={`حذف الصفحة ${page.pageNumber}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: CHAPTERS */}
      {activeTab === 'chapters' && (
        <div className="w-full min-w-0 space-y-4">
          {isPaidLockedForActor && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-600/35 bg-amber-500/10 px-4 py-3 text-xs text-[var(--ink)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span className="min-w-0">
                إدارة فصول وفهرس الكتب المدفوعة متاحة للمالك الأساسي فقط. تم تعطيل الإضافة والتعديل والحذف لحسابك.
              </span>
            </div>
          )}
          <div className="grid w-full min-w-0 gap-4 sm:gap-5 lg:grid-cols-3">
            <div className="luxury-panel min-w-0 space-y-4 overflow-hidden rounded-2xl p-3.5 sm:p-5">
              <h3 className="text-sm font-bold text-[var(--ink)]">
                {editingChapterId ? 'تعديل فصل' : 'إضافة فصل جديد للفهرس'}
              </h3>
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  عنوان الفصل *
                </label>
                <input
                  disabled={isPaidLockedForActor}
                  value={chapterTitle}
                  onChange={(e) => setChapterTitle(e.target.value)}
                  placeholder="مثال: البدايات الأولى"
                  className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
            <div className="grid min-w-0 grid-cols-2 gap-3">
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  رقم صفحة الملف
                </label>
                <input
                  type="number"
                  min={1}
                  max={2000}
                  disabled={isPaidLockedForActor}
                  value={chapterPdfPage}
                  onChange={(e) => setChapterPdfPage(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  الصفحة المطبوعة
                </label>
                <input
                  type="number"
                  min={0}
                  max={2000}
                  disabled={isPaidLockedForActor}
                  value={chapterPrintedPage}
                  onChange={(e) => setChapterPrintedPage(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                القسم
              </label>
              <select
                disabled={isPaidLockedForActor}
                value={chapterSection}
                onChange={(e) =>
                  setChapterSection(e.target.value as 'front' | 'chapter' | 'back')
                }
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <option value="front">مقدمة / تمهيد</option>
                <option value="chapter">فصل رئيسي</option>
                <option value="back">خاتمة / ملاحق</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleSaveChapter()}
                disabled={savingChapter || isPaidLockedForActor}
                className="admin-btn-primary flex-1 !py-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                {editingChapterId ? 'تحديث الفصل' : 'إضافة للفهرس'}
              </button>
              {editingChapterId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingChapterId(null);
                    setChapterTitle('');
                    setChapterPdfPage(1);
                    setChapterPrintedPage(0);
                  }}
                  className="admin-btn !py-2"
                >
                  إلغاء
                </button>
              )}
            </div>
          </div>

          <div className="luxury-panel min-w-0 rounded-2xl p-3.5 sm:p-5 lg:col-span-2">
            <h3 className="mb-4 text-sm font-bold text-[var(--ink)]">
              عناصر الفهرس ({chapters.length})
            </h3>
            {chapters.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--ink-muted)]">
                لم تُضف فصول لهذا الكتاب بعد.
              </div>
            ) : (
              <div className="space-y-2">
                {chapters.map((ch, idx) => (
                  <div
                    key={ch.id}
                    className="flex flex-col gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-3.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="break-words text-sm font-medium text-[var(--ink)] sm:truncate">
                        {ch.title}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                        صفحة الملف: {ch.pdfPage}
                        {ch.printedPage > 0 ? ` • المطبوعة: ${ch.printedPage}` : ''}
                      </div>
                    </div>
                    <div className="flex flex-wrap shrink-0 items-center justify-end gap-1 border-t border-[var(--border-hairline)] pt-1.5 sm:flex-nowrap sm:border-t-0 sm:pt-0">
                      <button
                        type="button"
                        disabled={idx === 0 || isPaidLockedForActor}
                        onClick={() => void handleMoveChapter(idx, -1)}
                        className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === chapters.length - 1 || isPaidLockedForActor}
                        onClick={() => void handleMoveChapter(idx, 1)}
                        className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isPaidLockedForActor}
                        onClick={() => {
                          setEditingChapterId(ch.id);
                          setChapterTitle(ch.title);
                          setChapterPdfPage(ch.pdfPage);
                          setChapterPrintedPage(ch.printedPage);
                          setChapterSection(ch.section);
                        }}
                        className="rounded-lg px-2 py-1 text-[11px] text-[var(--accent)] hover:bg-[var(--accent-soft)] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        تعديل
                      </button>
                      {canArchiveOrDelete && !isPaidLockedForActor &&
                        (pendingDeleteChapterId === ch.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDeleteChapter(ch)}
                              className="rounded-lg bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                              aria-label={`تأكيد حذف الفصل ${ch.title}`}
                            >
                              تأكيد
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeleteChapterId(null)}
                              className="rounded-lg border border-[var(--border-hairline)] px-2 py-1 text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setPendingDeleteChapterId(ch.id)}
                            className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:text-red-600"
                            title="حذف الفصل"
                            aria-label={`حذف الفصل ${ch.title}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          </div>
        </div>
      )}

      {/* Full page preview lightbox */}
      {previewPage && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setPreviewPage(null)}
        >
          <div className="relative max-h-[90dvh] w-full max-w-3xl" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreviewPage(null)}
              aria-label="إغلاق المعاينة"
              className="icon-btn absolute left-3 top-3 h-9 w-9 rounded-full bg-black/60 text-white"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={previewPage.imageUrl}
              alt={`صفحة ${previewPage.pageNumber}`}
              className="mx-auto max-h-[82dvh] max-w-full rounded-xl object-contain shadow-2xl"
            />
            <div className="mt-2 truncate px-2 text-center text-xs text-white/80">
              صفحة {previewPage.pageNumber} — {previewPage.fileName}
            </div>
          </div>
        </div>
      )}
      {/* Bottom scroll sentinel for dynamic mobile save bar */}
      <div ref={bottomSentinelRef} className="h-1 w-full" aria-hidden="true" />

      {/* Dynamic & reactive sticky mobile save bar */}
      {(canEdit || canPublish) && (() => {
        const showFloatingBar = !topBarVisible && (isDirty || nearBottom || saving);
        return (
          <div
            dir="rtl"
            aria-hidden={!showFloatingBar}
            className={`fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border-hairline)] bg-[var(--surface-solid)]/95 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_28px_rgba(0,0,0,0.14)] backdrop-blur-md transition-all duration-300 ease-out md:hidden ${
              showFloatingBar
                ? 'translate-y-0 opacity-100 pointer-events-auto'
                : 'translate-y-full opacity-0 pointer-events-none'
            }`}
          >
            <div className="mx-auto max-w-lg space-y-1.5">
              {isDirty && !saving && (
                <div className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" />
                  <span>تغييرات غير محفوظة</span>
                </div>
              )}
              <div className="flex items-center gap-2">
                {canEdit && (
                  <button
                    type="button"
                    tabIndex={showFloatingBar ? 0 : -1}
                    onClick={() => void handleSaveBook()}
                    disabled={saving}
                    className={`inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition active:scale-[0.99] disabled:opacity-60 ${
                      isDirty
                        ? 'border border-[var(--accent)] bg-[var(--accent)] text-white shadow-sm hover:opacity-95'
                        : 'border border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)]'
                    }`}
                  >
                    <Save className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{saving ? 'جارٍ الحفظ...' : 'حفظ التغييرات'}</span>
                  </button>
                )}
                {canPublish &&
                  (form.status !== 'published' ? (
                    <button
                      type="button"
                      tabIndex={showFloatingBar ? 0 : -1}
                      onClick={() => void handleSaveBook('published')}
                      disabled={saving}
                      className="admin-btn-primary min-h-10 flex-1 justify-center px-3 py-2 text-xs active:scale-[0.99]"
                    >
                      <BookOpen className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">نشر</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      tabIndex={showFloatingBar ? 0 : -1}
                      onClick={() => void handleSaveBook('draft')}
                      disabled={saving}
                      className="admin-btn min-h-10 flex-1 justify-center px-3 py-2 text-xs active:scale-[0.99]"
                    >
                      <span className="truncate">إرجاع لمسودة</span>
                    </button>
                  ))}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
