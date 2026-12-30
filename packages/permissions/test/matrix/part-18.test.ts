// The permission matrix of the ledger (docs/design/part-18.md section 5, K2 cases 1 to 4;
// autobuild/SPEC.md Q18.33; step T18LS15; KPI K2). What each case must answer is
// ./part-18-oracle.ts, written from the design; here the cases are run.
//
// Matrices 1 to 3 go through the whole client app with real sessions, in one workspace on the CRM
// template: its admin, sales and viewer, and one member who is given each other role in turn. Entries
// a case uses up are made for it, and what a refused call left is compared with what was there.
// Matrix 4 asks `ledgerSums` with the policy of each role, compiled as a session's is: no procedure
// answers figures yet. The helpers of other packages' tests are imported by relative path.
import type { ConfigObject } from '@erp/config';
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { createRecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { publishedSchema } from '../../../server/src/binding/by-keys.ts';
import { accountPackValues } from '../../../server/src/ledger/account-pack.ts';
import { ledgerSums, type SumsQuery } from '../../../server/src/ledger/balances.ts';
import { type LedgerCallContext, requireLedgerTypes } from '../../../server/src/ledger/context.ts';
import { createSystemEntry } from '../../../server/src/ledger/post.ts';
import { reverseEntry } from '../../../server/src/ledger/reverse.ts';
import { testApp } from '../../../server/src/testing.ts';
import {
  type Books,
  byKey,
  draft,
  type LedgerWorld,
  ledgerWorld,
  MAY,
  money,
  openBooks,
  post,
  sql,
  systemChange,
  traceOf,
} from '../../../server/test/ledger/support.ts';
import { overrideFeatures } from '../../../server/test/permissions/support.ts';
import {
  crmWorkspace,
  type Member,
  objectOf,
  type Workspace,
} from '../../../server/test/procedures/support.ts';
import { buildAccessPolicy, GRANT_KEYS, type RoleDef } from '../../src/index.ts';
import {
  ACCESSES,
  ACCOUNT_CHANGES,
  type Access,
  type AccountChange,
  CLOSED,
  type ClosedState,
  callCases,
  closedCases,
  type EntryCase,
  type EntryOutcome,
  entryCases,
  expectedCall,
  expectedClosed,
  expectedEntry,
  expectedOfCentre,
  FIELDS,
  PROCEDURES,
  READER_NAMES,
  READERS,
  type Reader,
  ROLE_NAMES,
  type RoleName,
  type SumsOutcome,
  TYPES,
  type TypeKey,
  WRITERS,
} from './part-18-oracle.ts';

// ---------- the roles ----------

const LEDGER = [...TYPES, 'ledger_cost_center', 'ledger_project'] as const;
const typeId = (key: string) => objectOf('record_type', key).id;
const fieldId = (type: string, key: string) => objectOf('field', key, typeId(type)).id;
const [ACCOUNT, ENTRY, LINE] = TYPES.map(typeId) as [string, string, string];

const ALLOW = { allow: true };
const RULE = { read: ALLOW, create: ALLOW, update: ALLOW, delete: ALLOW };
const POST = { actions: { post: ALLOW } };
type Rules = RoleDef['rules'];
/** Every right on the five types without a condition, with `own` over the rule of a type. */
const books = (own: Record<string, object> = {}): Rules =>
  Object.fromEntries(LEDGER.map((key) => [typeId(key), { ...RULE, ...own[typeId(key)] }])) as Rules;
const role = (grants: object, rules: Rules): ConfigObject => {
  const id = newId();
  return {
    ...{ id, kind: 'role', key: `x_r${id.replaceAll('-', '').slice(-12)}`, rev: 1 },
    body: { name: { en: 'Matrix 18' }, grants, rules },
  } as ConfigObject;
};
const only = (type: TypeKey, key: string, value: string | boolean) => ({
  allow: true,
  when: {
    v: 1,
    root: { op: 'eq', left: { field: fieldId(type, key) }, right: { value } },
  },
});

/** The text of the entries that a role with a condition on it is about. */
const SEEN = 'Entry of the matrix';
const others = only('ledger_entry', 'description', 'Another entry');
const OWN_ROLES = {
  clerk: role({}, books()),
  designer: role({ customize: true }, {}),
  builder: role(
    Object.fromEntries(GRANT_KEYS.filter((key) => key !== 'customize').map((key) => [key, true])),
    books({ [ENTRY]: POST }),
  ),
};
const ACCESS_ROLES: Record<Access, ConfigObject> = {
  'the action': role({}, books({ [ENTRY]: POST })),
  'the action on entries like this one': role(
    {},
    books({ [ENTRY]: { actions: { post: only('ledger_entry', 'description', SEEN) } } }),
  ),
  'the action on other entries only': role({}, books({ [ENTRY]: { actions: { post: others } } })),
  'every right but the action': OWN_ROLES.clerk,
  'the action, and read of other entries only': role(
    {},
    books({ [ENTRY]: { ...POST, read: others } }),
  ),
  'no action, and read of other entries only': role({}, books({ [ENTRY]: { read: others } })),
  'the action, and read of no entry': role(
    {},
    books({ [ENTRY]: { ...POST, read: { allow: false } } }),
  ),
};

// ---------- the workspace ----------

const seedActor = { userId: null, staffId: null, requestId: 'test.matrix.part-18' };
const KEYS = ['ledger.core', 'money.entities', 'money.packs'];

interface Answer {
  status: number;
  data: {
    code?: string;
    data?: { reason?: string; issues?: { path: string; code: string }[] };
    id?: string;
    version?: number;
    values?: Record<string, unknown>;
  };
}
type App = ReturnType<typeof testApp>;

let ws: Workspace;
/** The workspace as the ledger's helpers take one; what is made through it is the system's. */
let w: LedgerWorld;
let se: Books;
let on: App;
let off: App;

/** The member who holds the role `name` now. */
async function holder(name: RoleName): Promise<Member> {
  if (name === 'admin' || name === 'sales' || name === 'viewer') return ws.members[name];
  const id = name === 'finance' ? objectOf('role', 'finance').id : OWN_ROLES[name].id;
  await setUserRoles(ws.db, seedActor, ws.mover.userId, [id]);
  return ws.mover;
}
const call = async (who: Member, path: string, input: unknown, app = on): Promise<Answer> =>
  (await app.as(who.session, ws.host).call(path, input)) as Answer;
/** `ok`, the code of the refusal, or its issues as `path code`. */
const outcomeOf = ({ status, data }: Answer): string | string[] => {
  if (status === 200) return 'ok';
  const issues = data.data?.issues;
  return issues ? issues.map(({ path, code }) => `${path} ${code}`) : (data.code ?? String(status));
};
const byId = (type: TypeKey, values: object) =>
  Object.fromEntries(Object.entries(values).map(([key, v]) => [fieldId(type, key), v]));
/** An issue at the field `path` of `type`; `id` is the record itself. */
const at = (type: TypeKey, path: string, code: string) =>
  `${path === 'id' ? 'id' : fieldId(type, path)} ${code}`;

const TABLE: Record<TypeKey, string> = {
  ledger_account: 'rt_ledger_account',
  ledger_entry: 'rt_ledger_entry',
  ledger_line: 'rt_ledger_line',
};
/** The row as the database holds it. */
async function stored(type: TypeKey, id: string): Promise<Record<string, unknown>> {
  const [found] = await sql<{ row: Record<string, unknown> }>(
    w,
    `select to_jsonb(r) as row from tenant.${TABLE[type]} r where r.id = $1::uuid`,
    [id],
  );
  if (!found) throw new Error(`no ${type} ${id}`);
  return found.row;
}
/** Everything the ledger's procedures may write. */
const trace = async () => [
  await traceOf(w),
  await sql(w, 'select to_jsonb(s) as row from tenant.ledger_settings s order by legal_entity_id'),
  await sql(w, 'select to_jsonb(x) as row from tenant.rt_ledger_account x order by x.id'),
];

const lines = (amount = 12_500) => [
  { account: se.account('1930'), debit: money(amount) },
  { account: se.account('3001'), credit: money(amount) },
];
const newDraft = (header: Record<string, unknown> = {}) =>
  draft(w, se, lines(), { description: SEEN, ...header });
/** A posted entry of `kind`, made as the system makes one. */
const newPosted = async (kind = 'manual'): Promise<string> => {
  const sourced = !['manual', 'opening', 'reversal'].includes(kind);
  const { id } = await systemChange(w, (c) =>
    createSystemEntry(c, {
      ...{ legalEntityId: se.entity, date: '2026-03-15', kind, description: SEEN },
      ...(sourced ? { source: { key: 'invoice', id: newId(), ref: 'F-1' } } : {}),
      lines: [
        { accountId: se.account('1930'), debit: 700, credit: 0 },
        { accountId: se.account('3001'), debit: 0, credit: 700 },
      ],
    }),
  );
  return id;
};

const tenants: TestTenant[] = [];
beforeAll(async () => {
  ws = await crmWorkspace('standard', [
    ...Object.values(OWN_ROLES),
    ...Object.values(ACCESS_ROLES).filter(({ id }) => id !== OWN_ROLES.clerk.id),
  ]);
  tenants.push({ tenantId: ws.tenantId } as TestTenant);
  const schema = await publishedSchema(ws.tenantId);
  const policy = { types: {}, all: MAY };
  const db = ws.db;
  const ctx: LedgerCallContext = {
    ...{ db, schema, policy, actor: seedActor },
    tenant: { id: ws.tenantId, name: 'Matrix' },
    limits: { 'money.entities': 200 },
    store: createRecordStore({
      ...{ db, schema, policy, actor: seedActor, systemValues: accountPackValues },
    }),
  };
  const t = { tenantId: ws.tenantId, target: 'tenant' } as unknown as TestTenant;
  w = { t, db, ctx, types: requireLedgerTypes(schema), as: () => ctx };
  se = await openBooks(w);

  // An app reads the features of a workspace once: its clock stands still.
  const app = () => testApp({ roles: createRoleCache({ ttlMs: 0 }), now: () => 0 });
  const known = (path: string, of: App) => call(ws.members.admin, path, undefined, of);
  const without = Object.fromEntries(KEYS.map((key) => [key, key !== 'ledger.core']));
  await overrideFeatures(ws.tenantId, without);
  off = app();
  expect((await known('money.context', off)).status).toBe(200);
  await overrideFeatures(ws.tenantId, { 'ledger.core': true });
  on = app();
  expect((await known('money.context', on)).status).toBe(200);
}, 180_000);
afterAll(async () => {
  for (const { tenantId } of tenants.splice(0)) await purgeTenant(tenantId);
}, 120_000);

// ---------- matrix 1 ----------

describe('part 18 matrix 1: who calls the procedures, with the feature on and off', () => {
  const all = callCases();
  it('part 18 matrix 1: every procedure for seven roles; the model says yes and each kind of no', () => {
    expect(all).toHaveLength(PROCEDURES.length * 7 * 2);
    expect(new Set(all.map(expectedCall)).size).toBe(3);
  });

  const callers = (['on', 'off'] as const).flatMap((feature) =>
    ROLE_NAMES.map((role) => [role, feature] as const),
  );
  it.each(callers)('part 18 matrix 1: as %s with the feature %s', async (role, feature) => {
    const cases = all.filter((c) => c.role === role && c.feature === feature);
    const who = await holder(role);
    const got: Record<string, unknown> = {};
    const expected: Record<string, unknown> = {};
    for (const c of cases) {
      const title = c.procedure;
      expected[title] = [expectedCall(c), 'as it should be'];
      const id = c.procedure.endsWith('.reverse') ? await newPosted() : (await newDraft()).id;
      const legalEntityId = se.entity;
      const input = {
        'ledger.chart.install': { legalEntityId, commandId: newId() },
        'ledger.settings.get': { legalEntityId },
        'ledger.settings.set': { legalEntityId, patch: { autoPost: false } },
        'ledger.entries.check': { id },
        'ledger.entries.post': { id, expectedVersion: 1, commandId: newId() },
        'ledger.entries.reverse': { id, commandId: newId() },
      }[c.procedure];
      const before = await trace();
      const answer = await call(who, c.procedure, input, feature === 'on' ? on : off);
      const same = JSON.stringify(await trace()) === JSON.stringify(before);
      // Who is refused learns the code and nothing else.
      if (answer.status !== 200) expect(answer.data.data, title).toBeUndefined();
      const reads = c.procedure.endsWith('.get') || c.procedure.endsWith('.check');
      // Only a change that was allowed writes.
      const changes = expectedCall(c) === 'ok' && !reads;
      got[title] = [
        outcomeOf(answer),
        same !== changes ? 'as it should be' : `${same ? 'nothing' : 'something'} written`,
      ];
    }
    expect(got).toEqual(expected);
  });
});

// ---------- matrix 2 ----------

describe('part 18 matrix 2: what a save of a person cannot do', () => {
  it('part 18 matrix 2: the oracle names every field of the three types', () => {
    const { account, entry, line } = w.types;
    for (const { type } of [account, entry, line]) {
      const { person, system } = FIELDS[type.key as TypeKey];
      expect(type.fields.map((f) => f.key).sort(), type.key).toEqual([...person, ...system].sort());
    }
  });

  /** A value for each system field that the system would not have written on a draft. */
  async function sentValues(): Promise<Record<TypeKey, Record<string, unknown>>> {
    const other = await newPosted();
    const { entity } = await openBooks(w);
    return {
      ledger_account: { pack: 'us' },
      ledger_entry: {
        ...{ kind: 'invoice', status: 'posted', number: 'JE-2026-999999', source: 'invoice' },
        ...{ source_id: newId(), source_ref: 'F-9', reverses: other, reversed_by: other },
        ...{ currency: 'USD', total: money(777), posted_at: '2026-03-01T10:00:00.000Z' },
        posted_by: ws.members.admin.userId,
      },
      ledger_line: {
        ...{ legal_entity: entity, entry_date: '2020-01-01', entry_kind: 'invoice' },
        ...{ entry_number: 'JE-2026-999999', posted: true, balance: money(777) },
        vat_role: 'sales_tax',
      },
    };
  }
  /** The row without what differs between any two rows or saves. */
  const comparable = (row: Record<string, unknown>, ...also: string[]) =>
    Object.fromEntries(
      Object.entries(row).filter(
        ([key]) => !['id', 'created_at', 'updated_at', ...also].includes(key),
      ),
    );
  let numbers = 0;
  /** What a person sends to make a record of `type`. */
  const valuesOf = (type: TypeKey, entry: string): object => {
    numbers += 1;
    if (type === 'ledger_account') {
      const kind = { kind: 'asset', report_line: 'bs.assets.cash' };
      return { number: `K2-A${numbers}`, name: 'Made', ...kind };
    }
    if (type === 'ledger_entry') {
      return { legal_entity: se.entity, entry_date: '2026-03-15', description: 'Made' };
    }
    return { entry, account: se.account('1930'), description: 'Made', debit: money(5) };
  };

  it.each(WRITERS.flatMap((name) => TYPES.map((type) => [name, type] as const)))(
    'part 18 matrix 2: %s sends the system fields of a %s: records.create and records.update ignore each',
    async (name, type) => {
      const sent = await sentValues();
      const { id: entry } = await newDraft();
      const who = await holder(name);
      const save = async (path: string, title: string, input: object): Promise<string> => {
        const answer = await call(who, path, input);
        expect(outcomeOf(answer), title).toBe('ok');
        return String(answer.data.id);
      };
      const input = (values: object) => ({ typeId: typeId(type), values: byId(type, values) });
      expect(Object.keys(sent[type]).sort(), type).toEqual([...FIELDS[type].system].sort());
      const make = async (extra: object) => {
        const values = { ...valuesOf(type, entry), ...extra };
        const id = await save('records.create', `create ${type}`, input(values));
        const own = type === 'ledger_account' ? ['number'] : [];
        return comparable(await stored(type, id), ...own);
      };
      const plain = await make({});
      const target = await save('records.create', type, input(valuesOf(type, entry)));
      const text = type === 'ledger_account' ? 'note' : 'description';
      let version = 1;
      // Each field alone, then all of them.
      const patches = Object.entries(sent[type]).map(([key, value]) => ({ [key]: value }));
      for (const patch of [...patches, sent[type]]) {
        const title = `${type} ${Object.keys(patch).join(', ')}`;
        expect(await make(patch), `create ${title}`).toEqual(plain);

        const before = comparable(await stored(type, target), 'version', text);
        const values = { ...patch, [text]: `saved ${version}` };
        await save('records.update', `update ${title}`, {
          ...{ ...input(values), id: target, expectedVersion: version },
        });
        version += 1;
        const after = await stored(type, target);
        expect(comparable(after, 'version', text), `update ${title}`).toEqual(before);
        // The rest of the save was made.
        expect([after.version, after[text]]).toEqual([version, `saved ${version - 1}`]);
      }
    },
  );

  it.each(WRITERS)(
    'part 18 matrix 2: a posted entry and its lines stay as they are for %s',
    async (role) => {
      const who = await holder(role);
      const made: Record<ClosedState, { entry: string; line: string }> = {} as never;
      const reversed = await newDraft();
      await post(w.ctx, reversed.id);
      const { id: reversal } = await reverseEntry(w.ctx, { id: reversed.id, commandId: newId() });
      const states = { posted: await newPosted(), reversed: reversed.id, reversal };
      for (const state of CLOSED) {
        const [line] = await sql<{ id: string }>(
          w,
          `select id::text as id from tenant.rt_ledger_line
          where entry_id = $1::uuid order by position limit 1`,
          [states[state]],
        );
        made[state] = { entry: states[state], line: (line as { id: string }).id };
      }
      const open = await newDraft();
      const before = await trace();
      const got: Record<string, unknown> = {};
      const expected: Record<string, unknown> = {};
      for (const c of closedCases().filter((x) => x.role === role)) {
        const title = `${c.write} (${c.state})`;
        const { entry, line } = made[c.state];
        const isEntry = c.write.endsWith('the entry');
        const type: TypeKey = isEntry ? 'ledger_entry' : 'ledger_line';
        const wanted = expectedClosed(c);
        expected[title] =
          wanted === 'FORBIDDEN' ? wanted : [at(type, wanted.path, 'document_posted')];
        const id = isEntry ? entry : line;
        const { version: expectedVersion } = await stored(type, id);
        const record = { typeId: typeId(type), id, expectedVersion };
        const values = byId(type, { description: 'Changed' });
        const [path, input] = {
          'update the entry': ['records.update', { ...record, values }] as const,
          'remove the entry': ['records.remove', record] as const,
          'update a line': ['records.update', { ...record, values }] as const,
          'remove a line': ['records.remove', record] as const,
          'add a line': [
            'records.create',
            { typeId: LINE, values: byId('ledger_line', { entry, ...lines()[0] }) },
          ] as const,
          "move a draft's line into it": [
            'records.update',
            {
              ...{ typeId: LINE, id: open.lineIds[0], expectedVersion: 1 },
              values: byId('ledger_line', { entry }),
            },
          ] as const,
        }[c.write];
        got[title] = outcomeOf(await call(who, path, input));
      }
      expect(got).toEqual(expected);
      expect(await trace(), 'what the refused writes left').toEqual(before);
    },
  );

  it.each(WRITERS)(
    'part 18 matrix 2: a used account keeps its number, kind and statement and is not removed by %s: account_in_use',
    async (name) => {
      const values = { name: 'Used', kind: 'asset', report_line: 'bs.assets.cash' };
      const account = async (number: string): Promise<string> =>
        (
          await w.ctx.store.create(ACCOUNT, {
            values: byKey(w.types.account, { ...values, number }),
          })
        ).id;
      const used = await account(`K2-${newId().slice(-8)}`);
      const { id } = await draft(w, se, [
        { account: used, debit: money(5) },
        { account: se.account('3001'), credit: money(5) },
      ]);
      // A draft uses nothing yet, a posted line does.
      await post(w.ctx, id);
      const who = await holder(name);
      const change = async (target: string, what: AccountChange) => {
        const { version: expectedVersion } = await stored('ledger_account', target);
        const record = { typeId: ACCOUNT, id: target, expectedVersion };
        const sent = ACCOUNT_CHANGES[what].values;
        return sent === null
          ? call(who, 'records.remove', record)
          : call(who, 'records.update', { ...record, values: byId('ledger_account', sent) });
      };
      for (const what of Object.keys(ACCOUNT_CHANGES) as AccountChange[]) {
        const { held } = ACCOUNT_CHANGES[what];
        const title = `${name}: ${what}`;
        const before = await stored('ledger_account', used);
        const answer = outcomeOf(await change(used, what));
        if (held.length === 0) {
          expect(answer, title).toBe('ok');
          continue;
        }
        expect(answer, title).toEqual(
          held.map((path) => at('ledger_account', path, 'account_in_use')),
        );
        expect(await stored('ledger_account', used), title).toEqual(before);
        // The control: the same change of an account that a draft uses, and the removal of a free one.
        const free = await account(`K2-${newId().slice(-8)}`);
        if (what !== 'removal') await draft(w, se, [{ account: free, debit: money(5) }]);
        expect(outcomeOf(await change(free, what)), `${title}, unused`).toBe('ok');
        if (what === 'removal') continue;
        // Its number is free again for the next role.
        const { version } = await stored('ledger_account', free);
        await w.ctx.store.update(ACCOUNT, free, {
          expectedVersion: Number(version),
          values: byKey(w.types.account, { number: `K2-${newId().slice(-8)}` }),
        });
      }
    },
  );
});

// ---------- matrix 3 ----------

describe('part 18 matrix 3: the action `post` on one entry', () => {
  const all = entryCases();
  it('part 18 matrix 3: every kind with every access; the model says yes and each kind of no', () => {
    expect(all).toHaveLength((6 + 7) * ACCESSES.length);
    expect(new Set(all.map(expectedEntry)).size).toBe(5);
  });

  const ways = (['post', 'reverse'] as const).flatMap((procedure) =>
    ACCESSES.map((access) => [procedure, access] as const),
  );
  it.each(ways)('part 18 matrix 3: %s with %s, for each kind', async (procedure, access) => {
    const cases = all.filter((c) => c.procedure === procedure && c.access === access);
    /** The outcome in the oracle's words. */
    const said = (answer: Answer): EntryOutcome | string => {
      const outcome = outcomeOf(answer);
      if (typeof outcome === 'string') return outcome;
      return outcome.length === 1 ? (outcome[0] as string).replace(/^id /, '') : String(outcome);
    };
    const entryFor = async ({ kind }: EntryCase): Promise<string> => {
      if (procedure === 'reverse') return newPosted(kind);
      const sourced = kind !== 'manual' && kind !== 'opening';
      const source = { source: 'invoice', source_id: newId(), source_ref: 'F-1' };
      return (await newDraft({ kind, ...(sourced ? source : {}) })).id;
    };
    const got: Record<string, unknown> = {};
    const expected: Record<string, unknown> = {};
    await setUserRoles(ws.db, seedActor, ws.mover.userId, [ACCESS_ROLES[access].id]);
    for (const c of cases) {
      const title = c.kind;
      const wanted = expectedEntry(c);
      const id = await entryFor(c);
      const before = await trace();
      const input = { id, commandId: newId() };
      const more = procedure === 'post' ? { expectedVersion: 1 } : {};
      const path = `ledger.entries.${procedure}`;
      const answer = await call(ws.mover, path, { ...input, ...more });
      const { status } = await stored('ledger_entry', id);
      const left = procedure === 'post' ? 'draft' : 'posted';
      const done = procedure === 'post' ? 'posted' : 'reversed';
      expected[title] = [wanted, wanted === 'ok' ? done : left];
      got[title] = [said(answer), status];
      if (wanted !== 'ok') {
        expect(await trace(), `${title}: what was written`).toEqual(before);
      }
      if (wanted === 'NOT_FOUND') {
        // An entry that is there and one that is not are told alike.
        const none = await call(ws.mover, path, { ...input, ...more, id: newId() });
        expect(answer, title).toEqual(none);
      }
    }
    expect(got).toEqual(expected);
  });
});

// ---------- matrix 4 ----------

describe('part 18 matrix 4: which engine answers the figures', () => {
  const template = (key: string): RoleDef => {
    const { id, body } = objectOf('role', key);
    const { grants, rules } = body as unknown as Pick<RoleDef, 'grants' | 'rules'>;
    return { id, grants, rules };
  };
  const own = (rules: Rules): RoleDef => ({ id: newId(), grants: {}, rules });
  const CENTRE = newId();
  const ofCentre = only('ledger_line', 'cost_center', CENTRE);
  const hidden = (type: TypeKey, key: string, more: object = {}): RoleDef =>
    own(books({ [typeId(type)]: { ...more, fields: { [fieldId(type, key)]: 'hidden' } } }));
  const ROLE_OF: Record<Reader, RoleDef> = {
    'the admin role': template('admin'),
    'the finance role': template('finance'),
    'every line, without the action': own(books()),
    'the lines of one cost centre': own(books({ [LINE]: { read: ofCentre } })),
    'no line': own(books({ [LINE]: { read: { allow: false } } })),
    'no account': own(books({ [ACCOUNT]: { read: { allow: false } } })),
    'the active accounts': own(
      books({ [ACCOUNT]: { read: only('ledger_account', 'active', true) } }),
    ),
    'debit hidden': hidden('ledger_line', 'debit'),
    'credit hidden': hidden('ledger_line', 'credit'),
    'the account of a line hidden': hidden('ledger_line', 'account'),
    'debit hidden, the lines of one cost centre': hidden('ledger_line', 'debit', {
      read: ofCentre,
    }),
    'whether a line is posted hidden': hidden('ledger_line', 'posted'),
    'the day of a line hidden': hidden('ledger_line', 'entry_date'),
    'the legal entity of a line hidden': hidden('ledger_line', 'legal_entity'),
    'balance hidden': hidden('ledger_line', 'balance'),
    'the text of a line hidden': hidden('ledger_line', 'description'),
    "an account's name hidden": hidden('ledger_account', 'name'),
    "an account's number hidden": hidden('ledger_account', 'number'),
    "an account's kind hidden": hidden('ledger_account', 'kind'),
    "an account's report line hidden": hidden('ledger_account', 'report_line'),
    "an account's country pack hidden": hidden('ledger_account', 'pack'),
    "an account's note hidden": hidden('ledger_account', 'note'),
  };

  let light: LedgerWorld;
  let query: SumsQuery;
  /** The figures by account: of every line, and of the lines of the cost centre. */
  let figures: Record<'every line' | 'of the cost centre', Record<string, [number, number]>>;
  beforeAll(async () => {
    light = await ledgerWorld(tenants);
    const at18 = await openBooks(light);
    const { type, f } = light.types.costCenter as NonNullable<LedgerWorld['types']['costCenter']>;
    const other = newId();
    for (const id of [CENTRE, other]) {
      await light.ctx.store.create(type.id, {
        id,
        values: { [f.name as string]: 'Centre', [f.code as string]: newId() },
      });
    }
    const [bank, rent, goods] = ['1930', '5010', '3001'].map((n) => at18.account(n)) as [
      string,
      string,
      string,
    ];
    // The rent is of the cost centre, the bank's side of it is not; goods are sold by both centres.
    const rentPaid = [
      { account: rent, debit: money(900), cost_center: CENTRE },
      { account: bank, credit: money(900) },
    ];
    const sold = [
      { account: bank, debit: money(70) },
      { account: goods, credit: money(50), cost_center: CENTRE },
      { account: goods, credit: money(20), cost_center: other },
    ];
    for (const [entry_date, own] of [
      ['2026-02-03', rentPaid],
      ['2026-02-25', sold],
      ['2026-03-31', sold],
    ] as const) {
      await post(light.ctx, (await draft(light, at18, own, { entry_date })).id);
    }
    // A draft counts for nobody.
    await draft(light, at18, rentPaid);
    query = { legalEntityId: at18.entity, from: '2026-02-01', to: '2026-03-31' };
    figures = {
      'every line': { [bank]: [140, 900], [rent]: [900, 0], [goods]: [0, 140] },
      'of the cost centre': { [rent]: [900, 0], [goods]: [0, 100] },
    };
  }, 180_000);

  /** What `ledgerSums` tells the holder of `role`, as the oracle says it. */
  async function told(def: RoleDef, q: SumsQuery): Promise<unknown> {
    const { db, schema, tenant, limits } = light.ctx;
    const userId = newId();
    const actor = { userId, staffId: null, requestId: 'test.matrix.part-18' };
    const policy = buildAccessPolicy([def], { id: userId });
    const store = createRecordStore({ db, schema, policy, actor });
    try {
      const sums = await ledgerSums({ db, schema, tenant, limits, actor, policy, store }, q);
      const rows = sums.rows.map(({ accountId, debit, credit }) => [accountId, [debit, credit]]);
      return { engine: sums.engine, rows: Object.fromEntries(rows) };
    } catch (error) {
      const { code, reason = null } = error as { code?: unknown; reason?: unknown };
      if (code !== 'FORBIDDEN') throw error;
      return { refused: reason };
    }
  }
  const wanted = (outcome: SumsOutcome) =>
    'refused' in outcome ? outcome : { engine: outcome.engine, rows: figures[outcome.lines] };

  it.each(READER_NAMES)('part 18 matrix 4: %s', async (reader) => {
    const def = ROLE_OF[reader];
    expect(await told(def, query), 'whole months').toEqual(wanted(READERS[reader]));
    expect(await told(def, { ...query, from: null }), 'an open start').toEqual(
      wanted(READERS[reader]),
    );
    expect(await told(def, { ...query, costCenterId: CENTRE }), 'of the cost centre').toEqual(
      wanted(expectedOfCentre(reader)),
    );
  });
});
