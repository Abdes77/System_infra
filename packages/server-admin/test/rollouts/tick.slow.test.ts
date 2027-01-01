// T11ES01b (autobuild/steps/T11E-contract.md sections 5 and 9): two rollout ticks at once on one
// rollout plan each tenant once. Two ticks started together: one leases the rollout, the other
// skips it. A tick that takes over a lease past its time while the first tick is still planning:
// the first one's pages write nothing from then on, its release releases nothing, and every
// tenant has exactly one row, written by one of the two.
//
// A slow test (`*.slow.test.ts`): it runs only with ERP_SLOW_TESTS=1 (vitest.config.ts). One
// template and sixteen tenants of this file's own, made once; every tick passes `rolloutIds` and
// the file's own `cursorPrefix`, every rollout is restricted to the file's tenants. Everything
// written is deleted afterwards.
import type { DraftOp } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import {
  createRollout,
  type RolloutTickOptions,
  runRolloutTick,
} from '../../src/fleet/rollouts/index.ts';
import { addRolloutStaff } from './staff.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const PREFIX = `t11e_tks_${SUFFIX}`;
const NOW = new Date('2026-12-18T11:00:00.000Z');
const TENANTS = 16;
const staff = { userId: null, staffId: newId(), requestId: 't11e-tick-slow-test' };

const add = (id: string, kind: string, key: string, body: unknown) =>
  ({ op: 'add', object: { id, kind, key, body } }) as DraftOp;
const platform = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

let templateId = '';
const tenants: string[] = [];

beforeAll(async () => {
  await addRolloutStaff(staff.staffId);
  await withConn('admin', 'platform', async (conn: SqlRunner) => {
    templateId = (await createTemplate(conn, staff, { key: `t11e_tks_${SUFFIX}`, name: 'Ticks' }))
      .id;
    const type = newId();
    await saveTemplateDraft(conn, staff, templateId, [
      add(type, 'record_type', 'thing', {
        name: { en: 'Thing' },
        pluralName: { en: 'Things' },
        storage: 'json',
      }),
    ]);
    await publishTemplateVersion(conn, staff, templateId);
    await saveTemplateDraft(conn, staff, templateId, [
      add(newId(), 'field', 'code', {
        typeId: type,
        name: { en: 'Code' },
        type: 'text',
        order: 10,
      }),
    ]);
    await publishTemplateVersion(conn, staff, templateId);
  });
  for (let i = 0; i < TENANTS; i++) {
    const { tenantId } = await createTestTenant();
    tenants.push(tenantId);
    await commitVersion(getTenantDb(tenantId), staff, {
      source: 'provision',
      expectedVersion: null,
      pins: [{ templateId, version: 1 }],
      doc: { schemaVersion: 1, objects: [] },
    });
  }
}, 120_000);

afterAll(async () => {
  await platform(
    `delete from platform.rollout_targets
      where rollout_id in (select id from platform.rollouts where template_id = $1::uuid)`,
    [templateId],
  );
  await platform('delete from platform.rollouts where template_id = $1::uuid', [templateId]);
  await platform(`delete from platform.job_cursors where name like $1`, [`${PREFIX}%`]);
  for (const id of tenants) await purgeTenant(id);
}, 120_000);

const create = async () =>
  (await createRollout({ templateId, version: 2, selector: { tenantIds: tenants } }, staff)).id;
const cancel = (id: string) =>
  platform(`update platform.rollouts set state = 'cancelled' where id = $1::uuid`, [id]);
const tick = (id: string, opts: Partial<RolloutTickOptions> = {}) =>
  runRolloutTick({
    budgetMs: 60_000,
    now: NOW,
    cursorPrefix: PREFIX,
    rolloutIds: [id],
    ...opts,
  });
const rows = (id: string) =>
  platform<{ tenant_id: string; state: string; n: number }>(
    `select tenant_id::text as tenant_id, state, count(*) over (partition by tenant_id)::int as n
       from platform.rollout_targets where rollout_id = $1::uuid order by tenant_id`,
    [id],
  );
const rollout = async (id: string) =>
  (
    await platform<{ state: string; holder: string | null; lease_until: Date | null }>(
      `select state, cursor ->> 'holder' as holder, lease_until
         from platform.rollouts where id = $1::uuid`,
      [id],
    )
  )[0];

describe('two rollout ticks at once', () => {
  it('started together: one leases the rollout, the other skips it; each tenant is planned once', async () => {
    const id = await create();
    const [a, b] = await Promise.all([tick(id), tick(id)]);
    const leased = [a, b].filter((s) => s.rollouts[id] !== undefined);
    expect(leased).toHaveLength(1);
    expect(leased[0]?.rollouts[id]).toEqual({
      state: 'ready',
      planned: TENANTS,
      applied: 0,
      failed: 0,
    });
    expect([...a.errors, ...b.errors]).toEqual([]);
    const written = await rows(id);
    expect(written.map((r) => r.tenant_id)).toEqual([...tenants].sort());
    expect(written.every((r) => r.n === 1 && r.state === 'planned')).toBe(true);
    expect(await rollout(id)).toEqual({ state: 'ready', holder: null, lease_until: null });
    await cancel(id);
  }, 60_000);

  it('a tick that takes over a lease past its time while the first still plans: each tenant has one row', async () => {
    const id = await create();
    const first = tick(id);
    // Wait until the first tick holds the rollout, then start a tick whose `now` is past that lease.
    for (let i = 0; i < 2_000 && !(await rollout(id))?.holder; i++) {
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    const second = tick(id, { now: new Date(NOW.getTime() + 10 * 60_000) });
    const [a, b] = await Promise.all([first, second]);
    expect([...a.errors, ...b.errors]).toEqual([]);
    // The second tick took the rollout over (the first, whose lease it took, may have written a
    // page before that).
    expect(b.rollouts[id]).toBeDefined();
    // Every row was inserted by exactly one of the two ticks.
    const planned = (a.rollouts[id]?.planned ?? 0) + (b.rollouts[id]?.planned ?? 0);
    expect(planned).toBe(TENANTS);
    const written = await rows(id);
    expect(written.map((r) => r.tenant_id)).toEqual([...tenants].sort());
    expect(written.every((r) => r.n === 1 && r.state === 'planned')).toBe(true);
    // Planning ended once, and the lease was released by the tick that held it last.
    expect(await rollout(id)).toEqual({ state: 'ready', holder: null, lease_until: null });
    await cancel(id);
  }, 60_000);
});
