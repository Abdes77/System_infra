// The day's limit of a workspace's forms (track TWS8, step S04n; autobuild/SPEC.md Q45.808;
// packages/server/src/sites/entries/day.ts), over the real app of the websites: above it nobody is
// refused, a script solves a sum and is stored, one without is stored as suspect, and the
// administrators are told once, also when everybody solves; only what was stored is counted; the next
// day starts anew; and whatever fails here, the sender was told "sent". The door counts in memory.
// Tenants of this file only.
import { OUTBOX_SOURCE } from '@erp/db';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSiteApp } from '../../../src/sites/app.ts';
import type { DoorDeps } from '../../../src/sites/door/index.ts';
import { forgetDays } from '../../../src/sites/entries/day.ts';
import { formRoutes } from '../../../src/sites/entries/form.ts';
import { registerSites } from '../../../src/sites/register.ts';
import { env, type FakeCounts, fakeCounts, proofOf } from '../door/support.ts';
import { example, type Online, onlineSite } from '../serve-support.ts';
import { rowsOf } from '../store-support.ts';
import { removeSiteNames, setFeatures } from '../support.ts';
import {
  BROWSER,
  siteEntriesOf as entriesOf,
  formSender,
  pageOf,
  placed,
  SCRIPT,
  type Typed,
  ticket,
} from './form-support.ts';
import { someone } from './lead-support.ts';
import { setLimits } from './workspace-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** The statements of the platform and the changes that fail, and how often each was asked. */
const fails = vi.hoisted(() => ({ limits: false, telling: false, reads: 0 }));
vi.mock('@erp/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/db')>();
  return {
    ...original,
    platformApi: (...args: Parameters<typeof original.platformApi>) => {
      const api = original.platformApi(...args);
      return {
        ...api,
        tenant_runtime: async (tenantId: string) => {
          // The app's own reading is kept by the gate; this is asked by the day alone below.
          fails.reads += 1;
          if (fails.limits) throw new Error('the platform does not answer');
          return api.tenant_runtime(tenantId);
        },
      };
    },
    commitChange: async (...args: Parameters<typeof original.commitChange>) => {
      if (fails.telling && args[1].action === 'site.form.day_over') throw new Error('no change');
      return original.commitChange(...args);
    },
  };
});

const clock = { ahead: 0 };
const now = () => Date.now() + clock.ahead;
let counts: FakeCounts;
let counting: 'up' | 'down' = 'up';
const door: DoorDeps = {
  env,
  now,
  count: async (key, rule) => {
    if (counting === 'down' && key.includes('form-day')) throw new Error('no table');
    return counts.count(key, rule);
  },
};
let app: ReturnType<typeof createSiteApp>;
const { post, press } = formSender(() => app, '10.9');

const tenants: string[] = [];
let at: Online;
beforeAll(registerSites);
beforeEach(async () => {
  forgetDays();
  clock.ahead = 0;
  counting = 'up';
  Object.assign(fails, { limits: false, telling: false, reads: 0 });
  counts = fakeCounts(now);
  app = createSiteApp({ routes: formRoutes({ door }) });
  at = await onlineSite(example('craftsman'));
  tenants.push(at.t.tenantId);
  await setFeatures(at.t.tenantId, { core: true, 'sites.core': true, 'sites.forms': true });
});
afterEach(() => void vi.restoreAllMocks());
afterAll(removeSiteNames);
afterAll(async () => {
  for (const tenantId of tenants) await purgeTenant(tenantId);
});

const PLACE = { pageKey: 'contact', sectionId: 'contact-form' };
const sending = (): Typed => ({
  ...placed({ versionId: at.versionId, ...PLACE }),
  ...someone(),
  q1: '2',
  q2: 'Uppsala',
  q3: '2027-03-15',
  message: 'The stairs creak.',
  _ticket: ticket(at, { versionId: at.versionId, ...PLACE }),
});
const script = (fields: Typed) => post(at, fields, { accept: SCRIPT });
/** What a script does: it solves the sum it is asked for and sends again. */
async function solving(): Promise<{ asked: boolean }> {
  const fields = sending();
  const first = await script(fields);
  if (first.status === 200) return { asked: false };
  const answer = (await first.json()) as { code: string; challenge: never };
  expect(answer.code).toBe('proof_needed');
  const second = await script({ ...fields, _proof: await proofOf(answer.challenge) });
  expect([second.status, await second.json()]).toEqual([200, { state: 'sent' }]);
  return { asked: true };
}
const suspects = async () => (await entriesOf(at)).map(({ suspect }) => suspect);
/** What was queued to tell of a day over its limit. */
const queued = async (): Promise<string[]> =>
  (
    await rowsOf<{ day: string }>(
      at.t,
      `select payload->>'over' as day from ${OUTBOX_SOURCE} o
        where tenant_id = $1::uuid and topic = 'job.sites.entries.tell' and payload ? 'over'`,
      [at.t.tenantId],
    )
  ).map(({ day }) => day);
const today = () => new Date(now()).toISOString().slice(0, 10);

describe('above the limit of the day', { timeout: 30_000 }, () => {
  it('a script solves and is stored, and the administrators are told once though nothing is suspect', async () => {
    await setLimits(at.t.tenantId, { 'sites.entries_day': 2 });
    const asked: boolean[] = [];
    for (let i = 0; i < 6; i += 1) asked.push((await solving()).asked);
    // The third is the first over it; from the next on each is asked.
    expect(asked).toEqual([false, false, false, true, true, true]);
    expect(await suspects()).toEqual(Array(6).fill(false));
    expect(await queued()).toEqual([today()]);
    // Once it is over nothing is counted any more.
    expect(counts.writes.filter((key) => key.includes('form-day'))).toHaveLength(3);
  });

  it('a person without script is asked once more and stored as suspect, never refused', async () => {
    await setLimits(at.t.tenantId, { 'sites.entries_day': 1 });
    for (let i = 0; i < 2; i += 1) expect((await post(at, sending())).status).toBe(303);
    const { _ticket, ...fields } = sending();
    const question = await pageOf(await post(at, fields, { accept: BROWSER }));
    clock.ahead = 3_000;
    expect((await press(at, question)).status).toBe(303);
    expect(await suspects()).toEqual([false, false, true]);
  });

  it('a limit of none is always over; the next day starts anew', async () => {
    await setLimits(at.t.tenantId, { 'sites.entries_day': 0 });
    expect(await solving()).toEqual({ asked: true });
    expect(await solving()).toEqual({ asked: true });
    expect(await queued()).toEqual([today()]);
    await setLimits(at.t.tenantId, { 'sites.entries_day': 1 });
    forgetDays();
    for (const wanted of [false, false, true]) expect((await solving()).asked).toBe(wanted);
    clock.ahead = 86_400_000;
    expect((await solving()).asked).toBe(false);
    expect((await queued()).length).toBe(2);
  });
});

describe('what is counted', { timeout: 30_000 }, () => {
  const dayCount = () => counts.writes.filter((key) => key.includes('form-day')).length;
  it('what was stored: not a refused sending, not a form with errors, not the same one again', async () => {
    const fields = sending();
    expect((await script({ ...fields, _more: 'x' })).status).toBe(403);
    expect((await script({ ...fields, name: '' })).status).toBe(422);
    expect(dayCount()).toBe(0);
    expect((await script(fields)).status).toBe(200);
    expect((await script(fields)).status).toBe(200);
    expect(dayCount()).toBe(1);
  });

  it('many at once read the limit once', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await solving();
    forgetDays();
    fails.reads = 0;
    const answers = await Promise.all(Array.from({ length: 20 }, () => script(sending())));
    expect(answers.map(({ status }) => status)).toEqual(Array(20).fill(200));
    expect(fails.reads).toBe(1);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('what fails changes nothing for the sender', { timeout: 30_000 }, () => {
  const logged = () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    return () => spy.mock.calls.map(([event, data]) => [event, (data as { step: string }).step]);
  };
  it('the limit, the counter or the telling; the next one over the limit tells', async () => {
    await setLimits(at.t.tenantId, { 'sites.entries_day': 1 });
    // The gate keeps what it read of the workspace, so only the day asks again.
    await solving();
    forgetDays();
    counts = fakeCounts(now);
    const log = logged();
    fails.limits = true;
    expect((await script(sending())).status).toBe(200);
    expect(log()).toEqual([
      ['sites.form.day', 'limits'],
      ['sites.form.day', 'count'],
    ]);
    fails.limits = false;
    counting = 'down';
    expect((await script(sending())).status).toBe(200);
    expect(log().at(-1)).toEqual(['sites.form.day', 'count']);
    counting = 'up';
    fails.telling = true;
    expect(await solving()).toEqual({ asked: false });
    expect(await solving()).toEqual({ asked: false });
    expect(log().at(-1)).toEqual(['sites.form.day', 'tell']);
    expect(await queued()).toEqual([]);
    fails.telling = false;
    expect(await solving()).toEqual({ asked: true });
    expect(await queued()).toEqual([today()]);
    expect(await entriesOf(at)).toHaveLength(6);
  });
});
