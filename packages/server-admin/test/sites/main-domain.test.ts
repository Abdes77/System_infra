// `staff.sites.giveMainDomain` and the alert `sites_main_domain` (TWS12S04, autobuild/SPEC.md Q45.1209):
// the main domain and its `www.` for one website of the owner's own company, and for nobody else. What is
// asked before the names are given and in which order, what each log holds, that no input reaches another
// name, that taking them works whatever became of the company, and when the alert opens and ends.
//
// Who the owner is depends on every active company of the database, so this file has databases of its own.
import type { StaffSiteDetail } from '@erp/api-contract-admin';
import { platformApi, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { mockHostedDomains, readFakeInboxSince, setMockDomains } from '@erp/server/adapters';
import { appDomain } from '@erp/server/domain';
import {
  createSiteGate,
  dropSiteHost,
  resolveSiteHost,
  setRiskCheck,
  siteDomainsOn,
  siteHostResolver,
} from '@erp/server/sites';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../db/test/regions/two-regions.ts';
import { removeDomainOn, requestDomainOn } from '../../../server/src/custom-domains.ts';
import { domainReleaseJob } from '../../../server/src/domain-release.ts';
import { emptySite, person, rowsOf } from '../../../server/test/sites/store-support.ts';
import { nameSite, setFeatures, setTenantStatus } from '../../../server/test/sites/support.ts';
import { FLEET_RULES } from '../../src/fleet/alert-rules.ts';
import { evaluateRules } from '../../src/fleet/alerts.ts';
import { alertText } from '../../src/fleet/text.ts';
import { SITES_MAIN_DOMAIN_RULE } from '../../src/sites/alert-rules.ts';
import {
  accessOf,
  answer,
  company,
  conflict,
  FORBIDDEN,
  GET,
  GIVE_MAIN,
  invalid,
  liveSite,
  member,
  NOT_FOUND,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const REASON = 'Our own website goes online';
const FRESH = { status: 403, data: { code: 'SIGNIN_REQUIRED', data: { reason: 'fresh' } } };
const MAIN = appDomain();
const BOTH = [MAIN, `www.${MAIN}`];
const connected = { [MAIN]: { verified: true }, [`www.${MAIN}`]: { verified: true } };

let regions: TwoRegions;
let owner: TestTenant;
let other: TestTenant;
/** Two websites of the owner's company, and one of the other. */
let siteId: string;
let second: string;
let theirs: string;
const giver = member('giver', ['sites.read', 'sites.mainDomain']);

const sql = (text: string, params: unknown[] = []) => regions.sql('platform', text, params);
const call = (over: Record<string, unknown> = {}, who = giver) =>
  who.call(GIVE_MAIN, { tenantId: owner.tenantId, siteId, on: true, reason: REASON, ...over });
const done = (over: Record<string, unknown> = {}, who = giver) =>
  answer<StaffSiteDetail>(who, GIVE_MAIN, {
    ...{ tenantId: owner.tenantId, siteId, on: true, reason: REASON },
    ...over,
  });
const holders = () =>
  sql(
    `select hostname, tenant_id::text as tenant, site_id::text as site from platform.site_domains
      where kind = 'custom' order by hostname`,
  );
const held = (site = siteId) =>
  BOTH.map((hostname) => ({ hostname, tenant: owner.tenantId, site }));
/** The rows about the main domain in a company's own log, oldest first. */
const logOf = (t: TestTenant) =>
  rowsOf<{ action: string; object: string; staff: string; user: string | null; detail: unknown }>(
    t,
    `select action, object_id as object, actor_staff_id::text as staff, actor_user_id::text as user,
            detail
       from tenant.audit_log
      where tenant_id = $1::uuid and action like 'site.domain.%_main' order by at, id`,
    [t.tenantId],
  );
const everything = async () => [
  await sql('select x::text as r from platform.site_domains x order by 1'),
  await sql('select count(*)::int as n from platform.staff_audit'),
  await Promise.all([owner, other].map(accessOf)),
  await Promise.all([owner, other].map(logOf)),
];
/** The call is refused with `as`, and neither a name nor a log has another row than before. */
async function refused(
  ask: () => Promise<{ status: number; data: unknown }>,
  as: object,
  label = '',
): Promise<void> {
  const before = await everything();
  expect(await ask(), label).toMatchObject(as);
  expect(await everything(), label).toEqual(before);
}

beforeAll(async () => {
  setRiskCheck(() => []);
  regions = await twoRegions();
  for (const [name, value] of Object.entries(regions.stubWithHelpers('eu')))
    vi.stubEnv(name, value);
  [owner, other] = [await company(), await company()];
  [siteId, second, theirs] = [
    await liveSite(owner),
    await emptySite(owner),
    await emptySite(other),
  ];
  await nameSite(owner.tenantId, siteId, `one.sites.example.test`);
  await nameSite(owner.tenantId, second, `two.sites.example.test`);
  await nameSite(other.tenantId, theirs, `theirs.sites.example.test`);
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  setRiskCheck(null);
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);
beforeEach(async () => {
  setMockDomains(connected);
  await sql(`delete from platform.site_domains where kind = 'custom'`);
  for (const t of [owner, other]) await setTenantStatus(t.tenantId, 'active');
  await setFeatures(owner.tenantId, { staff: true, 'sites.domains': true });
  await setFeatures(other.tenantId, { staff: false, 'sites.domains': true });
});
afterEach(() => {
  setMockDomains({});
  vi.unstubAllGlobals();
});

describe('giving and taking', () => {
  it('gives the main domain and its www., which are served like any own name', async () => {
    const gate = (host: string) => createSiteGate({ resolver: siteHostResolver() }).live(host);
    expect(await gate(MAIN)).toEqual({ answer: 'unknown' });
    const given = await done();
    expect(await holders()).toEqual(held());
    expect(given).toMatchObject({ siteId, mainAddress: MAIN });
    expect(given.addresses.filter((a) => a.kind === 'custom')).toEqual(
      BOTH.map((hostname) => ({
        ...{ hostname, kind: 'custom', status: 'active', failingSince: null },
        ...{ requestedAt: expect.any(String), verifiedAt: expect.any(String) },
      })),
    );
    expect(await answer(giver, GET, { tenantId: owner.tenantId, siteId })).toEqual(given);
    for (const host of BOTH) {
      expect(await gate(host)).toMatchObject({
        answer: 'open',
        site: { tenantId: owner.tenantId },
      });
    }
    // The company needs the feature for names of its own, as for every one.
    await setFeatures(owner.tenantId, { 'sites.domains': false });
    for (const host of BOTH) expect(await gate(host)).toMatchObject({ answer: 'off' });
  });

  it('when its company is deleted the names stay connected, and the next one gets them at once', async () => {
    await done();
    await setTenantStatus(owner.tenantId, 'closed');
    const operation = newId();
    await sql(
      `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor, not_before)
       values ($1::uuid, $2::uuid, 'delete', 'running', '{"phase":"names"}', now())`,
      [operation, owner.tenantId],
    );
    try {
      const budget = { remainingMs: () => 10_000, expired: () => false };
      const atHosting: Record<string, { verified: boolean }> = { ...connected };
      await domainReleaseJob({
        memory: { quietUntil: null },
        tenantIds: [owner.tenantId],
        hosting: async (hostname) => {
          delete atHosting[hostname];
          setMockDomains(atHosting);
        },
      }).run('', budget);
    } finally {
      await sql('delete from platform.tenant_operations where id = $1::uuid', [operation]);
    }
    expect(await holders()).toEqual([]);
    dropSiteHost(MAIN);
    const gate = createSiteGate({ resolver: siteHostResolver() });
    for (const host of BOTH) expect(await gate.live(host)).toEqual({ answer: 'unknown' });
    await setFeatures(other.tenantId, { staff: true });
    await done({ tenantId: other.tenantId, siteId: theirs });
    expect(await holders()).toEqual(
      BOTH.map((hostname) => ({ hostname, tenant: other.tenantId, site: theirs })),
    );
  });

  it('a website without a yes is not shown there', async () => {
    await done({ siteId: second });
    const gate = createSiteGate({ resolver: siteHostResolver() });
    expect(await gate.live(MAIN)).toEqual({ answer: 'off', why: 'new' });
  });

  it('forgets at once what this process kept of the website’s names', async () => {
    const main = async () => (await resolveSiteHost('one.sites.example.test'))?.mainHost;
    expect(await main()).toBe('one.sites.example.test');
    await done();
    expect(await main()).toBe(MAIN);
    await done({ on: false });
    expect(await main()).toBe('one.sites.example.test');
  });

  it('on twice and off twice: no error, one row in the company’s log for each change', async () => {
    const who = member('giver', ['sites.mainDomain']);
    const before = (await logOf(owner)).length;
    const first = await done({}, who);
    expect(await done({}, who)).toEqual(first);
    await done({ on: false }, who);
    await done({ on: false }, who);
    expect(await holders()).toEqual([]);
    expect((await logOf(owner)).slice(before).map((row) => row.action)).toEqual([
      'site.domain.give_main',
      'site.domain.take_main',
    ]);
    expect((await who.audit()).map(({ detail }) => [detail.on, detail.changed])).toEqual([
      [true, true],
      [true, false],
      [false, true],
      [false, false],
    ]);
  });

  it('each log holds who, which website and which names; the reason stands on the platform alone', async () => {
    const who = member('giver', ['sites.mainDomain']);
    const reason = `mark${newId().slice(-8)} ${'x'.repeat(400)}`;
    await done({ reason }, who);
    expect(await who.audit()).toEqual([
      {
        action: GIVE_MAIN,
        target: `tenant:${owner.tenantId}`,
        detail: expect.objectContaining({ siteId, on: true, reason, changed: true }),
      },
    ]);
    expect((await logOf(owner)).at(-1)).toEqual({
      ...{ action: 'site.domain.give_main', object: MAIN, staff: who.staffId, user: null },
      detail: { siteId, hostnames: BOTH },
    });
    expect((await accessOf(owner)).at(-1)).toMatchObject({
      ...{ action: 'staff_access.sites_write', staff: who.staffId },
      detail: { procedure: GIVE_MAIN },
    });
    const whole = await rowsOf(
      owner,
      `select a::text as r from tenant.audit_log a where tenant_id = $1::uuid
       union all select o::text from tenant.outbox o where tenant_id = $1::uuid`,
      [owner.tenantId],
    );
    expect(JSON.stringify(whole)).not.toContain(reason.slice(0, 12));
  });
});

describe('what is asked first', () => {
  const minutes = (n: number) => new Date(Date.now() - n * 60_000);

  it('the permission: sites.manage, sites.switch and support are FORBIDDEN, the seeded owner is not', async () => {
    for (const who of [
      member('manager', ['sites.read', 'sites.manage', 'sites.switch']),
      member('support'),
      // Before the age of the sign-in.
      member('manager', ['sites.manage'], minutes(16)),
    ]) {
      await refused(() => call({}, who), FORBIDDEN);
      await refused(() => call({ on: false }, who), FORBIDDEN);
    }
    await done({}, member('owner'));
    expect(await holders()).toEqual(held());
  });

  it('a sign-in of the last 15 minutes: 16 minutes, or a session that does not say, is refused', async () => {
    for (const at of [minutes(16), null, new Date(Number.NaN)]) {
      const who = member('giver', ['sites.mainDomain'], at);
      // Before the ids are looked at.
      for (const over of [{}, { on: false }, { siteId: 'x' }, { tenantId: newId() }]) {
        await refused(() => call(over, who), FRESH);
      }
    }
    await done({}, member('giver', ['sites.mainDomain'], minutes(14)));
  });

  it('the ids and the reason', async () => {
    for (const on of [true, false]) {
      await refused(() => call({ on, siteId: 'x' }), invalid('siteId', 'invalid_id'));
      await refused(() => call({ on, tenantId: 'x' }), invalid('tenantId', 'invalid_id'));
      await refused(() => call({ on, reason: ' ' }), invalid('reason', 'required'));
      await refused(() => call({ on, reason: 'ab' }), invalid('reason', 'too_short'));
      await refused(() => call({ on, reason: 'x'.repeat(501) }), invalid('reason', 'too_long'));
      await refused(() => call({ on, tenantId: newId() }), NOT_FOUND);
    }
    await refused(() => call({ siteId: newId() }), NOT_FOUND);
    await refused(() => call({ siteId: theirs }), NOT_FOUND, 'of another company');
  });

  it('the hosting: both names are connected already, and nothing is connected here', async () => {
    for (const name of BOTH) {
      setMockDomains({ ...connected, [name]: { verified: false } });
      await refused(() => call(), conflict('not_connected'), name);
    }
    setMockDomains(connected);
    const asked: string[] = [];
    vi.stubEnv('HOSTING_API_TOKEN', 'token');
    vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
      asked.push(`${init.method} ${url.pathname}`);
      return Response.json(
        url.pathname.endsWith('/config') ? { misconfigured: false } : { verified: true },
      );
    });
    try {
      // No project of the websites is named.
      await refused(() => call(), conflict('hosting_unavailable'));
      expect(asked).toEqual([]);
      vi.stubEnv('HOSTING_SITE_PROJECT_ID', 'prj_site');
      await done();
      await done({ on: false });
      expect(asked.sort()).toEqual(
        BOTH.flatMap((name) => [
          `GET /v6/domains/${name}/config`,
          `GET /v9/projects/prj_site/domains/${name}`,
        ]).sort(),
      );
    } finally {
      vi.stubEnv('HOSTING_API_TOKEN', undefined);
      vi.stubEnv('HOSTING_SITE_PROJECT_ID', undefined);
    }
    expect(mockHostedDomains('site')).toEqual([]);
  });

  it('a hosting that does not answer changes nothing', async () => {
    vi.stubEnv('HOSTING_API_TOKEN', 'token');
    vi.stubEnv('HOSTING_SITE_PROJECT_ID', 'prj_site');
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 500 }));
    const silent = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await refused(() => call(), { status: 500 });
    } finally {
      silent.mockRestore();
      vi.stubEnv('HOSTING_API_TOKEN', undefined);
      vi.stubEnv('HOSTING_SITE_PROJECT_ID', undefined);
    }
  });
});

describe('nobody else, and no other name', () => {
  it('another company is refused, and nothing is written', async () => {
    const to = { tenantId: other.tenantId, siteId: theirs };
    await refused(() => call(to), conflict('not_the_owner'));
    await setFeatures(other.tenantId, { staff: true });
    await refused(() => call(to), conflict('more_than_one_owner'));
    await refused(() => call(), conflict('more_than_one_owner'));
    await setFeatures(other.tenantId, { staff: false });
    await done();
    // Nor can it take them from the owner's website.
    await answer(giver, GIVE_MAIN, { ...to, on: false, reason: REASON });
    expect(await call({ ...to, siteId, on: false })).toMatchObject(NOT_FOUND);
    expect(await holders()).toEqual(held());
  });

  it('the owner’s company without staff, or closed, is refused', async () => {
    await setFeatures(owner.tenantId, { staff: false });
    await refused(() => call(), conflict('not_the_owner'));
    await setFeatures(owner.tenantId, { staff: true });
    await setTenantStatus(owner.tenantId, 'closed');
    await refused(() => call(), conflict('not_the_owner'));
  });

  it('one website at a time', async () => {
    await done();
    await refused(() => call({ siteId: second }), conflict('hostname_taken'));
    await done({ siteId: second, on: false });
    expect(await holders()).toEqual(held());
    await done({ on: false });
    await done({ siteId: second });
    expect(await holders()).toEqual(held(second));
  });

  it('app., admin., mail. and a name two levels down are reached by no input', async () => {
    const wanted = [
      `app.${MAIN}`,
      `admin.${MAIN}`,
      `mail.${MAIN}`,
      `a.b.${MAIN}`,
      `www.app.${MAIN}`,
    ];
    setMockDomains({
      ...connected,
      ...Object.fromEntries(wanted.map((name) => [name, { verified: true }])),
    });
    for (const name of wanted) {
      for (const field of ['domain', 'hostname', 'name', 'host', 'p_domain', 'address']) {
        await done({ [field]: name });
        expect(await holders(), `${field} ${name}`).toEqual(held());
      }
      await done({ on: false, hostnames: [name] });
      expect(await holders()).toEqual([]);
      for (const over of [{ siteId: name }, { tenantId: name }]) {
        expect((await call(over)).status).toBe(422);
      }
      // The company cannot ask for it, nor for the main domain itself.
      for (const hostname of [name, ...BOTH]) {
        await expect(
          requestDomainOn(siteDomainsOn(siteId), owner.tenantId, person(), hostname),
        ).rejects.toMatchObject({ code: 'RESERVED_HOSTNAME' });
      }
    }
  });

  it('the company can remove them as any own name', async () => {
    await done();
    for (const hostname of BOTH) {
      const surface = siteDomainsOn(siteId);
      expect(await removeDomainOn(surface, owner.tenantId, person(), hostname)).toBe(true);
    }
    expect(await holders()).toEqual([]);
  });
});

describe('taking them from a company that lost the right', () => {
  it('works for one that is closed, has no staff, or is one of several, without the hosting', async () => {
    for (const lose of [
      () => setTenantStatus(owner.tenantId, 'closed'),
      () => setFeatures(owner.tenantId, { staff: false }),
      () => setFeatures(other.tenantId, { staff: true }),
    ]) {
      setMockDomains(connected);
      await done();
      await lose();
      setMockDomains({});
      await done({ on: false });
      expect(await holders()).toEqual([]);
      await setTenantStatus(owner.tenantId, 'active');
      await setFeatures(owner.tenantId, { staff: true });
      await setFeatures(other.tenantId, { staff: false });
    }
  });

  it('works while its deletion runs: the names are gone, and the answer says why there is no more', async () => {
    await done();
    const id = newId();
    await setTenantStatus(owner.tenantId, 'closed');
    await sql(
      `insert into platform.tenant_operations (id, tenant_id, kind, state, not_before, lease_until)
       values ($1::uuid, $2::uuid, 'delete', 'running', now() + interval '1 day',
               now() + interval '1 day')`,
      [id, owner.tenantId],
    );
    const who = member('giver', ['sites.mainDomain']);
    try {
      expect(await call({ on: false }, who)).toMatchObject(conflict('deletion_running'));
      expect(await holders()).toEqual([]);
      expect(await who.audit()).toMatchObject([{ detail: { on: false, changed: true } }]);
    } finally {
      await sql('delete from platform.tenant_operations where id = $1::uuid', [id]);
    }
  });
});

describe('the alert sites_main_domain', () => {
  const MAIL = `main-domain-${newId().slice(-10)}@example.test`;
  const run = () =>
    evaluateRules({
      rules: [SITES_MAIN_DOMAIN_RULE],
      now: new Date(),
      deps: { env: { ALERT_EMAILS: MAIL } },
    });
  const open = async () =>
    (
      await sql(
        `select key, severity, subject_id, params from platform.alerts
          where rule = 'sites_main_domain' and resolved_at is null order by key`,
      )
    ).map((row) => row as { params: { reason: string } });
  afterEach(async () => {
    await sql(`delete from platform.alerts where rule = 'sites_main_domain'`);
  });

  it('is one of the fleet’s rules: critical, of a tenant, every 300 seconds', () => {
    expect(FLEET_RULES).toContain(SITES_MAIN_DOMAIN_RULE);
    expect(SITES_MAIN_DOMAIN_RULE).toMatchObject({
      ...{ code: 'sites_main_domain', severity: 'critical' },
      ...{ subjectKind: 'tenant', everySeconds: 300 },
    });
  });

  it('is quiet while nobody has the names, and while the one owner has them', async () => {
    await setFeatures(other.tenantId, { staff: true });
    expect(await run()).toMatchObject({ opened: 0 });
    await setFeatures(other.tenantId, { staff: false });
    await done();
    expect(await run()).toMatchObject({ opened: 0 });
  });

  it('opens when the holder loses staff, is closed or is not the only one; ends when the names are off', async () => {
    for (const [reason, lose] of [
      ['staff_lost', () => setFeatures(owner.tenantId, { staff: false })],
      ['not_active', () => setTenantStatus(owner.tenantId, 'closed')],
      ['more_than_one', () => setFeatures(other.tenantId, { staff: true })],
    ] as const) {
      await setFeatures(owner.tenantId, { staff: true });
      await setFeatures(other.tenantId, { staff: false });
      await done();
      const since = Date.now();
      await lose();
      expect(await run(), reason).toMatchObject({ opened: 1, emailed: 1 });
      expect(await open()).toEqual([
        {
          key: `sites_main_domain:${owner.tenantId}:${siteId}`,
          severity: 'critical',
          subject_id: owner.tenantId,
          params: { tenantId: owner.tenantId, siteId, reason },
        },
      ]);
      expect(await readFakeInboxSince(MAIL, since)).toHaveLength(1);
      // It stands, and nothing takes the names off by itself.
      expect(await run()).toMatchObject({ opened: 0, updated: 1, resolved: 0 });
      expect(await holders()).toEqual(held());
      await done({ on: false });
      expect(await run()).toMatchObject({ resolved: 1 });
      expect(await open()).toEqual([]);
      await setTenantStatus(owner.tenantId, 'active');
    }
  });

  it('stands for one of the two names as well, and ends when the right is back', async () => {
    for (const gone of BOTH) {
      await done();
      await platformApi().site_domain_deactivate(owner.tenantId, gone);
      await setFeatures(owner.tenantId, { staff: false });
      expect(await run(), gone).toMatchObject({ opened: 1 });
      await setFeatures(owner.tenantId, { staff: true });
      expect(await run(), gone).toMatchObject({ resolved: 1 });
    }
  });

  it('asks only for the companies it was given', async () => {
    await done();
    await setFeatures(owner.tenantId, { staff: false });
    const ask = (tenantIds: string[]) =>
      SITES_MAIN_DOMAIN_RULE.evaluate({ now: new Date(), tenantIds });
    expect(await ask([])).toEqual([]);
    expect(await ask([other.tenantId])).toEqual([]);
    expect(await ask([owner.tenantId])).toHaveLength(1);
  });

  it('its text says which press takes the names off', () => {
    const params = { tenantId: owner.tenantId, siteId, reason: 'staff_lost' };
    const { title, body } = alertText('sites_main_domain', params);
    expect(`${title} ${body}`).not.toMatch(/\{\{/);
    for (const part of [owner.tenantId, siteId, GIVE_MAIN, 'on: false'])
      expect(body).toContain(part);
    for (const reason of SITES_MAIN_DOMAIN_RULE.params.reason as string[]) {
      expect(body).toContain(`${reason}:`);
    }
  });
});
