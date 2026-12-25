import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { Json, OnlineStep, OnlineStepContext } from '../../src/contract.ts';
import { loadSteps, runOnline } from '../../src/online.ts';
import { run as runExample, total } from '../fixtures/online/0001_example.ts';
import { scratch } from './support.ts';

let current: ReturnType<typeof scratch> | undefined;
afterEach(async () => {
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
