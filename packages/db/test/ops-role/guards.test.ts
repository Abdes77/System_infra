// What main's guards say to the staff side's background role (T12H, merges of main 5a021f0f7d and
// 9751f78ce8): the yes of a website and who puts one online (4502, 4504, 4509, for either staff role since
// 4586 and 4589) and the proof that a deletion closed a tenant (3002). In state A both staff roles hold the
// rights and each is asked, in state B erp_ops alone. Each in a new database and in one that had this
// track's files before 4509 came. What the guards say to the tenant's own role is in ../sites-yes.test.ts,
// what the proof does is in ../lifecycle/deletion-proof.test.ts.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { JsonObject } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { flipToOps, giveBack } from '../../src/ops-reach.ts';
import { scratchInState } from '../../src/testing.ts';
import { insertSql } from '../contract/support.ts';
import { SCRATCH_TIMEOUT_MS, scratchDatabases } from '../dated/scratch.ts';
import { type Env, on, someTenantFiles, tenantUrl } from './support.ts';

const SHA = 'a'.repeat(64);
type Role = 'CLIENT' | 'ADMIN' | 'OPS' | 'MIGRATOR';
type Step = [text: string, params: unknown[]];

const scratch = scratchDatabases('erp_t12h_guards_');
const some = someTenantFiles();

/** What came with main 9751f78ce8, behind 4586 in a database that was migrated before. */
const CAME = /^(?:3818|4509|452[0-5])_/;
/** A database that had this track's files before those; `then` changes its state before they arrive. */
async function migratedBefore(then?: (env: Env) => Promise<void>): Promise<Env> {
  const db = await scratch.create();
  await some(db.env, (name) => name < '4588' && !CAME.test(name));
  await then?.(db.env);
  const { applied } = await some(db.env, () => true);
  expect(applied).toContain('4509_sites_guard.sql');
  return db.env;
}
const flipped = (env: Env) => on(tenantUrl(env), (sql) => flipToOps(sql, 'main')).then(() => {});

const drops: (() => Promise<void>)[] = [];
const fresh = (state: 'A' | 'B') => async (): Promise<Env> => {
  const db = await scratchInState(state);
  drops.push(() => db.drop());
  return db.env;
};
afterAll(async () => {
  for (const drop of drops) await drop();
});

describe.each([
  { what: 'a new database in state A', make: fresh('A'), staffRoles: ['ADMIN', 'OPS'] },
  { what: 'a new database in state B', make: fresh('B'), staffRoles: ['OPS'] },
  {
    what: 'a database migrated before, in state A',
    make: () => migratedBefore(),
    staffRoles: ['ADMIN', 'OPS'],
  },
  {
    what: 'a database migrated before, in state B',
    make: () => migratedBefore(flipped),
    staffRoles: ['OPS'],
  },
  {
    what: 'a database migrated before in state B and given back',
    make: async () => {
      const env = await migratedBefore(flipped);
      await on(tenantUrl(env), (sql) => giveBack(sql, 'main'));
      return env;
    },
    staffRoles: ['ADMIN', 'OPS'],
  },
] as const)('$what', ({ make, staffRoles }) => {
  let env: Env;
  beforeAll(async () => {
    env = await make();
  }, SCRATCH_TIMEOUT_MS);

  /** The steps in one transaction of `tenant` as `role`; `ok`, or the code and message of the refusal. */
  const as = (role: Role, tenant: string, ...steps: Step[]): Promise<string> =>
    on(String(env[`${role}_TENANT_DATABASE_URL`]), (sql) =>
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
    const yes = (more: JsonObject = {}) =>
      decide('yes', { purpose: 'go_live', sha256: SHA, user_id: newId(), ...more });
    const set = (columns: string): Step => [
      `update tenant.sites set ${columns} where id = $1::uuid`,
      [ids.site_id],
    ];
    return { tenant, ids, decide, yes, set };
  }

  it.each(staffRoles)(
    '%s: no yes of a person is written by it, and it alone clears a version',
    async (staff) => {
      const { tenant, decide, yes } = await site();
      expect(await as(staff, tenant, yes())).toBe('42501:SITE_NO_YES');
      expect(await as('CLIENT', tenant, yes())).toBe('ok');
      expect(await as('CLIENT', tenant, decide('staff_cleared'))).toBe('42501:SITE_STAFF_ONLY');
      expect(await as(staff, tenant, decide('staff_cleared'))).toBe('ok');
    },
  );

  it.each(staffRoles)('%s: it alone ends a stop or changes what it says', async (staff) => {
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

  it.each(staffRoles)(
    '%s: it puts nothing online and keeps nothing for "back"; a person of the company does',
    async (staff) => {
      const { tenant, yes, set } = await site();
      const [live, test] = [newId(), newId()];
      expect(
        await as('CLIENT', tenant, yes({ id: live }), yes({ id: test, purpose: 'test' })),
      ).toBe('ok');
      const PERSON = '42501:SITE_PERSON_ONLY';
      const online = `status = 'live', live_approval_id = '${live}'`;
      for (const columns of [
        online,
        `live_approval_id = '${live}'`,
        `previous_approval_id = '${live}'`,
      ]) {
        expect([columns, await as(staff, tenant, set(columns))]).toEqual([columns, PERSON]);
      }
      // A yes for a test puts nothing online, whoever asks.
      const byTest = set(`status = 'live', live_approval_id = '${test}'`);
      for (const role of ['CLIENT', staff] as const) {
        expect(await as(role, tenant, byTest)).toBe('42501:SITE_NO_YES');
      }
      expect(await as('CLIENT', tenant, set(online))).toBe('ok');
      expect(await as(staff, tenant, set(`live_approval_id = null`))).toBe('42501:SITE_ROW_FIXED');
      expect(await as(staff, tenant, set(`status = 'paused'`))).toBe('ok');
      expect(await as(staff, tenant, set(`status = 'live'`))).toBe(PERSON);
      // It stops the site, and ends the stop in the pause alone.
      expect(await as(staff, tenant, set(`status = 'stopped', stopped_code = 'fake_bank'`))).toBe(
        'ok',
      );
      for (const to of ['live', 'new']) {
        const end = set(`status = '${to}', stopped_code = null`);
        expect([to, await as(staff, tenant, end)]).toEqual([to, PERSON]);
      }
      expect(await as(staff, tenant, set(`status = 'paused', stopped_code = null`))).toBe('ok');
      expect(await as('CLIENT', tenant, set(`status = 'live'`))).toBe('ok');
    },
  );

  it.each(staffRoles)(
    '%s: it changes no answer and no page view of a visitor, and deletes no young answer',
    async (staff) => {
      const { tenant, ids } = await site();
      const answer = { tenant_id: tenant, id: newId(), site_id: ids.site_id, basis: 'no' };
      const view = { tenant_id: tenant, id: newId(), site_id: ids.site_id, visitor_id: newId() };
      const made = await as(
        'CLIENT',
        tenant,
        add('site_consents', {
          ...{ ...answer, statistics: false, marketing: false, wording: 1, language: 'en' },
        }),
        add('site_beacons', { ...view, version_id: ids.version_id, page_key: 'home', events: [] }),
      );
      expect(made).toBe('ok');
      const FIXED = '42501:SITE_ROW_FIXED';
      const change: Step = ['update tenant.site_consents set statistics = true', []];
      for (const step of [
        change,
        ['delete from tenant.site_consents', []] satisfies Step,
        [`update tenant.site_beacons set page_key = 'other'`, []] satisfies Step,
      ]) {
        expect([step[0], await as(staff, tenant, step)]).toEqual([step[0], FIXED]);
      }
      expect(await as(staff, tenant, ['delete from tenant.site_beacons', []])).toBe('ok');
    },
  );

  it.each(staffRoles)(
    '%s: it removes rows only of a tenant that a deletion closed',
    async (staff) => {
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
    },
  );
});
