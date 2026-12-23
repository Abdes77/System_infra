// The online step 1415_money_default_entity (docs/design/part-14.md D5 and 3.3): every tenant
// ends with exactly one default legal entity, a second run writes nothing, a failing tenant is
// recorded and retried by the next run, and a run stopped between two tenants resumes after the
// last finished one through the real runner (`runOnline`) on a private bookkeeping schema.
import { ensureDefaultEntity } from '@erp/records/entities';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import {
  type EnsureFn,
  ensureDefaultEntities,
  STEP_ACTOR,
} from '../../../../tools/money/default-entities.ts';
import type { Json, OnlineStep, OnlineStepContext } from '../../../db/src/contract.ts';
import { loadSteps, runOnline } from '../../../db/src/online.ts';
import { platformApi } from '../../../db/src/platform-api.ts';
import { tenantDbFor } from '../../../db/src/tenant-db.ts';
import { withConn } from '../../../db/src/testing.ts';
import { scratch } from '../../../db/test/migrate/support.ts';
import { entitiesOf, entityAuditOf, insertPlainMain, TEST_ACTOR, tenants } from './support.ts';

const STEP = '1415_money_default_entity';
/** The databases of this run: the runner, its bookkeeping and the tenants A and B share them. */
const TARGET = process.env.ERP_TEST_ENV === 'split' ? 'split' : 'test';
const made = tenants();
afterAll(() => made.purge());

/** The step as `pnpm db:online` loads it (its own copy of `packages/db`). */
async function realStep(): Promise<OnlineStep> {
  const step = (await loadSteps()).find((s) => s.id === STEP);
  if (!step) throw new Error(`${STEP} is not among the online steps`);
  return step;
}

/** A runner's context for these tenants only; the state survives from one run to the next. */
function contextFor(ids: string[], kept: { state: Json | null }) {
  const visited: string[] = [];
  const ctx: OnlineStepContext = {
    state: kept.state,
    async saveState(state) {
      kept.state = state;
      ctx.state = state;
    },
    platform: platformApi('migrator'),
    env: process.env,
    async forEachTenant(fn) {
      for (const id of [...ids].sort()) {
        visited.push(id);
        await fn(tenantDbFor(id, 'migrator'), id);
      }
    },
  };
  return { ctx, visited };
}

/** Rows and audit rows of the tenants, to prove a run wrote nothing. */
async function snapshot(ids: string[]) {
  const out: Record<string, unknown> = {};
  for (const id of ids) out[id] = { rows: await entitiesOf(id), audit: await entityAuditOf(id) };
  return out;
}

const quiet = () => {};

describe('online step 1415_money_default_entity', () => {
  it('leaves every tenant with exactly one default entity; a second run writes nothing', async () => {
    const [bare, plain, ready] = (await made.create(3)) as [string, string, string];
    const plainId = await insertPlainMain(plain);
    const readyEntity = await ensureDefaultEntity(tenantDbFor(ready, 'migrator'), TEST_ACTOR, {
      name: 'Ready',
      code: 'HQ',
      baseCurrency: 'SEK',
    });
    const readyBefore = await snapshot([ready]);

    const step = await realStep();
    const kept = { state: null as Json | null };
    const log = console.log;
    console.log = quiet;
    try {
      await step.run(contextFor([bare, plain, ready], kept).ctx);
    } finally {
      console.log = log;
    }

    const bareRows = await entitiesOf(bare);
    expect(bareRows).toEqual([
      expect.objectContaining({
        tenant_id: bare,
        code: 'MAIN',
        name: '',
        base_currency: 'USD',
        is_default: true,
      }),
    ]);
    expect(await entityAuditOf(bare)).toEqual([
      {
        tenant_id: bare,
        action: 'money.entity.create',
        object_id: bareRows[0]?.id,
        request_id: STEP_ACTOR.requestId,
      },
    ]);
    // The non-default MAIN row is made default, keeping its name and currency.
    expect(await entitiesOf(plain)).toEqual([
      expect.objectContaining({
        id: plainId,
        code: 'MAIN',
        name: 'Old main',
        base_currency: 'EUR',
        is_default: true,
        version: 2,
      }),
    ]);
    expect((await entityAuditOf(plain)).map((a) => a.action)).toEqual(['money.entity.default']);
    // A tenant that has its default entity is left alone.
    expect(await snapshot([ready])).toEqual(readyBefore);
    expect((await entitiesOf(ready)).map((e) => e.id)).toEqual([readyEntity.id]);
    for (const id of [bare, plain, ready]) {
      expect((await entitiesOf(id)).filter((e) => e.is_default)).toHaveLength(1);
    }
    expect(kept.state).toBeNull();

    // A second run writes no row and no audit row.
    const before = await snapshot([bare, plain, ready]);
    console.log = quiet;
    try {
      await step.run(contextFor([bare, plain, ready], kept).ctx);
    } finally {
      console.log = log;
    }
    expect(await snapshot([bare, plain, ready])).toEqual(before);
  }, 60_000);

  it('records a failing tenant in `failed`, does the others, and the next run retries it first', async () => {
    const ids = await made.create(3);
    const victim = ids[1] as string;
    const calls: string[] = [];
    let fail = true;
    const ensure: EnsureFn = async (db, actor, init) => {
      calls.push(db.tenantId);
      if (db.tenantId === victim && fail) {
        fail = false;
        throw new Error('injected failure\nwith a stack');
      }
      return ensureDefaultEntity(db, actor, init);
    };
    const lines: string[] = [];
    const kept = { state: null as Json | null };

    const first = await ensureDefaultEntities(contextFor(ids, kept).ctx, {
      ensure,
      log: (l) => lines.push(l),
    });
    expect(first.failed).toEqual([{ tenantId: victim, reason: 'injected failure' }]);
    expect(kept.state).toEqual({ failed: [{ tenantId: victim, reason: 'injected failure' }] });
    expect(calls).toEqual(ids);
    expect(await entitiesOf(victim)).toEqual([]);
    for (const id of ids.filter((x) => x !== victim)) {
      expect((await entitiesOf(id)).filter((e) => e.is_default)).toHaveLength(1);
    }
    expect(lines.at(-2)).toBe(`default entity: FAILED ${victim}: injected failure`);
    expect(lines.at(-1)).toContain('tsx tools/money/default-entities.ts --tenant <id>');

    // The next run retries the failed tenant before its pass, and clears it.
    calls.length = 0;
    lines.length = 0;
    const second = contextFor(ids, kept);
    const summary = await ensureDefaultEntities(second.ctx, { ensure, log: (l) => lines.push(l) });
    expect(calls[0]).toBe(victim);
    expect(calls.filter((c) => c === victim)).toHaveLength(1);
    expect(summary).toEqual({ ensured: 3, retried: 1, failed: [] });
    expect(kept.state).toEqual({ failed: [] });
    expect(lines).toHaveLength(1);
    for (const id of ids) {
      expect((await entitiesOf(id)).filter((e) => e.is_default)).toHaveLength(1);
      expect(await entityAuditOf(id)).toHaveLength(1);
    }
  }, 60_000);

  it('drops a failed tenant closed since from `failed` without writing to it', async () => {
    const [closed] = (await made.create(1)) as [string];
    const kept = { state: { failed: [{ tenantId: closed, reason: 'earlier failure' }] } as Json };
    await withConn('migrator', 'platform', (c) =>
      c.query("update platform.tenants set status = 'closed' where id = $1", [closed]),
    );
    const calls: string[] = [];
    const ensure: EnsureFn = async (db, actor, init) => {
      calls.push(db.tenantId);
      return ensureDefaultEntity(db, actor, init);
    };
    const lines: string[] = [];
    // The pass visits only active tenants, so it never reaches the closed one.
    const summary = await ensureDefaultEntities(contextFor([], kept).ctx, {
      ensure,
      log: (l) => lines.push(l),
    });
    expect(calls).toEqual([]);
    expect(summary).toEqual({ ensured: 0, retried: 0, failed: [] });
    expect(kept.state).toEqual({ failed: [] });
    expect(lines[0]).toBe(`default entity: ${closed} is no longer active, left alone`);
    expect(await entitiesOf(closed)).toEqual([]);
    expect(await entityAuditOf(closed)).toEqual([]);
  }, 60_000);

  describe('through runOnline', () => {
    let current: ReturnType<typeof scratch> | undefined;
    afterEach(async () => {
      await current?.cleanup();
      current = undefined;
    });

    it('a run stopped on B resumes after A, finishes B and writes nothing twice', async () => {
      current = scratch(TARGET);
      const s = current;
      const [a, b] = (await made.create(2)) as [string, string];
      const ours = new Set([a, b]);
      const real = await realStep();
      let crash = true;
      let visited: string[] = [];
      // The real step and the real runner, but the pass acts only on A and B and the first run
      // stops on B before the step's callback is called (as a crash would).
      const wrapped: OnlineStep = {
        id: real.id,
        run: (ctx) =>
          real.run({
            ...ctx,
            forEachTenant: (fn) =>
              ctx.forEachTenant(async (db, id) => {
                if (!ours.has(id)) return;
                if (id === b && crash) {
                  crash = false;
                  throw new Error('stopped on B');
                }
                visited.push(id);
                await fn(db, id);
              }),
          }),
      };
      const options = { target: TARGET, schema: s.meta, steps: [wrapped], log: quiet };
      const status = async () =>
        (
          await s.sql.unsafe(`select status, state from ${s.meta}.online_steps where id = $1`, [
            STEP,
          ])
        )[0];

      const log = console.log;
      console.log = quiet;
      try {
        await expect(runOnline(options)).rejects.toThrow('stopped on B');
        expect(await status()).toMatchObject({ status: 'running' });
        expect(visited).toEqual([a]);
        const aAfterFirst = { rows: await entitiesOf(a), audit: await entityAuditOf(a) };
        expect(aAfterFirst.rows).toHaveLength(1);
        expect(aAfterFirst.audit).toHaveLength(1);
        expect(await entitiesOf(b)).toEqual([]);

        visited = [];
        const result = await runOnline(options);
        expect(result.ran).toEqual([STEP]);
        expect(visited).toEqual([b]);
        expect(await status()).toMatchObject({ status: 'done' });
        expect({ rows: await entitiesOf(a), audit: await entityAuditOf(a) }).toEqual(aAfterFirst);
        expect((await entitiesOf(b)).filter((e) => e.is_default)).toHaveLength(1);
        expect(await entityAuditOf(b)).toHaveLength(1);

        // Done: a third run skips the step.
        expect(await runOnline(options)).toEqual({ ran: [], skipped: [STEP] });
        expect(await entityAuditOf(a)).toHaveLength(1);
        expect(await entityAuditOf(b)).toHaveLength(1);
      } finally {
        console.log = log;
      }
    }, 180_000);
  });
});
