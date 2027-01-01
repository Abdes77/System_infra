// A filter of `/trials` as pills, used by both of its views.
import { cn } from '@erp/ui';

const PILL =
  'inline-flex h-8 items-center rounded-full border px-3.5 text-sm font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50';

/** One filter as pills: "all" first, then each value; the chosen one is pressed. */
export function Pills({
  name,
  label,
  all,
  value,
  options,
  onChoose,
}: {
  name: string;
  label: string;
  all: string;
  value: string | undefined;
  options: { value: string; label: string }[];
  onChoose: (value: string | undefined) => void;
}) {
  return (
    <fieldset data-filter={name} className="flex min-w-0 flex-wrap items-center gap-2">
      <legend className="sr-only">{label}</legend>
      {[{ value: '', label: all }, ...options].map((option) => {
        const on = (value ?? '') === option.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            data-value={option.value}
            className={cn(PILL, on ? 'border-foreground bg-foreground text-card' : 'bg-card')}
            onClick={() => onChoose(option.value || undefined)}
          >
            {option.label}
          </button>
        );
      })}
    </fieldset>
  );
}
