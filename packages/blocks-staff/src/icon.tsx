// The small signs beside the state words of the staff parts. Decoration only: the word next to a
// sign always says the same, so every sign is hidden from screen readers. They take the text
// colour around them.
import { cn } from '@erp/ui';

const PATHS = {
  check: 'M3.5 8.5l3 3 6-7',
  cross: 'M4 4l8 8M12 4l-8 8',
  dash: 'M4 8h8',
  forward: 'M4 4l4 4-4 4M8.5 4l4 4-4 4',
  pause: 'M6 4v8M10 4v8',
  play: 'M5.5 3.5l7 4.5-7 4.5z',
  ring: 'M8 3.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9z',
  square: 'M4.5 4.5h7v7h-7z',
  warning: 'M8 2.5l6 11H2zM8 6.5v3M8 11.4v.2',
} as const;

/** The signs that point the way the text runs. */
const DIRECTED: ReadonlySet<string> = new Set(['forward', 'play']);

export type IconName = keyof typeof PATHS;

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg
      data-icon={name}
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('size-4 shrink-0', DIRECTED.has(name) && 'rtl:-scale-x-100', className)}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
