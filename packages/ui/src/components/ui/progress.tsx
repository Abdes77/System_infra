import { Progress as ProgressPrimitive } from 'radix-ui';
import { cn } from '../../lib/utils';

/**
 * A progress bar with its value in words under it. Without a `value` it says that work is going on
 * but not how far it is. The bar fills from the start edge, so it mirrors with the direction.
 */
function Progress({
  className,
  value,
  max = 100,
  label,
  text,
}: {
  className?: string;
  /** How far the work is, from 0 to `max`; left out while that is not known. */
  value?: number;
  max?: number;
  /** What is going on, for a screen reader (already translated). */
  label: string;
  /** The value in words, "412 of 1,000 rows" (already translated); shown and read out. */
  text?: string;
}) {
  // A total of nothing is still a bar: 0 of 1. A value outside the range is drawn at its end.
  const total = Number.isFinite(max) && max > 0 ? max : 1;
  const known =
    value === undefined || Number.isNaN(value) ? undefined : Math.min(Math.max(value, 0), total);
  return (
    <div data-slot="progress" className={cn('flex w-full flex-col gap-2', className)}>
      <ProgressPrimitive.Root
        data-slot="progress-track"
        className="h-2 w-full overflow-hidden rounded-full bg-muted"
        aria-label={label}
        value={known ?? null}
        max={total}
        {...(text === undefined ? {} : { 'aria-valuetext': text })}
      >
        <ProgressPrimitive.Indicator
          data-slot="progress-indicator"
          className={cn(
            'h-full rounded-full bg-primary motion-reduce:animate-none motion-reduce:transition-none',
            known === undefined ? 'w-1/3 animate-pulse' : 'transition-[width] duration-300',
          )}
          style={known === undefined ? undefined : { width: `${(known / total) * 100}%` }}
        />
      </ProgressPrimitive.Root>
      {text === undefined ? null : (
        <p data-slot="progress-text" className="text-sm text-muted-foreground">
          {text}
        </p>
      )}
    </div>
  );
}

export { Progress };
