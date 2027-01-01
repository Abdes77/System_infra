// A name that changes hands (keeper's repairs 19, docs/THREAT_MODEL.md row PD-10). A name another
// workspace of ours held before, one deleted since included, is given to a new workspace only with
// a TXT record whose value is that workspace's own; a name nobody held, and a workspace that takes
// its own name back, need nothing. What is kept is a keyed hash of the name and the time.
// The hosting and the DNS lookup are the mocks of `adapters/hosting.ts` and `domain-proof.ts`.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockHostedDomains, setMockDomains } from '../../src/adapters/hosting.ts';
import { domainRecheckJob } from '../../src/custom-domains.ts';
import { hostnameHash, proofRecord, setMockTxtRecords } from '../../src/domain-proof.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';

const app = testApp();
let a: Workspace;
let b: Workspace;
let c: Workspace;

const SURFACES = [
  ['workspace', 'domains'],
  ['portal', 'portalDomains'],
] as const;
type Router = (typeof SURFACES)[number][1];

interface Refusal {
  data?: { reason?: string; record?: { type: string; name: string; value: string } };
}
interface Shown {
  status: string;
  record: { type: string; name: string; value: string } | null;
}
const name = (label = 'hand') => `${unique(label)}.example.test`;
const call = <T>(w: Workspace, procedure: string, input?: unknown) =>
  answer<T>(app.as(w.members.admin.session, w.host).call(procedure, input));
const request = (w: Workspace, router: Router, hostname: string) =>
  call<Shown & Refusal>(w, `${router}.request`, { hostname });
const verify = (w: Workspace, router: Router, hostname: string) =>
  call<Shown>(w, `${router}.verify`, { hostname });
const remove = (w: Workspace, router: Router, hostname: string) =>
  call(w, `${router}.remove`, { hostname });
const sql = <T extends Record<string, unknown>>(text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (conn) => conn.query<T>(text, params));
const holdOf = async (hostname: string) =>
  (
    await sql<{ tenant_id: string | null; held_at: Date }>(
      'select tenant_id, held_at from platform.hostname_holds where name_hash = $1',
      [hostnameHash(hostname)],
    )
  )[0];
const budget = { remainingMs: () => 1000, expired: () => false };

/** The workspace has the name connected; its DNS points at the hosting. */
async function connect(w: Workspace, router: Router, hostname: string): Promise<void> {
  setMockDomains({ [hostname]: { verified: true } });
  expect((await request(w, router, hostname)).status).toBe(200);
  expect((await verify(w, router, hostname)).data.status).toBe('active');
}
/** The TXT record stands in DNS as the workspace `w` was told. */
const prove = (w: Workspace, hostname: string) => {
  const { name: at, value } = proofRecord(w.tenantId, hostname);
  setMockTxtRecords({ [at]: ['another record', value] });
};

beforeAll(async () => {
  [a, b, c] = [await crmWorkspace(), await crmWorkspace(), await crmWorkspace()];
  for (const w of [a, b, c]) {
    await grantTenantFeature(w.tenantId, 'domains.custom');
    await grantTenantFeature(w.tenantId, 'portal.domains');
  }
}, 180_000);
beforeEach(async () => {
  setMockDomains({});
  setMockTxtRecords({});
  const ids = [[a, b, c].map((w) => w.tenantId)];
  await sql('delete from platform.portal_domains where tenant_id = any($1::uuid[])', ids);
  await sql(
    `delete from platform.tenant_domains where tenant_id = any($1::uuid[]) and kind = 'custom'`,
    ids,
  );
});
afterEach(() => vi.unstubAllEnvs());
afterAll(() => {
  setMockDomains({});
  setMockTxtRecords({});
});

describe.each(SURFACES)('a %s name another workspace held', (_kind, router) => {
  it('is refused with the record to create, and given once that record stands', async () => {
    const n = name();
    await connect(a, router, n);
    expect((await remove(a, router, n)).status).toBe(200);

    // A's DNS record still points here: the hosting would verify the name for anybody.
    const refused = await request(b, router, n);
    expect(refused.status).toBe(409);
    expect(refused.data.data).toEqual({
      reason: 'hostname_proof',
      record: proofRecord(b.tenantId, n),
    });
    expect(JSON.stringify(refused.data)).not.toContain(a.tenantId);
    // Nothing is held by the refusal: no row and nothing at the hosting.
    expect((await call<{ domains: unknown[] }>(b, `${router}.list`)).data.domains).toEqual([]);
    expect(mockHostedDomains(router === 'domains' ? 'client' : 'portal')).not.toContain(n);

    // Somebody else's record is no proof.
    prove(c, n);
    expect((await request(b, router, n)).status).toBe(409);
    prove(b, n);
    expect((await request(b, router, n)).status).toBe(200);
    expect((await verify(b, router, n)).data.status).toBe('active');

    // From here on it is B's: A, which held it before, is a stranger to it.
    setMockTxtRecords({});
    expect((await remove(b, router, n)).status).toBe(200);
    expect((await request(a, router, n)).data.data?.reason).toBe('hostname_proof');
    expect((await request(b, router, n)).status).toBe(200);
  });

  it('is not activated once the record is gone again, by a person or by the job', async () => {
    const n = name();
    await connect(a, router, n);
    await remove(a, router, n);
    prove(b, n);
    expect((await request(b, router, n)).status).toBe(200);
    setMockTxtRecords({});
    // While the hosting does not verify the name, its own record comes first and nothing is looked up.
    setMockDomains({});
    expect((await verify(b, router, n)).data).toMatchObject({
      status: 'pending',
      record: { type: 'CNAME' },
    });
    setMockDomains({ [n]: { verified: true } });
    expect((await verify(b, router, n)).data).toMatchObject({
      status: 'pending',
      record: proofRecord(b.tenantId, n),
    });
    await domainRecheckJob().run(b.tenantId, budget);
    const { domains } = (await call<{ domains: Shown[] }>(b, `${router}.list`)).data;
    expect(domains).toMatchObject([{ status: 'pending', record: proofRecord(b.tenantId, n) }]);
  });

  it('is given back to the workspace that held it last without a proof', async () => {
    const n = name();
    await connect(a, router, n);
    await remove(a, router, n);
    await connect(a, router, n);
  });

  it('that never was connected needs no proof: a request alone holds nothing', async () => {
    const n = name();
    expect((await request(a, router, n)).status).toBe(200);
    await remove(a, router, n);
    expect(await holdOf(n)).toBeUndefined();
    await connect(b, router, n);
  });

  it('is noted by the hourly check when it was connected before anybody kept a note', async () => {
    const n = name();
    await connect(a, router, n);
    await sql('delete from platform.hostname_holds where name_hash = $1', [hostnameHash(n)]);
    await domainRecheckJob().run(a.tenantId, budget);
    expect((await holdOf(n))?.tenant_id).toBe(a.tenantId);
    // By the activation itself, before any check.
    const fresh = name();
    await connect(a, router, fresh);
    expect((await holdOf(fresh))?.tenant_id).toBe(a.tenantId);
    // And by the removal, when that comes first.
    await sql('delete from platform.hostname_holds where name_hash = $1', [hostnameHash(n)]);
    await remove(a, router, n);
    expect((await holdOf(n))?.tenant_id).toBe(a.tenantId);
  });
});

describe('the periodic check', () => {
  it('activates nothing once the time of the call is over, and goes on in the next one', async () => {
    const n = name();
    expect((await request(a, 'domains', n)).status).toBe(200);
    setMockDomains({ [n]: { verified: true } });
    const over = { remainingMs: () => 0, expired: () => true };
    await domainRecheckJob().run(a.tenantId, over);
    expect(await holdOf(n)).toBeUndefined();
    await domainRecheckJob().run(a.tenantId, budget);
    expect((await holdOf(n))?.tenant_id).toBe(a.tenantId);
  });

  it('notes a name it disconnects', async () => {
    const n = name();
    await connect(a, 'domains', n);
    await sql('delete from platform.hostname_holds where name_hash = $1', [hostnameHash(n)]);
    await sql(
      `update platform.tenant_domains set failing_since = now() - interval '3 days' where hostname = $1`,
      [n],
    );
    await domainRecheckJob().run(a.tenantId, budget);
    expect((await holdOf(n))?.tenant_id).toBe(a.tenantId);
    expect((await request(b, 'domains', n)).data.data?.reason).toBe('hostname_proof');
  });

  it('touches nothing of a name that became another workspace’s since it was read', async () => {
    const n = name();
    await connect(a, 'domains', n);
    const api = platformApi();
    let reads = 0;
    const removed: string[] = [];
    const stale = {
      hostname: n,
      status: 'active' as const,
      requestedAt: new Date(0),
      checkedAt: new Date(0),
      failingSince: new Date(0),
    };
    await domainRecheckJob({
      platform: {
        domain_due: async (id) => {
          if (++reads > 1) return api.domain_due(id);
          // Read; then A gives the name up and B proves and connects it.
          await remove(a, 'domains', n);
          prove(b, n);
          await connect(b, 'domains', n);
          return [stale];
        },
        domain_check_record: api.domain_check_record,
        domain_deactivate: api.domain_deactivate,
      },
      hosting: {
        check: async () => ({ verified: true }),
        remove: async (h) => void removed.push(h),
      },
    }).run(a.tenantId, budget);
    expect(removed).toEqual([]);
    expect((await holdOf(n))?.tenant_id).toBe(b.tenantId);
    // A note that comes late changes nothing either.
    await api.hostname_hold(a.tenantId, hostnameHash(n), new Date(Date.now() - 60_000));
    expect((await holdOf(n))?.tenant_id).toBe(b.tenantId);
  });
});

describe('across the kinds of names', () => {
  it('a workspace name becomes the portal name of another workspace only with the proof', async () => {
    const n = name();
    await connect(a, 'domains', n);
    await remove(a, 'domains', n);
    expect((await request(b, 'portalDomains', n)).data.data?.reason).toBe('hostname_proof');
    // A itself may use its name for its portal.
    expect((await request(a, 'portalDomains', n)).status).toBe(200);
  });
});

describe('what is kept', () => {
  it('outlives the workspace without its id, and still asks the next one for the proof', async () => {
    const n = name();
    const gone = newId();
    await sql(
      `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       select $1, 'Gone', $2, 'closed', region, database_id, plan_key
         from platform.tenants where id = $3`,
      [gone, unique('gone'), a.tenantId],
    );
    expect(await platformApi().hostname_hold(gone, hostnameHash(n))).toBe(true);
    await sql('delete from platform.tenants where id = $1', [gone]);
    const kept = await holdOf(n);
    expect(kept).toMatchObject({ tenant_id: null });
    setMockDomains({ [n]: { verified: true } });
    expect((await request(b, 'domains', n)).data.data?.reason).toBe('hostname_proof');
    prove(b, n);
    expect((await request(b, 'domains', n)).status).toBe(200);
  });

  it('is a keyed hash and a time: no name, and another key gives another hash', async () => {
    const columns = await sql<{ column_name: string }>(
      `select column_name from information_schema.columns
        where table_schema = 'platform' and table_name = 'hostname_holds' order by 1`,
      [],
    );
    expect(columns.map((r) => r.column_name)).toEqual(['held_at', 'name_hash', 'tenant_id']);
    const n = name();
    const before = hostnameHash(n);
    vi.stubEnv('HOSTNAME_HASH_KEY', 'another-key-of-at-least-32-characters');
    expect(hostnameHash(n)).not.toBe(before);
  });

  it('is out of reach of the client role and of staff but for the two functions', async () => {
    for (const role of ['client', 'admin'] as const) {
      await expect(
        withConn(role, 'platform', (conn) => conn.query('select 1 from platform.hostname_holds')),
      ).rejects.toMatchObject({ code: '42501' });
    }
    const hash = hostnameHash(name());
    await expect(
      withConn('admin', 'platform', (conn) =>
        conn.query('select platform_api.hostname_held_by_other($1::uuid, $2)', [a.tenantId, hash]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      withConn('admin', 'platform', (conn) =>
        conn.query('select platform_api.hostname_hold($1::uuid, $2, null)', [a.tenantId, hash]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    expect(await platformApi().hostname_hold(newId(), hash)).toBe(false);
  });
});
