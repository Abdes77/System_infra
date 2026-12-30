// Charts per pack (step T18LS08b; docs/design/part-18.md L3; autobuild/SPEC.md Q18.36): which country
// pack an account saved by a person belongs to. With the real packs of Sweden and the United States
// applied to two entities of one tenant: the pack of the entity the save names, else the only pack
// of the tenant, else a refusal; never a value the caller sent. The two charts stay apart when an
// entry is checked, posted, or posted past the check with SQL, and in the settings of an entity.
// Then the same through every way a person or a role writes: the API with an import, a workflow run,
// a portal user. Every case makes the tenant it writes in, or an entity and numbers of its own.
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { ForbiddenError, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import {
  type CreateInput,
  createRecordStore,
  type RecordRow,
  type RecordStore,
} from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { documentWrite } from '../../../db/test/documents/support.ts';
import { draftEntry, POST } from '../../../db/test/ledger/support.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { requireLedgerTypes } from '../../src/ledger/context.ts';
import { checkEntryFor } from '../../src/ledger/post.ts';
import { ledgerSettings, setLedgerSettings } from '../../src/ledger/settings.ts';
import { createEntity } from '../../src/money/entities.ts';
import {
  applyPack,
  usePackAppliersForTests,
  usePackRegistryForTests,
} from '../../src/packs/index.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { portalApp, portalSignIn, seedPortalUser, testApp } from '../../src/testing.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { callAs } from '../isolation/api.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';
import {
  type Books,
  byKey,
  draft,
  type LedgerWorld,
  ledgerWorld,
  money,
  openBooks,
  post,
  sql,
} from './support.ts';

const tenants: TestTenant[] = [];
// What an earlier file of this worker left is put back too.
const shipped = () => {
  usePackRegistryForTests(null);
  usePackAppliersForTests(null);
};
beforeEach(shipped);
afterEach(shipped);
afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
  await closeConnections();
});

const at = (path: string, code: string) => [{ path, code }];
const refusedAs = (code: string) => at('legalEntityId', code);
/** The issues of the `ValidationError` `run` rejects with, else the error or `'not refused'`. */
const refusalOf = (run: Promise<unknown>): Promise<unknown> =>
  run.then(
    () => 'not refused',
    (e: unknown) =>
      e instanceof ValidationError ? e.issues.map(({ path, code }) => ({ path, code })) : e,
  );

/** The values of an account a person makes, by field key. */
const own = (number: string, over: object = {}) => ({
  ...{ number, name: 'My own', kind: 'asset', report_line: 'bs.assets.cash' },
  ...over,
});
/** Makes an account through the store of the caller. */
const make = (
  w: LedgerWorld,
  number: string,
  input: Partial<CreateInput> = {},
  store: RecordStore = w.ctx.store,
): Promise<RecordRow> =>
  store.create(w.types.account.type.id, { values: byKey(w.types.account, own(number)), ...input });
/** The packs that hold an account of this number, in the database. */
const packsOf = async (w: LedgerWorld, number: string) =>
  (
    await sql<{ pack: string }>(
      w,
      `select pack_id as pack from tenant.rt_ledger_account
        where number = $1 and deleted_at is null order by 1`,
      [number],
    )
  ).map((r) => r.pack);
const entityWithoutPack = async (w: LedgerWorld) =>
  (
    await createEntity(w.ctx, {
      ...{ code: `N${newId().slice(-6).toUpperCase()}`, name: 'No pack' },
      ...{ baseCurrency: 'SEK', country: 'SE' },
    })
  ).id;

describe('a tenant with a Swedish and a US entity', () => {
  let w: LedgerWorld;
  let se: Books;
  let us: Books;
  beforeAll(async () => {
    shipped();
    w = await ledgerWorld(tenants);
    se = await openBooks(w);
    us = await openBooks(w, { country: 'US', currency: 'USD' });
  }, 120_000);

  it('has two charts, and an account goes to the chart of the entity the save names', async () => {
    const charts = await sql<{ pack: string; n: number }>(
      w,
      `select pack_id as pack, count(*)::int as n from tenant.rt_ledger_account
        group by 1 order by 1`,
    );
    expect(charts).toEqual([
      { pack: 'se', n: expect.any(Number) },
      { pack: 'us', n: expect.any(Number) },
    ]);
    const mine = await make(w, '3999', { legalEntityId: se.entity });
    const theirs = await make(w, '3999', { legalEntityId: us.entity });
    const { pack, number } = w.types.account.f;
    expect([mine.values[pack], theirs.values[pack]]).toEqual(['se', 'us']);
    expect(await packsOf(w, '3999')).toEqual(['se', 'us']);
    // One number is used once in a chart, by whichever entity of it.
    const second = await openBooks(w);
    for (const legalEntityId of [se.entity, us.entity, second.entity]) {
      const run = make(w, '3999', { legalEntityId });
      expect(await refusalOf(run)).toEqual(at(number, 'not_unique'));
    }
  });

  it('refuses a save that names no entity, one without a pack, and none of its own', async () => {
    const other = await ledgerWorld(tenants);
    const foreign = await openBooks(other);
    const bare = await entityWithoutPack(w);
    const cases: [Partial<CreateInput>, string][] = [
      [{}, 'pack_required'],
      [{ legalEntityId: bare }, 'pack_not_applied'],
      [{ legalEntityId: newId() }, 'unknown_entity'],
      [{ legalEntityId: foreign.entity }, 'unknown_entity'],
      [{ legalEntityId: se.entity.toUpperCase() }, 'unknown_entity'],
      [{ legalEntityId: `${se.entity}' or true --` }, 'unknown_entity'],
      [{ legalEntityId: '' }, 'unknown_entity'],
      [{ legalEntityId: null as never }, 'unknown_entity'],
    ];
    for (const [input, code] of cases) {
      expect(await refusalOf(make(w, '3998', input)), JSON.stringify(input)).toEqual(
        refusedAs(code),
      );
    }
    expect(await packsOf(w, '3998')).toEqual([]);
  });

  it('refuses the save by a store without the hook, whatever it names', async () => {
    const { db, schema, policy, actor } = w.ctx;
    const bare = createRecordStore({ db, schema, policy, actor });
    for (const input of [{}, { legalEntityId: se.entity }]) {
      expect(await refusalOf(make(w, '3997', input, bare))).toEqual(refusedAs('pack_required'));
    }
    expect(await packsOf(w, '3997')).toEqual([]);
  });

  it('takes no pack from the caller, on a create and on an update', async () => {
    const { account } = w.types;
    const values = byKey(account, own('3996', { pack: 'us' }));
    expect(await refusalOf(make(w, '3996', { values }))).toEqual(refusedAs('pack_required'));
    const row = await make(w, '3996', { values, legalEntityId: se.entity });
    expect(row.values[account.f.pack]).toBe('se');
    const input = {
      expectedVersion: 1,
      values: byKey(account, { pack: 'us', name: 'Moved' }),
      legalEntityId: us.entity,
    };
    const moved = await w.ctx.store.update(account.type.id, row.id, input);
    expect(moved.values).toMatchObject(byKey(account, { pack: 'se', name: 'Moved' }));
    expect(await packsOf(w, '3996')).toEqual(['se']);
  });

  it('says nothing of the packs to who may not make an account', async () => {
    const { type } = w.types.account;
    const { store } = w.as({ [type.id]: { create: { allow: false } } });
    for (const input of [{}, { legalEntityId: newId() }]) {
      expect(await refusalOf(make(w, '3995', input, store))).toBeInstanceOf(ForbiddenError);
    }
  });

  it('refuses a Swedish entry on a US account: checked, posted, and in the database', async () => {
    const { id: theirs } = await make(w, '3994', { legalEntityId: us.entity });
    const { id: mine } = await make(w, '3994', { legalEntityId: se.entity });
    const lines = (account: string) => [
      { account, debit: money(100) },
      { account: se.account('3001'), credit: money(100) },
    ];
    const { id } = await draft(w, se, lines(theirs));
    const wanted = at('lines.0.account', 'account_other_pack');
    expect((await checkEntryFor(w.ctx, id)).issues).toEqual(wanted);
    expect(await refusalOf(post(w.ctx, id))).toEqual(wanted);

    // Past every check of the server, with the statements of the tables alone: the trigger refuses.
    const around = (account: string) =>
      inTenant('client', w.t.target, w.t.tenantId, async (c) => {
        const books = { tenant: w.t.tenantId, entity: se.entity, bank: '', sales: '', vat: '' };
        const made = await draftEntry(c, books, [
          { account, debit: 100 },
          { account: se.account('3001'), credit: 100 },
        ]);
        await documentWrite(c, true);
        await c.query(POST, [made.id, made.number]);
        return 'posted';
      });
    expect(await around(mine)).toBe('posted');
    await expect(around(theirs)).rejects.toMatchObject({
      ...{ code: 'P0001', message: 'LEDGER_ACCOUNT_PACK' },
    });

    const { id: sound } = await draft(w, se, lines(mine));
    expect((await checkEntryFor(w.ctx, sound)).issues).toEqual([]);
    expect(await refusalOf(post(w.ctx, sound))).toBe('not refused');
  });

  it('maps no role of an entity to an account of the other chart', async () => {
    const legalEntityId = se.entity;
    const { id: theirs } = await make(w, '3993', { legalEntityId: us.entity });
    const { id: mine } = await make(w, '3993', { legalEntityId });
    const before = await ledgerSettings(w.ctx, legalEntityId);
    const set = (bank: string) =>
      setLedgerSettings(w.ctx, {
        ...{ legalEntityId, expectedVersion: before.version },
        patch: { accounts: { bank } },
      });
    expect(await refusalOf(set(theirs))).toEqual(at('accounts.bank', 'account_other_pack'));
    expect(await ledgerSettings(w.ctx, legalEntityId)).toEqual(before);
    expect((await set(mine)).accounts.bank).toBe(mine);
  });
});

describe('a tenant with one pack', () => {
  it('needs no entity: the pack of its one chart, however many entities share it', async () => {
    const w = await ledgerWorld(tenants);
    expect(await refusalOf(make(w, '3999'))).toEqual(refusedAs('pack_required'));
    await openBooks(w);
    await openBooks(w);
    await entityWithoutPack(w);
    expect((await make(w, '3999')).values[w.types.account.f.pack]).toBe('se');
    // From the second pack on, the save must name its entity.
    await openBooks(w, { country: 'US', currency: 'USD' });
    expect(await refusalOf(make(w, '3998'))).toEqual(refusedAs('pack_required'));
  }, 60_000);
});

describe('every way a person or a role writes', () => {
  const PORTAL_ROLE = newId();
  const ACCOUNT = '0190f200-0000-7000-8000-000000018001';
  const portalRole = {
    ...{ id: PORTAL_ROLE, kind: 'role', key: 'x_bookkeepers', rev: 1 },
    body: {
      ...{ name: { en: 'Bookkeepers' }, audience: 'portal', grants: {} },
      rules: { [ACCOUNT]: { read: { allow: true }, create: { allow: true } } },
    },
  } as unknown as ConfigObject;
  let ws: Workspace;
  let ctx: Parameters<typeof applyPack>[0];
  let account: ReturnType<typeof requireLedgerTypes>['account'];
  let se: string;
  beforeAll(async () => {
    shipped();
    ws = await crmWorkspace('standard', [portalRole]);
    await overrideFeatures(ws.tenantId, { 'ledger.core': true, 'records.csv': true });
    account = requireLedgerTypes(await publishedSchema(ws.tenantId)).account;
    expect(account.type.id).toBe(ACCOUNT);
    ctx = {
      db: ws.db,
      actor: { userId: null, staffId: null, requestId: 'test.ledger-packs' },
      tenant: { id: ws.tenantId, name: 'Workspace Co' },
      limits: { 'money.entities': 50 },
    };
    se = await entityOf('SE');
  }, 180_000);

  const entityOf = async (country: string): Promise<string> => {
    const code = `W${newId().slice(-6).toUpperCase()}`;
    const { id } = await createEntity(ctx, { code, name: code, baseCurrency: 'EUR', country });
    await applyPack(ctx, { legalEntityId: id });
    return id;
  };
  const input = (number: string, more: object = {}) => ({
    ...{ typeId: ACCOUNT, values: byKey(account, own(number)) },
    ...more,
  });
  type Answered = { code?: string; values?: Record<string, unknown>; data?: { issues?: object[] } };
  const packIn = (row: { values?: Record<string, unknown> }) => row.values?.[account.f.pack];

  it('gives the pack in a tenant with one chart, and asks for the entity with two', async () => {
    const { admin } = ws.members;
    const api = testApp();
    const call = <T>(path: string, body: unknown) =>
      answer<T>(api.as(admin.session, ws.host).call(path, body));
    const host = portalHostFor(ws.host.split('.')[0] as string);
    const email = `keeper@${host}`;
    await seedPortalUser({ tenantId: ws.tenantId, email, roleIds: [PORTAL_ROLE] });
    const { cookie } = await portalSignIn(email, host);
    const portal = portalApp();
    const refs = {
      user: { kind: 'user', userId: admin.userId, roleId: null },
      role: { kind: 'role', userId: null, roleId: ROLE_IDS.admin },
    } as const;
    /** One account by each way; the pack it got, or the issues of the refusal. */
    const each = async (first: number, more: { legalEntityId?: string } = {}) => {
      const said = ({ status, data }: { status: number; data: unknown }) =>
        status === 200 ? packIn(data as Answered) : (data as Answered).data?.issues;
      const byRun = async (kind: keyof typeof refs, number: number) => {
        const { store } = await principalOf(ws.db, refs[kind], 'wf:test');
        const { typeId, values } = input(String(number));
        const made = store.create(typeId, { values, ...more });
        return made.then(packIn, () => refusalOf(made));
      };
      return {
        api: said(await call('records.create', input(String(first), more))),
        user: await byRun('user', first + 1),
        role: await byRun('role', first + 2),
        portal: said(
          await callAs(
            portal,
            { host, cookie },
            'portal.records.create',
            input(String(first + 3), more),
          ),
        ),
      };
    };
    const all = (value: unknown) => ({ api: value, user: value, role: value, portal: value });
    interface Report {
      created: number;
      errors: { row: number; field: string | null; message: string }[];
    }
    /** The report of an import, the same for the dry run and the real one. */
    const imported = async (...numbers: number[]) => {
      // A value for the pack is a value for a system field: it is left out.
      const rows = numbers.map((n) => `${n},Imported,asset,bs.assets.cash,us`);
      const csv = ['number,name,kind,report_line,pack', ...rows].join('\r\n');
      const run = async (dryRun: boolean) => {
        const file = { typeId: ACCOUNT, mode: 'create', dryRun, csv };
        const { status, data } = await call<Report>('records.importCsv', file);
        expect(status, JSON.stringify(data)).toBe(200);
        return { created: data.created, errors: data.errors };
      };
      const dry = await run(true);
      expect(await run(false)).toEqual(dry);
      return dry;
    };
    const packOf = async (number: number) =>
      (
        await ws.db.read((tx) =>
          tx.query<{ pack: string }>(
            `select pack_id as pack from tenant.rt_ledger_account
              where tenant_id = $1::uuid and number = $2`,
            [tx.tenantId, String(number)],
          ),
        )
      ).map((r) => r.pack);

    expect(await each(9100)).toEqual(all('se'));
    expect(await imported(9110, 9111)).toEqual({ created: 2, errors: [] });
    expect([...(await packOf(9110)), ...(await packOf(9111))]).toEqual(['se', 'se']);

    const us = await entityOf('US');
    expect(await each(9120)).toEqual(all(refusedAs('pack_required')));
    expect(await each(9130, { legalEntityId: us })).toEqual(all('us'));
    expect(await each(9140, { legalEntityId: se })).toEqual(all('se'));
    expect(await each(9150, { legalEntityId: newId() })).toEqual(all(refusedAs('unknown_entity')));
    const refused = { field: 'legalEntityId', message: 'pack_required' };
    expect(await imported(9160, 9161)).toEqual({
      created: 0,
      errors: [
        { row: 2, ...refused },
        { row: 3, ...refused },
      ],
    });
    // An account that is there keeps its pack and needs no entity: a file changes it, dry and real.
    const [there] = await ws.db.read((tx) =>
      tx.query<{ id: string }>(
        `select id::text as id from tenant.rt_ledger_account
          where tenant_id = $1::uuid and number = '9110'`,
        [tx.tenantId],
      ),
    );
    const csv = `id,name,pack\r\n${there?.id},Renamed,us`;
    for (const dryRun of [true, false]) {
      const file = { typeId: ACCOUNT, mode: 'upsert', dryRun, csv };
      const { data } = await call<Report>('records.importCsv', file);
      expect(data).toMatchObject({ created: 0, updated: 1, failed: 0, errors: [] });
    }
    expect(await packOf(9110)).toEqual(['se']);
    // What is no id at all does not pass the form of the input.
    const wrong = await call<Answered>('records.create', input('9170', { legalEntityId: 'SE' }));
    expect(wrong).toMatchObject({ status: 400, data: { code: 'BAD_REQUEST' } });
    expect(await Promise.all([9160, 9170].map(packOf))).toEqual([[], []]);
  }, 120_000);

  it('every file that builds a record store gives the hook or writes no account', () => {
    const root = join(import.meta.dirname, '../../../..');
    const found = globSync('packages/*/src/**/*.{ts,mts,tsx}', { cwd: root }).flatMap((file) => {
      const text = readFileSync(join(root, file), 'utf8');
      if (!/(?<!function )createRecordStore\(/.test(text)) return [];
      return [`${file}${text.includes('systemValues: accountPackValues') ? ': hook' : ''}`];
    });
    expect(found.sort()).toEqual([
      'packages/server-admin/src/procedures/tenant-config.ts: hook',
      // Reads only.
      'packages/server/src/access-explain.ts',
      'packages/server/src/context.ts: hook',
      // Writes the types of the inbox.
      'packages/server/src/inbox/records.ts',
      'packages/server/src/portal/access.ts: hook',
      // Reads only (public links; a change by a link's actor is refused before it commits).
      'packages/server/src/portal/link.ts',
      // Reads only.
      'packages/server/src/portal/rules.ts',
      'packages/server/src/print/access.ts',
      // Builds its stores from the dependencies of `context.ts`.
      'packages/server/src/procedures/csv.ts',
      // Reads only (whether a link's record is there).
      'packages/server/src/procedures/portal-links.ts',
      'packages/server/src/role-access.ts: hook',
      // Writes the types of the calendar.
      'packages/server/src/schedule/records.ts',
      // Reads only.
      'packages/server/src/usage-sweep.ts',
    ]);
  });
});
