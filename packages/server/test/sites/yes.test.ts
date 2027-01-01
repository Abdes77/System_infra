// The yes in code (TWS1S07, packages/server/src/sites/store.ts; autobuild/SPEC.md Q45.103,
// Q45.104): who may say it, to which content, and only after the look at suspicious websites; one that
// changes nothing writes nothing, and a site takes 30 of each kind in an hour (TWS1S09). Then
// two at once, 50 rounds for each pair: what is online is judged from the rows alone (`online`). What
// the database refuses by itself is in packages/db/test/sites-yes.test.ts. A tenant of this file only.
import { type Actor, getTenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  approveVersion,
  DECISIONS_PER_HOUR,
  flagVersion,
  goBack,
  passEveryLook,
  pauseSite,
  resumeSite,
  SiteStoreError,
  type SiteYes,
  setRiskCheck,
  stopSite,
  withdrawApproval,
} from '../../src/sites/index.ts';
import { SAVE_LIMIT } from '../../src/sites/store.ts';
import { inChange } from './seams-support.ts';
import {
  clear,
  emptySite,
  online,
  person,
  rowsOf,
  save,
  staff,
  system,
  tracesOf,
} from './store-support.ts';
import { decisionStatement, tenantSql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

let t: TestTenant;
const db = () => getTenantDb(t.tenantId);
const admin = () => getTenantDb(t.tenantId, 'admin');
beforeAll(async () => {
  t = await createTestTenant();
});
afterAll(async () => {
  if (t) await purgeTenant(t.tenantId);
});
beforeEach(() => {
  passEveryLook();
});
afterEach(() => {
  setRiskCheck(null);
});

type Saved = Awaited<ReturnType<typeof save>>;
const code = (value: string) => expect.objectContaining({ name: 'SiteStoreError', code: value });
const yesTo = (siteId: string, v: Saved, over: Partial<SiteYes> = {}, actor: Actor = person()) =>
  approveVersion(db(), actor, {
    siteId,
    versionId: v.versionId,
    sha256: v.sha256,
    purpose: 'go_live',
    expectedRev: 1,
    ...over,
  });
const flag = (v: Saved, codes = ['bad_link']) =>
  inChange(t, (tx) => flagVersion(tx, v.versionId, codes));
const flagsOf = (v: Saved) =>
  rowsOf(
    t,
    `select codes, source from tenant.site_flags
      where tenant_id = $1::uuid and version_id = $2::uuid order by at`,
    [t.tenantId, v.versionId],
  );
const decisionsOf = (siteId: string) =>
  rowsOf(
    t,
    'select 1 from tenant.site_approvals where tenant_id = $1::uuid and site_id = $2::uuid',
    [t.tenantId, siteId],
  );

describe('who says yes, and to what', () => {
  it('a person of the tenant: no staff, no job, no key, before anything else is told', async () => {
    const siteId = await emptySite(t);
    const v = await save(t, siteId, 1);
    const support: Actor = { ...person(), staffId: newId() };
    for (const actor of [support, staff(), system()]) {
      for (const over of [{}, { purpose: 'test' }, { siteId: newId() }, { sha256: 'x' }] as const) {
        await expect(yesTo(siteId, v, over, actor)).rejects.toEqual(code('site_not_a_person'));
      }
    }
    expect(await decisionsOf(siteId)).toEqual([]);
    expect(await online(t, siteId)).toBeNull();
  });

  it('to another content, or to a site somebody changed meanwhile: refused', async () => {
    const siteId = await emptySite(t);
    const [one, two] = [await save(t, siteId, 1), await save(t, siteId, 2)];
    for (const sha256 of [two.sha256, one.sha256.toUpperCase(), '']) {
      await expect(yesTo(siteId, one, { sha256 })).rejects.toEqual(code('site_other_content'));
    }
    for (const expectedRev of [0, 2]) {
      await expect(yesTo(siteId, one, { expectedRev })).rejects.toEqual(code('site_changed'));
    }
    await yesTo(siteId, one);
    // The same click again.
    await expect(yesTo(siteId, one)).rejects.toEqual(code('site_changed'));
    expect(await online(t, siteId)).toEqual({ versionId: one.versionId, wrong: [] });
  });

  it('names the refusals in their order', async () => {
    const siteId = await emptySite(t);
    const v = await save(t, siteId, 1);
    await flag(v);
    const second = await emptySite(t);
    const w = await save(t, second, 1);
    setRiskCheck(null);
    const bad = { sha256: 'x', expectedRev: 9 };
    await stopSite(admin(), staff(), { siteId, code: 'fake_bank' });
    await expect(yesTo(siteId, v, bad)).rejects.toEqual(code('site_stopped'));

    await flag(w);
    await expect(yesTo(second, w, bad)).rejects.toEqual(code('site_changed'));
    await expect(yesTo(second, w, { sha256: 'x' })).rejects.toEqual(code('site_other_content'));
    await expect(yesTo(second, w)).rejects.toEqual(code('site_waits_for_staff'));
    await clear(t, second, w.versionId);
    await expect(yesTo(second, w)).rejects.toEqual(code('site_check_missing'));
  });

  it('a yes for a test moves no pointer', async () => {
    const siteId = await emptySite(t);
    const v = await save(t, siteId, 1);
    expect(await yesTo(siteId, v, { purpose: 'test' })).toMatchObject({ status: 'new', rev: 1 });
    expect(await online(t, siteId)).toBeNull();
    await expect(resumeSite(db(), person(), { siteId })).rejects.toEqual(code('site_no_version'));
  });
});

describe('the look at the yes', () => {
  it('without a check there is no yes, neither to going online nor for a test', async () => {
    const siteId = await emptySite(t);
    const v = await save(t, siteId, 1);
    setRiskCheck(null);
    for (const purpose of ['go_live', 'test'] as const) {
      await expect(yesTo(siteId, v, { purpose })).rejects.toEqual(code('site_check_missing'));
    }
    expect(await decisionsOf(siteId)).toEqual([]);
    expect(await online(t, siteId)).toBeNull();
  });

  it('a yes for a test takes the same look: what it finds is flagged and refused', async () => {
    const siteId = await emptySite(t);
    const v = await save(t, siteId, 'bank');
    setRiskCheck(() => ['fake_bank']);
    await expect(yesTo(siteId, v, { purpose: 'test' })).rejects.toEqual(
      code('site_waits_for_staff'),
    );
    expect(await flagsOf(v)).toEqual([{ codes: ['fake_bank'], source: 'saved' }]);
    expect(await decisionsOf(siteId)).toEqual([]);
  });

  it('a yes for a test that stands already is answered without writing', async () => {
    const siteId = await emptySite(t);
    const v = await save(t, siteId, 1);
    const first = await yesTo(siteId, v, { purpose: 'test' });
    expect(await yesTo(siteId, v, { purpose: 'test' })).toEqual(first);
    expect(await decisionsOf(siteId)).toHaveLength(1);
  });

  it('a version that passed when it was saved and is found bad at the yes is flagged and refused', async () => {
    const siteId = await emptySite(t);
    const v = await save(t, siteId, 'bank');
    const seen: unknown[] = [];
    setRiskCheck((doc, site) => {
      seen.push([doc.name, site]);
      return ['fake_bank'];
    });
    await expect(yesTo(siteId, v)).rejects.toEqual(code('site_waits_for_staff'));
    expect(seen).toEqual([['Example Consulting bank', { tenantId: t.tenantId, siteId }]]);
    expect(await flagsOf(v)).toEqual([{ codes: ['fake_bank'], source: 'saved' }]);
    expect(await decisionsOf(siteId)).toEqual([]);
    const { audit, events } = await tracesOf(t, siteId);
    expect(audit.at(-1)).toEqual({
      action: 'site.version.flag',
      detail: { versionId: v.versionId, codes: ['fake_bank'] },
    });
    expect(events.at(-1)).toEqual({ topic: 'site.state.changed', payload: { siteId } });
    // It waits now: the check is not asked again, and there is no second flag.
    await expect(yesTo(siteId, v)).rejects.toEqual(code('site_waits_for_staff'));
    await expect(yesTo(siteId, v, { purpose: 'test' })).rejects.toEqual(
      code('site_waits_for_staff'),
    );
    expect(seen).toHaveLength(1);
    expect(await flagsOf(v)).toHaveLength(1);

    // Staff clear it: it goes online without being asked about again.
    await clear(t, siteId, v.versionId);
    await yesTo(siteId, v);
    expect(seen).toHaveLength(1);
    expect(await online(t, siteId)).toEqual({ versionId: v.versionId, wrong: [] });
  });

  it('a check that refuses by itself is heard; every other failure says that nobody looks', async () => {
    const siteId = await emptySite(t);
    const v = await save(t, siteId, 1);
    const often = new ValidationError([{ path: '', code: 'rate_limited' }]);
    setRiskCheck(() => Promise.reject(often));
    await expect(yesTo(siteId, v)).rejects.toBe(often);
    await expect(save(t, siteId, 2)).rejects.toBe(often);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setRiskCheck(() => Promise.reject(new Error('rate_limited')));
    await expect(yesTo(siteId, v)).rejects.toEqual(code('site_check_missing'));
    expect(await decisionsOf(siteId)).toEqual([]);
    expect(await flagsOf(v)).toEqual([]);
  });

  it('flagged, cleared, flagged again: the last word counts', async () => {
    const siteId = await emptySite(t);
    const v = await save(t, siteId, 1);
    await flag(v);
    await expect(yesTo(siteId, v)).rejects.toEqual(code('site_waits_for_staff'));
    await clear(t, siteId, v.versionId);
    await yesTo(siteId, v);
    await pauseSite(db(), person(), { siteId });
    await flag(v);
    await expect(resumeSite(db(), person(), { siteId })).rejects.toEqual(
      code('site_waits_for_staff'),
    );
    await expect(yesTo(siteId, v, { expectedRev: 3 })).rejects.toEqual(
      code('site_waits_for_staff'),
    );
    await clear(t, siteId, v.versionId);
    await resumeSite(db(), person(), { siteId });
    expect(await online(t, siteId)).toEqual({ versionId: v.versionId, wrong: [] });
  });

  it('a check that fails refuses, and flags nothing', async () => {
    const siteId = await emptySite(t);
    const v = await save(t, siteId, 1);
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    setRiskCheck(async () => {
      throw new Error('the list did not load');
    });
    await expect(yesTo(siteId, v)).rejects.toEqual(code('site_check_missing'));
    setRiskCheck(() => null as unknown as string[]);
    await expect(yesTo(siteId, v)).rejects.toEqual(code('site_check_missing'));
    said.mockRestore();
    expect(await flagsOf(v)).toEqual([]);
    expect(await online(t, siteId)).toBeNull();
  });

  it('what happens while the check looks counts', async () => {
    // Withdrawn, flagged, changed or stopped in the middle of the look.
    const during = async (act: (siteId: string, v: Saved, old: Saved) => Promise<unknown>) => {
      const siteId = await emptySite(t);
      const [old, v] = [await save(t, siteId, 1), await save(t, siteId, 2)];
      await yesTo(siteId, old);
      setRiskCheck(async () => {
        await act(siteId, v, old);
        return [];
      });
      const got = await yesTo(siteId, v, { expectedRev: 2 }).then(
        () => 'ok',
        (e: SiteStoreError) => e.code,
      );
      passEveryLook();
      const seen = await online(t, siteId);
      expect(seen?.wrong ?? []).toEqual([]);
      return { got, live: seen?.versionId === v.versionId };
    };
    expect(await during((_s, v) => flag(v))).toEqual({ got: 'site_waits_for_staff', live: false });
    expect(await during((siteId) => pauseSite(db(), person(), { siteId }))).toEqual({
      got: 'site_changed',
      live: false,
    });
    expect(
      await during((siteId) => stopSite(admin(), staff(), { siteId, code: 'fake_bank' })),
    ).toEqual({ got: 'site_stopped', live: false });
    // A yes for a test, taken back: the yes to going online is the later word.
    expect(
      await during(async (siteId, v) => {
        // The yes for a test takes a look of its own, which finds nothing.
        passEveryLook();
        await yesTo(siteId, v, { purpose: 'test', expectedRev: 2 });
        await withdrawApproval(db(), person(), { siteId, versionId: v.versionId });
        expect(await decisionsOf(siteId)).toHaveLength(3);
      }),
    ).toEqual({ got: 'ok', live: true });
  });

  it('cleared while another yes still looked: staff do not clear the same twice', async () => {
    const siteId = await emptySite(t);
    const v = await save(t, siteId, 1);
    setRiskCheck(async () => {
      await flag(v, ['fake_bank']);
      await clear(t, siteId, v.versionId);
      return ['fake_bank'];
    });
    await expect(yesTo(siteId, v)).rejects.toEqual(code('site_waits_for_staff'));
    expect(await flagsOf(v)).toHaveLength(1);
    await yesTo(siteId, v);
    expect(await online(t, siteId)).toEqual({ versionId: v.versionId, wrong: [] });
  });
});

describe('back', () => {
  /** Two versions, both agreed to; the second is live. */
  async function two() {
    const siteId = await emptySite(t);
    const [first, second] = [await save(t, siteId, 1), await save(t, siteId, 2)];
    await yesTo(siteId, first);
    const { rev } = await yesTo(siteId, second, { expectedRev: 2 });
    return { siteId, first, second, rev };
  }

  it('from a flagged live version leaves no previous one', async () => {
    const { siteId, first, second, rev } = await two();
    await flag(second);
    expect(await goBack(db(), person(), { siteId, expectedRev: rev })).toMatchObject({
      status: 'live',
      rev: rev + 1,
      previousApprovalId: null,
    });
    expect(await online(t, siteId)).toEqual({ versionId: first.versionId, wrong: [] });
  });

  it('a yes over a flagged live version leaves no previous one either', async () => {
    const { siteId, second, rev } = await two();
    await flag(second);
    const third = await save(t, siteId, 3);
    expect(await yesTo(siteId, third, { expectedRev: rev })).toMatchObject({
      previousApprovalId: null,
    });
  });

  it('to a flagged version is refused, and possible once it is cleared; from a pause too', async () => {
    const { siteId, first, rev } = await two();
    await flag(first);
    const back = (expectedRev: number) => goBack(db(), person(), { siteId, expectedRev });
    await expect(back(rev)).rejects.toEqual(code('site_waits_for_staff'));
    await expect(back(rev - 1)).rejects.toEqual(code('site_changed'));
    await clear(t, siteId, first.versionId);
    await pauseSite(db(), person(), { siteId });
    expect(await back(rev + 1)).toMatchObject({ status: 'live' });
    expect(await online(t, siteId)).toEqual({ versionId: first.versionId, wrong: [] });
  });
});

describe('a yes or a withdrawal that changes nothing writes nothing', () => {
  /** Everything the site's decisions leave behind. */
  const left = async (siteId: string) => ({
    decisions: (await decisionsOf(siteId)).length,
    ...(await tracesOf(t, siteId)),
  });
  const back = (siteId: string, v: Saved) =>
    withdrawApproval(db(), person(), { siteId, versionId: v.versionId });

  it('going online: the live version of a live site; not on a paused one, nor an older click', async () => {
    const siteId = await emptySite(t);
    const [one, two] = [await save(t, siteId, 1), await save(t, siteId, 2)];
    await yesTo(siteId, one);
    const live = await yesTo(siteId, two, { expectedRev: 2 });
    const before = await left(siteId);
    for (let again = 0; again < 40; again += 1) {
      expect(await yesTo(siteId, two, { expectedRev: 3 })).toEqual(live);
    }
    // The refusals come first, the look among them.
    await expect(yesTo(siteId, two, { expectedRev: 2 })).rejects.toEqual(code('site_changed'));
    await expect(yesTo(siteId, two, { expectedRev: 3, sha256: one.sha256 })).rejects.toEqual(
      code('site_other_content'),
    );
    setRiskCheck(null);
    await expect(yesTo(siteId, two, { expectedRev: 3 })).rejects.toEqual(
      code('site_check_missing'),
    );
    expect(await left(siteId)).toEqual(before);
    let asked = 0;
    setRiskCheck(() => {
      asked += 1;
      return [];
    });
    expect(await yesTo(siteId, two, { expectedRev: 3 })).toEqual(live);
    expect(asked).toBe(1);
    // Paused: the same yes puts it online again, and "back" still leads to the first.
    await pauseSite(db(), person(), { siteId });
    const again = await yesTo(siteId, two, { expectedRev: 4 });
    expect(again).toMatchObject({
      status: 'live',
      rev: 5,
      previousApprovalId: live.previousApprovalId,
    });
    expect(again.approvalId).not.toBe(live.approvalId);
    expect((await left(siteId)).decisions).toBe(before.decisions + 1);
  });

  it('a yes for a test, until it is withdrawn; a yes to going online does not stand for it', async () => {
    const siteId = await emptySite(t);
    const v = await save(t, siteId, 1);
    const { rev } = await yesTo(siteId, v);
    const test = { purpose: 'test', expectedRev: rev } as const;
    const first = await yesTo(siteId, v, test);
    const before = await left(siteId);
    expect(before.decisions).toBe(2);
    expect(await yesTo(siteId, v, test)).toEqual(first);
    await expect(yesTo(siteId, v, { ...test, expectedRev: rev + 1 })).rejects.toEqual(
      code('site_changed'),
    );
    expect(await left(siteId)).toEqual(before);

    const other = await save(t, siteId, 2);
    await yesTo(siteId, other, test);
    await back(siteId, other);
    const renewed = await yesTo(siteId, other, test);
    expect((await left(siteId)).decisions).toBe(5);
    expect(renewed.approvalId).not.toBe(first.approvalId);
  });

  it('a withdrawal without a yes, and a second one; of the live version it is still refused', async () => {
    const siteId = await emptySite(t);
    const [never, once, live] = [
      await save(t, siteId, 1),
      await save(t, siteId, 2),
      await save(t, siteId, 3),
    ];
    await yesTo(siteId, once);
    const { rev } = await yesTo(siteId, live, { expectedRev: 2 });
    const before = await left(siteId);
    expect(await back(siteId, never)).toMatchObject({ rev, status: 'live' });
    await expect(back(siteId, live)).rejects.toEqual(code('site_version_live'));
    expect(await left(siteId)).toEqual(before);
    expect(await back(siteId, once)).toMatchObject({ rev: rev + 1, previousApprovalId: null });
    const after = await left(siteId);
    expect(after.decisions).toBe(before.decisions + 1);
    for (let again = 0; again < 40; again += 1) {
      expect(await back(siteId, once)).toMatchObject({ rev: rev + 1 });
    }
    expect(await left(siteId)).toEqual(after);
  });

  it('a pause of a paused site, and a resume of a live one', async () => {
    const siteId = await emptySite(t);
    await yesTo(siteId, await save(t, siteId, 1));
    for (const [act, status] of [
      [pauseSite, 'paused'],
      [resumeSite, 'live'],
    ] as const) {
      const before = await left(siteId);
      const done = await act(db(), person(), { siteId });
      expect(done).toMatchObject({ status });
      for (let again = 0; again < 40; again += 1) {
        expect(await act(db(), person(), { siteId })).toEqual(done);
      }
      const after = await left(siteId);
      expect(after.audit).toHaveLength(before.audit.length + 1);
      expect(after.events).toHaveLength(before.events.length + 1);
    }
  });

  it('eight at once write one row, one audit row and one event', async () => {
    const siteId = await emptySite(t);
    const v = await save(t, siteId, 1);
    const before = await left(siteId);
    const eight = <T>(act: () => Promise<T>) => Promise.all(Array.from({ length: 8 }, act));
    const yes = await eight(() => yesTo(siteId, v, { purpose: 'test' }));
    expect(new Set(yes.map((one) => one.approvalId)).size).toBe(1);
    const afterYes = await left(siteId);
    expect(afterYes.decisions).toBe(1);
    expect(afterYes.audit).toHaveLength(before.audit.length + 1);
    expect(afterYes.events).toHaveLength(before.events.length + 1);
    await eight(() => back(siteId, v));
    const afterBack = await left(siteId);
    expect(afterBack.decisions).toBe(2);
    expect(afterBack.audit).toHaveLength(before.audit.length + 2);
    expect(afterBack.events).toHaveLength(before.events.length + 2);
    // Going online: the first moves `rev`, so the others come too late.
    const live = await eight(() =>
      yesTo(siteId, v).then(
        () => 'ok',
        (e: SiteStoreError) => e.code,
      ),
    );
    expect(live.sort()).toEqual(['ok', ...Array(7).fill('site_changed')]);
    expect((await left(siteId)).decisions).toBe(3);
  });
});

describe('30 yeses and, apart from them, 30 withdrawals for a site and hour', () => {
  const tooMany = expect.objectContaining({
    code: 'VALIDATION',
    issues: [{ path: 'siteId', code: 'rate_limited' }],
  });
  const back = (siteId: string, v: Saved) =>
    withdrawApproval(db(), person(), { siteId, versionId: v.versionId });
  const test = { purpose: 'test' } as const;

  it('counts what is written and nothing else; an hour later there is room again', async () => {
    expect(DECISIONS_PER_HOUR).toBe(30);
    const siteId = await emptySite(t);
    const versions: Saved[] = [];
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      for (let n = 1; n <= 31; n += 1) {
        // More than `SAVE_LIMIT` takes in a minute.
        if (n === SAVE_LIMIT.max) vi.setSystemTime(Date.now() + SAVE_LIMIT.windowSeconds * 1_000);
        versions.push(await save(t, siteId, n));
      }
    } finally {
      vi.useRealTimers();
    }
    const last = versions[30] as Saved;
    const first = versions[0] as Saved;
    for (const v of versions.slice(0, 30)) {
      await yesTo(siteId, v, test);
      // Repeated, and with nothing to take back: no place taken.
      await yesTo(siteId, v, test);
      await back(siteId, last);
    }
    const before = [await decisionsOf(siteId), await tracesOf(t, siteId)];
    await expect(yesTo(siteId, last, test)).rejects.toEqual(tooMany);
    await expect(yesTo(siteId, last)).rejects.toEqual(tooMany);
    expect([await decisionsOf(siteId), await tracesOf(t, siteId)]).toEqual(before);
    // What stands is still answered, and another site has its own hour.
    await yesTo(siteId, first, test);
    const elsewhere = await emptySite(t);
    await yesTo(elsewhere, await save(t, elsewhere, 1), test);

    // The yeses never use up the withdrawals.
    for (const v of versions.slice(0, 30)) await back(siteId, v);
    expect(await decisionsOf(siteId)).toHaveLength(60);

    // An hour later by the clock of the database, the only one that counts.
    await tenantSql(t, 'migrator', [
      [
        `update tenant.site_approvals set at = at - interval '61 minutes'
          where tenant_id = $1::uuid and site_id = $2::uuid and decision = 'yes'`,
        [t.tenantId, siteId],
      ],
    ]);
    // The withdrawals are still counted: the database holds them.
    await yesTo(siteId, last, test);
    await expect(back(siteId, last)).rejects.toEqual(tooMany);
    expect(await decisionsOf(siteId)).toHaveLength(61);
  }, 60_000);

  it('counts what other processes wrote', async () => {
    const siteId = await emptySite(t);
    const v = await save(t, siteId, 1);
    await tenantSql(
      t,
      'migrator',
      Array.from({ length: 30 }, () =>
        decisionStatement(t.tenantId, siteId, v.versionId, newId(), 'yes', {
          sha256: v.sha256,
          ago: '10 minutes',
        }),
      ),
    );
    await expect(yesTo(siteId, v, test)).rejects.toEqual(tooMany);
    await back(siteId, v);
  });

  it('a yes and a withdrawal whose change fails at its end take no place', async () => {
    const siteId = await emptySite(t);
    const v = await save(t, siteId, 1);
    // The audit row, written last but for the events, cannot hold this id of a request.
    const failing = (): Actor => ({ ...person(), requestId: 's-\u0000' });
    const input = { siteId, versionId: v.versionId };
    for (let n = 0; n < 30; n += 1) {
      await expect(yesTo(siteId, v, test, failing())).rejects.toMatchObject({ code: '22021' });
    }
    expect(await decisionsOf(siteId)).toEqual([]);
    await yesTo(siteId, v, test);
    for (let n = 0; n < 30; n += 1) {
      await expect(withdrawApproval(db(), failing(), input)).rejects.toMatchObject({
        code: '22021',
      });
    }
    await back(siteId, v);
    expect(await decisionsOf(siteId)).toHaveLength(2);
  });

  it('two at once for the last place: one gets it', async () => {
    const siteId = await emptySite(t);
    const [one, two, old] = [
      await save(t, siteId, 1),
      await save(t, siteId, 2),
      await save(t, siteId, 3),
    ];
    const fill = (decision: 'yes' | 'withdrawn') =>
      tenantSql(
        t,
        'migrator',
        Array.from({ length: 29 }, () =>
          decisionStatement(t.tenantId, siteId, old.versionId, newId(), decision, {
            sha256: old.sha256,
            ago: '10 minutes',
          }),
        ),
      );
    const both = async (act: (v: Saved) => Promise<unknown>) =>
      (await Promise.allSettled([one, two].map(act))).sort((x) =>
        x.status === 'fulfilled' ? -1 : 1,
      );
    const oneOfTwo = [
      expect.objectContaining({ status: 'fulfilled' }),
      { status: 'rejected', reason: tooMany },
    ];
    await fill('yes');
    expect(await both((v) => yesTo(siteId, v, test))).toEqual(oneOfTwo);
    expect(await decisionsOf(siteId)).toHaveLength(30);

    // Both agreed to, by yeses older than an hour, and 29 withdrawals of another version.
    await tenantSql(
      t,
      'migrator',
      [one, two].map((v) =>
        decisionStatement(t.tenantId, siteId, v.versionId, newId(), 'yes', {
          sha256: v.sha256,
          ago: '2 hours',
        }),
      ),
    );
    await fill('withdrawn');
    expect(await both((v) => back(siteId, v))).toEqual(oneOfTwo);
    expect(await decisionsOf(siteId)).toHaveLength(30 + 2 + 30);
  });
});

describe('two at once: what is online has a yes for its content', () => {
  const ROUNDS = 50;

  /**
   * 50 sites with two versions agreed to (the second is live) and a third with a yes for a test;
   * in each a yes to the third and `other` at the same moment. Every refusal is a code of ours.
   */
  async function race(
    other: (site: {
      siteId: string;
      rev: number;
      first: Saved;
      second: Saved;
      third: Saved;
    }) => Promise<unknown>,
  ) {
    const seen: { yes: string; other: string; live: 'none' | 'first' | 'second' | 'third' }[] = [];
    const outcome = (p: Promise<unknown>): Promise<string> =>
      p.then(
        () => 'ok',
        (e: unknown) => {
          if (e instanceof SiteStoreError) return e.code;
          throw e;
        },
      );
    for (let round = 0; round < ROUNDS; round += 1) {
      const siteId = await emptySite(t);
      const first = await save(t, siteId, 1);
      const second = await save(t, siteId, 2);
      const third = await save(t, siteId, 3);
      await yesTo(siteId, first);
      const { rev } = await yesTo(siteId, second, { expectedRev: 2 });
      await yesTo(siteId, third, { purpose: 'test', expectedRev: rev });
      const site = { siteId, rev, first, second, third };
      const say = () => outcome(yesTo(siteId, third, { expectedRev: rev }));
      const act = async () => {
        // The yes reads before it changes: now and then the other one starts in between.
        if (round % 3 > 0) await new Promise((r) => setTimeout(r, (round % 3) * 3));
        return outcome(other(site));
      };
      const [yes, answer] = await Promise.all([say(), act()]);
      const now = await online(t, siteId);
      expect(now?.wrong ?? [], `round ${round}: ${yes}, ${answer}`).toEqual([]);
      const live =
        now === null
          ? 'none'
          : now.versionId === first.versionId
            ? 'first'
            : now.versionId === second.versionId
              ? 'second'
              : 'third';
      seen.push({ yes, other: answer, live });
    }
    return seen;
  }

  it('yes and withdraw', async () => {
    for (const { yes, other, live } of await race(({ siteId, third }) =>
      withdrawApproval(db(), person(), { siteId, versionId: third.versionId }),
    )) {
      expect(yes).toBe('ok');
      expect(['ok', 'site_version_live']).toContain(other);
      expect(live).toBe('third');
    }
  }, 120_000);

  it('yes and pause', async () => {
    for (const { yes, other, live } of await race(({ siteId }) =>
      pauseSite(db(), person(), { siteId }),
    )) {
      expect(other).toBe('ok');
      // Whoever was first: a pause after the yes leaves nothing online, one before it refuses it.
      expect(['ok', 'site_changed']).toContain(yes);
      expect(live).toBe('none');
    }
  }, 120_000);

  it('yes and stop', async () => {
    for (const { yes, other, live } of await race(({ siteId }) =>
      stopSite(admin(), staff(), { siteId, code: 'fake_bank' }),
    )) {
      expect(other).toBe('ok');
      expect(['ok', 'site_stopped']).toContain(yes);
      expect(live).toBe('none');
    }
  }, 120_000);

  it('yes and back', async () => {
    for (const { yes, other, live } of await race(({ siteId, rev }) =>
      goBack(db(), person(), { siteId, expectedRev: rev }),
    )) {
      expect([yes, other].sort()).toEqual(['ok', 'site_changed']);
      expect(live).toBe(yes === 'ok' ? 'third' : 'first');
    }
  }, 120_000);
});
