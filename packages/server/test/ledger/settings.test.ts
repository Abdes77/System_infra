// The ledger settings of a legal entity (step T18LS13, docs/design/part-18.md 4.2 "settings.ts",
// Q18.30, Q18.36): the defaults, every refusal of a role's account, the version under two writers,
// one audit row and one event per change, and nothing of another tenant. The template has no
// ledger types yet, so the store works on a schema made here over the real `rt_ledger_account`.
import { FIXTURE_PACKS, fixtureRegistry } from '@erp/country-packs/testing';
import {
  commitChange,
  getTenantDb,
  type TenantWriteTx,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { ACCOUNT_ROLES } from '@erp/ledger';
import {
  type AccessPolicy,
  createRecordStore,
  type FieldDef,
  type SchemaView,
  type TypePolicy,
} from '@erp/records';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  type LedgerCallContext,
  LedgerNotInstalled,
  requireLedgerTypes,
} from '../../src/ledger/context.ts';
import {
  LedgerSettingsConflict,
  type LedgerSettingsPatch,
  ledgerSettings,
  ledgerSettingsIn,
  setLedgerSettings,
  writeLedgerRoles,
} from '../../src/ledger/settings.ts';
import { createEntity, MoneyEntityNotFound } from '../../src/money/entities.ts';
import {
  applyPack,
  usePackAppliersForTests,
  usePackRegistryForTests,
} from '../../src/packs/index.ts';
import { ledgerSchema } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const COLUMNS: Record<string, Pick<FieldDef, 'type' | 'column'>> = {
  number: { type: 'text', column: 'number' },
  name: { type: 'text', column: 'name' },
  kind: { type: 'text', column: 'kind' },
  report_line: { type: 'text', column: 'report_line' },
  active: { type: 'boolean', column: 'active' },
  pack: { type: 'text', column: 'pack_id' },
  sru_code: { type: 'text', column: 'sru_code' },
  tax_code: { type: 'text', column: 'tax_code' },
  note: { type: 'text', column: 'note' },
};
/** One schema for every tenant here, so that only the tenant tells two accounts apart. */
const schema: SchemaView = ledgerSchema();
for (const type of schema.types) {
  if (type.key === 'ledger_account') {
    type.fields = type.fields.map((field) => ({ ...field, ...COLUMNS[field.key] }));
  }
}
const ACCOUNT = requireLedgerTypes(schema).account;

const READER: TypePolicy = {
  read: { allow: true },
  create: { allow: false },
  update: { allow: false },
  delete: { allow: false },
  hidden: [],
  readonly: [],
};
const actor = { userId: newId(), staffId: null, requestId: 'test.ledger.settings' };
const PACK = FIXTURE_PACKS.xa.id;
const tenants: TestTenant[] = [];

interface Fixture {
  t: TestTenant;
  ctx: LedgerCallContext;
  /** An entity in `XA` with its pack applied. */
  entityId: string;
}

const policyOf = (account?: TypePolicy): AccessPolicy => ({
  types: account ? { [ACCOUNT.type.id]: account } : {},
});

/** `ctx` as a caller with another policy on the accounts. */
function withPolicy(ctx: LedgerCallContext, account?: TypePolicy): LedgerCallContext {
  const policy = policyOf(account);
  return { ...ctx, policy, store: createRecordStore({ db: ctx.db, schema, policy, actor }) };
}

let codes = 0;
async function entityOf(ctx: LedgerCallContext, country: string | null): Promise<string> {
  codes += 1;
  const input = { code: `E${codes}`, name: `Entity ${codes}`, baseCurrency: 'EUR', country };
  return (await createEntity(ctx, input)).id;
}

async function appliedEntity(ctx: LedgerCallContext, country = 'XA'): Promise<string> {
  const legalEntityId = await entityOf(ctx, country);
  await applyPack(ctx, { legalEntityId });
  return legalEntityId;
}

async function fresh(): Promise<Fixture> {
  const t = await createTestTenant();
  tenants.push(t);
  const db = getTenantDb(t.tenantId);
  const policy = policyOf(READER);
  const ctx: LedgerCallContext = {
    db,
    actor,
    tenant: { id: t.tenantId, name: 'Workspace Co' },
    limits: { 'money.entities': 20 },
    schema,
    policy,
    store: createRecordStore({ db, schema, policy, actor }),
  };
  return { t, ctx, entityId: await appliedEntity(ctx) };
}

let numbers = 1000;
/** An account written as the migrator; answers its id. */
async function account(
  t: TestTenant,
  over: { kind?: string; active?: boolean; pack?: string; deleted?: boolean } = {},
): Promise<string> {
  const { kind = 'asset', active = true, pack = PACK, deleted = false } = over;
  const id = newId();
  numbers += 1;
  await inTenant(
    'migrator',
    t.target,
    t.tenantId,
    (c) =>
      c.query(
        `insert into tenant.rt_ledger_account
           (tenant_id, id, type_id, number, name, kind, report_line, active, pack_id, deleted_at)
         values ($1::uuid, $2::uuid, $3::uuid, $4, 'Account', $5, $6, $7::boolean, $8,
                 case when $9::boolean then now() end)`,
        [
          t.tenantId,
          id,
          ACCOUNT.type.id,
          String(numbers),
          kind,
          { asset: 'bs.assets.cash', income: 'pl.revenue' }[kind],
          active,
          pack,
          deleted,
        ],
      ),
    true,
  );
  return id;
}

const admin = <T>(t: TestTenant, text: string, params: unknown[] = []) =>
  inTenant('admin', t.target, t.tenantId, (c) => c.query(text, params)) as Promise<T[]>;

/** The rows of the settings and the audit rows and events a change of them leaves. */
const trace = async (t: TestTenant) => ({
  rows: await admin<{ legal_entity_id: string; version: number; updated_by: string | null }>(
    t,
    `select legal_entity_id::text, version, updated_by::text from tenant.ledger_settings
      order by legal_entity_id`,
  ),
  audit: await admin<{ detail: unknown }>(
    t,
    `select object_kind, object_id::text as object_id, actor_user_id::text as actor, detail
       from tenant.audit_log where action = 'ledger.settings.set' order by at, id`,
  ),
  events: await admin<{ payload: unknown }>(
    t,
    `select payload from tenant.outbox where topic = 'ledger.settings.changed' order by id`,
  ),
});
const NOTHING = { rows: [], audit: [], events: [] };

/** The issues, conflict or error `run` rejects with; a text when it did not reject. */
const refusalOf = (run: Promise<unknown>): Promise<unknown> =>
  run.then(
    () => 'not refused',
    (e: unknown) =>
      e instanceof ValidationError
        ? e.issues.map(({ path, code }) => ({ path, code }))
        : e instanceof LedgerSettingsConflict
          ? 'CONFLICT'
          : e,
  );

const set = (f: Fixture, patch: LedgerSettingsPatch, expectedVersion?: number) =>
  setLedgerSettings(f.ctx, {
    legalEntityId: f.entityId,
    patch,
    ...(expectedVersion === undefined ? {} : { expectedVersion }),
  });

beforeEach(() => {
  usePackRegistryForTests(fixtureRegistry());
  usePackAppliersForTests([]);
});
afterEach(() => {
  usePackRegistryForTests(null);
  usePackAppliersForTests(null);
});
afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

describe('reading the ledger settings', () => {
  it('answers the defaults at version 0 and every role, writing nothing', async () => {
    const f = await fresh();
    expect(await ledgerSettings(f.ctx, f.entityId)).toEqual({
      legalEntityId: f.entityId,
      chart: '',
      accounts: {},
      autoPost: true,
      autopostFrom: null,
      roles: ACCOUNT_ROLES.map(({ key, kinds, usedBy }) => ({ key, kinds, usedBy })),
      version: 0,
    });
    expect(await trace(f.t)).toEqual(NOTHING);
  });

  it('answers what was set, also for an id in upper case', async () => {
    const f = await fresh();
    const bank = await account(f.t);
    const after = await set(f, {
      accounts: { bank },
      autoPost: false,
      autopostFrom: '2027-01-01',
    });
    expect(after).toMatchObject({
      accounts: { bank },
      autoPost: false,
      autopostFrom: '2027-01-01',
      version: 1,
    });
    expect(await ledgerSettings(f.ctx, f.entityId.toUpperCase())).toEqual(after);
  });
});

describe('an entity whose ledger cannot be set up', () => {
  it.each([
    ['without a country', null, 'entity_country_missing'],
    ['in a country without a pack', 'FR', 'no_country_pack'],
    ['whose pack is not applied', 'XA', 'pack_not_applied'],
  ])('%s is refused by both functions', async (_what, country, code) => {
    const f = await fresh();
    const legalEntityId = await entityOf(f.ctx, country);
    const issues = [{ path: 'legalEntityId', code }];
    expect(await refusalOf(ledgerSettings(f.ctx, legalEntityId))).toEqual(issues);
    expect(
      await refusalOf(setLedgerSettings(f.ctx, { legalEntityId, patch: { autoPost: false } })),
    ).toEqual(issues);
    expect(await trace(f.t)).toEqual(NOTHING);
  });

  it('answers another tenant’s entity like a random and a malformed id', async () => {
    const [a, b] = [await fresh(), await fresh()];
    const errors: unknown[] = [];
    for (const legalEntityId of [b.entityId, newId(), 'x']) {
      errors.push(await refusalOf(ledgerSettings(a.ctx, legalEntityId)));
      errors.push(
        await refusalOf(setLedgerSettings(a.ctx, { legalEntityId, patch: { autoPost: false } })),
      );
    }
    for (const error of errors) expect(error).toBeInstanceOf(MoneyEntityNotFound);
    expect(new Set(errors.map((e) => (e as Error).message)).size).toBe(1);
    expect(await trace(a.t)).toEqual(NOTHING);
    expect(await trace(b.t)).toEqual(NOTHING);
  });

  it('refuses a change without the ledger types', async () => {
    const f = await fresh();
    const ctx = { ...f.ctx, schema: { types: [] } };
    expect(
      await refusalOf(
        setLedgerSettings(ctx, { legalEntityId: f.entityId, patch: { autoPost: false } }),
      ),
    ).toBeInstanceOf(LedgerNotInstalled);
    expect(await trace(f.t)).toEqual(NOTHING);
  });
});

describe('the accounts of a patch', () => {
  it('are refused with the reason at each role, writing nothing', async () => {
    const [f, other] = [await fresh(), await fresh()];
    const accounts = {
      bank: await account(f.t),
      no_such_role: await account(f.t),
      constructor: await account(f.t),
      receivables: newId(),
      card: await account(f.t, { deleted: true }),
      cash: await account(other.t),
      other_payment: await account(f.t, { active: false }),
      sales_goods: await account(f.t, { kind: 'asset' }),
      inventory: await account(f.t, { pack: FIXTURE_PACKS.xu.id }),
    };
    const at = (role: string, code: string) => ({ path: `accounts.${role}`, code });
    expect(await refusalOf(set(f, { accounts }))).toEqual([
      at('no_such_role', 'unknown_role'),
      at('constructor', 'unknown_role'),
      at('receivables', 'unknown_account'),
      at('card', 'unknown_account'),
      at('cash', 'unknown_account'),
      at('other_payment', 'inactive_account'),
      at('sales_goods', 'role_kind'),
      at('inventory', 'account_other_pack'),
    ]);
    expect(await trace(f.t)).toEqual(NOTHING);
    // The other tenant's own caller may use the account that was refused here.
    expect((await set(other, { accounts: { cash: accounts.cash } })).accounts).toEqual({
      cash: accounts.cash,
    });
  });

  it('refuses to clear a role there is not', async () => {
    const f = await fresh();
    expect(await refusalOf(set(f, { accounts: { constructor: null, toString: null } }))).toEqual([
      { path: 'accounts.constructor', code: 'unknown_role' },
      { path: 'accounts.toString', code: 'unknown_role' },
    ]);
  });

  it('are those the caller may read, a hidden field never passing', async () => {
    const f = await fresh();
    const accounts = { bank: await account(f.t) };
    const as = (policy?: TypePolicy) =>
      refusalOf(
        setLedgerSettings(withPolicy(f.ctx, policy), {
          legalEntityId: f.entityId,
          patch: { accounts },
        }),
      );
    const issue = (code: string) => [{ path: 'accounts.bank', code }];
    expect(await as()).toEqual(issue('unknown_account'));
    expect(await as({ ...READER, read: { allow: false } })).toEqual(issue('unknown_account'));
    const hiding = (id: string) => as({ ...READER, hidden: [id] });
    expect(await hiding(ACCOUNT.f.active)).toEqual(issue('inactive_account'));
    expect(await hiding(ACCOUNT.f.kind)).toEqual(issue('role_kind'));
    expect(await hiding(ACCOUNT.f.pack)).toEqual(issue('account_other_pack'));
    expect(await trace(f.t)).toEqual(NOTHING);
    expect(await as(READER)).toBe('not refused');
  });

  it('may serve several roles, are kept when left out and cleared by null', async () => {
    const f = await fresh();
    const [bank, sales] = [await account(f.t), await account(f.t, { kind: 'income' })];
    await set(f, { accounts: { bank, card: bank, sales_goods: sales } }, 0);
    const after = await set(f, { accounts: { card: null } }, 1);
    expect(after).toMatchObject({ version: 2 });
    expect(after.accounts).toEqual({ bank, sales_goods: sales });
    expect(await ledgerSettings(f.ctx, f.entityId)).toEqual(after);
  });
});

describe('the start day', () => {
  it.each(['2026-02-30', '2026-13-01', '0000-01-01', '2026-1-1', 'today', ''])(
    'refuses %j',
    async (autopostFrom) => {
      const f = await fresh();
      expect(await refusalOf(set(f, { autopostFrom }))).toEqual([
        { path: 'autopostFrom', code: 'invalid_day' },
      ]);
    },
  );

  it('is cleared by null', async () => {
    const f = await fresh();
    await set(f, { autopostFrom: '2028-02-29' });
    expect(await set(f, {})).toMatchObject({ autopostFrom: '2028-02-29', version: 1 });
    expect(await set(f, { autopostFrom: null })).toMatchObject({ autopostFrom: null, version: 2 });
  });
});

describe('a change', () => {
  it('writes one audit row and one event with it', async () => {
    const f = await fresh();
    const [one, two] = [await account(f.t), await account(f.t)];
    await set(f, { accounts: { bank: one, cash: one } });
    await set(f, {
      accounts: { bank: two, cash: one },
      autoPost: false,
      autopostFrom: '2027-01-01',
    });
    const audit = (changes: object) => ({
      object_kind: 'ledger_settings',
      object_id: f.entityId,
      actor: actor.userId,
      detail: { changes },
    });
    const event = { payload: { legalEntityId: f.entityId } };
    expect(await trace(f.t)).toEqual({
      rows: [{ legal_entity_id: f.entityId, version: 2, updated_by: actor.userId }],
      audit: [
        audit({ 'accounts.bank': [null, one], 'accounts.cash': [null, one] }),
        audit({
          'accounts.bank': [one, two],
          autoPost: [true, false],
          autopostFrom: [null, '2027-01-01'],
        }),
      ],
      events: [event, event],
    });
  });

  it('with nothing new writes nothing, with a row and without one', async () => {
    const f = await fresh();
    const defaults = { accounts: { bank: null }, autoPost: true, autopostFrom: null };
    expect(await set(f, defaults, 0)).toMatchObject({ accounts: {}, version: 0 });
    expect(await set(f, {})).toMatchObject({ version: 0 });
    expect(await trace(f.t)).toEqual(NOTHING);

    const bank = await account(f.t);
    const first = await set(f, { accounts: { bank } });
    const before = await trace(f.t);
    expect(await set(f, { accounts: { bank, card: null } }, 1)).toEqual(first);
    expect(await trace(f.t)).toEqual(before);
  });

  it('touches the settings of its own entity only', async () => {
    const f = await fresh();
    const second = await appliedEntity(f.ctx);
    await set(f, { autoPost: false });
    expect(await ledgerSettings(f.ctx, second)).toMatchObject({ autoPost: true, version: 0 });
  });
});

describe('the version', () => {
  it('refuses a stale one, and one of a row that is not there', async () => {
    const f = await fresh();
    expect(await refusalOf(set(f, { autoPost: false }, 1))).toBe('CONFLICT');
    expect(await trace(f.t)).toEqual(NOTHING);
    await set(f, { autoPost: false }, 0);
    expect(await refusalOf(set(f, { autoPost: true }, 0))).toBe('CONFLICT');
    // A stale caller is told so also when its patch holds nothing new.
    expect(await refusalOf(set(f, { autoPost: false }, 0))).toBe('CONFLICT');
    expect(await ledgerSettings(f.ctx, f.entityId)).toMatchObject({ autoPost: false, version: 1 });
  });

  it.each([
    ['without a row', 0],
    ['with a row', 1],
  ])('lets one of two patches at once through, %s', async (_what, version) => {
    const f = await fresh();
    if (version === 1) await set(f, { autopostFrom: '2026-01-01' });
    const [bank, cash] = [await account(f.t), await account(f.t)];
    const answers = await Promise.all([
      refusalOf(set(f, { accounts: { bank } }, version)),
      refusalOf(set(f, { accounts: { cash } }, version)),
    ]);
    expect(answers.sort()).toEqual(['CONFLICT', 'not refused']);
    const { rows, audit, events } = await trace(f.t);
    expect(rows).toMatchObject([{ version: version + 1 }]);
    expect([audit.length, events.length]).toEqual([version + 1, version + 1]);
  });

  /** Starts `call` while another transaction holds the entity's row, commits it, answers `call`. */
  async function behind(f: Fixture, hold: string, call: () => Promise<unknown>): Promise<unknown> {
    let answer: Promise<unknown> = Promise.resolve();
    await withConn('client', f.t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [f.t.tenantId]);
      await c.query(hold, [f.t.tenantId, f.entityId]);
      answer = refusalOf(call());
      let waits = false;
      for (let i = 0; i < 200 && !waits; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        const [row] = await c.query(
          `select exists (select 1 from pg_locks l
                           where not l.granted
                             and pg_backend_pid() = any (pg_blocking_pids(l.pid))) as waits`,
        );
        waits = row?.waits === true;
      }
      await c.query('commit');
      expect(waits, 'the call waits for the open transaction').toBe(true);
    });
    return answer;
  }
  const INSERT = `insert into tenant.ledger_settings (tenant_id, legal_entity_id, auto_post)
    values ($1::uuid, $2::uuid, false)`;
  const UPDATE = `update tenant.ledger_settings set version = version + 1, auto_post = false
    where tenant_id = $1::uuid and legal_entity_id = $2::uuid`;

  it('is judged on what the writer before committed, the first row included', async () => {
    const f = await fresh();
    const patch = { autopostFrom: '2027-01-01' };
    expect(await behind(f, INSERT, () => set(f, patch, 0))).toBe('CONFLICT');
    expect(await behind(f, UPDATE, () => set(f, patch, 1))).toBe('CONFLICT');
    expect(await trace(f.t)).toMatchObject({ rows: [{ version: 2 }], audit: [], events: [] });
  });

  it('left out, puts the patch on what the writer before committed', async () => {
    const f = await fresh();
    const patch = { autopostFrom: '2027-01-01' };
    expect(await behind(f, INSERT, () => set(f, patch))).toBe('not refused');
    expect(await ledgerSettings(f.ctx, f.entityId)).toMatchObject({
      autoPost: false,
      autopostFrom: '2027-01-01',
      version: 2,
    });
  });
});

describe('what a chart install writes', () => {
  const inChange = <T>(f: Fixture, apply: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
    commitChange<T>(f.ctx.db, {
      actor,
      action: 'test.ledger.install',
      object: { kind: 'ledger_settings', id: f.entityId },
      authorize: async () => {},
      validate: async () => {},
      apply,
      audit: () => ({}),
      events: () => [{ topic: 'test.ledger.installed', payload: {} }],
    });
  const install = (f: Fixture, roles: Record<string, string>, chart = 'xa-chart') =>
    inChange(f, (tx) =>
      writeLedgerRoles(tx, { legalEntityId: f.entityId, chart, roles, userId: actor.userId }),
    );

  it('is the chart and the roles without an account, once', async () => {
    const f = await fresh();
    const [mine, theirs] = [await account(f.t), await account(f.t)];
    await set(f, { accounts: { bank: mine }, autoPost: false });
    const roles = { bank: theirs, cash: theirs };
    const first = await install(f, roles);
    expect(first.rolesSet).toEqual(['cash']);
    expect(first.settings).toEqual({
      legalEntityId: f.entityId,
      chart: 'xa-chart',
      accounts: { bank: mine, cash: theirs },
      autoPost: false,
      autopostFrom: null,
      version: 2,
    });
    expect(await install(f, roles)).toEqual({ settings: first.settings, rolesSet: [] });
    expect(await f.ctx.db.read((tx) => ledgerSettingsIn(tx, f.entityId))).toEqual(first.settings);
  });

  it('makes the first row, is undone with its change, and needs the id of a chart', async () => {
    const f = await fresh();
    const roles = { bank: await account(f.t) };
    const failed = inChange(f, async (tx) => {
      const input = { legalEntityId: f.entityId, chart: 'xa-chart', roles, userId: null };
      expect((await writeLedgerRoles(tx, input)).settings.version).toBe(1);
      throw new Error('the install failed');
    });
    await expect(failed).rejects.toThrow('the install failed');
    await expect(install(f, roles, '')).rejects.toThrow('the chart has no id');
    expect(await ledgerSettings(f.ctx, f.entityId)).toMatchObject({ chart: '', version: 0 });
    expect(await install(f, roles)).toMatchObject({ settings: { version: 1, accounts: roles } });
  });

  it('replaces a role only when its account is among those that are gone', async () => {
    const f = await fresh();
    const [old, other, back] = [await account(f.t), await account(f.t), await account(f.t)];
    await set(f, { accounts: { bank: old, card: old, cash: other } });
    // Another change pointed `card` at a live account after the install had read the settings.
    await set(f, { accounts: { card: other } });
    const done = await inChange(f, (tx) =>
      writeLedgerRoles(tx, {
        legalEntityId: f.entityId,
        chart: 'xa-chart',
        roles: { bank: back, card: back, cash: back },
        gone: new Set([old]),
        userId: actor.userId,
      }),
    );
    expect(done.rolesSet).toEqual(['bank']);
    expect(done.settings.accounts).toEqual({ bank: back, card: other, cash: other });
    // A role on a gone account that the chart has no account for stays as it is.
    const kept = await inChange(f, (tx) =>
      writeLedgerRoles(tx, {
        legalEntityId: f.entityId,
        chart: 'xa-chart',
        roles: {},
        gone: new Set([back]),
        userId: actor.userId,
      }),
    );
    expect(kept).toEqual({ settings: done.settings, rolesSet: [] });
  });

  it('and a patch at once leave one row with both', async () => {
    const f = await fresh();
    const [bank, cash] = [await account(f.t), await account(f.t)];
    await Promise.all([install(f, { cash }), set(f, { accounts: { bank } })]);
    expect(await ledgerSettings(f.ctx, f.entityId)).toMatchObject({
      chart: 'xa-chart',
      accounts: { bank, cash },
      version: 2,
    });
  });
});
