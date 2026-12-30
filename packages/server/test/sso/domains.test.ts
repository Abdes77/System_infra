// T12ES05: the verified domains of company sign-on (docs/design/part-12.md 2.17, 4.3, 4.4):
// `signin.domainAdd`, `signin.domainCheck`, `signin.domainRemove`, the store (`listDomains`,
// `verifiedDomains`, `isVerifiedAddress`) and the daily recheck `sso.domains.recheck`. The DNS
// lookup is injected (`setSsoTxtResolverForTests`): no test asks live DNS. One `testApp`, three
// workspaces: `a` holds `signin.sso`, `s` holds `signin.scim` alone, `n` holds neither.
import { commitChange, getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { type JobContext, jobByName, registeredSchedules } from '@erp/jobs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { tenantDomain } from '../../src/domain.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import {
  SSO_DOMAINS_RECHECK_JOB,
  ssoDomainsRecheckRun,
} from '../../src/jobs/sso-domains-recheck.ts';
import {
  domainRuleBroken,
  isVerifiedAddress,
  listDomains,
  MAX_SSO_DOMAINS,
  normaliseDomain,
  setSsoTxtResolverForTests,
  verifiedDomains,
} from '../../src/sso/domains.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { seedPlan, unique } from '../request-path/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const app = testApp();
let a: Workspace;
let s: Workspace;
let n: Workspace;

/** The TXT records the injected resolver knows: name -> records (each a list of strings). */
let dns: Record<string, string[][]> = {};
let lookups: string[] = [];
let dnsFails = false;
/** What happens while the next lookup is under way. */
let duringLookup: (() => Promise<unknown>) | null = null;

type ErrorBody = {
  code?: string;
  data?: { reason?: string; issues?: { path: string; code: string }[] };
};
interface Added {
  domain: string;
  record: { type: string; name: string; value: string };
  verifiedAt: string | null;
}
interface Checked {
  domain: string;
  verifiedAt: string | null;
  found: boolean;
}

const sql = <T extends Record<string, unknown> = Record<string, unknown>>(
  w: Workspace,
  text: string,
  params: unknown[] = [],
) =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
    const rows = await c.query(text, params);
    await c.query('commit');
    return rows as unknown as T[];
  });

const call = <T>(w: Workspace, path: string, input?: unknown, cookie = w.members.admin.session) =>
  answer<T>(app.as(cookie, w.host).call(path, input));
const add = (w: Workspace, domain: string) => call<Added>(w, 'signin.domainAdd', { domain });
const check = (w: Workspace, domain: string) => call<Checked>(w, 'signin.domainCheck', { domain });
const remove = (w: Workspace, domain: string) =>
  call<{ domain: string }>(w, 'signin.domainRemove', { domain });
const issues = (r: { data: unknown }) =>
  ((r.data as ErrorBody).data?.issues ?? []).map((i) => `${i.path}:${i.code}`);
const rowOf = async (w: Workspace, domain: string) =>
  (
    await sql<{
      token: string;
      verified_at: Date | null;
      last_checked_at: Date | null;
    }>(
      w,
      'select token, verified_at, last_checked_at from tenant.sso_domains where tenant_id = $1::uuid and domain = $2',
      [w.tenantId, domain],
    )
  )[0];
const domainName = (label = 'corp') => `${unique(label)}.example.com`;
const rowsOfTenant = (w: Workspace) =>
  sql(w, 'select * from tenant.sso_domains where tenant_id = $1::uuid order by domain', [
    w.tenantId,
  ]);
const dropRow = (w: Workspace, domain: string) =>
  sql(w, 'delete from tenant.sso_domains where tenant_id = $1::uuid and domain = $2', [
    w.tenantId,
    domain,
  ]);
const auditActions = async (w: Workspace, domain: string) =>
  (
    await sql<{ action: string }>(
      w,
      'select action from tenant.audit_log where object_id = $1 order by at, id',
      [domain],
    )
  ).map((r) => r.action);

beforeAll(async () => {
  setSsoTxtResolverForTests(async (name) => {
    lookups.push(name);
    await duringLookup?.();
    if (dnsFails) throw new Error('SERVFAIL');
    return dns[name] ?? [];
  });
  const [sso, scim, none] = await Promise.all([
    seedPlan(['core', 'signin.sso']),
    seedPlan(['core', 'signin.scim']),
    seedPlan(['core']),
  ]);
  [a, s, n] = await Promise.all([crmWorkspace(sso), crmWorkspace(scim), crmWorkspace(none)]);
}, 180_000);

afterEach(() => {
  dns = {};
  lookups = [];
  dnsFails = false;
  duringLookup = null;
});

describe('the rules', () => {
  it('normalises: trimmed, lower case, one trailing dot removed', () => {
    expect(normaliseDomain('  Acme-X.COM. ')).toBe('acme-x.com');
    expect(normaliseDomain('acme.com..')).toBe('acme.com.');
  });

  it('refuses what is no domain of email addresses: invalid_domain', async () => {
    for (const bad of [
      '',
      'localhost',
      'a b.com',
      'http://acme.com',
      'acme.com/path',
      'acme.com:8080',
      'a..com',
      '.acme.com',
      'acme.com..',
      '1.2.3.4',
      'acme.123',
      'ünï.com',
      '-a.com',
      `${'a'.repeat(64)}.com`,
    ]) {
      const r = await add(a, bad);
      expect(r.status, bad).toBe(422);
      expect(issues(r), bad).toEqual(['domain:invalid_domain']);
    }
    expect(await rowsOfTenant(a)).toEqual([]);
  });

  it('refuses the platform domains and names under them: platform_domain (also by case and trailing dot)', async () => {
    vi.stubEnv('APP_DOMAIN', 'platform.example');
    vi.stubEnv('TENANT_DOMAIN', 'spaces.example');
    try {
      for (const name of [
        'platform.example',
        'PLATFORM.example.',
        'acme.platform.example',
        'a.b.platform.example',
        'spaces.example',
        'acme.spaces.example',
        'Acme.Spaces.Example.',
      ]) {
        expect(domainRuleBroken(normaliseDomain(name)), name).toBe('platform_domain');
      }
      // A look-alike is a different domain.
      for (const name of ['platform.example.com', 'xplatform.example', 'spaces-example.com']) {
        expect(domainRuleBroken(normaliseDomain(name)), name).toBeNull();
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('refuses the platform domains through the procedure, with the real settings', async () => {
    // The domain the workspaces of this run live under: a's host without its own label.
    const own = a.host.slice(a.host.indexOf('.') + 1);
    expect(tenantDomain()).toBe(own);
    for (const name of [`corp.${own}`, `${own}.`.toUpperCase()]) {
      const r = await add(a, name);
      expect(r.status, name).toBe(422);
      expect(issues(r)[0], name).toMatch(/^domain:(platform_domain|invalid_domain)$/);
    }
    // The workspace host of the tenant itself is under the workspace domain.
    const r = await add(a, a.host);
    expect(issues(r)).toEqual(['domain:platform_domain']);
    expect(await rowsOfTenant(a)).toEqual([]);
  });

  it("refuses one of the tenant's own hostnames: tenant_domain", async () => {
    const custom = `shop.${unique('own')}.example.org`;
    await platformApi().domain_request(a.tenantId, custom);
    const r = await add(a, ` ${custom.toUpperCase()}. `);
    expect(r.status).toBe(422);
    expect(issues(r)).toEqual(['domain:tenant_domain']);
    // Another tenant's custom domain is not this tenant's own name: it may be claimed (and then
    // fails its check, as nobody put the record there).
    const other = await add(s, custom);
    expect(other.status).toBe(200);
    expect(await rowsOfTenant(a)).toEqual([]);
    await remove(s, custom);
  });

  it('refuses more than 20 domains: too_many_domains', async () => {
    const names = Array.from(
      { length: MAX_SSO_DOMAINS - 1 },
      (_, i) => `${unique('many')}${i}.example.net`,
    );
    for (const d of names) {
      await sql(
        a,
        `insert into tenant.sso_domains (tenant_id, domain, token) values ($1::uuid, $2, 'x')`,
        [a.tenantId, d],
      );
    }
    try {
      expect((await add(a, domainName('last'))).status).toBe(200);
      const r = await add(a, domainName('over'));
      expect(r.status).toBe(422);
      expect(issues(r)).toEqual(['domain:too_many_domains']);
      expect(await rowsOfTenant(a)).toHaveLength(MAX_SSO_DOMAINS);
      // Adds at the same time cannot pass the limit together.
      await dropRow(a, names[0] as string);
      const racing = await Promise.all([1, 2, 3].map((i) => add(a, domainName(`race${i}`))));
      expect(racing.map((x) => x.status).sort()).toEqual([200, 422, 422]);
      expect(await rowsOfTenant(a)).toHaveLength(MAX_SSO_DOMAINS);
    } finally {
      await sql(a, 'delete from tenant.sso_domains where tenant_id = $1::uuid', [a.tenantId]);
    }
  });

  it('refuses a domain the tenant has, however it is spelt: duplicate', async () => {
    const d = domainName('dup');
    expect((await add(a, d)).status).toBe(200);
    for (const again of [d, d.toUpperCase(), `${d}.`, `  ${d} `]) {
      const r = await add(a, again);
      expect(r.status, again).toBe(422);
      expect(issues(r), again).toEqual(['domain:duplicate']);
    }
    expect(await rowsOfTenant(a)).toHaveLength(1);
    await remove(a, d);
  });
});

describe('add, check, remove', () => {
  it('add: the record to create, a random 32-byte hex token, nothing verified; audit and event without the token', async () => {
    const d = domainName('add');
    const r = await add(a, ` ${d.toUpperCase()}. `);
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    expect(r.data).toEqual({
      domain: d,
      record: {
        type: 'TXT',
        name: `_vanyre-verify.${d}`,
        value: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
      verifiedAt: null,
    });
    const row = await rowOf(a, d);
    expect(row?.token).toBe(r.data.record.value);
    expect(row?.verified_at).toBeNull();
    expect(await auditActions(a, d)).toEqual(['sso.domain.add']);
    const audit = await sql(a, 'select detail from tenant.audit_log where object_id = $1', [d]);
    expect(JSON.stringify(audit)).not.toContain(r.data.record.value);
    const events = await sql<{ topic: string; payload: unknown }>(
      a,
      `select topic, payload from tenant.outbox where payload->>'domain' = $1`,
      [d],
    );
    expect(events.map((e) => e.topic)).toEqual(['sso.domain.add']);
    expect(JSON.stringify(events)).not.toContain(r.data.record.value);
    const other = await add(a, domainName('add'));
    expect(other.data.record.value).not.toBe(r.data.record.value);
    await remove(a, d);
    await remove(a, other.data.domain);
  });

  it('check: found sets verified_at; not found leaves it null; the lookup asks the record name', async () => {
    const d = domainName('chk');
    const { data } = await add(a, d);
    const miss = await check(a, d);
    expect(miss.data).toEqual({ domain: d, verifiedAt: null, found: false });
    expect(lookups).toEqual([`_vanyre-verify.${d}`]);
    expect((await rowOf(a, d))?.verified_at).toBeNull();
    expect((await rowOf(a, d))?.last_checked_at).toBeNull();

    // Another token, the right token under another name and an unrelated record do not count.
    dns[`_vanyre-verify.${d}`] = [['v=spf1 -all'], ['0'.repeat(64)]];
    dns[`_vanyre-verify.other-${d}`] = [[data.record.value]];
    expect((await check(a, d)).data.found).toBe(false);

    dns[`_vanyre-verify.${d}`] = [['v=spf1 -all'], [data.record.value]];
    const hit = await check(a, ` ${d.toUpperCase()}. `);
    expect(hit.status).toBe(200);
    expect(hit.data.found).toBe(true);
    expect(hit.data.domain).toBe(d);
    expect(hit.data.verifiedAt).toEqual(expect.any(String));
    const row = await rowOf(a, d);
    expect(row?.verified_at?.toISOString()).toBe(hit.data.verifiedAt);
    expect(row?.last_checked_at).not.toBeNull();
    expect(await auditActions(a, d)).toEqual(['sso.domain.add', 'sso.domain.verify']);
    await remove(a, d);
  });

  it('check: a record split into strings counts; a failed lookup is "not found", never an error', async () => {
    const d = domainName('split');
    const { data } = await add(a, d);
    dnsFails = true;
    const failed = await check(a, d);
    expect(failed.status).toBe(200);
    expect(failed.data).toEqual({ domain: d, verifiedAt: null, found: false });
    dnsFails = false;
    const token = data.record.value;
    dns[`_vanyre-verify.${d}`] = [[token.slice(0, 30), token.slice(30)]];
    expect((await check(a, d)).data.found).toBe(true);
    await remove(a, d);
  });

  it('check: a verified domain whose record is gone stays verified (only the recheck unverifies)', async () => {
    const d = domainName('keep');
    const { data } = await add(a, d);
    dns[`_vanyre-verify.${d}`] = [[data.record.value]];
    await check(a, d);
    dns = {};
    const again = await check(a, d);
    expect(again.data.found).toBe(false);
    expect(again.data.verifiedAt).toEqual(expect.any(String));
    expect((await rowOf(a, d))?.verified_at).not.toBeNull();
    await remove(a, d);
  });

  it('remove: the domain goes, a second removal and a check are NOT_FOUND; an unknown domain too', async () => {
    const d = domainName('rm');
    await add(a, d);
    const gone = await remove(a, ` ${d.toUpperCase()}. `);
    expect(gone.status).toBe(200);
    expect(gone.data).toEqual({ domain: d });
    expect(await rowOf(a, d)).toBeUndefined();
    expect(await auditActions(a, d)).toEqual(['sso.domain.add', 'sso.domain.remove']);
    expect((await remove(a, d)).status).toBe(404);
    expect((await check(a, d)).status).toBe(404);
    expect((await check(a, domainName('never'))).status).toBe(404);
    expect((await remove(a, domainName('never'))).status).toBe(404);
    // A name no row can hold, the NUL character PostgreSQL refuses included, is no server error.
    for (const bad of ['not a domain', 'a\u0000b.example.com', '']) {
      expect((await check(a, bad)).status, JSON.stringify(bad)).toBe(404);
      expect((await remove(a, bad)).status, JSON.stringify(bad)).toBe(404);
    }
  });
});

describe('who may use the procedures', () => {
  it('works with signin.sso alone and with signin.scim alone', async () => {
    for (const w of [a, s]) {
      const d = domainName('feat');
      const added = await add(w, d);
      expect(added.status, JSON.stringify(added.data)).toBe(200);
      dns[`_vanyre-verify.${d}`] = [[added.data.record.value]];
      expect((await check(w, d)).data.found).toBe(true);
      expect((await remove(w, d)).status).toBe(200);
    }
  });

  it('a tenant with neither key gets NOT_FOUND on all three and nothing is written or looked up', async () => {
    const d = domainName('none');
    for (const [path, input] of [
      ['signin.domainAdd', { domain: d }],
      ['signin.domainCheck', { domain: d }],
      ['signin.domainRemove', { domain: d }],
      ['signin.domainAdd', { domain: 'not a domain' }],
    ] as const) {
      const r = await call(n, path, input);
      expect(r.status, path).toBe(404);
    }
    expect(await rowsOfTenant(n)).toEqual([]);
    expect(lookups).toEqual([]);
    expect(await sql(n, `select 1 from tenant.audit_log where action like 'sso.%'`)).toEqual([]);
  });

  it('a member without manageMembers gets FORBIDDEN', async () => {
    const d = domainName('forbid');
    for (const [path, input] of [
      ['signin.domainAdd', { domain: d }],
      ['signin.domainCheck', { domain: d }],
      ['signin.domainRemove', { domain: d }],
    ] as const) {
      const r = await call<ErrorBody>(a, path, input, a.members.viewer.session);
      expect(r.status, path).toBe(403);
      expect(r.data.code, path).toBe('FORBIDDEN');
    }
    expect(await rowOf(a, d)).toBeUndefined();
  });

  it('a sign-in older than 15 minutes gets SIGNIN_REQUIRED (reason fresh) and nothing is written', async () => {
    const d = domainName('stale');
    const present = domainName('present');
    await add(a, present);
    const old = await signInAs(a.members.admin.email, a.host);
    const token = decodeURIComponent(
      old.cookie.split('; ').find((c) => c.includes('session_token=')) ?? '',
    )
      .split('=')
      .slice(1)
      .join('=')
      .split('.')[0];
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update auth.session set authenticated_at = now() - interval '2 hours',
                                 created_at = now() - interval '2 hours'
          where token = $1`,
        [token],
      ),
    );
    for (const [path, input] of [
      ['signin.domainAdd', { domain: d }],
      ['signin.domainCheck', { domain: present }],
      ['signin.domainRemove', { domain: present }],
    ] as const) {
      const r = await call<ErrorBody>(a, path, input, old);
      expect(r.status, path).toBe(403);
      expect(r.data, path).toMatchObject({ code: 'SIGNIN_REQUIRED', data: { reason: 'fresh' } });
    }
    expect(await rowOf(a, d)).toBeUndefined();
    expect(await rowOf(a, present)).toBeDefined();
    expect(lookups).toEqual([]);
    // The feature gate comes first: a tenant without the keys does not learn of the step-up.
    expect((await call(n, 'signin.domainAdd', { domain: d }, n.members.admin.session)).status).toBe(
      404,
    );
    await remove(a, present);
  });
});

describe('tenants are separate', () => {
  it("A's check, add and remove never read or change B's rows", async () => {
    const shared = domainName('shared');
    const onlyB = domainName('onlyb');
    await add(s, onlyB);
    const addedA = await add(a, shared);
    const addedS = await add(s, shared);
    // The same name in both tenants has its own token in each.
    expect(addedA.data.record.value).not.toBe(addedS.data.record.value);
    const before = await rowsOfTenant(s);

    // B's own domain is no domain of A.
    expect((await check(a, onlyB)).status).toBe(404);
    expect((await remove(a, onlyB)).status).toBe(404);
    expect(await rowsOfTenant(s)).toEqual(before);

    // B's token published for the shared name verifies B's row and not A's.
    dns[`_vanyre-verify.${shared}`] = [[addedS.data.record.value]];
    expect((await check(a, shared)).data.found).toBe(false);
    expect((await rowOf(a, shared))?.verified_at).toBeNull();
    expect(await rowsOfTenant(s)).toEqual(before);
    expect((await check(s, shared)).data.found).toBe(true);
    expect((await rowOf(a, shared))?.verified_at).toBeNull();

    // A's token verifies A's row only.
    dns[`_vanyre-verify.${shared}`] = [[addedA.data.record.value]];
    expect((await check(a, shared)).data.found).toBe(true);
    expect((await rowOf(s, shared))?.token).toBe(addedS.data.record.value);

    // The store reads only the tenant's own rows.
    expect(await verifiedDomains(getTenantDb(a.tenantId))).toEqual([shared]);
    expect((await listDomains(getTenantDb(a.tenantId))).map((d) => d.domain)).toEqual([shared]);
    expect(await isVerifiedAddress(getTenantDb(a.tenantId), `x@${onlyB}`)).toBe(false);
    await remove(a, shared);
    await remove(s, shared);
    await remove(s, onlyB);
  });
});

describe('the store', () => {
  it('lists, tells the verified ones, and decides an address by the part after the last @, lower case', async () => {
    const db = getTenantDb(a.tenantId);
    const ok = domainName('ok');
    const open = domainName('open');
    const addedOk = await add(a, ok);
    await add(a, open);
    dns[`_vanyre-verify.${ok}`] = [[addedOk.data.record.value]];
    await check(a, ok);
    expect((await listDomains(db)).map((d) => [d.domain, d.verifiedAt !== null])).toEqual([
      [ok, true],
      [open, false],
    ]);
    expect(await verifiedDomains(db)).toEqual([ok]);
    expect(await isVerifiedAddress(db, `Ann@${ok.toUpperCase()}`)).toBe(true);
    expect(await isVerifiedAddress(db, `"a@b"@${ok}`)).toBe(true);
    expect(await isVerifiedAddress(db, `${ok}@other.example.com`)).toBe(false);
    expect(await isVerifiedAddress(db, `ann@${open}`)).toBe(false);
    expect(await isVerifiedAddress(db, `ann@mail.${ok}`)).toBe(false);
    expect(await isVerifiedAddress(db, `ann@${ok}.`)).toBe(false);
    expect(await isVerifiedAddress(db, `ann@${ok}@evil.example.com`)).toBe(false);
    expect(await isVerifiedAddress(db, 'ann')).toBe(false);
    expect(await isVerifiedAddress(db, 'ann@')).toBe(false);
    // As the SQL reads it: nothing is trimmed, and a look-alike that only lower case turns into
    // the domain (the Kelvin sign for the k of "ok") is another address.
    for (const part of [`${ok} `, ` ${ok}`, `${ok}\n`, ok.replace('k', '\u212a'), `${ok}\u0000`]) {
      expect(await isVerifiedAddress(db, `ann@${part}`), JSON.stringify(part)).toBe(false);
    }
    await remove(a, ok);
    await remove(a, open);
  });
});

describe('the daily recheck sso.domains.recheck', () => {
  const DAY = 86_400_000;
  const ctxOf = (w: Workspace): JobContext => {
    const db = getTenantDb(w.tenantId);
    return {
      job: SSO_DOMAINS_RECHECK_JOB,
      tenantId: w.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db,
      actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
      idempotencyKey: `${SSO_DOMAINS_RECHECK_JOB}:${w.tenantId}:${newId()}`,
      commit: (change) => commitChange(db, change),
    };
  };
  /** A verified domain whose record was last found `foundDaysAgo` days ago (null: never since verifying). */
  async function verified(w: Workspace, label: string, foundDaysAgo: number, since = foundDaysAgo) {
    const domain = domainName(label);
    const { data } = await add(w, domain);
    await sql(
      w,
      `update tenant.sso_domains
          set verified_at = now() - make_interval(secs => $3::int),
              last_checked_at = case when $4::int < 0 then null
                                     else now() - make_interval(secs => $4::int) end
        where tenant_id = $1::uuid and domain = $2`,
      [
        w.tenantId,
        domain,
        Math.round(((since + 1) * DAY) / 1000),
        Math.round((foundDaysAgo * DAY) / 1000),
      ],
    );
    return { domain, token: data.record.value };
  }

  it('is registered with a daily schedule through registerServerJobs()', () => {
    registerServerJobs();
    const job = jobByName(SSO_DOMAINS_RECHECK_JOB);
    expect(job).toMatchObject({
      name: SSO_DOMAINS_RECHECK_JOB,
      queue: 'automation',
      feature: 'core',
    });
    expect(registeredSchedules().filter((x) => x.job === job)).toEqual([
      { name: SSO_DOMAINS_RECHECK_JOB, job, everySeconds: 86_400 },
    ]);
  });

  it('keeps a domain found, unverifies one failing 7 days and mails once, leaves one failing 6 days', async () => {
    const found = await verified(a, 'found', 30);
    const lost = await verified(a, 'lost', 7.01);
    const recent = await verified(a, 'recent', 6);
    const unverified = domainName('unverified');
    await add(a, unverified);
    dns[`_vanyre-verify.${found.domain}`] = [[found.token]];
    const since = Date.now();
    const before = await rowOf(a, found.domain);

    await ssoDomainsRecheckRun(ctxOf(a));

    const foundRow = await rowOf(a, found.domain);
    expect(foundRow?.verified_at?.toISOString()).toBe(before?.verified_at?.toISOString());
    expect(foundRow?.last_checked_at?.getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect((await rowOf(a, lost.domain))?.verified_at).toBeNull();
    expect((await rowOf(a, recent.domain))?.verified_at).not.toBeNull();
    // Not verified: not rechecked, nothing looked up.
    expect(lookups.sort()).toEqual(
      [found.domain, lost.domain, recent.domain].map((d) => `_vanyre-verify.${d}`).sort(),
    );
    expect(await auditActions(a, lost.domain)).toEqual(['sso.domain.add', 'sso.domain.unverify']);
    expect(await auditActions(a, found.domain)).toContain('sso.domain.verify');
    expect(await auditActions(a, recent.domain)).toEqual(['sso.domain.add']);

    const mails = await readFakeInboxSince(a.members.admin.email, since);
    expect(mails).toHaveLength(1);
    expect(mails[0]?.subject).toContain(lost.domain);
    expect(mails[0]?.text ?? '').toContain(`_vanyre-verify.${lost.domain}`);
    for (const member of ['sales', 'viewer', 'limited'] as const) {
      expect(await readFakeInboxSince(a.members[member].email, since)).toEqual([]);
    }

    // The next day's run: the unverified domain is not rechecked and no second mail goes.
    lookups = [];
    await ssoDomainsRecheckRun(ctxOf(a));
    expect(lookups).not.toContain(`_vanyre-verify.${lost.domain}`);
    expect(await readFakeInboxSince(a.members.admin.email, since)).toHaveLength(1);
    for (const d of [found, lost, recent]) await remove(a, d.domain);
    await remove(a, unverified);
  });

  it('counts from verified_at for a domain never found since verifying, and a lookup error is not found', async () => {
    const fresh = await verified(a, 'neverfound', -1, 3);
    const stale = await verified(a, 'neverfound-old', -1, 8);
    dnsFails = true;
    await ssoDomainsRecheckRun(ctxOf(a));
    expect((await rowOf(a, fresh.domain))?.verified_at).not.toBeNull();
    expect((await rowOf(a, stale.domain))?.verified_at).toBeNull();
    // A failing lookup never marks a domain as found.
    expect((await rowOf(a, fresh.domain))?.last_checked_at).toBeNull();
    await remove(a, fresh.domain);
    await remove(a, stale.domain);
  });

  it('judges the row again in its change: a record found or a domain removed meanwhile is left alone', async () => {
    const checked = await verified(a, 'meanwhile', 9);
    const since = Date.now();
    duringLookup = () =>
      sql(
        a,
        `update tenant.sso_domains set last_checked_at = now()
          where tenant_id = $1::uuid and domain = $2`,
        [a.tenantId, checked.domain],
      );
    await ssoDomainsRecheckRun(ctxOf(a));
    expect((await rowOf(a, checked.domain))?.verified_at).not.toBeNull();
    expect(await auditActions(a, checked.domain)).toEqual(['sso.domain.add']);
    expect(await readFakeInboxSince(a.members.admin.email, since)).toEqual([]);

    // A domain added again while its old record is being looked up keeps its new, unproven token.
    const pending = domainName('again');
    const first = await add(a, pending);
    dns[`_vanyre-verify.${pending}`] = [[first.data.record.value]];
    duringLookup = () =>
      sql(
        a,
        `update tenant.sso_domains set token = 'new' where tenant_id = $1::uuid and domain = $2`,
        [a.tenantId, pending],
      );
    const raced = await check(a, pending);
    expect(raced.data).toEqual({ domain: pending, verifiedAt: null, found: false });
    expect((await rowOf(a, pending))?.verified_at).toBeNull();
    // Nothing was verified, so the audit log does not say so.
    expect(await auditActions(a, pending)).toEqual(['sso.domain.add']);

    // A domain removed during its check is gone, for the person and for the recheck.
    const gone = await verified(a, 'gone', 1);
    dns[`_vanyre-verify.${gone.domain}`] = [[gone.token]];
    duringLookup = () => dropRow(a, gone.domain);
    expect((await check(a, gone.domain)).status).toBe(404);
    duringLookup = null;
    const later = await verified(a, 'gone-later', 1);
    await remove(a, checked.domain);
    dns = { [`_vanyre-verify.${later.domain}`]: [[later.token]] };
    duringLookup = () => dropRow(a, later.domain);
    await ssoDomainsRecheckRun(ctxOf(a));
    expect(await auditActions(a, later.domain)).toEqual(['sso.domain.add']);
    await remove(a, pending);
  });

  it('does nothing for a tenant with neither key; works with signin.scim alone', async () => {
    const forN = domainName('forn');
    await sql(
      n,
      `insert into tenant.sso_domains (tenant_id, domain, token, verified_at, last_checked_at)
       values ($1::uuid, $2, 'tok', now() - interval '30 days', now() - interval '30 days')`,
      [n.tenantId, forN],
    );
    const lostS = await verified(s, 'scim', 10);
    await ssoDomainsRecheckRun(ctxOf(n));
    expect(lookups).toEqual([]);
    expect((await rowOf(n, forN))?.verified_at).not.toBeNull();
    await ssoDomainsRecheckRun(ctxOf(s));
    expect((await rowOf(s, lostS.domain))?.verified_at).toBeNull();
    await sql(n, 'delete from tenant.sso_domains where tenant_id = $1::uuid', [n.tenantId]);
    await remove(s, lostS.domain);
  });

  it("a run for A never unverifies, reads or mails for B's domains", async () => {
    const ofB = await verified(s, 'ofb', 20);
    const ofA = await verified(a, 'ofa', 20);
    const since = Date.now();
    await ssoDomainsRecheckRun(ctxOf(a));
    expect((await rowOf(a, ofA.domain))?.verified_at).toBeNull();
    const rowB = await rowOf(s, ofB.domain);
    expect(rowB?.verified_at).not.toBeNull();
    expect(lookups).toEqual([`_vanyre-verify.${ofA.domain}`]);
    expect(await readFakeInboxSince(s.members.admin.email, since)).toEqual([]);
    await remove(a, ofA.domain);
    await remove(s, ofB.domain);
  });
});
