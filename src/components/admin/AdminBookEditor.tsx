import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Eye,
  FileText,
  Image as ImageIcon,
  Layers,
  List,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Upload,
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
  canManageAdminActions,
  deleteBookChapter,
  deleteBookPage,
  generateWebpThumbnail,
  listBookChapters,
  listBookPages,
  reorderBookChapters,
  reorderBookPages,
  saveBookChapter,
  saveCatalogBook,
  STATUS_LABELS_AR,
  uploadFileToStorage,
  upsertBookPage,
  writeAuditLog,
  type ActiveUploadHandle,
  type AdminActor,
} from '../../lib/cmsService';
import { convertCmsBookToLibraryEntry, THEME_PALETTES } from '../../data/library';
import { extractPageNumberHint, naturalCompareFilenames } from '../../lib/bookPagination';
import { buildBookShareUrl } from '../../lib/routing';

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

function createEmptyBook(nextOrder: number): CmsBookRecord {
  const padded = String(nextOrder).padStart(2, '0');
  return {
    id: '',
    slug: '',
    orderNumber: padded,
    sortOrder: nextOrder,
    status: 'draft',
    featuredOnHome: false,
    offlineEnabled: true,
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
  const isNewInitial = !initialBook;
  const [isNew, setIsNew] = useState(isNewInitial);
  const [activeTab, setActiveTab] = useState<EditorTab>('metadata');
  const [form, setForm] = useState<CmsBookRecord>(
    () => initialBook ?? createEmptyBook(existingCount + 1)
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
  const [pdfUploadPct, setPdfUploadPct] = useState<number | null>(null);
  const activePdfUploadRef = useRef<ActiveUploadHandle | null>(null);

  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [batchUploading, setBatchUploading] = useState(false);
  const [autoGenerateThumbs, setAutoGenerateThumbs] = useState(true);
  const [expectedPageCount, setExpectedPageCount] = useState<number>(
    initialBook?.totalPages ?? 0
  );
  const cancelBatchRef = useRef(false);

  // Chapter draft form
  const [editingChapterId, setEditingChapterId] = useState<string | null>(null);
  const [chapterTitle, setChapterTitle] = useState('');
  const [chapterPdfPage, setChapterPdfPage] = useState(1);
  const [chapterPrintedPage, setChapterPrintedPage] = useState(0);
  const [chapterSection, setChapterSection] = useState<'front' | 'chapter' | 'back'>('chapter');
  const [savingChapter, setSavingChapter] = useState(false);

  const canArchiveOrDelete = canManageAdminActions(actor.role);

  const loadSubcollections = useCallback(async (bookId: string) => {
    if (!bookId) return;
    setLoadingSub(true);
    try {
      const [loadedPages, loadedChapters] = await Promise.all([
        listBookPages(bookId),
        listBookChapters(bookId),
      ]);
      setPages(loadedPages);
      setChapters(loadedChapters);
      if (loadedPages.length > 0) {
        setExpectedPageCount((prev) => Math.max(prev, loadedPages.length));
      }
    } catch {
      onToast('تعذر تحميل الصفحات أو الفهرس لهذا الكتاب.', 'error');
    } finally {
      setLoadingSub(false);
    }
  }, [onToast]);

  useEffect(() => {
    if (initialBook?.id) {
      void loadSubcollections(initialBook.id);
    }
  }, [initialBook?.id, loadSubcollections]);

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

  const handleSaveBook = async (overrideStatus?: CmsBookStatus): Promise<CmsBookRecord | null> => {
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

    const nextStatus = overrideStatus ?? form.status;
    if (nextStatus === 'published' && pages.length === 0 && safeId !== 'the-impact-remains') {
      const ok = window.confirm(
        'هذا الكتاب لا يحتوي صفحات مرفوعة بعد. هل تريد نشره ككتاب متاح رغم ذلك؟'
      );
      if (!ok) return null;
    }

    setSaving(true);
    try {
      const saved = await saveCatalogBook(
        actor,
        {
          ...form,
          id: safeId,
          slug: sanitizeBookIdDraft(form.slug || safeId) || safeId,
          keywords: parsedKeywords,
          status: nextStatus,
          totalPages: pages.length > 0 ? pages.length : form.totalPages,
          printedPagesCount:
            form.printedPagesCount > 0 ? form.printedPagesCount : pages.length || form.totalPages,
        },
        isNew
      );
      setForm(saved);
      setIsNew(false);
      onSaved(saved);
      onToast(
        overrideStatus === 'published'
          ? 'تم نشر الكتاب وإتاحته في المكتبة.'
          : overrideStatus === 'archived'
          ? 'تمت أرشفة الكتاب وإخفاؤه من الرف العام.'
          : 'تم حفظ بيانات الكتاب بنجاح.',
        'success'
      );
      return saved;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر حفظ الكتاب.';
      onToast(msg.length > 140 ? 'تعذر الحفظ: تحقق من الصلاحيات أو البيانات المدخلة.' : msg, 'error');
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
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      onToast('يُسمح فقط بصور JPG أو PNG أو WebP للغلاف.', 'error');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      onToast('حجم صورة الغلاف يجب أن لا يتجاوز 15 ميجابايت.', 'error');
      return;
    }
    const saved = await ensureBookSavedBeforeUpload();
    if (!saved) return;

    const stamp = Date.now();
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
    const coverPath = `books/${saved.id}/cover/cover-${stamp}.${ext}`;
    setCoverUploadPct(0);
    try {
      const coverHandle = uploadFileToStorage(coverPath, file, file.type, (pct) => {
        setCoverUploadPct(pct);
      });
      const coverRes = await coverHandle.promise;

      let thumbUrl = coverRes.downloadUrl;
      let thumbPath = '';
      if (autoGenerateThumbs) {
        try {
          const thumbBlob = await generateWebpThumbnail(file, 420, 0.84);
          const tExt = thumbBlob.type === 'image/webp' ? 'webp' : 'jpg';
          thumbPath = `books/${saved.id}/thumbs/cover-thumb-${stamp}.${tExt}`;
          const thumbRes = await uploadFileToStorage(thumbPath, thumbBlob, thumbBlob.type).promise;
          thumbUrl = thumbRes.downloadUrl;
        } catch {
          // Keep cover URL as thumb fallback
        }
      }

      const updated: CmsBookRecord = {
        ...saved,
        coverUrl: coverRes.downloadUrl,
        coverStoragePath: coverRes.storagePath,
        coverThumbUrl: thumbUrl,
        coverThumbStoragePath: thumbPath,
      };
      setForm(updated);
      const persisted = await saveCatalogBook(actor, updated, false);
      onSaved(persisted);
      onToast('تم رفع الغلاف وتوليد الصورة المصغرة بنجاح.', 'success');
    } catch {
      onToast('تعذر رفع الغلاف إلى Storage. تأكد من صلاحيات Storage Rules وCustom Claims.', 'error');
    } finally {
      setCoverUploadPct(null);
    }
  };

  const handlePdfUpload = async (file: File | undefined) => {
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      onToast('يرجى اختيار ملف بصيغة PDF فقط.', 'error');
      return;
    }
    if (file.size > 150 * 1024 * 1024) {
      onToast('حجم ملف PDF يجب أن لا يتجاوز 150 ميجابايت.', 'error');
      return;
    }
    const saved = await ensureBookSavedBeforeUpload();
    if (!saved) return;

    const stamp = Date.now();
    const pdfPath = `books/${saved.id}/pdf/book-${stamp}.pdf`;
    setPdfUploadPct(0);
    const handle = uploadFileToStorage(pdfPath, file, 'application/pdf', (pct) => {
      setPdfUploadPct(pct);
    });
    activePdfUploadRef.current = handle;
    try {
      const res = await handle.promise;
      const updated: CmsBookRecord = {
        ...saved,
        pdfUrl: res.downloadUrl,
        pdfStoragePath: res.storagePath,
        pdfFilename: file.name.slice(0, 180),
      };
      setForm(updated);
      const persisted = await saveCatalogBook(actor, updated, false);
      onSaved(persisted);
      onToast('تم رفع ملف PDF وربطه بالكتاب بنجاح.', 'success');
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      if (code === 'storage/canceled') {
        onToast('تم إلغاء رفع ملف PDF.', 'info');
      } else {
        onToast('تعذر رفع ملف PDF إلى Storage.', 'error');
      }
    } finally {
      activePdfUploadRef.current = null;
      setPdfUploadPct(null);
    }
  };

  const handleBatchPagesUpload = async (fileList: FileList | null) => {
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
    const nextPages = [...pages];

    for (let i = 0; i < sortedFiles.length; i++) {
      if (cancelBatchRef.current) break;
      const file = sortedFiles[i];
      const item = queue[i];

      setUploadQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'uploading', progress: 2 } : q))
      );

      try {
        if (file.size > 15 * 1024 * 1024) {
          throw new Error('تجاوز 15 ميجابايت');
        }
        const ext =
          file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
        const stamp = Date.now();
        const pageDocId = `p-${String(item.pageNumber).padStart(4, '0')}`;
        const storagePath = `books/${saved.id}/pages/page-${String(item.pageNumber).padStart(4, '0')}-${stamp}.${ext}`;

        const mainRes = await uploadFileToStorage(storagePath, file, file.type, (pct) => {
          setUploadQueue((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, progress: pct } : q))
          );
        }).promise;

        let thumbUrl = mainRes.downloadUrl;
        let thumbStoragePath = '';
        if (autoGenerateThumbs) {
          try {
            const thumbBlob = await generateWebpThumbnail(file, 340, 0.8);
            const tExt = thumbBlob.type === 'image/webp' ? 'webp' : 'jpg';
            thumbStoragePath = `books/${saved.id}/thumbs/thumb-${String(item.pageNumber).padStart(4, '0')}-${stamp}.${tExt}`;
            const thumbRes = await uploadFileToStorage(
              thumbStoragePath,
              thumbBlob,
              thumbBlob.type
            ).promise;
            thumbUrl = thumbRes.downloadUrl;
          } catch {
            // fallback to full page URL
          }
        }

        const record: Omit<CmsBookPageRecord, 'createdAtMs' | 'updatedAtMs'> = {
          id: pageDocId,
          bookId: saved.id,
          pageNumber: item.pageNumber,
          imageUrl: mainRes.downloadUrl,
          thumbUrl,
          storagePath: mainRes.storagePath,
          thumbStoragePath,
          fileName: file.name.slice(0, 180),
          sizeBytes: file.size,
        };
        await upsertBookPage(actor, record);
        const existingIdx = nextPages.findIndex((p) => p.id === pageDocId);
        const fullRec: CmsBookPageRecord = {
          ...record,
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
        };
        if (existingIdx >= 0) nextPages[existingIdx] = fullRec;
        else nextPages.push(fullRec);

        uploadedCount += 1;
        setUploadQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: 'done', progress: 100 } : q))
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : 'فشل الرفع';
        setUploadQueue((prev) =>
          prev.map((q) =>
            q.id === item.id ? { ...q, status: 'error', error: message.slice(0, 80) } : q
          )
        );
      }
    }

    nextPages.sort((a, b) => a.pageNumber - b.pageNumber);
    setPages(nextPages);
    setBatchUploading(false);

    if (uploadedCount > 0) {
      const updatedBook = await saveCatalogBook(
        actor,
        {
          ...saved,
          totalPages: nextPages.length,
          printedPagesCount: saved.printedPagesCount || nextPages.length,
          coverUrl: saved.coverUrl || nextPages[0]?.imageUrl || '',
          coverThumbUrl: saved.coverThumbUrl || nextPages[0]?.thumbUrl || '',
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
        `Uploaded ${uploadedCount}/${sortedFiles.length} pages`
      );
      onToast(`تم رفع ${uploadedCount} صفحة من أصل ${sortedFiles.length}.`, 'success');
    } else {
      onToast('فشل رفع الصفحات. تحقق من إعدادات Firebase Storage Rules.', 'error');
    }
  };

  const handleReplaceSinglePage = async (page: CmsBookPageRecord, file: File | undefined) => {
    if (!file || !form.id) return;
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      onToast('صيغة الصورة غير مدعومة.', 'error');
      return;
    }
    try {
      const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
      const stamp = Date.now();
      const storagePath = `books/${form.id}/pages/page-${String(page.pageNumber).padStart(4, '0')}-${stamp}.${ext}`;
      const res = await uploadFileToStorage(storagePath, file, file.type).promise;
      let thumbUrl = res.downloadUrl;
      let thumbStoragePath = '';
      if (autoGenerateThumbs) {
        try {
          const thumbBlob = await generateWebpThumbnail(file, 340, 0.8);
          const tExt = thumbBlob.type === 'image/webp' ? 'webp' : 'jpg';
          thumbStoragePath = `books/${form.id}/thumbs/thumb-${String(page.pageNumber).padStart(4, '0')}-${stamp}.${tExt}`;
          const tRes = await uploadFileToStorage(thumbStoragePath, thumbBlob, thumbBlob.type).promise;
          thumbUrl = tRes.downloadUrl;
        } catch {
          // fallback
        }
      }
      await upsertBookPage(actor, {
        ...page,
        imageUrl: res.downloadUrl,
        thumbUrl,
        storagePath: res.storagePath,
        thumbStoragePath,
        fileName: file.name.slice(0, 180),
        sizeBytes: file.size,
      });
      await loadSubcollections(form.id);
      onToast(`تم استبدال الصفحة ${page.pageNumber} بنجاح.`, 'success');
    } catch {
      onToast('تعذر استبدال الصفحة.', 'error');
    }
  };

  const handleDeleteSinglePage = async (page: CmsBookPageRecord) => {
    if (!window.confirm(`هل تريد حذف الصفحة رقم ${page.pageNumber} نهائياً؟`)) return;
    try {
      await deleteBookPage(actor, form.id, page);
      const remaining = pages.filter((p) => p.id !== page.id);
      setPages(remaining);
      onToast(`تم حذف الصفحة ${page.pageNumber}.`, 'success');
    } catch {
      onToast('تعذر حذف الصفحة.', 'error');
    }
  };

  const handleMovePage = async (index: number, direction: -1 | 1) => {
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
    if (!window.confirm(`حذف الفصل «${ch.title}» من الفهرس؟`)) return;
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
    <div className="space-y-6">
      {/* Top sticky action bar */}
      <div className="luxury-panel brass-hairline-top flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3.5 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="icon-btn h-9 w-9 shrink-0 rounded-xl"
            aria-label="العودة لقائمة الكتب"
          >
            <ArrowRight className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold text-[var(--ink)] sm:text-lg">
              {isNew ? 'إضافة كتاب جديد' : `تعديل: ${form.title || form.id}`}
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)]">
              <span className="inline-flex items-center rounded-md border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2 py-0.5 font-medium text-[var(--ink)]">
                {STATUS_LABELS_AR[form.status]}
              </span>
              {form.id && <span dir="ltr">{form.id}</span>}
              {pages.length > 0 && <span>• {pages.length} صفحة</span>}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isNew && (
            <button
              type="button"
              onClick={handleOpenPreview}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-medium text-[var(--ink)] transition hover:border-[var(--border-strong)]"
            >
              <Eye className="h-3.5 w-3.5" />
              معاينة القارئ
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSaveBook()}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--accent)] transition hover:opacity-90 disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'جارٍ الحفظ...' : 'حفظ التغييرات'}
          </button>
          {form.status !== 'published' ? (
            <button
              type="button"
              onClick={() => void handleSaveBook('published')}
              disabled={saving}
              className="btn-brass inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-60"
            >
              <BookOpen className="h-3.5 w-3.5" />
              نشر في المكتبة
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleSaveBook('draft')}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] px-3.5 py-2 text-xs font-medium text-[var(--ink-muted)] transition hover:text-[var(--ink)]"
            >
              إرجاع لمسودة
            </button>
          )}
          {!isNew && canArchiveOrDelete && (
            <>
              {form.status !== 'archived' && (
                <button
                  type="button"
                  onClick={() => void handleSaveBook('archived')}
                  disabled={saving}
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-hairline)] px-3 py-2 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  title="أرشفة الكتاب"
                >
                  <Archive className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onRequestDelete(form, pages.length, chapters.length)}
                className="inline-flex items-center gap-1 rounded-xl border border-red-600/30 bg-red-500/8 px-3 py-2 text-xs text-red-700 hover:bg-red-500/15 dark:text-red-400"
                title="حذف الكتاب"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[var(--border-hairline)] pb-2">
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
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-[var(--accent)] text-white shadow-sm'
                  : 'text-[var(--ink-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: METADATA */}
      {activeTab === 'metadata' && (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="luxury-panel space-y-4 rounded-2xl p-5 lg:col-span-2">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  عنوان الكتاب *
                </label>
                <input
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="مثال: يبقى الأثر"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  العنوان الفرعي
                </label>
                <input
                  value={form.subtitle}
                  onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                  placeholder="وصف مختصر يظهر أسفل العنوان"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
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
              <div>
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
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  التصنيف
                </label>
                <input
                  list="cms-categories-list"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
                <datalist id="cms-categories-list">
                  {categories.map((c) => (
                    <option key={c.id} value={c.name} />
                  ))}
                </datalist>
              </div>
              <div>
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

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  سنة الإصدار
                </label>
                <input
                  value={form.year}
                  onChange={(e) => setForm({ ...form, year: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  الطبعة
                </label>
                <input
                  value={form.edition}
                  onChange={(e) => setForm({ ...form, edition: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  مدينة النشر
                </label>
                <input
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  الترقيم الدولي (ISBN)
                </label>
                <input
                  dir="ltr"
                  value={form.isbn}
                  onChange={(e) => setForm({ ...form, isbn: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  رقم الإيداع
                </label>
                <input
                  dir="ltr"
                  value={form.depositNumber}
                  onChange={(e) => setForm({ ...form, depositNumber: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  اللغة
                </label>
                <select
                  value={form.language}
                  onChange={(e) => setForm({ ...form, language: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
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

          <div className="space-y-5">
            <div className="luxury-panel space-y-4 rounded-2xl p-5">
              <h3 className="text-sm font-bold text-[var(--ink)]">النشر والعرض</h3>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--ink)]">
                  حالة الإصدار
                </label>
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value as CmsBookStatus })}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                >
                  <option value="draft">مسودة (مخفي عن الزوار)</option>
                  <option value="coming-soon">قريباً (يظهر للتشويق والتنبيه)</option>
                  <option value="published">منشور (متاح للقراءة فوراً)</option>
                  {canArchiveOrDelete && <option value="archived">مؤرشف</option>}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                    الرقم التسلسلي
                  </label>
                  <input
                    value={form.orderNumber}
                    onChange={(e) => setForm({ ...form, orderNumber: e.target.value })}
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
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
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  جدولة نشر اختيارية (معلوماتي)
                </label>
                <input
                  type="date"
                  value={form.scheduledPublishAt}
                  onChange={(e) => setForm({ ...form, scheduledPublishAt: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs text-[var(--ink)]">
                <input
                  type="checkbox"
                  checked={form.featuredOnHome}
                  onChange={(e) => setForm({ ...form, featuredOnHome: e.target.checked })}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                إبراز الكتاب في الصفحة الرئيسية
              </label>

              <label className="flex items-center gap-2.5 text-xs text-[var(--ink)]">
                <input
                  type="checkbox"
                  checked={form.offlineEnabled}
                  onChange={(e) => setForm({ ...form, offlineEnabled: e.target.checked })}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                إتاحة تحميل الكتاب للقراءة بدون إنترنت (Offline)
              </label>
            </div>

            <div className="luxury-panel space-y-3 rounded-2xl p-5">
              <h3 className="text-sm font-bold text-[var(--ink)]">الهوية اللونية للكتاب</h3>
              <div className="grid grid-cols-3 gap-2">
                {(['brass', 'lapis', 'cedar'] as BookThemeKey[]).map((key) => {
                  const palette = THEME_PALETTES[key];
                  const selected = form.themeKey === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setForm({ ...form, themeKey: key })}
                      className={`flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-center transition ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <span
                        className="h-6 w-6 rounded-full shadow-inner"
                        style={{ backgroundColor: palette.swatchHex }}
                      />
                      <span className="text-[11px] font-medium text-[var(--ink)]">
                        {palette.nameAr}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {shareUrl && (
              <div className="luxury-panel rounded-2xl p-4 text-xs">
                <div className="font-semibold text-[var(--ink)]">رابط المشاركة المباشر</div>
                <div
                  dir="ltr"
                  className="mt-1.5 truncate rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-[var(--ink-muted)]"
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
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="luxury-panel space-y-4 rounded-2xl p-5">
            <h3 className="text-sm font-bold text-[var(--ink)]">صورة الغلاف والمصغرة</h3>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <div className="flex h-44 w-32 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]">
                {form.coverThumbUrl || form.coverUrl ? (
                  <img
                    src={form.coverThumbUrl || form.coverUrl}
                    alt="معاينة الغلاف"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <ImageIcon className="h-7 w-7 text-[var(--ink-muted)]" />
                )}
              </div>
              <div className="flex-1 space-y-3">
                <label className="btn-brass inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold">
                  <Upload className="h-3.5 w-3.5" />
                  رفع صورة غلاف (JPG / PNG / WebP)
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => void handleCoverUpload(e.target.files?.[0])}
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

          <div className="luxury-panel space-y-4 rounded-2xl p-5">
            <h3 className="text-sm font-bold text-[var(--ink)]">ملف PDF للتحميل</h3>
            <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
              ارفع نسخة PDF إلى Firebase Storage (حتى 150 ميجابايت) أو أدخل رابطاً مباشراً من Cloudflare R2 / CDN.
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="btn-brass inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold">
                <Upload className="h-3.5 w-3.5" />
                رفع ملف PDF
                <input
                  type="file"
                  accept="application/pdf"
                  className="hidden"
                  onChange={(e) => void handlePdfUpload(e.target.files?.[0])}
                />
              </label>
              {pdfUploadPct !== null && (
                <button
                  type="button"
                  onClick={() => activePdfUploadRef.current?.cancel()}
                  className="rounded-xl border border-red-600/30 px-3 py-2 text-xs text-red-700 dark:text-red-400"
                >
                  إلغاء الرفع
                </button>
              )}
            </div>
            {pdfUploadPct !== null && (
              <div className="space-y-1">
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--border-hairline)]">
                  <div
                    className="h-full bg-[var(--accent)] transition-all"
                    style={{ width: `${pdfUploadPct}%` }}
                  />
                </div>
                <div className="text-[11px] text-[var(--ink-muted)]">
                  تقدم رفع PDF: {pdfUploadPct}%
                </div>
              </div>
            )}
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  رابط تحميل PDF
                </label>
                <input
                  dir="ltr"
                  value={form.pdfUrl}
                  onChange={(e) => setForm({ ...form, pdfUrl: e.target.value })}
                  placeholder="https://..."
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  اسم الملف عند التنزيل
                </label>
                <input
                  value={form.pdfFilename}
                  onChange={(e) => setForm({ ...form, pdfFilename: e.target.value })}
                  placeholder="book-title.pdf"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PAGES */}
      {activeTab === 'pages' && (
        <div className="space-y-5">
          <div className="luxury-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[var(--ink)]">
                مدير صفحات الكتاب (يدعم أي عدد صفحات)
              </h3>
              <p className="text-xs text-[var(--ink-muted)]">
                ارفع دفعة صور (JPG / PNG / WebP) وسيتم ترتيبها تلقائياً حسب الرقم وتوليد مصغرات WebP خفيفة.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                العدد المتوقع:
                <input
                  type="number"
                  min={0}
                  max={2000}
                  value={expectedPageCount}
                  onChange={(e) => setExpectedPageCount(Math.max(0, Number(e.target.value) || 0))}
                  className="w-20 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-2 py-1 text-center text-xs text-[var(--ink)]"
                />
              </label>
              <label
                className={`btn-brass inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
                  batchUploading ? 'pointer-events-none opacity-60' : ''
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                رفع صفحات (متعدد)
                <input
                  type="file"
                  multiple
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
                    <span className="truncate text-[var(--ink)]">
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
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {pages.map((page, idx) => (
                <div
                  key={page.id}
                  className="luxury-panel group overflow-hidden rounded-xl border border-[var(--border-hairline)]"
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
                      className="h-full w-full object-cover transition group-hover:scale-105"
                    />
                    <span className="absolute right-1.5 top-1.5 rounded-md bg-black/65 px-2 py-0.5 text-[10px] font-bold text-white">
                      {page.pageNumber}
                    </span>
                  </button>
                  <div className="flex items-center justify-between border-t border-[var(--border-hairline)] px-1.5 py-1">
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => void handleMovePage(idx, -1)}
                        className="rounded p-1 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-30"
                        title="تقديم"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === pages.length - 1}
                        onClick={() => void handleMovePage(idx, 1)}
                        className="rounded p-1 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-30"
                        title="تأخير"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-0.5">
                      <label
                        className="cursor-pointer rounded p-1 text-[var(--ink-muted)] hover:text-[var(--accent)]"
                        title="استبدال الصورة"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            void handleReplaceSinglePage(page, e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSinglePage(page)}
                        className="rounded p-1 text-[var(--ink-muted)] hover:text-red-600"
                        title="حذف الصفحة"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: CHAPTERS */}
      {activeTab === 'chapters' && (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="luxury-panel space-y-4 rounded-2xl p-5">
            <h3 className="text-sm font-bold text-[var(--ink)]">
              {editingChapterId ? 'تعديل فصل' : 'إضافة فصل جديد للفهرس'}
            </h3>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                عنوان الفصل *
              </label>
              <input
                value={chapterTitle}
                onChange={(e) => setChapterTitle(e.target.value)}
                placeholder="مثال: البدايات الأولى"
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  رقم صفحة الملف
                </label>
                <input
                  type="number"
                  min={1}
                  max={2000}
                  value={chapterPdfPage}
                  onChange={(e) => setChapterPdfPage(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  الصفحة المطبوعة
                </label>
                <input
                  type="number"
                  min={0}
                  max={2000}
                  value={chapterPrintedPage}
                  onChange={(e) => setChapterPrintedPage(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                القسم
              </label>
              <select
                value={chapterSection}
                onChange={(e) =>
                  setChapterSection(e.target.value as 'front' | 'chapter' | 'back')
                }
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--ink)]"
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
                disabled={savingChapter}
                className="btn-brass inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold"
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
                  className="rounded-xl border border-[var(--border-hairline)] px-3 py-2.5 text-xs text-[var(--ink-muted)]"
                >
                  إلغاء
                </button>
              )}
            </div>
          </div>

          <div className="luxury-panel rounded-2xl p-5 lg:col-span-2">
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
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-[var(--ink)]">
                        {ch.title}
                      </div>
                      <div className="text-[11px] text-[var(--ink-muted)]">
                        صفحة الملف: {ch.pdfPage}
                        {ch.printedPage > 0 ? ` • المطبوعة: ${ch.printedPage}` : ''}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => void handleMoveChapter(idx, -1)}
                        className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === chapters.length - 1}
                        onClick={() => void handleMoveChapter(idx, 1)}
                        className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingChapterId(ch.id);
                          setChapterTitle(ch.title);
                          setChapterPdfPage(ch.pdfPage);
                          setChapterPrintedPage(ch.printedPage);
                          setChapterSection(ch.section);
                        }}
                        className="rounded-lg px-2 py-1 text-[11px] text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                      >
                        تعديل
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteChapter(ch)}
                        className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Full page preview lightbox */}
      {previewPage && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setPreviewPage(null)}
        >
          <div className="relative max-h-[90vh] max-w-3xl" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreviewPage(null)}
              className="icon-btn absolute left-3 top-3 h-9 w-9 rounded-full bg-black/60 text-white"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={previewPage.imageUrl}
              alt={`صفحة ${previewPage.pageNumber}`}
              className="max-h-[85vh] rounded-xl object-contain shadow-2xl"
            />
            <div className="mt-2 text-center text-xs text-white/80">
              صفحة {previewPage.pageNumber} — {previewPage.fileName}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
