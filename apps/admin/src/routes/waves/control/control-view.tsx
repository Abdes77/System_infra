// What `/upgrades/waves/$rolloutId` draws of the running of an upgrade in waves: its state, the
// actions with their question, the progress by phase and the taking back. Everything comes by props
// (QU19.20), as in `wave-view.tsx`, whose part it is.
import type { RolloutDetail } from '@erp/api-contract-admin';
import { PhaseProgress } from '@erp/blocks-staff/progress';
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { type FocusEvent, useEffect, useRef } from 'react';
import { ConfirmCare } from '../../../views/care/confirm';
import { useFormat } from '../../operations/format';
import { waveName } from '../wave/words';
import { CHECK_REASONS, foundTexts, phasesOfRollout, stoppedByCheck } from './phases';
import { actionsOf, mayTakeBack, type Question, touchedCount } from './questions';
import type { Customer, TakeBackEnd, TakeBackProgress } from './take-back';
import { TakeBackView, type TakeBackViewProps, Taking } from './take-back-view';

/** The most of a reason that the server keeps. */
const PAUSE_REASON_MAX = 200;

export interface ControlViewProps {
  rollout: RolloutDetail;
  /** Template and version. */
  name: string;
  readAt: string;
  stale: boolean;
  /** What the last action did; '' before one. */
  said: string;
  /** Why the server refused the last action: somebody else was faster; '' without one. */
  conflict: string;
  onReadAgain: () => void;
  onAsk: (question: Question) => void;
  question: {
    question: Question;
    open: boolean;
    /** The first customers it touches. */
    names: { data: readonly Customer[] | undefined; failed: boolean; retry: () => void };
    busy: boolean;
    problem: string | undefined;
    onClose: () => void;
    onConfirm: (reason: string) => void;
  };
  /** How far the taking back is, or how it ended; null before one. */
  taking: TakeBackProgress | TakeBackEnd | null;
  onStop: () => void;
  /** The upgraded customers are only read while somebody chooses among them. */
  onChoosing: (choosing: boolean) => void;
  applied: TakeBackViewProps['applied'];
}

/**
 * A button that had the focus can go away with a newer state, long after its question closed. Then
 * the page's title takes the focus, as `ConfirmDialog` does it for a button that is gone earlier.
 */
function useKeepFocus() {
  const last = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (last.current === null || last.current.isConnected) return;
    last.current = null;
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    document.querySelector<HTMLElement>('[data-slot="page-title"]')?.focus();
  });
  return {
    onFocus: (event: FocusEvent<HTMLElement>) => {
      last.current = event.target;
    },
    onBlur: () => {
      if (last.current?.isConnected) last.current = null;
    },
  };
}

export function ControlView(props: ControlViewProps) {
  const { rollout, name, said, conflict, onAsk, taking } = props;
  const { t, i18n } = useTranslation('admin');
  const { when } = useFormat();
  const keepFocus = useKeepFocus();
  const words = { t, when, language: i18n.language };
  const { state, counts } = rollout;
  const busy = taking !== null && !('end' in taking);
  const stopped = stoppedByCheck(rollout) !== null;
  return (
    <>
      <div {...keepFocus} className="flex min-w-0 flex-col gap-4">
        {/* Not announced here: the progress below says the state in its `role="status"`. */}
        <p data-slot="wave-state" className="m-0 text-base font-semibold">
          {t('wave.stateIs', { state: t(`waves.state.${state}`) })}
        </p>
        {/* `aria-live` keeps both readable while a closing question still hides the page. */}
        <p
          role="status"
          aria-live="polite"
          data-slot="wave-said"
          className={said === '' ? 'sr-only' : 'm-0 text-sm'}
        >
          {said}
        </p>
        <p
          role="alert"
          aria-live="assertive"
          data-slot="wave-conflict"
          className={conflict === '' ? 'sr-only' : 'm-0 text-sm text-destructive'}
        >
          {conflict}
        </p>
        {actionsOf(rollout).length > 0 && !busy ? (
          <div data-slot="wave-actions" className="flex flex-wrap gap-3">
            {actionsOf(rollout).map((action) => (
              <Button
                key={action}
                type="button"
                variant={
                  action === 'start' || (action === 'resume' && !stopped) ? 'default' : 'outline'
                }
                onClick={() => onAsk({ action })}
              >
                {t(`wavesRun.action.${action}`)}
              </Button>
            ))}
          </div>
        ) : null}
        <PhaseProgress
          title={t('wavesRun.progress')}
          {...phasesOfRollout(rollout, words)}
          readAt={props.readAt}
          stale={props.stale}
        />
        {state === 'planning' || state === 'running' ? (
          <p data-slot="wave-ticks" className="m-0 text-sm text-muted-foreground">
            {t('wavesRun.ticks')}
          </p>
        ) : null}
        {state === 'cancelled' && counts.applying > 0 ? (
          <div data-slot="wave-under-way" className="flex flex-wrap items-center gap-3">
            <p className="m-0 text-sm">{t('wavesRun.underWay', { count: counts.applying })}</p>
            <Button type="button" variant="outline" onClick={props.onReadAgain}>
              {t('wavesRun.readAgain')}
            </Button>
          </div>
        ) : null}
        {counts.rolled_back > 0 ? (
          <p data-slot="wave-taken-back" className="m-0 text-sm">
            {t('wavesRun.takenBack', { count: counts.rolled_back })}
          </p>
        ) : null}
        {taking ? <Taking taking={taking} onStop={props.onStop} /> : null}
        {mayTakeBack(rollout) && !busy ? (
          <TakeBackView
            rollout={rollout}
            applied={props.applied}
            onChoosing={props.onChoosing}
            onAsk={(whom) => onAsk({ action: 'takeBack', whom })}
          />
        ) : null}
      </div>
      <Asked rollout={rollout} name={name} {...props.question} />
    </>
  );
}

/** The question before an action: what it does, whom it touches, and what it needs. */
function Asked({
  rollout,
  name,
  question,
  open,
  names,
  busy,
  problem,
  onClose,
  onConfirm,
}: ControlViewProps['question'] & Pick<ControlViewProps, 'rollout' | 'name'>) {
  const { t, i18n } = useTranslation('admin');
  const { when } = useFormat();
  const { action } = question;
  const count = touchedCount(question, rollout);
  const whom = question.action === 'takeBack' ? question.whom : null;
  const all = whom?.from === 'chosen' ? whom.customers : (names.data ?? []);
  const wave = whom?.from === 'wave' ? whom.wave : null;
  const stopped = action === 'resume' ? stoppedByCheck(rollout) : null;
  const loading = names.data === undefined && !names.failed;
  const unread = names.data === undefined && names.failed;
  // To stop the waves must be possible also while the customers cannot be read.
  const stops = action === 'pause' || action === 'cancel';
  return (
    <ConfirmCare
      open={open}
      onClose={onClose}
      title={t(`wavesRun.ask.${action}.title`)}
      subject={
        <>
          <span className="block font-semibold text-foreground">{name}</span>
          <span data-slot="wave-touches" className="block">
            {t(`wavesRun.ask.${action}.touches`, { count })}
          </span>
          {wave === null ? null : <span className="block">{waveName(wave, t)}</span>}
          {stopped ? (
            <span data-slot="wave-accepts" className="block text-foreground">
              {t('wavesRun.ask.resume.accepts', {
                wave: waveName(stopped.wave, t),
                found: foundTexts(stopped, { t, when, language: i18n.language }),
              })}
            </span>
          ) : null}
          <span className="block">{t(`wavesRun.ask.${action}.text`)}</span>
        </>
      }
      names={all.map((customer) => customer.name ?? t('wave.targets.deleted'))}
      // Without a name there is nothing that "more" could add to: the sentence says how many.
      more={all.length === 0 ? 0 : Math.max(0, count - all.length)}
      reason={
        action === 'pause'
          ? {
              label: t('wavesRun.ask.pause.reason'),
              min: 1,
              max: PAUSE_REASON_MAX,
              refuse: (why) =>
                CHECK_REASONS.includes(why) ? t('wavesRun.ask.pause.reserved') : undefined,
            }
          : undefined
      }
      confirm={t(`wavesRun.ask.${action}.confirm`)}
      cancel={t('wavesRun.ask.keep')}
      confirmDisabled={loading || (unread && !stops)}
      destructive={action === 'cancel' || action === 'takeBack'}
      busy={busy}
      problem={problem}
      onConfirm={onConfirm}
    >
      {loading ? (
        <p role="status" className="m-0 text-sm text-muted-foreground">
          {t('wave.targets.loading')}
        </p>
      ) : null}
      {unread ? (
        <div
          role="alert"
          data-slot="wave-names-failed"
          className="flex flex-wrap items-center gap-3"
        >
          <p className="m-0 text-sm">{t('wave.targets.failed')}</p>
          <Button type="button" variant="outline" onClick={names.retry}>
            {t('pageParts.retry')}
          </Button>
        </div>
      ) : null}
    </ConfirmCare>
  );
}
