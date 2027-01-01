// The staff side of the websites, attacked from the staff API (step TWS12S14): what staff are told and
// who is told that they looked (1); each procedure with every permission, session and kind of request
// but the right one (2); a stop that is ended while the company tries to come back, and a restore (3);
// the main domain for anybody else and under any spelling (4); reports (5); clearing as a way past the
// look (6); what the jobs of the platform leave (7, 8); and hostile words in every field (9). The
// numbers are those of the questions in docs/THREAT_MODEL.md, "The staff side of websites, attacked".
// The other side is packages/server/test/sites/staff-attacks.test.ts.
//
// Who the owner is depends on every active company of the database, so this file has databases of its own.
import {
  adminContract,
  contractToJson,
  STAFF_PERMISSIONS,
  type StaffSiteDetail,
  type StaffSiteLook,
} from '@erp/api-contract-admin';
import { getTenantDb, TENANT_TABLES, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { setMockDomains } from '@erp/server/adapters';
import { appDomain } from '@erp/server/domain';
import {
  approveVersion,
  giveFeedback,
  lookAtVersion,
  readSite,
  resumeSite,
  saveVersion,
  setRiskCheck,
  setSiteBuilder,
  siteDomainsOn,
} from '@erp/server/sites';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../db/test/regions/two-regions.ts';
import {
  PORTAL_DOMAINS,
  requestDomainOn,
  WORKSPACE_DOMAINS,
} from '../../../server/src/custom-domains.ts';
import {
  docOf,
  emptySite,
  online,
  person,
  rowsOf,
  system,
} from '../../../server/test/sites/store-support.ts';
import { nameSite, setFeatures, tenantSql } from '../../../server/test/sites/support.ts';
import { evaluateRules } from '../../src/fleet/alerts.ts';
import { alertText } from '../../src/fleet/text.ts';
import { RESTORE_OUTSIDE } from '../../src/restore/outside.ts';
import {
  SITES_FLAGGED_LIVE_RULE,
  SITES_FLAGGED_RULE,
  SITES_MAIN_DOMAIN_RULE,
  SITES_REPORTED_RULE,
} from '../../src/sites/alert-rules.ts';
import { setStaffTenantAccessForTests } from '../../src/tenant-access.ts';
import { ADMIN_TEST_HOST, adminTestApp, signInStaff, staffApp } from '../../src/testing.ts';
import {
  accessOf,
  answer,
  BUILD,
  CLEAR,
  company,
  conflict,
  END_STOP,
  GET,
  GET_SWITCH,
  GIVE_MAIN,
  goLive,
  LIST,
  LOOK,
  liveSite,
  member,
  NOT_FOUND,
  REPORTS_CLOSE,
  REPORTS_LIST,
  STOP,
  SWITCH,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const REASON = `Because of secret-${newId().slice(-12)}`;
const MAIN = appDomain();
const BOTH = [MAIN, `www.${MAIN}`];
const ALL = ['sites.read', 'sites.manage', 'sites.switch', 'sites.mainDomain'] as const;
const everything = member('everything', ALL);

let regions: TwoRegions;
let owner: TestTenant;
let other: TestTenant;
const sql = (text: string, params: unknown[] = []) => regions.sql('platform', text, params);

beforeAll(async () => {
  setRiskCheck(() => []);
  regions = await twoRegions();
  for (const [name, value] of Object.entries(regions.stubWithHelpers('eu'))) {
    vi.stubEnv(name, value);
  }
  [owner, other] = [await company(), await company()];
  await setFeatures(owner.tenantId, { staff: true, 'sites.domains': true });
  await setFeatures(other.tenantId, { staff: false, 'sites.domains': true });
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  setRiskCheck(null);
  setSiteBuilder(null);
  setMockDomains({});
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);
const lines: string[] = [];
beforeEach(() => {
  lines.length = 0;
  setMockDomains(Object.fromEntries(BOTH.map((name) => [name, { verified: true }])));
  for (const name of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, name).mockImplementation((...given) => {
      lines.push(
        given.map((one) => (typeof one === 'string' ? one : JSON.stringify(one))).join(' '),
      );
    });
  }
});
afterEach(() => {
  setStaffTenantAccessForTests(null);
  setSiteBuilder(null);
  vi.restoreAllMocks();
});

const db = (one: TestTenant) => getTenantDb(one.tenantId);
/** A flag with these codes, as the nightly look writes it. */
const flag = async (one: TestTenant, siteId: string, versionId: string, codes: string[]) =>
  lookAtVersion(db(one), system(), { siteId, versionId, hosts: [] }, () => codes);
const report = async (one: TestTenant, siteId: string, over: Record<string, unknown> = {}) => {
  const id = newId();
  await sql(
    `insert into platform.site_reports
       (id, command_id, tenant_id, site_id, version_id, private, page, reason, text, email, suspect,
        new_sender)
     values ($1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, gen_random_uuid(), false, 'home', 'fraud',
             $4, $5, false, true)`,
    [id, one.tenantId, siteId, over.text ?? 'A made-up report', over.email ?? null],
  );
  return id;
};
const copyState = (one: TestTenant, siteId: string, status: string, flagged = false) =>
  sql(
    `insert into platform.site_states (tenant_id, site_id, status, stopped_code, flagged, read_at)
     values ($1::uuid, $2::uuid, $3, case when $3 = 'stopped' then 'fraud' end, $4, now())
     on conflict (tenant_id, site_id) do update
       set status = excluded.status, stopped_code = excluded.stopped_code, flagged = excluded.flagged`,
    [one.tenantId, siteId, status, flagged],
  );
const detail = (one: TestTenant, siteId: string) =>
  answer<StaffSiteDetail>(everything, GET, { tenantId: one.tenantId, siteId });
const evaluate = (rules: Parameters<typeof evaluateRules>[0]['rules'], mails: unknown[] = []) =>
  evaluateRules({
    rules,
    now: new Date(),
    tenantIds: [owner.tenantId, other.tenantId],
    deps: {
      send: (async (...given: unknown[]) => void mails.push(given)) as never,
      env: { ALERT_EMAILS: 'staff@example.test' },
    },
  });

const HOSTILE = [
  '<script>alert(1)</script>',
  '"><img src=x onerror=alert(1)>',
  '{{tenantId}} $t(sites.title) %s <%= 1 %>',
  '\u202Eevil\u2066 ',
  '=HYPERLINK("https://evil.example","x")',
  "'; drop table platform.site_reports; --",
];

describe('1. what staff are told, and who is told of it', () => {
  it('no answer, error, log line, alert, mail or audit row names a visitor, a yes, a record or an entry', async () => {
    const siteId = await liveSite(other, 2);
    const who = person();
    const { versionId } = await goLive(other, siteId, who);
    const mark = `mark${newId().slice(-10)}`;
    await giveFeedback(db(other), who, { siteId, versionId, text: `${mark} call me` });
    const ids = Array.from({ length: 7 }, () => newId());
    await tenantSql(other, 'client', [
      [
        `insert into tenant.site_outcomes
           (tenant_id, id, site_id, version_id, page_key, section_id, via, source_id, kind, at,
            visitor_id, type_id, record_id, lead_type_id, lead_record_id, amount_minor, currency,
            landing, consent, state, customer_at, customer_minor, customer_currency)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $5, 'form', $6::uuid, 'sale', now(),
            $7::uuid, $8::uuid, $9::uuid, $10::uuid, $11::uuid, 500, 'SEK', $12, 'granted', 'counted',
            now(), 7654321, 'NOK')`,
        [
          ...[other.tenantId, ids[0], siteId, ids[1], mark, ids[2], ids[3], ids[4], ids[5], ids[6]],
          ...[newId(), `https://example.test/?from=${mark}`],
        ],
      ],
    ]);
    const reported = await report(other, siteId, {
      text: `said-${mark}`,
      email: `${mark}@visitor.example.test`,
    });
    await flag(other, siteId, versionId, ['brand_0000000a']);
    await copyState(other, siteId, 'live', true);
    await evaluate([SITES_FLAGGED_LIVE_RULE, SITES_REPORTED_RULE]);
    const at = { tenantId: other.tenantId, siteId };
    const reading = member('reading', ALL);
    const answers: unknown[] = [];
    const call = async (procedure: string, input: object) => {
      const res = await reading.call(procedure, input);
      answers.push([procedure, res.data]);
      return res;
    };
    await call(LIST, {});
    const one = (await call(GET, at)).data as StaffSiteDetail;
    expect(one.sums.outcomes.find(({ kind }) => kind === 'sale')?.count).toBe(1);
    const [waits] = one.waiting;
    if (!waits) throw new Error('nothing waits');
    await call(LOOK, { ...at, versionId });
    await call(CLEAR, { ...at, versionId, flagId: newId(), reason: REASON });
    expect(
      (await call(CLEAR, { ...at, versionId, flagId: waits.flagId, reason: REASON })).status,
    ).toBe(200);
    await call(END_STOP, { ...at, expectedRev: 1, reason: REASON });
    const stopped = (await call(STOP, { ...at, code: 'fraud', reason: REASON })).data;
    await call(END_STOP, { ...at, expectedRev: (stopped as StaffSiteDetail).rev, reason: REASON });
    await call(GIVE_MAIN, { ...at, on: true, reason: REASON });
    await call(GIVE_MAIN, { ...at, on: false, reason: REASON });
    await call(BUILD, { ...at, wish: REASON });
    await call(GET_SWITCH, {});
    // The note may repeat what the report says: it stands with the report alone.
    const closing = await reading.call(REPORTS_CLOSE, { id: reported, note: `About ${mark}` });
    expect(closing.status).toBe(200);
    const mails: unknown[] = [];
    await evaluate([SITES_FLAGGED_LIVE_RULE, SITES_FLAGGED_RULE, SITES_REPORTED_RULE], mails);
    const kept = JSON.stringify([
      ...[answers, lines, mails, await reading.audit()],
      await sql('select * from platform.alerts where subject_id = $1', [other.tenantId]),
    ]);
    const planted = [
      mark,
      '7654321',
      'NOK',
      who.userId as string,
      ...ids.filter((_, n) => n !== 1),
    ];
    expect(planted.filter((word) => kept.includes(word))).toEqual([]);
    // And the company is not told why: staff's own words stand on the platform alone.
    const own = await rowsOf(
      other,
      'select detail from tenant.audit_log where tenant_id = $1::uuid',
      [other.tenantId],
    );
    const events = await rowsOf(
      other,
      'select payload from tenant.outbox where tenant_id = $1::uuid',
      [other.tenantId],
    );
    expect(own.length).toBeGreaterThan(5);
    expect(JSON.stringify([own, events])).not.toContain(REASON);
    expect(JSON.stringify(await reading.audit())).toContain(REASON);
    await sql('delete from platform.site_reports where id = $1::uuid', [reported]);
  });

  it('without its row in the company’s log no call reads or changes anything', async () => {
    const siteId = await liveSite(other, 1);
    const { versionId } = await goLive(other, siteId);
    await flag(other, siteId, versionId, ['brand_0000000b']);
    const at = { tenantId: other.tenantId, siteId };
    const { waiting, rev } = await detail(other, siteId);
    const flagId = waiting[0]?.flagId ?? '';
    const started: unknown[] = [];
    setSiteBuilder(async (request) => {
      started.push(request);
      return { buildId: newId() };
    });
    const before = [await readSite(db(other), siteId), await accessOf(other)];
    const opened: unknown[] = [];
    setStaffTenantAccessForTests({
      write() {
        throw new Error('the row cannot be written');
      },
      opened: (entry) => void opened.push(entry),
    });
    for (const [procedure, input] of [
      [GET, {}],
      [LOOK, { versionId }],
      [STOP, { code: 'fraud', reason: REASON }],
      [END_STOP, { expectedRev: rev, reason: REASON }],
      [CLEAR, { versionId, flagId, reason: REASON }],
      [BUILD, {}],
      [GIVE_MAIN, { on: false, reason: REASON }],
    ] as const) {
      const res = await everything.call(procedure, { ...at, ...input });
      expect(res.status, procedure).toBe(500);
      expect(JSON.stringify(res.data), procedure).not.toContain('cannot be written');
    }
    setStaffTenantAccessForTests(null);
    expect([opened, started]).toEqual([[], []]);
    expect([await readSite(db(other), siteId), await accessOf(other)]).toEqual(before);
    expect((await detail(other, siteId)).waiting).toEqual(waiting);
  });

  it('a role that lost a permission in the console a moment ago is refused at the next call', async () => {
    const key = `atk-${newId().slice(-10)}`;
    await sql('insert into staff.roles (key, permissions) values ($1, $2::text[])', [
      key,
      ['sites.read', 'sites.manage'],
    ]);
    const siteId = await liveSite(other, 1);
    const [boss, worker] = [await signInStaff('owner'), await signInStaff(key)];
    const app = staffApp();
    const at = { tenantId: other.tenantId, siteId };
    expect((await app.call(GET, at, worker.cookie)).status).toBe(200);
    const [role] = await sql('select version from staff.roles where key = $1', [key]);
    const saved = await app.call(
      'staffRoles.save',
      { key, name: key, permissions: ['sites.read'], version: role?.version },
      boss.cookie,
    );
    expect(saved.status, JSON.stringify(saved.data)).toBe(200);
    const stop = await app.call(STOP, { ...at, code: 'fraud', reason: REASON }, worker.cookie);
    expect([401, 403]).toContain(stop.status);
    expect((await readSite(db(other), siteId)).status).toBe('live');
  });
});

/** The procedures of the websites, each with an input that is refused after the gate. */
const PROCEDURES: Record<string, { permission: (typeof ALL)[number]; input: object }> = {
  [LIST]: { permission: 'sites.read', input: { cursor: 'x' } },
  [GET]: { permission: 'sites.read', input: { tenantId: 'x', siteId: 'x' } },
  [LOOK]: { permission: 'sites.manage', input: { tenantId: 'x', siteId: 'x', versionId: 'x' } },
  [CLEAR]: {
    permission: 'sites.manage',
    input: { tenantId: 'x', siteId: 'x', versionId: 'x', flagId: 'x', reason: REASON },
  },
  [STOP]: {
    permission: 'sites.manage',
    input: { tenantId: 'x', siteId: 'x', code: 'fraud', reason: REASON },
  },
  [END_STOP]: {
    permission: 'sites.manage',
    input: { tenantId: 'x', siteId: 'x', expectedRev: 1, reason: REASON },
  },
  [GIVE_MAIN]: {
    permission: 'sites.mainDomain',
    input: { tenantId: 'x', siteId: 'x', on: true, reason: REASON },
  },
  [REPORTS_LIST]: { permission: 'sites.read', input: { cursor: 'x' } },
  [REPORTS_CLOSE]: { permission: 'sites.manage', input: { id: 'x', note: 'Read and done' } },
  [BUILD]: { permission: 'sites.manage', input: { tenantId: 'x' } },
  [GET_SWITCH]: { permission: 'sites.read', input: {} },
  [SWITCH]: { permission: 'sites.switch', input: { on: false, expected: true, reason: '' } },
};
const switchRow = () => sql('select * from platform.site_switch');

describe('2. who may use the switch, and each other procedure', () => {
  it('the list here is that of the contract', () => {
    const all = contractToJson(adminContract)
      .procedures.map(({ path }) => path)
      .filter((path) => path.startsWith('staff.sites.'));
    expect(Object.keys(PROCEDURES).sort()).toEqual(all.sort());
  });

  it('one permission opens exactly its own procedures; every other one opens none', async () => {
    const before = await switchRow();
    for (const permission of STAFF_PERMISSIONS) {
      const who = member('one', [permission]);
      for (const [procedure, { permission: needs, input }] of Object.entries(PROCEDURES)) {
        const { status } = await who.call(procedure, input);
        if (permission !== needs) expect(status, `${permission} ${procedure}`).toBe(403);
        else expect([200, 422], `${permission} ${procedure}`).toContain(status);
      }
    }
    expect(await switchRow()).toEqual(before);
  }, 60_000);

  it('nobody signed in, no second factor, a made-up role and a name of the prototype: refused', async () => {
    const session = { staffId: newId(), secondFactor: true as const, signedInAt: new Date() };
    const apps = {
      nobody: [adminTestApp({ session: null }), 401],
      'one step': [
        adminTestApp({ session: { ...session, roleKey: 'owner', secondFactor: false as never } }),
        401,
      ],
      'no role': [adminTestApp({ session: { ...session, roleKey: 'swindler' } }), 403],
      prototype: [adminTestApp({ session: { ...session, roleKey: 'constructor' } }), 403],
    } as const;
    for (const [name, [app, status]] of Object.entries(apps)) {
      for (const [procedure, { input }] of Object.entries(PROCEDURES)) {
        expect((await app.call(procedure, input)).status, `${name} ${procedure}`).toBe(status);
      }
    }
  });

  it('a `GET`, a `HEAD`, a form and a page of another origin change nothing', async () => {
    const siteId = await liveSite(other, 1);
    const app = adminTestApp({
      session: {
        ...{ staffId: newId(), roleKey: 'owner', secondFactor: true as const },
        signedInAt: new Date(),
      },
    });
    const at = { tenantId: other.tenantId, siteId };
    const calls = {
      [STOP]: { ...at, code: 'fraud', reason: REASON },
      [SWITCH]: { on: false, expected: true, reason: REASON },
      [GIVE_MAIN]: { ...at, on: true, reason: REASON },
    };
    const before = [await switchRow(), await readSite(db(other), siteId), await accessOf(other)];
    for (const [procedure, input] of Object.entries(calls)) {
      const url = `https://${ADMIN_TEST_HOST}/api/rpc/${procedure.replaceAll('.', '/')}`;
      const body = JSON.stringify({ json: input });
      const json = { 'content-type': 'application/json' };
      const asked = `${url}?data=${encodeURIComponent(body)}`;
      const form = new FormData();
      form.set('data', body);
      const requests: Record<string, Request> = {
        get: new Request(asked),
        head: new Request(asked, { method: 'HEAD' }),
        ...Object.fromEntries(
          [
            `https://${MAIN}`,
            'https://evil.example',
            'null',
            `https://${ADMIN_TEST_HOST}.evil.example`,
          ].map((origin) => [
            origin,
            new Request(url, { method: 'POST', body, headers: { ...json, origin } }),
          ]),
        ),
        'a form of another page': new Request(url, {
          ...{ method: 'POST', body: form, headers: { origin: 'https://evil.example' } },
        }),
      };
      for (const [name, request] of Object.entries(requests)) {
        const { status } = await app.fetch(request);
        expect(status, `${name} ${procedure}`).toBeGreaterThanOrEqual(400);
        expect(status, `${name} ${procedure}`).toBeLessThan(500);
      }
    }
    expect([await switchRow(), await readSite(db(other), siteId), await accessOf(other)]).toEqual(
      before,
    );
  });

  it('a sign-in of 15 minutes and a second ago does not give the main domain, and no clock helps', async () => {
    const siteId = await liveSite(owner, 1);
    await nameSite(owner.tenantId, siteId, `old-${newId().slice(-12)}.sites.example.test`);
    const give = (signedInAt: Date | null) =>
      member('late', ALL, signedInAt).call(GIVE_MAIN, {
        ...{ tenantId: owner.tenantId, siteId, on: true, reason: REASON },
      });
    for (const at of [new Date(Date.now() - 901_000), new Date(0), new Date(Number.NaN), null]) {
      expect((await give(at)).data).toMatchObject({ code: 'SIGNIN_REQUIRED' });
    }
    expect(await sql(`select 1 from platform.site_domains where hostname = $1`, [MAIN])).toEqual(
      [],
    );
  });

  it('sent twice at once: one change, and the second is told how it is', async () => {
    const siteId = await liveSite(other, 1);
    const { versionId } = await goLive(other, siteId);
    await flag(other, siteId, versionId, ['brand_0000000c']);
    const at = { tenantId: other.tenantId, siteId };
    const twice = async (procedure: string, input: object) =>
      (
        await Promise.all([everything.call(procedure, input), everything.call(procedure, input)])
      ).map(({ status }) => status);
    const flagId = (await detail(other, siteId)).waiting[0]?.flagId;
    expect((await twice(CLEAR, { ...at, versionId, flagId, reason: REASON })).sort()).toEqual([
      200, 409,
    ]);
    expect(await twice(STOP, { ...at, code: 'fraud', reason: REASON })).toEqual([200, 200]);
    const { rev } = await detail(other, siteId);
    expect((await twice(END_STOP, { ...at, expectedRev: rev, reason: REASON })).sort()).toEqual([
      200, 409,
    ]);
    const id = await report(other, siteId);
    expect((await twice(REPORTS_CLOSE, { id, note: 'Read and done' })).sort()).toEqual([200, 409]);
    const off = { on: false, expected: true, reason: REASON };
    expect((await twice(SWITCH, off)).sort()).toEqual([200, 409]);
    expect((await twice(SWITCH, { ...off, on: true, expected: false })).sort()).toEqual([200, 409]);
    const told = await rowsOf<{ topic: string }>(
      other,
      `select topic from tenant.outbox where tenant_id = $1::uuid and payload->>'siteId' = $2
          and topic in ('site.stopped', 'site.stop_ended', 'site.version.cleared') order by topic`,
      [other.tenantId, siteId],
    );
    expect(told.map(({ topic }) => topic)).toEqual([
      ...['site.stop_ended', 'site.stopped', 'site.version.cleared'],
    ]);
  });
});

describe('3. a stopped website does not come back', () => {
  it('while staff stop it, end the stop and the company tries at every moment (15 rounds)', async () => {
    for (let round = 0; round < 15; round += 1) {
      const siteId = await liveSite(other, 1);
      const { versionId, sha256 } = await goLive(other, siteId);
      const at = { tenantId: other.tenantId, siteId };
      const { rev } = await readSite(db(other), siteId);
      const yes = (expectedRev: number) =>
        approveVersion(db(other), person(), {
          ...{ siteId, versionId, sha256, purpose: 'go_live', expectedRev },
        });
      const back = () => resumeSite(db(other), person(), { siteId });
      const [stopped] = await Promise.all([
        everything.call(STOP, { ...at, code: 'fraud', reason: REASON }),
        ...[back(), yes(rev), yes(rev + 1), back()].map((one) => one.catch(() => null)),
      ]);
      expect(stopped.status).toBe(200);
      expect(await online(other, siteId)).toBeNull();
      const now = await detail(other, siteId);
      expect(now.status).toBe('stopped');
      // The end and a new stop at once: whoever is last, nobody but the company puts it online.
      await Promise.all([
        everything.call(END_STOP, { ...at, expectedRev: now.rev, reason: REASON }),
        everything.call(STOP, { ...at, code: 'illegal', reason: REASON }),
      ]);
      expect(await online(other, siteId)).toBeNull();
      const after = await detail(other, siteId);
      const resumed = await back().then(
        () => true,
        () => false,
      );
      expect(resumed).toBe(after.status === 'paused');
    }
  }, 60_000);

  it('by no restore: nothing of a website is rewound, in the company’s tables or the platform’s', () => {
    for (const table of ['sites', 'site_versions', 'site_approvals', 'site_flags'] as const) {
      expect(TENANT_TABLES[table]?.restore, table).toBe('keep');
    }
    for (const table of ['site_domains', 'site_states', 'site_reports', 'site_switch']) {
      const outside = RESTORE_OUTSIDE[`platform.${table}`];
      if (table !== 'site_switch') expect(outside?.treatment, table).toBe('keep');
    }
  });
});

describe('4. the main domain', () => {
  const holders = () =>
    sql(
      `select hostname, tenant_id::text as tenant from platform.site_domains
        where hostname = $1 or hostname like '%.' || $1 order by hostname`,
      [MAIN],
    );
  let siteId: string;
  let theirs: string;
  beforeAll(async () => {
    [siteId, theirs] = [await liveSite(owner, 1), await liveSite(other, 1)];
    await nameSite(owner.tenantId, siteId, `main-${newId().slice(-12)}.sites.example.test`);
    await nameSite(other.tenantId, theirs, `theirs-${newId().slice(-12)}.sites.example.test`);
  });
  const give = (over: object = {}) =>
    everything.call(GIVE_MAIN, {
      ...{ tenantId: owner.tenantId, siteId, on: true, reason: REASON },
      ...over,
    });

  it('under no spelling, on no surface, for no company, given or not', async () => {
    const upper = MAIN.toUpperCase();
    const spellings = [
      ...[MAIN, upper, `${MAIN}.`, ` ${MAIN} `, `${MAIN}:443`, `https://${MAIN}`, `${MAIN}/`],
      ...['www', 'app', 'admin', 'WWW', 'xn--dmin-moa', 'a.b', '*', '-', ''].map(
        (l) => `${l}.${MAIN}`,
      ),
      ...[MAIN.replace('.', '\u3002'), MAIN.replace(/^./, '\uff45'), `\u200b${MAIN}`, `${MAIN}..`],
      ...[`www\u3002${MAIN}`, `www.${MAIN}.`, `${MAIN}\u0000`, `evil@${MAIN}`, `x\n.${MAIN}`],
    ];
    for (const given of [false, true]) {
      if (given) expect((await give()).status).toBe(200);
      const before = await holders();
      for (const one of [owner, other]) {
        const surfaces = [
          siteDomainsOn(one === owner ? siteId : theirs),
          WORKSPACE_DOMAINS,
          PORTAL_DOMAINS,
        ];
        for (const surface of surfaces) {
          for (const name of spellings) {
            await expect(
              requestDomainOn(surface, one.tenantId, person(), name),
              `${surface.label} ${JSON.stringify(name)}`,
            ).rejects.toThrow();
          }
        }
      }
      expect(await holders()).toEqual(before);
    }
    expect(await holders()).toEqual(BOTH.map((hostname) => ({ hostname, tenant: owner.tenantId })));
    // No `site_domain_request` past our own refusal either: the keys hold the two names.
    for (const hostname of BOTH) {
      await expect(
        sql(
          `insert into platform.site_domains (hostname, tenant_id, site_id, kind, status)
           values ($1, $2::uuid, $3::uuid, 'custom', 'active')`,
          [hostname, other.tenantId, theirs],
        ),
      ).rejects.toMatchObject({ code: '23505' });
    }
  });

  it('a company that had `staff` for a moment has nothing of it afterwards, and the alert says that moment', async () => {
    const reasonNow = async () => {
      await evaluate([SITES_MAIN_DOMAIN_RULE]);
      const rows = await sql(
        `select params->>'reason' as reason from platform.alerts
          where code = 'sites_main_domain' and resolved_at is null`,
      );
      return rows.map((row) => row.reason);
    };
    expect(await reasonNow()).toEqual([]);
    await setFeatures(other.tenantId, { staff: true });
    const to = { tenantId: other.tenantId, siteId: theirs };
    expect(await give(to)).toMatchObject(conflict('more_than_one_owner'));
    expect(await reasonNow()).toEqual(['more_than_one']);
    await setFeatures(other.tenantId, { staff: false });
    expect(await give(to)).toMatchObject(conflict('not_the_owner'));
    expect(await reasonNow()).toEqual([]);
    expect((await holders()).every((row) => row.tenant === owner.tenantId)).toBe(true);
  });

  it('a pair that does not belong together takes nothing, in either direction', async () => {
    const before = await holders();
    for (const on of [true, false]) {
      expect((await give({ on, siteId: theirs })).status, `the other’s website, on: ${on}`).toBe(
        404,
      );
      const res = await give({ on, tenantId: other.tenantId });
      expect(res.status, `the other’s company, on: ${on}`).toBeGreaterThanOrEqual(400);
    }
    expect(await holders()).toEqual(before);
  });

  it('a website of the owner that is stopped is not shown there, and the names are not given to another', async () => {
    const second = await liveSite(owner, 1);
    await nameSite(owner.tenantId, second, `second-${newId().slice(-12)}.sites.example.test`);
    await answer(everything, STOP, {
      ...{ tenantId: owner.tenantId, siteId, code: 'other', reason: REASON },
    });
    expect(await give({ siteId: second })).toMatchObject(conflict('hostname_taken'));
    expect(await online(owner, siteId)).toBeNull();
    expect((await give({ on: false })).status).toBe(200);
    expect(await holders()).toEqual([]);
  });
});

describe('5. reports', () => {
  it('a hostile text or address is the same text in the list, and the alert and its mail hold none of it', async () => {
    const siteId = await liveSite(other, 1);
    for (const [n, text] of HOSTILE.entries()) {
      await report(other, siteId, { text, email: `"<b>${n}</b>"@evil.example` });
    }
    const page = await answer<{ reports: { text: string; email: string }[] }>(
      everything,
      REPORTS_LIST,
      { tenantId: other.tenantId, siteId },
    );
    expect(page.reports.map(({ text }) => text).sort()).toEqual([...HOSTILE].sort());
    const mails: unknown[] = [];
    await evaluate([SITES_REPORTED_RULE], mails);
    const alerts = await sql(
      `select code, params from platform.alerts where key = $1 and resolved_at is null`,
      [`sites_reported:${other.tenantId}:${siteId}`],
    );
    expect(alerts).toEqual([
      {
        code: 'sites_reported',
        params: { tenantId: other.tenantId, siteId, count: HOSTILE.length },
      },
    ]);
    const said = JSON.stringify([mails, alertText('sites_reported', alerts[0]?.params as never)]);
    expect(mails.length).toBeGreaterThan(0);
    for (const word of ['alert(1)', 'evil', 'HYPERLINK', 'drop table']) {
      expect(said).not.toContain(word);
    }
  });

  it('a made-up or a foreign id says nothing of whether a report or a website is there', async () => {
    const closer = member('closer', ['sites.manage']);
    for (const id of [newId(), other.tenantId]) {
      expect(await closer.call(REPORTS_CLOSE, { id, note: 'Read and done' })).toMatchObject(
        NOT_FOUND,
      );
    }
    const none = await answer<{ reports: unknown[] }>(everything, REPORTS_LIST, {
      siteId: newId(),
    });
    expect(none.reports).toEqual([]);
  });
});

describe('6. clearing as a way past the look', () => {
  it('a version waits exactly while something was found that staff have not cleared (200 steps)', async () => {
    const siteId = await emptySite(other);
    const input = { siteId, doc: docOf('of many steps'), origin: 'person' as const, basedOn: null };
    const { versionId } = await saveVersion(db(other), person(), input, []);
    const at = { tenantId: other.tenantId, siteId };
    const ever = new Set<string>();
    let open = new Set<string>();
    /** Every flag there was: an older one clears nothing. */
    const flags: string[] = [];
    // A fixed row of numbers, so that a failure can be repeated.
    let seed = 20_270_101;
    const next = (below: number): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((seed / 2_147_483_648) * below);
    };
    for (let step = 0; step < 200; step += 1) {
      if (next(2) === 0) {
        const found = Array.from(
          { length: 1 + next(3) },
          () => `bad_link_${String(next(60)).padStart(8, '0')}`,
        );
        const fresh = [...new Set(found)].filter((code) => !ever.has(code));
        expect(await flag(other, siteId, versionId, found)).toBe(fresh.length > 0);
        for (const code of fresh) {
          ever.add(code);
          open.add(code);
        }
        const [waits] = (await detail(other, siteId)).waiting;
        if (waits) flags.push(waits.flagId);
      } else if (flags.length > 0) {
        const newest = flags.at(-1) as string;
        const older = flags.find((id) => id !== newest);
        if (older) {
          const res = await everything.call(CLEAR, {
            ...at,
            versionId,
            flagId: older,
            reason: REASON,
          });
          expect(res.status).toBe(409);
        }
        const res = await everything.call(CLEAR, {
          ...at,
          versionId,
          flagId: newest,
          reason: REASON,
        });
        expect(res.status).toBe(open.size > 0 ? 200 : 409);
        open = new Set();
      }
      const [waits] = (await detail(other, siteId)).waiting;
      expect(waits?.codes ?? [], `step ${step}`).toEqual([...open].sort());
    }
    expect(ever.size).toBeGreaterThan(20);
  }, 60_000);

  it('what the company adds after staff looked is another version, which nobody cleared', async () => {
    const siteId = await liveSite(other, 1);
    const { versionId } = await goLive(other, siteId);
    await flag(other, siteId, versionId, ['brand_0000000d']);
    const at = { tenantId: other.tenantId, siteId };
    const seen = await answer<StaffSiteLook>(everything, LOOK, { ...at, versionId });
    setRiskCheck(() => ['brand_0000000d']);
    try {
      const input = { siteId, doc: docOf('swapped'), origin: 'person' as const, basedOn: null };
      const swapped = await saveVersion(db(other), person(), input, []);
      await answer(everything, CLEAR, { ...at, versionId, flagId: seen.flagId, reason: REASON });
      expect(
        await everything.call(CLEAR, {
          ...{ ...at, versionId: swapped.versionId, flagId: seen.flagId, reason: REASON },
        }),
      ).toMatchObject(conflict('stale'));
      const { rev } = await readSite(db(other), siteId);
      await expect(
        approveVersion(db(other), person(), {
          ...{ siteId, versionId: swapped.versionId, sha256: swapped.sha256 },
          ...{ purpose: 'go_live', expectedRev: rev },
        }),
      ).rejects.toMatchObject({ code: 'site_waits_for_staff' });
    } finally {
      setRiskCheck(() => []);
    }
  });
});

describe('7 and 8. what the platform keeps of a company that is closed', () => {
  it('opens no alert: nobody is called for a website that is not shown', async () => {
    const one = await company();
    const siteId = await liveSite(one, 1);
    await copyState(one, siteId, 'live', true);
    for (let n = 0; n < 3; n += 1) await report(one, siteId);
    const rules = [SITES_FLAGGED_LIVE_RULE, SITES_REPORTED_RULE];
    const found = async () =>
      (
        await Promise.all(
          rules.map((rule) =>
            rule.evaluate({ now: new Date(), tenantIds: [one.tenantId] } as never),
          ),
        )
      ).flat().length;
    expect(await found()).toBe(2);
    await sql(
      `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
      [one.tenantId],
    );
    expect(await found()).toBe(0);
  });
});

describe('9. the pages of the console', () => {
  it('a hostile name of a company or a website is the same text in every answer', async () => {
    for (const name of HOSTILE) {
      const one = await company();
      const siteId = await liveSite(one, 1);
      const db1 = [one.tenantId, siteId, name];
      await sql('update platform.tenants set name = $2 where id = $1::uuid', [one.tenantId, name]);
      await tenantSql(one, 'migrator', [
        ['update tenant.sites set name = $3 where tenant_id = $1::uuid and id = $2::uuid', db1],
      ]);
      await copyState(one, siteId, 'live');
      await report(one, siteId);
      const seen = await detail(one, siteId);
      expect([seen.name, seen.tenantName]).toEqual([name, name]);
      const list = await answer<{ sites: { tenantName: string }[] }>(everything, LIST, {
        tenantId: one.tenantId,
      });
      expect(list.sites.map(({ tenantName }) => tenantName)).toEqual([name]);
      const reports = await answer<{ reports: { tenantName: string }[] }>(
        everything,
        REPORTS_LIST,
        {
          tenantId: one.tenantId,
        },
      );
      expect(reports.reports.map(({ tenantName }) => tenantName)).toEqual([name]);
    }
  }, 60_000);

  it('what a page offers is taken: each version that waits can be read and cleared, and `canBuild` is the truth', async () => {
    const siteId = await liveSite(other, 1);
    for (const code of ['brand_0000000e', 'lookalike_0000000e', 'many_0000000e']) {
      const { versionId } = await goLive(other, siteId);
      await flag(other, siteId, versionId, [code]);
    }
    const at = { tenantId: other.tenantId, siteId };
    const offered = await detail(other, siteId);
    expect(offered.waiting).toHaveLength(3);
    for (const { versionId, flagId } of offered.waiting) {
      const look = await answer<StaffSiteLook>(everything, LOOK, { ...at, versionId });
      expect(look).toMatchObject({ waits: true, flagId });
      await answer(everything, CLEAR, { ...at, versionId, flagId, reason: REASON });
    }
    expect((await detail(other, siteId)).waiting).toEqual([]);
    expect(offered.canBuild).toBe(false);
    expect(await everything.call(BUILD, at)).toMatchObject(conflict('automation_missing'));
    setSiteBuilder(async () => ({ buildId: newId() }));
    expect((await detail(other, siteId)).canBuild).toBe(true);
    expect((await everything.call(BUILD, at)).status).toBe(200);
  });
});
