import { useId } from 'react';
import { BOOK_METADATA } from '../data/bookData';
import { assetUrl } from '../lib/assetUrl';
import { cn } from '../lib/cn';

interface BookLogoProps {
  orientation?: 'horizontal' | 'stacked';
}

/**
 * Heritage octagonal brass crest emblem paired with the authentic calligraphic
 * wordmark «يبقى الأثر» extracted directly from the printed book cover (page 1),
 * supporting both horizontal TopBar and stacked vertical side-rail layouts.
 */
export function BookLogo({ orientation = 'horizontal' }: BookLogoProps) {
  const rawId = useId();
  const gradId = `brassCrest-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const isStacked = orientation === 'stacked';

  return (
    <span
      className={cn(
        'group inline-flex min-w-0 max-w-full items-center whitespace-nowrap',
        isStacked ? 'flex-col gap-1.5 py-0.5' : 'flex-row gap-2.5 py-0.5'
      )}
    >
      <svg
        viewBox="0 0 40 40"
        className={cn(
          'shrink-0 transition-transform duration-300 ease-out group-hover:scale-105',
          isStacked ? 'h-7 w-7 [@media(min-height:540px)]:h-9 [@media(min-height:540px)]:w-9' : 'h-7 w-7 sm:h-8 sm:w-8'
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

      {/* Authentic cover calligraphy — razor-sharp transparent wordmark */}
      <span
        className={cn(
          'shrink-0 items-center',
          isStacked ? 'hidden [@media(min-height:540px)]:inline-flex' : 'inline-flex'
        )}
      >
        <img
          src={assetUrl('/book-title-dark.png')}
          alt={BOOK_METADATA.title}
          referrerPolicy="no-referrer"
          draggable={false}
          className={cn(
            'block w-auto shrink-0 select-none object-contain dark:hidden',
            isStacked ? 'h-[19px]' : 'h-[26px] min-[360px]:h-[29px] sm:h-[33px]'
          )}
        />
        <img
          src={assetUrl('/book-title-light.png')}
          alt={BOOK_METADATA.title}
          referrerPolicy="no-referrer"
          draggable={false}
          className={cn(
            'hidden w-auto shrink-0 select-none object-contain dark:block',
            isStacked ? 'h-[19px]' : 'h-[26px] min-[360px]:h-[29px] sm:h-[33px]'
          )}
        />
      </span>
    </span>
  );
}
