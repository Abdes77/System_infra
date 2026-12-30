// The tax provider's account of a legal entity (step T15US04, Q15.136; design part 15, R5): the
// module on tenants of the file's own, then `finance.taxProvider.*` as a client calls them. The
// packs are the shipped ones: `US` leaves the tax to the provider, `SE` rates its own codes.
import { contract, eachProcedure, type ProcedureMeta } from '@erp/api-contract';
import { getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { GRANT_KEYS } from '@erp/permissions';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  getProviderAccount,
  providerAccount,
  setProviderAccount,
} from '../../src/finance/tax-provider-accounts.ts';
import { createEntity, setEntityArchived } from '../../src/money/entities.ts';
import { applyPack } from '../../src/packs/index.ts';
import { testApp } from '../../src/testing.ts';
import { type GrantWorkspace, grantWorkspace, overrideFeatures } from '../permissions/support.ts';
import {
  answer,
  crmWorkspace,
  type Member,
  ROLE_NAMES,
  type Workspace,
} from '../procedures/support.ts';
import {
  actor,
  applied,
  entity,
  type Fixture,
  financeAudit,
  fresh,
  holdings as holdingsOf,
  inOrder,
  issue,
  purgeTenants,
  putBack,
  refusalOf,
  sql,
  stale,
} from './support.ts';

const FIRST = 'acct_1First00000001';
const SECOND = 'acct_1Second0000002';
const GET = 'finance.taxProvider.get';
const SET = 'finance.taxProvider.set';

/** The account rows of the tenant as the table holds them. */
const rowsOf = (f: Pick<Fixture, 't'>) =>
  sql(
    f.t,
    `select legal_entity_id::text as entity, provider, account_ref as ref, version,
            updated_by::text as by, updated_at::text as at
       from tenant.tax_provider_accounts order by legal_entity_id`,
  );
/** Everything a set may write in the tenant. */
const holdings = async (f: Fixture) => ({ ...(await holdingsOf(f)), accounts: await rowsOf(f) });
const events = async (f: Fixture, id: string) =>
  (
    await sql<{ payload: object }>(
      f.t,
      `select payload from tenant.outbox where topic = 'finance.taxProvider.changed'
          and payload ->> 'legalEntityId' = $1 order by id`,
      [id],
    )
  ).map((row) => row.payload);

afterEach(putBack);
afterAll(purgeTenants);

describe('the account of an entity', () => {
  it('is version 0 without one, then set, read and changed, each change audited with both values', async () => {
    const f = await fresh();
    const id = await applied(f, 'US');
    const none = { legalEntityId: id, provider: 'stripe_tax', accountRef: null, version: 0 };
    expect(await getProviderAccount(f.ctx, { legalEntityId: id })).toEqual(none);
    expect(await providerAccount(f.db, id)).toBeNull();

    // An id in upper case is the same entity.
    const first = await setProviderAccount(f.ctx, {
      legalEntityId: id.toUpperCase(),
      accountRef: FIRST,
      expectedVersion: 0,
    });
    expect(first).toEqual({ ...none, accountRef: FIRST, version: 1 });
    expect(await getProviderAccount(f.ctx, { legalEntityId: id })).toEqual(first);
    const second = await setProviderAccount(f.ctx, {
      legalEntityId: id,
      accountRef: SECOND,
      expectedVersion: 1,
    });
    expect(second).toEqual({ ...none, accountRef: SECOND, version: 2 });
    expect(await getProviderAccount(f.ctx, { legalEntityId: id.toUpperCase() })).toEqual(second);
    for (const same of [id, id.toUpperCase()]) {
      expect(await providerAccount(f.db, same)).toEqual({
        provider: 'stripe_tax',
        accountRef: SECOND,
        version: 2,
      });
    }

    expect(await rowsOf(f)).toEqual([
      {
        entity: id,
        provider: 'stripe_tax',
        ref: SECOND,
        version: 2,
        by: actor.userId,
        at: expect.any(String),
      },
    ]);
    const audited = (old: string | null, now: string) => ({
      action: SET,
      object_kind: 'legal_entity',
      actor: actor.userId,
      detail: { changes: { accountRef: [old, now] } },
    });
    expect(await financeAudit(f, id)).toEqual([audited(null, FIRST), audited(FIRST, SECOND)]);
    expect(await events(f, id)).toEqual([{ legalEntityId: id }, { legalEntityId: id }]);
  });

  it('the stored value again writes nothing, after the version was judged', async () => {
    const f = await fresh();
    const id = await applied(f, 'US');
    const input = { legalEntityId: id, accountRef: FIRST };
    const set = await setProviderAccount(f.ctx, { ...input, expectedVersion: 0 });
    const before = await holdings(f);
    expect(await setProviderAccount(f.ctx, { ...input, expectedVersion: 1 })).toEqual(set);
    for (const expectedVersion of [0, 2, -1]) {
      for (const accountRef of [FIRST, SECOND]) {
        const again = { legalEntityId: id, accountRef, expectedVersion };
        expect(await refusalOf(() => setProviderAccount(f.ctx, again))).toEqual(stale);
      }
    }
    expect(await holdings(f)).toEqual(before);
  });

  it('the empty form a tenant restore leaves reads as no account and keeps the version', async () => {
    const f = await fresh();
    const id = await applied(f, 'US');
    await sql(
      f.t,
      `insert into tenant.tax_provider_accounts
         (tenant_id, legal_entity_id, provider, account_ref, version)
       values ($1::uuid, $2::uuid, 'stripe_tax', null, 2)`,
      [f.t.tenantId, id],
      true,
    );
    expect(await providerAccount(f.db, id)).toBeNull();
    const none = { legalEntityId: id, provider: 'stripe_tax', accountRef: null, version: 2 };
    expect(await getProviderAccount(f.ctx, { legalEntityId: id })).toEqual(none);
    const input = { legalEntityId: id, accountRef: FIRST };
    for (const expectedVersion of [0, 1]) {
      const old = { ...input, expectedVersion };
      expect(await refusalOf(() => setProviderAccount(f.ctx, old))).toEqual(stale);
    }
    const set = await setProviderAccount(f.ctx, { ...input, expectedVersion: 2 });
    expect(set).toEqual({ ...none, accountRef: FIRST, version: 3 });
  });

  it('two first sets at once give one row and one CONFLICT, and so do two later ones', async () => {
    const f = await fresh();
    const id = await applied(f, 'US');
    for (const expectedVersion of [0, 1]) {
      const refs = [`acct_1Left000000${expectedVersion}`, `acct_1Right00000${expectedVersion}`];
      const ended = await inOrder(
        f,
        refs.map((accountRef) => {
          const input = { legalEntityId: id, accountRef, expectedVersion };
          return () => setProviderAccount(f.ctx, input);
        }),
      );
      expect(ended).toMatchObject([
        { status: 'fulfilled', value: { accountRef: refs[0], version: expectedVersion + 1 } },
        { status: 'rejected', reason: { code: 'CONFLICT', reason: 'stale_version' } },
      ]);
      const version = expectedVersion + 1;
      expect(await rowsOf(f)).toMatchObject([{ entity: id, ref: refs[0], version }]);
      expect(await financeAudit(f, id)).toHaveLength(version);
      expect(await events(f, id)).toHaveLength(version);
    }
  });

  it('an entity without a country, without a pack, not applied or of a pack with its own rates is refused', async () => {
    const f = await fresh();
    const cases = [
      [await entity(f, null), 'entity_country_missing'],
      [await entity(f, 'JP'), 'no_country_pack'],
      [await entity(f, 'US'), 'pack_not_applied'],
      [await applied(f, 'SE'), 'not_provider_pack'],
    ] as const;
    const before = await holdings(f);
    for (const [legalEntityId, code] of cases) {
      const set = { legalEntityId, accountRef: FIRST, expectedVersion: 0 };
      const wanted = issue('legalEntityId', code);
      expect(await refusalOf(() => getProviderAccount(f.ctx, { legalEntityId }))).toEqual(wanted);
      expect(await refusalOf(() => setProviderAccount(f.ctx, set))).toEqual(wanted);
      expect(await providerAccount(f.db, legalEntityId)).toBeNull();
    }
    expect(await holdings(f)).toEqual(before);
  });

  it('of an archived entity is read, not set, also when the archive came first at once', async () => {
    const f = await fresh();
    const id = await applied(f, 'US');
    const input = { legalEntityId: id, accountRef: FIRST, expectedVersion: 0 };
    const set = await setProviderAccount(f.ctx, input);
    const change = { legalEntityId: id, accountRef: SECOND, expectedVersion: 1 };
    const [archive, late] = await inOrder(f, [
      () => setEntityArchived(f.ctx, { id, archived: true }),
      () => setProviderAccount(f.ctx, change),
    ]);
    expect(archive?.status).toBe('fulfilled');
    expect(late).toMatchObject({
      status: 'rejected',
      reason: { issues: [{ path: 'legalEntityId', code: 'archived' }] },
    });
    const before = await holdings(f);
    expect(await getProviderAccount(f.ctx, { legalEntityId: id })).toEqual(set);
    expect(await providerAccount(f.db, id)).toMatchObject({ accountRef: FIRST });
    for (const accountRef of [FIRST, SECOND]) {
      const again = { ...change, accountRef };
      expect(await refusalOf(() => setProviderAccount(f.ctx, again))).toEqual(
        issue('legalEntityId', 'archived'),
      );
    }
    expect(await holdings(f)).toEqual(before);
  });

  it("another tenant's id is the same NOT_FOUND as an unknown or a malformed one, its row unchanged", async () => {
    const [f, other] = [await fresh(), await fresh()];
    const foreign = await applied(other, 'US');
    const own = { legalEntityId: foreign, accountRef: FIRST, expectedVersion: 0 };
    await setProviderAccount(other.ctx, own);
    const before = [await holdings(f), await holdings(other)];
    for (const legalEntityId of [newId(), 'x', '', foreign, foreign.toUpperCase()]) {
      expect(await refusalOf(() => getProviderAccount(f.ctx, { legalEntityId }))).toBe('NOT_FOUND');
      for (const expectedVersion of [0, 1]) {
        const set = { legalEntityId, accountRef: SECOND, expectedVersion };
        expect(await refusalOf(() => setProviderAccount(f.ctx, set))).toBe('NOT_FOUND');
      }
      expect(await providerAccount(f.db, legalEntityId)).toBeNull();
    }
    expect([await holdings(f), await holdings(other)]).toEqual(before);
  });
});

describe('finance.taxProvider.*', () => {
  interface Refusal {
    code: string;
    data?: { issues?: { path: string; code: string }[]; reason?: string };
  }
  const app = testApp();
  /** The feature on, and a role for each single grant. */
  let granted: GrantWorkspace;
  let on: Workspace;
  /** A second workspace with the feature on. */
  let other: Workspace;
  /** The feature off, with `finance.tax` on, which does not open it. */
  let off: Workspace;
  /** The feature on and payment 15 days overdue: read-only. */
  let unpaid: Workspace;

  beforeAll(async () => {
    const key = 'finance.tax_provider';
    [granted, other, off, unpaid] = await Promise.all([
      grantWorkspace({ features: { [key]: true } }),
      crmWorkspace(),
      crmWorkspace(),
      crmWorkspace(),
    ]);
    on = granted.ws;
    await overrideFeatures(other.tenantId, { [key]: true });
    await overrideFeatures(unpaid.tenantId, { [key]: true });
    await overrideFeatures(off.tenantId, { 'finance.tax': true });
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
         values ($1::uuid, $2, now())
         on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
        [unpaid.tenantId, new Date(Date.now() - 15 * 86_400_000)],
      ),
    );
    expect((await platformApi().billing_stage(unpaid.tenantId)).stage).toBe('restricted');
  }, 180_000);

  const contextOf = (ws: Workspace) => ({
    db: getTenantDb(ws.tenantId),
    actor,
    tenant: { id: ws.tenantId, name: 'Finance Co' },
    limits: { 'money.entities': 500 },
  });
  /** A new entity of `country` in `ws` with its pack applied, made past the API. */
  async function company(ws: Workspace, country = 'US'): Promise<string> {
    const code = `P${newId().replaceAll('-', '').slice(-7).toUpperCase()}`;
    const input = { code, name: `Entity ${code}`, baseCurrency: 'USD', country };
    const { id } = await createEntity(contextOf(ws), input);
    await applyPack(contextOf(ws), { legalEntityId: id });
    return id;
  }
  const call = <T = Refusal>(ws: Workspace, m: Member, path: string, input: unknown) =>
    answer<T>(app.as(m.session, ws.host).call(path, input));
  /** Everything a call may write in a workspace. */
  const left = (ws: Workspace) =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const [row] = await c.query(
        `select (select json_agg(a order by legal_entity_id)
                   from tenant.tax_provider_accounts a) as accounts,
                (select count(*) from tenant.audit_log)::int as audit,
                (select count(*) from tenant.outbox)::int as outbox,
                (select count(*) from tenant.change_log)::int as feed`,
      );
      await c.query('commit');
      return row;
    });
  /** The call is refused so, and nothing of the workspace changes. */
  async function refused(
    [ws, m]: readonly [Workspace, Member],
    path: string,
    input: unknown,
    [status, body]: readonly [number, object],
  ): Promise<void> {
    const before = await left(ws);
    const res = await call(ws, m, path, input);
    const at = `${path} ${JSON.stringify(input)} ${JSON.stringify(res.data)}`;
    expect(res.status, at).toBe(status);
    expect(res.data, at).toMatchObject(body);
    expect(await left(ws), at).toEqual(before);
  }
  const setOf = (legalEntityId: string, accountRef = FIRST, expectedVersion = 0) => ({
    legalEntityId,
    accountRef,
    expectedVersion,
  });
  const calls = (legalEntityId: string) =>
    [
      [GET, { legalEntityId }],
      [SET, setOf(legalEntityId)],
    ] as const;
  const FORBIDDEN = [403, { code: 'FORBIDDEN' }] as const;
  const NOT_FOUND = [404, { code: 'NOT_FOUND' }] as const;

  it('are exactly two procedures, a read and a change, of their feature and the grant customize', () => {
    const found: Record<string, unknown> = {};
    eachProcedure(contract, (path, p) => {
      if (path[0] !== 'finance' || path[1] !== 'taxProvider') return;
      const { meta } = (p as { '~orpc': { meta: ProcedureMeta } })['~orpc'];
      const { scope, feature, grant, effect } = meta;
      found[path.join('.')] = { scope, feature, grant, effect };
    });
    const both = { scope: 'tenant', feature: 'finance.tax_provider', grant: 'customize' };
    expect(found).toEqual({
      [GET]: { ...both, effect: 'read' },
      [SET]: { ...both, effect: 'change' },
    });
  });

  it('the admin sets, reads and changes the account; a stale version is CONFLICT', async () => {
    const { admin } = on.members;
    const id = await company(on);
    const none = { legalEntityId: id, provider: 'stripe_tax', accountRef: null, version: 0 };
    const first = { ...none, accountRef: FIRST, version: 1 };
    const second = { ...none, accountRef: SECOND, version: 2 };
    const get = () => call(on, admin, GET, { legalEntityId: id });
    expect(await get()).toMatchObject({ status: 200, data: none });
    expect(await call(on, admin, SET, setOf(id))).toMatchObject({ status: 200, data: first });
    const unchanged = await left(on);
    const again = await call(on, admin, SET, setOf(id, FIRST, 1));
    expect(again).toMatchObject({ status: 200, data: first });
    expect(await left(on)).toEqual(unchanged);
    const change = setOf(id, SECOND, 1);
    expect(await call(on, admin, SET, change)).toMatchObject({ status: 200, data: second });
    const conflict = [409, { code: 'CONFLICT', data: { reason: 'stale_version' } }] as const;
    await refused([on, admin], SET, change, conflict);
    expect((await get()).data).toEqual(second);
  });

  it('two first sets at once: one is answered, the other is CONFLICT', async () => {
    const { admin } = on.members;
    const id = await company(on);
    const answers = await Promise.all(
      [FIRST, SECOND].map((ref) => call(on, admin, SET, setOf(id, ref))),
    );
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
    const won = answers.find((a) => a.status === 200);
    expect(won?.data).toMatchObject({ version: 1 });
    expect((await call(on, admin, GET, { legalEntityId: id })).data).toEqual(won?.data);
  });

  it('take only an account id of the form acct_... and no unknown member', async () => {
    const as = [on, on.members.admin] as const;
    const id = await company(on);
    const forms = [
      '',
      'acct_',
      'acct_1234567',
      `acct_${'a'.repeat(65)}`,
      'sk_live_1234567890',
      'acct_1234 5678',
      `${FIRST}\n`,
      ` ${FIRST}`,
      null,
    ];
    for (const accountRef of forms) {
      await refused(as, SET, { ...setOf(id), accountRef }, [400, {}]);
    }
    for (const [path, input] of calls(id)) {
      await refused(as, path, { ...input, provider: 'stripe_tax' }, [400, {}]);
    }
    const { expectedVersion: _, ...unversioned } = setOf(id);
    await refused(as, SET, unversioned, [400, {}]);
    for (const [n, accountRef] of ['acct_12345678', `acct_${'a'.repeat(64)}`].entries()) {
      expect((await call(...as, SET, setOf(id, accountRef, n))).status, accountRef).toBe(200);
    }
  });

  it('an entity of a pack with its own rates is VALIDATION', async () => {
    const id = await company(on, 'SE');
    const data = { issues: [{ path: 'legalEntityId', code: 'not_provider_pack' }] };
    for (const [path, input] of calls(id)) {
      await refused([on, on.members.admin], path, input, [422, { code: 'VALIDATION', data }]);
    }
  });

  it("another workspace's entity answers exactly as a random and a malformed id, its row unchanged", async () => {
    const { admin } = on.members;
    const foreign = await company(other);
    expect((await call(other, other.members.admin, SET, setOf(foreign))).status).toBe(200);
    const before = [await left(on), await left(other)];
    const paths = [
      [GET, {}],
      [SET, { accountRef: SECOND, expectedVersion: 0 }],
      // The version of the other's row: with it the set would be a valid change there.
      [SET, { accountRef: SECOND, expectedVersion: 1 }],
      [SET, { accountRef: FIRST, expectedVersion: 1 }],
    ] as const;
    for (const [path, more] of paths) {
      const unknown = await call(on, admin, path, { legalEntityId: newId(), ...more });
      expect(unknown).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
      for (const legalEntityId of [foreign, foreign.toUpperCase(), 'x', '', 'x'.repeat(200)]) {
        const res = await call(on, admin, path, { legalEntityId, ...more });
        expect(res, `${path} ${legalEntityId}`).toEqual(unknown);
      }
    }
    expect([await left(on), await left(other)]).toEqual(before);
  });

  it('a member without customize is refused, whatever other grant it has and whether the id exists', async () => {
    const id = await company(on);
    for (const [path, input] of [...calls(id), ...calls(newId())]) {
      for (const role of ROLE_NAMES.filter((name) => name !== 'admin')) {
        await refused([on, on.members[role]], path, input, FORBIDDEN);
      }
    }
    const { hold, mover } = { hold: granted.hold, mover: on.mover };
    const others = GRANT_KEYS.filter((key) => key !== 'customize');
    expect(others.length).toBeGreaterThan(0);
    for (const grant of others) {
      await hold(grant);
      for (const [path, input] of calls(id)) {
        const res = await granted.call(mover, path, input);
        expect(res, `${grant} ${path}`).toMatchObject({ status: 403, data: { code: 'FORBIDDEN' } });
      }
    }
    // The control: the same member with `customize` and nothing else.
    await hold('customize');
    for (const [path, input] of calls(id)) {
      expect((await granted.call(mover, path, input)).status, path).toBe(200);
    }
  });

  it('with the feature off they are NOT_FOUND, for the admin too', async () => {
    const id = await company(off);
    for (const [path, input] of calls(id)) {
      for (const role of ROLE_NAMES)
        await refused([off, off.members[role]], path, input, NOT_FOUND);
    }
  });

  it('in a read-only workspace get answers and set is refused', async () => {
    const { admin } = unpaid.members;
    const id = await company(unpaid);
    await setProviderAccount(contextOf(unpaid), setOf(id));
    const stored = { accountRef: FIRST, version: 1 };
    const get = await call(unpaid, admin, GET, { legalEntityId: id });
    expect(get).toMatchObject({ status: 200, data: stored });
    const change = setOf(id, SECOND, 1);
    await refused([unpaid, admin], SET, change, [402, { code: 'TENANT_READ_ONLY' }]);
  });
});
