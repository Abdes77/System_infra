// What main's guards say to the staff side's background role (T12H, merge of main 5a021f0f7d): the yes of
// a website (4502, 4504, for either staff role since 4586) and the proof that a deletion closed a
// tenant (3002). In state A both staff roles hold the rights and each is asked, in state B erp_ops alone. What the guards say
// to the tenant's own role is in ../sites-yes.test.ts, what the proof does is in ../lifecycle/deletion-proof.test.ts.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { JsonObject } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { type ScratchInState, scratchInState } from '../../src/testing.ts';
import { insertSql } from '../contract/support.ts';
import { SCRATCH_TIMEOUT_MS } from '../dated/scratch.ts';
import { on } from './support.ts';

const SHA = 'a'.repeat(64);
type Role = 'CLIENT' | 'ADMIN' | 'OPS' | 'MIGRATOR';
type Step = [text: string, params: unknown[]];

describe.each([
  ['A', 'ADMIN'],
  ['A', 'OPS'],
  ['B', 'OPS'],
] as const)('a database in state %s, the staff side as %s', (state, staff) => {
  let db: ScratchInState;
  beforeAll(async () => {
    db = await scratchInState(state);
  }, SCRATCH_TIMEOUT_MS);
  afterAll(() => db?.drop());

  /** The steps in one transaction of `tenant` as `role`; `ok`, or the code and message of the refusal. */
  const as = (role: Role, tenant: string, ...steps: Step[]): Promise<string> =>
    on(String(db.env[`${role}_TENANT_DATABASE_URL`]), (sql) =>
      sql
        .begin(async (tx) => {
          await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenant]);
          for (const [text, params] of steps) await tx.unsafe(text, params as never[]);
        })
        .then(
          () => 'ok',
          (e: { code?: string; message?: string }) => `${e.code}:${e.message}`,
        ),
    );
  const add = (table: string, row: JsonObject): Step => {
    const { text, params } = insertSql(table, row);
    return [text, [...params]];
  };

  /** A website of a new tenant with one version, both by the tenant's own role. */
  async function site() {
    const tenant = newId();
    const ids = { tenant_id: tenant, site_id: newId(), version_id: newId() };
    const made = await as(
      'CLIENT',
      tenant,
      add('sites', { tenant_id: tenant, id: ids.site_id, name: 'Example Plumbing' }),
      add('site_versions', {
        ...{ tenant_id: tenant, id: ids.version_id, site_id: ids.site_id, number: 1 },
        ...{ origin: 'person', doc: { format: 1 }, sha256: SHA },
      }),
    );
    expect(made).toBe('ok');
    const decide = (decision: string, more: JsonObject = {}): Step =>
      add('site_approvals', { ...ids, id: newId(), decision, ...more });
    const yes = () => decide('yes', { purpose: 'go_live', sha256: SHA, user_id: newId() });
    const set = (columns: string): Step => [
      `update tenant.sites set ${columns} where id = $1::uuid`,
      [ids.site_id],
    ];
    return { tenant, decide, yes, set };
  }

  it('no yes of a person is written by it, and it alone clears a version', async () => {
    const { tenant, decide, yes } = await site();
    expect(await as(staff, tenant, yes())).toBe('42501:SITE_NO_YES');
    expect(await as('CLIENT', tenant, yes())).toBe('ok');
    expect(await as('CLIENT', tenant, decide('staff_cleared'))).toBe('42501:SITE_STAFF_ONLY');
    expect(await as(staff, tenant, decide('staff_cleared'))).toBe('ok');
  });

  it('it alone ends a stop or changes what it says', async () => {
    const { tenant, set } = await site();
    const stop = set(`status = 'stopped', stopped_code = 'fake_bank'`);
    const other = set(`stopped_code = 'fake_shop'`);
    const end = set(`status = 'paused', stopped_code = null`);
    expect(await as(staff, tenant, stop)).toBe('ok');
    for (const step of [other, end]) {
      expect(await as('CLIENT', tenant, step)).toBe('42501:SITE_STAFF_ONLY');
      expect(await as(staff, tenant, step)).toBe('ok');
    }
  });

  it('it removes rows only of a tenant that a deletion closed', async () => {
    const { tenant } = await site();
    const whole: Step = ['select tenant_fn.purge_tenant($1::uuid)', [tenant]];
    const batch: Step = [
      `select tenant_fn.purge_tenant_batch($1::uuid, 'site_versions', 10)`,
      [tenant],
    ];
    const close: Step = ['select tenant_fn.close_tenant_writes($1::uuid)', [tenant]];
    const state = (to: string): Step => [
      'select hosting.set_state($1::uuid, $2, null)',
      [tenant, to],
    ];
    const refused = 'P0001:not_closed_for_deletion';
    for (const step of [whole, batch]) expect(await as(staff, tenant, step)).toBe(refused);
    // Closed by somebody else, as a move does.
    expect(await as('MIGRATOR', tenant, state('read_only'))).toBe('ok');
    for (const step of [whole, batch, close]) expect(await as(staff, tenant, step)).toBe(refused);
    expect(await as(staff, tenant, state('active'))).toMatch(/^42501:/);
    expect(await as('MIGRATOR', tenant, state('active'))).toBe('ok');
    for (const step of [close, batch, whole]) expect(await as(staff, tenant, step)).toBe('ok');
  });
});
