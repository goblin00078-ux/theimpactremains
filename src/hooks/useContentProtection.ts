import { useCallback, useEffect, useRef, useState } from 'react';

interface UseContentProtectionOptions {
  /** Block right-click save, drag, and long-press saving on images/canvases. */
  protectImages: boolean;
  /** Shield book reader pages when focus is lost, tab is hidden, printing, or screenshot shortcuts are pressed. */
  protectReader: boolean;
  /** Optional toast callback for calm, rate-limited Arabic feedback. */
  onNotify?: (message: string, durationMs?: number) => void;
}

const PROTECTED_MEDIA_SELECTOR = 'img, canvas, [data-protected-media="true"]';

function isProtectedTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest(PROTECTED_MEDIA_SELECTOR));
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return (target as HTMLElement).isContentEditable;
}

export function useContentProtection({
  protectImages,
  protectReader,
  onNotify,
}: UseContentProtectionOptions) {
  const [isScreenShielded, setIsScreenShielded] = useState(false);
  const lastNotifyRef = useRef<number>(0);
  const shieldTimerRef = useRef<number | null>(null);
  const resumeTimerRef = useRef<number | null>(null);

  const notifyThrottled = useCallback(
    (message: string, durationMs = 2400) => {
      if (!onNotify) return;
      const now = Date.now();
      if (now - lastNotifyRef.current < 1800) return;
      lastNotifyRef.current = now;
      onNotify(message, durationMs);
    },
    [onNotify]
  );

  const clearTimers = useCallback(() => {
    if (shieldTimerRef.current !== null) {
      window.clearTimeout(shieldTimerRef.current);
      shieldTimerRef.current = null;
    }
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, []);

  const triggerTimedShield = useCallback(
    (durationMs = 2400, message?: string) => {
      if (!protectReader) return;
      clearTimers();
      setIsScreenShielded(true);
      if (message) notifyThrottled(message, 2800);
      shieldTimerRef.current = window.setTimeout(() => {
        shieldTimerRef.current = null;
        if (!document.hidden && document.hasFocus()) {
          setIsScreenShielded(false);
        }
      }, durationMs);
    },
    [protectReader, clearTimers, notifyThrottled]
  );

  const dismissShield = useCallback(() => {
    clearTimers();
    setIsScreenShielded(false);
  }, [clearTimers]);

  // Reset shield cleanly whenever leaving the reader
  useEffect(() => {
    if (!protectReader) {
      clearTimers();
      setIsScreenShielded(false);
    }
  }, [protectReader, clearTimers]);

  // Block right-click download & drag-saving on protected images/canvases
  useEffect(() => {
    if (!protectImages) return;

    const handleContextMenu = (e: MouseEvent) => {
      if (isProtectedTarget(e.target)) {
        e.preventDefault();
        notifyThrottled('الصور محفوظة الحقوق ولا يمكن تحميلها.');
      }
    };

    const handleDragStart = (e: DragEvent) => {
      if (isProtectedTarget(e.target)) {
        e.preventDefault();
      }
    };

    document.addEventListener('contextmenu', handleContextMenu, true);
    document.addEventListener('dragstart', handleDragStart, true);

    return () => {
      document.removeEventListener('contextmenu', handleContextMenu, true);
      document.removeEventListener('dragstart', handleDragStart, true);
    };
  }, [protectImages, notifyThrottled]);

  // Reader screenshot, focus-loss, copy, save, and print protection
  useEffect(() => {
    if (!protectReader) return;

    const shieldNow = () => {
      clearTimers();
      setIsScreenShielded(true);
    };

    const scheduleRestore = () => {
      if (shieldTimerRef.current !== null) return;
      if (resumeTimerRef.current !== null) window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = window.setTimeout(() => {
        resumeTimerRef.current = null;
        if (!document.hidden && document.hasFocus()) {
          setIsScreenShielded(false);
        }
      }, 180);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        shieldNow();
      } else if (document.hasFocus()) {
        scheduleRestore();
      }
    };

    const handleBlur = () => {
      shieldNow();
    };

    const handleFocus = () => {
      if (!document.hidden) {
        scheduleRestore();
      }
    };

    const handleBeforePrint = () => {
      shieldNow();
    };

    const handleAfterPrint = () => {
      scheduleRestore();
    };

    const handleCopy = (e: ClipboardEvent) => {
      if (isEditableTarget(e.target)) return;
      if (
        e.target instanceof Element &&
        e.target.closest('[data-reader-protected="true"]')
      ) {
        e.preventDefault();
        notifyThrottled('محتوى الكتاب محمي بحقوق النشر.');
      }
    };

    const clearClipboardSilently = () => {
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          void navigator.clipboard.writeText('').catch(() => {});
        }
      } catch {
        // Clipboard access may be denied by browser policy
      }
    };

    const handleKeyEvent = (e: KeyboardEvent) => {
      const key = (e.key || '').toLowerCase();
      const code = e.code || '';

      // PrintScreen (some platforms only fire keyup)
      if (key === 'printscreen' || code === 'PrintScreen') {
        e.preventDefault();
        clearClipboardSilently();
        triggerTimedShield(2600, 'صفحات الكتاب محمية — لا يُسمح بتصوير الشاشة.');
        return;
      }

      if (e.type !== 'keydown') return;

      // Windows Snipping Tool (Win + Shift + S) or macOS Screenshot (Cmd + Shift + 3/4/5/6)
      if (
        ((e.metaKey || e.ctrlKey) && e.shiftKey && key === 's') ||
        (e.metaKey && e.shiftKey && (key === '3' || key === '4' || key === '5' || key === '6'))
      ) {
        triggerTimedShield(2600, 'صفحات الكتاب محمية — لا يُسمح بتصوير الشاشة.');
        return;
      }

      // Block Print / Save as PDF (Ctrl/Cmd + P)
      if ((e.ctrlKey || e.metaKey) && key === 'p') {
        e.preventDefault();
        triggerTimedShield(2200, 'الطباعة وحفظ الصفحات كملف PDF غير مسموح بهما.');
        return;
      }

      // Block Save Page (Ctrl/Cmd + S)
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && key === 's') {
        e.preventDefault();
        notifyThrottled('لا يُسمح بحفظ أو تحميل صفحات الكتاب.');
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);
    document.addEventListener('copy', handleCopy, true);
    window.addEventListener('keydown', handleKeyEvent, true);
    window.addEventListener('keyup', handleKeyEvent, true);

    return () => {
      clearTimers();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
      document.removeEventListener('copy', handleCopy, true);
      window.removeEventListener('keydown', handleKeyEvent, true);
      window.removeEventListener('keyup', handleKeyEvent, true);
    };
  }, [protectReader, clearTimers, triggerTimedShield, notifyThrottled]);

  return {
    isScreenShielded: protectReader && isScreenShielded,
    dismissShield,
  };
}
