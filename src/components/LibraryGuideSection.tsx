import { useState } from 'react';
import { BookOpen, ChevronDown, Compass, MessageCircle, ShieldCheck } from 'lucide-react';
import { LIBRARY_BRAND } from '../data/library';

interface LibraryGuideSectionProps {
  availableCount: number;
  upcomingCount: number;
  categoriesCount: number;
  onBrowseShelf: () => void;
  onOpenPrivacy: () => void;
}

const ACQUISITION_STEPS = [
  {
    num: '01',
    Icon: Compass,
    title: 'اختر كتابك واستعرض تفاصيله',
    desc: 'تصفّح الرف أو العرض الشبكي، واطّلع على النبذة المختصرة والفهرس قبل فتح الكتاب.',
  },
  {
    num: '02',
    Icon: MessageCircle,
    title: 'اقرأ مجانًا أو اقتنِ عبر واتساب',
    desc: 'الكتب المجانية تفتح فورًا، وللإصدارات المدفوعة يتم الطلب والتفعيل مباشرة لحسابك عبر واتساب.',
  },
  {
    num: '03',
    Icon: BookOpen,
    title: 'قراءة مريحة وتقدّم محفوظ',
    desc: 'استكمل قراءتك من حيث توقفت مع حفظ الصفحة والعلامات المرجعية ومزامنتها مع حسابك.',
  },
];

function AcquisitionStepsList({ idPrefix }: { idPrefix: string }) {
  const [openStep, setOpenStep] = useState<string | null>(null);

  return (
    <>
      {/* Compact, collapsible presentation on phones. */}
      <div className="mt-4 grid gap-2 sm:hidden">
        {ACQUISITION_STEPS.map(({ num, Icon, title, desc }) => {
          const isOpen = openStep === num;
          const panelId = `${idPrefix}-step-${num}`;

          return (
            <div
              key={num}
              className="overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] transition-colors"
            >
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpenStep(isOpen ? null : num)}
                className="flex min-h-14 w-full items-center gap-3 p-3 text-start transition-colors hover:bg-[var(--accent-soft)]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]"
              >
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="font-mono-num text-xs font-semibold text-[var(--ink-muted)]/70">
                  {num}
                </span>
                <span className="min-w-0 flex-1 text-sm font-bold leading-snug text-[var(--ink)]">
                  {title}
                </span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-[var(--ink-muted)] transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>
              <div
                id={panelId}
                aria-hidden={!isOpen}
                className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
              >
                <div className="overflow-hidden">
                  <p className="border-t border-[var(--border-hairline)] px-4 py-3 text-xs leading-relaxed text-[var(--ink-muted)]">
                    {desc}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Keep the existing three-card layout on tablets and desktop. */}
      <div className="mt-4 hidden gap-3 sm:grid sm:grid-cols-3">
        {ACQUISITION_STEPS.map(({ num, Icon, title, desc }) => (
          <div
            key={num}
            className="flex flex-col rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-4 transition-colors hover:border-[var(--border-strong)]"
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                <Icon className="h-4 w-4" />
              </span>
              <span className="font-mono-num text-xs font-semibold text-[var(--ink-muted)]/70">
                {num}
              </span>
            </div>
            <h4 className="font-display mt-3 text-sm font-bold leading-snug text-[var(--ink)]">
              {title}
            </h4>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">{desc}</p>
          </div>
        ))}
      </div>
    </>
  );
}

export function AcquisitionStepsSection() {
  return (
    <section
      id="library-steps"
      aria-labelledby="library-steps-heading"
      className="scroll-mt-24 mt-14 border-t border-[var(--border-hairline)] pt-10 sm:mt-16 sm:pt-12"
    >
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold text-[var(--accent)]">كيف تبدأ؟</p>
          <h2
            id="library-steps-heading"
            className="font-display mt-1.5 text-lg font-bold text-[var(--ink)] sm:text-xl"
          >
            طريقة الاقتناء والقراءة في 3 خطوات
          </h2>
        </div>
      </div>
      <AcquisitionStepsList idPrefix="library-steps" />
    </section>
  );
}

export function LibraryGuideSection({
  availableCount,
  upcomingCount,
  categoriesCount,
  onBrowseShelf,
  onOpenPrivacy,
}: LibraryGuideSectionProps) {
  return (
    <section
      id="library-guide"
      className="scroll-mt-24 mt-14 border-t border-[var(--border-hairline)] pt-12 sm:mt-16 sm:pt-14"
    >
      <div className="grid gap-8 lg:grid-cols-12 lg:items-start lg:gap-10">
        {/* About library */}
        <div className="lg:col-span-5">
          <p className="text-xs font-semibold text-[var(--accent)]">عن المكتبة</p>
          <h2 className="font-display mt-2 text-2xl font-bold text-[var(--ink)] sm:text-3xl">
            {LIBRARY_BRAND.title}
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-[var(--ink-muted)]">
            {LIBRARY_BRAND.description}
          </p>

          <div className="mt-6 grid grid-cols-3 gap-3 border-t border-[var(--border-hairline)] pt-5">
            <div>
              <div className="font-mono-num text-xl font-bold text-[var(--ink)] sm:text-2xl">
                {availableCount}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">إصدار متاح</div>
            </div>
            <div>
              <div className="font-mono-num text-xl font-bold text-[var(--ink)] sm:text-2xl">
                {categoriesCount}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">تصنيف معرفي</div>
            </div>
            <div>
              <div className="font-mono-num text-xl font-bold text-[var(--ink)] sm:text-2xl">
                {upcomingCount}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">يصدر قريبًا</div>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onBrowseShelf}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-solid)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
            >
              <BookOpen className="h-3.5 w-3.5" />
              تصفّح الإصدارات
            </button>
            <button
              type="button"
              onClick={onOpenPrivacy}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              الخصوصية وأمان البيانات
            </button>
          </div>
        </div>

        {/* How to buy & read in 3 steps */}
        <div className="lg:col-span-7">
          <p className="text-xs font-semibold text-[var(--accent)]">كيف تبدأ؟</p>
          <h3 className="font-display mt-2 text-lg font-bold text-[var(--ink)] sm:text-xl">
            طريقة الاقتناء والقراءة في 3 خطوات
          </h3>
          <AcquisitionStepsList idPrefix="library-guide" />
        </div>
      </div>
    </section>
  );
}
