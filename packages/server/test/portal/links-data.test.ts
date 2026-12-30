// What a public link reads (T20DS04c; docs/design/part-20.md 2.19, 4.3; permissions.md §5.9): its
// record, the lines tied to it and the files it holds, over HTTP on the portal host, and the
// configuration it is drawn with (T20DS04d): its page, nothing else. No other record, no id of a member,
// nothing of how much the company has. The role is one whose portal user reads every quote and the whole price list, so what a link is not shown is not
// shown because it is a link. Tenants of this file only.
import { contractToJson, type PortalProcedureMeta, portalContract } from '@erp/api-contract';
import { type ConfigObject, effectiveConfig, type ResolvedConfig, toSchemaView } from '@erp/config';
import { commitVersion, loadConfigInput } from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import {
  createRecordStore,
  type ListResult,
  type RecordRow,
  type RecordStore,
  recalcComputed,
  reconcileComputed,
  resetGuardLimits,
  setGuardLimits,
} from '@erp/records';
import { SYSTEM_FIELDS } from '@erp/records/model';
import { systemPolicy } from '@erp/records/system';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_DOWNLOAD_PATH, readLocalToken } from '../../src/adapters/object-store.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { newPortalToken } from '../../src/portal/session.ts';
import { portalApp, portalSignIn, seedPortalUser } from '../../src/testing.ts';
import { useLocalStore } from '../files/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { setLimits } from './limits-support.ts';
import { onTenant, seedFile, seedLink } from './link-rows.ts';

// `limits.enforce` absent leaves the mode to the environment: here it observes.
beforeEach(() => {
  vi.stubEnv('LIMITS_ENFORCE', '');
  useLocalStore();
});
afterEach(() => {
  resetGuardLimits();
  vi.unstubAllEnvs();
});

// ---------- the configuration ----------

type Body = Record<string, unknown>;
const system = { userId: null, staffId: null, requestId: 'portal-link-data-seed' };
const tag = newId().slice(-10);
const en = (text: string) => ({ en: text });
const entry = (id: string, kind: string, key: string, body: Body) =>
  ({ id, kind, key, rev: 1, body }) as unknown as ConfigObject;
const recordType = (id: string, key: string, labelFieldId: string) =>
  entry(id, 'record_type', key, {
    name: en(key),
    pluralName: en(key),
    storage: 'json',
    labelFieldId,
  });
const field = (typeId: string, key: string, more: Body = {}) =>
  entry(newId(), 'field', key, { typeId, name: en(key), order: 1, type: 'text', ...more });
const computed = (typeId: string, key: string, formula: string, more: Body = {}) =>
  field(typeId, key, { computed: { formula, ...more } });
const preset = (typeId: string, key: string, formula: string) =>
  field(typeId, key, { defaultValue: { formula } });
const reference = (targetTypeId: string) => ({ type: 'reference', targetTypeId, indexed: true });

const [QUOTE, LINE, PRICE] = [newId(), newId(), newId()];
const quote = {
  title: field(QUOTE, 'x_title'),
  total: field(QUOTE, 'x_total', { type: 'number' }),
  papers: field(QUOTE, 'x_papers', { type: 'attachment' }),
  secret: field(QUOTE, 'x_secret', { type: 'attachment' }),
  before: field(QUOTE, 'x_before', reference(QUOTE)),
  // Of no other record: a link is shown it.
  loud: computed(QUOTE, 'x_loud', 'UPPER(x_title)'),
};
const line = {
  text: field(LINE, 'x_text'),
  quote: field(LINE, 'x_quote', reference(QUOTE)),
  from: field(LINE, 'x_from', reference(QUOTE)),
  amount: field(LINE, 'x_amount', { type: 'number' }),
  // Computed on read, over the line's own quote.
  ofQuote: computed(LINE, 'x_of_quote', 'x_quote.x_title'),
};
/** Fields that name a member, by the type each is of. */
const naming = {
  [QUOTE]: [
    field(QUOTE, 'x_seller', { type: 'user' }),
    computed(QUOTE, 'x_owner_text', 'TEXT(owner)'),
    computed(QUOTE, 'x_by', '"by " & created_by'),
    preset(QUOTE, 'x_maker', 'TEXT(created_by)'),
    preset(QUOTE, 'x_me', 'TEXT(CURRENT_USER())'),
  ],
  [LINE]: [
    computed(LINE, 'x_quote_owner', 'TEXT(x_quote.owner)'),
    computed(LINE, 'x_kept_owner', 'TEXT(x_quote.owner)', { stored: true }),
  ],
};
const SELLER = naming[QUOTE]?.[0]?.id as string;
/** Stored fields made of another quote than the link's. */
const quoteBefore = computed(QUOTE, 'x_before_title', 'x_before.x_title', { stored: true });
const lineFrom = computed(LINE, 'x_from_title', 'x_from.x_title', { stored: true });
const price = { name: field(PRICE, 'x_name') };

const [VIEWER, SHARER, PAGE, SECOND] = [newId(), newId(), newId(), newId()];
const all = { allow: true };
const everything = { read: all, create: all, update: all, delete: all };
const role = (id: string, key: string, rules: Body, more: Body = {}) =>
  entry(id, 'role', key, { name: en(key), grants: {}, rules, ...more });
/** Every quote, their lines through them, every price. */
const viewerRules = {
  [QUOTE]: { read: all, fields: { [quote.secret.id]: 'hidden' } },
  [LINE]: { read: { allow: true, via: [{ field: line.quote.id }] } },
  [PRICE]: { read: all },
};
const lines = (more: Body = {}) => ({
  id: newId(),
  type: 'list',
  v: 1,
  settings: {
    typeId: LINE,
    columns: [{ field: line.text.id }],
    filter: {
      v: 1,
      root: { op: 'eq', left: { field: line.quote.id }, right: { var: 'page.quote' } },
    },
  },
  ...more,
});
/** What a link's page shows; stored with parts that a link is not told of (`configWith`). */
const shownBlocks = [
  { id: newId(), type: 'text', v: 1, settings: { text: en('Your quote') } },
  lines(),
];
const pageOf = (id: string, key: string, children: unknown[]) =>
  entry(id, 'page', key, {
    title: en(key),
    roles: [VIEWER],
    params: [{ name: 'quote', type: 'id', required: true }],
    vars: [],
    root: { id: newId(), type: 'text', v: 1, settings: { text: en(key) }, children },
  });
const linkPage = pageOf(PAGE, 'x_link_page', [
  ...shownBlocks.map((block) => ({
    ...block,
    on: { rowClick: { do: 'openPage', pageId: SECOND } },
  })),
  lines({ settings: { typeId: PRICE, columns: [{ field: price.name.id }] } }),
  lines({ visibleWhen: { v: 1, root: { op: 'empty', arg: { field: 'ownerId' } } } }),
]);
const secondPage = pageOf(SECOND, 'x_second_page', [lines()]);
const configWith = (
  rules: Body,
  pages: ConfigObject[] = [linkPage, secondPage],
): ConfigObject[] => [
  recordType(QUOTE, 'x_quote', quote.title.id),
  ...Object.values(quote),
  quoteBefore,
  recordType(LINE, 'x_line', line.text.id),
  ...Object.values(line),
  lineFrom,
  ...Object.values(naming).flat(),
  recordType(PRICE, 'x_price', price.name.id),
  ...Object.values(price),
  role(SHARER, 'x_sharer', { [QUOTE]: everything, [LINE]: everything, [PRICE]: everything }),
  role(VIEWER, 'x_viewer', rules, { audience: 'portal' }),
  ...pages,
];

// ---------- a workspace with three quotes ----------

interface Quote {
  id: string;
  title: string;
  lines: string[];
  paper: string;
  secret: string;
}
interface Workspace {
  tenantId: string;
  host: string;
  db: TenantDb;
  /** The member who made every record and every link. */
  member: string;
  /** The quotes in the order they were made; the links of most cases show the middle one. */
  older: Quote;
  mine: Quote;
  newer: Quote;
  price: string;
}
const tenants: string[] = [];
async function workspace(
  features: Record<string, boolean> = {},
  rules: Body = viewerRules,
): Promise<Workspace> {
  const tenant = await createTestTenant();
  const { tenantId } = tenant;
  tenants.push(tenantId);
  const db = getTenantDb(tenantId);
  await commitVersion(db, system, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 2, objects: configWith(rules) },
  });
  await overrideFeatures(tenantId, {
    portal: true,
    'portal.links': true,
    'files.attachments': true,
    ...features,
  });
  // What a link reads is judged here, not how often it may.
  const often = 10_000;
  await setLimits(tenantId, {
    'rate.perLink': often,
    'rate.links': often,
    'rate.linksTenant': often,
  });
  await onTenant(
    tenantId,
    'insert into tenant.portal_settings (tenant_id, enabled) values ($1::uuid, true)',
    [],
  );
  const member = newId();
  await setUserRoles(db, system, member, [SHARER]);
  const schema = toSchemaView(effectiveConfig(await loadConfigInput(tenantId, [])));
  const store: RecordStore = createRecordStore({
    db,
    schema,
    policy: systemPolicy(),
    actor: { ...system, userId: member },
    actorOrgUnitId: null,
  });
  const create = async (typeId: string, values: Body) =>
    (await store.create(typeId, { values: values as never })).id;
  const quotes: Quote[] = [];
  for (const name of ['Older', 'Mine', 'Newer']) {
    const title = `${name} quote`;
    const [paper, secret] = [
      await seedFile(tenantId, `${name}-paper.txt`, member),
      await seedFile(tenantId, `${name}-secret.txt`, member),
    ];
    const id = await create(QUOTE, {
      [quote.title.id]: title,
      [quote.total.id]: 100,
      [quote.papers.id]: [paper],
      [quote.secret.id]: [secret],
      [SELLER]: member,
      ...(quotes[0] ? { [quote.before.id]: quotes[0].id } : {}),
    });
    quotes.push({ id, title, lines: [], paper, secret });
  }
  const [older, mine, newer] = quotes as [Quote, Quote, Quote];
  // The lines of the quotes in turn, so that a place among them stands between lines of others.
  for (const n of [1, 2]) {
    for (const of of quotes) {
      const values = {
        [line.text.id]: `${of.title}, line ${n}`,
        [line.quote.id]: of.id,
        [line.from.id]: newer.id,
        [line.amount.id]: n,
      };
      of.lines.push(await create(LINE, values));
    }
  }
  const priceId = await create(PRICE, { [price.name.id]: 'A price of the list' });
  // Every stored field gets its value and is ready, as the background job leaves it.
  await reconcileComputed({ db, schema });
  for (const typeId of [QUOTE, LINE]) {
    while ((await recalcComputed({ db, schema }, { typeId, limit: 100 })).more);
  }
  const host = portalHostFor(tenant.subdomain);
  return { tenantId, host, db, member, older, mine, newer, price: priceId };
}

/** A link to the quote through `VIEWER`, on `PAGE` unless another page is named; its token. */
async function linkTo(
  w: Workspace,
  recordId: string,
  pageId = PAGE,
): Promise<{ id: string; token: string }> {
  const token = newPortalToken();
  const row = { typeId: QUOTE, recordId, roleId: VIEWER, pageId, paramName: 'quote' };
  return { id: await seedLink(w.tenantId, w.member, { ...row, token }), token };
}
async function signedIn(w: Workspace, who: string): Promise<{ cookie: string }> {
  const email = `${who}-${tag}@portal-link-data.test`;
  await seedPortalUser({ tenantId: w.tenantId, email, name: 'Visitor', roleIds: [VIEWER] });
  return portalSignIn(email, w.host);
}

// ---------- calls ----------

const app = portalApp();
let w: Workspace;
let token: string;
let session: { cookie: string };

type Answer = { status: number; data: unknown };
type Ask = (procedure: string, input?: unknown) => Promise<Answer>;
const byLink =
  (its: string, on = w): Ask =>
  (procedure, input) =>
    app.asLink(its, on.host).call(`portal.${procedure}`, input);
const link: Ask = (procedure, input) => byLink(token)(procedure, input);
const visitor: Ask = (procedure, input) =>
  app.as(session, w.host).call(`portal.${procedure}`, input);
/** The data of an answer that is one. */
async function read<T>(ask: Ask, procedure: string, input?: unknown): Promise<T> {
  const { status, data } = await ask(procedure, input);
  expect(status, `${procedure} ${JSON.stringify(data)}`).toBe(200);
  return data as T;
}
const rowsOf = async (ask: Ask, typeId: string, more: Body = {}) =>
  (await read<ListResult>(ask, 'records.list', { typeId, ...more })).rows;
const idsOf = async (ask: Ask, typeId: string, more: Body = {}) =>
  (await rowsOf(ask, typeId, more)).map((row) => row.id);
const compare = (op: string, fieldId: string, value: unknown) => ({
  v: 1,
  root: { op, left: { field: fieldId }, right: { value } },
});
const count = [{ fn: 'count' }];

/** Every way a query names a field, by the procedure it is of. */
const uses: [string, string, (fieldId: string) => Body][] = [
  ['records.list', 'filter', (f) => ({ filter: compare('ne', f, 'x') })],
  [
    'records.list',
    'the other side of a filter, deep in it',
    (f) => ({
      filter: {
        v: 1,
        root: {
          op: 'or',
          args: [
            {
              op: 'not',
              arg: { op: 'in', left: { value: 'x' }, right: [{ value: 'x' }, { field: f }] },
            },
          ],
        },
      },
    }),
  ],
  [
    'records.list',
    'empty',
    (f) => ({ filter: { v: 1, root: { op: 'empty', arg: { field: f } } } }),
  ],
  ['records.list', 'sort', (f) => ({ sort: [{ field: f, dir: 'asc' }] })],
  ['records.totals', 'filter', (f) => ({ measures: count, filter: compare('ne', f, 'x') })],
  ['records.totals', 'group', (f) => ({ measures: count, groupBy: { field: f } })],
  [
    'records.totals',
    'second group',
    (f) => ({
      measures: count,
      groupBy: { field: 'createdAt', period: 'day' },
      thenBy: { field: f },
    }),
  ],
  ['records.totals', 'measure', (f) => ({ measures: [{ fn: 'sum', field: f }] })],
];
/** Asks for the field in each of these ways; each is refused as a field that never was. */
async function expectUnknown(typeId: string, fieldIds: readonly string[]): Promise<void> {
  for (const [procedure, way, use] of uses) {
    const ask = async (fieldId: string) => {
      const { status, data } = await link(procedure, { typeId, ...use(fieldId) });
      return { status, text: JSON.stringify(data).replaceAll(fieldId, '<field>') };
    };
    const never = await ask(newId());
    expect(never.status, way).toBe(422);
    expect(never.text, way).toContain('unknown_field');
    for (const fieldId of fieldIds) {
      expect(await ask(fieldId), `${procedure}, ${way}: ${fieldId}`).toEqual(never);
    }
  }
}

beforeAll(async () => {
  w = await workspace();
  token = (await linkTo(w, w.mine.id)).token;
  session = await signedIn(w, 'visitor');
}, 60_000);
afterAll(async () => {
  for (const id of tenants) await purgeTenant(id);
});

describe('the records of a link', () => {
  it('a link sees its record only', async () => {
    const { older, mine, newer } = w;
    const others = [older, newer];
    // The premise: a portal user with the same role reads all three and their lines.
    expect(await idsOf(visitor, QUOTE)).toEqual([older.id, mine.id, newer.id]);
    expect(await idsOf(visitor, LINE)).toHaveLength(6);

    expect(await idsOf(link, QUOTE)).toEqual([mine.id]);
    const own = await read<RecordRow>(link, 'records.get', { typeId: QUOTE, id: mine.id });
    expect(own).toMatchObject({ id: mine.id, values: { [quote.title.id]: mine.title } });
    expect((await idsOf(link, LINE)).sort()).toEqual([...mine.lines].sort());
    for (const id of mine.lines) {
      expect(await read(link, 'records.get', { typeId: LINE, id })).toMatchObject({ id });
    }

    // Another quote and its line answer as what never was.
    for (const other of others) {
      for (const [typeId, id] of [
        [QUOTE, other.id],
        [LINE, other.lines[0]],
      ] as const) {
        const never = await link('records.get', { typeId, id: newId() });
        expect(never.status).toBe(200);
        expect(await link('records.get', { typeId, id })).toEqual(never);
        expect(await idsOf(link, typeId, { filter: compare('eq', 'id', id) })).toEqual([]);
      }
      expect(
        await idsOf(link, QUOTE, { filter: compare('eq', quote.title.id, other.title) }),
      ).toEqual([]);
      expect(await idsOf(link, LINE, { filter: compare('eq', line.quote.id, other.id) })).toEqual(
        [],
      );
    }
    for (const dir of ['asc', 'desc']) {
      expect(await idsOf(link, QUOTE, { sort: [{ field: quote.title.id, dir }] })).toEqual([
        mine.id,
      ]);
    }

    const totals = (typeId: string, more: Body) =>
      read<{ groups: unknown[] }>(link, 'records.totals', { typeId, measures: count, ...more });
    expect((await totals(QUOTE, {})).groups).toEqual([{ key: null, values: [1] }]);
    expect((await totals(QUOTE, { groupBy: { field: quote.title.id } })).groups).toEqual([
      { key: mine.title, values: [1] },
    ]);
    const sum = [{ fn: 'sum', field: line.amount.id }];
    expect((await totals(LINE, { measures: sum })).groups).toEqual([{ key: null, values: [3] }]);
    expect((await totals(LINE, { groupBy: { field: line.quote.id } })).groups).toEqual([
      { key: mine.id, values: [2] },
    ]);

    const ids = [older.id, mine.id, newer.id];
    expect(await read(link, 'records.labels', { typeId: QUOTE, ids })).toEqual({
      [mine.id]: mine.title,
    });
    expect(await read(link, 'records.computed', { typeId: QUOTE, ids })).toEqual({ [mine.id]: {} });
    const lines = [older, mine, newer].flatMap((q) => q.lines);
    expect(await read(link, 'records.labels', { typeId: LINE, ids: lines })).toEqual(
      Object.fromEntries(mine.lines.map((id, n) => [id, `${mine.title}, line ${n + 1}`])),
    );
    // `partial` says that the caller reads quotes by a rule with a condition, not that one was left out.
    const of = { [line.ofQuote.id]: { value: mine.title, partial: true } };
    expect(await read(link, 'records.computed', { typeId: LINE, ids: lines })).toEqual(
      Object.fromEntries(mine.lines.map((id) => [id, of])),
    );
  });

  it("another subject's cursor shows no other record", async () => {
    const { older, mine, newer } = w;
    const page = async (ask: Ask, typeId: string, more: Body) =>
      read<ListResult>(ask, 'records.list', { typeId, ...more });
    // Of a session, which stands before the link's record, and at it.
    const first = await page(visitor, QUOTE, { limit: 1 });
    expect(first.rows.map((row) => row.id)).toEqual([older.id]);
    expect(await idsOf(link, QUOTE, { cursor: first.nextCursor })).toEqual([mine.id]);
    const second = await page(visitor, QUOTE, { limit: 2 });
    expect(await idsOf(link, QUOTE, { cursor: second.nextCursor })).toEqual([]);
    // The control: to the session it gives the rest.
    expect(await idsOf(visitor, QUOTE, { cursor: second.nextCursor })).toEqual([newer.id]);
    // Of another link, between the lines of both.
    const other = byLink((await linkTo(w, older.id)).token);
    const theirs = await page(other, LINE, { limit: 1 });
    expect(theirs.rows.map((row) => row.id)).toEqual(older.lines.slice(0, 1));
    const taken = await page(link, LINE, { cursor: theirs.nextCursor });
    expect(taken).toMatchObject({ nextCursor: null });
    expect(taken.rows.map((row) => row.id)).toEqual(mine.lines);
    expect(await idsOf(other, LINE, { cursor: theirs.nextCursor })).toEqual(older.lines.slice(1));
    // One of a list that names a member does not serve it either.
    const filter = compare('eq', 'createdBy', w.member);
    const { nextCursor } = await page(visitor, QUOTE, { limit: 1, filter });
    expect(nextCursor).not.toBeNull();
    for (const more of [{}, { filter }]) {
      expect(
        (await link('records.list', { typeId: QUOTE, cursor: nextCursor, ...more })).status,
      ).toBe(422);
    }
  });

  it('a role that reads the whole price list shows a link none of it', async () => {
    const readsOf = (typeId: string, id: string): [string, Body][] => [
      ['records.list', { typeId }],
      ['records.get', { typeId, id }],
      ['records.totals', { typeId, measures: count }],
      ['records.labels', { typeId, ids: [id] }],
      ['records.computed', { typeId, ids: [id] }],
      ['files.info', { typeId, recordId: id, fieldId: price.name.id }],
      ['files.download', { typeId, recordId: id, fieldId: price.name.id, fileId: newId() }],
    ];
    expect(await idsOf(visitor, PRICE)).toEqual([w.price]);
    for (const [i, [procedure, input]] of readsOf(PRICE, w.price).entries()) {
      const answer = await link(procedure, input);
      expect(answer, procedure).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
      // As for a type that never was.
      expect(answer, procedure).toEqual(await link(procedure, readsOf(newId(), w.price)[i]?.[1]));
    }
  });

  it('a publish that widens the role widens no link', async () => {
    const titled = { op: 'not', arg: { op: 'empty', arg: { field: quote.title.id } } };
    const own = await workspace(
      {},
      {
        [QUOTE]: { read: { allow: true, when: { v: 1, root: titled } } },
        [LINE]: viewerRules[LINE],
      },
    );
    const its = byLink((await linkTo(own, own.mine.id)).token, own);
    const seen = async () => [await idsOf(its, QUOTE), (await idsOf(its, LINE)).sort()];
    expect(await seen()).toEqual([[own.mine.id], [...own.mine.lines].sort()]);
    const publish = (version: number, rules: Body) =>
      commitVersion(own.db, system, {
        source: 'upgrade',
        expectedVersion: version,
        pins: [],
        doc: { schemaVersion: 2, objects: configWith(rules) },
      });
    // Every quote, more ways to a line, and the price list.
    const lines = { allow: true, via: [{ field: line.quote.id }, { field: line.from.id }] };
    await publish(1, { [QUOTE]: { read: all }, [LINE]: { read: lines }, [PRICE]: { read: all } });
    expect(await seen()).toEqual([[own.mine.id], [...own.mine.lines].sort()]);
    expect((await its('records.list', { typeId: PRICE })).status).toBe(404);
    // Every line, whatever its quote: nothing ties one to the record any more, so none is shown.
    await publish(2, { [QUOTE]: { read: all }, [LINE]: { read: all }, [PRICE]: { read: all } });
    expect(await idsOf(its, QUOTE)).toEqual([own.mine.id]);
    expect((await its('records.list', { typeId: LINE })).status).toBe(404);
    expect((await its('records.get', { typeId: LINE, id: own.mine.lines[0] })).status).toBe(404);
  });

  it('a stored field made of other records of the linked type is in no answer, filter or sort', async () => {
    const { older, mine, newer } = w;
    const hidden = [
      [QUOTE, quoteBefore.id, older, [mine.id]],
      [LINE, lineFrom.id, newer, mine.lines],
    ] as const;
    for (const [typeId, fieldId, other, ids] of hidden) {
      // The premise: the portal user of the same role reads the other quote's title in it.
      const theirs = await rowsOf(visitor, typeId);
      for (const id of ids) {
        expect(theirs.find((row) => row.id === id)?.values[fieldId]).toBe(other.title);
      }
      const answers = [
        await read(link, 'records.list', { typeId }),
        await read(link, 'records.get', { typeId, id: ids[0] }),
        await read(link, 'records.computed', { typeId, ids }),
        await read(link, 'records.computed', { typeId, ids, fieldIds: [fieldId] }),
      ];
      for (const answer of answers) {
        const text = JSON.stringify(answer);
        expect(text).toContain(ids[0]);
        expect(text).not.toContain(fieldId);
        expect(text).not.toContain(other.title);
      }
      await expectUnknown(typeId, [fieldId]);
    }
  });
});

describe('the configuration of a link', () => {
  const configOf = (ask: Ask) => read<ResolvedConfig>(ask, 'config');
  const typeIn = (config: ResolvedConfig, typeId: string) => {
    const type = config.recordTypes.find((t) => t.id === typeId);
    if (!type) throw new Error('no such type');
    return type;
  };

  it("a link's configuration holds its page only", async () => {
    const own = await linkTo(w, w.mine.id);
    const [config, theirs] = [await configOf(byLink(own.token)), await configOf(visitor)];
    // The premise: a portal user of the role is told of both pages, the price list and the role.
    expect(theirs.pages.map((page) => page.id)).toEqual([PAGE, SECOND]);
    expect(theirs.recordTypes.map((type) => type.id)).toEqual([LINE, PRICE, QUOTE]);
    expect(theirs.heldRoleIds).toEqual([VIEWER]);

    const { recordTypes, pages, navigation, roles, heldRoleIds, grants, ...more } = config;
    expect(more).toEqual({});
    expect([navigation, roles, heldRoleIds]).toEqual([[], [], []]);
    expect(Object.keys(grants)).toEqual(Object.keys(theirs.grants));
    expect(Object.values(grants)).not.toContain(true);
    const { roles: _roles, root, ...head } = linkPage.body as { roles: unknown; root: Body };
    expect(pages).toEqual([
      { id: PAGE, key: linkPage.key, ...head, root: { ...root, children: shownBlocks } },
    ]);

    // Of a type the link reads: the fields it is shown, and no more than reading.
    expect(recordTypes.map((type) => type.id)).toEqual([LINE, QUOTE]);
    const ofMembers = Object.values(naming).flat();
    const left = [quote.secret, quoteBefore, lineFrom, ...ofMembers].map((f) => f.id);
    for (const { id, fields, access, ...rest } of recordTypes) {
      const { fields: all, access: reading, ...same } = typeIn(theirs, id);
      expect({ id, ...rest }).toEqual(same);
      expect(fields).toEqual(all.filter((f) => !left.includes(f.id)));
      const no = { allow: false };
      expect(access).toEqual({
        read: reading.read,
        ...{ create: no, update: no, delete: no },
      });
    }

    const text = JSON.stringify(config);
    const { older, mine, newer, member } = w;
    const ids = [own.id, mine.id, older.id, newer.id, ...mine.lines, member, w.price, w.tenantId];
    for (const id of [...ids, ...left, SECOND, PRICE, price.name.id, VIEWER, SHARER, own.token]) {
      expect(text).not.toContain(id);
    }
    for (const name of ['ownerId', 'createdBy', 'updatedBy', 'x_second_page', 'x_price']) {
      expect(text).not.toContain(name);
    }
  });

  it('a stored field made of other records of the linked type is in no configuration', async () => {
    const [config, theirs] = [await configOf(link), await configOf(visitor)];
    for (const [typeId, { id, key }] of [
      [QUOTE, quoteBefore],
      [LINE, lineFrom],
    ] as const) {
      expect(typeIn(theirs, typeId).fields.map((f) => f.id)).toContain(id);
      expect(typeIn(config, typeId).fields.length).toBeGreaterThan(0);
      for (const name of [id, key]) expect(JSON.stringify(config)).not.toContain(name);
    }
  });

  it("a link's configuration and a session's never mix", async () => {
    const own = await workspace();
    const user = await signedIn(own, 'mixed');
    const [first, second] = [
      await linkTo(own, own.mine.id),
      await linkTo(own, own.newer.id, SECOND),
    ];
    const askers = (on: typeof app): Ask[] => [
      (procedure) => on.asLink(first.token, own.host).call(`portal.${procedure}`),
      (procedure) => on.as(user, own.host).call(`portal.${procedure}`),
      (procedure) => on.asLink(second.token, own.host).call(`portal.${procedure}`),
    ];
    /** What each is told in an app of its own; the three differ. */
    const alone = async () => {
      const told: ResolvedConfig[] = [];
      for (const n of [0, 1, 2]) told.push(await configOf(askers(portalApp())[n] as Ask));
      expect(told.map((c) => c.pages.map((page) => page.id))).toEqual([
        [PAGE],
        [PAGE, SECOND],
        [SECOND],
      ]);
      return told;
    };
    const together = async (on: typeof app, told: ResolvedConfig[]) => {
      for (const order of [
        [0, 1, 2],
        [2, 1, 0],
        [1, 0, 1, 2, 1],
      ]) {
        for (const n of order) expect(await configOf(askers(on)[n] as Ask)).toEqual(told[n]);
      }
      const all = await Promise.all([...askers(on), ...askers(on)].map(configOf));
      expect(all).toEqual([...told, ...told]);
    };
    const on = portalApp();
    const before = await alone();
    await together(on, before);
    // A publish between: the same app tells all three of the new version.
    const renamed = pageOf(PAGE, 'x_link_page', [lines(), lines()]);
    await commitVersion(own.db, system, {
      source: 'upgrade',
      expectedVersion: 1,
      pins: [],
      doc: { schemaVersion: 2, objects: configWith(viewerRules, [renamed, secondPage]) },
    });
    const after = await alone();
    expect(after[0]).not.toEqual(before[0]);
    expect(after[2]).toEqual(before[2]);
    await together(on, after);
  });
});

/** A workspace whose published pages and views are these from its second version on. */
async function workspaceWith(pages: ConfigObject[], features: Record<string, boolean> = {}) {
  const own = await workspace(features);
  await commitVersion(own.db, system, {
    source: 'upgrade',
    expectedVersion: 1,
    pins: [],
    doc: { schemaVersion: 2, objects: configWith(viewerRules, pages) },
  });
  return own;
}

describe('what narrows a block a link is not told of', () => {
  const configOf = (ask: Ask) => read<ResolvedConfig>(ask, 'config');
  const block = (type: string, settings: Body, more: Body = {}) => ({
    ...{ id: newId(), type, v: 2, settings },
    ...more,
  });
  const say = (text: string) => block('text', { text: en(text) }, { v: 1 });

  it('a list and a figure that name a view are no block of a link, and nothing tells of the view', async () => {
    const VIEW = newId();
    const view = entry(VIEW, 'view', 'x_open_lines', {
      name: en('Only the first'),
      typeId: LINE,
      roles: [VIEWER],
      filter: compare('eq', line.amount.id, 1),
      columns: [line.text.id],
    });
    const [list, figure] = [
      block('list', { typeId: LINE, columns: [], viewId: VIEW }),
      block('figure', { typeId: LINE, measure: { fn: 'count' }, viewId: VIEW }),
    ];
    const pages = [pageOf(PAGE, 'x_link_page', [...shownBlocks, list, figure]), view];
    const own = await workspaceWith(pages, { 'views.core': true });
    const user = await signedIn(own, 'viewing');
    const theirs = await configOf((procedure, input) =>
      app.as(user, own.host).call(`portal.${procedure}`, input),
    );
    // The premise: a portal user of the role is given both blocks and the view.
    expect(theirs.views?.map((v) => v.id)).toEqual([VIEW]);
    expect(theirs.pages[0]?.root.children).toHaveLength(4);

    const ask = byLink((await linkTo(own, own.mine.id)).token, own);
    const config = await configOf(ask);
    expect(config.pages[0]?.root.children).toEqual(shownBlocks);
    expect(config.views).toBeUndefined();
    for (const told of [VIEW, list.id, figure.id, 'viewId', 'x_open_lines', 'Only the first']) {
      expect(JSON.stringify(config)).not.toContain(told);
    }

    // No call reads a view: the API passes over a member it does not know, so the answer is that of
    // the link's policy, the same with the view, with an id of nothing, and without either.
    const plain = { typeId: LINE, filter: compare('eq', line.quote.id, own.mine.id) };
    for (const [procedure, input] of [
      ['records.list', plain],
      ['records.totals', { ...plain, measures: count }],
    ] as const) {
      const without = await ask(procedure, input);
      expect(without.status).toBe(200);
      for (const viewId of [VIEW, newId()]) {
        expect(await ask(procedure, { ...input, viewId }), procedure).toEqual(without);
      }
    }
    expect((await rowsOf(ask, LINE, { viewId: VIEW })).map((row) => row.id).sort()).toEqual(
      [...own.mine.lines].sort(),
    );
  });

  it('a tab of a feature that is off, or that no portal knows, is not told of', async () => {
    const tab = (id: string, feature?: string) => ({
      ...{ id, label: en(`Tab ${id}`) },
      ...(feature === undefined ? {} : { feature }),
    });
    const names = ['open', 'domains', 'views', 'files', 'none'];
    const tabs = block(
      'tabs',
      {
        // The tenant has `views.core` and `files.attachments`, but no portal is told of them.
        tabs: [
          tab('open'),
          tab('domains', 'portal.domains'),
          tab('views', 'views.core'),
          tab('files', 'files.attachments'),
          tab('none', 'x.none'),
        ],
        variable: 'tab',
      },
      { v: 1, slots: Object.fromEntries(names.map((name) => [name, [say(`In ${name}`)]])) },
    );
    const body = pageOf(PAGE, 'x_link_page', [tabs]);
    Object.assign(body, { body: { ...body.body, vars: [{ name: 'tab', type: 'text' }] } });
    const own = await workspaceWith([body], { 'views.core': true, 'portal.domains': true });
    const its = (await linkTo(own, own.mine.id)).token;
    /** In an app of its own, which has read no feature yet. */
    const told = async () => {
      const on = portalApp().asLink(its, own.host);
      const config = await configOf((procedure) => on.call(`portal.${procedure}`));
      const [left] = config.pages[0]?.root.children ?? [];
      const text = JSON.stringify(config);
      for (const name of names) {
        const shown = Object.hasOwn(left?.slots ?? {}, name);
        expect(text.includes(`Tab ${name}`), name).toBe(shown);
        expect(text.includes(`In ${name}`), name).toBe(shown);
      }
      return Object.keys(left?.slots ?? {});
    };
    expect(await told()).toEqual(['open', 'domains']);
    await overrideFeatures(own.tenantId, { 'portal.domains': false });
    expect(await told()).toEqual(['open']);
    await overrideFeatures(own.tenantId, { 'portal.domains': true });
    expect(await told()).toEqual(['open', 'domains']);
  });
});

describe('the files of a link', () => {
  const [PAPERS, SECRET] = [quote.papers.id, quote.secret.id];
  const at = (recordId: string, fieldId: string, fileId?: string) => ({
    typeId: QUOTE,
    recordId,
    fieldId,
    ...(fileId === undefined ? {} : { fileId }),
  });

  it('a link downloads only files of its record; after revocation no new address is given', async () => {
    const { mine, newer } = w;
    const revocable = await linkTo(w, mine.id);
    const its = byLink(revocable.token);
    const info = await read<{ files: Body[] }>(its, 'files.info', at(mine.id, PAPERS));
    expect(info.files).toEqual([
      {
        id: mine.paper,
        name: 'Mine-paper.txt',
        size: 10,
        contentType: 'text/plain',
        status: 'clean',
        createdAt: expect.any(String),
      },
    ]);
    const given = at(mine.id, PAPERS, mine.paper);
    const { url } = await read<{ url: string }>(its, 'files.download', given);
    expect(url.startsWith(LOCAL_DOWNLOAD_PATH)).toBe(true);
    expect(readLocalToken(url.slice(LOCAL_DOWNLOAD_PATH.length), 'download')).toMatchObject({
      tenantId: w.tenantId,
      fileId: mine.paper,
    });

    // Another tenant's, of the same types and fields.
    const other = await workspace();
    const never = await its('files.download', at(newId(), PAPERS, newId()));
    expect(never).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
    for (const [what, recordId, fieldId, fileId] of [
      ["another record's file", newer.id, PAPERS, newer.paper],
      ["another record's file through its own", mine.id, PAPERS, newer.paper],
      ["a hidden field's file", mine.id, SECRET, mine.secret],
      ["a hidden field's file through a shown field", mine.id, PAPERS, mine.secret],
      ["another tenant's file", other.mine.id, PAPERS, other.mine.paper],
      ["another tenant's file through its own record", mine.id, PAPERS, other.mine.paper],
    ] as const) {
      expect(await its('files.download', at(recordId, fieldId, fileId)), what).toEqual(never);
      if (recordId === mine.id && fieldId === PAPERS) continue;
      expect(await its('files.info', at(recordId, fieldId)), what).toEqual(never);
    }
    // The control: a portal user of the role reads the other quote, and so its file.
    expect((await visitor('files.download', at(newer.id, PAPERS, newer.paper))).status).toBe(200);

    await onTenant(
      w.tenantId,
      `update tenant.portal_links set revoked_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [revocable.id],
    );
    expect(await its('files.download', given)).toEqual(never);
    expect(await its('files.info', at(mine.id, PAPERS))).toEqual(never);
    // Another link to the record is not touched.
    expect((await link('files.download', given)).status).toBe(200);
  });

  it('without files.attachments a link downloads nothing, and still reads its record', async () => {
    const own = await workspace({ 'files.attachments': false });
    const its = byLink((await linkTo(own, own.mine.id)).token, own);
    for (const [procedure, input] of [
      ['files.info', at(own.mine.id, PAPERS)],
      ['files.download', at(own.mine.id, PAPERS, own.mine.paper)],
    ] as const) {
      expect(await its(procedure, input), procedure).toMatchObject({
        status: 404,
        data: { code: 'NOT_FOUND' },
      });
    }
    expect(await idsOf(its, QUOTE)).toEqual([own.mine.id]);
  });
});

describe('what a link is not told', () => {
  const members = ['ownerId', 'createdBy', 'updatedBy'];

  it("a link's rows name no member", async () => {
    const { mine, member } = w;
    const types = [
      [QUOTE, [mine.id]],
      [LINE, mine.lines],
    ] as const;
    for (const [typeId, ids] of types) {
      const named = (naming[typeId] ?? []).map((f) => f.id);
      // The premise: the member stands in the row, in the fields and in the values.
      const theirs = await read<RecordRow>(visitor, 'records.get', { typeId, id: ids[0] });
      expect(theirs).toMatchObject({ ownerId: member, createdBy: member, updatedBy: member });
      const shown = { ...theirs.values, ...(await computedOf(visitor, typeId, ids[0])) };
      for (const id of named) expect(JSON.stringify(shown[id]), id).toContain(member);

      const rows = [
        ...(await rowsOf(link, typeId)),
        ...(await Promise.all(
          ids.map((id) => read<RecordRow>(link, 'records.get', { typeId, id })),
        )),
      ];
      expect(rows).toHaveLength(ids.length * 2);
      for (const row of rows) {
        expect(row).toMatchObject({ ownerId: null, createdBy: null, updatedBy: null });
        for (const id of named) expect(Object.keys(row.values)).not.toContain(id);
      }
      const answers = [
        rows,
        await read(link, 'records.computed', { typeId, ids }),
        await read(link, 'records.computed', { typeId, ids, fieldIds: named }),
        await read(link, 'records.labels', { typeId, ids }),
        await read(link, 'me'),
        await read(link, 'linkOpen'),
      ];
      expect(JSON.stringify(answers)).not.toContain(member);
    }
  });

  it('a query of a link that names a member field is refused as one that names no field', async () => {
    // The three are all the system fields that hold a member.
    const ofMembers = Object.entries(SYSTEM_FIELDS).filter(([, { type }]) => type === 'user');
    expect(ofMembers.map(([name]) => name).sort()).toEqual([...members].sort());
    await expectUnknown(QUOTE, [...members, ...(naming[QUOTE] ?? []).map((f) => f.id)]);
    await expectUnknown(LINE, [...members, ...(naming[LINE] ?? []).map((f) => f.id)]);
    // The control: a portal user may name them, and a link the other system fields and any text.
    for (const name of members) {
      expect(await idsOf(visitor, QUOTE, { filter: compare('eq', name, w.member) })).toEqual([
        w.older.id,
        w.mine.id,
        w.newer.id,
      ]);
      const values = { scope: { vars: { field: name } } };
      const root = { op: 'ne', left: { field: quote.title.id }, right: { var: 'vars.field' } };
      expect(await idsOf(link, QUOTE, { ...values, filter: { v: 1, root } })).toEqual([w.mine.id]);
      const typed = compare('ne', quote.title.id, name);
      expect(await idsOf(link, QUOTE, { filter: typed })).toEqual([w.mine.id]);
    }
    for (const name of ['id', 'createdAt', 'updatedAt', 'version']) {
      const sort = [{ field: name, dir: 'asc' }];
      expect(await idsOf(link, QUOTE, { sort })).toEqual([w.mine.id]);
    }
  });

  it('a filtered list of a link on a large type answers and carries no notice', async () => {
    await onTenant(
      w.tenantId,
      `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
       values ($1::uuid, $2::uuid, 3, now())`,
      [QUOTE],
    );
    setGuardLimits({ slowFrom: 1, refuseFrom: 1_000 });
    const query = { typeId: QUOTE, filter: compare('eq', quote.title.id, w.mine.title) };
    const theirs = await read<ListResult>(visitor, 'records.list', query);
    expect(theirs.notice).toEqual({ code: 'INDEX_SUGGESTED', fields: [quote.title.id] });
    const { rows, ...rest } = await read<ListResult>(link, 'records.list', query);
    expect(rows.map((row) => row.id)).toEqual([w.mine.id]);
    expect(rest).toEqual({ nextCursor: null });
  });
});

/** The computed values of one record, without the rest of each. */
async function computedOf(ask: Ask, typeId: string, id = ''): Promise<Record<string, unknown>> {
  type Values = Record<string, Record<string, { value: unknown }>>;
  const answer = await read<Values>(ask, 'records.computed', { typeId, ids: [id] });
  return Object.fromEntries(Object.entries(answer[id] ?? {}).map(([key, v]) => [key, v.value]));
}

describe('two subjects', () => {
  it('answers for a link and for a session never mix', async () => {
    const { mine } = w;
    const reads: [string, Body | undefined][] = [
      ['me', undefined],
      ['config', undefined],
      ['records.list', { typeId: QUOTE }],
      ['records.list', { typeId: LINE }],
      ['records.get', { typeId: QUOTE, id: mine.id }],
      ['records.get', { typeId: LINE, id: mine.lines[0] }],
      ['records.totals', { typeId: QUOTE, measures: count }],
      ['records.labels', { typeId: QUOTE, ids: [mine.id, w.newer.id] }],
      ['records.computed', { typeId: LINE, ids: [mine.lines[0], w.newer.lines[0]] }],
    ];
    // Every procedure that answers records, whatever the contract gains.
    const metas = contractToJson(portalContract).procedures.filter(
      ({ meta }) => (meta as unknown as PortalProcedureMeta).access === 'session-or-link',
    );
    const covered = reads.map(([procedure]) => `portal.${procedure}`);
    const left = ['portal.linkOpen', 'portal.files.info', 'portal.files.download'];
    expect(new Set([...covered, ...left])).toEqual(new Set(metas.map(({ path }) => path)));

    // Each alone, in an app of its own.
    const alone = async (ask: (on: typeof app) => Ask) => {
      const on = portalApp();
      const answers: Answer[] = [];
      for (const [procedure, input] of reads) answers.push(await ask(on)(procedure, input));
      return answers;
    };
    const asLink =
      (on: typeof app): Ask =>
      (procedure, input) =>
        on.asLink(token, w.host).call(`portal.${procedure}`, input);
    const asUser =
      (on: typeof app): Ask =>
      (procedure, input) =>
        on.as(session, w.host).call(`portal.${procedure}`, input);
    const [ofLink, ofUser] = [await alone(asLink), await alone(asUser)];
    for (const [i, [procedure]] of reads.entries()) {
      expect(ofLink[i], procedure).not.toEqual(ofUser[i]);
    }
    // In turn, whoever comes first, and all at once.
    for (const order of [
      [asLink, asUser],
      [asUser, asLink],
    ]) {
      const on = portalApp();
      for (const [i, [procedure, input]] of reads.entries()) {
        for (const who of [...order, ...order]) {
          const wanted = who === asLink ? ofLink[i] : ofUser[i];
          expect(await who(on)(procedure, input), procedure).toEqual(wanted);
        }
      }
    }
    const on = portalApp();
    const both = await Promise.all(
      reads.flatMap(([procedure, input]) => [
        asLink(on)(procedure, input),
        asUser(on)(procedure, input),
      ]),
    );
    expect(both).toEqual(reads.flatMap((_, i) => [ofLink[i], ofUser[i]]));
  });
});
