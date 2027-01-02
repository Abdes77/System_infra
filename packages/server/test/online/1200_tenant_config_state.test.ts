// The online step 1200_tenant_config_state (T12HS06): stopped half way and continued through the
// real runner (`runOnline`) on a private bookkeeping schema, every tenant's row says what the tenant
// itself has published, closed tenants and one without a configuration included; a second run writes
// nothing; a row reported since the read stays; and a tenant whose database the step cannot open is
// kept in its state and named in its last lines, while the others are written.
import { commitVersion, getPublished } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { reportEveryTenant } from '../../../../tools/config/config-state.ts';
import {
  configStateMoment,
  configStateOf,
  reportConfigStates,
} from '../../../db/src/config-state.ts';
import type { Json, OnlineStep, OnlineStepContext } from '../../../db/src/contract.ts';
import { loadSteps, runOnline } from '../../../db/src/online.ts';
import { platformApi } from '../../../db/src/platform-api.ts';
import { tenantDbFor } from '../../../db/src/tenant-db.ts';
import { withConn } from '../../../db/src/testing.ts';
import { scratch } from '../../../db/test/migrate/support.ts';
import { TEST_ACTOR, tenants } from './support.ts';

const STEP = '1200_tenant_config_state';
const TARGET = process.env.ERP_TEST_ENV === 'split' ? 'split' : 'test';
const PIN = { templateId: newId(), version: 1 };
const made = tenants();
let current: ReturnType<typeof scratch> | undefined;
const platform = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

beforeAll(async () => {
  await platform('insert into platform.templates (id, key, name) values ($1::uuid, $2, $2)', [
    PIN.templateId,
    `cs_${PIN.templateId.slice(-10)}`,
  ]);
  await platform(
    `insert into platform.template_versions (template_id, version, status, doc, published_at)
     values ($1::uuid, 1, 'published', '{"schemaVersion": 1, "objects": []}', now())`,
    [PIN.templateId],
  );
});
afterEach(async () => {
  await current?.cleanup();
  current = undefined;
});
afterAll(() => made.purge());

/** Publishes the versions `from` to `to` of the tenant; the first one alone has a pin. */
async function configure(tenantId: string, to: number, from = 1): Promise<void> {
  for (let v = from; v <= to; v++) {
    await commitVersion(tenantDbFor(tenantId, 'migrator'), TEST_ACTOR, {
      source: v === 1 ? 'provision' : 'upgrade',
      expectedVersion: v === 1 ? null : v - 1,
      pins: v === 1 ? [PIN] : [],
      doc: { schemaVersion: 1, objects: [] },
    });
  }
}

const rowsOf = async (ids: string[]) =>
  platform(
    `select tenant_id::text as id, published_version as version, pins, published_at as at,
            reported_at, reported_by as by, xmin::text as written
       from platform.tenant_config_state where tenant_id = any($1::uuid[]) order by tenant_id`,
    [ids],
  );

/** Each tenant's row, compared with what its own database says. */
async function expectRight(ids: string[]): Promise<void> {
  const rows = await rowsOf(ids);
  expect(rows.map((r) => r.id)).toEqual([...ids].sort());
  for (const row of rows) {
    const own = await getPublished(tenantDbFor(String(row.id), 'migrator'));
    expect(row).toMatchObject({
      version: own?.version ?? 0,
      pins: own?.pins ?? [],
      at: own ? new Date(own.createdAt) : null,
      by: 'erp_migrator',
    });
  }
}

/** A context of the runner for these tenants only; the state survives from one run to the next. */
function contextFor(ids: string[], kept: { state: Json | null }): OnlineStepContext {
  const ctx: OnlineStepContext = {
    state: kept.state,
    async saveState(state) {
      kept.state = state;
      ctx.state = state;
    },
    platform: platformApi('migrator'),
    env: process.env,
    async forEachTenant(fn) {
      for (const id of [...ids].sort()) await fn(tenantDbFor(id, 'migrator'), id);
    },
  };
  return ctx;
}

describe(`online step ${STEP}`, () => {
  it('stopped half way and continued, every row says what the tenant has published; a second run writes nothing', async () => {
    const ids = await made.create(5);
    const [a, b, c, d, bare] = ids as [string, string, string, string, string];
    await configure(a, 1);
    await configure(b, 3);
    await configure(c, 2);
    await configure(d, 1);
    // Closed tenants are of every tenant too.
    await platform(`update platform.tenants set status = 'closed' where id = $1::uuid`, [d]);
    // A wrong report of a client from before.
    await platformApi('client').tenant_config_report(b, 99, [], null);

    current = scratch(TARGET);
    const { sql, meta } = current;
    const real = (await loadSteps(undefined, STEP))[0] as OnlineStep;
    expect(real.id).toBe(STEP);
    const ours = new Set(ids);
    let visited: string[] = [];
    let stopAt: string | null = c;
    // The real step and the real runner; the walk acts on this file's tenants only.
    const wrapped: OnlineStep = {
      id: STEP,
      run: (ctx) =>
        real.run({
          ...ctx,
          forEachTenant: (fn, walk) =>
            ctx.forEachTenant(async (db, id) => {
              if (!ours.has(id)) return;
              if (id === stopAt) throw new Error('stopped half way');
              visited.push(id);
              await fn(db, id);
            }, walk),
        }),
    };
    const options = { target: TARGET, schema: meta, steps: [wrapped], log: () => {} };
    const status = async () =>
      (await sql.unsafe(`select status from ${meta}.online_steps where id = $1`, [STEP]))[0]
        ?.status;

    await expect(runOnline(options)).rejects.toThrow('stopped half way');
    expect(await status()).toBe('running');
    expect(visited).toEqual([a, b]);
    expect((await rowsOf(ids)).map((r) => r.id)).toEqual([a, b]);
    const firstHalf = await rowsOf([a, b]);

    stopAt = null;
    visited = [];
    expect((await runOnline(options)).ran).toEqual([STEP]);
    expect(await status()).toBe('done');
    expect(visited).toEqual([c, d, bare]);
    await expectRight(ids);
    expect(await rowsOf([a, b])).toEqual(firstHalf);

    // Done: the next `pnpm db:online` skips it. Made to run anew it writes no row either.
    const before = await rowsOf(ids);
    expect(await runOnline(options)).toEqual({ ran: [], skipped: [STEP] });
    await sql.unsafe(`update ${meta}.online_steps set status = 'running' where id = $1`, [STEP]);
    visited = [];
    expect((await runOnline(options)).ran).toEqual([STEP]);
    expect(visited).toEqual(ids);
    expect(await rowsOf(ids)).toEqual(before);
  }, 180_000);

  it('leaves a row alone that was reported since the tenant was read', async () => {
    const [id] = (await made.create(1)) as [string];
    await configure(id, 1);
    // What the step does with one tenant, with a publish and its report between the two halves.
    await withConn('migrator', 'platform', async (conn) => {
      const before = await configStateMoment(conn);
      const read = configStateOf(id, await getPublished(tenantDbFor(id, 'migrator')));
      await configure(id, 2, 2);
      await platformApi('client').tenant_config_report(id, 2, [], null);
      expect(await reportConfigStates(conn, [read], before)).toBe(0);
    });
    expect(await rowsOf([id])).toMatchObject([{ version: 2, by: 'erp_client' }]);
    // The next read finds the newer version, and its time, which that report did not tell.
    expect(await reportEveryTenant(contextFor([id], { state: null }), () => {})).toEqual({
      read: 1,
      written: 1,
      failed: [],
    });
    await expectRight([id]);
  }, 60_000);

  it('names a tenant in a database it cannot open, writes the others, and reads it first when it runs on', async () => {
    const ids = await made.create(3);
    const lost = ids[1] as string;
    for (const id of ids) await configure(id, 1);
    const database = `cs_${newId().slice(-10)}`;
    const [home] = await platform(
      'select database_id as id from platform.tenants where id = $1::uuid',
      [lost],
    );
    const moveTo = (id: unknown) =>
      platform('update platform.tenants set database_id = $2 where id = $1::uuid', [lost, id]);
    await platform(
      `insert into platform.databases (id, region, note)
       select $1, region, 'config state step' from platform.databases where id = 'main'`,
      [database],
    );
    const kept = { state: null as Json | null };
    // The step as `pnpm db:online` loads it: a copy of `packages/db` that has not opened the
    // tenant yet, as a run of its own.
    const run = async () => {
      const lines: string[] = [];
      const step = (await loadSteps(undefined, STEP))[0] as OnlineStep;
      const log = console.log;
      console.log = (line: string) => void lines.push(line);
      try {
        await step.run(contextFor(ids, kept));
      } finally {
        console.log = log;
      }
      return lines;
    };
    const others = ids.filter((id) => id !== lost);
    const reason = `no tenant database "${database}" is configured`;
    try {
      await moveTo(database);
      expect(await run()).toEqual([
        'config state: 2 tenant(s) read, 2 row(s) written, 1 tenant(s) not read',
        `config state: NOT READ ${lost}: ${reason}`,
        'config state: the health refresh reports each of them that is active and reached there',
      ]);
      expect(kept.state).toEqual({ failed: [{ tenantId: lost, reason }] });
      await expectRight(others);
      expect(await rowsOf([lost])).toEqual([]);
    } finally {
      await moveTo(home?.id);
      await platform('delete from platform.databases where id = $1', [database]);
    }

    // Reachable again, in a run that continues: read first, once, and no longer in the state.
    expect(await run()).toEqual([
      'config state: 3 tenant(s) read, 1 row(s) written, 0 tenant(s) not read',
    ]);
    expect(kept.state).toEqual({ failed: [] });
    await expectRight(ids);
  }, 60_000);

  it('drops a tenant from its state that is deleted since', async () => {
    const kept = { state: { failed: [{ tenantId: newId(), reason: 'earlier' }] } as Json };
    const summary = await reportEveryTenant(contextFor([], kept), () => {});
    expect(summary).toEqual({ read: 0, written: 0, failed: [] });
    expect(kept.state).toEqual({ failed: [] });
  });
});
