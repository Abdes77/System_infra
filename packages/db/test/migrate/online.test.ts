import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Json, OnlineStep, OnlineStepContext } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { LockLostError } from '../../src/migrate.ts';
import { loadSteps, runOnline } from '../../src/online.ts';
import { createTestTenant, purgeTenant } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';
import { run as runExample, total } from '../fixtures/online/0001_example.ts';
import { cutHolder, scratch } from './support.ts';

let current: ReturnType<typeof scratch> | undefined;
let tenant: string | undefined;
afterEach(async () => {
  if (tenant) await purgeTenant(tenant);
  tenant = undefined;
  await current?.cleanup();
  current = undefined;
});

const options = (s: ReturnType<typeof scratch>, steps: OnlineStep[]) => ({
  target: 'test',
  schema: s.meta,
  steps,
  log: () => {},
});
const savedState = async (s: ReturnType<typeof scratch>, id: string) => {
  const rows = await s.sql.unsafe(
    `select status, state from ${s.meta}.online_steps where id = $1`,
    [id],
  );
  return rows[0];
};

describe('db:online', () => {
  it('resumes an interrupted step from its saved state', async () => {
    current = scratch();
    const s = current;
    const seen: (Json | null)[] = [];
    let crash = true;
    const step: OnlineStep = {
      id: '0001_counting',
      async run(ctx: OnlineStepContext) {
        seen.push(ctx.state);
        let n = (ctx.state as { n: number } | null)?.n ?? 0;
        while (n < 5) {
          n++;
          await ctx.saveState({ n });
          if (crash && n === 3) throw new Error('interrupted');
        }
      },
    };
    await expect(runOnline(options(s, [step]))).rejects.toThrow('interrupted');
    expect(await savedState(s, step.id)).toMatchObject({ status: 'running', state: { n: 3 } });

    crash = false;
    const result = await runOnline(options(s, [step]));
    expect(result.ran).toEqual([step.id]);
    expect(seen).toEqual([null, { n: 3 }]);
    expect(await savedState(s, step.id)).toMatchObject({ status: 'done', state: { n: 5 } });

    const third = await runOnline(options(s, [step]));
    expect(third).toEqual({ ran: [], skipped: [step.id] });
    expect(seen).toHaveLength(2);
  });

  it('saves any state as the value it is, a text too', async () => {
    const states: Json[] = [{ n: 1 }, [1, 'b'], 'abc', '12', '{"n":1}', 12, true];
    current = scratch();
    const s = current;
    const step: OnlineStep = {
      id: '0001_states',
      async run(ctx: OnlineStepContext) {
        for (const state of states) {
          await ctx.saveState(state);
          expect((await savedState(s, step.id))?.state).toEqual(state);
        }
        await ctx.saveState(null as unknown as Json);
      },
    };
    await runOnline(options(s, [step]));
    // Null is no state at all, not a JSON null.
    const [row] = await s.sql.unsafe(
      `select state is null as none from ${s.meta}.online_steps where id = $1`,
      [step.id],
    );
    expect(row?.none).toBe(true);
  });

  // The first run's connection is cut while its step works; a second run takes the step over.
  it.each([
    ['saveState', 'state'],
    ['forEachTenant', 'cursor'],
    ['the end of the step', 'done'],
  ] as const)(
    'a run that lost the lock stops at %s and writes nothing over the other run',
    async (_what, kind) => {
      current = scratch();
      const s = current;
      const id = '0001_long';
      const cursor = `online:${s.meta}:${id}`;
      const cursorNow = async () =>
        (
          await s.sql.unsafe('select cursor as c from platform.job_cursors where name = $1', [
            cursor,
          ])
        )[0]?.c;
      const gate = () => {
        let open = () => {};
        const opened = new Promise<void>((r) => {
          open = r;
        });
        return { open, opened };
      };
      const [inFirst, freeFirst, inSecond, freeSecond] = [gate(), gate(), gate(), gate()];
      const step = (
        name: string,
        entered: ReturnType<typeof gate>,
        free: ReturnType<typeof gate>,
      ): OnlineStep => ({
        id,
        async run(ctx) {
          const wait = async () => {
            entered.open();
            await free.opened;
          };
          if (kind === 'cursor') {
            let n = 0;
            await ctx.forEachTenant(
              async () => {
                if (n++ === 0) await wait();
              },
              { all: true },
            );
            return;
          }
          await ctx.saveState({ by: name, n: 1 });
          await wait();
          if (kind === 'state') await ctx.saveState({ by: name, n: 2 });
        },
      });
      if (kind === 'cursor') tenant = (await createTestTenant()).tenantId;
      const first = runOnline(options(s, [step('first', inFirst, freeFirst)])).then(
        () => 'ended',
        (e: unknown) => e,
      );
      await inFirst.opened;
      await cutHolder(s, `erp:online:${s.meta}`);
      const second = runOnline(options(s, [step('second', inSecond, freeSecond)]));
      await inSecond.opened;
      const held = [await savedState(s, id), await cursorNow()];
      freeFirst.open();
      expect(await first).toBeInstanceOf(LockLostError);
      expect([await savedState(s, id), await cursorNow()]).toEqual(held);
      freeSecond.open();
      expect((await second).ran).toEqual([id]);
      expect(await savedState(s, id)).toMatchObject({ status: 'done' });
    },
  );

  it('runs steps in order and stops at the first one that fails', async () => {
    current = scratch();
    const s = current;
    const order: string[] = [];
    const make = (id: string, fail = false): OnlineStep => ({
      id,
      async run() {
        order.push(id);
        if (fail) throw new Error(`${id} failed`);
      },
    });
    await expect(
      runOnline(options(s, [make('0001_a'), make('0002_b', true), make('0003_c')])),
    ).rejects.toThrow('0002_b failed');
    expect(order).toEqual(['0001_a', '0002_b']);
    await runOnline(options(s, [make('0001_a'), make('0002_b'), make('0003_c')]));
    expect(order).toEqual(['0001_a', '0002_b', '0002_b', '0003_c']);
  });

  it('continues the example step after an interruption and reaches the same result', async () => {
    current = scratch();
    const s = current;
    const expected = (total * (total - 1)) / 2;
    // The third save fails, as if the process died after two batches.
    let saves = 0;
    const crashing: OnlineStep = {
      id: '0001_example',
      run(ctx) {
        const original = ctx.saveState;
        ctx.saveState = async (state) => {
          if (++saves === 3) throw new Error('process died');
          await original(state);
        };
        return runExample(ctx);
      },
    };
    await expect(runOnline(options(s, [crashing]))).rejects.toThrow('process died');
    expect(await savedState(s, '0001_example')).toMatchObject({ state: { next: 200 } });
    const resumed: OnlineStep = { id: '0001_example', run: runExample };
    await runOnline(options(s, [resumed]));
    expect(await savedState(s, '0001_example')).toMatchObject({
      status: 'done',
      state: { next: total, sum: expected },
    });
  });

  it('loads the step files of packages/db/online in order', async () => {
    const steps = await loadSteps();
    expect(steps.length).toBeGreaterThanOrEqual(1);
    expect(steps.map((x) => x.id)).toEqual([...steps.map((x) => x.id)].sort());
    expect(steps[0]?.id).toBe('0002_search_index');
    expect(steps.map((x) => x.id)).not.toContain('0001_example');
  });

  it('loads one step alone, and none under a name no file has', async () => {
    const one = await loadSteps(undefined, '0002_search_index');
    expect(one.map((x) => x.id)).toEqual(['0002_search_index']);
    expect(await loadSteps(undefined, '0002_search')).toEqual([]);
  });

  it('loads the example from the fixture folder', async () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'online');
    expect((await loadSteps(dir)).map((x) => x.id)).toEqual(['0001_example']);
  });

  const other = (): OnlineStep => ({ id: '0005_other', async run() {} });
  const line = 'online: 1 recorded step(s) without a file, left as they are: 0001_example';

  it('leaves a finished recorded step without a file as it is and says so', async () => {
    current = scratch();
    const s = current;
    await runOnline(options(s, [{ id: '0001_example', run: runExample }]));
    const lines: string[] = [];
    const result = await runOnline({ ...options(s, [other()]), log: (l) => lines.push(l) });
    expect(result).toEqual({ ran: ['0005_other'], skipped: [] });
    expect(await savedState(s, '0001_example')).toMatchObject({
      status: 'done',
      state: { next: total },
    });
    expect(lines).toContain(line);
  });

  it('leaves a half-finished recorded step without a file as it is', async () => {
    current = scratch();
    const s = current;
    let saves = 0;
    const crashing: OnlineStep = {
      id: '0001_example',
      run(ctx) {
        const original = ctx.saveState;
        ctx.saveState = async (state) => {
          if (++saves === 3) throw new Error('process died');
          await original(state);
        };
        return runExample(ctx);
      },
    };
    await expect(runOnline(options(s, [crashing]))).rejects.toThrow('process died');
    const lines: string[] = [];
    await expect(
      runOnline({ ...options(s, [other()]), log: (l) => lines.push(l) }),
    ).resolves.toEqual({ ran: ['0005_other'], skipped: [] });
    expect(await savedState(s, '0001_example')).toMatchObject({
      status: 'running',
      state: { next: 200 },
    });
    expect(lines).toContain(line);
  });

  it('logs no such line when every recorded step is among the steps of the run', async () => {
    current = scratch();
    const s = current;
    const lines: string[] = [];
    const steps = [{ id: '0001_example', run: runExample }, other()];
    await runOnline({ ...options(s, steps), log: (l) => lines.push(l) });
    await runOnline({ ...options(s, steps), log: (l) => lines.push(l) });
    expect(lines.filter((l) => l.includes('without a file'))).toEqual([]);
  });
});

// The bookkeeping schema `meta` of a real run, in a platform database of this file's own: a move in
// a working state in the shared one would refuse other files' runs.
describe('db:online during a move of a tenant (docs/contracts/tenancy.md §8)', () => {
  const dbs = scratchDatabases('erp_ts6d_online_');
  const tenantId = newId();
  const moveId = newId();
  let db: ScratchDb;
  beforeAll(async () => {
    db = await dbs.createMigrated();
    db.psql(
      `insert into platform.plans (key, name) values ('moves', 'Moves');
       insert into platform.databases (id, region) select 'other', region
         from platform.databases where id = 'main';
       insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
         select '${tenantId}', 'Move', 'onlinemove', region, id, 'moves'
           from platform.databases where id = 'main';
       insert into platform.tenant_moves
           (id, tenant_id, from_database_id, to_database_id, window_at, reason)
         values ('${moveId}', '${tenantId}', 'main', 'other', now() + interval '2 days', 'a test')`,
    );
  }, SCRATCH_TIMEOUT_MS);

  const setState = (state: string) =>
    db.psql(`update platform.tenant_moves set state = '${state}' where id = '${moveId}'`);
  const recorded = () => db.psql(`select id from meta.online_steps where id like '9%' order by id`);
  const online = (steps: OnlineStep[]) => runOnline({ env: db.env, steps, log: () => {} });
  const step = (id: string, run: OnlineStep['run'] = async () => {}): OnlineStep => ({ id, run });

  it('refuses from copying to switching with one line that names the move, and records nothing', async () => {
    for (const state of ['copying', 'ready', 'read_only', 'verifying', 'switching']) {
      setState(state);
      let ran = false;
      const message = await online([
        step('9001_refused', async () => {
          ran = true;
        }),
      ]).then(
        () => 'accepted',
        (e: Error) => e.message,
      );
      expect(message, state).toBe(
        `refused before 9001_refused: 1 move(s) of a tenant in progress: ${moveId} (tenant ${tenantId}, ${state}); run this again when they have ended`,
      );
      expect(ran, state).toBe(false);
      expect(recorded(), state).toBe('');
    }
  });

  it('runs in every other state', async () => {
    const states = ['scheduled', 'switched', 'cleaning', 'done', 'aborted', 'failed'];
    for (const [i, state] of states.entries()) {
      setState(state);
      const id = `901${i}_allowed`;
      expect((await online([step(id)])).ran, state).toEqual([id]);
    }
  });

  it('looks before each step: a move that began during a step stops the next one', async () => {
    setState('scheduled');
    const steps = [
      step('9101_first', async () => {
        setState('copying');
      }),
      step('9102_second'),
    ];
    await expect(online(steps)).rejects.toThrow('refused before 9102_second');
    expect(recorded()).toContain('9101_first');
    expect(recorded()).not.toContain('9102_second');
    setState('done');
    expect(await online(steps)).toEqual({ ran: ['9102_second'], skipped: ['9101_first'] });
  });

  it('skips a step that is done without looking, and names the first step it would run', async () => {
    setState('scheduled');
    const done = step('9301_done', async () => {
      throw new Error('a done step ran again');
    });
    expect((await online([step('9301_done')])).ran).toEqual(['9301_done']);
    for (const state of ['copying', 'ready', 'read_only', 'verifying', 'switching']) {
      setState(state);
      // A release without a new step: nothing to run, so nothing to refuse.
      expect(await online([done]), state).toEqual({ ran: [], skipped: ['9301_done'] });
      const message = await online([done, step('9302_new')]).then(
        () => 'accepted',
        (e: Error) => e.message,
      );
      expect(message, state).toContain('refused before 9302_new: 1 move(s)');
      expect(recorded(), state).not.toContain('9302_new');
    }
  });

  it('does not look in a run with another bookkeeping schema, nor refuse an older platform database', async () => {
    setState('copying');
    const own = await runOnline({
      env: db.env,
      schema: 'meta_t_moves',
      steps: [step('9201_own')],
      log: () => {},
    });
    expect(own.ran).toEqual(['9201_own']);
    db.psql('alter table platform.tenant_moves rename to tenant_moves_later');
    try {
      expect((await online([step('9202_older')])).ran).toEqual(['9202_older']);
    } finally {
      db.psql('alter table platform.tenant_moves_later rename to tenant_moves');
    }
  });
});
