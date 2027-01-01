// `billing.cancel` and `billing.resume` from a button (TUI26): one call at a time, and after every
// answer, refusal or loss the status is read again, so that what is said is what is so now. A lost
// answer never says that nothing happened.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { type RefObject, useRef, useState } from 'react';
import { errorCode, meQuery } from '../../api';
import { ownWork } from '../../own-api';
import { billingStatusQuery } from './billing';
import { type BillingStatus, cancelledOf, endedOf } from './end-state';
import { type BillingProblem, cancelProblem } from './problems';

/** The answers that say by their code what the server did; any other one is a lost answer. */
const REFUSED = new Set(['VALIDATION', 'FORBIDDEN', 'NOT_FOUND', 'RATE_LIMITED']);

export interface Outcome {
  kind: 'cancel' | 'resume';
  /** `reading`, `read`, `unread`: the answer was lost, and the status is, was or could not be read. */
  state: 'done' | 'refused' | 'reading' | 'read' | 'unread';
  problem?: BillingProblem;
}

export function useEndCall() {
  // Of the person who opened the screen: nothing is sent or kept once somebody else is signed in.
  const [work] = useState(ownWork);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>();
  /** One call at a time: set in the same moment as the call, before the page is drawn again. */
  const sending = useRef(false);

  /** The status asked for now: never the answer of a question that was already on its way. */
  const read = async (): Promise<boolean> => {
    const { queryKey } = billingStatusQuery();
    void work.cache.invalidateQueries({ queryKey: meQuery().queryKey });
    try {
      await work.cache.cancelQueries({ queryKey });
      const now = await work.ask(() => work.api.billing.status());
      work.cache.setQueryData<BillingStatus>(queryKey, now);
      return true;
    } catch {
      return false;
    }
  };

  const run = async (next: () => Promise<void>) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      await next();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  /** `answered`: the call is over, and on success the status is read; a dialog closes then. */
  const send = (kind: Outcome['kind'], call: () => Promise<unknown>, answered?: () => void) =>
    run(async () => {
      setOutcome(undefined);
      try {
        await call();
      } catch (error) {
        answered?.();
        if (REFUSED.has(errorCode(error) ?? '')) {
          setOutcome({ kind, state: 'refused', problem: cancelProblem(error) });
          await read();
        } else {
          setOutcome({ kind, state: 'reading' });
          setOutcome({ kind, state: (await read()) ? 'read' : 'unread' });
        }
        return;
      }
      await read();
      answered?.();
      setOutcome({ kind, state: 'done' });
    });

  const checkAgain = () =>
    run(async () => {
      if (!outcome) return;
      setOutcome({ kind: outcome.kind, state: 'reading' });
      setOutcome({ kind: outcome.kind, state: (await read()) ? 'read' : 'unread' });
    });

  return { api: work.api, busy, outcome, send, checkAgain };
}

export type EndCall = ReturnType<typeof useEndCall>;

/** What came of the press, by what the status says now. */
export function EndSaid({
  call,
  status,
  checkButton,
}: {
  call: EndCall;
  status: BillingStatus | undefined;
  checkButton?: RefObject<HTMLButtonElement | null>;
}) {
  const { t, i18n } = useTranslation('billing');
  const { outcome } = call;
  if (!outcome) return null;
  const { kind, state, problem } = outcome;
  if (state === 'refused') {
    return (
      <p data-slot="end-said" role="alert" className="m-0 text-sm text-destructive">
        {problem ? t(problem.key, { ...problem.values }) : null}
      </p>
    );
  }
  const cancelled = status !== undefined && cancelledOf(status);
  const arrived =
    status !== undefined &&
    (kind === 'cancel'
      ? status.endsAt !== undefined || endedOf(status) !== null
      : status.endsAt === undefined && status.subscribed !== false);
  const date = status?.endsAt
    ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(
        new Date(status.endsAt),
      )
    : '';
  const said = () => {
    // The end came first: what is over cannot be taken back, and no answer is waited for.
    if (kind === 'cancel' && status && endedOf(status) !== null) {
      return t('problems.alreadyEnded');
    }
    if (state === 'done') return t(kind === 'cancel' ? 'end.done' : 'end.kept');
    if (state === 'reading') return t('end.reading');
    if (arrived) {
      return kind === 'cancel' ? t('end.lostCancelled', { date }) : t('end.lostKept');
    }
    if (state === 'unread') return t(kind === 'cancel' ? 'end.unknownCancel' : 'end.unknownResume');
    if (kind === 'cancel') return t('end.lostNotShown');
    return t(cancelled ? 'end.lostStillCancelled' : 'end.lostRead');
  };
  return (
    <div data-slot="end-said" className="flex flex-col items-start gap-2 text-sm">
      <p role="status" className="m-0">
        {said()}
      </p>
      {state === 'unread' && !arrived ? (
        <Button
          ref={checkButton}
          type="button"
          variant="outline"
          className="max-md:min-h-11 aria-disabled:opacity-50"
          aria-disabled={call.busy || undefined}
          onClick={() => void call.checkAgain()}
        >
          {t('page.checkAgain')}
        </Button>
      ) : null}
    </div>
  );
}
