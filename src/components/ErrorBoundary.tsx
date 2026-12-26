import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { clearDevServiceWorkersAndCaches, isDynamicImportError } from '../lib/lazyWithRetry';

interface Props {
  children: ReactNode;
  title?: string;
  description?: string;
  onBack?: () => void;
  backLabel?: string;
}

interface State {
  hasError: boolean;
  message: string;
  isChunkError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
    isChunkError: false,
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'حدث خطأ غير متوقع أثناء العرض.',
      isChunkError: isDynamicImportError(error),
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('ErrorBoundary caught:', error?.name, error?.message, errorInfo?.componentStack);
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false, message: '', isChunkError: false });
  };

  private handleFullReload = (): void => {
    if (import.meta.env.DEV) {
      void clearDevServiceWorkersAndCaches().finally(() => {
        window.location.reload();
      });
      return;
    }
    window.location.reload();
  };

  public render(): ReactNode {
    if (this.state.hasError) {
      const title = this.props.title || 'تعذّر عرض هذه الصفحة مؤقتاً';
      const description = this.state.isChunkError
        ? 'تعذّر جلب أحد ملفات التطبيق الديناميكية بسبب تحديث أو انقطاع مؤقت. اضغط «تحديث الصفحة» لتحميل أحدث نسخة.'
        : this.props.description ||
          'يمكنك إعادة المحاولة أو تحديث الصفحة للمتابعة.';
      return (
        <div
          dir="rtl"
          className="fixed inset-0 flex h-full w-full items-center justify-center overflow-y-auto bg-[var(--canvas)] p-6 text-[var(--ink)]"
        >
          <div className="max-w-md rounded-xl border border-[var(--border-hairline)] bg-[var(--surface)] p-8 text-center">
            <h2 className="font-display text-2xl font-bold">{title}</h2>
            <p className="mt-3 text-sm leading-relaxed text-[var(--ink-muted)]">
              {description}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={this.handleRetry}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <RefreshCw className="h-4 w-4" />
                إعادة المحاولة
              </button>
              <button
                type="button"
                onClick={this.handleFullReload}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-solid)] px-4 py-2.5 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                تحديث الصفحة
              </button>
              {this.props.onBack && (
                <button
                  type="button"
                  onClick={this.props.onBack}
                  className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] px-4 py-2.5 text-sm font-medium text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
                >
                  {this.props.backLabel || 'العودة'}
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
