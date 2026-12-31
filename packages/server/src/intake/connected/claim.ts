// The place of a run on its connection (autobuild/SPEC.md Q40.337): a vendor counts the calls of a
// connection, not those of a project, so one run reads it at a time. A run takes the place in a
// commit of its own at the start of every slice, under a lock for tenant and connection, so that of
// two that come at once the second sees the first. A claim lives as long as its run moves: one that
// stood still for two hours counts for nobody (`readerOf`), its own run included.
//
// Two runs can both hold a living claim when one that stood still is moved again. Then the earlier
// one goes on, and the other gives its own back in the commit in which it finds that out: so neither
// waits for the other.
import type { TenantReadTx, TenantWriteTx } from '@erp/db';
import type { CollectAnswer } from '../collect.ts';
import { type Reader, readerOf } from './reader.ts';
import { againWhen, markStale, type SliceAtWork, save, waitingObject } from './save.ts';
import type { ReadPlace, ReadProgress } from './state.ts';

/** The first wait for the connection; each one after it is twice as long, up to the longest. */
const FIRST_WAIT_SECONDS = 60;
const LONGEST_WAIT_SECONDS = 900;
const DOUBLED_AT_MOST = 4;

/** Whether the run moved within the two hours after which `readerOf` counts its claim for nothing. */
async function moves(tx: TenantReadTx | TenantWriteTx, runId: string): Promise<boolean> {
  const [run] = await tx.query<{ moves: boolean }>(
    `select greatest(created_at, started_at, progress_at) > now() - interval '2 hours' as moves
       from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, runId],
  );
  return run?.moves === true;
}

/** The answer of a run whose wait is not over yet; null when it may go on. Nobody is asked. */
export async function stillWaits(slice: SliceAtWork): Promise<CollectAnswer | null> {
  const { notBefore, claimedAt } = slice.state.place;
  if (notBefore === null || Date.parse(notBefore) <= slice.clock.now().getTime()) return null;
  // It stood still, and somebody else may read by now: answering makes the run move, and that must
  // not bring its old claim back to life.
  if (claimedAt !== null && !(await slice.ctx.db.read((tx) => moves(tx, slice.run.id)))) {
    await save(slice, {
      action: 'run.claim',
      apply: (_tx, { place }) => {
        place.claimedAt = null;
      },
    });
  }
  return againWhen(slice);
}

function secondsToWait(waits: number, reader: Reader, now: Date): number {
  const own = FIRST_WAIT_SECONDS * 2 ** Math.min(waits, DOUBLED_AT_MOST);
  const its =
    reader.notBefore === null
      ? 0
      : Math.ceil((Date.parse(reader.notBefore) - now.getTime()) / 1_000);
  return Math.min(Math.max(own, its), LONGEST_WAIT_SECONDS);
}

/**
 * A person goes on with a paused run: what was counted against it begins at 0, and the rest stays.
 * Without refusals the vendor is asked once before its 24 hours begin anew (`nextWait`).
 */
function countAnew(progress: ReadProgress, place: ReadPlace): void {
  place.paused = false;
  place.idle = 0;
  for (const one of Object.values(progress.objects)) one.restarts = 0;
  const { now } = place;
  if (now === null) return;
  now.failures = 0;
  now.asking = { ...now.asking, tries: 0, firstRefusedAt: null, notBefore: null };
  if ('list' in now) now.restarts = 0;
  else if (now.read !== null) now.read = { ...now.read, refusals: null };
}

/**
 * Takes the place on the connection, or answers `again` when another run has it. The first commit of
 * a run also writes down what it reads, and puts every table that is not chosen out of date; the
 * first one after a pause lets it count from the beginning.
 */
export async function claim(slice: SliceAtWork): Promise<CollectAnswer | null> {
  const { run, project, clock } = slice;
  const { connectionId, sourceConfig } = project;
  const now = clock.now();
  const afterSeconds = await save(slice, {
    action: 'run.claim',
    apply: async (tx, { progress, place }) => {
      await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
        `intake.connection:${tx.tenantId}:${connectionId}`,
      ]);
      if (progress.order.length === 0) {
        progress.order = [...sourceConfig.objects];
        for (const object of progress.order) progress.objects[object] = waitingObject();
        await markStale(tx, run.projectId, progress.order);
      }
      if (place.paused) countAnew(progress, place);

      const own = (await moves(tx, run.id)) ? place.claimedAt : null;
      const other = await readerOf(tx, connectionId, run.id);
      const isFirst =
        other === null ||
        (own !== null &&
          (own < other.claimedAt || (own === other.claimedAt && run.id < other.runId)));
      if (isFirst) {
        place.claimedAt = own ?? now.toISOString();
        place.waits = 0;
        return null;
      }
      const seconds = secondsToWait(place.waits, other, now);
      place.claimedAt = null;
      place.waits += 1;
      return seconds;
    },
  });
  return afterSeconds === null ? null : { state: 'again', afterSeconds };
}
