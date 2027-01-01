// The part `automations` of the fleet tick (TSI1S05): its place, its two seconds and its report.
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { automationsPart } from '../../src/automations/part.ts';
import { defaultFleetParts, runFleetTick } from '../../src/fleet/tick.ts';
import { at, build, newKey, query, rowOf } from './support.ts';

const cursorPrefix = `tsi1_${newId().replaceAll('-', '').slice(-10)}`;
afterEach(() => vi.restoreAllMocks());

/** A context whose budget shrinks by `each` with every transaction of the part. */
function budget(leftMs: number, each: number) {
  let left = leftMs;
  const db = authDb('admin');
  return {
    // No tenant: the totals of a trial that other tests write are not queued for (queue-results.ts).
    ctx: { now: at(0), left: () => left, cursorPrefix, tenantIds: [] },
    db: {
      ...db,
      transaction: ((fn) => {
        left -= each;
        return db.transaction(fn);
      }) as typeof db.transaction,
    },
  };
}
const three = () => ['A', 'B', 'C'].map((text) => build(newKey(), text));
const registered = async (keys: string[]) =>
  (await query('select key from platform.automations where key = any($1::text[])', [keys])).length;

describe('the part', () => {
  it('stands before `health` in the product tick', () => {
    expect(defaultFleetParts().map((p) => p.name)).toEqual([
      'isolation',
      'rules',
      'experiments',
      'credits',
      'automations',
      'revenue',
      'sites',
      'health',
      'sweep',
    ]);
  });

  it('registers what it is given, in a tick', async () => {
    const definitions = three();
    const run = () =>
      runFleetTick({
        budgetMs: 20_000,
        now: at(0),
        cursorPrefix,
        tenantIds: [],
        parts: [automationsPart({ definitions })],
      });
    const first = await run();
    expect(first.errors).toEqual([]);
    expect(first.stoppedEarly).toBe(false);
    expect(first.parts.automations).toEqual({
      ran: true,
      units: 3,
      detail: { added: 3, moved: 0 },
    });
    for (const { key } of definitions) expect((await rowOf(key)).in_use).toBe(1);
    expect((await run()).parts.automations).toEqual({
      ran: true,
      units: 0,
      detail: { added: 0, moved: 0 },
    });
  });

  it('does nothing without definitions', async () => {
    const { ctx } = budget(10_000, 0);
    expect(await automationsPart({ definitions: [] }).run(ctx)).toEqual({ ran: false, units: 0 });
  });

  it('ends after two seconds, whatever the tick has left, and says that some are left', async () => {
    const definitions = three();
    const { ctx, db } = budget(20_000, 1_000);
    expect(await automationsPart({ definitions, db }).run(ctx)).toEqual({
      ran: true,
      units: 2,
      detail: { added: 2, moved: 0, stopped: 'budget' },
    });
    expect(await registered(definitions.map((d) => d.key))).toBe(2);
  });

  it('ends with the time of the tick when that is less', async () => {
    const definitions = three();
    const { ctx, db } = budget(900, 900);
    const report = await automationsPart({ definitions, db }).run(ctx);
    expect(report.detail).toEqual({ added: 1, moved: 0, stopped: 'budget' });
  });

  it('says nothing is left when the last one took the rest of the time', async () => {
    const definitions = three();
    const { ctx, db } = budget(20_000, 700);
    const report = await automationsPart({ definitions, db }).run(ctx);
    expect(report.detail).toEqual({ added: 3, moved: 0 });
  });

  it('does not throw when a definition fails, and takes only a connection with transactions', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const [first, second, third] = three();
    if (!first || !second || !third) throw new Error('three definitions');
    const { ctx } = budget(20_000, 0);
    const bad = { ...second, key: 'Not A Key' };
    const report = await automationsPart({ definitions: [first, bad, third] }).run(ctx);
    expect(report.detail).toEqual({ added: 2, moved: 0 });
    expect(error).toHaveBeenCalledTimes(1);
    const { query: only } = authDb('admin');
    await expect(
      automationsPart({ definitions: [first], db: { query: only } }).run(ctx),
    ).rejects.toThrow(TypeError);
  });
});
