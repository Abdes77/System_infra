// Whether posting is switched off, as a sender asks it (TPO1S10, design part 58 section 10): how long
// an answer is used by the two clocks, that every failure counts as off, and that a read that hangs is
// one read. The clocks and timers are fake and the read is a stand-in; the last part asks the database.
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isPostingOff } from '../../src/posts/switches.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** What stands in the place of `platform_api.post_switch`; null: the real one. */
const seam = vi.hoisted(() => ({
  read: null as ((tenantId: string, network: string) => unknown) | null,
}));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) =>
      seam.read ? { post_switch: seam.read } : real.platformApi(...args),
  };
});

const T0 = Date.parse('2026-12-30T10:00:00.000Z');
const HOUR = 3_600_000;
/** Moves both clocks, and the timers with them. */
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** Moves the wall clock alone; the monotonic one stands. */
const setWall = (by: number) => vi.setSystemTime(Date.now() + by);

let begun = 0;
/** Every read from now on is answered so. */
const reads = (answer: () => unknown) => {
  seam.read = async () => {
    begun += 1;
    return answer();
  };
};
const away = () => {
  throw Object.assign(new Error('secret words'), { code: 'ECONNREFUSED' });
};
/** Reads that hang, in the order they began. */
let hanging: { answer(off: unknown): void; fail(error: Error): void }[] = [];
const hang = () => {
  seam.read = () => {
    begun += 1;
    return new Promise((answer, fail) => hanging.push({ answer, fail }));
  };
};
/** What a call says once it says something, without moving a clock. */
const told = (call: Promise<boolean>) => {
  const seen: { off?: boolean; error?: unknown } = {};
  call.then(
    (off) => {
      seen.off = off;
    },
    (error: unknown) => {
      seen.error = error;
    },
  );
  return seen;
};

let tenantId = '';
const off = () => isPostingOff(tenantId, 'linkedin');

describe('the answer and its age', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: T0 });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    begun = 0;
    hanging = [];
    tenantId = newId();
  });
  afterEach(() => {
    seam.read = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is used for less than ten seconds, then the database is asked: away means off', async () => {
    reads(() => false);
    expect(await off()).toBe(false);
    reads(away);
    await pass(9_900);
    expect(await off()).toBe(false);
    expect(begun).toBe(1);
    await pass(100);
    expect(await off()).toBe(true);
    // Nothing of the failure is kept: each call reads again, and the first answer counts at once.
    expect(await off()).toBe(true);
    expect(begun).toBe(3);
    reads(() => false);
    expect(await off()).toBe(false);
    expect(begun).toBe(4);
  });

  it('an "off" is used as long, and no longer', async () => {
    reads(() => true);
    expect(await off()).toBe(true);
    reads(() => false);
    await pass(9_999);
    expect(await off()).toBe(true);
    await pass(1);
    expect(await off()).toBe(false);
  });

  it('counts from the start of the read, not from its end', async () => {
    hang();
    const first = told(off());
    await pass(1_900);
    hanging[0]?.answer(false);
    await pass(0);
    expect(first).toEqual({ off: false });
    await pass(8_099);
    expect(await off()).toBe(false);
    expect(begun).toBe(1);
    reads(() => true);
    await pass(1);
    expect(await off()).toBe(true);
  });

  it.each([
    ['set back by an hour', 1_000, -HOUR],
    ['set ahead by an hour while the monotonic clock stood still', 0, HOUR],
  ])('the wall clock %s: read anew', async (_, after, by) => {
    reads(() => false);
    expect(await off()).toBe(false);
    reads(() => true);
    await pass(after);
    setWall(by);
    expect(await off()).toBe(true);
    expect(begun).toBe(2);
  });

  it('the wall clock set back by 8.9 s after 9 s lengthens nothing', async () => {
    reads(() => false);
    expect(await off()).toBe(false);
    reads(() => true);
    await pass(9_000);
    setWall(-8_900);
    await pass(999);
    expect(await off()).toBe(false);
    await pass(1);
    expect(await off()).toBe(true);
    expect(begun).toBe(2);
  });

  it.each([undefined, null, 0, '', 'f', 'false', {}])(
    'an answer that is no boolean (%j) is off and is not kept',
    async (strange) => {
      reads(() => strange);
      expect(await off()).toBe(true);
      reads(() => false);
      expect(await off()).toBe(false);
      expect(begun).toBe(2);
    },
  );

  it('a call that fails before it asks is off too', async () => {
    seam.read = () => away();
    expect(await off()).toBe(true);
  });

  it('answers each company and each network for itself', async () => {
    const other = newId();
    seam.read = async (tenant, network) => tenant === other || network === 'x';
    expect(await isPostingOff(tenantId, 'linkedin')).toBe(false);
    expect(await isPostingOff(tenantId, 'x')).toBe(true);
    expect(await isPostingOff(other, 'linkedin')).toBe(true);
    expect(await isPostingOff(tenantId, 'linkedin')).toBe(false);
  });
});

describe('a read that hangs', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: T0 });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    begun = 0;
    hanging = [];
    tenantId = newId();
    hang();
  });
  afterEach(() => {
    seam.read = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('100 calls are one read, each off after two seconds, and its late "on" is used by nobody', async () => {
    const calls = Array.from({ length: 100 }, () => told(off()));
    await pass(1_999);
    expect(calls.every((c) => c.off === undefined)).toBe(true);
    await pass(1);
    expect(calls.map((c) => c.off)).toEqual(Array(100).fill(true));
    expect(begun).toBe(1);
    // Who comes while it still runs does not wait for it, and starts no other.
    const later = told(off());
    await pass(0);
    expect(later).toEqual({ off: true });
    expect(begun).toBe(1);
    hanging[0]?.answer(false);
    await pass(0);
    const after = told(off());
    await pass(0);
    expect(after).toEqual({});
    expect(begun).toBe(2);
    hanging[1]?.answer(true);
    await pass(0);
    expect(after).toEqual({ off: true });
  });

  it('who comes during the read waits for no more than the rest of its two seconds', async () => {
    const first = told(off());
    await pass(1_500);
    const second = told(off());
    await pass(500);
    expect([first, second]).toEqual([{ off: true }, { off: true }]);
    expect(begun).toBe(1);
  });

  it('holds up a new read for ten seconds only, and its end does not disturb the new one', async () => {
    void off();
    await pass(9_999);
    expect(await off()).toBe(true);
    expect(begun).toBe(1);
    await pass(1);
    const second = told(off());
    expect(begun).toBe(2);
    // The old one ends now, whatever it says: nobody hears it, and the new one goes on alone.
    hanging[0]?.answer(false);
    await pass(0);
    const third = told(off());
    await pass(0);
    expect([second, third]).toEqual([{}, {}]);
    expect(begun).toBe(2);
    hanging[1]?.answer(false);
    await pass(0);
    expect([second, third]).toEqual([{ off: false }, { off: false }]);
    expect(await off()).toBe(false);
    expect(begun).toBe(2);
  });

  it('an error after the two seconds rejects nothing', async () => {
    const first = told(off());
    await pass(3_000);
    hanging[0]?.fail(new Error('gone'));
    await pass(0);
    expect(first).toEqual({ off: true });
  });

  it('a process frozen during the read does not use its answer', async () => {
    const first = told(off());
    setWall(HOUR);
    hanging[0]?.answer(false);
    await pass(0);
    expect(first).toEqual({ off: true });
    void off();
    expect(begun).toBe(2);
  });
});

describe('with the database', () => {
  const sql = (text: string, params: unknown[]) =>
    withConn('migrator', 'platform', (c) => c.query(text, params));

  it('a company staff switched off is off on every network, and its neighbour is not', async () => {
    const [mine, other] = [await createTestTenant(), await createTestTenant()];
    try {
      await sql(
        `insert into platform.post_switches (scope, tenant_id, off, reason, set_by)
         values ('tenant:' || $1::text, $1::uuid, true, 'off for a test', $2::uuid)`,
        [mine.tenantId, newId()],
      );
      expect(await isPostingOff(mine.tenantId, 'facebook')).toBe(true);
      expect(await isPostingOff(mine.tenantId, 'x')).toBe(true);
      expect(await isPostingOff(other.tenantId, 'facebook')).toBe(false);
    } finally {
      await sql('delete from platform.post_switches where tenant_id = $1::uuid', [mine.tenantId]);
    }
  });
});
