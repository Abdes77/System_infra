// Progress by phase of a long operation of the staff console (waves, restore, moves). It says what
// the server reported and nothing else: no share of the work, no estimate, no movement of its own.
// It gets everything by props; the page reads the server again and hands on the newest answer. How
// to use it: the header of test/progress/phase-progress.test.tsx.
import { useTranslation } from '@erp/i18n';
import { Badge, cn } from '@erp/ui';
import { Icon, type IconName } from '../icon';

export type PhaseState = 'waiting' | 'current' | 'done' | 'failed' | 'stopped' | 'skipped';

export interface Phase {
  /** The server's own word, also `data-phase`. */
  key: string;
  /** Already translated. */
  label: string;
  state: PhaseState;
  /** One sentence, already translated. */
  detail?: string;
  /** Only when the server sent both numbers. */
  count?: { done: number; total: number; failed?: number };
  /** The ISO time the server gave for this phase. */
  at?: string | null;
}

export interface PhaseProgressProps {
  /** Names the list for screen readers. */
  title: string;
  phases: readonly Phase[];
  status: { tone: 'running' | 'waiting' | 'done' | 'failed' | 'cancelled'; text: string };
  /** When the shown answer came from the server. */
  readAt: string | null;
  /** The last read failed: the old answer stays, and this is said. */
  stale?: boolean;
}

const STATE: Record<PhaseState, { icon: IconName; className: string }> = {
  waiting: { icon: 'ring', className: 'text-muted-foreground' },
  current: { icon: 'play', className: 'border-primary text-primary' },
  done: { icon: 'check', className: 'border-primary bg-primary text-primary-foreground' },
  failed: { icon: 'cross', className: 'border-destructive text-destructive' },
  stopped: { icon: 'square', className: 'border-foreground text-foreground' },
  skipped: { icon: 'forward', className: 'border-dashed text-muted-foreground' },
};

// The words wear the text colour, only the sign and the edge `destructive`: in a dark design pack
// red text, and the badge's own `destructive`, are too faint to read.
const TONE = {
  running: { icon: 'play', variant: 'default', className: undefined },
  waiting: { icon: 'pause', variant: 'outline', className: undefined },
  done: { icon: 'check', variant: 'secondary', className: undefined },
  failed: {
    icon: 'cross',
    variant: 'outline',
    className: 'border-destructive [&>svg]:text-destructive',
  },
  cancelled: { icon: 'square', variant: 'outline', className: undefined },
} as const satisfies Record<PhaseProgressProps['status']['tone'], unknown>;

/** A time of the server, or null when it is none. */
function instant(iso: string | null | undefined): Date | null {
  const at = iso ? new Date(iso) : null;
  return at && !Number.isNaN(at.getTime()) ? at : null;
}

export function PhaseProgress({ title, phases, status, readAt, stale }: PhaseProgressProps) {
  const { t, i18n } = useTranslation('admin');
  const number = new Intl.NumberFormat(i18n.language);
  const stamp = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'UTC',
  });
  const current = phases.findIndex((p) => p.state === 'current');
  const read = instant(readAt);
  const tone = TONE[status.tone];

  return (
    <div
      data-care-part="care-part:phase-progress"
      className="flex flex-col gap-4 rounded-xl border bg-card p-4 text-card-foreground"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge data-tone={status.tone} variant={tone.variant} className={tone.className}>
          <Icon name={tone.icon} />
          {t(`phases.tone.${status.tone}`)}
        </Badge>
        {/* Holds the text alone, so that only a new text is announced, not every read. */}
        <p role="status" className="m-0 min-w-0 text-sm font-medium wrap-anywhere">
          {status.text}
        </p>
      </div>
      {phases.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t('phases.none')}</p>
      ) : (
        <ol aria-label={title} className="m-0 flex list-none flex-col gap-4 p-0">
          {phases.map((phase, i) => {
            const look = STATE[phase.state];
            const at = instant(phase.at);
            return (
              <li
                key={phase.key}
                data-phase={phase.key}
                data-state={phase.state}
                aria-current={i === current ? 'step' : undefined}
                className="flex items-start gap-3"
              >
                <span
                  className={cn(
                    'flex size-6 shrink-0 items-center justify-center rounded-full border',
                    look.className,
                  )}
                >
                  <Icon name={look.icon} className="size-3.5" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                    <span
                      className={cn(
                        'wrap-anywhere',
                        phase.state === 'current' ? 'font-bold' : 'font-medium',
                      )}
                    >
                      {phase.label}
                    </span>{' '}
                    <span
                      data-slot="phase-state"
                      className={phase.state === 'failed' ? 'font-medium' : 'text-muted-foreground'}
                    >
                      {t(`phases.state.${phase.state}`)}
                    </span>{' '}
                    {phase.count ? (
                      <span data-slot="phase-count" className="tabular-nums">
                        {t('phases.count', {
                          done: number.format(phase.count.done),
                          total: number.format(phase.count.total),
                        })}
                      </span>
                    ) : null}{' '}
                    {phase.count?.failed === undefined ? null : (
                      <span
                        data-slot="phase-failed"
                        className={cn('tabular-nums', phase.count.failed > 0 && 'font-medium')}
                      >
                        {t('phases.failed', { failed: number.format(phase.count.failed) })}
                      </span>
                    )}
                  </div>
                  {phase.detail ? (
                    <p className="m-0 text-sm text-muted-foreground wrap-anywhere">
                      {phase.detail}
                    </p>
                  ) : null}
                  {at ? (
                    <time
                      dateTime={at.toISOString()}
                      className="text-xs text-muted-foreground tabular-nums"
                    >
                      {t('phases.at', { time: stamp.format(at) })}
                    </time>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {read ? (
          <time data-slot="read-at" dateTime={read.toISOString()} className="tabular-nums">
            {t('phases.readAt', { time: read.toISOString().slice(11, 19) })}
          </time>
        ) : null}
        {/* Always there, so that a screen reader hears it when a read begins to fail. */}
        <span data-slot="stale" aria-live="polite" className="text-foreground">
          {stale ? t('phases.stale') : null}
        </span>
      </div>
    </div>
  );
}
