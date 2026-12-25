import { useId } from 'react';
import { cn } from '../lib/cn';

interface PublisherCrestProps {
  className?: string;
}

/**
 * Fixed octagonal publisher/library crest emblem shared unchanged across the
 * main library and every book reader page. Its metallic gradient adapts
 * automatically to the active book's identity tokens.
 */
export function PublisherCrest({ className }: PublisherCrestProps) {
  const rawId = useId();
  const gradId = `publisherCrest-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return (
    <svg
      viewBox="0 0 40 40"
      className={cn(
        'h-8 w-8 shrink-0 transition-transform duration-300 ease-out group-hover:scale-105',
        className
      )}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--brass-top)" />
          <stop offset="100%" stopColor="var(--brass-bottom)" />
        </linearGradient>
      </defs>
      {/* Outer octagonal heritage crest */}
      <rect
        x="5.5"
        y="5.5"
        width="29"
        height="29"
        rx="2.5"
        fill="var(--accent-soft)"
        stroke={`url(#${gradId})`}
        strokeWidth="1.45"
      />
      <rect
        x="5.5"
        y="5.5"
        width="29"
        height="29"
        rx="2.5"
        fill="none"
        stroke={`url(#${gradId})`}
        strokeWidth="1.2"
        transform="rotate(45 20 20)"
        opacity="0.82"
      />
      {/* Open book wings + fountain nib */}
      <path
        d="M11.5 23.5 C15 22.2 17.8 23 20 25 C22.2 23 25 22.2 28.5 23.5"
        fill="none"
        stroke={`url(#${gradId})`}
        strokeWidth="1.65"
        strokeLinecap="round"
      />
      <path
        d="M20 11.2 L23.2 18.6 L20 22.6 L16.8 18.6 Z"
        fill={`url(#${gradId})`}
      />
      <circle cx="20" cy="17.8" r="1.2" fill="var(--surface-solid)" />
    </svg>
  );
}
