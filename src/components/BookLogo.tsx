import { BOOK_METADATA } from '../data/bookData';
import { assetUrl } from '../lib/assetUrl';
import { cn } from '../lib/cn';
import { PublisherCrest } from './PublisherCrest';

interface BookLogoProps {
  orientation?: 'horizontal' | 'stacked';
  title?: string;
  wordmarkDarkUrl?: string;
  wordmarkLightUrl?: string;
}

/**
 * Fixed octagonal publisher crest paired with the active book's calligraphic
 * wordmark (or typographic title for future books without image calligraphy).
 */
export function BookLogo({
  orientation = 'horizontal',
  title = BOOK_METADATA.title,
  wordmarkDarkUrl = assetUrl('/book-title-dark.png'),
  wordmarkLightUrl = assetUrl('/book-title-light.png'),
}: BookLogoProps) {
  const isStacked = orientation === 'stacked';

  return (
    <span
      className={cn(
        'group inline-flex min-w-0 max-w-full items-center whitespace-nowrap',
        isStacked ? 'flex-col gap-1.5 py-0.5' : 'flex-row gap-2.5 py-0.5'
      )}
    >
      <PublisherCrest
        className={
          isStacked
            ? 'h-7 w-7 [@media(min-height:540px)]:h-9 [@media(min-height:540px)]:w-9'
            : 'h-7 w-7 sm:h-8 sm:w-8'
        }
      />

      <span
        className={cn(
          'shrink-0 items-center',
          isStacked ? 'hidden [@media(min-height:540px)]:inline-flex' : 'inline-flex'
        )}
      >
        {wordmarkDarkUrl && wordmarkLightUrl ? (
          <>
            <img
              src={wordmarkDarkUrl}
              alt={title}
              referrerPolicy="no-referrer"
              draggable={false}
              className={cn(
                'block w-auto shrink-0 select-none object-contain dark:hidden',
                isStacked ? 'h-[19px]' : 'h-[26px] min-[360px]:h-[29px] sm:h-[33px]'
              )}
            />
            <img
              src={wordmarkLightUrl}
              alt={title}
              referrerPolicy="no-referrer"
              draggable={false}
              className={cn(
                'hidden w-auto shrink-0 select-none object-contain dark:block',
                isStacked ? 'h-[19px]' : 'h-[26px] min-[360px]:h-[29px] sm:h-[33px]'
              )}
            />
          </>
        ) : (
          <span
            className={cn(
              'font-display font-bold text-[var(--ink)]',
              isStacked ? 'text-xs' : 'text-lg sm:text-xl'
            )}
          >
            {title}
          </span>
        )}
      </span>
    </span>
  );
}
