import { useId } from 'react';
import { cn } from '../lib/utils';

export type MeterTone = 'normal' | 'near' | 'over';

export interface MeterProps {
  /** Used. More than `max` fills the bar; `valueText` says by how much. */
  value: number;
  /** The limit. */
  max: number;
  label: string;
  /** What a person reads ("8 of 10, nearly full"). It tells the tone too, never only the colour. */
  valueText: string;
  tone?: MeterTone;
}

const BAR: Record<MeterTone, string> = {
  normal: 'bg-primary',
  near: 'bg-signal',
  over: 'bg-destructive',
};

/** Used against a limit: the label, the text of the value and a bar. */
export function Meter({ value, max, label, valueText, tone = 'normal' }: MeterProps) {
  const id = useId();
  const top = Math.max(max, 0);
  const now = Math.min(Math.max(value, 0), top);
  // A limit of nothing is full as soon as anything is used.
  const share = top > 0 ? now / top : value > 0 ? 1 : 0;
  return (
    <div data-slot="meter" data-tone={tone} className="flex min-w-0 flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span id={id} className="font-medium">
          {label}
        </span>
        <span className="text-muted-foreground tabular-nums">{valueText}</span>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a native meter cannot take the tokens. */}
      <div
        role="meter"
        aria-labelledby={id}
        aria-valuenow={now}
        aria-valuemin={0}
        aria-valuemax={top}
        aria-valuetext={valueText}
        className="h-2 overflow-hidden rounded-full bg-muted"
      >
        <div
          data-slot="meter-bar"
          className={cn('h-full rounded-full', BAR[tone])}
          style={{ inlineSize: `${share * 100}%` }}
        />
      </div>
    </div>
  );
}
