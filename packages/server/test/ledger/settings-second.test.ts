// The ledger settings against the second review of step T18LS13: the record types of the real CRM
// template through the admin's own store, two entities that both have a row, a pack that does not
// serve accounting, no read of a second connection inside the change, the chart kept by a patch,
// many writers with one version, and the answers held to the forms of the contract.
import { loadAccess, resetLoaderCaches } from '@erp/config/server';
import { type CountryPack, createRegistry } from '@erp/country-packs';
import { FIXTURE_PACKS } from '@erp/country-packs/testing';
import { commitChange, getTenantDb, registerPreCommitCheck, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { ACCOUNT_ROLES } from '@erp/ledger';
import { createRoleCache } from '@erp/permissions/server';
import { createRecordStore } from '@erp/records';
import { insertRawRecord } from '@erp/records/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ledgerSettingsSchema,
  ledgerSettingsSetInputSchema,
} from '../../../api-contract/src/schemas/ledger.ts';
import { type LedgerCallContext, requireLedgerTypes } from '../../src/ledger/context.ts';
import {
  LedgerSettingsConflict,
  type LedgerSettingsPatch,
  ledgerSettings,
  setLedgerSettings,
  writeLedgerRoles,
} from '../../src/ledger/settings.ts';
import { createEntity } from '../../src/money/entities.ts';
import {
  applyPack,
  type PackApplier,
  usePackAppliersForTests,
  usePackRegistryForTests,
} from '../../src/packs/index.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const { xa, xu } = FIXTURE_PACKS;
let ws: Workspace;
let ctx: LedgerCallContext;

beforeAll(async () => {
  resetLoaderCaches();
  ws = await crmWorkspace();
  const db = getTenantDb(ws.tenantId);
  const { userId } = ws.members.admin;
  const { schema, policy } = await loadAccess({
    tenantId: ws.tenantId,
    user: { id: userId },
    features: ['core', 'ledger.core'],
    roles: createRoleCache({ ttlMs: 0 }),
  });
  const actor = { userId, staffId: null, requestId: 'test.ledger.settings-second' };
  ctx = {
    db,
    actor,
    tenant: { id: ws.tenantId, name: 'Workspace Co' },
    limits: { 'money.entities': 50 },
    schema,
    policy,
    store: createRecordStore({ db, schema, policy, actor }),
  };
}, 180_000);

const register = (pack: CountryPack = xa) => usePackRegistryForTests(createRegistry([pack, xu]));
beforeEach(() => {
  register();
  usePackAppliersForTests([]);
});
afterEach(() => {
  usePackRegistryForTests(null);
  usePackAppliersForTests(null);
});

let codes = 0;
async function entity(country = 'XA'): Promise<string> {
  codes += 1;
  const input = { code: `S${codes}`, name: `Second ${codes}`, baseCurrency: 'EUR', country };
  const { id } = await createEntity(ctx, input);
  await applyPack(ctx, { legalEntityId: id });
  return id;
}

const LINE_OF = {
  asset: 'bs.assets.cash',
  liability: 'bs.liabilities.payables',
  equity: 'bs.equity.capital',
  income: 'pl.revenue',
  expense: 'pl.goods',
} as const;
let numbers = 5000;
async function account(kind: keyof typeof LINE_OF): Promise<string> {
  const { type, f } = requireLedgerTypes(ctx.schema).account;
  numbers += 1;
  const row = await insertRawRecord(
    ctx.db,
    type.id,
    {
      [f.number]: String(numbers),
      [f.name]: `Account ${numbers}`,
      [f.kind]: kind,
      [f.report_line]: LINE_OF[kind],
      [f.pack]: xa.id,
    },
    { schema: ctx.schema, id: newId() },
  );
  return row.id;
}

const set = (legalEntityId: string, patch: LedgerSettingsPatch, expectedVersion?: number) =>
  setLedgerSettings(ctx, {
    legalEntityId,
    patch,
    ...(expectedVersion === undefined ? {} : { expectedVersion }),
  });
const issuesOf = (run: Promise<unknown>) =>
  run.then(
    () => 'not refused',
    (e: unknown) => {
      if (e instanceof ValidationError)
        return e.issues.map((i) => ({ path: i.path, code: i.code }));
      if (e instanceof LedgerSettingsConflict) return 'CONFLICT';
      throw e;
    },
  );
const rowTimes = (id: string) =>
  ctx.db.read((tx) =>
    tx.query<{ created: string; updated: string }>(
      `select created_at::text as created, updated_at::text as updated
         from tenant.ledger_settings where tenant_id = $1::uuid and legal_entity_id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );

describe('the ledger types of the CRM template', () => {
  it('take an account of an allowed kind at every role, through the store of the admin', async () => {
    const id = await entity();
    const byKind = {
      asset: await account('asset'),
      liability: await account('liability'),
      equity: await account('equity'),
      income: await account('income'),
      expense: await account('expense'),
    };
    const accounts = Object.fromEntries(
      ACCOUNT_ROLES.map((role) => [role.key, byKind[role.kinds.at(-1) as keyof typeof byKind]]),
    );
    const input = { legalEntityId: id, expectedVersion: 0, patch: { accounts } };
    expect(ledgerSettingsSetInputSchema.parse(input)).toEqual(input);
    const after = await setLedgerSettings(ctx, input);
    expect(after.accounts).toEqual(accounts);
    // Every kind a role does not name is refused at that role.
    for (const kind of Object.keys(byKind) as (keyof typeof byKind)[]) {
      const roles = ACCOUNT_ROLES.filter((role) => !role.kinds.includes(kind)).map((r) => r.key);
      const wrong = Object.fromEntries(roles.map((key) => [key, byKind[kind]]));
      expect(await issuesOf(set(id, { accounts: wrong })), kind).toEqual(
        roles.map((key) => ({ path: `accounts.${key}`, code: 'role_kind' })),
      );
    }
  });
});

describe('the answers', () => {
  it('are exactly the form of the contract, before and after the first row', async () => {
    const id = await entity();
    const before = await ledgerSettings(ctx, id);
    expect(ledgerSettingsSchema.strict().parse(before)).toEqual(before);
    const after = await set(id, { accounts: { bank: await account('asset') }, autoPost: false });
    expect(ledgerSettingsSchema.strict().parse(after)).toEqual(after);
    expect(await ledgerSettings(ctx, id)).toEqual(after);
  });
});

describe('two entities that both have a row', () => {
  it('keep their own accounts, day and version when the other is changed', async () => {
    const [one, two] = [await entity(), await entity()];
    const [a, b] = [await account('asset'), await account('asset')];
    await set(one, { accounts: { bank: a }, autopostFrom: '2027-01-01' });
    await set(two, { accounts: { bank: b }, autopostFrom: '2028-01-01' });
    const other = await ledgerSettings(ctx, two);
    const [old] = await rowTimes(two);
    const [first] = await rowTimes(one);

    expect(await set(one, { accounts: { cash: a }, autoPost: false }, 1)).toMatchObject({
      legalEntityId: one,
      accounts: { bank: a, cash: a },
      version: 2,
    });
    expect(await ledgerSettings(ctx, two)).toEqual(other);
    expect(other).toMatchObject({ accounts: { bank: b }, autopostFrom: '2028-01-01', version: 1 });
    expect(await rowTimes(two)).toEqual([old]);
    const [second] = await rowTimes(one);
    expect(second?.created).toBe(first?.created);
    expect(second?.updated).not.toBe(first?.updated);
  });
});

describe('the pack an entity needs', () => {
  const refusal = async (id: string, code: string) => {
    const issues = [{ path: 'legalEntityId', code }];
    expect(await issuesOf(ledgerSettings(ctx, id))).toEqual(issues);
    expect(await issuesOf(set(id, { autoPost: false }))).toEqual(issues);
  };

  it('must hold a chart: one for invoicing only is refused', async () => {
    const pack = structuredClone(xa) as CountryPack;
    delete pack.chart;
    register(pack);
    const id = await entity();
    await refusal(id, 'not_in_pack');
    register();
    expect(await ledgerSettings(ctx, id)).toMatchObject({ version: 0 });
  });

  it('must have the parts of accounting installed, and no part of another area', async () => {
    const id = await entity();
    const part = (area: 'accounting' | 'purchasing'): PackApplier => ({
      part: area,
      areas: [area],
      apply: async () => {},
    });
    usePackAppliersForTests([part('accounting')]);
    await refusal(id, 'pack_not_applied');
    usePackAppliersForTests([part('purchasing')]);
    expect(await set(id, { autoPost: false })).toMatchObject({ version: 1 });
  });
});

describe('a change', () => {
  it('reads through no second connection once it has begun', async () => {
    const id = await entity();
    const bank = await account('asset');
    const seen: string[] = [];
    const db = getTenantDb(ws.tenantId);
    const read = db.read;
    vi.spyOn(db, 'read').mockImplementation((fn) => {
      seen.push('read');
      return read(fn);
    });
    const { schema, policy, actor } = ctx;
    const store = createRecordStore({ db, schema, policy, actor });
    const undo = registerPreCommitCheck(async (change) => {
      if (change.object.id === id) seen.push('change');
    });
    try {
      await setLedgerSettings(
        { ...ctx, db, store },
        { legalEntityId: id, patch: { accounts: { bank } } },
      );
    } finally {
      undo();
    }
    // The entity with its pack, the accounts, then the change and nothing after it.
    expect(seen).toEqual(['read', 'read', 'change']);
  });

  it('keeps the chart an install wrote, and is not undone by a later install', async () => {
    const id = await entity();
    const [a, b] = [await account('asset'), await account('asset')];
    const install = () =>
      commitChange(ctx.db, {
        actor: ctx.actor,
        action: 'test.ledger.install',
        object: { kind: 'ledger_settings', id },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) =>
          writeLedgerRoles(tx, {
            legalEntityId: id,
            chart: 'xa-chart',
            roles: { bank: a, cash: a },
            userId: ctx.actor.userId,
          }),
        audit: () => ({}),
        events: () => [{ topic: 'test.ledger.installed', payload: {} }],
      });
    await install();
    expect(await set(id, { accounts: { bank: b }, autopostFrom: '2027-01-01' }, 1)).toMatchObject({
      chart: 'xa-chart',
      accounts: { bank: b, cash: a },
    });
    expect(await install()).toMatchObject({ rolesSet: [], settings: { version: 2 } });
    expect(await ledgerSettings(ctx, id)).toMatchObject({
      chart: 'xa-chart',
      accounts: { bank: b, cash: a },
      autopostFrom: '2027-01-01',
    });
  });

  it('is won by one of eight writers with one version, and by all of eight without one', async () => {
    const id = await entity();
    const roles = ACCOUNT_ROLES.filter((r) => r.kinds.includes('asset')).slice(0, 8);
    expect(roles).toHaveLength(8);
    const asset = await account('asset');
    const many = (version?: number) =>
      Promise.all(roles.map((r) => issuesOf(set(id, { accounts: { [r.key]: asset } }, version))));
    const first = await many(0);
    expect(first.filter((a) => a === 'not refused')).toHaveLength(1);
    expect(first.filter((a) => a === 'CONFLICT')).toHaveLength(7);
    await many();
    // The winner's role was set already, so seven more changes.
    expect(await ledgerSettings(ctx, id)).toMatchObject({
      version: 8,
      accounts: Object.fromEntries(roles.map((r) => [r.key, asset])),
    });
  });
});

describe('an entity id in upper case', () => {
  it('leaves the stored form in the audit row, the event and the answer', async () => {
    const id = await entity();
    const after = await set(id.toUpperCase(), { autoPost: false });
    expect(after.legalEntityId).toBe(id);
    const [found] = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const rows = await c.query(
        `select (select count(*)::int from tenant.audit_log
                  where action = 'ledger.settings.set' and object_id::text = $1) as audit,
                (select count(*)::int from tenant.outbox
                  where topic = 'ledger.settings.changed'
                    and payload ->> 'legalEntityId' = $1) as events`,
        [id],
      );
      await c.query('commit');
      return rows;
    });
    expect(found).toEqual({ audit: 1, events: 1 });
  });
});

describe('the role keys of a caller past the contract', () => {
  it('are refused when they are names every object has', async () => {
    const id = await entity();
    const bank = await account('asset');
    const accounts = JSON.parse(`{"__proto__":"${bank}","constructor":null,"valueOf":"${bank}"}`);
    expect(await issuesOf(set(id, { accounts }))).toEqual(
      ['__proto__', 'constructor', 'valueOf'].map((key) => ({
        path: `accounts.${key}`,
        code: 'unknown_role',
      })),
    );
  });
});

describe('the feature key ledger.core', () => {
  it('is not in the plan of a new workspace', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select f.feature_key from platform.plan_features f
          where f.plan_key = 'standard' and f.feature_key in ('core', 'ledger.core')`,
      ),
    );
    expect(rows).toEqual([{ feature_key: 'core' }]);
  });
});
