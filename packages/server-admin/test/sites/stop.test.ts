// `staff.sites.stop` and `staff.sites.endStop` (TWS12S02, autobuild/SPEC.md Q45.1202): every state and
// code, a second stop that writes nothing, two staff members at once, what each log holds, and that a
// stopped website comes back by nobody but the company, after staff ended the stop.
import {
  type SiteStopCode,
  type StaffSiteDetail,
  siteStopCodeSchema,
} from '@erp/api-contract-admin';
import { AUDIT_LOG_SOURCE, getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import {
  approveVersion,
  createSiteGate,
  flagVersion,
  goBack,
  listVersions,
  pauseSite,
  readSite,
  resumeSite,
  setRiskCheck,
  siteHostResolver,
} from '@erp/server/sites';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasNotificationText } from '../../../server/src/notifications/text.ts';
import { inChange } from '../../../server/test/sites/seams-support.ts';
import { emptySite, person, rowsOf, tracesOf } from '../../../server/test/sites/store-support.ts';
import {
  nameSite,
  removeSiteNames,
  setFeatures,
  setOverdue,
  setTenantStatus,
} from '../../../server/test/sites/support.ts';
import {
  accessOf,
  answer,
  company,
  conflict,
  END_STOP,
  FORBIDDEN,
  GET,
  goLive,
  invalid,
  liveSite,
  member,
  NOT_FOUND,
  removeCompanies,
  STOP,
} from './support.ts';

const manager = member('manager', ['sites.read', 'sites.manage']);
const REASON = 'A bank wrote to us about it';
let t: TestTenant;
let other: TestTenant;

beforeAll(async () => {
  setRiskCheck(() => []);
  [t, other] = await Promise.all([company(), company()]);
}, 60_000);
afterAll(async () => {
  setRiskCheck(null);
  await removeSiteNames();
  await removeCompanies();
  await closeConnections();
});

const db = (one: TestTenant = t) => getTenantDb(one.tenantId);
const stop = (siteId: string, code: SiteStopCode = 'fraud', one = t, who = manager) =>
  who.call(STOP, { tenantId: one.tenantId, siteId, code, reason: REASON });
const stopped = async (siteId: string, code: SiteStopCode = 'fraud', one = t) => {
  const res = await stop(siteId, code, one);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as StaffSiteDetail;
};
const endStop = (siteId: string, expectedRev: number, one = t, who = manager) =>
  who.call(END_STOP, { tenantId: one.tenantId, siteId, expectedRev, reason: REASON });
const STATE = 'site.state.changed';

describe('stopping', () => {
  it.each(['new', 'live', 'paused'] as const)('a site that is %s', async (status) => {
    const siteId = status === 'new' ? await emptySite(t) : await liveSite(t, 2);
    if (status === 'paused') await pauseSite(db(), person(), { siteId });
    const before = await readSite(db(), siteId);
    expect(before.status).toBe(status);
    const after = await stopped(siteId);
    expect(after).toMatchObject({
      siteId,
      tenantId: t.tenantId,
      status: 'stopped',
      stoppedCode: 'fraud',
      rev: before.rev + 1,
      live: status === 'new' ? null : { number: 2 },
      previous: status === 'new' ? null : { number: 1 },
    });
    // The answer is that of `get`.
    expect(await answer(manager, GET, { tenantId: t.tenantId, siteId })).toEqual(after);
  });

  it('takes each of the seven codes, a new one in the place of the old, and has words for each', async () => {
    const siteId = await liveSite(t);
    for (const code of siteStopCodeSchema.options) {
      expect(await stopped(siteId, code)).toMatchObject({ status: 'stopped', stoppedCode: code });
      expect(hasNotificationText(`site.stopped.reason.${code}`), code).toBe(true);
    }
    const { events } = await tracesOf(t, siteId);
    expect(events.filter((e) => e.topic === 'site.stopped').map((e) => e.payload)).toEqual(
      siteStopCodeSchema.options.map((code) => ({ siteId, code })),
    );
    expect((await stop(siteId, 'fake_bank' as SiteStopCode)).status).toBe(400);
  });

  it('the same code once more writes nothing of the site and tells nobody', async () => {
    const siteId = await liveSite(t);
    const first = await stopped(siteId);
    const traces = await tracesOf(t, siteId);
    expect(traces.events.slice(-2)).toEqual([
      { topic: STATE, payload: { siteId } },
      { topic: 'site.stopped', payload: { siteId, code: 'fraud' } },
    ]);
    expect(await stopped(siteId)).toEqual(first);
    expect(await tracesOf(t, siteId)).toEqual(traces);
  });

  it('two staff members at once: the same code is written once, another one after the first', async () => {
    const second = member('second', ['sites.manage']);
    for (let round = 0; round < 10; round += 1) {
      const siteId = await liveSite(t);
      const both = await Promise.all([stop(siteId), stop(siteId, 'fraud', t, second)]);
      expect(both.map((res) => res.status)).toEqual([200, 200]);
      const { audit, events } = await tracesOf(t, siteId);
      expect(audit.filter((row) => row.action === 'site.stop')).toHaveLength(1);
      expect(events.filter((e) => e.topic === 'site.stopped')).toHaveLength(1);
      // Two codes: both are said, and the last one stands.
      const next = await Promise.all([stop(siteId, 'illegal'), stop(siteId, 'harmful', t, second)]);
      expect(next.map((res) => res.status)).toEqual([200, 200]);
      const codes = (await tracesOf(t, siteId)).events.flatMap((e) =>
        e.topic === 'site.stopped' ? [(e.payload as { code: string }).code] : [],
      );
      expect([...codes].sort()).toEqual(['fraud', 'harmful', 'illegal']);
      expect((await readSite(db(), siteId)).stoppedCode).toBe(codes.at(-1));
    }
  }, 60_000);

  it('works for a company that does not pay, is shut, closed, or has no websites in its plan', async () => {
    for (const shut of [
      (id: string) => setOverdue(id, 15),
      (id: string) => setOverdue(id, 40),
      (id: string) => setFeatures(id, { 'sites.core': false }),
      (id: string) => setTenantStatus(id, 'closed'),
    ]) {
      const one = await company();
      const siteId = await liveSite(one);
      await shut(one.tenantId);
      const { rev } = await stopped(siteId, 'complaint', one);
      expect(await endStop(siteId, rev, one)).toMatchObject({
        status: 200,
        data: { status: 'paused', stoppedCode: null },
      });
    }
  });
});

describe('ending a stop', () => {
  it('makes it paused, or new when it was never live, with the versions it had', async () => {
    const [never, once] = [await emptySite(t), await liveSite(t, 2)];
    for (const [siteId, status] of [
      [never, 'new'],
      [once, 'paused'],
    ] as const) {
      const was = await stopped(siteId);
      const res = await endStop(siteId, was.rev);
      expect(res, JSON.stringify(res.data)).toMatchObject({ status: 200 });
      expect(res.data).toMatchObject({
        status,
        stoppedCode: null,
        rev: was.rev + 1,
        live: was.live,
        previous: was.previous,
      });
      const { audit, events } = await tracesOf(t, siteId);
      expect(audit.at(-1)).toEqual({
        action: 'site.stop_end',
        detail: { status, code: 'fraud' },
      });
      expect(events.slice(-2)).toEqual([
        { topic: STATE, payload: { siteId } },
        { topic: 'site.stop_ended', payload: { siteId } },
      ]);
    }
  });

  it('is refused for a site that is not stopped, and for one that is not as it was seen', async () => {
    const siteId = await liveSite(t);
    const { rev } = await readSite(db(), siteId);
    expect(await endStop(siteId, rev)).toMatchObject(conflict('not_stopped'));
    const first = await stopped(siteId);
    const second = await stopped(siteId, 'illegal');
    const traces = await tracesOf(t, siteId);
    expect(await endStop(siteId, first.rev)).toMatchObject(conflict('stale'));
    expect(await endStop(siteId, second.rev + 1)).toMatchObject(conflict('stale'));
    expect(await tracesOf(t, siteId)).toEqual(traces);
    expect((await readSite(db(), siteId)).status).toBe('stopped');
    // Two at once: one ends it.
    const both = await Promise.all([endStop(siteId, second.rev), endStop(siteId, second.rev)]);
    expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(both.find((res) => res.status === 409)).toMatchObject(conflict('not_stopped'));
    const { events } = await tracesOf(t, siteId);
    expect(events.filter((e) => e.topic === 'site.stop_ended')).toHaveLength(1);
  });
});

describe('a stopped site does not come back', () => {
  /** What an admin of the company can do to put the site online. */
  async function waysOnline(siteId: string) {
    const { rev } = await readSite(db(), siteId);
    const { versions } = await listVersions(db(), siteId);
    const old = versions.at(-1);
    if (!old) throw new Error('the site has no version');
    const yes = { siteId, versionId: old.id, sha256: old.sha256, purpose: 'go_live' } as const;
    return [
      () => approveVersion(db(), person(), { ...yes, expectedRev: rev }),
      () => goBack(db(), person(), { siteId, expectedRev: rev }),
      () => resumeSite(db(), person(), { siteId }),
    ];
  }

  it('by a yes, by going back or by a resume, also sent at the same moment (20 rounds)', async () => {
    const siteId = await liveSite(t, 2);
    for (let round = 0; round < 20; round += 1) {
      await pauseSite(db(), person(), { siteId });
      const ways = await waysOnline(siteId);
      const at = round % 4;
      const calls: (() => Promise<unknown>)[] = [...ways];
      calls.splice(at, 0, () => stopped(siteId));
      await Promise.allSettled(calls.map((call) => call()));
      const now = await readSite(db(), siteId);
      expect(now.status, `round ${round}`).toBe('stopped');
      for (const way of await waysOnline(siteId)) {
        await expect(way()).rejects.toMatchObject({ code: 'site_stopped' });
      }
      expect(await readSite(db(), siteId)).toEqual(now);
      expect((await endStop(siteId, now.rev)).status).toBe(200);
      await resumeSite(db(), person(), { siteId });
      await goLive(t, siteId);
    }
  }, 120_000);

  it('is not served after the stop ended until the company puts it online', async () => {
    const host = (word: string) => `${word}-${newId().slice(-12)}.sites.example.test`;
    const [once, never] = [await liveSite(t), await emptySite(t)];
    const [onceAt, neverAt] = [
      await nameSite(t.tenantId, once, host('once')),
      await nameSite(t.tenantId, never, host('never')),
    ];
    // A new gate each time: none keeps what it read before.
    const asked = (name: string) => createSiteGate({ resolver: siteHostResolver() }).live(name);
    expect(await asked(onceAt)).toMatchObject({ answer: 'open' });
    for (const [siteId, name, why] of [
      [once, onceAt, 'paused'],
      [never, neverAt, 'new'],
    ] as const) {
      const { rev } = await stopped(siteId);
      expect(await asked(name)).toEqual({ answer: 'off', why: 'stopped' });
      expect((await endStop(siteId, rev)).status).toBe(200);
      expect(await asked(name)).toEqual({ answer: 'off', why });
    }
    await resumeSite(db(), person(), { siteId: once });
    expect(await asked(onceAt)).toMatchObject({ answer: 'open' });
  });

  it('with a version that was flagged meanwhile: the end of the stop does not clear it', async () => {
    const siteId = await liveSite(t);
    const { live } = await readSite(db(), siteId);
    const { rev } = await stopped(siteId);
    await inChange(t, (tx) => flagVersion(tx, live?.versionId as string, ['bank_name']));
    expect(await endStop(siteId, rev)).toMatchObject({
      status: 200,
      data: { status: 'paused', flagged: true, waiting: [{ codes: ['bank_name'] }] },
    });
    await expect(resumeSite(db(), person(), { siteId })).rejects.toMatchObject({
      code: 'site_waits_for_staff',
    });
  });
});

describe('who may, and what each log holds', () => {
  it('a role without sites.manage is refused, and nothing was opened', async () => {
    const siteId = await liveSite(t);
    const before = await accessOf(t);
    for (const who of [member('support'), member('other', ['sites.read', 'sites.switch'])]) {
      expect(await stop(siteId, 'fraud', t, who)).toMatchObject(FORBIDDEN);
      expect(await endStop(siteId, 1, t, who)).toMatchObject(FORBIDDEN);
    }
    expect(await accessOf(t)).toEqual(before);
    expect((await readSite(db(), siteId)).status).toBe('live');
  });

  it('a site of another company, or none, is not found and stays as it is', async () => {
    const theirs = await liveSite(other);
    for (const siteId of [theirs, newId()]) {
      expect(await stop(siteId)).toMatchObject(NOT_FOUND);
      expect(await endStop(siteId, 1)).toMatchObject(NOT_FOUND);
    }
    expect(
      await manager.call(STOP, {
        ...{ tenantId: newId(), siteId: theirs, code: 'fraud', reason: REASON },
      }),
    ).toMatchObject(NOT_FOUND);
    expect((await readSite(db(other), theirs)).status).toBe('live');
  });

  it('refuses a reason that is missing, short or long, and an id that is none', async () => {
    const siteId = await liveSite(t);
    const named = { tenantId: t.tenantId, siteId, code: 'fraud', expectedRev: 2 };
    for (const [reason, code] of [
      ['   ', 'required'],
      ['\u0000', 'required'],
      ['ab\u0000', 'too_short'],
      ['x'.repeat(501), 'too_long'],
    ] as const) {
      for (const call of [STOP, END_STOP]) {
        expect(await manager.call(call, { ...named, reason })).toMatchObject(
          invalid('reason', code),
        );
      }
    }
    expect(await manager.call(STOP, { ...named, siteId: 'x', reason: REASON })).toMatchObject(
      invalid('siteId', 'invalid_id'),
    );
    expect((await readSite(db(), siteId)).status).toBe('live');
  });

  it('the company’s log holds the staff id, the code and ids; the reason stands on the platform alone', async () => {
    const one = await company();
    const siteId = await liveSite(one);
    const who = member('manager', ['sites.manage']);
    // Longer than what the summary of an input keeps.
    const reason = `mark${newId().slice(-8)} ${'x'.repeat(400)}`;
    const named = { tenantId: one.tenantId, siteId };
    const { rev } = await answer<StaffSiteDetail>(who, STOP, { ...named, code: 'illegal', reason });
    await answer(who, STOP, { ...named, code: 'illegal', reason });
    await answer(who, END_STOP, { ...named, expectedRev: rev, reason });

    expect((await who.audit()).map((row) => [row.action, row.target, row.detail])).toEqual([
      [
        STOP,
        `tenant:${one.tenantId}`,
        expect.objectContaining({ siteId, code: 'illegal', reason, changed: true }),
      ],
      [
        STOP,
        `tenant:${one.tenantId}`,
        expect.objectContaining({ siteId, code: 'illegal', reason, changed: false }),
      ],
      [END_STOP, `tenant:${one.tenantId}`, expect.objectContaining({ siteId, reason })],
    ]);
    // The name of the site is the company's own text: it is in no log of the platform.
    expect(JSON.stringify(await who.audit())).not.toContain('Example Plumbing');

    const rows = await rowsOf<{ action: string; staff: string; user: null; detail: unknown }>(
      one,
      `select a.action, a.actor_staff_id::text as staff, a.actor_user_id as user, a.detail
         from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.actor_staff_id = $2::uuid order by a.id`,
      [one.tenantId, who.staffId],
    );
    const by = { staff: who.staffId, user: null };
    const open = (procedure: string) => ({
      ...by,
      action: 'staff_access.sites_write',
      detail: { procedure },
    });
    expect(rows).toEqual([
      open(STOP),
      { ...by, action: 'site.stop', detail: { code: 'illegal' } },
      open(STOP),
      open(END_STOP),
      { ...by, action: 'site.stop_end', detail: { status: 'paused', code: 'illegal' } },
    ]);
    const whole = await rowsOf<{ text: string }>(
      one,
      `select s::text as text from tenant.sites s where tenant_id = $1::uuid
       union all select a::text from ${AUDIT_LOG_SOURCE} a where a.tenant_id = $1::uuid`,
      [one.tenantId],
    );
    const events = await tracesOf(one, siteId);
    expect(JSON.stringify([whole, events])).not.toContain(reason.slice(0, 12));
  });
});
