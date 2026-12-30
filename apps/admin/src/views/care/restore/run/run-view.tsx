// One restore run as the server last reported it (QU19.8): its phases, why it failed, what the
// operator has to do, Cancel while nothing is exchanged yet, the start from a preview, the report,
// and the moment that undoes a finished restore. Everything comes by props (QU19.20).
import type { RestoreRunDetail } from '@erp/api-contract-admin';
import { PhaseProgress } from '@erp/blocks-staff/progress';
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import type { ReactNode } from 'react';
import { useFormat } from '../../../../routes/operations/format';
import { ConfirmCare } from '../../confirm';
import { memberNames, objectWords } from '../access-view';
import { momentWords } from '../moment';
import { Folded, shortId } from '../report-parts';
import { CANCELLABLE, phasesOfRestore } from './phases';
import { StartView, type StartViewProps } from './start-view';
import { changedSince, otherRefusals, whyFailed } from './why';

const ENDED: ReadonlySet<string> = new Set(['done', 'failed', 'cancelled']);

export interface RunViewProps {
  run: RestoreRunDetail;
  tenantName: string;
  zone: string;
  members: StartViewProps['members'];
  /** The names of configuration objects by id. */
  typeNames: StartViewProps['typeNames'];
  /** Who asked for it, as the reader may know them. */
  asker: string;
  mayRestore: boolean;
  /** When the shown answer came from the server. */
  readAt: string;
  /** The newest read failed. */
  stale: boolean;
  /** Restoring was switched off since: nothing can be read or done any more. */
  off: boolean;
  /** Reads once more where nothing is read by itself any more; null while it is, or cannot be. */
  onReadAgain: (() => void) | null;
  cancel: {
    open: boolean;
    busy: boolean;
    problem: string | undefined;
    /** Why the run was not cancelled; '' without a reason. */
    refused: string;
    onOpen: () => void;
    onClose: () => void;
    onConfirm: () => void;
  };
  start: Omit<
    StartViewProps,
    'run' | 'tenantName' | 'zone' | 'mayRestore' | 'members' | 'typeNames'
  >;
  /** Fills the form with the moment; null where no form stands. */
  onUndo: ((at: string) => void) | null;
  report: ReactNode;
}

export function RunView(props: RunViewProps) {
  const { run, tenantName, zone, mayRestore, off, cancel } = props;
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  const others = otherRefusals(run);
  const undo = undoOf(run);
  return (
    <>
      <h2 className="m-0 text-base font-bold">
        {t(run.dryRun ? 'restore.run.preview' : 'restore.run.real')}
      </h2>
      <div className="flex min-w-0 flex-col gap-1 text-sm wrap-anywhere">
        <p className="m-0">{t('restore.run.moment', { moment: momentWords(run.at, zone, t) })}</p>
        <p className="m-0">{t('restore.run.reason', { reason: run.reason })}</p>
        <p data-slot="run-asked" className="m-0 text-muted-foreground">
          {t('restoreRun.askedBy', { who: props.asker, time: when(run.createdAt) })}
        </p>
      </div>
      {/* Not announced here: the progress below says the state in its `role="status"`. */}
      <p data-slot="run-state" className="m-0 text-sm font-semibold">
        {t(`restore.run.state.${run.state}`)}
      </p>
      {off ? (
        <p role="alert" data-slot="run-off" className="m-0 text-sm">
          {t(`restoreRun.off.${ENDED.has(run.state) ? 'ended' : 'open'}`, {
            time: props.readAt.slice(11, 19),
          })}
        </p>
      ) : null}
      <PhaseProgress
        title={t('restoreRun.progress')}
        {...phasesOfRestore(run, t)}
        readAt={props.readAt}
        stale={props.stale}
      />
      <p
        role="alert"
        aria-live="assertive"
        data-slot="cancel-refused"
        className={cancel.refused === '' ? 'sr-only' : 'm-0 text-sm text-destructive'}
      >
        {cancel.refused}
      </p>
      {others.length === 0 ? null : (
        <div data-slot="run-refusals" className="flex min-w-0 flex-col gap-1 text-sm">
          <h3 id="run-refusals" className="m-0 text-sm font-bold">
            {t('restoreRun.why.also')}
          </h3>
          <ul aria-labelledby="run-refusals" className="m-0 list-none p-0 wrap-anywhere">
            {others.map((code) => (
              <li key={code}>{whyFailed(code, t)}</li>
            ))}
          </ul>
        </div>
      )}
      <Changed run={run} members={props.members} typeNames={props.typeNames} />
      {run.state === 'needs_command' ? (
        <div data-slot="run-command" className="flex min-w-0 flex-col gap-1 text-sm">
          <p className="m-0">{t('restoreRun.command')}</p>
          <code dir="ltr" className="rounded-xl border bg-card p-3 text-start wrap-anywhere">
            {`pnpm tenant:restore resume --run ${run.id} --staff <email>`}
          </code>
        </div>
      ) : null}
      {props.onReadAgain ? (
        <Button type="button" variant="outline" className="self-start" onClick={props.onReadAgain}>
          {t('restoreRun.readAgain')}
        </Button>
      ) : null}
      {CANCELLABLE.has(run.state) && mayRestore && !off ? (
        <Button type="button" variant="outline" className="self-start" onClick={cancel.onOpen}>
          {t('restoreRun.cancel.open')}
        </Button>
      ) : null}
      {/* Beside the button, not in it: the run can pass the exchange while the question stands. */}
      <ConfirmCare
        open={cancel.open && !off}
        onClose={cancel.onClose}
        title={t(`restoreRun.cancel.title.${run.dryRun ? 'preview' : 'real'}`)}
        subject={t('restoreRun.cancel.text')}
        names={[tenantName]}
        confirm={t('restoreRun.cancel.confirm')}
        cancel={t('restoreRun.cancel.keep')}
        busy={cancel.busy}
        problem={cancel.problem}
        onConfirm={cancel.onConfirm}
      />
      {run.dryRun && run.state === 'done' && !off ? (
        <StartView
          {...props.start}
          run={run}
          tenantName={tenantName}
          zone={zone}
          members={props.members}
          typeNames={props.typeNames}
          mayRestore={mayRestore}
        />
      ) : null}
      {undo === null ? null : <Undo at={undo} zone={zone} onUndo={off ? null : props.onUndo} />}
      {props.report}
    </>
  );
}

/** What a failed run found that its preview had not shown, or that has to end first. */
function Changed({ run, members, typeNames }: Pick<RunViewProps, 'run' | 'members' | 'typeNames'>) {
  const { t } = useTranslation('admin');
  const changed = changedSince(run);
  if (changed.length === 0) return null;
  const nameOf = memberNames(members, t);
  const words = ({ kind, id }: (typeof changed)[number]) => {
    if (kind === 'user' || kind === 'member' || kind === 'raise') {
      return t(`restoreRun.changed.${kind}`, { name: nameOf(id) });
    }
    // Whole: it is looked for with it.
    if (kind === 'record' || kind === 'file') return t(`restoreRun.changed.${kind}`, { id });
    if (kind === 'unit') return t('restore.report.object.unit', { name: shortId(id) });
    return objectWords(kind, id, typeNames, t);
  };
  return (
    <div data-slot="run-changed" className="flex min-w-0 flex-col gap-1 text-sm">
      <h3 className="m-0 text-sm font-bold">{t('restoreRun.changed.title')}</h3>
      <Folded
        label={t('restoreRun.changed.title')}
        items={changed.map((one) => ({ key: one.entry, node: words(one) }))}
      />
    </div>
  );
}

/** The moment that undoes a finished restore: the second before its swap, as the server says. */
function undoOf(run: RestoreRunDetail): string | null {
  if (run.dryRun || run.state !== 'done') return null;
  const at = (run.report as { undoAt?: unknown } | null)?.undoAt;
  return typeof at === 'string' && !Number.isNaN(Date.parse(at)) ? at : null;
}

function Undo({ at, zone, onUndo }: { at: string; zone: string; onUndo: RunViewProps['onUndo'] }) {
  const { t } = useTranslation('admin');
  return (
    <section
      data-slot="restore-undo"
      aria-labelledby="restore-undo-title"
      className="flex min-w-0 flex-col items-start gap-2 text-sm"
    >
      <h3 id="restore-undo-title" className="m-0 text-sm font-bold">
        {t('restoreRun.undo.title')}
      </h3>
      <p className="m-0">{t('restoreRun.undo.moment', { moment: momentWords(at, zone, t) })}</p>
      <p className="m-0">{t('restoreRun.undo.text')}</p>
      {onUndo ? (
        <Button type="button" variant="outline" onClick={() => onUndo(at)}>
          {t('restoreRun.undo.fill')}
        </Button>
      ) : null}
    </section>
  );
}
