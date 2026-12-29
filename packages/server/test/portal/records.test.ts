// What a portal user reads (T20BS05b; docs/design/part-20.md 4.3, 5.2): `portal.config`,
// `portal.records.*` and the label of `portal.me`, called over HTTP on the portal host as people of
// two companies of one tenant. The portal role reads the account the user stands for and, through
// the link (`via`), its invoices; the margin of an invoice and the credit of an account are hidden.
// Each case runs in a tenant of each records layout (`setRecordStorage`), as the store's own tests
// do. Tenants of this file only.
import type { ConfigObject } from '@erp/config';
import { effectiveConfig, toSchemaView } from '@erp/config';
import { commitVersion, loadConfigInput } from '@erp/config/server';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { createRecordStore, type RecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// The table of the layout the tenant is on, inside its transaction.
import { jsonRecordTable } from '../../../records/src/store/get.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { portalApp, portalSignIn, seedPortalUser } from '../../src/testing.ts';
import { callAs } from '../isolation/api.ts';
import { overrideFeatures } from '../permissions/support.ts';

const actor = { userId: null, staffId: null, requestId: 'portal-records-seed' };
type Body = Record<string, unknown>;
const en = (text: string) => ({ en: text });

const [ACCOUNT, NAME, CREDIT] = [newId(), newId(), newId()];
const [INVOICE, NO, AMOUNT, MARGIN, CUSTOMER_REF, PARTNER_REF] = [
  newId(),
  newId(),
  newId(),
  newId(),
  newId(),
  newId(),
];
/** Computed: stored and on read, over the amount, over the hidden margin, over another record. */
const [DOUBLE, GAIN, NOW_AMOUNT, NOW_MARGIN, NOW_PARTNER] = [
  newId(),
  newId(),
  newId(),
  newId(),
  newId(),
];
const [MEMO, SUBJECT] = [newId(), newId()];
const [CUSTOMER, CLERK] = [newId(), newId()];
const [PORTAL_PAGE, PORTAL_NAV, PORTAL_VIEW] = [newId(), newId(), newId()];
/** What the configuration has for members: a page, an item and a view for the clerk, and for all. */
const MEMBERS_ONLY = Array.from({ length: 6 }, () => newId()) as [
  string,
  string,
  string,
  string,
  string,
  string,
];
const [CLERK_PAGE, CLERK_NAV, CLERK_VIEW, OPEN_PAGE, OPEN_NAV, OPEN_VIEW] = MEMBERS_ONLY;

const entry = (id: string, kind: string, key: string, body: Body) =>
  ({ id, kind, key, rev: 1, body }) as unknown as ConfigObject;
const type = (id: string, key: string, labelFieldId: string) =>
  entry(id, 'record_type', key, {
    name: en(key),
    pluralName: en(key),
    storage: 'json',
    labelFieldId,
  });
const field = (id: string, typeId: string, key: string, more: Body = {}) =>
  entry(id, 'field', key, { typeId, name: en(key), order: 1, type: 'text', ...more });
const page = (id: string, key: string, more: Body) =>
  entry(id, 'page', key, {
    title: en(key),
    params: [],
    vars: [],
    root: { id: newId(), type: 'text', v: 1, settings: { text: en(key) } },
    ...more,
  });
const nav = (id: string, key: string, pageId: string, more: Body) =>
  entry(id, 'nav_item', key, { label: en(key), pageId, order: 1, ...more });
const view = (id: string, key: string, more: Body) =>
  entry(id, 'view', key, { name: en(key), typeId: INVOICE, ...more });
const number = (more: Body = {}) => ({ type: 'number', ...more });
const today = '0 * YEAR(TODAY())';
const link = { type: 'reference', targetTypeId: ACCOUNT };
const allow = { allow: true };
const linked = {
  v: 1,
  root: { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } },
};
const objects = [
  type(ACCOUNT, 'x_account', NAME),
  field(NAME, ACCOUNT, 'x_name'),
  field(CREDIT, ACCOUNT, 'x_credit', number()),
  type(INVOICE, 'x_invoice', NO),
  field(NO, INVOICE, 'x_no'),
  field(AMOUNT, INVOICE, 'x_amount', number()),
  field(MARGIN, INVOICE, 'x_margin', number()),
  field(CUSTOMER_REF, INVOICE, 'x_customer', link),
  field(PARTNER_REF, INVOICE, 'x_partner', link),
  field(DOUBLE, INVOICE, 'x_double', number({ computed: { formula: 'x_amount * 2' } })),
  field(GAIN, INVOICE, 'x_gain', number({ computed: { formula: 'x_margin * 2' } })),
  field(NOW_AMOUNT, INVOICE, 'x_now', number({ computed: { formula: `x_amount + ${today}` } })),
  field(
    NOW_MARGIN,
    INVOICE,
    'x_now_margin',
    number({ computed: { formula: `x_margin + ${today}` } }),
  ),
  field(
    NOW_PARTNER,
    INVOICE,
    'x_now_partner',
    number({ computed: { formula: `LEN(x_partner.x_name) + ${today}` } }),
  ),
  type(MEMO, 'x_memo', SUBJECT),
  field(SUBJECT, MEMO, 'x_subject'),
  entry(CUSTOMER, 'role', 'x_customers', {
    name: en('Customers'),
    audience: 'portal',
    grants: {},
    homePageId: PORTAL_PAGE,
    rules: {
      [ACCOUNT]: { read: { allow: true, when: linked }, fields: { [CREDIT]: 'hidden' } },
      [INVOICE]: {
        read: { allow: true, via: [{ field: CUSTOMER_REF }] },
        fields: { [MARGIN]: 'hidden' },
      },
    },
  }),
  entry(CLERK, 'role', 'x_clerk', {
    name: en('Back office'),
    grants: { customize: true },
    rules: { [ACCOUNT]: { read: allow }, [INVOICE]: { read: allow }, [MEMO]: { read: allow } },
  }),
  page(PORTAL_PAGE, 'x_portal_page', { roles: [CUSTOMER] }),
  page(CLERK_PAGE, 'x_clerk_page', { roles: [CLERK] }),
  page(OPEN_PAGE, 'x_open_page', {}),
  nav(PORTAL_NAV, 'x_portal_nav', PORTAL_PAGE, { roles: [CUSTOMER] }),
  nav(CLERK_NAV, 'x_clerk_nav', CLERK_PAGE, { roles: [CLERK] }),
  nav(OPEN_NAV, 'x_open_nav', OPEN_PAGE, {}),
  view(PORTAL_VIEW, 'x_portal_view', { roles: [CUSTOMER] }),
  view(CLERK_VIEW, 'x_clerk_view', { roles: [CLERK] }),
  view(OPEN_VIEW, 'x_open_view', {}),
];

/** A company of a tenant: its account, its two invoices and its portal user. */
interface Company {
  account: string;
  invoices: string[];
  cookie: string;
}
type Layout = 'legacy' | 'split';
interface World {
  tenantId: string;
  host: string;
  /** The store of the setup: everything, past every role. */
  system: RecordStore;
  one: Company;
  two: Company;
  memo: string;
}
const worlds = {} as Record<Layout, World>;
const app = portalApp();
const CREDIT_ONE = 710_001;
const MARGIN_ONE = 810_001;

/** A portal user who stands for a record, signed in; gives the cookie. */
async function signedIn(
  w: Pick<World, 'tenantId' | 'host'>,
  who: string,
  typeId: string,
  id: string,
  roleIds = [CUSTOMER],
) {
  // The tenants are built side by side: an address of its own in each, for the shared inbox.
  const email = `${who}@${w.host}`;
  await seedPortalUser({ tenantId: w.tenantId, email, record: { typeId, id }, roleIds });
  return (await portalSignIn(email, w.host)).cookie;
}

async function build(layout: Layout): Promise<World> {
  const tenant = await createTestTenant();
  await setRecordStorage(tenant.tenantId, layout);
  await overrideFeatures(tenant.tenantId, { 'views.core': true });
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 2, objects },
  });
  const system = createRecordStore({
    db,
    schema: toSchemaView(effectiveConfig(await loadConfigInput(tenant.tenantId, []))),
    policy: systemPolicy(),
    actor,
  });
  const base = { tenantId: tenant.tenantId, host: portalHostFor(tenant.subdomain), system };
  const make = async (typeId: string, values: Body) =>
    (await system.create(typeId, { values: values as never })).id;
  const one = await make(ACCOUNT, { [NAME]: 'Acme One', [CREDIT]: CREDIT_ONE });
  const two = await make(ACCOUNT, { [NAME]: 'Beta Two', [CREDIT]: 5 });
  const invoice = (no: string, of: string, partner: string, amount: number) =>
    make(INVOICE, {
      [NO]: no,
      [AMOUNT]: amount,
      [MARGIN]: MARGIN_ONE,
      [CUSTOMER_REF]: of,
      [PARTNER_REF]: partner,
    });
  // The second invoice of company one names company two, which that company may not read.
  const invoices = [
    await invoice('One A', one, one, 10),
    await invoice('One B', one, two, 20),
    await invoice('Two A', two, two, 400),
    await invoice('Two B', two, one, 800),
  ];
  return {
    ...base,
    one: {
      account: one,
      invoices: invoices.slice(0, 2),
      cookie: await signedIn(base, 'ann', ACCOUNT, one),
    },
    two: {
      account: two,
      invoices: invoices.slice(2),
      cookie: await signedIn(base, 'ben', ACCOUNT, two),
    },
    memo: await make(MEMO, { [SUBJECT]: 'Internal memo' }),
  };
}

beforeAll(async () => {
  [worlds.legacy, worlds.split] = await Promise.all([build('legacy'), build('split')]);
}, 60_000);
afterAll(async () => {
  for (const w of Object.values(worlds)) await purgeTenant(w.tenantId);
});

const eq = (left: unknown, right: unknown) => ({ v: 1, root: { op: 'eq', left, right } });
const count = [{ fn: 'count' }];

describe.each<Layout>(['legacy', 'split'])('in the %s layout', (layout) => {
  const world = () => worlds[layout];
  const call = (cookie: string, procedure: string, input?: unknown) =>
    callAs(app, { host: world().host, cookie }, `portal.${procedure}`, input);
  const ok = async <T = unknown>(cookie: string, procedure: string, input?: unknown) => {
    const answer = await call(cookie, procedure, input);
    expect(answer.status, `${procedure} ${JSON.stringify(answer.data)}`).toBe(200);
    // `callAs` gives the whole body of an answer that is null.
    const { data } = answer as { data: { json?: null } | null };
    return (data?.json === null ? null : data) as T;
  };
  interface Rows {
    rows: { id: string; values: Record<string, unknown> }[];
  }
  const idsOf = async (cookie: string, input: Body) =>
    (await ok<Rows>(cookie, 'records.list', input)).rows.map((r) => r.id).sort();
  /** Each company as itself, with the other beside it. */
  const both = (): [Company, Company][] => [
    [world().one, world().two],
    [world().two, world().one],
  ];

  it('list and get show their own account and, through the link, its invoices only', async () => {
    for (const [mine, theirs] of both()) {
      expect(await idsOf(mine.cookie, { typeId: ACCOUNT })).toEqual([mine.account]);
      expect(await idsOf(mine.cookie, { typeId: INVOICE })).toEqual([...mine.invoices].sort());
      for (const [typeId, own, other] of [
        [ACCOUNT, [mine.account], [theirs.account]],
        [INVOICE, mine.invoices, theirs.invoices],
      ] as const) {
        for (const id of own) {
          expect(await ok(mine.cookie, 'records.get', { typeId, id })).toMatchObject({ id });
        }
        for (const id of [...other, newId()]) {
          expect(await ok(mine.cookie, 'records.get', { typeId, id })).toBeNull();
          const filter = eq({ field: 'id' }, { value: id });
          expect(await idsOf(mine.cookie, { typeId, filter })).toEqual([]);
        }
      }
      // By the link itself: the other company's id finds nothing, also not their own invoice.
      const of = (id: string) => eq({ field: CUSTOMER_REF }, { value: id });
      expect(await idsOf(mine.cookie, { typeId: INVOICE, filter: of(theirs.account) })).toEqual([]);
      expect(await idsOf(mine.cookie, { typeId: INVOICE, filter: of(mine.account) })).toHaveLength(
        2,
      );
    }
  });

  // Order 461: the caller's sort goes to the store as it is. The table holds microseconds and a row
  // shows milliseconds; a page that went on from the shown time repeated rows or left them out.
  it('pages of a list sorted by a time give each of their records once, in order', async () => {
    const { system, tenantId } = world();
    const { id: account } = await system.create(ACCOUNT, { values: { [NAME]: 'Gamma Three' } });
    const ids: string[] = [];
    for (let i = 0; i < 10; i++) {
      const values = { [NO]: `Three ${i}`, [CUSTOMER_REF]: account };
      ids.push((await system.create(INVOICE, { values })).id);
    }
    // Six of them as one batch write leaves them: with one time.
    const batch = ids.slice(2, 8);
    await commitChange(getTenantDb(tenantId), {
      actor,
      action: 'test.batch',
      object: { kind: 'type', id: INVOICE },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) =>
        tx.query(
          `update ${jsonRecordTable()} set created_at = now(), updated_at = now()
            where type_id = $1::uuid and id = any($2::uuid[])`,
          [INVOICE, batch],
        ),
      audit: () => ({}),
      events: () => [{ topic: 'record.updated', payload: {} }],
    });
    const cookie = await signedIn(world(), 'cleo', ACCOUNT, account);
    const [first, last] = [[...ids.slice(0, 2), ...ids.slice(8)], [...batch].sort()];
    for (const field of ['createdAt', 'updatedAt']) {
      for (const dir of ['asc', 'desc']) {
        const want = dir === 'asc' ? [...first, ...last] : [...last, ...[...first].reverse()];
        const got: string[] = [];
        let cursor: string | null = null;
        do {
          const page: Rows & { nextCursor: string | null } = await ok(cookie, 'records.list', {
            typeId: INVOICE,
            sort: [{ field, dir }],
            limit: 3,
            ...(cursor === null ? {} : { cursor }),
          });
          got.push(...page.rows.map((r) => r.id));
          cursor = page.nextCursor;
        } while (cursor !== null && got.length <= ids.length);
        expect(got, `${field} ${dir}`).toEqual(want);
      }
    }
  });

  it('totals count and sum their own records only', async () => {
    const { one, two } = world();
    for (const [company, sum] of [
      [one, 30],
      [two, 1200],
    ] as const) {
      const measures = [...count, { fn: 'sum', field: AMOUNT }];
      for (const more of [{}, { fresh: true }, { convert: { currency: 'SEK' } }]) {
        const query = { typeId: INVOICE, measures, ...more };
        expect(await ok(company.cookie, 'records.totals', query)).toEqual({
          groups: [{ key: null, values: [2, sum] }],
          truncated: false,
        });
      }
      const groupBy = { field: CUSTOMER_REF };
      expect(
        await ok(company.cookie, 'records.totals', { typeId: INVOICE, groupBy, measures: count }),
      ).toEqual({ groups: [{ key: company.account, values: [2] }], truncated: false });
    }
  });

  it('labels: a record they may not read, and one that never was, are both absent', async () => {
    const { one, two, memo } = world();
    const ids = [one.account, two.account, newId()];
    expect(await ok(one.cookie, 'records.labels', { typeId: ACCOUNT, ids })).toEqual({
      [one.account]: 'Acme One',
    });
    expect(
      await ok(one.cookie, 'records.labels', {
        typeId: INVOICE,
        ids: [...one.invoices, ...two.invoices],
      }),
    ).toEqual({ [one.invoices[0] as string]: 'One A', [one.invoices[1] as string]: 'One B' });
    // A type their roles do not read is no type for them (T20BS09b, MUST-3).
    const labels = { typeId: MEMO, ids: [memo] };
    expect((await call(one.cookie, 'records.labels', labels)).status).toBe(404);
  });

  it('computed: their own records, no field over a hidden one, and nothing of an unreadable input', async () => {
    const { one, two } = world();
    const [first, second] = one.invoices as [string, string];
    const ids = [...one.invoices, ...two.invoices, newId()];
    // `partial` says that the role reads accounts under a condition, for a record it reads and for
    // one it does not alike (records' `loadNeeds`), so it does not tell which there are.
    const expected = {
      [first]: {
        [NOW_AMOUNT]: { value: 10, partial: false },
        [NOW_PARTNER]: { value: 'Acme One'.length, partial: true },
      },
      [second]: {
        [NOW_AMOUNT]: { value: 20, partial: false },
        [NOW_PARTNER]: { value: 0, partial: true },
      },
    };
    expect(await ok(one.cookie, 'records.computed', { typeId: INVOICE, ids })).toEqual(expected);
    // Asked for by name, a hidden computed field is like one that never was.
    for (const fieldId of [NOW_MARGIN, GAIN, MARGIN, newId()]) {
      const answer = await ok(one.cookie, 'records.computed', {
        typeId: INVOICE,
        ids: one.invoices,
        fieldIds: [fieldId],
      });
      expect(answer, fieldId).toEqual({ [first]: {}, [second]: {} });
    }
  });

  it('a hidden field is in no row, and refused in a filter, a sort and a total like an unknown one', async () => {
    const { one } = world();
    const list = await ok<Rows>(one.cookie, 'records.list', { typeId: INVOICE });
    const got = await ok(one.cookie, 'records.get', { typeId: INVOICE, id: one.invoices[0] });
    const account = await ok(one.cookie, 'records.get', { typeId: ACCOUNT, id: one.account });
    for (const row of list.rows) expect(Object.keys(row.values)).toContain(DOUBLE);
    const shown = JSON.stringify([list, got, account]);
    for (const secret of [MARGIN, GAIN, NOW_MARGIN, CREDIT, MARGIN_ONE, 2 * MARGIN_ONE, CREDIT_ONE])
      expect(shown).not.toContain(String(secret));

    const uses: [string, (id: string) => Body][] = [
      ['records.list', (id) => ({ filter: eq({ field: id }, { value: MARGIN_ONE }) })],
      ['records.list', (id) => ({ sort: [{ field: id, dir: 'asc' }] })],
      ['records.totals', (id) => ({ measures: [{ fn: 'sum', field: id }] })],
      ['records.totals', (id) => ({ measures: count, groupBy: { field: id } })],
      [
        'records.totals',
        (id) => ({ measures: count, filter: eq({ field: id }, { value: MARGIN_ONE }) }),
      ],
    ];
    for (const [procedure, use] of uses) {
      const unknown = newId();
      const ofUnknown = JSON.stringify(
        await call(one.cookie, procedure, { typeId: INVOICE, ...use(unknown) }),
      );
      expect(ofUnknown).toContain('"status":422');
      for (const hidden of [MARGIN, GAIN]) {
        const answer = await call(one.cookie, procedure, { typeId: INVOICE, ...use(hidden) });
        const text = JSON.stringify(answer).replaceAll(hidden, unknown);
        expect(text, `${procedure} ${hidden}`).toBe(ofUnknown);
      }
      // The control: the same use of a field they see.
      await ok(one.cookie, procedure, { typeId: INVOICE, ...use(AMOUNT) });
    }
  });

  it('a type their roles do not read is no type, whatever it holds', async () => {
    const { one, memo } = world();
    const refused = async (procedure: string, input: Body) => {
      const { status, data } = await call(one.cookie, procedure, { typeId: MEMO, ...input });
      expect(status, procedure).toBe(404);
      expect(JSON.stringify(data)).not.toContain('Internal memo');
      expect(data).toEqual((await call(one.cookie, procedure, { typeId: newId(), ...input })).data);
      return data;
    };
    await refused('records.list', {});
    await refused('records.totals', { measures: count });
    expect(await refused('records.get', { id: memo })).toEqual(
      await refused('records.get', { id: newId() }),
    );
    await refused('records.computed', { ids: [memo] });
  });

  it('variables and page values that name user.portalRecord change nothing', async () => {
    const { one, two } = world();
    const other = two.account;
    const named = { 'user.portalRecord': other, portalRecord: other, user: other };
    const scope = { vars: named, page: named };
    for (const typeId of [ACCOUNT, INVOICE]) {
      expect(await ok(one.cookie, 'records.list', { typeId, scope })).toEqual(
        await ok(one.cookie, 'records.list', { typeId }),
      );
      expect(await ok(one.cookie, 'records.totals', { typeId, measures: count, scope })).toEqual(
        await ok(one.cookie, 'records.totals', { typeId, measures: count }),
      );
    }
    // Used in the filter, the variable is a value like any other, and the role still decides.
    for (const name of ['vars.portalRecord', 'page.portalRecord']) {
      const filter = eq({ field: 'id' }, { var: name });
      expect(await idsOf(one.cookie, { typeId: ACCOUNT, filter, scope })).toEqual([]);
      const mine = { vars: { portalRecord: one.account }, page: { portalRecord: one.account } };
      expect(await idsOf(one.cookie, { typeId: ACCOUNT, filter, scope: mine })).toEqual([
        one.account,
      ]);
    }
    // A query cannot name the role variable itself.
    const filter = eq({ field: 'id' }, { var: 'user.portalRecord' });
    expect((await call(one.cookie, 'records.list', { typeId: ACCOUNT, filter })).status).toBe(400);
  });

  it('portal.me names the record as its user may read it: readable, unreadable, removed, type gone', async () => {
    const w = world();
    const recordOf = async (cookie: string) => (await ok<{ record: unknown }>(cookie, 'me')).record;
    expect(await recordOf(w.one.cookie)).toEqual({
      typeId: ACCOUNT,
      id: w.one.account,
      label: 'Acme One',
    });
    // A type their roles do not read, and a user without any role.
    const memo = await signedIn(w, 'memo', MEMO, w.memo);
    expect(await recordOf(memo)).toEqual({ typeId: MEMO, id: w.memo, label: null });
    const bare = await signedIn(w, 'bare', ACCOUNT, w.one.account, []);
    expect(await recordOf(bare)).toEqual({ typeId: ACCOUNT, id: w.one.account, label: null });
    // A readable type, but a record outside what the role reads.
    const row = w.two.invoices[0] as string;
    const outside = await signedIn(w, 'outside', INVOICE, row);
    expect(await recordOf(outside)).toEqual({ typeId: INVOICE, id: row, label: null });
    const gone = newId();
    const typeless = await signedIn(w, 'typeless', gone, w.one.account);
    expect(await recordOf(typeless)).toEqual({ typeId: gone, id: w.one.account, label: null });

    const short = await w.system.create(ACCOUNT, { values: { [NAME]: 'Short lived' } });
    const cara = await signedIn(w, 'cara', ACCOUNT, short.id);
    expect(await recordOf(cara)).toMatchObject({ label: 'Short lived' });
    await w.system.remove(ACCOUNT, short.id, { expectedVersion: short.version });
    expect(await recordOf(cara)).toEqual({ typeId: ACCOUNT, id: short.id, label: null });
  });

  it('the configuration names no page, item, view or role of members', async () => {
    interface Config {
      pages: { id: string }[];
      navigation: { id: string }[];
      views: { id: string }[];
      roles: { id: string }[];
      heldRoleIds: string[];
      recordTypes: { id: string; fields: { id: string }[] }[];
      grants: Record<string, boolean>;
    }
    const config = await ok<Config>(world().one.cookie, 'config');
    expect(config.pages.map((p) => p.id)).toEqual([PORTAL_PAGE]);
    expect(config.navigation.map((n) => n.id)).toEqual([PORTAL_NAV]);
    expect(config.views.map((v) => v.id)).toEqual([PORTAL_VIEW]);
    expect(config.roles.map((r) => r.id)).toEqual([CUSTOMER]);
    expect(config.heldRoleIds).toEqual([CUSTOMER]);
    expect(Object.values(config.grants)).not.toContain(true);
    expect(config.recordTypes.map((t) => t.id).sort()).toEqual([ACCOUNT, INVOICE].sort());
    const text = JSON.stringify(config);
    for (const id of [...MEMBERS_ONLY, CLERK, MEMO, MARGIN, GAIN, NOW_MARGIN, CREDIT]) {
      expect(text).not.toContain(id);
    }
    expect(text).not.toMatch(/x_clerk|x_open|Back office|x_margin/);
  });

  it('without a session every read is refused', async () => {
    const { one } = world();
    const calls: [string, Body | undefined][] = [
      ['config', undefined],
      ['records.list', { typeId: ACCOUNT }],
      ['records.get', { typeId: ACCOUNT, id: one.account }],
      ['records.totals', { typeId: ACCOUNT, measures: count }],
      ['records.labels', { typeId: ACCOUNT, ids: [one.account] }],
      ['records.computed', { typeId: ACCOUNT, ids: [one.account] }],
    ];
    for (const [procedure, input] of calls) {
      const answer = await callAs(app, { host: world().host }, `portal.${procedure}`, input);
      expect(answer.status, procedure).toBe(401);
      await ok(one.cookie, procedure, input);
    }
  });
});
