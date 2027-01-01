import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Clock,
  FolderOpen,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Sun,
  Users,
  X,
} from 'lucide-react';
import type { CmsAuthorRecord, CmsBookRecord, CmsCategoryRecord, ThemeMode } from '../../types';
import { STATUS_LABELS_AR } from '../../lib/cmsService';

export interface CommandPaletteNavItem {
  id: string;
  label: string;
  group: string;
  icon: typeof BookOpen;
}

interface AdminCommandPaletteProps {
  open: boolean;
  onClose: () => void;
  navItems: CommandPaletteNavItem[];
  books: CmsBookRecord[];
  categories: CmsCategoryRecord[];
  authors: CmsAuthorRecord[];
  canEdit: boolean;
  theme: ThemeMode;
  onSelectSection: (id: string) => void;
  onEditBook: (book: CmsBookRecord) => void;
  onNewBook: () => void;
  onNewUpcoming: () => void;
  onRefresh: () => void;
  onToggleTheme: () => void;
  onExitToLibrary: () => void;
}

interface PaletteEntry {
  key: string;
  label: string;
  hint: string;
  group: string;
  icon: typeof BookOpen;
  onSelect: () => void;
}

export function AdminCommandPalette({
  open,
  onClose,
  navItems,
  books,
  categories,
  authors,
  canEdit,
  theme,
  onSelectSection,
  onEditBook,
  onNewBook,
  onNewUpcoming,
  onRefresh,
  onToggleTheme,
  onExitToLibrary,
}: AdminCommandPaletteProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteEntry[] = [];

    // Quick Actions
    const actions: PaletteEntry[] = [];
    if (canEdit) {
      actions.push({
        key: 'action-new-book',
        label: 'إضافة كتاب جديد',
        hint: 'إنشاء كتاب داخل محرر الكتب',
        group: 'إجراءات سريعة',
        icon: Plus,
        onSelect: () => {
          onNewBook();
          onClose();
        },
      });
      actions.push({
        key: 'action-new-upcoming',
        label: 'إضافة إصدار قريباً',
        hint: 'تجهيز بطاقة إصدار قادم',
        group: 'إجراءات سريعة',
        icon: Clock,
        onSelect: () => {
          onNewUpcoming();
          onClose();
        },
      });
    }
    actions.push({
      key: 'action-refresh',
      label: 'تحديث جميع البيانات',
      hint: 'إعادة المزامنة مع قاعدة البيانات',
      group: 'إجراءات سريعة',
      icon: RefreshCw,
      onSelect: () => {
        onRefresh();
        onClose();
      },
    });
    actions.push({
      key: 'action-theme',
      label: theme === 'dark' ? 'التبديل إلى الوضع الفاتح' : 'التبديل إلى الوضع الداكن',
      hint: 'تغيير مظهر لوحة التحكم',
      group: 'إجراءات سريعة',
      icon: theme === 'dark' ? Sun : Moon,
      onSelect: () => {
        onToggleTheme();
        onClose();
      },
    });
    actions.push({
      key: 'action-library',
      label: 'فتح المكتبة العامة',
      hint: 'العودة إلى واجهة القراء',
      group: 'إجراءات سريعة',
      icon: ArrowRight,
      onSelect: () => {
        onExitToLibrary();
        onClose();
      },
    });

    for (const a of actions) {
      if (!q || a.label.toLowerCase().includes(q) || a.hint.toLowerCase().includes(q)) {
        list.push(a);
      }
    }

    // Navigation Sections
    for (const nav of navItems) {
      if (!q || nav.label.toLowerCase().includes(q) || nav.group.toLowerCase().includes(q)) {
        list.push({
          key: `nav-${nav.id}`,
          label: nav.label,
          hint: nav.group,
          group: 'الأقسام',
          icon: nav.icon,
          onSelect: () => {
            onSelectSection(nav.id);
            onClose();
          },
        });
      }
    }

    // Books (limit to 8 matches to keep list snappy)
    let bookMatches = 0;
    for (const b of books) {
      const hay = `${b.title} ${b.author} ${b.category} ${b.id}`.toLowerCase();
      if (!q || hay.includes(q)) {
        if (!q && bookMatches >= 5) continue;
        if (bookMatches >= 8) break;
        bookMatches += 1;
        list.push({
          key: `book-${b.id}`,
          label: b.title,
          hint: `${b.author} · ${STATUS_LABELS_AR[b.status]}`,
          group: 'الكتب',
          icon: BookOpen,
          onSelect: () => {
            if (canEdit) {
              onEditBook(b);
            } else {
              onSelectSection('books');
            }
            onClose();
          },
        });
      }
    }

    // Categories (only when searching)
    if (q) {
      for (const c of categories.slice(0, 50)) {
        if (c.name.toLowerCase().includes(q) || c.slug.toLowerCase().includes(q)) {
          list.push({
            key: `cat-${c.id}`,
            label: c.name,
            hint: 'تصنيف',
            group: 'التصنيفات والمؤلفون',
            icon: FolderOpen,
            onSelect: () => {
              onSelectSection('categories');
              onClose();
            },
          });
        }
      }
      for (const a of authors.slice(0, 50)) {
        if (a.name.toLowerCase().includes(q) || a.bio.toLowerCase().includes(q)) {
          list.push({
            key: `author-${a.id}`,
            label: a.name,
            hint: 'مؤلف',
            group: 'التصنيفات والمؤلفون',
            icon: Users,
            onSelect: () => {
              onSelectSection('authors');
              onClose();
            },
          });
        }
      }
    }

    return list;
  }, [
    query,
    navItems,
    books,
    categories,
    authors,
    canEdit,
    theme,
    onSelectSection,
    onEditBook,
    onNewBook,
    onNewUpcoming,
    onRefresh,
    onToggleTheme,
    onExitToLibrary,
    onClose,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (entries.length === 0 ? 0 : (prev + 1) % entries.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          entries.length === 0 ? 0 : (prev - 1 + entries.length) % entries.length
        );
      } else if (e.key === 'Enter' && entries[activeIndex]) {
        e.preventDefault();
        entries[activeIndex].onSelect();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, entries, activeIndex, onClose]);

  if (!open) return null;

  let lastGroup = '';

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[90] flex items-start justify-center bg-black/60 px-3 pt-[6dvh] backdrop-blur-sm sm:px-4 sm:pt-[12vh]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="البحث والانتقال السريع"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="luxury-panel brass-hairline-top flex max-h-[82dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl shadow-2xl sm:max-h-[70vh]"
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border-hairline)] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--accent)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث عن كتاب، تصنيف، مؤلف، أو إجراء..."
            className="w-full bg-transparent text-sm text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)]"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق البحث السريع"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="quiet-scroll flex-1 overflow-y-auto p-2">
          {entries.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--ink-muted)]">
              لا توجد نتائج مطابقة لبحثك.
            </div>
          ) : (
            entries.map((item, idx) => {
              const showHeader = item.group !== lastGroup;
              lastGroup = item.group;
              const Icon = item.icon;
              const isSelected = idx === activeIndex;

              return (
                <div key={item.key}>
                  {showHeader && (
                    <div className="px-3 pb-1 pt-2.5 text-[11px] font-semibold text-[var(--ink-muted)]">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={item.onSelect}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-right text-sm transition ${
                      isSelected
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--ink)] hover:bg-[var(--surface-elevated)]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          isSelected ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]'
                        }`}
                      />
                      <span className="truncate font-medium">{item.label}</span>
                    </div>
                    <span className="shrink-0 truncate text-[11px] text-[var(--ink-muted)]">
                      {item.hint}
                    </span>
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="hidden items-center justify-between border-t border-[var(--border-hairline)] bg-[var(--surface-elevated)]/60 px-4 py-2 text-[11px] text-[var(--ink-muted)] sm:flex">
          <span>استخدم الأسهم للتنقل و Enter للاختيار</span>
          <span className="font-mono">Esc للإغلاق</span>
        </div>
      </div>
    </div>
  );
}
