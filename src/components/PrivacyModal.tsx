import { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, ShieldCheck, Trash2, AlertTriangle, FileText, ChevronDown, User, Tag, Rss } from 'lucide-react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { USAGE_POLICY_ITEMS } from '../data/usagePolicy';

interface PrivacyModalProps {
  open: boolean;
  isSignedIn: boolean;
  userEmail?: string | null;
  firstCategorySlug?: string | null;
  onOpenAuthor?: (slug: string) => void;
  onOpenCategory?: (slug: string) => void;
  onClose: () => void;
  onDeleteAllData: () => Promise<void>;
}

export function PrivacyModal({
  open,
  isSignedIn,
  userEmail,
  firstCategorySlug,
  onOpenAuthor,
  onOpenCategory,
  onClose,
  onDeleteAllData,
}: PrivacyModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, open);
  const [confirming, setConfirming] = useState(false);
  const [policyExpanded, setPolicyExpanded] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleConfirmDelete = async () => {
    setDeleting(true);
    setErrorMsg(null);
    try {
      await onDeleteAllData();
      setConfirming(false);
      onClose();
    } catch {
      setErrorMsg('تعذر حذف البيانات الآن. يرجى إعادة المحاولة.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="privacy-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/62 px-[max(0.75rem,var(--safe-x))] py-4 backdrop-blur-md"
          onClick={onClose}
        >
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="الخصوصية وإدارة البيانات"
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="luxury-panel flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl text-[var(--ink)]"
          >
            <div className="brass-hairline-top h-[1.5px] w-full shrink-0" />
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-hairline)] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[var(--accent)]" />
                <h2 className="font-display text-lg font-bold sm:text-xl">
                  الخصوصية وإدارة بياناتك
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setConfirming(false);
                  onClose();
                }}
                aria-label="إغلاق نافذة الخصوصية"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="quiet-scroll flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm leading-relaxed text-[var(--ink)]/90">
              <p>
                نحترم خصوصيتك بالكامل. لا يستخدم الموقع ملفات تتبّع إعلانية أو يشارك بياناتك مع
                أي جهة خارجية.
              </p>

              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]/70 p-3.5">
                <h3 className="text-xs font-bold text-[var(--ink)]">ما الذي يُحفظ في حسابك؟</h3>
                <ul className="mt-2 list-inside list-disc space-y-1 text-xs text-[var(--ink-muted)]">
                  <li>آخر صفحة وصلت إليها في كل كتاب لمواصلة القراءة من أي جهاز.</li>
                  <li>الإشارات المرجعية والملاحظات الشخصية وقائمة «أرغب بقراءته».</li>
                  <li>تفضيلات القراءة (الوضع النهاري/الليلي، عرض الصفحات، الصوت).</li>
                  <li>عند طلب تنبيه لإصدار قادم، يُحفظ بريدك لإرسال الإشعار فقط ولا يظهر لأي زائر.</li>
                </ul>
              </div>

              <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)]/70 p-3.5">
                <button
                  type="button"
                  onClick={() => setPolicyExpanded((prev) => !prev)}
                  aria-expanded={policyExpanded}
                  className="flex w-full items-center justify-between gap-2 text-right"
                >
                  <span className="flex items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                    <span className="text-sm font-bold text-[var(--ink)]">سياسة الاستخدام</span>
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-[var(--ink-muted)] transition-transform duration-200 ${
                      policyExpanded ? 'rotate-180 text-[var(--accent)]' : ''
                    }`}
                  />
                </button>

                {policyExpanded && (
                  <div className="mt-4 space-y-3">
                    {USAGE_POLICY_ITEMS.map((item) => (
                      <div
                        key={item.title}
                        className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3.5"
                      >
                        <h4 className="text-xs font-bold text-[var(--ink)]">{item.title}</h4>
                        <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">{item.body}</p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <div className="rounded-xl border border-red-500/20 bg-red-500/[0.04] p-3.5">
                <div className="flex items-start gap-2.5">
                  <Trash2 className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-xs font-bold text-red-700 dark:text-red-400">
                      حذف جميع البيانات{isSignedIn ? ' والحساب' : ' المحلية'}
                    </h3>
                    <p className="mt-1 text-xs text-[var(--ink-muted)]">
                      {isSignedIn
                        ? `سيؤدي ذلك إلى حذف كل تقدمك وإشاراتك وملاحظاتك المرتبطة بالحساب (${userEmail || 'Google'}) من السحابة وهذا الجهاز فوراً.`
                        : 'سيؤدي ذلك إلى مسح كل تقدم القراءة والإشارات والملاحظات وقائمة الرغبات المحفوظة على هذا المتصفح.'}
                    </p>

                    {!confirming ? (
                      <button
                        type="button"
                        onClick={() => setConfirming(true)}
                        className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg border border-red-500/35 px-3 text-xs font-semibold text-red-700 transition-colors hover:bg-red-600 hover:text-white dark:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        حذف بياناتي نهائياً
                      </button>
                    ) : (
                      <div className="mt-3 space-y-2.5 rounded-lg border border-red-500/30 bg-[var(--surface-solid)] p-3">
                        <div className="flex items-center gap-2 text-xs font-semibold text-red-700 dark:text-red-400">
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          <span>هل أنت متأكد؟ لا يمكن التراجع عن هذا الإجراء.</span>
                        </div>
                        {errorMsg && (
                          <p className="text-xs text-red-600 dark:text-red-400">{errorMsg}</p>
                        )}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={deleting}
                            onClick={() => void handleConfirmDelete()}
                            className="inline-flex h-9 items-center justify-center rounded-lg bg-red-600 px-3.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                          >
                            {deleting ? 'جارٍ الحذف...' : 'نعم، احذف نهائياً'}
                          </button>
                          <button
                            type="button"
                            disabled={deleting}
                            onClick={() => setConfirming(false)}
                            className="inline-flex h-9 items-center justify-center rounded-lg border border-[var(--border-hairline)] px-3 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
                          >
                            إلغاء
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <nav
              aria-label="روابط المكتبة العامة"
              className="flex shrink-0 flex-wrap items-center justify-center gap-x-5 gap-y-2 border-t border-[var(--border-hairline)] bg-[var(--surface-elevated)]/60 px-5 py-3 text-xs text-[var(--ink-muted)]"
            >
              {onOpenAuthor && (
                <a
                  href="/authors/khaled-albalahdi"
                  onClick={(e) => {
                    e.preventDefault();
                    setConfirming(false);
                    onClose();
                    onOpenAuthor('khaled-albalahdi');
                  }}
                  className="inline-flex items-center gap-1.5 font-medium transition-colors hover:text-[var(--accent)]"
                >
                  <User className="h-3.5 w-3.5" />
                  <span>المؤلف</span>
                </a>
              )}
              {onOpenCategory && firstCategorySlug && (
                <a
                  href={`/categories/${encodeURIComponent(firstCategorySlug)}`}
                  onClick={(e) => {
                    e.preventDefault();
                    setConfirming(false);
                    onClose();
                    onOpenCategory(firstCategorySlug);
                  }}
                  className="inline-flex items-center gap-1.5 font-medium transition-colors hover:text-[var(--accent)]"
                >
                  <Tag className="h-3.5 w-3.5" />
                  <span>التصنيفات</span>
                </a>
              )}
              <a
                href="/feed.xml"
                className="inline-flex items-center gap-1.5 font-medium transition-colors hover:text-[var(--accent)]"
              >
                <Rss className="h-3.5 w-3.5" />
                <span>RSS</span>
              </a>
            </nav>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
