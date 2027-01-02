// One website through everything that can happen to it, in one go (TWS12S11): saved, online, held,
// cleared, reported, stopped, looked at by night, its stop ended, and its copy repaired. The store, the
// staff API and the four jobs (`sites.state`, `sites.states`, `sites.look`, `sites.tell`) are the real
// ones, run by the real dispatcher. After each event the copy in the list of staff, the open alarms and
// what the company's admins were told are right, and nothing else is there. What each step does alone
// stands in the tests of its own file.
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StaffSite, StaffSiteDetail } from '@erp/api-contract-admin';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, restoreProcessEnv } from '@erp/db/testing';
import { enqueueJob } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { registerServerJobs } from '@erp/server';
import { approveVersion, readSite, saveVersion, setRiskCheck } from '@erp/server/sites';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { adminTenant, type BillingTenant } from '../../../server/test/billing/advance-support.ts';
import { grantFeatures } from '../../../server/test/inbox/support.ts';
import { inChange } from '../../../server/test/sites/seams-support.ts';
import { docOf, emptySite, person, rowsOf } from '../../../server/test/sites/store-support.ts';
import { platformSql } from '../../../server/test/sites/support.ts';
import { evaluateRules } from '../../src/fleet/alerts.ts';
import {
  SITES_FLAGGED_LIVE_RULE,
  SITES_FLAGGED_RULE,
  SITES_LOOK_FAILED_RULE,
  SITES_REPORTED_RULE,
} from '../../src/sites/alert-rules.ts';
import { answer, CLEAR, END_STOP, GET, LIST, member, STOP } from './support.ts';

/** What the lists of today find beside the real ones. */
const today = vi.hoisted(() => ({ finds: [] as string[] }));
vi.mock('../../../server/src/sites/risk.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../server/src/sites/risk.ts')>();
  const siteRisk: typeof original.siteRisk = (doc, site) => [
    ...original.siteRisk(doc, site),
    ...today.finds,
  ];
  return { ...original, siteRisk };
});

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const ADMINS = 2;
const manager = member('manager', ['sites.read', 'sites.manage']);
const REASON = 'Looked at with care';
let t: BillingTenant & { target: 'tenant' };
let inbox: string;

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  t = { ...(await adminTenant('sww', ADMINS)), target: 'tenant' };
  await grantFeatures(t.tenantId, ['sites.core', 'notifications.inbox']);
}, 120_000);
beforeEach(async () => {
  inbox = await mkdtemp(join(tmpdir(), 'inbox-sites-way-'));
  vi.stubEnv('RESEND_API_KEY', undefined);
  vi.stubEnv('FAKE_INBOX_DIR', inbox);
});
afterAll(async () => {
  setRiskCheck(null);
  await closeJobsHarness();
  resetJobs();
  await rm(inbox, { recursive: true, force: true });
  await platformSql('delete from platform.alerts where subject_id = $1', [t.tenantId]);
  for (const table of ['site_reports', 'site_states']) {
    await platformSql(`delete from platform.${table} where tenant_id = $1::uuid`, [t.tenantId]);
  }
  await purgeTenant(t.tenantId);
}, 60_000);

const db = () => getTenantDb(t.tenantId);
/** Runs what is due; which jobs of the websites ran. */
const settle = async (): Promise<string[]> => {
  // Those of the websites alone; the company has other work too.
  const ran = (await runJobsUntilIdle({ tenantIds: [t.tenantId] })).filter((run) =>
    run.job.startsWith('sites.'),
  );
  expect(ran.filter((run) => run.outcome !== 'done')).toEqual([]);
  return [...new Set(ran.map((run) => run.job))].sort();
};

/** The codes of the open alarms of the company, after the rules about one website ran. */
async function alarms(): Promise<string[]> {
  await evaluateRules({
    rules: [
      ...[SITES_FLAGGED_LIVE_RULE, SITES_FLAGGED_RULE, SITES_LOOK_FAILED_RULE],
      SITES_REPORTED_RULE,
    ],
    now: new Date(),
    tenantIds: [t.tenantId],
    deps: { env: {} },
  });
  const rows = await platformSql(
    'select code from platform.alerts where subject_id = $1 and resolved_at is null order by code',
    [t.tenantId],
  );
  return rows.map(({ code }) => String(code));
}

/** What every admin was told so far, oldest first: in the notification centre, and by mail. */
async function told(): Promise<{ notices: string[]; mails: string[] }> {
  const notices = await rowsOf<{ kind: string; n: number }>(
    t,
    `select kind, count(distinct user_id)::int as n from tenant.notifications
      where tenant_id = $1::uuid group by kind, subject, dedupe_key order by min(id::text)`,
    [t.tenantId],
  );
  expect(notices.every(({ n }) => n === ADMINS)).toBe(true);
  const files = (await readdir(inbox)).filter((name) => name.endsWith('.json')).sort();
  const mails = await Promise.all(
    files.map(async (name) => JSON.parse(await readFile(join(inbox, name), 'utf8'))),
  );
  const subjects = mails.map(({ subject }) => String(subject));
  const different = [...new Set(subjects)];
  for (const one of different) {
    expect(subjects.filter((subject) => subject === one)).toHaveLength(ADMINS);
  }
  return { notices: notices.map(({ kind }) => kind), mails: different };
}

const CLEARED = 'A version of one of your websites may go on';
const STOPPED = 'One of your websites was taken off the web';
const ENDED = 'The stop of one of your websites has ended';

it('a website through all its events: the copy, the alarms and the notices are right after each', async () => {
  const siteId = await emptySite(t);
  const named = { tenantId: t.tenantId, siteId };
  /** The website in the list of staff, which is the copy, and that the page says the same. */
  const seen = async () => {
    const { sites } = await answer<{ sites: StaffSite[] }>(manager, LIST, { tenantId: t.tenantId });
    expect(sites).toHaveLength(1);
    const { status, stoppedCode, flagged, liveAt } = sites[0] as StaffSite;
    const page = await answer<StaffSiteDetail>(manager, GET, named);
    expect([page.status, page.stoppedCode, page.flagged, page.liveAt]).toEqual([
      ...[status, stoppedCode, flagged, liveAt],
    ]);
    return { status, stoppedCode, flagged, live: liveAt !== null };
  };
  const save = (codes: string[]) => {
    setRiskCheck(() => codes);
    return saveVersion(
      db(),
      person(),
      { siteId, doc: docOf(newId()), origin: 'person', basedOn: null },
      [],
    );
  };

  // The set-up of the company was published: what the forms of websites do then is over first.
  expect(await settle()).toEqual(['sites.entries.resume']);

  // `site.version.saved`, then `site.state.changed` by a yes.
  const first = await save([]);
  expect(await settle()).toEqual(['sites.state']);
  expect(await seen()).toEqual({ status: 'new', stoppedCode: null, flagged: false, live: false });
  await approveVersion(db(), person(), {
    siteId,
    versionId: first.versionId,
    sha256: first.sha256,
    purpose: 'go_live',
    expectedRev: (await readSite(db(), siteId)).rev,
  });
  expect(await settle()).toEqual(['sites.state']);
  const LIVE = { status: 'live', stoppedCode: null, flagged: false, live: true };
  expect(await seen()).toEqual(LIVE);
  expect(await alarms()).toEqual([]);

  // A version the look holds: staff are told, the company is not, and the site stays online.
  const second = await save(['brand_0000000a']);
  expect(await settle()).toEqual(['sites.state']);
  expect(await seen()).toEqual({ ...LIVE, flagged: true });
  expect(await alarms()).toEqual(['sites_flagged_live']);
  expect(await told()).toEqual({ notices: [], mails: [] });

  // `site.version.cleared`.
  const [waits] = (await answer<StaffSiteDetail>(manager, GET, named)).waiting;
  expect(waits?.versionId).toBe(second.versionId);
  const cleared = { ...named, versionId: second.versionId, flagId: waits?.flagId, reason: REASON };
  await answer(manager, CLEAR, cleared);
  expect(await settle()).toEqual(['sites.state', 'sites.tell']);
  expect(await seen()).toEqual(LIVE);
  expect(await alarms()).toEqual([]);
  expect(await told()).toEqual({ notices: ['site.cleared'], mails: [CLEARED] });

  // Three visitors report it: an alarm, and the company hears nothing.
  for (let n = 0; n < 3; n += 1) {
    await platformSql(
      `insert into platform.site_reports
         (id, command_id, tenant_id, site_id, version_id, private, page, reason, text, suspect, new_sender)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, false, 'home', 'fraud', 'Made up',
               false, true)`,
      [newId(), newId(), t.tenantId, siteId, first.versionId],
    );
  }
  expect(await alarms()).toEqual(['sites_reported']);

  // `site.stopped`: off the web, so nothing is urgent any more.
  await answer(manager, STOP, { ...named, code: 'fraud', reason: REASON });
  expect(await settle()).toEqual(['sites.state', 'sites.tell']);
  const OFF = { ...LIVE, status: 'stopped', stoppedCode: 'fraud' };
  expect(await seen()).toEqual(OFF);
  expect(await alarms()).toEqual([]);
  const upToStop = { notices: ['site.cleared', 'site.stopped'], mails: [CLEARED, STOPPED] };
  expect(await told()).toEqual(upToStop);

  // The night, with a longer list: what it finds makes staff wait on the stopped website too.
  today.finds = ['lookalike_0000000b'];
  await inChange(t, (tx) => enqueueJob(tx, 'sites.look', {}));
  expect(await settle()).toEqual(['sites.look', 'sites.state']);
  expect(await seen()).toEqual({ ...OFF, flagged: true });
  expect(await alarms()).toEqual([]);
  expect(await told()).toEqual(upToStop);

  // `site.stop_ended`: paused, and never online by itself; what waits is an alarm again.
  const { rev } = await answer<StaffSiteDetail>(manager, GET, named);
  await answer(manager, END_STOP, { ...named, expectedRev: rev, reason: REASON });
  expect(await settle()).toEqual(['sites.state', 'sites.tell']);
  const PAUSED = { ...LIVE, status: 'paused', flagged: true };
  expect(await seen()).toEqual(PAUSED);
  expect(await alarms()).toEqual(['sites_flagged', 'sites_reported']);
  const all = {
    notices: [...upToStop.notices, 'site.stop_ended'],
    mails: [...upToStop.mails, ENDED],
  };
  expect(await told()).toEqual(all);

  // An event was lost and the copy says something else: the day's comparison puts it right.
  await platformSql(
    `update platform.site_states set status = 'live', flagged = false, read_at = read_at - interval '1 hour'
      where tenant_id = $1::uuid and site_id = $2::uuid`,
    [t.tenantId, siteId],
  );
  await inChange(t, (tx) => enqueueJob(tx, 'sites.states', {}));
  expect(await settle()).toEqual(['sites.states']);
  expect(await seen()).toEqual(PAUSED);
  expect(await told()).toEqual(all);
}, 60_000);
