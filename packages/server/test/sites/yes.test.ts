// The yes in code (TWS1S07, packages/server/src/sites/store.ts; autobuild/SPEC.md Q45.103,
// Q45.104): who may say it, to which content, and only after the look at suspicious websites. Then
// two at once, 50 rounds for each pair: what is online is judged from the rows alone (`online`). What
// the database refuses by itself is in packages/db/test/sites-yes.test.ts. A tenant of this file only.
import { type Actor, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  approveVersion,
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
    setRiskCheck(null);
    const bad = { sha256: 'x', expectedRev: 9 };
    await stopSite(admin(), staff(), { siteId, code: 'fake_bank' });
    await expect(yesTo(siteId, v, bad)).rejects.toEqual(code('site_stopped'));

    const second = await emptySite(t);
    const w = await save(t, second, 1);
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
  it('without a check nothing goes online; a yes for a test is still possible', async () => {
    setRiskCheck(null);
    const siteId = await emptySite(t);
    const v = await save(t, siteId, 1);
    await expect(yesTo(siteId, v)).rejects.toEqual(code('site_check_missing'));
    expect(await decisionsOf(siteId)).toEqual([]);
    await yesTo(siteId, v, { purpose: 'test' });
    expect(await online(t, siteId)).toBeNull();
  });

  it('a version saved before the check and found bad at the yes is flagged and refused', async () => {
    setRiskCheck(null);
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
    // The yes is the later word.
    expect(
      await during((siteId, { versionId }) =>
        withdrawApproval(db(), person(), { siteId, versionId }),
      ),
    ).toEqual({ got: 'ok', live: true });
  });

  it('cleared while another yes still looked: staff do not clear the same twice', async () => {
    setRiskCheck(null);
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
