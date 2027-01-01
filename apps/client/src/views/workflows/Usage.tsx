// What the workflows have used of the plan's limits (autobuild/archive/TUI04/steps/TUI04S12.md): four meters,
// and what was not started. It only draws what `workflows.list` answered; the limits are the plan's
// and are changed by staff alone.
import { useTranslation } from '@erp/i18n';
import type { MeterTone } from '@erp/ui/meter';
import { Meter } from '@erp/ui/meter';
import { useId } from 'react';
import type { api } from '../../api';

export type WorkflowUsage = Awaited<ReturnType<typeof api.workflows.list>>['usage'];

type Limit = 'runs' | 'calls' | 'emails' | 'active';

/**
 * Where `used` stands: `none` allows nothing at all, `full` is used up, `near` from 80 %. In whole
 * numbers, so that 80 % is exactly 80 %.
 */
function stateOf(used: number, limit: number) {
  if (limit === 0) return 'none';
  if (used > limit) return 'over';
  if (used === limit) return 'full';
  return used * 5 >= limit * 4 ? 'near' : 'free';
}

const TONE: Record<ReturnType<typeof stateOf>, MeterTone> = {
  free: 'normal',
  near: 'near',
  full: 'over',
  over: 'over',
  none: 'over',
};

export function Usage({ usage, enabled }: { usage: WorkflowUsage; enabled: number }) {
  const { t, i18n } = useTranslation('workflows');
  const title = useId();
  const number = new Intl.NumberFormat(i18n.language);
  const { month, today, limits } = usage;
  const all: [Limit, number, number | undefined][] = [
    ['runs', month.runs, limits.runsPerMonth],
    ['calls', month.calls, limits.callsPerMonth],
    ['emails', today.emails, limits.emailsPerDay],
    ['active', enabled, limits.active],
  ];
  // The contract gives the limits by name: one the server does not answer is drawn by no meter.
  const meters = all.filter((meter): meter is [Limit, number, number] => meter[2] !== undefined);
  const skipped = [
    ['limit', month.skippedLimit],
    ['chain', month.skippedChain],
  ] as const;

  return (
    <section
      aria-labelledby={title}
      data-slot="workflow-usage"
      className="flex flex-col gap-4 rounded-xl border bg-card p-6 text-card-foreground"
    >
      <h2 id={title} className="text-base font-bold">
        {t('settings.usage.title')}
      </h2>
      <div className="grid gap-5 sm:grid-cols-2">
        {meters.map(([key, used, limit]) => {
          const state = stateOf(used, limit);
          return (
            <div key={key} data-limit={key} className="flex min-w-0 flex-col gap-1.5">
              <Meter
                label={t(`settings.usage.${key}.label`)}
                // A limit of 0 is used up from the start: the meter draws a full bar for any use.
                value={limit === 0 ? Math.max(used, 1) : used}
                max={limit}
                tone={TONE[state]}
                valueText={t(`settings.usage.value.${state}`, {
                  used: number.format(used),
                  limit: number.format(limit),
                })}
              />
              {state === 'free' ? null : (
                <p data-slot="then" className="text-[13px] text-muted-foreground">
                  {/* Too many enabled ones (staff lowered the limit) stop every publish. */}
                  {key === 'active' && used > limit
                    ? t('settings.usage.active.over')
                    : t(`settings.usage.${key}.then`)}
                </p>
              )}
            </div>
          );
        })}
      </div>
      {skipped.map(([why, count]) =>
        count > 0 ? (
          <p key={why} data-skipped={why} className="text-sm">
            {t(`settings.usage.skipped.${why}`, { number: number.format(count) })}
          </p>
        ) : null,
      )}
    </section>
  );
}
