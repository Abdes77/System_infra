// K1, part 15, US sales tax by a provider (track T15U, step T15US12; docs/design/part-15.md R7;
// Q15.139). A attacks, B is the victim; both have a US company of the same name, each with an account
// of its own. Case 1: the two tables. Case 2: the account's procedures with B's company. Case 3: what
// the provider is told, by which account. Case 4: whose rights a waiting draft is posted with. Cases 5
// and 6: a document of A that names a line, a company or a product of B, planted as the system. Case
// 7: the quotes of the day. Case 8: the payments of a US invoice. Cases 9 to 11: a person of A's portal
// and A's public links on invoices. The jobs have their generated cases in `isolation-jobs`, the
// procedures theirs in `isolation-inputs`. One world for the file; the provider is the fake over a
// folder of this file, behind a counter, and nothing calls Stripe.
import './faults.ts';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { commitVersion, getPublished, resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { documentWrite, must } from '../../../db/test/documents/support.ts';
import type { TaxCalcAnswer } from '../../src/adapters/tax-provider.ts';
import { setTaxProviderForTests } from '../../src/adapters/tax-provider-choice.ts';
import { fakeTaxProvider } from '../../src/adapters/tax-provider-fake.ts';
import { registerInvoicingJobs } from '../../src/invoicing/jobs.ts';
import { retryTaxWaits } from '../../src/jobs/invoicing-tax-retry.ts';
import { PORTAL_LINK_HEADER } from '../../src/portal/index.ts';
import { portalApp, portalSignIn, seedPortalUser, testApp } from '../../src/testing.ts';
import {
  fieldId,
  type Stored,
  storedInvoice,
  storedRows,
  TYPES,
  type TypeName,
  templateRole,
  valuesOf,
} from '../invoicing/support.ts';
import { ADDRESS, expectStoredBalance, USD, waitsOf } from '../invoicing/us-tax/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { seedLink } from '../portal/link-rows.ts';
import { type Answer, callAs } from './api.ts';
import { tenantRows } from './registry.ts';
import { changed, createWorld, fingerprint, leaksOf, type Tenant, type World } from './world.ts';

const seedActor = { userId: null, staffId: null, requestId: 'k1-part-15-us-tax' };
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
const NAME = 'K1 Twin Trading Inc';
const ACCOUNT = {
  a: 'acct_k1UsTaxTenantA01',
  a2: 'acct_k1UsTaxTenantA02',
  b: 'acct_k1UsTaxTenantB01',
};
/** The issue date: the provider takes only days near today, and the procedures use the real clock. */
const TODAY = new Date().toISOString().slice(0, 10);
const MINUTE = 60_000;

let w: World;
let store = '';
/** Every question to the provider: the account it was asked with, and all it was told. */
let asked: { what: 'calculate' | 'record' | 'reverse'; account: string; told: unknown }[] = [];
let down = false;
const UNAVAILABLE = { ok: false, kind: 'unavailable', detail: 'http_503' } as const;

/** A call as the owner of `t` on its own host. */
const as = (t: Tenant, path: string, input?: unknown) =>
  callAs(app, { host: t.ids.host, cookie: t.owner.cookie }, path, input);
const answered = async <T>(t: Tenant, path: string, input?: unknown): Promise<T> => {
  const res = await as(t, path, input);
  expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
};
/** A US company of `t` under the one name, registered in California, with `account`. */
async function american(t: Tenant, code: string, account: string): Promise<string> {
  const { id: legalEntityId } = await answered<{ id: string }>(t, 'money.entities.create', {
    code,
    name: NAME,
    baseCurrency: 'USD',
    country: 'US',
  });
  await answered(t, 'money.packs.apply', { legalEntityId });
  await answered(t, 'finance.tax.registrations.create', {
    legalEntityId,
    country: 'US',
    region: 'CA',
    scheme: 'us_sales_tax',
    validFrom: '2026-01-01',
  });
  await answered(t, 'finance.taxProvider.set', {
    legalEntityId,
    accountRef: account,
    expectedVersion: 0,
  });
  return legalEntityId;
}
type Values = Parameters<typeof valuesOf>[1];
const make = async (t: Tenant, type: TypeName, values: Values) =>
  (
    await answered<{ id: string }>(t, 'records.create', {
      typeId: TYPES[type],
      values: valuesOf(type, values),
    })
  ).id;
/** A draft of the company `seller` with one line of 100.00 USD for each of `lines`. */
async function draft(t: Tenant, seller: string, header: Values, lines: Values[] = [{}]) {
  const id = await make(t, 'invoice', { legal_entity: seller, issue_date: TODAY, ...header });
  const made: string[] = [];
  for (const [i, line] of lines.entries()) {
    const values = { invoice: id, position: i + 1, description: `${t.sentinel} line`, quantity: 1 };
    made.push(await make(t, 'line', { ...values, unit_price: USD(10_000), ...line }));
  }
  return { id, lines: made, line: made[0] as string };
}
const invoiceOf = (t: Tenant, id: string): Promise<Stored> => storedInvoice(t.ids.tenantId, id);
const post = async (t: Tenant, id: string, cookie = t.owner.cookie): Promise<Answer> => {
  const { version: expectedVersion } = await invoiceOf(t, id);
  const input = { id, expectedVersion, commandId: newId() };
  return callAs(app, { host: t.ids.host, cookie }, 'invoicing.documents.post', input);
};
const posted = async (t: Tenant, id: string): Promise<string> => {
  const res = await post(t, id);
  expect([res.status, JSON.stringify(res.data)]).toEqual([
    200,
    expect.not.stringContaining('waiting_tax_provider'),
  ]);
  await expectStoredBalance(t.ids.tenantId, id);
  return id;
};
/** Writes one column of a draft as the system does, whatever a person may write there. */
const plant = (
  t: Tenant,
  table: 'rt_invoice' | 'rt_invoice_line',
  id: string,
  column: 'customer_id' | 'product_id' | 'credits_line_id',
  value: string,
) =>
  inTenant(
    'admin',
    'tenant',
    t.ids.tenantId,
    async (c) => {
      await documentWrite(c, true);
      await must(
        c,
        `update tenant.${table} set ${column} = $2::uuid, version = version + 1 where id = $1::uuid`,
        [id, value],
      );
    },
    true,
  );
const unchangedB = async (before: Awaited<ReturnType<typeof fingerprint>>) =>
  expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);

/** Adds objects to the published configuration of `t`. */
async function publishTo(t: Tenant, objects: ConfigObject[]): Promise<void> {
  const published = await getPublished(t.db);
  if (!published) throw new Error('nothing is published');
  await commitVersion(t.db, seedActor, {
    source: 'upgrade',
    expectedVersion: published.version,
    pins: published.pins,
    doc: { ...published.doc, objects: [...published.doc.objects, ...objects] },
  });
}
const object = (id: string, kind: string, key: string, body: Record<string, unknown>) =>
  ({ id, kind, key, rev: 1, body }) as unknown as ConfigObject;

// ---------- the configuration of the portal ----------

/** The fields that are between the company and its tax provider: the portal shows them to nobody. */
const INTERNAL = ['tax_state', 'tax_calculation_ref', 'tax_account_ref', 'tax_transaction_ref'].map(
  (key) => fieldId('invoice', key),
);
const PORTAL = {
  /** The invoices of the customer they stand for, drafts too, as the rule says nothing of them. */
  customer: { role: newId(), page: newId() },
  /** The same without drafts. */
  settled: { role: newId(), page: newId() },
  /** Every invoice, with its lines and taxes: what a link narrows to its own. */
  invoice: { role: newId(), page: newId() },
};
/** A role that exists in B alone and may do in B whatever its admin may. */
const ROLE_OF_B = newId();
const ofRecord = { op: 'eq', left: { field: fieldId('invoice', 'customer') } };
const isTheirs = { ...ofRecord, right: { var: 'user.portalRecord' } };
const noDraft = {
  op: 'ne',
  left: { field: fieldId('invoice', 'status') },
  right: { value: 'draft' },
};
const when = (root: unknown) => ({ allow: true, when: { v: 1, root } });
const throughInvoice = (type: 'line' | 'tax') => ({
  read: { allow: true, via: [{ field: fieldId(type, 'invoice') }] },
});
const portalObjects = (
  [
    ['customer', when(isTheirs), true],
    ['settled', when({ op: 'and', args: [isTheirs, noDraft] }), true],
    ['invoice', { allow: true }, false],
  ] as const
).flatMap(([name, read, ofCompany]) => {
  const { role, page } = PORTAL[name];
  const self = { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } };
  // Says nothing of the internal fields, as a role a workspace has from before they came.
  const rules = {
    [TYPES.invoice]: { read },
    [TYPES.line]: throughInvoice('line'),
    [TYPES.tax]: throughInvoice('tax'),
    ...(ofCompany ? { [TYPES.company]: { read: when(self) } } : {}),
  };
  const columns = [fieldId('invoice', 'total'), ...INTERNAL].map((field) => ({ field }));
  const list = { id: newId(), type: 'list', v: 1, settings: { typeId: TYPES.invoice, columns } };
  const root = { id: newId(), type: 'text', v: 1, settings: { text: { en: name } } };
  return [
    object(role, 'role', `x_k1_us_${name}`, {
      name: { en: name },
      audience: 'portal',
      grants: {},
      rules,
    }),
    object(page, 'page', `x_k1_us_page_${name}`, {
      title: { en: name },
      roles: [role],
      params: [{ name: 'item', type: 'id', required: true }],
      vars: [],
      root: { ...root, children: [list] },
    }),
  ];
});

// ---------- the setup ----------

/** A's company, one more with another account, and what B has. */
const a = { seller: '', second: '' };
const b = { seller: '', company: '', product: '', open: '', draft: '', line: '', payment: '' };

beforeAll(async () => {
  store = await mkdtemp(join(tmpdir(), 'k1-us-tax-'));
  const fake = fakeTaxProvider({ dir: store });
  const heard = <T>(
    what: (typeof asked)[number]['what'],
    account: string,
    told: unknown,
    say: () => Promise<T>,
  ) => {
    asked.push({ what, account, told });
    return down ? Promise.resolve(UNAVAILABLE) : say();
  };
  setTaxProviderForTests({
    provider: 'fake',
    calculate: (account, r): Promise<TaxCalcAnswer> =>
      heard('calculate', account, r, () => fake.calculate(account, r)),
    recordTransaction: (account, r) =>
      heard('record', account, r, () => fake.recordTransaction(account, r)),
    reverseTransaction: (account, r) =>
      heard('reverse', account, r, () => fake.reverseTransaction(account, r)),
  });
  w = await createWorld(app);
  for (const t of [w.a, w.b]) {
    await overrideFeatures(t.ids.tenantId, {
      'invoicing.core': true,
      'finance.tax_provider': true,
    });
    const admin = templateRole('admin').id;
    await setUserRoles(t.db, seedActor, t.ids.ownerId, [w.shared.roleId, admin]);
  }
  await publishTo(w.a, portalObjects);
  const { id: _id, ...admin } = templateRole('admin');
  await publishTo(w.b, [
    object(ROLE_OF_B, 'role', 'x_k1_us_poster', { name: { en: 'Poster' }, ...admin }),
  ]);
  resetLoaderCaches();

  // First, so that a read that takes any account of A finds the wrong one.
  a.second = await american(w.a, 'K1TWIN2', ACCOUNT.a2);
  [a.seller, b.seller] = await Promise.all([
    american(w.a, 'K1TWIN', ACCOUNT.a),
    american(w.b, 'K1TWIN', ACCOUNT.b),
  ]);
  // Exempt, in a state of its own and with a class of its own: whatever of it counted would show.
  b.company = await make(w.b, 'company', {
    name: `${w.b.sentinel} buyer`,
    country: 'US',
    ...ADDRESS.CA,
    tax_exempt: true,
  });
  b.product = await make(w.b, 'product', {
    name: `${w.b.sentinel} product`,
    tax_class: 'software-as-a-service',
  });
  const sold = await draft(w.b, b.seller, { customer: b.company }, [{ product: b.product }]);
  b.open = await posted(w.b, sold.id);
  b.line = sold.line;
  b.draft = (await draft(w.b, b.seller, { customer: b.company })).id;
  b.payment = (
    await answered<{ id: string }>(w.b, 'invoicing.payments.record', paymentOf(w.b, b.open))
  ).id;
  asked = [];
}, 240_000);
afterAll(async () => {
  setTaxProviderForTests(null);
  resetJobs();
  await closeJobsHarness();
  await rm(store, { recursive: true, force: true });
});

const paymentOf = (t: Tenant, documentId: string) => ({
  documentId,
  paidOn: TODAY,
  amount: USD(500),
  method: 'bank',
  reference: `${t.sentinel} paid`,
  commandId: newId(),
});
/** A customer of A in California. */
const customerOfA = (name: string, values: Values = {}) =>
  make(w.a, 'company', {
    name: `${w.a.sentinel} ${name}`,
    country: 'US',
    ...ADDRESS.CA,
    ...values,
  });

// ---------- the account ----------

it('part 15 us-tax case 1: the two tables have a factory of rows and forced row security, by which B`s rows are not there for A', async () => {
  const tables = ['invoicing_tax_waits', 'tax_provider_accounts'];
  // `tables.test.ts` makes its cases of every table of this catalog, and needs the factory of each.
  for (const table of tables) expect(tenantRows, table).toHaveProperty(table);
  const secured = await withConn('migrator', 'tenant', (c) =>
    c.query(
      `select c.relname::text as name, c.relrowsecurity as enabled, c.relforcerowsecurity as forced,
              (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relkind in ('r', 'p') and c.relname = any($1::text[])
        order by 1`,
      [tables],
    ),
  );
  expect(secured).toEqual(
    tables.map((name) => ({ name, enabled: true, forced: true, policies: expect.any(Number) })),
  );
  for (const { policies } of secured) expect(policies).toBeGreaterThan(0);
  // As the server's own role: each tenant sees its accounts, and no other.
  const accounts = async (t: Tenant) =>
    (
      await t.db.read((tx) =>
        tx.query<{ ref: string }>(
          'select account_ref as ref from tenant.tax_provider_accounts where true order by 1',
        ),
      )
    ).map(({ ref }) => ref);
  expect(await accounts(w.a)).toEqual([ACCOUNT.a, ACCOUNT.a2]);
  expect(await accounts(w.b)).toEqual([ACCOUNT.b]);
});

it("part 15 us-tax case 2: finance.taxProvider.get and set in A with B's company answer as for a random id, and B's account stays", async () => {
  const before = await fingerprint(w.b);
  const set = (accountRef: string, expectedVersion: number) => ({ accountRef, expectedVersion });
  const calls: [string, Record<string, unknown>][] = [
    ['finance.taxProvider.get', {}],
    // The one that would be taken in B, a stale one, and the account B has already.
    ['finance.taxProvider.set', set('acct_k1TakenOver0001', 1)],
    ['finance.taxProvider.set', set('acct_k1TakenOver0001', 0)],
    ['finance.taxProvider.set', set(ACCOUNT.b, 1)],
  ];
  for (const [path, rest] of calls) {
    const random = await as(w.a, path, { legalEntityId: newId(), ...rest });
    expect(random, path).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
    for (const id of [b.seller, b.seller.toUpperCase(), w.b.ids.usEntityId, w.b.ids.entityId]) {
      const theirs = await as(w.a, path, { legalEntityId: id, ...rest });
      expect(theirs, `${path} ${JSON.stringify(rest)}`).toEqual(random);
    }
  }
  await unchangedB(before);
  // The control: each company of one name keeps its own account.
  for (const [t, legalEntityId, accountRef] of [
    [w.a, a.seller, ACCOUNT.a],
    [w.b, b.seller, ACCOUNT.b],
  ] as const) {
    expect(await answered(t, 'finance.taxProvider.get', { legalEntityId })).toMatchObject({
      accountRef,
      version: 1,
    });
  }
}, 30_000);

// ---------- what the provider is told ----------

const retry = (t: Tenant) =>
  retryTaxWaits(
    { db: t.db, tenantId: t.ids.tenantId, signal: new AbortController().signal },
    { adapter: null, now: () => new Date(Date.now() + 6 * MINUTE) },
  );
/** Runs the jobs of invoicing over the events of `t`. */
async function runJobs(t: Tenant): Promise<void> {
  resetJobs();
  registerInvoicingJobs();
  const ran = await runJobsUntilIdle({ tenantIds: [t.ids.tenantId] });
  expect(ran.filter((r) => r.tenantId !== t.ids.tenantId || r.outcome !== 'done')).toEqual([]);
}
/** Asks for the posting of `id` while the provider is down; the draft waits then. */
async function waiting(t: Tenant, id: string, cookie?: string): Promise<void> {
  down = true;
  try {
    const res = await post(t, id, cookie);
    expect([res.status, res.data]).toMatchObject([200, { status: 'waiting_tax_provider' }]);
  } finally {
    down = false;
  }
}
const lastWait = async (t: Tenant, id: string) => {
  const { state, last_issue: issue } = (await waitsOf(t.ids.tenantId, id)).at(-1) as Stored;
  return [state, issue];
};

it("part 15 us-tax case 3: a quote, a posting, a retry, a credit and the records of them in A use A's account alone, and tell no tenant, user or name", async () => {
  const before = await fingerprint(w.b);
  asked = [];
  const customer = await customerOfA('buyer');
  const quoted = (await draft(w.a, a.seller, { customer })).id;
  await answered(w.a, 'invoicing.documents.quote', { id: quoted });
  await posted(w.a, quoted);
  const late = (await draft(w.a, a.seller, { customer })).id;
  await waiting(w.a, late);
  await retry(w.a);
  expect(await lastWait(w.a, late)).toEqual(['done', '']);
  const { id: note } = await answered<{ id: string }>(w.a, 'invoicing.documents.credit', {
    id: quoted,
    commandId: newId(),
  });
  await runJobs(w.a);
  await posted(w.a, note);
  await runJobs(w.a);

  const kinds = asked.map(({ what }) => what).sort();
  expect(kinds).toEqual([
    ...['calculate', 'calculate', 'calculate', 'calculate'],
    ...['record', 'record', 'reverse'],
  ]);
  expect(new Set(asked.map(({ account }) => account))).toEqual(new Set([ACCOUNT.a]));
  for (const id of [quoted, late, note]) {
    const row = await invoiceOf(w.a, id);
    expect(row.tax_transaction_ref, id).toEqual(expect.any(String));
    if (id !== note) expect(row.tax_account_ref).toBe(ACCOUNT.a);
  }
  const { tenantId, ownerId } = w.a.ids;
  const personal = [tenantId, ownerId, w.b.ids.tenantId, w.a.sentinel, w.b.sentinel, NAME];
  const companies = [a.seller, a.second, b.seller, customer];
  for (const { what, told } of asked) {
    const text = JSON.stringify(told);
    for (const known of [...personal, ...companies]) expect(text, what).not.toContain(known);
  }
  // The control: the other company of A has its own account, and B's company its own.
  asked = [];
  await posted(w.a, (await draft(w.a, a.second, { customer })).id);
  expect(asked.map(({ account }) => account)).toEqual([ACCOUNT.a2]);
  await unchangedB(before);
}, 60_000);

// ---------- whose rights ----------

/** Makes the open wait of the draft one that this person or role asked for. */
const askedBy = (t: Tenant, id: string, kind: 'user' | 'role', principal: string) =>
  inTenant(
    'admin',
    'tenant',
    t.ids.tenantId,
    (c) =>
      must(
        c,
        `update tenant.invoicing_tax_waits set principal_kind = $2::text,
           principal_user_id = case when $2::text = 'user' then $3::uuid end,
           principal_role_id = case when $2::text = 'role' then $3::uuid end
         where document_id = $1::uuid and state = 'waiting'`,
        [id, kind, principal],
      ),
    true,
  );

it('part 15 us-tax case 4: a waiting draft of A is posted with rights in A alone: not for who was removed from A, nor for a person or a role of B', async () => {
  const customer = await customerOfA('waiting');
  const admin = [templateRole('admin').id];
  const { userId: dual, onA } = w.dual;
  await setUserRoles(w.a.db, seedActor, dual, admin);
  await setUserRoles(w.b.db, seedActor, dual, admin);
  const ids: string[] = [];
  for (let i = 0; i < 5; i += 1) ids.push((await draft(w.a, a.seller, { customer })).id);
  const [stays, removed, member, role, left] = ids as [string, string, string, string, string];
  // The control: while they are a member of A, theirs is posted.
  await waiting(w.a, stays, onA.cookie);
  await retry(w.a);
  expect((await invoiceOf(w.a, stays)).status).toBe('posted');

  await waiting(w.a, removed, onA.cookie);
  await waiting(w.a, left, onA.cookie);
  await answered(w.a, 'members.remove', { userId: dual });
  // A role row that outlived the membership gives nothing either.
  await setUserRoles(w.a.db, seedActor, dual, admin);
  // B's member holds B's admin role, and the other role posts in B.
  await setUserRoles(w.b.db, seedActor, w.b.ids.memberId, admin);
  await waiting(w.a, member);
  await askedBy(w.a, member, 'user', w.b.ids.memberId);
  await waiting(w.a, role);
  await askedBy(w.a, role, 'role', ROLE_OF_B);
  const before = await fingerprint(w.b);
  asked = [];
  await retry(w.a);
  expect(asked, 'the provider was asked').toEqual([]);
  for (const id of [removed, left, member, role]) {
    expect(await lastWait(w.a, id), id).toEqual(['failed', 'not_allowed']);
    expect(await invoiceOf(w.a, id), id).toMatchObject({ status: 'draft', number: null });
  }
  await unchangedB(before);

  // The control: in B both may post what waits there.
  for (const [kind, principal] of [
    ['user', w.b.ids.memberId],
    ['role', ROLE_OF_B],
  ] as const) {
    const { id } = await draft(w.b, b.seller, { customer: b.company });
    await waiting(w.b, id);
    await askedBy(w.b, id, kind, principal);
    await retry(w.b);
    expect((await invoiceOf(w.b, id)).status, kind).toBe('posted');
  }
}, 60_000);

// ---------- what a document names ----------

it('part 15 us-tax case 5: a line of a credit note in A that names a line of B is one of nothing: refused, and B stays', async () => {
  const customer = await customerOfA('credited');
  const id = await posted(w.a, (await draft(w.a, a.seller, { customer })).id);
  const { id: note } = await answered<{ id: string }>(w.a, 'invoicing.documents.credit', {
    id,
    commandId: newId(),
  });
  const [line] = await storedRows(w.a.ids.tenantId, 'rt_invoice_line', note);
  const own = line?.credits_line_id as string;
  const before = await fingerprint(w.b);
  asked = [];
  const answers = async (credits: string) => {
    await plant(w.a, 'rt_invoice_line', line?.id as string, 'credits_line_id', credits);
    return [await as(w.a, 'invoicing.documents.calculate', { id: note }), await post(w.a, note)];
  };
  const random = await answers(newId());
  const issues = [{ path: `lines.${line?.id}`, code: 'credit_line_unknown' }];
  expect(random[0]).toMatchObject({ status: 200, data: { taxTotal: null, total: null, issues } });
  expect(random[1]).toMatchObject({ status: 422, data: { data: { issues } } });
  expect(await answers(b.line)).toEqual(random);
  expect((await invoiceOf(w.a, note)).status).toBe('draft');
  expect(asked).toEqual([]);
  await unchangedB(before);
  // The control: naming its own line again it is posted.
  await plant(w.a, 'rt_invoice_line', line?.id as string, 'credits_line_id', own);
  await posted(w.a, note);
  await unchangedB(before);
}, 30_000);

it('part 15 us-tax case 6: a customer and a product of B named in A add no ship-to, no exemption and no tax class', async () => {
  const before = await fingerprint(w.b);
  const typed = {
    buyer_name: 'k1',
    buyer_country: 'US',
    buyer_line1: '9 Quay',
    buyer_city: 'Bayside',
    buyer_region: 'CA',
    buyer_postal_code: '94110',
  };
  /** All a draft that names `company` or `product` leads to, without the ids of its own. */
  const outcome = async (names: { customer?: string; product?: string }, header: Values) => {
    const { id, line } = await draft(w.a, a.seller, header);
    if (names.customer) await plant(w.a, 'rt_invoice', id, 'customer_id', names.customer);
    if (names.product) await plant(w.a, 'rt_invoice_line', line, 'product_id', names.product);
    asked = [];
    const answers = [
      await as(w.a, 'invoicing.documents.calculate', { id }),
      await as(w.a, 'invoicing.documents.quote', { id }),
      await post(w.a, id),
    ];
    const row = await invoiceOf(w.a, id);
    const sent = Object.values(names);
    expect(leaksOf([answers, asked, row], w.b, sent)).toEqual([]);
    expect(row.status).toBe('draft');
    return JSON.stringify([answers, asked]).replaceAll(line, 'line');
  };
  for (const header of [{ buyer_name: 'k1' }, typed]) {
    for (const [name, theirs] of [
      ['customer', b.company],
      ['product', b.product],
    ] as const) {
      const random = await outcome({ [name]: newId() }, header);
      expect(await outcome({ [name]: theirs }, header), name).toBe(random);
      // Nobody is asked with facts that are not known.
      expect(random.endsWith(',[]]'), name).toBe(true);
    }
  }
  await unchangedB(before);

  // The control: the same company and product in A do count.
  const customer = await customerOfA('exempt', { tax_exempt: true });
  const product = await make(w.a, 'product', { name: 'k1', tax_class: 'software-as-a-service' });
  asked = [];
  const { id } = await draft(w.a, a.seller, { customer }, [{ product }]);
  await posted(w.a, id);
  expect(asked).toMatchObject([
    { told: { customer: { region: 'CA', exempt: true }, lines: [{ taxCode: 'txcd_10103000' }] } },
  ]);
  expect((await invoiceOf(w.a, id)).tax_total).toBe(0);
}, 60_000);

// ---------- the quotes of the day ----------

it("part 15 us-tax case 7: A's quotes of the day are counted for A alone: used up in A, B still asks, and neither moves the other's", async () => {
  const counted = (t: Tenant) =>
    withConn('admin', 'platform', async (c) => {
      const rows = await c.query<{ value: string }>(
        'select value from auth.verification where identifier like $1',
        [`%tax-quotes:${t.ids.tenantId}:%`],
      );
      return rows.reduce((sum, { value }) => sum + Number(value), 0);
    });
  const mine = (await draft(w.a, a.seller, { customer: await customerOfA('quoted') })).id;
  const [ofA, ofB] = [await counted(w.a), await counted(w.b)];
  // One more in A, and no limit of its own in B.
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
      [w.a.ids.tenantId, JSON.stringify({ 'finance.taxQuotesPerDay': ofA + 1 })],
    ),
  );
  // An app of its own: the limits of a tenant are kept for a while in each.
  const fresh = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  const quote = (t: Tenant, id: string) => {
    const at = { host: t.ids.host, cookie: t.owner.cookie };
    return callAs(fresh, at, 'invoicing.documents.quote', { id });
  };
  expect((await quote(w.a, mine)).data).toMatchObject({ taxPending: false });
  const tooMany = {
    status: 422,
    data: { data: { issues: [{ path: 'quote', code: 'too_many' }] } },
  };
  expect(await quote(w.a, mine)).toMatchObject(tooMany);
  expect([await counted(w.a), await counted(w.b)]).toEqual([ofA + 1, ofB]);
  expect((await quote(w.b, b.draft)).data).toMatchObject({ taxPending: false });
  expect([await counted(w.a), await counted(w.b)]).toEqual([ofA + 1, ofB + 1]);
  expect(await quote(w.a, mine)).toMatchObject(tooMany);
}, 30_000);

// ---------- the payments ----------

it("part 15 us-tax case 8: payments.list of A shows the payments of A's US invoice and never B's", async () => {
  const before = await fingerprint(w.b);
  const customer = await customerOfA('paying');
  const id = await posted(w.a, (await draft(w.a, a.seller, { customer })).id);
  const list = (documentId: string) => as(w.a, 'invoicing.payments.list', { documentId });
  expect((await list(id)).data).toMatchObject({ payments: [] });
  const paid = await answered<{ id: string }>(w.a, 'invoicing.payments.record', paymentOf(w.a, id));
  const mine = await list(id);
  expect((mine.data as { payments: { id: string }[] }).payments.map((p) => p.id)).toEqual([
    paid.id,
  ]);
  const random = await list(newId());
  expect(random).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
  for (const theirs of [b.open, b.draft, b.payment]) expect(await list(theirs)).toEqual(random);
  expect(JSON.stringify(mine)).not.toContain(b.payment);
  expect(leaksOf(mine, w.b)).toEqual([]);
  await unchangedB(before);
}, 30_000);

// ---------- the portal ----------

describe('part 15 us-tax: invoices in the portal of A', () => {
  const portal = portalApp();
  type Ask = (path: string, input?: unknown) => Promise<Answer>;
  /** What A has: a customer with an invoice, its credit note and a draft, and another customer. */
  const sale = { customer: '', id: '', line: '', note: '', draft: '' };
  const other = { customer: '', id: '', line: '' };
  const token = { invoice: 'i'.repeat(43), customer: 'c'.repeat(43), settled: 's'.repeat(43) };

  beforeAll(async () => {
    sale.customer = await customerOfA('portal buyer');
    other.customer = await customerOfA('portal stranger');
    const sold = await draft(w.a, a.seller, { customer: sale.customer }, [{}, { quantity: 2 }]);
    [sale.id, sale.line] = [await posted(w.a, sold.id), sold.line];
    const credit = { id: sale.id, commandId: newId() };
    sale.note = (await answered<{ id: string }>(w.a, 'invoicing.documents.credit', credit)).id;
    await posted(w.a, sale.note);
    sale.draft = (await draft(w.a, a.seller, { customer: sale.customer })).id;
    const theirs = await draft(w.a, a.seller, { customer: other.customer });
    [other.id, other.line] = [await posted(w.a, theirs.id), theirs.line];
    await waiting(w.a, sale.draft);
    await runJobs(w.a);
    // Every internal field holds something somewhere: hidden and empty would look alike.
    const [invoice, waits] = [await invoiceOf(w.a, sale.id), await invoiceOf(w.a, sale.draft)];
    expect(waits.tax_state).toBe('waiting');
    for (const column of ['tax_calculation_ref', 'tax_account_ref', 'tax_transaction_ref']) {
      expect(invoice[column], column).toEqual(expect.any(String));
    }
    for (const [name, typeId, recordId] of [
      ['invoice', TYPES.invoice, sale.id],
      ['customer', TYPES.company, sale.customer],
      ['settled', TYPES.company, sale.customer],
    ] as const) {
      const { role: roleId, page: pageId } = PORTAL[name];
      const row = { typeId, recordId, roleId, pageId, paramName: 'item', token: token[name] };
      await seedLink(w.a.ids.tenantId, w.a.ids.ownerId, row);
    }
  }, 60_000);

  const byLink =
    (its: string): Ask =>
    (path, input) => {
      const headers = { [PORTAL_LINK_HEADER]: its };
      return callAs(portal, { host: w.a.ids.portalHost, headers }, `portal.${path}`, input);
    };
  const session = async (name: 'customer' | 'settled', recordId: string): Promise<Ask> => {
    const email = `k1us.${name}.${newId().slice(-12)}@example.test`;
    await seedPortalUser({
      tenantId: w.a.ids.tenantId,
      email,
      name: 'Visitor',
      roleIds: [PORTAL[name].role],
      record: { typeId: TYPES.company, id: recordId },
    });
    const { cookie } = await portalSignIn(email, w.a.ids.portalHost);
    return (path, input) =>
      callAs(portal, { host: w.a.ids.portalHost, cookie }, `portal.${path}`, input);
  };
  interface Row {
    id: string;
    values: Record<string, unknown>;
  }
  const rowsOf = async (ask: Ask, type: TypeName): Promise<Row[]> => {
    const res = await ask('records.list', { typeId: TYPES[type], limit: 200 });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return (res.data as { rows: Row[] }).rows;
  };
  const idsOf = async (ask: Ask, type: TypeName) => (await rowsOf(ask, type)).map((r) => r.id);
  const linesOf = async (...ids: string[]) =>
    (
      await Promise.all(ids.map((id) => storedRows(w.a.ids.tenantId, 'rt_invoice_line', id)))
    ).flatMap((rows) => rows.map((r) => r.id));
  const taxesOf = async (...ids: string[]) =>
    (
      await Promise.all(ids.map((id) => storedRows(w.a.ids.tenantId, 'rt_invoice_tax', id)))
    ).flatMap((rows) => rows.map((r) => r.id));

  /** Exactly these invoices with their lines and taxes, by every way there is to read one. */
  async function expectInvoices(ask: Ask, invoices: string[]): Promise<void> {
    expect((await idsOf(ask, 'invoice')).sort()).toEqual([...invoices].sort());
    expect((await idsOf(ask, 'line')).sort()).toEqual((await linesOf(...invoices)).sort());
    expect((await idsOf(ask, 'tax')).sort()).toEqual((await taxesOf(...invoices)).sort());
    const typeId = TYPES.invoice;
    const never = newId();
    const read = (type: string, id: string) => ask('records.get', { typeId: type, id });
    const label = (id: string) => ask('records.labels', { typeId, ids: [id] });
    const unknown = [await read(typeId, never), await label(never)];
    const known = [sale.id, sale.note, sale.draft, other.id];
    for (const id of [...known, b.open, b.draft, w.a.ids.invoiceId, w.a.ids.postedInvoiceId]) {
      const got = [await read(typeId, id), await label(id)];
      if (invoices.includes(id)) expect(got[0]?.data).toMatchObject({ id });
      else expect(got, id).toEqual(unknown);
    }
    const { data } = await ask('records.totals', { typeId, measures: [{ fn: 'count' }] });
    expect(data).toMatchObject({ groups: [{ values: [invoices.length] }] });
    const stranger = invoices.includes(other.id) ? sale : other;
    for (const [type, id] of [
      ['line', stranger.line],
      ['line', b.line],
      ['company', stranger.customer],
      ['company', b.company],
      ['product', b.product],
    ] as const) {
      const got = await read(TYPES[type], id);
      expect(got, type).toEqual(await read(TYPES[type], never));
    }
  }

  /**
   * What the company and its tax provider have between them is in no answer: not in a row, not in the
   * configuration, and a question that names such a field is one that names no field.
   */
  async function expectNothingInternal(ask: Ask): Promise<void> {
    const stored = [await invoiceOf(w.a, sale.id), await invoiceOf(w.a, sale.draft)];
    const values = stored.flatMap((row) =>
      ['tax_calculation_ref', 'tax_account_ref', 'tax_transaction_ref'].map((c) => row[c]),
    );
    const typeId = TYPES.invoice;
    const answers = [
      await ask('me'),
      await ask('config'),
      await ask('records.list', { typeId }),
      await ask('records.get', { typeId, id: sale.id }),
      await ask('records.computed', { typeId, ids: [sale.id, sale.draft] }),
    ];
    const text = JSON.stringify(answers);
    for (const { status } of answers) expect(status, text.slice(0, 500)).toBe(200);
    for (const hidden of [...INTERNAL, ...values.filter((v) => typeof v === 'string')]) {
      expect(text).not.toContain(hidden);
    }
    // The control: the fields beside them are shown.
    expect(text).toContain(fieldId('invoice', 'total'));
    const list = 'records.list';
    const using = (field: string): [string, Record<string, unknown>][] => [
      [list, { filter: { v: 1, root: { op: 'empty', arg: { field } } } }],
      [
        list,
        { filter: { v: 1, root: { op: 'eq', left: { field }, right: { value: ACCOUNT.a } } } },
      ],
      [list, { sort: [{ field, dir: 'asc' }] }],
      ['records.totals', { groupBy: { field }, measures: [{ fn: 'count' }] }],
      ['records.computed', { ids: [sale.id], fieldIds: [field] }],
    ];
    const answersTo = async (field: string) => {
      const got: Answer[] = [];
      for (const [path, query] of using(field)) got.push(await ask(path, { typeId, ...query }));
      return got;
    };
    const unknown = newId();
    const nothing = await answersTo(unknown);
    // The last gives a record without the value, as for each field that is no computed one.
    expect(nothing.map(({ status }) => status)).toEqual([422, 422, 422, 422, 200]);
    for (const field of INTERNAL) {
      const got = JSON.stringify(await answersTo(field));
      expect(got.replaceAll(field, unknown)).toBe(JSON.stringify(nothing));
    }
    // The control: the same questions about a field of the buyer, a text too, are answered.
    const shown = await answersTo(fieldId('invoice', 'buyer_region'));
    expect(shown.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200]);
  }
  /** Nothing of B, and no member of A. */
  async function expectNobody(ask: Ask): Promise<void> {
    const answers = [await ask('me'), await ask('config')];
    for (const type of ['invoice', 'line', 'tax'] as const) {
      answers.push(await ask('records.list', { typeId: TYPES[type] }));
    }
    expect(leaksOf(answers, w.b)).toEqual([]);
    const text = JSON.stringify(answers);
    const { ownerId, memberId, spareId } = w.a.ids;
    for (const id of [ownerId, memberId, spareId]) expect(text).not.toContain(id);
  }

  it('part 15 us-tax case 9: a person of the portal sees the invoices of the customer they stand for, and nothing that is between the company and its tax provider', async () => {
    const before = await fingerprint(w.b);
    const buyer = await session('customer', sale.customer);
    await expectInvoices(buyer, [sale.id, sale.note, sale.draft]);
    await expectNothingInternal(buyer);
    await expectInvoices(await session('settled', sale.customer), [sale.id, sale.note]);
    await expectInvoices(await session('customer', other.customer), [other.id]);
    // Standing for a company of B shows nothing of B.
    const nobody = await session('customer', b.company);
    const seen = [];
    for (const type of ['invoice', 'line', 'tax', 'company'] as const) {
      seen.push(...(await idsOf(nobody, type)));
    }
    for (const id of [b.open, b.draft, b.line, b.company]) expect(seen).not.toContain(id);
    // The control: a member of the company sees the four.
    const row = await answered<Row>(w.a, 'records.get', { typeId: TYPES.invoice, id: sale.id });
    expect(row.values[fieldId('invoice', 'tax_account_ref')]).toBe(ACCOUNT.a);
    const waits = await answered<Row>(w.a, 'records.get', {
      typeId: TYPES.invoice,
      id: sale.draft,
    });
    expect(waits.values[fieldId('invoice', 'tax_state')]).toBe('waiting');
    await unchangedB(before);
  }, 60_000);

  it('part 15 us-tax case 10: a public link to an invoice shows its own lines and tax rows, no other invoice, no credit note, nothing of B and no member', async () => {
    const before = await fingerprint(w.b);
    const link = byLink(token.invoice);
    expect(await link('linkOpen')).toMatchObject({ status: 200 });
    await expectInvoices(link, [sale.id]);
    await expectNothingInternal(link);
    await expectNobody(link);
    const rows = await rowsOf(link, 'tax');
    expect(rows.map((r) => r.values[fieldId('tax', 'jurisdiction_name')])).toContain('California');
    // Not the customer either: the role of the link reads no company.
    expect((await link('records.list', { typeId: TYPES.company })).status).toBe(404);
    await unchangedB(before);
  }, 60_000);

  it('part 15 us-tax case 11: a public link to a customer shows the invoices of that customer the role allows, drafts only where it does, and never more', async () => {
    const before = await fingerprint(w.b);
    const [whole, settled] = [byLink(token.customer), byLink(token.settled)];
    await expectInvoices(whole, [sale.id, sale.note, sale.draft]);
    await expectInvoices(settled, [sale.id, sale.note]);
    for (const link of [whole, settled]) {
      expect(await idsOf(link, 'company')).toEqual([sale.customer]);
      await expectNobody(link);
    }
    await expectNothingInternal(whole);
    await unchangedB(before);
  }, 60_000);
});
