// K2, part 15, US sales tax by a provider (track T15U, step T15US12; docs/design/part-15.md R7;
// Q15.139). Case 1: `finance.taxProvider.get` and `set` need the grant `customize`, and nothing else
// opens them. Case 2: a posting needs the action `post` at the request and again at the retry, for a
// person and for a role; what was refused at the request is posted by no retry. Case 3: `calculate` and
// `quote` follow the read rule of the totals, and no role writes the new system fields. Case 4: a
// hidden fact of the tax stops a posting and a quote with one word, whatever it holds. Case 5: who may
// not see such a fact, or the jurisdictions, finds no value of them anywhere.
// Every expectation comes from the reference model below, which reads the roles as they are written and
// uses neither `buildAccessPolicy` nor the store. One workspace with every role of the table; one
// member takes each in turn. The provider is the fake over a folder of this file, behind a counter.
// The server's test helpers are imported by relative path.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import type { ValuesPatch } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigObject } from '../../../config/src/index.ts';
import { commitVersion, getPublished } from '../../../config/src/server/index.ts';
import { setTaxProviderForTests } from '../../../server/src/adapters/tax-provider-choice.ts';
import { fakeTaxProvider } from '../../../server/src/adapters/tax-provider-fake.ts';
import { getProviderAccount } from '../../../server/src/finance/tax-provider-accounts.ts';
import { postInvoice } from '../../../server/src/invoicing/post.ts';
import { retryTaxWaits } from '../../../server/src/jobs/invoicing-tax-retry.ts';
import { testApp } from '../../../server/src/testing.ts';
import { principalOf } from '../../../server/src/workflows/principal.ts';
import {
  adminWithout,
  fieldId,
  refusal,
  type Stored,
  storedInvoice,
  storedRows,
  TYPES,
  type TypeName,
  templateRole,
  valuesOf,
} from '../../../server/test/invoicing/support.ts';
import {
  ADDRESS,
  type UsWorkspace,
  usWorkspace,
  waitsOf,
} from '../../../server/test/invoicing/us-tax/support.ts';
import { GRANT_SETS, overrideFeatures } from '../../../server/test/permissions/support.ts';
import { ROLE_NAMES } from '../../../server/test/procedures/support.ts';
import { GRANT_KEYS, type RoleDef } from '../../src/index.ts';
import { createRoleCache, setUserRoles } from '../../src/server/index.ts';

// ---------- the roles ----------

type Rule = RoleDef['rules'][string];
const yes = { allow: true };
const no = { allow: false };
/** The template's admin with one part of its rule on invoices replaced. */
function patched(patch: Record<string, unknown>): RoleDef {
  const role = adminWithout({});
  role.rules[TYPES.invoice] = { ...role.rules[TYPES.invoice], ...patch } as Rule;
  return role;
}
const only = (grants: RoleDef['grants']): RoleDef => ({ id: newId(), grants, rules: {} });
const NO_POST = { actions: { post: no, pay: yes } };
const everyGrantBut = Object.fromEntries(
  GRANT_KEYS.filter((key) => key !== 'customize').map((key) => [key, true]),
);

/** The columns of a customer's and of an invoice's ship-to. */
const PLACE = ['address_line1', 'city', 'region', 'postal_code'];
const SHIP_TO = ['buyer_line1', 'buyer_city', 'buyer_region', 'buyer_postal_code'];
const JURISDICTION = [
  'jurisdiction_level',
  'jurisdiction_region',
  'jurisdiction_name',
  'jurisdiction_code',
];
/** What the tax of an invoice rests on and a role may hide, one role for each. */
const FACTS: [TypeName, string][] = [
  ['company', 'tax_exempt'],
  ['company', 'country'],
  ...PLACE.map((key): [TypeName, string] => ['company', key]),
  ['product', 'tax_class'],
  ...SHIP_TO.map((key): [TypeName, string] => ['invoice', key]),
];
const hidesFact = ([type, key]: (typeof FACTS)[number]) => `hides ${type}.${key}`;

const ROLES: Record<string, RoleDef> = {
  poster: patched({}),
  noPost: patched(NO_POST),
  noRead: patched({ read: no }),
  // Neither changes nor posts an invoice, and sees all of it.
  reader: patched({ update: no, ...NO_POST }),
  updates: patched(NO_POST),
  postsOnly: patched({ update: no }),
  ...Object.fromEntries(
    GRANT_SETS.map((grant) => [`grant ${grant}`, only(grant === 'none' ? {} : { [grant]: true })]),
  ),
  'every grant but customize': only(everyGrantBut),
  'no net total': adminWithout({ invoice: ['net_total'] }),
  'no tax total': adminWithout({ invoice: ['tax_total'] }),
  'no total': adminWithout({ invoice: ['total'] }),
  'no line net': adminWithout({ line: ['net_amount'] }),
  ...Object.fromEntries(JURISDICTION.map((key) => [`no ${key}`, adminWithout({ tax: [key] })])),
  ...Object.fromEntries(
    FACTS.map((fact) => [hidesFact(fact), adminWithout({ [fact[0]]: [fact[1]] })]),
  ),
  // Nothing of where the customer is, of the exemption, the class and the jurisdictions.
  blind: adminWithout({
    company: ['tax_exempt', ...PLACE],
    product: ['tax_class'],
    invoice: SHIP_TO,
    tax: [...JURISDICTION, 'taxability_reason'],
  }),
};
/** Roles that wait as themselves; the first loses the action, the second gets it. */
const [TAKEN, GIVEN, KEPT] = [patched({}), patched(NO_POST), patched({})];

const roleObject = ({ id, ...body }: RoleDef, key: string, name: string) =>
  ({ id, kind: 'role', key, rev: 1, body: { name: { en: name }, ...body } }) as ConfigObject;
const roleObjects = [
  ...Object.entries(ROLES).map(([name, role], n) => roleObject(role, `x_k2_us_${n}`, name)),
  roleObject(TAKEN, 'x_k2_us_taken', 'taken'),
  roleObject(GIVEN, 'x_k2_us_given', 'given'),
  roleObject(KEPT, 'x_k2_us_kept', 'kept'),
];

// ---------- the reference model ----------

/** What a role says, read from its own words: no role here has a condition, a tag or a link rule. */
const says = (role: RoleDef) => {
  const rule = (type: TypeName) => role.rules[TYPES[type]];
  const reads = (type: TypeName) => rule(type)?.read?.allow === true;
  const sees = (type: TypeName, ...keys: string[]) =>
    reads(type) && keys.every((key) => rule(type)?.fields?.[fieldId(type, key)] !== 'hidden');
  return {
    reads,
    sees,
    customizes: role.grants?.customize === true,
    updates: reads('invoice') && rule('invoice')?.update?.allow === true,
    creates: rule('invoice')?.create?.allow === true,
    posts: reads('invoice') && rule('invoice')?.actions?.post?.allow === true,
    totals:
      sees('invoice', 'net_total', 'tax_total', 'total') &&
      sees('line', 'net_amount') &&
      reads('tax'),
    jurisdictions: sees('tax', ...JURISDICTION),
  };
};
type Name = keyof typeof ROLES;
const of = (name: Name) => says(ROLES[name] as RoleDef);

// ---------- the workspace ----------

const seed = { userId: null, staffId: null, requestId: 'k2-part-15-us-tax' };
/** The issue date: the provider takes only days near today, and the procedures use the real clock. */
const TODAY = new Date().toISOString().slice(0, 10);
/** The code of every jurisdiction: the fake names none. */
const CODE = 'K2HIDDENCODE';
interface Res {
  status: number;
  data: unknown;
}
const FORBIDDEN = { status: 403, data: { code: 'FORBIDDEN' } };
const NOT_FOUND = { status: 404, data: { code: 'NOT_FOUND' } };
const issuesOf = (res: Res) =>
  (res.data as { data?: { issues?: { path: string; code: string }[] } }).data?.issues;

const app = testApp({ roles: createRoleCache({ ttlMs: 0 }), now: () => 0 });
let us: UsWorkspace;
let tenantId = '';
let store = '';
let asked = 0;
let down = false;

beforeAll(async () => {
  us = await usWorkspace(roleObjects);
  tenantId = us.w.ws.tenantId;
  await overrideFeatures(tenantId, {
    'audit.log': true,
    'records.csv': true,
    'records.search': true,
    'records.history': true,
    'changes.feed': true,
  });
  store = await mkdtemp(join(tmpdir(), 'k2-us-tax-'));
  const fake = fakeTaxProvider({ dir: store });
  setTaxProviderForTests({
    ...fake,
    calculate: async (account, request) => {
      asked += 1;
      if (down) return { ok: false, kind: 'unavailable', detail: 'http_503' };
      const answer = await fake.calculate(account, request);
      if (!answer.ok) return answer;
      const named = answer.lines.map((line) => ({
        ...line,
        breakdown: line.breakdown.map((entry) => ({ ...entry, code: CODE })),
      }));
      return { ...answer, lines: named };
    },
  });
}, 180_000);
afterAll(async () => {
  await us.close();
  await rm(store, { recursive: true, force: true });
});

const call = (session: { cookie: string }, path: string, input?: unknown): Promise<Res> =>
  app.as(session, us.w.ws.host).call(path, input);
const byAdmin = (path: string, input?: unknown) => call(us.w.ws.members.admin.session, path, input);
const byMember = (path: string, input?: unknown) => call(us.w.ws.mover.session, path, input);
/** Gives the member this role and nothing else. */
const holds = (roleId: string) => setUserRoles(us.w.ws.db, seed, us.w.ws.mover.userId, [roleId]);
const hold = (name: Name) => holds((ROLES[name] as RoleDef).id);
const done = async <T>(res: Promise<Res>): Promise<T> => {
  const { status, data } = await res;
  expect(status, JSON.stringify(data)).toBe(200);
  return data as T;
};
const invoice = (id: string): Promise<Stored> => storedInvoice(tenantId, id);
const draft = async (customer: ValuesPatch = ADDRESS.CA, header: ValuesPatch = {}) =>
  us.draft(customer, [{}], { issue_date: TODAY, ...header });
const post = async (by: typeof byMember, id: string): Promise<Res> => {
  const { version: expectedVersion } = await invoice(id);
  return by('invoicing.documents.post', { id, expectedVersion, commandId: newId() });
};
const calculate = (by: typeof byMember, id: string) => by('invoicing.documents.calculate', { id });
const quote = (by: typeof byMember, id: string) => by('invoicing.documents.quote', { id });
const whileDown = async <T>(run: () => Promise<T>): Promise<T> => {
  down = true;
  try {
    return await run();
  } finally {
    down = false;
  }
};
const retry = () =>
  retryTaxWaits(
    { db: us.w.ws.db, tenantId, signal: new AbortController().signal },
    { adapter: null, now: () => new Date(Date.now() + 6 * 60_000) },
  );
const waitOf = async (id: string) => {
  const rows = await waitsOf(tenantId, id);
  return rows.map(({ state, last_issue: issue }) => [state, issue]);
};

// ---------- case 1 ----------

describe('part 15 us-tax K2: the account of the provider', () => {
  const calls = () =>
    [
      ['finance.taxProvider.get', { legalEntityId: us.seller }],
      [
        'finance.taxProvider.set',
        { legalEntityId: us.seller, accountRef: 'acct_k2TakenOver0001', expectedVersion: 1 },
      ],
    ] as const;
  const stored = () => getProviderAccount(us.w.ctx, { legalEntityId: us.seller });

  it('part 15 us-tax K2 case 1: only the grant `customize` reads and sets it; no other grant, no right on invoices and no role of the template without it', async () => {
    const before = await stored();
    const table: [string, string, RoleDef][] = [
      ...Object.entries(ROLES)
        .filter(([, role]) => !says(role).customizes)
        .map(([name, role]): [string, string, RoleDef] => [name, role.id, role]),
      ...(['sales', 'viewer', 'finance'] as const).map((key): [string, string, RoleDef] => {
        const role = templateRole(key);
        return [key, role.id, role];
      }),
    ];
    // Every grant of the platform but one, and all of them together.
    expect(table.map(([name]) => name)).toEqual(
      expect.arrayContaining([
        ...GRANT_SETS.filter((g) => g !== 'customize').map((g) => `grant ${g}`),
        'every grant but customize',
      ]),
    );
    for (const [name, id, role] of table) {
      await holds(id);
      for (const [path, input] of calls()) {
        expect(await byMember(path, input), `${name} ${path}`).toMatchObject(FORBIDDEN);
        // Nor whether there is such a company.
        const unknown = await byMember(path, { ...input, legalEntityId: newId() });
        expect(unknown, `${name} ${path}`).toMatchObject(FORBIDDEN);
      }
      expect(says(role).customizes, name).toBe(false);
    }
    expect(await stored()).toEqual(before);
    // The control: the grant alone, without a right on any record.
    await hold('grant customize');
    const [read, set] = calls();
    expect(await done(byMember(...read))).toEqual(before);
    const { accountRef, expectedVersion, legalEntityId } = set[1];
    const changed = await done<{ version: number }>(
      byMember('finance.taxProvider.set', { accountRef, expectedVersion, legalEntityId }),
    );
    expect(changed).toMatchObject({ accountRef, version: before.version + 1 });
    // Back to the one of the workspace, for the other cases.
    const back = { accountRef: before.accountRef, expectedVersion: changed.version, legalEntityId };
    await done(byMember('finance.taxProvider.set', back));
  }, 30_000);

  it('part 15 us-tax K2 case 1: with the feature off both are NOT_FOUND, for an admin too', async () => {
    await overrideFeatures(tenantId, { 'finance.tax_provider': false });
    try {
      const off = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
      for (const name of ROLE_NAMES) {
        const client = off.as(us.w.ws.members[name].session, us.w.ws.host);
        for (const [path, input] of calls()) {
          expect(await client.call(path, input), `${name} ${path}`).toMatchObject(NOT_FOUND);
        }
      }
    } finally {
      await overrideFeatures(tenantId, { 'finance.tax_provider': true });
    }
  }, 30_000);
});

// ---------- case 2 ----------

describe('part 15 us-tax K2: the action `post`, at the request and at the retry', () => {
  const AT_REQUEST = ['poster', 'postsOnly', 'noPost', 'noRead', 'grant customize'] as const;
  const AT_RETRY = ['poster', 'postsOnly', 'noPost', 'noRead', 'grant customize'] as const;

  it.each(AT_RETRY)(
    'part 15 us-tax K2 case 2: asked by a person with each role, tried again while they are `%s`',
    async (later) => {
      const drafts = [];
      for (const first of AT_REQUEST) {
        const { id } = await draft();
        const before = await invoice(id);
        await hold(first);
        const answer = await whileDown(() => post(byMember, id));
        const { reads, posts } = of(first);
        if (posts) {
          expect(answer, first).toMatchObject({
            status: 200,
            data: { status: 'waiting_tax_provider' },
          });
        } else {
          expect(answer, first).toMatchObject(reads('invoice') ? FORBIDDEN : NOT_FOUND);
          expect(await invoice(id), first).toEqual(before);
          expect(await waitOf(id), first).toEqual([]);
        }
        drafts.push({ first, id });
      }
      await hold(later);
      asked = 0;
      await retry();
      const waiting = drafts.filter(({ first }) => of(first).posts);
      expect(asked).toBe(of(later).posts ? waiting.length : 0);
      for (const { first, id } of drafts) {
        const shown = `${first}, then ${later}`;
        const [asks, posts] = [of(first).posts, of(later).posts];
        const { status, number } = await invoice(id);
        expect(status, shown).toBe(asks && posts ? 'posted' : 'draft');
        if (!(asks && posts)) expect(number, shown).toBeNull();
        const end = posts ? ['done', ''] : ['failed', 'not_allowed'];
        expect(await waitOf(id), shown).toEqual(asks ? [end] : []);
      }
    },
    30_000,
  );

  it('part 15 us-tax K2 case 2: asked by a role: one that lost the action posts nothing, one that got it since posts nothing it was refused', async () => {
    const { db } = us.w.ws;
    const ask = async (role: RoleDef) => {
      const { id } = await draft();
      const ref = { kind: 'role', userId: null, roleId: role.id } as const;
      const { actor, store: theirs, policy } = await principalOf(db, ref, seed.requestId);
      const ctx = { ...us.admin, actor, store: theirs, policy };
      const { version: expectedVersion } = await invoice(id);
      const input = { id, expectedVersion, commandId: newId() };
      const refused = await whileDown(() =>
        postInvoice(ctx, input, { adapter: null, principal: ref }).then(
          (answer) => ('nextAttemptAt' in answer ? 'waits' : 'posted'),
          refusal,
        ),
      );
      expect(refused).toBe(says(role).posts ? 'waits' : 'FORBIDDEN');
      return id;
    };
    const [taken, given, kept] = [await ask(TAKEN), await ask(GIVEN), await ask(KEPT)];
    expect(await waitOf(given)).toEqual([]);

    const published = await getPublished(db);
    if (!published) throw new Error('nothing is published');
    const doc = structuredClone(published.doc);
    const swap = (from: RoleDef, to: RoleDef) => {
      const object = doc.objects.find((o) => o.id === from.id);
      (object as unknown as { body: Pick<RoleDef, 'rules'> }).body.rules = structuredClone(
        to.rules,
      );
    };
    swap(TAKEN, GIVEN);
    swap(GIVEN, KEPT);
    const { version: expectedVersion, pins } = published;
    await commitVersion(db, seed, { source: 'upgrade', expectedVersion, pins, doc });
    asked = 0;
    await retry();
    expect(asked).toBe(1);
    const status = async (id: string) => (await invoice(id)).status;
    expect([await status(taken), await waitOf(taken)]).toEqual([
      'draft',
      [['failed', 'not_allowed']],
    ]);
    expect([await status(given), await waitOf(given)]).toEqual(['draft', []]);
    expect([await status(kept), await waitOf(kept)]).toEqual(['posted', [['done', '']]]);
  }, 30_000);
});

// ---------- case 3 ----------

describe('part 15 us-tax K2: the figures and the fields of the system', () => {
  it('part 15 us-tax K2 case 3: every role gets `calculate` and `quote` as it reads the totals, a quote also as it may write or post and sees the jurisdictions', async () => {
    const [open, sold] = [(await draft()).id, (await draft()).id];
    await done(post(byAdmin, sold));
    // A hidden fact of the tax is no hidden figure: case 4.
    const table = Object.keys(ROLES).filter(
      (name) => !name.startsWith('hides') && name !== 'blind',
    );
    const outcomes = new Set<string>();
    for (const name of table) {
      await hold(name);
      const { reads, totals, jurisdictions, updates, posts } = of(name);
      const expected = (allowed: boolean) =>
        reads('invoice') ? (allowed ? 200 : FORBIDDEN.status) : NOT_FOUND.status;
      asked = 0;
      const answers = {
        draft: await calculate(byMember, open),
        posted: await calculate(byMember, sold),
        quote: await quote(byMember, open),
      };
      const wanted = {
        draft: expected(totals),
        posted: expected(totals && jurisdictions),
        quote: expected(totals && jurisdictions && (updates || posts)),
      };
      const got = Object.fromEntries(Object.entries(answers).map(([key, r]) => [key, r.status]));
      expect(got, name).toEqual(wanted);
      expect(asked, name).toBe(wanted.quote === 200 ? 1 : 0);
      if (wanted.draft === 200) {
        expect(answers.draft.data, name).toMatchObject({ taxPending: true, total: null });
      }
      if (wanted.quote === 200) expect(answers.quote.data, name).toMatchObject({ total: 10_775 });
      for (const res of Object.values(answers)) {
        if (res.status !== 200) expect(JSON.stringify(res), name).not.toMatch(/10775|"775"|775,/);
      }
      outcomes.add(JSON.stringify(wanted));
    }
    // The table holds a role for each kind of answer.
    expect(outcomes.size).toBe(5);
  }, 30_000);

  it('part 15 us-tax K2 case 3: no role writes a new field of the system, and none a tax row', async () => {
    const customer = await us.to.company({ country: 'US', ...ADDRESS.CA });
    const forged = {
      tax_state: 'calculated',
      tax_calculation_ref: 'taxcalc_forged',
      tax_account_ref: 'acct_forged00001',
      tax_transaction_ref: 'tax_forged',
    };
    const NEW = Object.keys(forged);
    const typeId = TYPES.invoice;
    const names: Name[] = ['poster', 'noPost', 'reader', 'noRead', 'grant customize', 'blind'];
    const header = { legal_entity: us.seller, customer, issue_date: TODAY, ...forged };
    for (const name of names) {
      const { creates, updates, reads } = of(name);
      const { id, lines } = await draft();
      // As every draft starts: nothing is calculated, and nobody was asked.
      const before = await invoice(id);
      expect(NEW.map((column) => before[column])).toEqual(['none', null, null, null]);
      await hold(name);
      const values = valuesOf('invoice', { note: name, ...forged });
      const input = { typeId, id, expectedVersion: before.version, values };
      const changed = await byMember('records.update', input);
      const after = await invoice(id);
      if (updates) expect(changed.status, `${name} ${JSON.stringify(changed.data)}`).toBe(200);
      else expect([403, 404], `${name} update`).toContain(changed.status);
      expect(after.note, name).toBe(updates ? name : before.note);
      for (const column of NEW) expect(after[column], `${name} ${column}`).toBe(before[column]);

      const made = await byMember('records.create', {
        typeId,
        values: valuesOf('invoice', header),
      });
      if (creates && reads('invoice')) {
        const row = await invoice((made.data as { id: string }).id);
        for (const column of NEW) expect(row[column], `${name} ${column}`).toBe(before[column]);
      } else if (!creates) expect([403, 404], `${name} create`).toContain(made.status);

      const line = lines[0] as string;
      const [stored] = await storedRows(tenantId, 'rt_invoice_line', id);
      await byMember('records.update', {
        typeId: TYPES.line,
        id: line,
        expectedVersion: stored?.version,
        values: valuesOf('line', { credits_line: line }),
      });
      const [now] = await storedRows(tenantId, 'rt_invoice_line', id);
      expect(now?.credits_line_id, name).toBeNull();
    }

    const { id } = await draft();
    await done(post(byAdmin, id));
    const rows = await storedRows(tenantId, 'rt_invoice_tax', id);
    expect(rows).toHaveLength(3);
    const values = valuesOf('tax', { jurisdiction_name: 'Forged', taxability_reason: 'forged' });
    for (const name of names) {
      await hold(name);
      const [row] = rows as [Stored];
      const at = { typeId: TYPES.tax, id: row.id, expectedVersion: row.version };
      for (const res of [
        await byMember('records.create', { typeId: TYPES.tax, values }),
        await byMember('records.update', { ...at, values }),
        await byMember('records.remove', at),
      ]) {
        // A type the role has no rule for is one it knows nothing of.
        expect([403, 404], `${name} ${JSON.stringify(res)}`).toContain(res.status);
      }
    }
    expect(await storedRows(tenantId, 'rt_invoice_tax', id)).toEqual(rows);
  }, 30_000);
});

// ---------- case 4 ----------

const HIDDEN = [{ path: 'id', code: 'tax_facts_hidden' }];

describe('part 15 us-tax K2: a hidden fact of the tax', () => {
  it('part 15 us-tax K2 case 4: a posting and a quote say `tax_facts_hidden` and nothing more: the same for every fact, empty, filled or wrong, and nobody is asked', async () => {
    const answers = new Map<string, string>();
    const products = await Promise.all(
      ['software-as-a-service', null, 'general-goods'].map((c) => us.product(c)),
    );
    const good = (await us.to.company({ country: 'US', ...ADDRESS.CA })) as string;
    for (const fact of FACTS) {
      const [type, key] = fact;
      const name = hidesFact(fact);
      expect(of(name).sees(type, key), name).toBe(false);
      const ids: string[] = [];
      const line = async (header: ValuesPatch, product?: string) => {
        const values = product === undefined ? {} : { product };
        const all = { legal_entity: us.seller, issue_date: TODAY, ...header };
        const price = { unit_price: { amount: 10_000, currency: 'USD' } };
        ids.push((await us.to.draft(all, [{ ...price, ...values }])).id);
      };
      if (type === 'product') {
        for (const product of products) await line({ customer: good }, product);
      } else if (type === 'company') {
        // Filled, empty, and for the ship-to one that would be refused with an issue of its own.
        const filled = { country: 'US', ...ADDRESS.CA, tax_exempt: true };
        const wrong = key === 'region' ? 'ZZ' : key === 'postal_code' ? '00000' : null;
        for (const value of [filled[key as keyof typeof filled], null, wrong]) {
          if (key === 'tax_exempt' && value === null) {
            await line({ customer: good });
          } else {
            await line({ customer: await us.to.company({ ...filled, [key]: value }) });
          }
        }
      } else {
        const whole = {
          buyer_country: 'US',
          buyer_line1: '9 Quay',
          buyer_city: 'Bayside',
          buyer_region: 'CA',
          buyer_postal_code: '94110',
        };
        await line({ buyer_name: 'k2', ...whole });
        await line({ buyer_name: 'k2', ...whole, [key]: null });
        // Empty as a whole: the customer's counts, but whether it is empty cannot be said.
        await line({ customer: good });
      }
      await hold(name);
      asked = 0;
      for (const [n, id] of ids.entries()) {
        const before = await invoice(id);
        const [row] = await storedRows(tenantId, 'rt_invoice_line', id);
        const said = [await quote(byMember, id), await post(byMember, id)];
        const text = JSON.stringify(said).replaceAll(row?.id as string, 'line');
        answers.set(`${name} ${n}`, text);
        expect(said[0], name).toMatchObject({
          status: 200,
          data: { taxPending: true, taxTotal: null, total: null, issues: HIDDEN },
        });
        expect(issuesOf(said[1] as Res), name).toEqual(HIDDEN);
        expect(await invoice(id), name).toEqual(before);
      }
      expect(asked, name).toBe(0);
    }
    expect([...new Set(answers.values())], [...answers].join('\n')).toHaveLength(1);
  }, 60_000);

  it('part 15 us-tax K2 case 4: nor does a retry post for who may not see a fact any more', async () => {
    const { id } = await draft();
    await hold('poster');
    await done(whileDown(() => post(byMember, id)));
    await hold('hides company.tax_exempt');
    asked = 0;
    await retry();
    expect(asked).toBe(0);
    expect(await waitOf(id)).toEqual([['failed', 'tax_facts_hidden']]);
    expect((await invoice(id)).status).toBe('draft');
  }, 30_000);
});

// ---------- case 5 ----------

describe('part 15 us-tax K2: a hidden fact is shown nowhere', () => {
  it('part 15 us-tax K2 case 5: no list, export, search, history, log or answer tells a hidden ship-to, exemption, class or jurisdiction', async () => {
    // Values nobody could take for anything else.
    const place = { ...ADDRESS.CA, address_line1: 'K2HIDDENPIER 77', city: 'K2HIDDENCITY' };
    const TEXTS = [
      ...['K2HIDDENPIER', 'K2HIDDENCITY', '94110', '"CA"', 'software-as-a-service'],
      ...['California', 'Bayside County', '"Bayside"', 'customer_exempt', CODE],
    ];
    const cursor = (await done<{ cursor: string }>(byAdmin('changes.since', { cursor: null })))
      .cursor;
    const make = async (exempt: boolean) => {
      const customer = await us.to.company({ country: 'US', ...place, tax_exempt: exempt });
      const product = await us.product('software-as-a-service');
      const header = { legal_entity: us.seller, issue_date: TODAY, customer, note: 'k2facts' };
      const line = { product, unit_price: { amount: 10_000, currency: 'USD' } };
      const made = await us.to.draft(header, [line]);
      return { ...made, customer, product };
    };
    const [sold, free, open] = [await make(false), await make(true), await make(false)];
    await done(post(byAdmin, sold.id));
    await done(post(byAdmin, free.id));
    await done(whileDown(() => post(byAdmin, open.id)));
    const { id: note } = await done<{ id: string }>(
      byAdmin('invoicing.documents.credit', { id: sold.id, commandId: newId() }),
    );
    await done(post(byAdmin, note));
    const [tax] = await storedRows(tenantId, 'rt_invoice_tax', sold.id);
    const [credited] = await storedRows(tenantId, 'rt_invoice_tax', note);

    const at: [TypeName, string][] = [
      ['company', sold.customer],
      ['company', free.customer],
      ['product', sold.product],
      ...[sold.id, free.id, open.id, note].map((id): [TypeName, string] => ['invoice', id]),
      ['line', sold.lines[0] as string],
      ['tax', tax?.id as string],
      ['tax', credited?.id as string],
    ];
    const reads: [string, Record<string, unknown>][] = [
      ...(['company', 'product', 'invoice', 'line', 'tax'] as const).flatMap(
        (type): typeof reads => [
          ['records.list', { typeId: TYPES[type], limit: 200 }],
          ['records.exportCsv', { typeId: TYPES[type] }],
        ],
      ),
      ...at.flatMap(([type, id]): typeof reads => [
        ['records.get', { typeId: TYPES[type], id }],
        ['records.history', { typeId: TYPES[type], id, limit: 100 }],
      ]),
      ['records.search', { query: 'K2HIDDENCITY' }],
      ['records.search', { query: 'k2facts' }],
      ['changes.since', { cursor }],
    ];
    const everything = async (by: typeof byMember) => {
      const answers: [string, unknown][] = [];
      for (const [path, input] of reads) answers.push([path, await done(by(path, input))]);
      const items: { objectKind: string }[] = [];
      let next: string | null = null;
      do {
        const page: { items: typeof items; nextCursor: string | null } = await done(
          by('audit.list', { limit: 100, ...(next === null ? {} : { cursor: next }) }),
        );
        items.push(...page.items);
        next = page.nextCursor;
      } while (next !== null);
      // The log of a company of our own names the states it is registered in: no fact of a customer.
      answers.push(['audit.list', items.filter(({ objectKind }) => objectKind === 'record')]);
      return answers;
    };
    const fields = [
      ...(['tax_exempt', ...PLACE] as const).map((key) => fieldId('company', key)),
      fieldId('product', 'tax_class'),
      ...SHIP_TO.map((key) => fieldId('invoice', key)),
      ...[...JURISDICTION, 'taxability_reason'].map((key) => fieldId('tax', key)),
    ];

    await hold('blind');
    const seen = await everything(byMember);
    for (const [path, answer] of seen) {
      const text = JSON.stringify(answer);
      for (const hidden of [...TEXTS, ...fields]) {
        expect(text, `${path}: ${hidden}`).not.toContain(hidden);
      }
    }
    // Nor what the procedures of invoicing say, of a draft that waits, a posted one and its credit.
    const said = [];
    for (const { id } of [sold, free, open]) {
      said.push(await calculate(byMember, id), await quote(byMember, id), await post(byMember, id));
    }
    said.push(await byMember('invoicing.documents.credit', { id: free.id, commandId: newId() }));
    said.push(await calculate(byMember, note));
    for (const res of said) {
      const text = JSON.stringify(res);
      for (const hidden of [...TEXTS, ...fields]) expect(text).not.toContain(hidden);
    }
    // A question by a hidden field is refused, so that no answer tells what it holds.
    for (const [type, key, value] of [
      ['company', 'region', 'CA'],
      ['company', 'tax_exempt', true],
      ['product', 'tax_class', 'software-as-a-service'],
      ['invoice', 'buyer_region', 'CA'],
      ['tax', 'jurisdiction_name', 'California'],
    ] as const) {
      const root = { op: 'eq', left: { field: fieldId(type, key) }, right: { value } };
      const res = await byMember('records.list', { typeId: TYPES[type], filter: { v: 1, root } });
      expect(res.status, key).toBeGreaterThanOrEqual(400);
    }

    // The control: an admin finds every one of them in the same places.
    const whole = JSON.stringify(await everything(byAdmin));
    for (const hidden of [...TEXTS, ...fields]) expect(whole, hidden).toContain(hidden);
  }, 60_000);
});
