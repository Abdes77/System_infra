// The chart of accounts of a country pack (step T18LS07b; docs/design/part-18.md D11, 4.2, L1, L3;
// autobuild/SPEC.md Q18.25): installed when the pack is applied (`chart-applier.ts`) and on request
// (`installChart`), on tenants with the real CRM template and the real applier list. What a person
// made or chose stays, a removed account comes back, installs at once make one chart, and the
// caller, the audit row, the history and the change feed are right.
//
// `commitChange` is wrapped for two things: an account the store creates for a person gets the pack
// `se` (no caller sends `pack_id`; T18LS08b fills it in a save), and a test can hold one change open
// before it commits.
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { commitVersion, loadAccess, resetLoaderCaches } from '@erp/config/server';
import { type CountryPack, PACKS } from '@erp/country-packs';
import {
  type Change,
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TenantWriteTx,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { ACCOUNT_ROLES } from '@erp/ledger';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import {
  type AccessPolicy,
  createRecordStore,
  GET_MANY_IDS_MAX,
  LIST_LIMIT_MAX,
  type SchemaView,
  type TypePolicy,
} from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readTemplate, seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { inTenant } from '../../../db/test/contract/support.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { accountsByIds, installChart } from '../../src/ledger/accounts.ts';
import {
  type LedgerCallContext,
  LedgerNotInstalled,
  requireLedgerTypes,
} from '../../src/ledger/context.ts';
import { ledgerSettings, setLedgerSettings } from '../../src/ledger/settings.ts';
import { createEntity, MoneyEntityNotFound } from '../../src/money/entities.ts';
import {
  applyPack,
  packAppliers,
  packRegistry,
  packStatus,
  requirePack,
  usePackAppliersForTests,
  usePackRegistryForTests,
} from '../../src/packs/index.ts';
import { testApp } from '../../src/testing.ts';
import { useXa } from '../packs/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const wrap = vi.hoisted(() => ({
  /** Holds the next change of this action open, applied and not committed. */
  hold: null as { action: string; until: (pid: number) => Promise<void> } | null,
  /** Runs once, before the next change of this action reads the ledger settings. */
  between: null as { action: string; run: () => Promise<void> } | null,
}));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const ACCOUNT = 'insert into tenant."rt_ledger_account" as r (';
  const withPack = (tx: TenantWriteTx): TenantWriteTx => ({
    tenantId: tx.tenantId,
    storage: tx.storage,
    query: ((text: string, params?: unknown[]) =>
      tx.query(
        text.startsWith(ACCOUNT)
          ? text.replace(ACCOUNT, `${ACCOUNT}pack_id, `).replace(') values (', ") values ('se', ")
          : text,
        params as never,
      )) as TenantWriteTx['query'],
  });
  /** An install reads the settings after the accounts of the pack and before the mapped ones. */
  const withBetween = (tx: TenantWriteTx, action: string): TenantWriteTx => ({
    tenantId: tx.tenantId,
    storage: tx.storage,
    query: (async (text: string, params?: unknown[]) => {
      const { between } = wrap;
      if (between?.action === action && text.includes('from tenant.ledger_settings')) {
        wrap.between = null;
        await between.run();
      }
      return tx.query(text, params as never);
    }) as TenantWriteTx['query'],
  });
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>) =>
      real.commitChange(db, {
        ...change,
        apply: async (tx: TenantWriteTx) => {
          const result = await change.apply(
            change.action === 'record.create' ? withPack(tx) : withBetween(tx, change.action),
          );
          const { hold } = wrap;
          if (hold?.action === change.action) {
            wrap.hold = null;
            const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
            await hold.until(Number(me?.pid));
          }
          return result;
        },
      }),
  };
});

// ---------- the tenants ----------

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string };
const seedActor = { userId: null, staffId: null, requestId: 'test.ledger-accounts.seed' };
const actor = { userId: newId(), staffId: null, requestId: 'test.ledger-accounts' };
const ALLOW = { allow: true };
const everything: TypePolicy = {
  ...{ read: ALLOW, create: ALLOW, update: ALLOW, delete: ALLOW, hidden: [], readonly: [] },
};
const tenants: TestTenant[] = [];
let version = 0;

beforeAll(async () => {
  const seeded = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, seedActor, join(templatesDir, 'crm')),
  );
  version = seeded.version;
}, 60_000);
afterEach(() => {
  usePackRegistryForTests(null);
  usePackAppliersForTests(null);
  wrap.hold = null;
  wrap.between = null;
});
afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

/** Publishes the CRM template with its ledger types in the tenant; answers the schema. */
async function publish(db: TenantDb): Promise<SchemaView> {
  await commitVersion(db, seedActor, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId: crm.id, version }],
    doc: { schemaVersion: 1, objects: [] },
  });
  return publishedSchema(db.tenantId);
}

function contextOf(db: TenantDb, schema: SchemaView, policy: AccessPolicy): LedgerCallContext {
  return {
    ...{ db, actor, schema, policy },
    tenant: { id: db.tenantId, name: 'Workspace Co' },
    limits: { 'money.entities': 50 },
    store: createRecordStore({ db, schema, policy, actor }),
  };
}

/** A new tenant; `published: false` leaves it without a configuration. */
async function fresh(published = true) {
  const t = await createTestTenant();
  tenants.push(t);
  const db = getTenantDb(t.tenantId);
  const schema = published ? await publish(db) : { types: [] };
  return { t, db, ctx: contextOf(db, schema, { types: {}, all: everything }) };
}
type Fixture = Awaited<ReturnType<typeof fresh>>;

let codes = 0;
async function entity(ctx: LedgerCallContext, country: string | null): Promise<string> {
  codes += 1;
  const input = { code: `A${codes}`, name: `Entity ${codes}`, baseCurrency: 'EUR', country };
  return (await createEntity(ctx, input)).id;
}
/** A new entity of `country` with its pack applied. */
async function applied(ctx: LedgerCallContext, country = 'SE'): Promise<string> {
  const legalEntityId = await entity(ctx, country);
  await applyPack(ctx, { legalEntityId });
  return legalEntityId;
}
const install = (ctx: LedgerCallContext, legalEntityId: string, commandId: string = newId()) =>
  installChart(ctx, { legalEntityId, commandId });

const sql = <T>(f: { t: TestTenant }, text: string, params: unknown[] = []) =>
  inTenant('admin', f.t.target, f.t.tenantId, (c) => c.query(text, params)) as Promise<T[]>;

interface Account {
  id: string;
  number: string;
  name: string;
  kind: string;
  report_line: string;
  sru_code: string;
  tax_code: string | null;
  active: boolean;
  pack_id: string;
}
/** The live accounts of the tenant, by pack and number. */
const accountsOf = (f: { t: TestTenant }) =>
  sql<Account>(
    f,
    `select id::text, number, name, kind, report_line, sru_code, tax_code, active, pack_id
       from tenant.rt_ledger_account where deleted_at is null order by pack_id, number collate "C"`,
  );
const idOf = async (f: Fixture, number: string): Promise<string> => {
  const found = (await accountsOf(f)).filter((a) => a.number === number);
  expect(found, number).toHaveLength(1);
  return (found[0] as Account).id;
};

/** Everything an install may write in the tenant. */
const trace = async (f: { t: TestTenant }) =>
  (
    await sql<Record<string, unknown>>(
      f,
      `select (select json_agg(a order by a.id) from tenant.rt_ledger_account a) as accounts,
              (select json_agg(s) from tenant.ledger_settings s) as settings,
              (select json_agg(p) from tenant.country_pack_entities p) as packs,
              (select count(*) from tenant.record_versions)::int as history,
              (select count(*) from tenant.command_log)::int as commands,
              (select count(*) from tenant.change_log)::int as feed,
              ((select count(*) from tenant.audit_log)
                + (select count(*) from tenant.audit_log_v2))::int as audit,
              ((select count(*) from tenant.outbox)
                + (select count(*) from tenant.outbox_v2))::int as outbox`,
    )
  )[0];

function chartOf(id: string): NonNullable<CountryPack['chart']> {
  const pack = packRegistry().resolvePack(id) as CountryPack | null;
  if (!pack?.chart) throw new Error(`no chart in ${id}`);
  return pack.chart;
}
const numbersOf = (id: string) => chartOf(id).accounts.map((a) => a.number);
/** The account id every role must have after an install that found no account. */
async function rolesOf(f: { t: TestTenant }, id: string): Promise<Record<string, string>> {
  const byNumber = new Map(
    (await accountsOf(f)).filter((a) => a.pack_id === id).map((a) => [a.number, a.id]),
  );
  return Object.fromEntries(
    Object.entries(chartOf(id).roles).map(([role, n]) => [role, byNumber.get(n) as string]),
  );
}

/** The issues, or the error, `run` rejects with; a text when it did not reject. */
const refusalOf = (run: Promise<unknown>): Promise<unknown> =>
  run.then(
    () => 'not refused',
    (e: unknown) =>
      e instanceof ValidationError ? e.issues.map(({ path, code }) => ({ path, code })) : e,
  );

/** An account a person makes through the store, in the pack `se`. */
const byPerson = (f: Fixture, number: string, over: Record<string, string> = {}) => {
  const { type, f: at } = requireLedgerTypes(f.ctx.schema).account;
  const values = { number, name: 'My own', kind: 'asset', report_line: 'bs.assets.cash', ...over };
  return f.ctx.store.create(type.id, {
    values: Object.fromEntries(
      Object.entries(values).map(([key, v]) => [at[key as 'number'], v]),
    ) as never,
  });
};
const remove = async (f: Fixture, id: string) => {
  const { type } = requireLedgerTypes(f.ctx.schema).account;
  const row = await f.ctx.store.get(type.id, id);
  await f.ctx.store.remove(type.id, id, { expectedVersion: row?.version ?? 0 });
};

/** Starts `first`, holds its change open, starts `second`, and lets go once `second` waits for it. */
async function inOrder(
  f: Fixture,
  action: string,
  first: () => Promise<unknown>,
  second: () => Promise<unknown>,
) {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const held = new Promise<number>((resolve) => {
    wrap.hold = {
      action,
      until: (pid) => {
        resolve(pid);
        return gate;
      },
    };
  });
  const one = refusalOf(first());
  const pid = await Promise.race([
    held,
    one.then((e) => Promise.reject(new Error(`the first change ended: ${String(e)}`))),
  ]);
  const two = refusalOf(second());
  try {
    await vi.waitFor(
      async () => {
        // As the role of the writes: `pg_stat_activity` shows a role its own backends only.
        const [row] = await inTenant('client', f.t.target, null, (c) =>
          c.query<{ n: number }>(
            `select count(*)::int as n from pg_stat_activity
              where wait_event_type = 'Lock' and $1::int = any(pg_blocking_pids(pid))`,
            [pid],
          ),
        );
        expect(row?.n).toBeGreaterThan(0);
      },
      { timeout: 4_000, interval: 20 },
    );
  } finally {
    release();
  }
  return [await one, await two];
}

// ---------- the cases ----------

describe('applying a pack', () => {
  it.each([
    ['xa', 'XA'],
    ['se', 'SE'],
    ['us', 'US'],
  ])('installs the chart of %s and maps every role', async (id, country) => {
    if (id === 'xa') useXa(() => {});
    const f = await fresh();
    const legalEntityId = await applied(f.ctx, country);
    const chart = chartOf(id);
    const wanted = chart.accounts
      .map((a) => ({
        number: a.number,
        name: a.name.en,
        kind: a.kind,
        report_line: a.reportLine,
        sru_code: a.sruCode ?? '',
        tax_code: a.taxCode ?? null,
        active: true,
        pack_id: id,
      }))
      .sort((a, b) => (a.number < b.number ? -1 : 1));
    expect((await accountsOf(f)).map(({ id: _id, ...rest }) => rest)).toEqual(wanted);
    const settings = await ledgerSettings(f.ctx, legalEntityId);
    expect(settings).toMatchObject({ chart: chart.id, version: 1, autoPost: true });
    expect(settings.accounts).toEqual(await rolesOf(f, id));
    if (id === 'se') {
      expect(Object.keys(settings.accounts).sort()).toEqual(ACCOUNT_ROLES.map((r) => r.key).sort());
    }
    const status = await packStatus(f, legalEntityId);
    expect(status).toMatchObject({ status: 'ready' });
    expect(status.applied?.parts).toHaveProperty('chart', status.latestVersion);
    expect((await requirePack(f, legalEntityId, 'accounting')).pack.id).toBe(id);
  });

  it('again, by either way, adds nothing and sets nothing', async () => {
    const f = await fresh();
    const legalEntityId = await applied(f.ctx);
    const before = await trace(f);
    await applyPack(f.ctx, { legalEntityId });
    expect(await trace(f)).toEqual(before);
    const again = await install(f.ctx, legalEntityId);
    expect(again).toEqual({ added: [], skipped: numbersOf('se'), rolesSet: [] });
    const after = await trace(f);
    for (const key of ['accounts', 'settings', 'packs', 'history', 'feed']) {
      expect(after?.[key], key).toEqual(before?.[key]);
    }
  });

  it('names an account by the first language of the chart when it has no English', async () => {
    // The registry takes no such pack today, so this one goes around it.
    useXa(() => {});
    const registry = packRegistry();
    const pack = structuredClone(registry.resolvePack('xa')) as CountryPack;
    const bank = pack.chart?.accounts.find((a) => a.number === '1800');
    if (bank) bank.name = { de: 'Bankkonto', fr: 'Banque' };
    usePackRegistryForTests({ ...registry, packFor: () => ({ ok: true, pack }) });
    const f = await fresh();
    await applied(f.ctx, 'XA');
    expect((await accountsOf(f)).find((a) => a.number === '1800')?.name).toBe('Bankkonto');
  });

  it('a newer version adds its new accounts and leaves what a person changed', async () => {
    useXa(() => {});
    const f = await fresh();
    const legalEntityId = await applied(f.ctx, 'XA');
    const { type, f: at } = requireLedgerTypes(f.ctx.schema).account;
    const bank = await idOf(f, '1800');
    await f.ctx.store.update(type.id, bank, {
      expectedVersion: 1,
      values: { [at.name]: 'House bank' },
    });
    useXa((pack) => {
      pack.version = '2027-01-01';
      const [first] = pack.chart?.accounts ?? [];
      if (first) pack.chart?.accounts.push({ ...first, number: '1299' });
    });
    expect((await packStatus(f, legalEntityId)).status).toBe('outdated');
    const before = await accountsOf(f);
    await applyPack(f.ctx, { legalEntityId });
    const after = await accountsOf(f);
    expect(after.filter((a) => a.number !== '1299')).toEqual(before);
    expect(after).toHaveLength(before.length + 1);
    expect(after.find((a) => a.id === bank)?.name).toBe('House bank');
    expect((await packStatus(f, legalEntityId)).status).toBe('ready');
  });

  it('changes nothing of a chart at the pack version when another part is the reason', async () => {
    const f = await fresh();
    const legalEntityId = await applied(f.ctx);
    const { bank } = (await ledgerSettings(f.ctx, legalEntityId)).accounts;
    await remove(f, bank as string);
    const before = await trace(f);
    usePackAppliersForTests([...packAppliers(), { part: 'later', apply: async () => {} }]);
    const { parts } = await applyPack(f.ctx, { legalEntityId });
    expect(Object.keys(parts).sort()).toEqual(['chart', 'later', 'tax']);
    const after = await trace(f);
    for (const key of ['accounts', 'settings', 'history']) {
      expect(after?.[key], key).toEqual(before?.[key]);
    }
  });

  it('leaves nothing of the chart when a later applier fails', async () => {
    const f = await fresh();
    const legalEntityId = await entity(f.ctx, 'SE');
    const before = await trace(f);
    const boom = new Error('boom');
    const failing = { part: 'boom', apply: () => Promise.reject(boom) };
    usePackAppliersForTests([...packAppliers(), failing]);
    expect(await refusalOf(applyPack(f.ctx, { legalEntityId }))).toBe(boom);
    expect(await trace(f)).toEqual(before);
  });

  it('is skipped while the ledger types are not published, and installs after the publish', async () => {
    const f = await fresh(false);
    const legalEntityId = await applied(f.ctx);
    expect(await accountsOf(f)).toEqual([]);
    const status = await packStatus(f, legalEntityId);
    expect(status.status).toBe('outdated');
    // The tax part of the pack needs no record type.
    expect(status.applied?.parts).toEqual({ tax: status.latestVersion });
    const refused = [{ path: 'legalEntityId', code: 'pack_not_applied' }];
    expect(await refusalOf(requirePack(f, legalEntityId, 'accounting'))).toEqual(refused);
    const ctx = contextOf(f.db, await publish(f.db), f.ctx.policy);
    expect(await refusalOf(install(ctx, legalEntityId))).toEqual(refused);
    await applyPack(ctx, { legalEntityId });
    expect((await accountsOf(f)).map((a) => a.number).sort()).toEqual(numbersOf('se').sort());
    expect((await packStatus(f, legalEntityId)).status).toBe('ready');
    expect((await ledgerSettings(ctx, legalEntityId)).accounts).toEqual(await rolesOf(f, 'se'));
  });

  it('is skipped for a pack without a chart', async () => {
    useXa((pack) => {
      delete pack.chart;
    });
    const f = await fresh();
    const legalEntityId = await applied(f.ctx, 'XA');
    expect(await accountsOf(f)).toEqual([]);
    const status = await packStatus(f, legalEntityId);
    expect(status.applied?.parts).toEqual({ tax: status.latestVersion });
  });
});

describe('what a person made or chose', () => {
  it('a number they made first is kept, skipped and used for its roles', async () => {
    const f = await fresh();
    const own = await byPerson(f, '1930', { name: 'House bank' });
    const legalEntityId = await applied(f.ctx);
    expect(await idOf(f, '1930')).toBe(own.id);
    expect((await accountsOf(f)).find((a) => a.id === own.id)?.name).toBe('House bank');
    expect(await accountsOf(f)).toHaveLength(numbersOf('se').length);
    expect((await ledgerSettings(f.ctx, legalEntityId)).accounts.bank).toBe(own.id);
  });

  it('no role points at an account of a kind it does not allow, or at one switched off', async () => {
    const f = await fresh();
    await byPerson(f, '1930', { kind: 'expense', report_line: 'pl.goods' });
    const cash = await byPerson(f, '1910');
    const { type, f: at } = requireLedgerTypes(f.ctx.schema).account;
    await f.ctx.store.update(type.id, cash.id, {
      expectedVersion: 1,
      values: { [at.active]: false },
    });
    const legalEntityId = await applied(f.ctx);
    const { bank: _bank, cash: _cash, ...others } = await rolesOf(f, 'se');
    expect((await ledgerSettings(f.ctx, legalEntityId)).accounts).toEqual(others);
  });

  it('a removed account comes back, and the role points at the new one', async () => {
    const f = await fresh();
    const legalEntityId = await applied(f.ctx);
    const before = (await ledgerSettings(f.ctx, legalEntityId)).accounts;
    await remove(f, before.bank as string);
    const done = await install(f.ctx, legalEntityId);
    expect(done).toEqual({
      added: ['1930'],
      skipped: numbersOf('se').filter((n) => n !== '1930'),
      rolesSet: ['bank'],
    });
    const back = await idOf(f, '1930');
    expect(back).not.toBe(before.bank);
    expect((await ledgerSettings(f.ctx, legalEntityId)).accounts).toEqual({
      ...before,
      bank: back,
    });
  });

  it('two installs at once after a removal: one new account, the role on it', async () => {
    const f = await fresh();
    const legalEntityId = await applied(f.ctx);
    const before = (await ledgerSettings(f.ctx, legalEntityId)).accounts;
    await remove(f, before.bank as string);
    const both = await Promise.all([install(f.ctx, legalEntityId), install(f.ctx, legalEntityId)]);
    expect(both.map((d) => d.added).sort()).toEqual([[], ['1930']]);
    expect(both.map((d) => d.rolesSet).sort()).toEqual([[], ['bank']]);
    const settings = await ledgerSettings(f.ctx, legalEntityId);
    expect(settings.accounts).toEqual({ ...before, bank: await idOf(f, '1930') });
    expect(settings.version).toBe(2);
  });

  it('an account removed while an install reads comes back, and the role points at the new one', async () => {
    const f = await fresh();
    const legalEntityId = await applied(f.ctx);
    const before = (await ledgerSettings(f.ctx, legalEntityId)).accounts;
    wrap.between = {
      action: 'ledger.chart.install',
      run: () => remove(f, before.bank as string),
    };
    const done = await install(f.ctx, legalEntityId);
    expect(wrap.between).toBeNull();
    expect(done).toMatchObject({ added: ['1930'], rolesSet: ['bank'] });
    const back = await idOf(f, '1930');
    expect(back).not.toBe(before.bank);
    expect((await ledgerSettings(f.ctx, legalEntityId)).accounts).toEqual({
      ...before,
      bank: back,
    });
  });

  it('a role they mapped stays, a role they cleared is set again', async () => {
    const f = await fresh();
    const legalEntityId = await applied(f.ctx);
    const mapped = await rolesOf(f, 'se');
    const own = await byPerson(f, '1999');
    const patch = { accounts: { bank: own.id, cash: null }, autoPost: false };
    await setLedgerSettings(f.ctx, { legalEntityId, patch });
    expect(await install(f.ctx, legalEntityId)).toMatchObject({ added: [], rolesSet: ['cash'] });
    expect(await ledgerSettings(f.ctx, legalEntityId)).toMatchObject({
      accounts: { ...mapped, bank: own.id },
      autoPost: false,
      version: 3,
    });
  });

  it('every page of the accounts the pack has is read', async () => {
    const many = LIST_LIMIT_MAX * 2 + 50;
    useXa((pack) => {
      const [first] = pack.chart?.accounts ?? [];
      for (let i = 0; first && i < many; i += 1) {
        pack.chart?.accounts.push({ ...first, number: `8${String(i).padStart(4, '0')}` });
      }
    });
    const f = await fresh();
    const legalEntityId = await applied(f.ctx, 'XA');
    const numbers = numbersOf('xa');
    expect(numbers.length).toBeGreaterThan(many);
    expect(await accountsOf(f)).toHaveLength(numbers.length);
    expect(await install(f.ctx, legalEntityId)).toEqual({
      added: [],
      skipped: numbers,
      rolesSet: [],
    });
  });
});

describe('changes at once', () => {
  it('two applies of one entity make one chart', async () => {
    const f = await fresh();
    const legalEntityId = await entity(f.ctx, 'SE');
    await Promise.all([applyPack(f.ctx, { legalEntityId }), applyPack(f.ctx, { legalEntityId })]);
    expect((await accountsOf(f)).map((a) => a.number).sort()).toEqual(numbersOf('se').sort());
    expect((await ledgerSettings(f.ctx, legalEntityId)).version).toBe(1);
  });

  it('two entities of one pack get one chart, and both have every role', async () => {
    const f = await fresh();
    const [one, two] = [await entity(f.ctx, 'SE'), await entity(f.ctx, 'SE')];
    const outcome = await inOrder(
      f,
      'money.pack.applied',
      () => applyPack(f.ctx, { legalEntityId: one }),
      () => applyPack(f.ctx, { legalEntityId: two }),
    );
    expect(outcome).toEqual(['not refused', 'not refused']);
    expect((await accountsOf(f)).map((a) => a.number).sort()).toEqual(numbersOf('se').sort());
    const roles = await rolesOf(f, 'se');
    for (const id of [one, two]) {
      expect((await ledgerSettings(f.ctx, id)).accounts).toEqual(roles);
    }
    // On request too: whoever comes first adds the removed account, and both roles follow.
    await remove(f, roles.bank as string);
    const requests = await inOrder(
      f,
      'ledger.chart.install',
      () => install(f.ctx, one),
      () => install(f.ctx, two),
    );
    expect(requests).toEqual(['not refused', 'not refused']);
    const bank = await idOf(f, '1930');
    for (const id of [one, two]) {
      expect((await ledgerSettings(f.ctx, id)).accounts).toEqual({ ...roles, bank });
    }
  });

  it('a person who makes 1930 while an install is open is refused not_unique', async () => {
    const f = await fresh();
    const legalEntityId = await entity(f.ctx, 'SE');
    const { f: at } = requireLedgerTypes(f.ctx.schema).account;
    const outcome = await inOrder(
      f,
      'money.pack.applied',
      () => applyPack(f.ctx, { legalEntityId }),
      () => byPerson(f, '1930'),
    );
    expect(outcome).toEqual(['not refused', [{ path: at.number, code: 'not_unique' }]]);
    expect(await accountsOf(f)).toHaveLength(numbersOf('se').length);
  });

  it('an install beside a person who has made 1930 and not committed is refused cleanly', async () => {
    const f = await fresh();
    const legalEntityId = await entity(f.ctx, 'SE');
    const outcome = await inOrder(
      f,
      'record.create',
      () => byPerson(f, '1930'),
      () => applyPack(f.ctx, { legalEntityId }),
    );
    // No field id: the person who applies a pack may not see the accounts at all.
    expect(outcome).toEqual(['not refused', [{ path: '', code: 'not_unique' }]]);
    expect((await accountsOf(f)).map((a) => a.number)).toEqual(['1930']);
    await applyPack(f.ctx, { legalEntityId });
    expect(await accountsOf(f)).toHaveLength(numbersOf('se').length);
    expect((await ledgerSettings(f.ctx, legalEntityId)).accounts.bank).toBe(await idOf(f, '1930'));
  });
});

describe('who may install a chart, and for which entity', () => {
  it('an entity without a country, without a pack or with a pack not applied is refused', async () => {
    const f = await fresh();
    const cases = [
      [await entity(f.ctx, null), 'entity_country_missing'],
      [await entity(f.ctx, 'FR'), 'no_country_pack'],
      [await entity(f.ctx, 'SE'), 'pack_not_applied'],
    ] as const;
    const before = await trace(f);
    for (const [id, code] of cases) {
      expect(await refusalOf(install(f.ctx, id)), code).toEqual([{ path: 'legalEntityId', code }]);
    }
    expect(await trace(f)).toEqual(before);
  });

  it("another tenant's entity is not found, and an install touches its own tenant only", async () => {
    const [a, b] = [await fresh(), await fresh()];
    const theirs = await applied(b.ctx);
    const before = await trace(b);
    for (const id of [theirs, newId(), 'x']) {
      expect(await refusalOf(install(a.ctx, id))).toBeInstanceOf(MoneyEntityNotFound);
    }
    await applied(a.ctx);
    expect(await trace(b)).toEqual(before);
  });

  it('a caller who may not create every account is refused before anything is written', async () => {
    const f = await fresh();
    const legalEntityId = await applied(f.ctx);
    await remove(f, await idOf(f, '1930'));
    const { type, f: at } = requireLedgerTypes(f.ctx.schema).account;
    const before = await trace(f);
    const node = { op: 'eq', left: { field: at.kind }, right: { value: 'asset' } } as const;
    const own = (create: TypePolicy['create']): AccessPolicy => ({
      types: { [type.id]: { ...everything, create } },
    });
    const refused: AccessPolicy[] = [
      { types: {} },
      own({ allow: false }),
      own({ allow: true, when: { v: 1, root: node } }),
      own({ allow: true, via: [{ field: at.number }] }),
      { ...own({ allow: false }), all: everything },
    ];
    for (const policy of refused) {
      const ctx = contextOf(f.db, f.ctx.schema, policy);
      expect(await refusalOf(install(ctx, legalEntityId))).toBeInstanceOf(ForbiddenError);
    }
    expect(await trace(f)).toEqual(before);
    const ctx = contextOf(f.db, f.ctx.schema, own(ALLOW));
    expect((await install(ctx, legalEntityId)).added).toEqual(['1930']);
  });

  it('a caller whose schema has no ledger types is told so', async () => {
    const f = await fresh();
    const legalEntityId = await applied(f.ctx);
    const ctx = { ...f.ctx, schema: { types: [] } };
    expect(await refusalOf(install(ctx, legalEntityId))).toBeInstanceOf(LedgerNotInstalled);
  });
});

describe('a command', () => {
  it('sent twice installs once, also when an account was removed in between', async () => {
    const f = await fresh();
    const legalEntityId = await applied(f.ctx);
    await remove(f, await idOf(f, '1930'));
    const command = newId();
    expect((await install(f.ctx, legalEntityId, command)).added).toEqual(['1930']);
    await remove(f, await idOf(f, '1930'));
    const before = await trace(f);
    expect(await install(f.ctx, legalEntityId, command)).toEqual({
      added: [],
      skipped: numbersOf('se'),
      rolesSet: [],
    });
    expect(await trace(f)).toEqual(before);
    const [stored] = await sql(
      f,
      'select action, object_id::text, result from tenant.command_log where command_id = $1',
      [command],
    );
    expect(stored).toEqual({
      action: 'ledger.chart.install',
      object_id: legalEntityId,
      result: {
        ...{ typeId: requireLedgerTypes(f.ctx.schema).account.type.id, id: legalEntityId },
        version: 2,
      },
    });
  });

  it('sent twice at once, too', async () => {
    const f = await fresh();
    const legalEntityId = await applied(f.ctx);
    await remove(f, await idOf(f, '1930'));
    const command = newId();
    const both = await Promise.all([1, 2].map(() => install(f.ctx, legalEntityId, command)));
    expect(both.map((d) => d.added).sort()).toEqual([[], ['1930']]);
    await idOf(f, '1930');
  });

  it('with an id used for another entity, or that is none, is refused and writes nothing', async () => {
    const f = await fresh();
    const [one, two] = [await applied(f.ctx), await applied(f.ctx)];
    const command = newId();
    await install(f.ctx, one, command);
    const before = await trace(f);
    const at = (code: string) => [{ path: 'commandId', code }];
    expect(await refusalOf(install(f.ctx, two, command))).toEqual(at('key_reused'));
    expect(await refusalOf(install(f.ctx, two, 'x'))).toEqual(at('invalid_format'));
    expect(await trace(f)).toEqual(before);
  });
});

describe('what an install leaves', () => {
  it('the history, the event and the feed row of each account, and one audit row', async () => {
    const f = await fresh();
    const legalEntityId = await entity(f.ctx, 'SE');
    await applyPack(f.ctx, { legalEntityId });
    const typeId = requireLedgerTypes(f.ctx.schema).account.type.id;
    const ids = (await accountsOf(f)).map((a) => a.id).sort();
    const history = await sql(
      f,
      `select record_id::text as id, version, action, actor_user_id::text as actor
         from tenant.record_versions where type_id = $1::uuid order by 1`,
      [typeId],
    );
    const row = { version: 1, action: 'create', actor: actor.userId };
    expect(history).toEqual(ids.map((id) => ({ id, ...row })));
    const events = await sql(
      f,
      `select payload from (select topic, payload from tenant.outbox union all
                            select topic, payload from tenant.outbox_v2) o
        where topic = 'record.created' order by payload ->> 'id'`,
    );
    expect(events).toEqual(ids.map((id) => ({ payload: { typeId, id, version: 1 } })));
    const feed = await sql(
      f,
      `select record_id::text as id, type_id::text as "typeId", kind, version
         from tenant.change_log where record_id is not null order by 1`,
    );
    expect(feed).toEqual(ids.map((id) => ({ id, typeId, kind: 'created', version: 1 })));

    // An apply is audited as the apply it is, without a value of an account.
    const audit = (action: string) =>
      sql<{ detail: unknown }>(
        f,
        `select object_kind, object_id::text, actor_user_id::text as actor, detail
           from (select * from tenant.audit_log union all select * from tenant.audit_log_v2) a
          where action = $1`,
        [action],
      );
    const [apply] = await audit('money.pack.applied');
    const { version: packVersion } = PACKS.find(
      (p) => (p as CountryPack).id === 'se',
    ) as CountryPack;
    expect(apply?.detail).toEqual({
      packId: 'se',
      packVersion: [null, packVersion],
      parts: { chart: packVersion, tax: packVersion },
    });
    // On request: counts and roles, with the type they are of.
    await remove(f, await idOf(f, '1930'));
    await install(f.ctx, legalEntityId);
    expect(await audit('ledger.chart.install')).toEqual([
      {
        object_kind: 'ledger_settings',
        object_id: legalEntityId,
        actor: actor.userId,
        detail: {
          ...{ typeId, packId: 'se', chart: 'se-bas', rolesSet: ['bank'] },
          ...{ added: 1, skipped: numbersOf('se').length - 1 },
        },
      },
    ]);
    const topics = await sql(
      f,
      `select topic, payload from (select id, topic, payload from tenant.outbox union all
                                   select id, topic, payload from tenant.outbox_v2) o
        where topic like 'ledger.%' order by id`,
    );
    const changed = { topic: 'ledger.settings.changed', payload: { legalEntityId } };
    expect(topics).toEqual([
      changed,
      { topic: 'ledger.chart.installed', payload: { legalEntityId, packId: 'se' } },
      changed,
    ]);
  });
});

describe('the accounts a posting asks for', () => {
  it('by id: the live ones of the tenant with the values a posting reads, in blocks', async () => {
    const [f, other] = [await fresh(), await fresh()];
    await applied(f.ctx);
    await applied(other.ctx);
    const { type, f: at } = requireLedgerTypes(f.ctx.schema).account;
    const [bank, gone] = [await idOf(f, '1930'), await idOf(f, '1910')];
    await remove(f, gone);
    const theirs = await idOf(other, '1930');
    // More ids than one read takes; the wanted one is in the last block.
    const ids = [...Array.from({ length: GET_MANY_IDS_MAX }, () => newId()), gone, theirs, bank];
    const found = await f.db.read((tx) => accountsByIds({ tx, schema: f.ctx.schema }, ids));
    expect([...found.keys()]).toEqual([bank]);
    expect(found.get(bank)).toMatchObject({ id: bank, typeId: type.id, deleted: false });
    expect(found.get(bank)?.values).toEqual({
      [at.number]: '1930',
      [at.kind]: 'asset',
      [at.report_line]: 'bs.assets.cash',
      [at.active]: true,
      [at.pack]: 'se',
    });
    expect(await f.db.read((tx) => accountsByIds({ tx, schema: f.ctx.schema }, []))).toEqual(
      new Map(),
    );
  });
});

describe('through the API, with the roles of the template', () => {
  const AUDITOR = newId();
  const auditor = {
    ...{ id: AUDITOR, kind: 'role', key: 'x_auditor', rev: 1 },
    body: { name: { en: 'Auditor' }, grants: { manageMembers: true }, rules: {} },
  } as ConfigObject;
  let ws: Workspace;
  let ctx: LedgerCallContext;

  beforeAll(async () => {
    resetLoaderCaches();
    ws = await crmWorkspace('standard', [auditor]);
    await overrideFeatures(ws.tenantId, {
      ...{ 'money.packs': true, 'money.entities': true, 'ledger.core': true, 'audit.log': true },
    });
    await setUserRoles(ws.db, seedActor, ws.mover.userId, [AUDITOR]);
    const { userId } = ws.members.admin;
    const { schema, policy } = await loadAccess({
      tenantId: ws.tenantId,
      user: { id: userId },
      features: ['core', 'ledger.core'],
      roles: createRoleCache({ ttlMs: 0 }),
    });
    ctx = {
      ...contextOf(ws.db, schema, policy),
      actor: { userId, staffId: null, requestId: 'test.ledger-accounts.api' },
    };
  }, 180_000);

  it('an apply installs the chart, and the log tells who may not read accounts nothing of them', async () => {
    const app = testApp();
    const call = <T>(
      who: { session: Workspace['mover']['session'] },
      path: string,
      input: unknown,
    ) => answer<T>(app.as(who.session, ws.host).call(path, input));
    const legalEntityId = await entity(ctx, 'SE');
    const { admin } = ws.members;
    expect(await call(admin, 'money.packs.apply', { legalEntityId })).toMatchObject({
      status: 200,
      data: { parts: { chart: expect.any(String) } },
    });
    const typeId = requireLedgerTypes(ctx.schema).account.type.id;
    const list = await call<{ rows: unknown[] }>(admin, 'records.list', { typeId, limit: 200 });
    expect(list.data.rows).toHaveLength(numbersOf('se').length);
    // The role `admin` of the template may create accounts: its own policy passes the check.
    const { accounts } = await ledgerSettings(ctx, legalEntityId);
    await ctx.store.remove(typeId, accounts.bank as string, { expectedVersion: 1 });
    expect((await install(ctx, legalEntityId)).added).toEqual(['1930']);

    interface Log {
      items: { action: string; objectKind: string; objectId: string; detail: object }[];
    }
    const logOf = async (who: { session: Workspace['mover']['session'] }) => {
      const res = await call<Log>(who, 'audit.list', { limit: 100 });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data.items;
    };
    const ofInstall = (items: Log['items']) =>
      items.filter((i) => i.action === 'ledger.chart.install').map((i) => i.detail);
    expect(ofInstall(await logOf(admin))).toEqual([
      expect.objectContaining({ added: 1, rolesSet: ['bank'] }),
    ]);
    const seen = await logOf(ws.mover);
    expect(ofInstall(seen)).toEqual([{}]);
    // Nor in any other row: no number, name or id of an account.
    const text = JSON.stringify(seen);
    for (const { number, name } of chartOf('se').accounts) {
      expect(text).not.toContain(`"${number}"`);
      expect(text).not.toContain(name.en);
    }
    for (const id of Object.values(accounts)) {
      const rows = seen.filter((i) => JSON.stringify(i.detail).includes(id));
      expect(rows).toEqual([]);
    }
  }, 60_000);
});
