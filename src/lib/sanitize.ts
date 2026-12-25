/**
 * Shared plain-text input sanitization and validation helpers.
 * Never allows HTML tags, control characters, or unbounded strings.
 */

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const ANGLE_BRACKETS_RE = /[<>]/g;
const SAFE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export function sanitizePlainText(value: string, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(CONTROL_CHARS_RE, '')
    .replace(ANGLE_BRACKETS_RE, '')
    .trim()
    .slice(0, maxLength);
}

export function sanitizeSearchQuery(value: string): string {
  return sanitizePlainText(value, 80).toLowerCase();
}

export function isValidEmailAddress(email: string): boolean {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  return trimmed.length >= 5 && trimmed.length <= 160 && SAFE_EMAIL_RE.test(trimmed);
}

export function sanitizeBookId(id: string): string {
  return typeof id === 'string' && SAFE_ID_RE.test(id) ? id : '';
}

export function sanitizeSafeHttpUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  return null;
}
