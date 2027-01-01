// A proposal and its test settle together (track TAB4). The start of a test of the platform asks the
// proposal it came from before it writes anything, and notes the start on it as its last statement; a
// proposal that is given up asks its test first. So no test runs whose proposal was declined, and no
// running test ends because its proposal is old.
//
// Everything here runs in the transaction of the caller and takes the locks in the order of the track:
// the row of the test, then the row of the proposal, always last. A tenant's proposals are not settled
// here. What the two comparisons of a confirmation say is asked of gates.ts of `@erp/server`.
import { authDb, type SqlRunner } from '@erp/db';
import type { TestState } from '@erp/experiments';
import {
  areConfirmed,
  type By,
  type Confirm,
  ExperimentError,
  type GateRun,
  gateTestOf,
  isAsShown,
  isTestId,
  type StoredForecast,
  type TestRow,
  testKind,
  whatToConfirm,
} from '@erp/server/experiments';
import { PROPOSAL_COLUMNS, type Proposal, type ProposalHome } from './home.ts';
import { readAiSettings } from './settings.ts';
import { platformHome } from './store.ts';

const SCOPE = 'platform';
type Lock = '' | 'for update';

/** The proposal whose column `by` is `id`, or null. */
async function proposalBy(
  tx: SqlRunner,
  by: 'id' | 'test_id',
  id: string,
  lock: Lock = '',
): Promise<Proposal | null> {
  const [row] = await tx.query<Proposal & Record<string, unknown>>(
    `select ${PROPOSAL_COLUMNS} from platform.experiment_proposals where ${by} = $1::uuid ${lock}`,
    [id],
  );
  return row ?? null;
}

type TestOf = { id: string; state: TestState };

/** The test of the proposal: the one it names, else the one whose `key` is its id; or null. */
async function testOf(
  tx: SqlRunner,
  { id, testId }: Proposal,
  lock: Lock = '',
): Promise<TestOf | null> {
  const find = async (where: string, value: string) => {
    const [row] = await tx.query<TestOf>(
      `select id::text as id, state from platform.experiments where ${where} ${lock}`,
      [value],
    );
    return row ?? null;
  };
  return (testId && (await find('id = $1::uuid', testId))) || find('key = $1', id);
}

/** Whether staff made everything that the test would use for the first time. */
async function isByStaff({ kind, versions }: TestRow, { read }: GateRun): Promise<boolean> {
  const propose = testKind(kind)?.propose;
  for (const { key, content } of versions) {
    if (key !== 'a' && (await propose?.madeByStaff?.(read, content)) !== true) return false;
  }
  return true;
}

/** What nobody but staff may pass. The gate lets a value that is missing by now stand for a plan. */
async function mustBeAllowedAlone(
  tx: SqlRunner,
  row: TestRow,
  forecast: StoredForecast | null,
  run: GateRun,
): Promise<void> {
  if (!(await readAiSettings(tx)).on) throw new ExperimentError('ai_off');
  if (forecast === null) throw new ExperimentError('no_forecast');
  if (testKind(row.kind)?.family !== 'plan') return;
  const { limits } = await run.policy('share');
  if (!limits.complete && !(await isByStaff(row, run))) {
    throw new ExperimentError('plan_not_by_staff');
  }
}

/** Refuses unless staff sent exactly what there is to confirm now, also when no code is missing. */
async function mustBeConfirmed(
  row: TestRow,
  confirm: Confirm | undefined,
  run: GateRun,
): Promise<void> {
  const now = await whatToConfirm(gateTestOf(row, SCOPE), run);
  // The amounts first: `isAsShown` says yes when none were sent.
  const isSeen =
    confirm?.amounts !== undefined && isAsShown(confirm, now) && areConfirmed(confirm, now);
  if (!isSeen) throw new ExperimentError('changed_since', { detail: now });
}

/**
 * The proposal that the draft `row` came from, locked, when it lets the draft start now; null for a
 * test without one, which is asked nothing. Else it throws: `proposal_declined`, `ai_off`,
 * `no_forecast`, `plan_not_by_staff`, or `changed_since` with what there is to confirm. It writes
 * nothing. The caller holds the locks of the subject and of the row, the gate has let the test pass,
 * and nothing of the start is written yet, because its transaction may go on after a refusal.
 */
export async function proposalForStart(
  tx: SqlRunner,
  row: TestRow,
  {
    by,
    confirm,
    forecast,
    run,
  }: {
    by: By;
    confirm?: Confirm | undefined;
    forecast: StoredForecast | null;
    run: GateRun;
  },
): Promise<Proposal | null> {
  const key = isTestId(row.key) ? row.key : null;
  const proposal =
    (await proposalBy(tx, 'test_id', row.id, 'for update')) ??
    (key && (await proposalBy(tx, 'id', key, 'for update')));
  if (!proposal) {
    // Only a proposal gives a test of the AI such a key: it is gone, and so is its word.
    if (key && row.origin === 'ai') throw new ExperimentError('proposal_declined');
    return null;
  }
  const { state } = proposal;
  if (state === 'refused' || state === 'declined') throw new ExperimentError('proposal_declined');
  // `proposalStarted` could not note it, and would say so after the first write.
  if (state !== 'written' && state !== 'waits') throw new ExperimentError('wrong_state');
  if (by.origin !== 'staff') await mustBeAllowedAlone(tx, row, forecast, run);
  else if (testKind(row.kind)?.confirmsMissing) await mustBeConfirmed(row, confirm, run);
  return { ...proposal, testId: proposal.testId ?? row.id };
}

/**
 * Notes on the proposal that `proposalForStart` answered that its test runs, and which one it is: the
 * last statement of the start. It throws when it changes no row, so that the start is undone.
 */
export async function proposalStarted(
  tx: SqlRunner,
  { id, rev, testId }: Proposal,
  now: Date,
): Promise<void> {
  const noted = await platformHome().move(id, rev, { state: 'started', testId }, now, tx);
  if (!noted) throw new ExperimentError('changed_since');
}

/**
 * Gives a proposal of the platform up: staff do, or nobody took it up for 30 days. Only one without a
 * test, or whose test is still a draft, becomes `declined`; when the test has left `draft` the
 * proposal becomes `started`, and the test stays as it is. The draft stays too, and no start gets past
 * `proposalForStart`. Null, and nothing is written: there is no such proposal, its `rev` is another
 * one than `rev`, or its test was made this moment. `tx`: of a caller who writes more with it.
 */
export async function declineProposal(
  home: ProposalHome,
  id: string,
  by: By,
  now: Date,
  { rev, tx }: { rev?: number; tx?: SqlRunner } = {},
): Promise<Proposal | null> {
  if (home.scope !== SCOPE) throw new ExperimentError('wrong_home');
  if (!isTestId(id)) return null;
  const decline = async (own: SqlRunner): Promise<Proposal | null> => {
    const seen = await proposalBy(own, 'id', id);
    if (!seen) return null;
    const test = await testOf(own, seen, 'for update');
    const row = await proposalBy(own, 'id', id, 'for update');
    if (!row || (rev !== undefined && row.rev !== rev)) return null;
    // One that came between the two looks is not locked, and its lock comes before the proposal's.
    if ((await testOf(own, row))?.id !== test?.id) return null;
    if (test && test.state !== 'draft') {
      return home.move(id, row.rev, { state: 'started', testId: test.id }, now, own);
    }
    const decidedBy = by.origin === 'staff' ? { decidedBy: by.staffId } : {};
    return home.move(id, row.rev, { state: 'declined', ...decidedBy }, now, own);
  };
  return tx ? decline(tx) : authDb('admin').transaction(decline);
}
