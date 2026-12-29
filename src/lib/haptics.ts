/**
 * Subtle tactile haptic feedback for supported mobile devices.
 * Respects user reduced-motion preferences and fails silently elsewhere.
 */
export function triggerHaptic(pattern: 'light' | 'bookmark' | 'complete' = 'light'): void {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  if (typeof navigator.vibrate !== 'function') return;
  try {
    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    if (pattern === 'bookmark') {
      navigator.vibrate([12, 32, 10]);
    } else if (pattern === 'complete') {
      navigator.vibrate([16, 40, 22]);
    } else {
      navigator.vibrate(8);
    }
  } catch {
    // Ignore restricted vibration API errors
  }
}
