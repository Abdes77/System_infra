// The six procedures of `ledger` through real HTTP sessions (step T18LS14, docs/design/part-18.md
// 4.2): the way from a country pack to a reversal, who is refused what, and that a refusal carries
// codes and nothing of the books. What the functions behind them do is tested beside this file.
import type { ConfigObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { ensureDefaultEntity } from '@erp/records/entities';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { crmWorkspace, type Member, objectOf, type Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import { draft as draftOf, ledgerWorld, openBooks } from './support.ts';

const KEYS = ['ledger.core', 'money.entities', 'money.packs', 'audit.log'] as const;
const LEDGER = [
  'ledger_account',
  'ledger_entry',
  'ledger_line',
  'ledger_cost_center',
  'ledger_project',
] as const;
const typeId = (key: string) => objectOf('record_type', key).id;
const fieldId = (type: string, key: string) => objectOf('field', key, typeId(type)).id;
const FINANCE = objectOf('role', 'finance').id;
const actor = { userId: null, staffId: null, requestId: 'test.ledger.procedures' };

// ---------- the roles of the workspace's own ----------

const ALLOW = { allow: true };
const RULE = { read: ALLOW, create: ALLOW, update: ALLOW, delete: ALLOW };
const role = (key: string, grants: object, rules: object): ConfigObject =>
  ({
    ...{ id: newId(), kind: 'role', key: `x_${key}`, rev: 1 },
    body: { name: { en: key }, grants, rules },
  }) as ConfigObject;
const all = Object.fromEntries(LEDGER.map((key) => [typeId(key), RULE]));
const ENTRY = typeId('ledger_entry');
const LINE = typeId('ledger_line');
/** Every right on the five types but the action `post`. */
const CLERK = role('clerk', {}, all);
/** `customize` and nothing of the ledger. */
const DESIGNER = role('designer', { customize: true }, {});
/** The log and nothing of the ledger. */
const AUDITOR = role('auditor', { manageMembers: true }, {});
/** May post, and reads the entries of one text only. */
const PARTLY = role(
  'partly',
  {},
  {
    ...all,
    [ENTRY]: {
      ...RULE,
      actions: { post: ALLOW },
      read: {
        allow: true,
        when: {
          v: 1,
          root: {
            ...{ op: 'eq', left: { field: fieldId('ledger_entry', 'description') } },
            right: { value: 'Own' },
          },
        },
      },
    },
  },
);
/** May post, and sees neither the number of an entry nor the debit of a line. */
const BLIND = role(
  'blind',
  {},
  {
    ...all,
    [ENTRY]: {
      ...RULE,
      actions: { post: ALLOW },
      fields: { [fieldId('ledger_entry', 'number')]: 'hidden' },
    },
    [LINE]: { ...RULE, fields: { [fieldId('ledger_line', 'debit')]: 'hidden' } },
  },
);

// ---------- the workspace and its calls ----------

const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
const tenants: TestTenant[] = [];
let ws: Workspace;
let admin: Member;
let finance: Member;
let entity = '';
let bank = '';
let sales = '';

interface Refusal {
  code?: string;
  data?: { reason?: string; current?: Row; issues?: { path: string; code: string }[] };
}
interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface Settings {
  accounts: Record<string, string | null>;
  version: number;
}
type Who = Pick<Member, 'session'>;

const call = async (who: Who, path: string, input?: unknown, host = ws.host) => {
  const { status, data } = await app.as(who.session, host).call(path, input);
  return { status, data: data as Refusal };
};
const ok = async <T>(who: Who, path: string, input?: unknown): Promise<T> => {
  const { status, data } = await call(who, path, input);
  expect(status, `${path} ${JSON.stringify(data)}`).toBe(200);
  return data as T;
};
/** The status, the code and what the refusal says of itself. */
const refusal = async (who: Who, path: string, input?: unknown) => {
  const { status, data } = await call(who, path, input);
  return [status, data?.code, data?.data];
};
const FORBIDDEN = [403, 'FORBIDDEN', undefined];
const NOT_FOUND = [404, 'NOT_FOUND', undefined];

/** `limited` with `own` as the only role. */
async function as(own: ConfigObject): Promise<Member> {
  await setUserRoles(ws.db, actor, ws.members.limited.userId, [own.id]);
  return ws.members.limited;
}

const create = (who: Who, type: (typeof LEDGER)[number], values: Record<string, unknown>) =>
  ok<Row>(who, 'records.create', {
    typeId: typeId(type),
    values: Object.fromEntries(Object.entries(values).map(([k, v]) => [fieldId(type, k), v])),
  });
const sek = (amount: number) => ({ amount, currency: 'SEK' });

/** A draft made by the finance role with one line per pair of an account and its side. */
async function draft(lines: Record<string, unknown>[] = twoLines(12_500)): Promise<string> {
  const { id } = await create(finance, 'ledger_entry', {
    ...{ legal_entity: entity, entry_date: '2026-03-15', description: 'Rent of March' },
  });
  for (const [i, line] of lines.entries()) {
    await create(finance, 'ledger_line', { entry: id, position: i + 1, ...line });
  }
  return id;
}
const twoLines = (amount: number, credit = amount) => [
  { account: bank, debit: sek(amount) },
  { account: sales, credit: sek(credit) },
];
const postInput = (id: string, expectedVersion = 1) => ({
  ...{ id, expectedVersion, commandId: newId() },
});
const reverseInput = (id: string) => ({ id, commandId: newId() });
const install = () => ({ legalEntityId: entity, commandId: newId() });

/** A valid input of each procedure, for an entity and an entry. */
const inputs = (legalEntityId: string, id: string): Record<string, Record<string, unknown>> => ({
  'ledger.chart.install': { legalEntityId, commandId: newId() },
  'ledger.entries.check': { id },
  'ledger.entries.post': postInput(id),
  'ledger.entries.reverse': reverseInput(id),
  'ledger.settings.get': { legalEntityId },
  'ledger.settings.set': { legalEntityId, patch: { autoPost: false } },
});
const PATHS = Object.keys(inputs('', ''));

async function switchOn(tenantId: string, keys: readonly string[]): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    for (const key of keys) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [tenantId, JSON.stringify(Object.fromEntries(keys.map((key) => [key, true])))],
    );
  });
}

/** A workspace without a template, whose one member may change it, with a legal entity. */
async function bareWorkspace(keys: readonly string[]) {
  const email = `${unique('bare')}@example.test`;
  const made = await seedTenant({ subdomain: unique('bare'), plan: 'standard', users: [email] });
  const db = getTenantDb(made.tenantId);
  await commitVersion(db, actor, {
    ...{ source: 'provision', expectedVersion: null, pins: [] },
    doc: { schemaVersion: 1, objects: [DESIGNER] },
  });
  await setUserRoles(db, actor, made.users[email] as string, [DESIGNER.id]);
  await switchOn(made.tenantId, keys);
  const { id } = await ensureDefaultEntity(db, actor, { name: 'Bare' });
  return { host: made.host, entity: id, who: { session: await signInAs(email, made.host) } };
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', [CLERK, DESIGNER, AUDITOR, PARTLY, BLIND]);
  await switchOn(ws.tenantId, KEYS);
  await setUserRoles(ws.db, actor, ws.mover.userId, [FINANCE]);
  admin = ws.members.admin;
  finance = ws.mover;
  const made = await ok<{ id: string }>(admin, 'money.entities.create', {
    ...{ code: 'BOOKS', name: 'Books', baseCurrency: 'SEK', country: 'SE' },
  });
  entity = made.id;
  await ok(admin, 'money.packs.apply', { legalEntityId: entity });
  const { accounts } = await ok<Settings>(finance, 'ledger.settings.get', {
    legalEntityId: entity,
  });
  bank = accounts.bank as string;
  sales = accounts.sales_goods as string;
}, 180_000);
afterAll(async () => {
  for (const { tenantId } of tenants) await purgeTenant(tenantId);
});

describe('the way from the pack to a reversal', () => {
  it('finance reads the settings, writes a draft, checks, posts and reverses it; an admin installs the chart', async () => {
    const settings = await ok<Settings & { chart: string; roles: unknown[] }>(
      finance,
      'ledger.settings.get',
      { legalEntityId: entity },
    );
    expect(settings.chart).not.toBe('');
    expect(settings.roles.length).toBeGreaterThan(20);
    expect(bank).toEqual(expect.any(String));

    const done = await ok<{ added: string[]; skipped: string[]; rolesSet: string[] }>(
      admin,
      'ledger.chart.install',
      install(),
    );
    expect(done).toEqual({ added: [], skipped: expect.any(Array), rolesSet: [] });
    expect(done.skipped).toContain('1930');

    const id = await draft();
    expect(await ok(finance, 'ledger.entries.check', { id })).toEqual({
      ...{ debit: 12_500, credit: 12_500, difference: 0, currency: 'SEK', issues: [] },
    });
    const command = postInput(id);
    const posted = await ok<Row>(finance, 'ledger.entries.post', command);
    const [status, number] = ['status', 'number'].map(
      (key) => posted.values[fieldId('ledger_entry', key)],
    );
    expect([posted.id, status]).toEqual([id, 'posted']);
    expect(number).toMatch(/\d$/);
    // The same command again answers the entry as it is.
    expect(await ok(finance, 'ledger.entries.post', command)).toEqual(posted);

    const undo = reverseInput(id);
    const made = await ok<{ id: string; number: string }>(finance, 'ledger.entries.reverse', undo);
    expect(made.number).toMatch(/\d$/);
    expect(made.number).not.toBe(number);
    expect(await ok(finance, 'ledger.entries.reverse', undo)).toEqual(made);
    const reversal = await ok<Row>(finance, 'records.get', { typeId: ENTRY, id: made.id });
    expect(reversal.values).toMatchObject({
      [fieldId('ledger_entry', 'kind')]: 'reversal',
      [fieldId('ledger_entry', 'reverses')]: id,
      [fieldId('ledger_entry', 'entry_date')]: '2026-03-15',
      [fieldId('ledger_entry', 'description')]: `Reversal of ${number}`,
    });
  });

  it('a day and a text sent for the reversal are used', async () => {
    const id = await draft();
    await ok(finance, 'ledger.entries.post', postInput(id));
    const made = await ok<{ id: string }>(finance, 'ledger.entries.reverse', {
      ...{ ...reverseInput(id), date: '2026-04-01', description: 'Wrong month' },
    });
    const { values } = await ok<Row>(finance, 'records.get', { typeId: ENTRY, id: made.id });
    expect(values).toMatchObject({
      [fieldId('ledger_entry', 'entry_date')]: '2026-04-01',
      [fieldId('ledger_entry', 'description')]: 'Wrong month',
    });
  });

  it('an admin changes the settings: what the patch names and nothing else', async () => {
    const at = { legalEntityId: entity };
    const before = await ok<Settings>(admin, 'ledger.settings.get', at);
    const patch = { accounts: { cash: bank }, autoPost: false, autopostFrom: '2026-07-01' };
    const after = await ok<Settings>(admin, 'ledger.settings.set', {
      ...{ ...at, expectedVersion: before.version, patch },
    });
    expect(after).toEqual({
      ...before,
      ...{ autoPost: false, autopostFrom: '2026-07-01', version: before.version + 1 },
      accounts: { ...before.accounts, cash: bank },
    });
    expect(await ok(finance, 'ledger.settings.get', at)).toEqual(after);
  });
});

describe('who is refused', () => {
  it('everyone without the feature: NOT_FOUND for each, without a reason', async () => {
    const off = await bareWorkspace([]);
    for (const [path, input] of Object.entries(inputs(off.entity, newId()))) {
      const { status, data } = await call(off.who, path, input, off.host);
      expect([status, data.code, data.data], path).toEqual(NOT_FOUND);
    }
    // The workspace itself answers this member.
    expect((await call(off.who, 'money.context', undefined, off.host)).status).toBe(200);
  });

  it('everyone in a workspace without the ledger types: ledger_not_installed for each', async () => {
    const bare = await bareWorkspace(KEYS);
    // Neither the entity without a pack nor one that is not there is asked for before the types.
    for (const legalEntityId of [bare.entity, newId()]) {
      for (const [path, input] of Object.entries(inputs(legalEntityId, newId()))) {
        const { status, data } = await call(bare.who, path, input, bare.host);
        expect([status, data.code, data.data], path).toEqual([
          ...[404, 'NOT_FOUND', { reason: 'ledger_not_installed' }],
        ]);
      }
    }
  });

  it('without `customize`: FORBIDDEN for the two of the admin, and nothing is written', async () => {
    const at = { legalEntityId: entity };
    const before = await ok(admin, 'ledger.settings.get', at);
    for (const path of ['ledger.chart.install', 'ledger.settings.set']) {
      // Finance may create accounts and read them all: only the grant is missing.
      const input = inputs(entity, '')[path];
      expect(await refusal(finance, path, input), path).toEqual(FORBIDDEN);
      expect(await refusal(ws.members.viewer, path, input), path).toEqual(FORBIDDEN);
    }
    expect(await ok(admin, 'ledger.settings.get', at)).toEqual(before);
  });

  it('without the action `post`: FORBIDDEN for the posting and the reversal, and the entry stays', async () => {
    const [open, posted] = [await draft(), await draft()];
    await ok(finance, 'ledger.entries.post', postInput(posted));
    const clerk = await as(CLERK);
    expect(await ok(clerk, 'ledger.entries.check', { id: open })).toMatchObject({ issues: [] });
    expect(await refusal(clerk, 'ledger.entries.post', postInput(open))).toEqual(FORBIDDEN);
    expect(await refusal(clerk, 'ledger.entries.reverse', reverseInput(posted))).toEqual(FORBIDDEN);
    const statusOf = async (id: string) =>
      (await ok<Row>(finance, 'records.get', { typeId: ENTRY, id })).values[
        fieldId('ledger_entry', 'status')
      ];
    expect([await statusOf(open), await statusOf(posted)]).toEqual(['draft', 'posted']);
  });

  it('who reads no account: FORBIDDEN for the settings, also through a change of nothing', async () => {
    const at = { legalEntityId: entity };
    for (const who of [ws.members.sales, ws.members.viewer, await as(DESIGNER)]) {
      expect(await refusal(who, 'ledger.settings.get', at)).toEqual(FORBIDDEN);
      expect(await refusal(who, 'ledger.settings.set', { ...at, patch: {} })).toEqual(FORBIDDEN);
    }
    // `customize` alone creates no account either.
    expect(await refusal(await as(DESIGNER), 'ledger.chart.install', install())).toEqual(FORBIDDEN);
    // Where the entity is not there, the answer is the same: it says nothing of it.
    expect(
      await refusal(ws.members.viewer, 'ledger.settings.get', { legalEntityId: newId() }),
    ).toEqual(FORBIDDEN);
  });

  it('who does not read the entry: NOT_FOUND, and FORBIDDEN who reads no entry at all, as for an id of nothing', async () => {
    const id = await draft();
    const partly = await as(PARTLY);
    for (const [who, answer] of [
      [partly, NOT_FOUND],
      [ws.members.sales, FORBIDDEN],
    ] as const) {
      for (const path of PATHS.filter((p) => p.includes('.entries.'))) {
        for (const each of [id, newId()]) {
          expect(await refusal(who, path, inputs('', each)[path]), path).toEqual(answer);
        }
      }
    }
  });

  it('who does not see a field: the check says so, and the reversal answers no number', async () => {
    const id = await draft();
    const blind = await as(BLIND);
    expect(await refusal(blind, 'ledger.entries.check', { id })).toEqual([
      ...[403, 'FORBIDDEN', { reason: 'ledger_fields_hidden' }],
    ]);
    const posted = await ok<Row>(blind, 'ledger.entries.post', postInput(id));
    expect(posted.values).not.toHaveProperty([fieldId('ledger_entry', 'number')]);
    const made = await ok<{ id: string; number: string }>(
      blind,
      'ledger.entries.reverse',
      reverseInput(id),
    );
    expect(made).toEqual({ id: expect.any(String), number: '' });
  });

  it("every id of another tenant answers exactly as one of nothing, and that tenant's books stay", async () => {
    const other = await ledgerWorld(tenants);
    const books = await openBooks(other);
    const theirs = await draftOf(other, books);
    const { type } = other.types.entry;
    const unchanged = await other.ctx.store.get(type.id, theirs.id);
    for (const path of PATHS) {
      const [own, random] = [
        await call(admin, path, inputs(books.entity, theirs.id)[path]),
        await call(admin, path, inputs(newId(), newId())[path]),
      ];
      expect(own, path).toEqual(random);
      expect([own?.status, own?.data.code, own?.data.data], path).toEqual(NOT_FOUND);
    }
    // Their account in a role is one that is not there.
    const roleOn = (id: string) => ({
      ...{ legalEntityId: entity, patch: { accounts: { cash: id } } },
    });
    const [own, random] = [
      await refusal(admin, 'ledger.settings.set', roleOn(books.account('1930'))),
      await refusal(admin, 'ledger.settings.set', roleOn(newId())),
    ];
    expect(own).toEqual(random);
    expect(own).toEqual([
      ...[422, 'VALIDATION', { issues: [{ path: 'accounts.cash', code: 'unknown_account' }] }],
    ]);
    expect(await other.ctx.store.get(type.id, theirs.id)).toEqual(unchanged);
  });

  it('a read-only workspace: the two reads answer, the four changes are refused', async () => {
    const [open, posted] = [await draft(), await draft()];
    await ok(finance, 'ledger.entries.post', postInput(posted));
    const overdue = (days: number | null) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
           values ($1::uuid, now() - make_interval(days => $2::int), now())
           on conflict (tenant_id) do update
             set past_due_since = excluded.past_due_since, updated_at = now()`,
          [ws.tenantId, days],
        ),
      );
    await overdue(15);
    try {
      // An app of its own: the other one keeps the state of the workspace for some seconds.
      const client = testApp().as(admin.session, ws.host);
      const answers: Record<string, unknown> = {};
      for (const [path, input] of Object.entries(inputs(entity, open))) {
        const { data } = await client.call(path, input);
        answers[path] = (data as Refusal).code ?? 'answered';
      }
      const [refused, answered] = ['TENANT_READ_ONLY', 'answered'];
      expect(answers).toEqual({
        'ledger.chart.install': refused,
        'ledger.entries.check': answered,
        'ledger.entries.post': refused,
        'ledger.entries.reverse': refused,
        'ledger.settings.get': answered,
        'ledger.settings.set': refused,
      });
    } finally {
      await overdue(null);
    }
  });
});

describe('what a refusal says', () => {
  // One case for each procedure: 13 calls each.
  it.each(PATHS)('malformed input is refused before anything is asked: %s', async (path) => {
    const valid = inputs(entity, await draft());
    const input = valid[path] as Record<string, unknown>;
    const key = 'id' in input ? 'id' : 'legalEntityId';
    const id = String(input[key]);
    const { [key]: _, ...without } = input;
    const wrong: unknown[] = [undefined, null, [input], without, { ...input, tenantId: id }];
    for (const bad of ['', 'x', id.toUpperCase(), `${id}\u0000`, `${id}' or 1=1`, 7, null, [id]]) {
      wrong.push({ ...input, [key]: bad });
    }
    for (const given of wrong) {
      const { status } = await call(admin, path, given);
      expect(status, `${path} ${JSON.stringify(given)}`).toBe(400);
    }
  });

  it('a value out of its bounds is refused, and text the database cannot store by name', async () => {
    const valid = inputs(entity, await draft());
    const reverse = valid['ledger.entries.reverse'];
    const post = valid['ledger.entries.post'];
    for (const [path, given] of [
      ['ledger.entries.reverse', { ...reverse, date: '2026-02-30' }],
      ['ledger.entries.reverse', { ...reverse, description: 'x'.repeat(501) }],
      ['ledger.entries.post', { ...post, expectedVersion: 0 }],
      ['ledger.entries.post', { ...post, expectedVersion: 2 ** 40 }],
      ['ledger.settings.set', { legalEntityId: entity, patch: { chart: 'other' } }],
    ] as const) {
      expect((await call(admin, path, given)).status, JSON.stringify(given)).toBe(400);
    }
    // Text the database cannot store passes the schema and is refused by name.
    expect(
      await refusal(finance, 'ledger.entries.reverse', { ...reverse, description: 'a\u0000b' }),
    ).toEqual([422, 'VALIDATION', { issues: [{ path: 'description', code: 'invalid' }] }]);
  });

  it('an entry that does not balance: its place and a code, no figure and no name', async () => {
    const id = await draft(twoLines(41_700, 41_600));
    expect(await ok(finance, 'ledger.entries.check', { id })).toMatchObject({
      ...{ debit: 41_700, credit: 41_600, difference: 100 },
      issues: [{ path: 'lines', code: 'unbalanced' }],
    });
    const { status, data } = await call(finance, 'ledger.entries.post', postInput(id));
    expect([status, data.code]).toEqual([422, 'VALIDATION']);
    expect(data.data?.issues).toEqual([{ path: 'lines', code: 'unbalanced' }]);
    expect(JSON.stringify(data)).not.toMatch(/417|416|Rent|1930/);
  });

  it('sums past a safe integer: `check` answers them with out_of_range', async () => {
    const most = Number.MAX_SAFE_INTEGER;
    const id = await draft([...twoLines(most), ...twoLines(most)]);
    const sum = 2 * most;
    expect(await ok(finance, 'ledger.entries.check', { id })).toEqual({
      ...{ debit: sum, credit: sum, difference: 0, currency: 'SEK' },
      issues: [{ path: 'lines', code: 'out_of_range' }],
    });
  });

  it('an outdated version: CONFLICT with the reason `version`, and the entry as it is', async () => {
    const id = await draft();
    const { status, data } = await call(finance, 'ledger.entries.post', postInput(id, 7));
    expect([status, data.code, data.data?.reason]).toEqual([409, 'CONFLICT', 'version']);
    expect(data.data?.current).toMatchObject({ id, version: 1 });
    expect(
      await refusal(admin, 'ledger.settings.set', {
        ...{ legalEntityId: entity, expectedVersion: 999, patch: { autoPost: true } },
      }),
    ).toEqual([409, 'CONFLICT', { reason: 'version' }]);
  });

  it('an entity without a pack: the code of the pack, for who reads accounts', async () => {
    const { id: legalEntityId } = await ok<{ id: string }>(admin, 'money.entities.create', {
      ...{ code: 'NOPACK', name: 'No pack', baseCurrency: 'SEK', country: 'SE' },
    });
    for (const path of ['ledger.settings.get', 'ledger.settings.set', 'ledger.chart.install']) {
      expect(await refusal(admin, path, inputs(legalEntityId, '')[path]), path).toEqual([
        ...[422, 'VALIDATION', { issues: [{ path: 'legalEntityId', code: 'pack_not_applied' }] }],
      ]);
    }
  });
});

describe('the audit log of the ledger settings', () => {
  it('shows the ids of accounts to a reader of accounts only', async () => {
    const [cash, card] = [{ cash: sales }, { cash: null }];
    expect(
      await refusal(admin, 'ledger.settings.set', {
        ...{ legalEntityId: entity, patch: { accounts: cash } },
      }),
    ).toEqual([...[422, 'VALIDATION', { issues: [{ path: 'accounts.cash', code: 'role_kind' }] }]]);
    for (const accounts of [{ cash: bank }, card]) {
      await ok(admin, 'ledger.settings.set', { legalEntityId: entity, patch: { accounts } });
    }
    await ok(admin, 'ledger.chart.install', install());
    interface Item {
      action: string;
      objectId: string;
      detail: Record<string, unknown>;
    }
    const rowsOf = async (who: Who) => {
      const { items } = await ok<{ items: Item[] }>(who, 'audit.list', {
        objectKind: 'ledger_settings',
      });
      return items.map(({ action, objectId, detail }) => ({ action, objectId, detail }));
    };
    const full = await rowsOf(admin);
    expect(full.length).toBeGreaterThan(1);
    expect(JSON.stringify(full)).toContain(bank);
    const auditor = await as(AUDITOR);
    // The rows themselves are there: who did what, to which entity.
    expect(await rowsOf(auditor)).toEqual(full.map((row) => ({ ...row, detail: {} })));
  });
});
