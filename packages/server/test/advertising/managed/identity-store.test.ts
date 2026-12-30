// The columns of a request's Page (TADM contract section 6, points 10 and 18) on a real row: nothing
// of one Page is left when another takes its place, late answers write nothing, and a stranger is
// asked once. `look` below is what the job does with an answer.
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  type Access,
  type AccessStep,
  wasGranted,
} from '../../../src/advertising/managed/identity-rules.ts';
import {
  clearIdentity,
  noteAccess,
  noteLookAsked,
  setIdentity,
  takeAccess,
} from '../../../src/advertising/managed/identity-store.ts';
import {
  beginAgain,
  lockRequest,
  type MoveInput,
  moveRequest,
  type RequestRow,
  readRequest,
  write,
} from '../../../src/advertising/managed/request.ts';
import {
  inTx,
  later,
  type ManagedTenant,
  managedTenant,
  NOW,
  purgeManagedTenants,
  type RawRequest,
} from './support.ts';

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

afterAll(purgeManagedTenants);

const PAGE = '610000000000001';
const OTHER = '610000000000003';
const BEFORE = later(-120);
const DAY = 24 * 60;

/** Everything a row can hold about a Page. */
const FULL: RawRequest = {
  identity_id: PAGE,
  identity_state: 'granted',
  identity_proof: 'staff',
  identity_wanted: { id: '610000000000009', name: 'Another', proof: 'staff', at: BEFORE },
  identity_asked_at: BEFORE,
  identity_none_at: BEFORE,
  identity_proved_from: BEFORE,
  identity_signed_from: BEFORE,
  identity_signed_at: BEFORE,
  identity_staff_at: BEFORE,
  identity_missing_at: BEFORE,
  identity_changed_at: BEFORE,
  identity_signed_by: newId(),
  identity_lease_until: BEFORE,
  identity_looked_at: BEFORE,
  look_asked_at: BEFORE,
};
const KEPT = Symbol('kept');
/** What each of them is afterwards; a column about the Page without an entry fails. */
const CLEARED: Record<string, unknown> = {
  identity_id: null,
  identity_state: 'none',
  identity_proof: null,
  identity_wanted: KEPT,
  identity_asked_at: null,
  identity_none_at: null,
  identity_proved_from: null,
  identity_signed_from: null,
  identity_signed_at: null,
  identity_staff_at: null,
  identity_missing_at: null,
  identity_changed_at: NOW,
  identity_signed_by: null,
  identity_lease_until: null,
  identity_looked_at: null,
  look_asked_at: KEPT,
};

async function withRequest(row: RawRequest): Promise<ManagedTenant> {
  const t = await managedTenant();
  await t.put('meta', row);
  return t;
}
const set = (
  t: ManagedTenant,
  identityId: string,
  now = NOW,
  proof: 'signed_in' | 'staff' = 'staff',
) => inTx(t.db, (tx) => setIdentity(tx, { platform: 'meta', identityId, proof, now }));
const clear = (t: ManagedTenant, now = NOW) =>
  inTx(t.db, (tx) => clearIdentity(tx, { platform: 'meta', now }));
type Note = Parameters<typeof noteAccess>[1];
const note = (t: ManagedTenant, access: Access, at: string, over: Partial<Note> = {}) =>
  inTx(t.db, (tx) =>
    noteAccess(tx, {
      platform: 'meta',
      identityId: PAGE,
      access,
      askedByUs: false,
      askedAt: at,
      now: at,
      ...over,
    }),
  );
const rowOf = async (t: ManagedTenant): Promise<RequestRow> => {
  const row = await readRequest(t.db, 'meta');
  if (row === null) throw new Error('no request');
  return row;
};
/** A proof later than the last change, as `proofOf` asks for one; its age is not looked at here. */
const proved = (row: RequestRow): boolean =>
  [row.identitySignedAt, row.identityStaffAt].some(
    (at) => at !== null && (row.identityChangedAt === null || at > row.identityChangedAt),
  );
const staffSay = (t: ManagedTenant, at: string) =>
  inTx(t.db, (tx) => write(tx, 'meta', { identityStaffAt: at }));

/** One answer as the job takes it. */
async function look(t: ManagedTenant, access: Access, now: string): Promise<AccessStep> {
  const identityId = (await rowOf(t)).identityId ?? '';
  const answer = { platform: 'meta', identityId, access, askedAt: now, now, proved } as const;
  const step = await inTx(t.db, (tx) => takeAccess(tx, answer));
  if (step === null) throw new Error('the answer was dropped');
  return step;
}
/** The same, and what `ask_once` asks for: our request goes out and is noted. */
async function job(t: ManagedTenant, access: Access, now: string): Promise<AccessStep> {
  const step = await look(t, access, now);
  if (step === 'ask_once') {
    const identityId = (await rowOf(t)).identityId ?? '';
    await note(t, 'pending', now, { identityId, askedByUs: true });
  }
  return step;
}

describe('a Page set, replaced or cleared', () => {
  const NEW_PAGE = { ...CLEARED, identity_id: OTHER, identity_proof: 'signed_in' };

  it.each([
    ['replaced', NEW_PAGE, (t: ManagedTenant) => set(t, OTHER, NOW, 'signed_in')],
    ['cleared', CLEARED, (t: ManagedTenant) => clear(t)],
  ] as const)('%s: every column of the Page, and no other', async (_, want, change) => {
    const t = await withRequest(FULL);
    const old = (await t.raw('meta')) ?? {};
    const about = Object.keys(old).filter((c) => /identity|look_asked/.test(c));
    expect(about.sort(), 'every column has its entry').toEqual(Object.keys(want).sort());
    for (const column of about) {
      expect([null, 'none'].includes(old[column] as never), `${column} is filled`).toBe(false);
    }
    const answer = await change(t);
    const now = (await t.raw('meta')) ?? {};
    for (const column of Object.keys(old)) {
      const value = Object.hasOwn(want, column) ? want[column as keyof typeof want] : KEPT;
      if (column === 'updated_at') continue;
      expect(now[column], column).toEqual(value === KEPT ? old[column] : value);
    }
    expect(answer).toEqual(await rowOf(t));
  });

  it('set where there was none', async () => {
    const t = await withRequest({});
    expect(await set(t, PAGE)).toMatchObject({
      identityId: PAGE,
      identityState: 'none',
      identityProof: 'staff',
      identityChangedAt: NOW,
    });
  });

  it('named once more is no change: nothing is forgotten, and the better proof is noted', async () => {
    const t = await withRequest(FULL);
    const old = await rowOf(t);
    expect(await set(t, PAGE)).toEqual(old);
    const better = await set(t, PAGE, NOW, 'signed_in');
    expect(better).toEqual({
      ...old,
      identityProof: 'signed_in',
      updatedAt: better.updatedAt,
    });
    expect((await set(t, PAGE, NOW, 'staff')).identityProof).toBe('signed_in');
  });

  it('cleared and named again, as after its route had gone, is a new hold', async () => {
    const t = await withRequest(FULL);
    await inTx(t.db, async (tx) => {
      await clearIdentity(tx, { platform: 'meta', now: NOW });
      await setIdentity(tx, { platform: 'meta', identityId: PAGE, proof: 'staff', now: NOW });
    });
    expect(await t.raw('meta')).toMatchObject({
      identity_id: PAGE,
      identity_state: 'none',
      identity_staff_at: null,
      identity_proved_from: null,
    });
    expect(await look(t, 'granted', later(1))).toBe('page_check');
  });

  it('cleared twice went once', async () => {
    const t = await withRequest(FULL);
    await clear(t);
    expect((await clear(t, later(9))).identityChangedAt).toBe(NOW);
  });

  it('refuses a request that is not there', async () => {
    const t = await managedTenant();
    await expect(set(t, PAGE)).rejects.toThrow('no request');
    await expect(clear(t)).rejects.toThrow('no request');
    expect(await note(t, 'granted', NOW)).toBe(false);
    const press = inTx(t.db, (tx) => noteLookAsked(tx, { platform: 'meta', now: NOW }));
    await expect(press).rejects.toThrow('no request');
    expect(await t.raw('meta')).toBeUndefined();
  });
});

describe('an answer about our access', () => {
  it('writes nothing when the Page was replaced while it was read', async () => {
    for (const askedByUs of [false, true]) {
      const t = await withRequest(FULL);
      await set(t, OTHER, later(1));
      const old = await t.raw('meta');
      for (const access of ['none', 'pending', 'granted', 'unreadable'] as const) {
        const slow = { askedAt: NOW, now: later(2), askedByUs };
        expect(await note(t, access, NOW, slow)).toBe(false);
      }
      expect(await t.raw('meta')).toEqual(old);
      await clear(t, later(3));
      expect(await note(t, 'granted', later(4), { askedByUs })).toBe(false);
    }
  });

  it('writes nothing when the Page went and came back, or was read anew, while it was read', async () => {
    const t = await withRequest(FULL);
    await set(t, OTHER, later(1));
    await set(t, PAGE, later(2));
    const old = await t.raw('meta');
    const slow = (askedByUs: boolean) => note(t, 'granted', NOW, { now: later(9), askedByUs });
    for (const askedByUs of [false, true]) expect(await slow(askedByUs)).toBe(false);
    expect(await t.raw('meta')).toEqual(old);
    expect(await note(t, 'none', later(5))).toBe(true);
    expect(await slow(true)).toBe(false);
    expect(await note(t, 'granted', later(4), { now: later(6) })).toBe(false);
    expect(await rowOf(t)).toMatchObject({ identityLookedAt: later(5), identityState: 'asked' });
  });

  it('that cannot be read writes nothing, and does not begin the two reads anew', async () => {
    const t = await withRequest({ identity_id: PAGE, identity_state: 'granted' });
    expect(await look(t, 'none', NOW)).toBe('nothing');
    const old = await t.raw('meta');
    expect(await look(t, 'unreadable', later(30))).toBe('nothing');
    expect(await t.raw('meta')).toEqual(old);
    expect(await look(t, 'none', later(60))).toBe('withdrawn');
  });

  it('sets when it was read, and the first none until another answer', async () => {
    const t = await withRequest({ identity_id: PAGE });
    for (const [access, at, noneAt] of [
      ['none', 0, NOW],
      ['none', 5, NOW],
      ['pending', 10, null],
      ['none', 15, later(15)],
      ['granted', 20, null],
      ['none', 25, later(25)],
    ] as const) {
      await note(t, access, later(at));
      expect(await rowOf(t)).toMatchObject({ identityLookedAt: later(at), identityNoneAt: noneAt });
    }
  });

  it('none, granted, none 50 minutes later is not two reads', async () => {
    const t = await withRequest({ identity_id: PAGE, identity_state: 'granted' });
    expect(await look(t, 'none', NOW)).toBe('nothing');
    await look(t, 'granted', later(20));
    expect(await look(t, 'none', later(70))).toBe('nothing');
    expect(await look(t, 'none', later(129))).toBe('nothing');
    expect((await rowOf(t)).identityState).toBe('granted');
    expect(await look(t, 'none', later(130))).toBe('withdrawn');
    expect(await rowOf(t)).toMatchObject({ identityState: 'none', identityChangedAt: later(130) });
  });
});

describe('access that was withdrawn', () => {
  /** In use by the word of staff until two reads said none. */
  const withdrawn = async (row: RawRequest = {}): Promise<ManagedTenant> => {
    const t = await withRequest({
      identity_id: PAGE,
      identity_proof: 'staff',
      identity_state: 'granted',
      identity_changed_at: BEFORE,
      identity_staff_at: later(-110),
      ...row,
    });
    expect(await look(t, 'none', NOW)).toBe('nothing');
    expect(await look(t, 'none', later(60))).toBe('withdrawn');
    return t;
  };

  it('granted again is not proved again', async () => {
    for (const asked of [{}, { identity_asked_at: BEFORE }]) {
      const t = await withdrawn(asked);
      // Proved once more while it is closed, and then sold: the new owner gives us access.
      await staffSay(t, later(70));
      for (const day of [1, 2, 9]) expect(await look(t, 'granted', later(day * DAY))).toBe('prove');
      await staffSay(t, later(10 * DAY));
      expect(await look(t, 'granted', later(11 * DAY))).toBe('use');
    }
  });

  it('nor when the clock went back since the proof', async () => {
    const t = await withRequest({
      identity_id: PAGE,
      identity_state: 'granted',
      identity_staff_at: later(500),
    });
    for (const [access, minutes] of [
      ['none', 0],
      ['none', 60],
    ] as const) {
      await look(t, access, later(minutes));
    }
    expect((await rowOf(t)).identityChangedAt).toBe(later(500));
    expect(await look(t, 'granted', later(600))).toBe('prove');
  });

  it('nor when we asked again and the new owner agreed', async () => {
    const t = await withdrawn();
    for (const lost of ['unreadable', 'pending'] as const) {
      expect(await note(t, lost, later(90), { askedByUs: true })).toBe(true);
      expect(wasGranted(await rowOf(t))).toBe(true);
    }
    expect(await look(t, 'pending', later(120))).toBe('wait');
    expect(await look(t, 'granted', later(180))).toBe('prove');
    expect(await look(t, 'granted', later(DAY))).toBe('prove');
  });

  it('nor when it only became a request that waits', async () => {
    const t = await withRequest({
      ...FULL,
      identity_none_at: null,
      identity_missing_at: null,
      identity_staff_at: later(-110),
    });
    expect(await look(t, 'granted', NOW)).toBe('use');
    expect(await look(t, 'pending', later(10))).toBe('wait');
    expect(await rowOf(t)).toMatchObject({ identityState: 'none', identityChangedAt: later(10) });
    expect(await look(t, 'granted', later(20))).toBe('prove');
  });

  it('is lost after 30 days, and named once more it is still withdrawn', async () => {
    const t = await withdrawn();
    await set(t, PAGE, later(100), 'signed_in');
    expect(await look(t, 'none', later(30 * DAY - 1))).toBe('withdrawn');
    expect((await rowOf(t)).identityChangedAt).toBe(later(60));
    expect(await look(t, 'none', later(30 * DAY))).toBe('lost');
  });
});

describe('a Page that never was ours', () => {
  it('is no withdrawn one when something else changed', async () => {
    const t = await withRequest({});
    await set(t, PAGE);
    expect(await look(t, 'none', later(1))).toBe('ask_once');
    // The request could not go out (unpaid, or TikTok, where nobody can be asked), and another tenant
    // names the same Page two hours later.
    await inTx(t.db, (tx) => write(tx, 'meta', { identityChangedAt: later(120) }));
    for (const minutes of [121, 200, 31 * DAY]) {
      expect(await look(t, 'none', later(minutes))).toBe('ask_once');
    }
    expect((await rowOf(t)).identityChangedAt).toBe(later(120));
  });

  it('is not used because its owner agreed to our request: that proves nobody', async () => {
    const t = await withRequest({});
    await set(t, PAGE);
    expect(await job(t, 'none', later(1))).toBe('ask_once');
    for (const minutes of [60, 120]) expect(await look(t, 'granted', later(minutes))).toBe('prove');
    await staffSay(t, later(130));
    expect(await look(t, 'granted', later(180))).toBe('use');
  });

  it('withdrawn, another one named and this one again: the new owner agrees, and it is not used', async () => {
    const t = await withRequest(FULL);
    await look(t, 'none', NOW);
    await look(t, 'none', later(60));
    await set(t, OTHER, later(70));
    await set(t, PAGE, later(80));
    expect(await job(t, 'none', later(90))).toBe('ask_once');
    expect(await look(t, 'granted', later(100))).toBe('prove');
  });
});

describe('a Page that was open to us before we asked', () => {
  it('is not used because somebody pressed for a request of ours meanwhile', async () => {
    const t = await withRequest({});
    await set(t, PAGE);
    expect(await look(t, 'pending', later(1))).toBe('page_check');
    await note(t, 'pending', later(5), { askedByUs: true });
    expect(await look(t, 'granted', later(60))).toBe('prove');
  });

  it('an allow from before another tenant named the Page ends no question', async () => {
    const t = await withRequest({});
    await set(t, PAGE);
    await staffSay(t, later(5));
    await inTx(t.db, (tx) => write(tx, 'meta', { identityChangedAt: later(10) }));
    expect(await look(t, 'granted', later(20))).toBe('page_check');
    await staffSay(t, later(30));
    expect(await look(t, 'granted', later(40))).toBe('use');
  });

  it('an allow ends the question', async () => {
    const t = await withRequest({});
    await set(t, PAGE);
    expect(await look(t, 'pending', later(1))).toBe('page_check');
    for (const minutes of [60, 120, 180]) {
      expect(await look(t, 'granted', later(minutes))).toBe('page_check');
      expect((await rowOf(t)).identityState).not.toBe('granted');
    }
    await staffSay(t, later(200));
    for (const minutes of [240, 300]) expect(await look(t, 'granted', later(minutes))).toBe('use');
    expect(await rowOf(t)).toMatchObject({ identityState: 'granted', identityAskedAt: null });
  });

  it('is not used on a proof from before a change', async () => {
    const t = await withRequest({});
    await set(t, PAGE);
    await staffSay(t, later(5));
    await inTx(t.db, (tx) => write(tx, 'meta', { identityChangedAt: later(10) }));
    await note(t, 'granted', later(20));
    expect((await rowOf(t)).identityState).toBe('asked');
  });

  it('the access of a customer who went, entered for the next one', async () => {
    const gone = await withRequest(FULL);
    await clear(gone);
    const left = await gone.raw('meta');
    const next = await withRequest({});
    await set(next, PAGE, later(60));
    expect(await look(next, 'granted', later(61))).toBe('page_check');
    expect(await rowOf(next)).toMatchObject({
      identityState: 'asked',
      identityAskedAt: null,
      identityStaffAt: null,
      identityProvedFrom: null,
    });
    expect(await gone.raw('meta')).toEqual(left);
  });
});

describe('asking a stranger', () => {
  const move = (from: MoveInput['from'], to: MoveInput['to'], now: string): MoveInput => ({
    platform: 'meta',
    from,
    attempt: 0,
    to,
    set: {},
    ...(to === 'leaving' ? { closedBy: 'job' as const } : {}),
    now,
  });

  it('is done once in a round, also after ten starts and stops', async () => {
    const t = await withRequest({
      state: 'open',
      external_id: '100000000000111',
      made_how: 'api',
      made_at: BEFORE,
      opened_at: BEFORE,
    });
    await set(t, PAGE);
    const steps: AccessStep[] = [];
    for (let day = 0; day < 10; day++) {
      const at = (minute: number) => later(day * DAY + minute);
      steps.push(await job(t, 'none', at(1)), await job(t, 'pending', at(2)));
      await inTx(t.db, (tx) => moveRequest(tx, move('open', 'leaving', at(3))));
      await set(t, PAGE, at(4));
      steps.push(await job(t, 'none', at(5)));
      await inTx(t.db, (tx) => moveRequest(tx, move('leaving', 'open', at(6))));
    }
    expect(steps.filter((step) => step === 'ask_once')).toHaveLength(1);
    expect(new Set(steps.slice(1))).toEqual(new Set(['wait']));
    expect((await rowOf(t)).identityAskedAt).toBe(later(1));
  });

  it('counts when no answer came back, and when the row changed meanwhile', async () => {
    const t = await withRequest({});
    await set(t, PAGE);
    expect(await note(t, 'unreadable', later(1), { askedByUs: true })).toBe(true);
    expect(await rowOf(t)).toMatchObject({
      identityAskedAt: later(1),
      identityState: 'asked',
      identityLookedAt: null,
    });
    expect(await look(t, 'none', later(2))).toBe('wait');
    // Staff press: the later request counts, never an earlier one that is noted late.
    await note(t, 'pending', later(9), { askedByUs: true });
    expect(await note(t, 'granted', later(8), { askedByUs: true, now: later(10) })).toBe(true);
    expect(await rowOf(t)).toMatchObject({ identityAskedAt: later(9), identityState: 'asked' });
    // Another tenant names the same Page while our request is on its way: only the answer is void.
    await inTx(t.db, (tx) => write(tx, 'meta', { identityChangedAt: later(20) }));
    expect(await note(t, 'granted', later(15), { askedByUs: true, now: later(21) })).toBe(true);
    expect(await rowOf(t)).toMatchObject({
      identityAskedAt: later(15),
      identityState: 'asked',
      identityLookedAt: later(9),
    });
  });

  it('is done at most once for each change of Page: A, B and A again asks A twice', async () => {
    const t = await withRequest({});
    const asked: string[] = [];
    let minute = 0;
    for (const page of [PAGE, PAGE, OTHER, OTHER, PAGE, PAGE]) {
      await set(t, page, later(++minute));
      for (let run = 0; run < 3; run++) {
        if ((await job(t, 'none', later(++minute))) === 'ask_once') asked.push(page);
      }
    }
    expect(asked).toEqual([PAGE, OTHER, PAGE]);
  });
});

describe('a fresh look the customer asks for', () => {
  it('is kept through another Page, none, and a new round', async () => {
    const t = await withRequest({ ...FULL, state: 'left' });
    await inTx(t.db, (tx) => noteLookAsked(tx, { platform: 'meta', now: later(7) }));
    const asked = async () => (await rowOf(t)).lookAskedAt;
    await set(t, OTHER, later(8));
    expect(await asked()).toBe(later(7));
    await clear(t, later(9));
    expect(await asked()).toBe(later(7));
    const again = { platform: 'meta', round: 1, marker: 'bbbbbbbb3333', now: later(10) } as const;
    await inTx(t.db, (tx) => beginAgain(tx, again));
    expect(await asked()).toBe(later(7));
  });
});

describe('whose row it is', () => {
  it('tenant B sets, clears and notes nothing of A', async () => {
    const a = await withRequest(FULL);
    const old = await a.raw('meta');
    const b = await withRequest({ identity_id: PAGE });
    const none = await managedTenant();
    for (const t of [b, none]) {
      const quiet = (work: Promise<unknown>) => work.catch(() => null);
      await quiet(note(t, 'none', later(1), { askedByUs: true }));
      await quiet(note(t, 'granted', later(2)));
      await quiet(set(t, OTHER, later(3)));
      await quiet(set(t, PAGE, later(4)));
      await quiet(clear(t, later(5)));
      await quiet(inTx(t.db, (tx) => noteLookAsked(tx, { platform: 'meta', now: later(6) })));
    }
    expect(await a.raw('meta')).toEqual(old);
    expect((await b.raw('meta'))?.identity_changed_at).toBe(later(5));
    expect(await none.raw('meta')).toBeUndefined();
  });

  it('works in the transaction of the caller, and goes with it', async () => {
    const t = await withRequest(FULL);
    const old = await t.raw('meta');
    const work = inTx(t.db, async (tx) => {
      await setIdentity(tx, { platform: 'meta', identityId: OTHER, proof: 'staff', now: NOW });
      expect((await lockRequest(tx, 'meta'))?.identityId).toBe(OTHER);
      throw new Error('the caller fails');
    });
    await expect(work).rejects.toThrow('the caller fails');
    expect(await t.raw('meta')).toEqual(old);
  });

  it('no instant of one Page stands beside another, in any order of the calls', async () => {
    // A fixed sequence of numbers, so that a failure can be repeated.
    let seed = 41;
    const next = (n: number) => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % n;
    };
    const t = await withRequest({});
    let page: string | null = null;
    let since = NOW;
    let round = 1;
    for (let minute = 1; minute <= 120; minute++) {
      const now = later(minute * 25);
      const named = [PAGE, OTHER][next(2)] as string;
      const access = (['none', 'pending', 'granted', 'unreadable'] as const)[next(4)] as Access;
      const kind = next(12);
      if (kind === 0) {
        await clear(t, now);
        page = null;
      } else if (kind === 1) {
        await set(t, named, now);
        if (named !== page) since = now;
        page = named;
      } else if (kind === 2) {
        await inTx(t.db, (tx) => write(tx, 'meta', { state: 'left', reason: null }));
        const marker = round % 2 === 0 ? 'aaaaaaaa2222' : 'bbbbbbbb3333';
        await inTx(t.db, (tx) => beginAgain(tx, { platform: 'meta', round, marker, now }));
        round++;
        page = null;
      } else if (kind === 3 && page !== null) {
        await staffSay(t, now);
      } else {
        const askedAt = next(3) === 0 ? later((minute - next(9)) * 25) : now;
        const input = { identityId: named, askedAt, now, askedByUs: next(3) === 0 };
        const wrote = await note(t, access, now, input);
        if (named !== page) expect(wrote).toBe(false);
      }
      const row = await rowOf(t);
      expect(row.identityId).toBe(page);
      for (const [key, value] of Object.entries(row)) {
        if (!/^identity.*(At|From)$/.test(key) || value === null) continue;
        if (page !== null) expect(value >= since, `${key} after ${minute} calls`).toBe(true);
        else expect(key).toBe('identityChangedAt');
      }
    }
  });
});
