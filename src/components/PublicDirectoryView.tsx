import { ArrowRight, BookOpen, Clock, FolderOpen, Lock, QrCode, User as UserIcon } from 'lucide-react';
import type { CmsAuthorRecord, LibraryBookEntry, ThemeMode } from '../types';
import { formatBookPrice, getEffectiveBookPrice } from '../lib/bookPricing';
import { parseBookCategoryNames, SITE_NAME, slugifyAuthor, slugifyCategory } from '../lib/seo';
import { BookCoverFallback } from './BookQuickPreviewModal';
import { PublisherCrest } from './PublisherCrest';

interface PublicDirectoryViewProps {
  mode: 'author' | 'category' | 'not-found';
  slug?: string;
  books: LibraryBookEntry[];
  authors: CmsAuthorRecord[];
  theme: ThemeMode;
  unlockedBookIds: string[];
  onGoHome: () => void;
  onOpenBook: (bookId: string) => void;
  onShareBook: (bookId: string) => void;
  onOpenAuthor: (slug: string) => void;
  onOpenCategory: (slug: string) => void;
}

export function PublicDirectoryView({
  mode,
  slug = '',
  books,
  authors,
  theme,
  unlockedBookIds,
  onGoHome,
  onOpenBook,
  onShareBook,
  onOpenAuthor,
  onOpenCategory,
}: PublicDirectoryViewProps) {
  const unlockedSet = new Set(unlockedBookIds);

  const allCategories = Array.from(
    new Set(
      books
        .filter((b) => b.status === 'available')
        .flatMap((b) => parseBookCategoryNames(b.category))
    )
  );

  const matchedCategory =
    mode === 'category'
      ? allCategories.find((name) => slugifyCategory(name) === slug || name === slug) ?? null
      : null;

  const uniqueAuthors = (() => {
    const map = new Map<string, { name: string; slug: string; record?: CmsAuthorRecord }>();
    for (const a of authors) {
      const s = slugifyAuthor(a.name, a.id);
      if (!map.has(s)) map.set(s, { name: a.name, slug: s, record: a });
    }
    for (const b of books) {
      if (!b.author) continue;
      const s = slugifyAuthor(b.author);
      if (!map.has(s)) map.set(s, { name: b.author, slug: s });
    }
    return Array.from(map.values());
  })();

  const matchedAuthor =
    mode === 'author'
      ? uniqueAuthors.find((a) => a.slug === slug) ?? null
      : null;

  const filteredBooks =
    mode === 'author' && matchedAuthor
      ? books.filter((b) => slugifyAuthor(b.author) === matchedAuthor.slug)
      : mode === 'category' && matchedCategory
      ? books.filter(
          (b) =>
            b.status === 'available' &&
            parseBookCategoryNames(b.category).includes(matchedCategory)
        )
      : [];

  const isActualNotFound =
    mode === 'not-found' ||
    (mode === 'author' && !matchedAuthor) ||
    (mode === 'category' && !matchedCategory);

  return (
    <div
      dir="rtl"
      className="library-home-scroll reading-stage fixed inset-0 overflow-x-hidden overflow-y-auto quiet-scroll text-[var(--ink)]"
    >
      <header className="sticky top-0 z-40 border-b border-[var(--border-hairline)] bg-[var(--surface)] backdrop-blur-2xl">
        <div className="brass-hairline-top pointer-events-none h-[1.5px] w-full" />
        <div className="mx-auto flex h-16 max-w-[1100px] items-center justify-between gap-4 px-[max(1rem,var(--safe-x))] sm:px-[max(1.5rem,var(--safe-x))]">
          <button
            type="button"
            onClick={onGoHome}
            className="flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg py-0.5 transition-opacity hover:opacity-85"
          >
            <PublisherCrest className="h-8 w-8" />
            <span className="font-display text-lg font-bold text-[var(--ink)] sm:text-xl">
              {SITE_NAME}
            </span>
          </button>

          <button
            type="button"
            onClick={onGoHome}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] sm:text-sm"
          >
            <ArrowRight className="h-4 w-4" />
            العودة للمكتبة
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1100px] px-[max(1rem,var(--safe-x))] py-10 sm:px-[max(1.5rem,var(--safe-x))] sm:py-14">
        {isActualNotFound ? (
          <section className="mx-auto max-w-lg rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-8 text-center shadow-sm">
            <p className="font-mono-num text-5xl font-bold text-[var(--accent)]">404</p>
            <h1 className="font-display mt-3 text-2xl font-bold text-[var(--ink)]">
              الصفحة غير موجودة
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
              الرابط الذي فتحته غير متوفر أو تم نقله. يمكنك العودة إلى الصفحة الرئيسية لتصفح
              جميع إصدارات {SITE_NAME}.
            </p>
            <button
              type="button"
              onClick={onGoHome}
              className="btn-brass mt-6 inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold"
            >
              <ArrowRight className="h-4 w-4" />
              العودة إلى {SITE_NAME}
            </button>
          </section>
        ) : (
          <>
            <nav aria-label="مسار التنقل" className="mb-6 flex flex-wrap items-center gap-1.5 text-xs text-[var(--ink-muted)]">
              <button type="button" onClick={onGoHome} className="hover:text-[var(--ink)]">
                {SITE_NAME}
              </button>
              <span aria-hidden="true">/</span>
              <span className="font-medium text-[var(--ink)]">
                {mode === 'author' ? matchedAuthor?.name : matchedCategory}
              </span>
            </nav>

            <section className="mb-10 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-6 sm:p-8">
              <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
                {mode === 'author' && matchedAuthor?.record?.photoUrl ? (
                  <img
                    src={matchedAuthor.record.photoUrl}
                    alt={matchedAuthor.name}
                    referrerPolicy="no-referrer"
                    className="h-20 w-20 rounded-2xl object-cover ring-1 ring-[var(--border-strong)]"
                  />
                ) : (
                  <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
                    {mode === 'author' ? (
                      <UserIcon className="h-7 w-7" />
                    ) : (
                      <FolderOpen className="h-7 w-7" />
                    )}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--accent)]">
                    {mode === 'author' ? 'صفحة المؤلف' : 'تصنيف معرفي'}
                  </p>
                  <h1 className="font-display mt-1 text-2xl font-bold text-[var(--ink)] sm:text-4xl">
                    {mode === 'author' ? matchedAuthor?.name : matchedCategory}
                  </h1>
                  <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--ink-muted)]">
                    {mode === 'author'
                      ? matchedAuthor?.record?.bio ||
                        `جميع الإصدارات المتاحة والقادمة للمؤلف ${matchedAuthor?.name} في ${SITE_NAME}.`
                      : `تصفّح الإصدارات المتاحة ضمن تصنيف «${matchedCategory}» (${filteredBooks.length} ${
                          filteredBooks.length === 1 ? 'إصدار' : 'إصدارات'
                        }).`}
                  </p>
                </div>
              </div>
            </section>

            <section aria-label="قائمة الإصدارات">
              <h2 className="font-display mb-5 text-xl font-bold text-[var(--ink)] sm:text-2xl">
                {mode === 'author' ? 'مؤلفات الكاتب' : `إصدارات ${matchedCategory}`}
              </h2>

              {filteredBooks.length === 0 ? (
                <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-8 text-center text-sm text-[var(--ink-muted)]">
                  لا توجد إصدارات متاحة في هذه الصفحة حالياً.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredBooks.map((book) => {
                    const isAvailable = book.status === 'available';
                    const isLocked = Boolean(book.isPaid && !unlockedSet.has(book.id));
                    const priceInfo = getEffectiveBookPrice(book);
                    const cats = parseBookCategoryNames(book.category);

                    return (
                      <article
                        key={book.id}
                        className="flex flex-col rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-4 transition hover:border-[var(--border-strong)]"
                      >
                        <div className="flex gap-3.5">
                          <div className="w-20 shrink-0 overflow-hidden rounded-lg border border-[var(--border-hairline)] shadow-sm">
                            {book.coverThumbUrl ? (
                              <img
                                src={book.coverThumbUrl}
                                alt={`غلاف كتاب ${book.title}`}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                className="aspect-[1043/1451] w-full object-cover"
                              />
                            ) : (
                              <BookCoverFallback book={book} theme={theme} compact />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <h3 className="font-display text-base font-bold text-[var(--ink)] line-clamp-2">
                              {book.title}
                            </h3>
                            <button
                              type="button"
                              onClick={() => onOpenAuthor(slugifyAuthor(book.author))}
                              className="mt-1 text-xs text-[var(--accent)] hover:underline"
                            >
                              {book.author}
                            </button>
                            {cats.length > 0 && (
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {cats.map((cat) => (
                                  <button
                                    key={cat}
                                    type="button"
                                    onClick={() => onOpenCategory(slugifyCategory(cat))}
                                    className="rounded-md border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-1.5 py-0.5 text-[10.5px] text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                                  >
                                    {cat}
                                  </button>
                                ))}
                              </div>
                            )}
                            {book.summary && (
                              <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[var(--ink-muted)]">
                                {book.summary}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="mt-4 flex items-center gap-2 border-t border-[var(--border-hairline)] pt-3">
                          {isAvailable ? (
                            <button
                              type="button"
                              onClick={() => onOpenBook(book.id)}
                              className="btn-brass inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                            >
                              {isLocked ? (
                                <>
                                  <Lock className="h-3.5 w-3.5" />
                                  شراء · {formatBookPrice(priceInfo.currentPrice, book.currency)}
                                </>
                              ) : (
                                <>
                                  <BookOpen className="h-3.5 w-3.5" />
                                  اقرأ الكتاب
                                </>
                              )}
                            </button>
                          ) : (
                            <span className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-3 text-xs font-medium text-[var(--ink-muted)]">
                              <Clock className="h-3.5 w-3.5" />
                              يصدر قريباً
                            </span>
                          )}
                          {isAvailable && book.showShareQr !== false && (
                            <button
                              type="button"
                              onClick={() => onShareBook(book.id)}
                              aria-label={`مشاركة كتاب ${book.title}`}
                              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-solid)] text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                            >
                              <QrCode className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {allCategories.length > 0 && (
              <section className="mt-12 border-t border-[var(--border-hairline)] pt-8" aria-label="تصفح التصنيفات">
                <h2 className="font-display mb-3 text-base font-bold text-[var(--ink)]">
                  تصنيفات المكتبة
                </h2>
                <div className="flex flex-wrap gap-2">
                  {allCategories.map((cat) => {
                    const catSlug = slugifyCategory(cat);
                    const isCurrent = mode === 'category' && matchedCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => onOpenCategory(catSlug)}
                        className={
                          isCurrent
                            ? 'rounded-lg border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)]'
                            : 'rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--ink)]'
                        }
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
