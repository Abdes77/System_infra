// KAS7 on a few turns (TAS1S10a): it finds nothing in the product as it stands, and it finds a fault.
// The faults are lines changed in the bundle of the child processes, never in the product: without the
// check of the lease a call that slept makes a second change of what the next one made already, without
// the end of cancelled turns nobody is told of a save, a clean-up that ends nothing leaves its turns to a
// user who may never come back, and a cancel that is not written lets the change be saved after it.
//
// The databases are this file's own, copies of the scratch template of the global setup. Other files run
// beside this one: it keeps ONE processor busy (TAS1R1), with one bundle for all, and one lane that works
// and one process that starts at a time.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFromScratchTemplate } from '../../../packages/db/src/testing.ts';
import { psql } from '../../db/lib.mjs';
import { bundleChild, dropDatabase, makeDatabase, stopAll } from '../assistant/database.mjs';
import { fixed, makeBase, numbered, play as playBeside } from '../assistant/kas7.mjs';
import { inOneThread, isFault, withFault } from './one-bundle.ts';

const STORE = 'packages/server/src/assistant/turns/store.ts';
const END = 'packages/server/src/assistant/turns/end.ts';
const LEASE = {
  file: STORE,
  from: "  if (row.leaseId !== lease.leaseId) throw new TurnLostError('lease');\n",
  to: `  if (!${isFault('no-lease')} && row.leaseId !== lease.leaseId) throw new TurnLostError('lease');\n`,
};
const CANCELLED = {
  file: END,
  from: "if (row?.state !== 'working' && row?.state !== 'cancelled') throw",
  to: `if (row?.state !== 'working' && (${isFault('no-end')} || row?.state !== 'cancelled')) throw`,
};
const NO_CLEANUP = {
  file: 'packages/server/src/jobs/assistant-turns-expire.ts',
  from: '      await endTurn(port, left, leftEnd(row));\n',
  to: `      if (!${isFault('no-cleanup')}) await endTurn(port, left, leftEnd(row));\n`,
};
const NOT_CANCELLED = {
  file: 'packages/server/src/assistant/turns/work.ts',
  from: 'const row = await cancelTurn(ctx.db, actorOf(ctx), turnId);',
  to: `const row = await (${isFault('no-cancel')}
    ? readTurn(ctx.db, ctx.user.id, turnId)
    : cancelTurn(ctx.db, actorOf(ctx), turnId));`,
};

/** One lane works at a time, and a process starts only while the others wait. */
const play = (
  of: typeof base,
  jobs: typeof few,
  { tag, fault, lanes = 1 }: { tag: string; fault?: string; lanes?: number },
) => {
  const bundle = fault === undefined ? of.bundle : withFault(of.bundle, fault);
  return playBeside(of, jobs, { lanes, bundle, tag, oneByOne: true });
};

// A second run beside this one has another name.
const name = `erp_assistant_kpi_test_${process.pid}`;
/** A call sleeps while the next one is at work, and a turn that has saved is cancelled. */
const asleep = numbered([fixed('on', 'read', 'pause')]);
const cancelled = numbered([fixed('off', 'cancelled', 'kill')]);
const cleaned = numbered([fixed('off', 'cleanup', 'kill')]);
const early = numbered([fixed('off', 'read', 'cancel')]);
const few = numbered([
  fixed('on', 'read', 'pause'),
  fixed('off', 'cancelled', 'kill'),
  fixed('off', 'running', 'kill'),
  fixed('off', 'yes', 'kill'),
  fixed('off', 'cleanup', 'kill'),
  fixed('off', 'read', 'cancel'),
]);

let folder: string;
let base: Awaited<ReturnType<typeof makeBase>>;

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), 'kas7-'));
  const make = async (of: string) => {
    dropDatabase(of);
    if (!createFromScratchTemplate(of, psql)) await makeDatabase(of);
  };
  const faults = [LEASE, CANCELLED, NO_CLEANUP, NOT_CANCELLED];
  base = await inOneThread(() => makeBase(name, folder, few, { make, faults }));
}, 300_000);
afterAll(async () => {
  await stopAll();
  dropDatabase(name);
  rmSync(folder, { recursive: true, force: true });
}, 60_000);

describe('a few turns', () => {
  it('lose nothing and save nothing twice', async () => {
    const run = await play(base, few, { lanes: 2, tag: 'as_is_' });
    expect(run).toMatchObject({ turns: 9, planned: 7, missed: [], notes: [] });
    expect(run.result).toMatchObject({ lost: [], double: [], saves: 7 });
    expect(Object.fromEntries(run.hits)).toEqual({
      'read pause on': 1,
      'saved kill off': 2,
      'cancelled kill off': 1,
      'running kill off': 1,
      'proposed kill off': 2,
      'yes kill off': 1,
      'confirmed kill off': 1,
      'cleanup kill off': 1,
      'read cancel off': 1,
    });
  }, 240_000);

  it('without the check of the lease, one save is double', async () => {
    const { result } = await play(base, asleep, { fault: 'no-lease', tag: 'no_lease_' });
    expect(result.double).toEqual(['turn 1: saved again']);
  }, 240_000);

  it('without the end of cancelled turns, one save is lost', async () => {
    const { result } = await play(base, cancelled, { fault: 'no-end', tag: 'no_end_' });
    expect(result.lost).toEqual(['turn 1: no conversation tells of its save']);
    expect(result.double).toEqual([]);
  }, 240_000);

  it('with a clean-up that ends nothing, every turn it was to end is lost', async () => {
    const { result } = await play(base, cleaned, { fault: 'no-cleanup', tag: 'no_cleanup_' });
    expect(result.lost.sort()).toEqual([1, 2, 3].map((n) => `turn ${n}: still working`));
    expect(result.double).toEqual([]);
  }, 240_000);

  it('with a cancel that is not written, the save after it is one too many', async () => {
    const { result, missed } = await play(base, early, { fault: 'no-cancel', tag: 'no_cancel_' });
    expect(result.double).toEqual(['turn 1: nobody ordered it']);
    expect(missed).toEqual(['turn 1: the cancel at read, working']);
  }, 240_000);

  it('a fault that is not in the source is no fault: the bundle is refused', async () => {
    const gone = { ...LEASE, from: 'this line is nowhere' };
    // The bundle of the file itself: the child has a thousand more.
    const none = inOneThread(() => bundleChild(STORE, join(folder, 'none.mjs'), [gone]));
    await expect(none).rejects.toThrow('not found once');
  }, 60_000);
});
