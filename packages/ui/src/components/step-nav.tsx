import { Check } from 'lucide-react';
import type { ElementType } from 'react';
import { cn } from '../lib/utils';

export interface StepNavStep {
  key: string;
  label: string;
  state: 'done' | 'current' | 'open';
  /** The props of its link (`{ href }`, or those of the router's link). Without: plain text. */
  render?: object;
}

export interface StepNavProps {
  /** Names the list of steps (already translated). */
  label: string;
  /** The word for a done step, for a screen reader (already translated). */
  doneLabel: string;
  steps: readonly StepNavStep[];
  /**
   * Draws the links; an `<a>` by default. It has to hand on `aria-current`. The `Link` of TanStack
   * Router does not (it writes `page` over it): give `createLink` a host that sets `aria-current`
   * to `step` when its `data-state` is `current`.
   */
  link?: ElementType;
  className?: string;
}

/**
 * Numbered steps in their order: which are done, and which one is open now. It wraps where it is
 * narrow. Of several `current` steps only the first is drawn so, the others as open.
 */
export function StepNav({ label, doneLabel, steps, link: Link = 'a', className }: StepNavProps) {
  const current = steps.findIndex((step) => step.state === 'current');
  return (
    <nav aria-label={label} data-slot="step-nav" className={cn('min-w-0', className)}>
      <ol className="flex flex-wrap gap-x-2 gap-y-1">
        {steps.map((step, index) => {
          const state = step.state === 'current' && index !== current ? 'open' : step.state;
          const here = state === 'current' ? 'step' : undefined;
          const look = cn(
            'inline-flex max-w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm max-md:min-h-11',
            state === 'current'
              ? 'bg-accent font-medium text-accent-foreground'
              : 'text-foreground',
          );
          const content = (
            <>
              <span
                data-slot="step-mark"
                className={cn(
                  'flex size-6 shrink-0 items-center justify-center rounded-full border border-input text-xs tabular-nums',
                  state === 'done' && 'border-primary bg-primary text-primary-foreground',
                  state === 'current' && 'border-primary',
                )}
              >
                {state === 'done' ? <Check aria-hidden="true" className="size-3.5" /> : index + 1}
              </span>
              {/* The spaces are for a screen reader, which reads the parts as one text. */}{' '}
              <span className="min-w-0 break-words">{step.label}</span>{' '}
              {state === 'done' ? <span className="sr-only">{doneLabel}</span> : null}
            </>
          );
          return (
            <li key={step.key} className="max-w-full min-w-0">
              {step.render ? (
                <Link
                  {...step.render}
                  aria-current={here}
                  data-slot="step-link"
                  data-state={state}
                  className={cn(
                    look,
                    'outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50',
                  )}
                >
                  {content}
                </Link>
              ) : (
                <span aria-current={here} data-slot="step-text" data-state={state} className={look}>
                  {content}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
