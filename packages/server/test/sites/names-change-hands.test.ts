// A website's name that changes hands (docs/THREAT_MODEL.md row PD-10; board order 1312): the rules
// of `../domains/names-change-hands.test.ts`, which are functions of `custom-domains.ts` and
// `domain-proof.ts`, hold for the third kind of name too. A name another workspace held before, as a
// website's or as any other kind, is given to a new one only with that workspace's own TXT record.
// The hosting and the DNS lookup are mocks. Workspaces and names of this file only.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mockHostedDomains, setMockDomains } from '../../src/adapters/hosting.ts';
import { type DomainJobOptions, domainRecheckJob } from '../../src/custom-domains.ts';
import { hostnameHash, proofRecord, setMockTxtRecords } from '../../src/domain-proof.ts';
import { siteDomainRules } from '../../src/sites/domains.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import { emptySite } from './store-support.ts';
import { setFeatures } from './support.ts';

type Kind = 'siteDomains' | 'domains' | 'portalDomains';
type Record = { type: string; name: string; value: string };
interface Answer {
  status: string;
  record: Record | null;
  data?: { reason?: string; record?: Record };
}

const app = testApp();
let a: Workspace;
let b: Workspace;
const siteOf = new Map<Workspace, string>();
let sister: string;

const name = () => `${unique('hand')}.example.test`;
const call = <T>(w: Workspace, procedure: string, input: object, kind: Kind, siteId?: string) =>
  answer<T>(
    app.as(w.members.admin.session, w.host).call(`${kind}.${procedure}`, {
      ...input,
      ...(kind === 'siteDomains' ? { siteId: siteId ?? siteOf.get(w) } : {}),
    }),
  );
const request = (w: Workspace, hostname: string, kind: Kind = 'siteDomains', siteId?: string) =>
  call<Answer>(w, 'request', { hostname }, kind, siteId);
const verify = (w: Workspace, hostname: string, kind: Kind = 'siteDomains', siteId?: string) =>
  call<Answer>(w, 'verify', { hostname }, kind, siteId);
const remove = async (w: Workspace, hostname: string, kind: Kind = 'siteDomains') =>
  expect((await call(w, 'remove', { hostname }, kind)).status).toBe(200);
const listed = async (w: Workspace) =>
  (await call<{ domains: Answer[] }>(w, 'list', {}, 'siteDomains')).data.domains;
const sql = <T extends object>(text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (conn) => conn.query(text, params)) as Promise<T[]>;
const holderOf = async (hostname: string) =>
  (
    await sql<{ tenant_id: string | null }>(
      'select tenant_id from platform.hostname_holds where name_hash = $1',
      [hostnameHash(hostname)],
    )
  )[0]?.tenant_id;
const forget = (hostname: string) =>
  sql('delete from platform.hostname_holds where name_hash = $1', [hostnameHash(hostname)]);

/** The workspace has the name connected; its DNS points at the hosting. */
async function connect(w: Workspace, hostname: string, kind: Kind = 'siteDomains'): Promise<void> {
  setMockDomains({ [hostname]: { verified: true } });
  expect((await request(w, hostname, kind)).status).toBe(200);
  expect((await verify(w, hostname, kind)).data.status).toBe('active');
}
/** The TXT record stands in DNS as the workspace was told. */
const prove = (w: Workspace, hostname: string) => {
  const { name: at, value } = proofRecord(w.tenantId, hostname);
  setMockTxtRecords({ [at]: [value] });
};
/** The refusal: `CONFLICT` with the record of the workspace that asks. */
const refusedFor = (w: Workspace, hostname: string) => ({
  status: 409,
  data: { data: { reason: 'hostname_proof', record: proofRecord(w.tenantId, hostname) } },
});

const inTime = { remainingMs: () => 1000, expired: () => false };
const over = { remainingMs: () => 0, expired: () => true };
/** The job as the scheduled route runs it (`src/cron.ts`). */
const job = (w: Workspace, budget = inTime, options: DomainJobOptions = {}) =>
  domainRecheckJob({ more: siteDomainRules(), ...options }).run(w.tenantId, budget);

beforeAll(async () => {
  [a, b] = [await crmWorkspace(), await crmWorkspace()];
  for (const w of [a, b]) {
    await setFeatures(w.tenantId, {
      'sites.core': true,
      'sites.domains': true,
      'domains.custom': true,
      'portal.domains': true,
    });
    siteOf.set(w, await emptySite({ tenantId: w.tenantId, target: 'tenant' }));
  }
  sister = await emptySite({ tenantId: a.tenantId, target: 'tenant' });
}, 180_000);
const clear = async () => {
  setMockDomains({});
  setMockTxtRecords({});
  await sql('delete from platform.site_domains where tenant_id = any($1::uuid[])', [
    [a.tenantId, b.tenantId],
  ]);
};
beforeEach(clear);
afterAll(clear);

describe("a website's name another workspace held", () => {
  it('is refused with the record to create, and given once that record stands', async () => {
    const n = name();
    await connect(a, n);
    await remove(a, n);

    // A's DNS record still points here: the hosting would verify the name for anybody.
    const refused = await request(b, n);
    expect(refused).toMatchObject(refusedFor(b, n));
    expect(JSON.stringify(refused.data)).not.toContain(a.tenantId);
    // Nothing is held by the refusal: no row and nothing at the hosting.
    expect(await listed(b)).toEqual([]);
    expect(mockHostedDomains('site')).not.toContain(n);

    // A's own record is no proof for B.
    prove(a, n);
    expect((await request(b, n)).status).toBe(409);
    prove(b, n);
    expect((await request(b, n)).status).toBe(200);
    expect((await verify(b, n)).data.status).toBe('active');
    expect(await holderOf(n)).toBe(b.tenantId);

    // From here on it is B's: A, which held it before, is a stranger to it.
    setMockTxtRecords({});
    await remove(b, n);
    expect(await request(a, n)).toMatchObject(refusedFor(a, n));
  });

  it('is not activated once the record is gone again, by a person or by the job', async () => {
    const n = name();
    await connect(a, n);
    await remove(a, n);
    prove(b, n);
    expect((await request(b, n)).status).toBe(200);
    setMockTxtRecords({});
    setMockDomains({ [n]: { verified: true } });
    const waits = { status: 'pending', record: proofRecord(b.tenantId, n) };
    expect((await verify(b, n)).data).toMatchObject(waits);
    await job(b);
    expect(await listed(b)).toMatchObject([waits]);
    prove(b, n);
    await job(b);
    expect(await listed(b)).toMatchObject([{ status: 'active', record: null }]);
  });

  it('is its own again without a proof, for another website of the workspace too', async () => {
    const n = name();
    await connect(a, n);
    await remove(a, n);
    expect((await request(a, n, 'siteDomains', sister)).status).toBe(200);
    expect((await verify(a, n, 'siteDomains', sister)).data.status).toBe('active');
  });

  it('needs no proof when it never was connected: a request alone holds nothing', async () => {
    const n = name();
    expect((await request(a, n)).status).toBe(200);
    await remove(a, n);
    expect(await holderOf(n)).toBeUndefined();
    await connect(b, n);
  });

  it('asks the next workspace for the proof when the one that held it was deleted', async () => {
    const n = name();
    await connect(a, n);
    await remove(a, n);
    const gone = newId();
    await sql(
      `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       select $1, 'Gone', $2, 'closed', region, database_id, plan_key
         from platform.tenants where id = $3`,
      [gone, unique('gone'), a.tenantId],
    );
    await sql('update platform.hostname_holds set tenant_id = $1 where name_hash = $2', [
      gone,
      hostnameHash(n),
    ]);
    await sql('delete from platform.tenants where id = $1', [gone]);
    expect(await holderOf(n)).toBeNull();
    expect(await request(b, n)).toMatchObject(refusedFor(b, n));
  });
});

describe('the periodic check notes', () => {
  it("a website's name that was connected before anybody kept a note", async () => {
    const n = name();
    await connect(a, n);
    await forget(n);
    await job(a);
    expect(await holderOf(n)).toBe(a.tenantId);
    // And the removal, when that comes first.
    await forget(n);
    await remove(a, n);
    expect(await holderOf(n)).toBe(a.tenantId);
  });

  it('a name it disconnects, with the feature or without', async () => {
    const n = name();
    await connect(a, n);
    await forget(n);
    await sql(
      `update platform.site_domains set failing_since = now() - interval '3 days' where hostname = $1`,
      [n],
    );
    await setFeatures(a.tenantId, { 'sites.domains': false });
    try {
      await job(a);
      expect(await listed(a)).toEqual([]);
    } finally {
      await setFeatures(a.tenantId, { 'sites.domains': true });
    }
    expect(await holderOf(n)).toBe(a.tenantId);
    expect(await request(b, n)).toMatchObject(refusedFor(b, n));
  });

  it('nothing once the time of the call is over: a name waits for the next one', async () => {
    const n = name();
    expect((await request(a, n)).status).toBe(200);
    setMockDomains({ [n]: { verified: true } });
    await job(a, over);
    expect(await listed(a)).toMatchObject([{ status: 'pending' }]);
    await job(a);
    expect(await listed(a)).toMatchObject([{ status: 'active' }]);
  });
});

describe('across the kinds of names', () => {
  it.each(['domains', 'portalDomains'] as const)('a name of %s', async (other) => {
    const n = name();
    await connect(a, n, other);
    await remove(a, n, other);
    expect(await request(b, n)).toMatchObject(refusedFor(b, n));
    // A itself may use its name for its website.
    await connect(a, n);
    await remove(a, n);
    expect(await request(b, n, other)).toMatchObject(refusedFor(b, n));
  });
});
