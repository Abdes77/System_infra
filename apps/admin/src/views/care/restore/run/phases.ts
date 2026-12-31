// What the server says about a restore run, as phases for `PhaseProgress` (QU19.11). Pure: it says
// only what stands in the answer of `tenantRestore.get`; nothing is estimated.
import type { RestoreRunDetail } from '@erp/api-contract-admin';
import type { Phase, PhaseProgressProps, PhaseState } from '@erp/blocks-staff/progress';
import { durationsOf, nothingChanged, type State, type T, whyFailed } from './why';

/** The states in which the server still cancels a run: before the swap. */
export const CANCELLABLE: ReadonlySet<State> = new Set([
  'requested',
  'snapshot',
  'checking',
  'counting',
  'staging',
]);

const PREVIEW: readonly State[] = [
  'requested',
  'snapshot',
  'checking',
  'counting',
  'finishing',
  'done',
];
/** `needs_command` is only a phase of a run that came by it. */
const REAL: readonly State[] = [
  'requested',
  'snapshot',
  'checking',
  'counting',
  'staging',
  'swapping',
  'needs_command',
  'auth',
  'finishing',
  'done',
];

/** The time that the server gave for a phase. */
function atOf(run: RestoreRunDetail, key: State): string | null {
  switch (key) {
    case 'requested':
      return run.createdAt;
    // Set once the copy stands.
    case 'snapshot':
      return run.startedAt;
    case 'swapping':
      return run.swappedAt;
    case 'done':
      return run.state === 'done' ? run.finishedAt : null;
    default:
      return null;
  }
}

function phases(run: RestoreRunDetail, t: T): Phase[] {
  const spent = durationsOf(run);
  const keys = (run.dryRun ? PREVIEW : REAL).filter(
    (key) => key !== 'needs_command' || run.state === key || spent[key] !== undefined,
  );
  const phase = (key: State, state: PhaseState, detail?: string): Phase => ({
    key,
    label: t(`restoreRun.phase.${key}`),
    state,
    at: state === 'skipped' || state === 'waiting' ? null : atOf(run, key),
    ...(detail === undefined ? {} : { detail }),
  });

  // The exchange was tried and undone: it has a duration and lies behind, and is not done.
  const undone = phase('swapping', 'stopped', t('restoreRun.tooLarge'));

  if (run.state === 'failed' || run.state === 'cancelled') {
    const last = keys.findLastIndex((key) => spent[key] !== undefined);
    // Without durations nobody can tell how far it got.
    if (last < 0) return [];
    return keys.map((key, i) => {
      if (i > last) return phase(key, 'skipped', t('restoreRun.notReached'));
      if (key === 'swapping' && keys[last] === 'needs_command') return undone;
      return phase(key, i < last ? 'done' : 'stopped');
    });
  }

  const here = keys.indexOf(run.state);
  return keys.map((key, i) => {
    if (i === here) return phase(key, run.state === 'done' ? 'done' : 'current');
    if (key === 'swapping' && run.state === 'needs_command') return undone;
    return phase(key, i < here || spent[key] !== undefined ? 'done' : 'waiting');
  });
}

function statusOf(run: RestoreRunDetail, t: T): PhaseProgressProps['status'] {
  switch (run.state) {
    case 'done':
      return { tone: 'done', text: t(`restoreRun.status.${run.dryRun ? 'previewDone' : 'done'}`) };
    case 'cancelled':
      return { tone: 'cancelled', text: t('restoreRun.status.cancelled') };
    case 'needs_command':
      return { tone: 'waiting', text: t('restoreRun.status.needs_command') };
    case 'failed': {
      const why =
        run.errorCode === null ? t('restore.run.state.failed') : whyFailed(run.errorCode, t);
      return {
        tone: 'failed',
        text: nothingChanged(run) ? `${why} ${t('restoreRun.why.nothingChanged')}` : why,
      };
    }
    default:
      return { tone: 'running', text: t(`restore.run.state.${run.state}`) };
  }
}

/**
 * The phases of a run (a preview has none of the swap) and what goes on now. A phase is done when
 * the state is past it or its duration is there. A run that ended `failed` or `cancelled` stopped at
 * the last phase with a duration; without durations no phase is named.
 */
export function phasesOfRestore(
  run: RestoreRunDetail,
  t: T,
): Pick<PhaseProgressProps, 'phases' | 'status'> {
  return { phases: phases(run, t), status: statusOf(run, t) };
}
