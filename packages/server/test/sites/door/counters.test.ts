// The door's counters (`sites/door/counters.ts`; TWS18S01 points 7 and 8, TWS18S10), through
// `openDoor`: trust, the two lanes, what the numbers of a rule mean, what a flood writes, and what a
// counter key says about its sender. The table itself is table.test.ts's.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_REMEMBERED, rememberedCounters } from '../../../src/sites/door/counters.ts';
import {
  type DoorDeps,
  type DoorRule,
  openDoor,
  type SiteRef,
} from '../../../src/sites/door/index.ts';
import {
  challenged,
  confirmed,
  env,
  KEY,
  listed,
  lists,
  NOON,
  newPlace,
  newRule,
  newSite,
  newStand,
  proofOf,
  sending,
  ticketOf,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.useRealTimers();
  await closeConnections();
  vi.resetModules();
});

/** The door with the memory of another process: a second copy of its modules. */
async function otherProcess(): Promise<{ openDoor: typeof openDoor }> {
  vi.resetModules();
  return import('../../../src/sites/door/index.ts');
}

type Stand = ReturnType<typeof newStand>;
type Lane = 'script' | 'plain';

/** Opens the door with a ready ticket of the lane's kind; one word for the result. */
async function send(s: Stand, site: SiteRef, rule: DoorRule, lane: Lane, ip?: string | null) {
  let ticket = ticketOf(site, rule, s.deps);
  if (lane === 'plain') {
    const early = { ...s.deps, now: () => s.clock.at - 5_000 };
    ticket = confirmed(await openDoor(sending(site, { place: newPlace() }), site, rule, early));
  }
  const over = ip === undefined ? { ticket } : { ticket, ip };
  const result = await openDoor(sending(site, over), site, rule, s.deps);
  if (result.ok) return result.suspect ? 'suspect' : 'trusted';
  return `${result.status} ${result.code}`;
}
/** The results of `n` sendings, counted. */
async function sendMany(n: number, one: (i: number) => Promise<string>) {
  const seen: Record<string, number> = {};
  for (let i = 0; i < n; i += 1) {
    const result = await one(i);
    seen[result] = (seen[result] ?? 0) + 1;
  }
  return seen;
}
/** The counters written since `from`, without the rule and the hash. */
const countersOf = (s: Stand, from = 0) =>
  s.counts.writes.slice(from).map((key) => key.split(':')[2]);
const PLAIN = ['plain-here', 'plain-everywhere', 'passed-site'];

describe('trust and lanes', () => {
  it('trusts an address addressTrust times, then asks script for a proof and marks plain', async () => {
    const [s, site, rule] = [newStand(), newSite(), newRule()];
    expect(await sendMany(5, () => send(s, site, rule, 'script'))).toEqual({
      trusted: 3,
      '429 proof_needed': 2,
    });
    expect(await sendMany(12, () => send(s, site, rule, 'plain'))).toEqual({
      suspect: 10,
      '429 too_many': 2,
    });
    // Another address is not touched, and a new window starts afresh.
    expect(await send(s, site, rule, 'script', '203.0.113.8')).toBe('trusted');
    s.clock.at += rule.perAddress.window * 1000 + 1;
    expect(await send(s, site, rule, 'plain')).toBe('trusted');
  });

  it('lets at most perAddress.max through a lane, the trusted ones included', async () => {
    const [s, site] = [newStand(), newSite()];
    const rule = newRule({ addressTrust: 4, perAddress: { window: 600, max: 6 } });
    expect(await sendMany(20, () => send(s, site, rule, 'plain'))).toEqual({
      trusted: 4,
      suspect: 2,
      '429 too_many': 14,
    });
    // The other lane is its own: its trust is gone, its room is not.
    expect(await send(s, site, rule, 'script')).toBe('429 proof_needed');
    const all = newRule({ addressTrust: 6, perAddress: { window: 600, max: 6 } });
    expect(await sendMany(20, () => send(s, site, all, 'script'))).toEqual({
      trusted: 6,
      '429 proof_needed': 14,
    });
  });

  it('proofAfter 0 trusts nobody, in either lane, nor does addressTrust 0', async () => {
    for (const none of [{ proofAfter: 0 }, { addressTrust: 0 }]) {
      const [s, site, rule] = [newStand(), newSite(), newRule(none)];
      expect(await send(s, site, rule, 'script')).toBe('429 proof_needed');
      expect(s.counts.writes).toHaveLength(0);
      expect(await send(s, site, rule, 'plain')).toBe('suspect');
      expect(countersOf(s)).toEqual(PLAIN);
    }
  });

  it('counts an address over all sites at five times the numbers', async () => {
    const [s, rule] = [newStand(), newRule({ perAddress: { window: 600, max: 4 } })];
    // 3 trusted and 1 suspect a site: the fifth site ends both.
    const sites = Array.from({ length: 6 }, () => newSite());
    const seen = await sendMany(24, (i) =>
      send(s, sites[Math.floor(i / 4)] as SiteRef, rule, 'plain'),
    );
    expect(seen).toEqual({ trusted: 15, suspect: 5, '429 too_many': 4 });
    expect(await send(s, newSite(), rule, 'script')).toBe('429 proof_needed');
    expect(await send(s, newSite(), rule, 'script', '203.0.113.8')).toBe('trusted');
  });

  it('a site over its proofAfter loses trust and refuses nobody without script', async () => {
    const [s, site] = [newStand(), newSite()];
    const rule = newRule({ proofAfter: 5 });
    const address = (i: number) => `198.51.100.${i}`;
    expect(await sendMany(5, (i) => send(s, site, rule, 'script', address(i)))).toEqual({
      trusted: 5,
    });
    expect(await sendMany(50, (i) => send(s, site, rule, 'plain', address(100 + i)))).toEqual({
      suspect: 50,
    });
    // The loss is known after the first: no address of the others is counted for trust.
    const before = s.counts.writes.length;
    expect(await send(s, site, rule, 'plain', address(200))).toBe('suspect');
    expect(countersOf(s, before)).toEqual(PLAIN);
    // Another site of the same tenant, and another tenant's site with the same id, are their own.
    expect(await send(s, { ...site, siteId: newId() }, rule, 'script', address(201))).toBe(
      'trusted',
    );
    expect(await send(s, { ...site, tenantId: newId() }, rule, 'script', address(202))).toBe(
      'trusted',
    );
  });

  it('senders without an address share one counter; an IPv6 network counts as one', async () => {
    const [s, site, rule] = [newStand(), newSite(), newRule({ addressTrust: 1 })];
    expect(await send(s, site, rule, 'script', null)).toBe('trusted');
    expect(await send(s, site, rule, 'script', null)).toBe('429 proof_needed');
    expect(await send(s, site, rule, 'script', '2001:db8:1:2::1')).toBe('trusted');
    expect(await send(s, site, rule, 'script', '2001:db8:1:2:ffff::9')).toBe('429 proof_needed');
    expect(await send(s, site, rule, 'script', '2001:db8:1:3::1')).toBe('trusted');
  });

  // The third and the fourth group of the address of the nth sending, two from each network. Each kind
  // is a case of its own: 512 sendings of one take a second, and together they reached the 5 s of one
  // case on a busy machine (TAS1-V1).
  const hex = (n: number) => n.toString(16);
  it.each([
    ['one IPv6 /56', (i: number) => hex(0xaa00 + (i >> 1)), 10],
    ['one IPv6 /48', (i: number) => hex((i >> 1) * 0x100), 50],
  ] as const)(
    'the networks of %s do not take the trust of a site (TWS18-F2)',
    async (_name, group, trusted) => {
      const [s, site] = [newStand(), newSite()];
      const rule = newRule({ addressTrust: 2, proofAfter: 400 });
      const from = (i: number) => `2001:db8:77:${group(i)}::1`;
      const seen = await sendMany(512, (i) => send(s, site, rule, 'script', from(i)));
      expect(seen).toEqual({ trusted, '429 proof_needed': 512 - trusted });
      // Once it is known nothing is counted, and the site's trust was only asked for the trusted.
      const ofSite = s.counts.writes.filter((key) => key.includes(':trust-site:'));
      expect(ofSite).toHaveLength(trusted);
      const before = s.counts.writes.length;
      expect(await send(s, site, rule, 'script', from(511))).toBe('429 proof_needed');
      expect(s.counts.writes).toHaveLength(before);
      // Trust only: a neighbour without script is let through, and others are still trusted.
      expect(await send(s, site, rule, 'plain', from(300))).toBe('suspect');
      for (const ip of ['198.51.100.9', '2001:db8:78::1']) {
        expect(await send(s, site, rule, 'plain', ip)).toBe('trusted');
      }
      s.clock.at += 600_001;
      expect(await send(s, site, rule, 'script', from(511))).toBe('trusted');
    },
  );

  it('the networks of a /48 lose trust at the site it was used up at, nowhere else', async () => {
    const [s, site, rule] = [newStand(), newSite(), newRule({ addressTrust: 1 })];
    const from = (i: number) => `2001:db8:77:${(i * 0x100).toString(16)}::1`;
    expect(await sendMany(30, (i) => send(s, site, rule, 'script', from(i)))).toEqual({
      trusted: 25,
      '429 proof_needed': 5,
    });
    expect(await send(s, newSite(), rule, 'script', from(40))).toBe('trusted');
  });

  it('an address written with its port is one sender, whatever the port (TWS18-F7)', async () => {
    const [s, site, rule] = [newStand(), newSite(), newRule({ addressTrust: 1 })];
    for (const same of [
      ['203.0.113.7:50123', '203.0.113.7:50124', '203.0.113.7', '[::ffff:203.0.113.7]:9'],
      ['[2001:db8:1:2::1]:50123', '[2001:db8:1:2::9]:50124', '2001:db8:1:2::1'],
      // Without brackets the last group is no port.
      ['2001:db8:9:2::443', '2001:db8:9:2::80'],
    ]) {
      const seen = await sendMany(same.length, (i) => send(s, site, rule, 'script', same[i]));
      expect(seen, same[0]).toEqual({ trusted: 1, '429 proof_needed': same.length - 1 });
    }
  });
});

describe('an IPv6 line and a whole site (TWS18-F10)', () => {
  /** The rule of the form (TWS8, Q45.811) under a name of its own. */
  const form = (over: Partial<DoorRule> = {}) =>
    newRule({
      perAddress: { window: 3600, max: 10 },
      perSite: { window: 3600, max: 2000 },
      proofAfter: 30,
      addressTrust: undefined,
      ...over,
    });
  /** The address of a network: `line` is its /56 in the /48 `block`, `network` its /64 in that. */
  const from = (block: number, line: number, network: number) =>
    `2001:db8:${block.toString(16)}:${((line << 8) + network).toString(16)}::1`;
  /** A sending with script that solves the sum when it is asked for one. */
  const solved = async (s: Stand, site: SiteRef, rule: DoorRule, ip: string) => {
    const ticket = ticketOf(site, rule, s.deps);
    const asked = await openDoor(sending(site, { ticket, ip }), site, rule, s.deps);
    if (asked.ok) return { asked: false, suspect: asked.suspect };
    const proof = await proofOf(challenged(asked));
    const result = await openDoor(sending(site, { ticket, ip, proof }), site, rule, s.deps);
    return { asked: true, suspect: result.ok ? result.suspect : result.code };
  };
  // altcha reads the end of a sum from `Date`, so `Date` stands at the stand's noon. With the hour of
  // the run the cases that go hours ahead crossed midnight UTC late in the evening, where a network
  // has a second part (the last case but one says so).
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOON });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const standNow = (at = NOON) => {
    const s = newStand();
    s.clock.at = at;
    return s;
  };

  it('2,000 sendings without a sum from one /56 do not make a person who solves the sum suspect', async () => {
    const [s, site, rule] = [standNow(), newSite(), form()];
    // Three addresses take the trust of the site, as admitted: the person is asked for a sum.
    await sendMany(30, (i) => send(s, site, rule, 'plain', `203.0.113.${i % 3}`));
    const seen = await sendMany(2000, (i) =>
      send(s, site, rule, 'plain', from(0x77, 0x42, Math.floor(i / 10))),
    );
    // Nobody of the line is refused.
    expect(seen).toEqual({ suspect: 2000 });
    for (const ip of ['198.51.100.7', from(0x77, 0x43, 1), from(0x78, 0x42, 1)]) {
      expect(await solved(s, site, rule, ip), ip).toEqual({ asked: true, suspect: false });
    }
    // Half of the site's number was free to all; then the line had 5 x perAddress.max, and was
    // counted at the site no more.
    const ofSite = s.counts.writes.filter((key) => key.includes(':passed-site:'));
    expect(ofSite).toHaveLength(1001 + 50 + 3);
    // The line itself is suspect at this site for the window, whatever it proves, and only here.
    const neighbour = from(0x77, 0x42, 250);
    expect(await solved(s, site, rule, neighbour)).toEqual({ asked: true, suspect: true });
    expect(await solved(s, newSite(), rule, neighbour)).toMatchObject({ suspect: false });
    s.clock.at += 3_600_001;
    expect(await send(s, site, rule, 'plain', neighbour)).toBe('trusted');
    // No key holds the address as written or in full. (Not "2001" alone: 32 hex signs of a hash
    // hold those four by chance in one key of 2,300, and this case writes some 400 keys.)
    for (const key of s.counts.writes) expect(key).not.toMatch(/2001:?0?db8/i);
  }, 60_000);

  it('one /48 does not either; 40 lines of eight of them still put a site into suspect, as admitted', async () => {
    const [s, rule] = [standNow(), form({ proofAfter: 0 })];
    const ofSite = () => s.counts.writes.filter((key) => key.includes(':passed-site:')).length;
    /** Fifty sendings from each of the first `lines` lines of a /48. */
    const flood = (site: SiteRef, block: number, lines: number) =>
      sendMany(lines * 50, (i) =>
        send(s, site, rule, 'plain', from(block, Math.floor(i / 50), Math.floor(i / 10) % 5)),
      );
    const one = newSite();
    expect(await flood(one, 1, 50)).toEqual({ suspect: 2500 });
    expect(ofSite()).toBe(1001 + 250);
    expect(await solved(s, one, rule, '198.51.100.7')).toMatchObject({ suspect: false });
    const [many, before] = [newSite(), ofSite()];
    for (let block = 2; block <= 9; block += 1) await flood(many, block, 5);
    expect(ofSite() - before).toBe(2000);
    expect(await solved(s, many, rule, '198.51.100.8')).toMatchObject({ suspect: true });
  }, 60_000);

  it('three networks of one /56 do not take the whole trust of a site, nor does one /48', async () => {
    for (const [name, ip] of [
      ['one /56', (i: number) => from(0x78, 0x42, i % 3)],
      ['one /48', (i: number) => from(0x78, i % 5, 0)],
    ] as const) {
      const [s, site, rule] = [newStand(), newSite(), form()];
      const seen = await sendMany(30, (i) => send(s, site, rule, 'script', ip(i)));
      expect(seen, name).toEqual({ trusted: 15, '429 proof_needed': 15 });
      for (const lane of ['script', 'plain'] as const) {
        expect(await send(s, site, rule, lane, '198.51.100.8'), name).toBe('trusted');
      }
    }
  });

  it('has a part of a small number, never less than one address, and not again while the site counts', async () => {
    const [s, site] = [standNow(), newSite()];
    const ofSite = (rule: DoorRule) =>
      s.counts.writes.filter((key) => key.startsWith(`door:${rule.name}:passed-site:`)).length;
    // 5 x 10 and 25 x 10 are over the site's 45: 23 are free, then a quarter or a third of 45.
    for (const [line, taken] of [
      [() => 1, 23 + 11],
      [(i: number) => i % 8, 23 + 15],
    ] as const) {
      const small = form({ proofAfter: 0, perSite: { window: 3600, max: 45 } });
      const ip = (i: number) => from(1, line(i), Math.floor(i / 10));
      expect(await sendMany(100, (i) => send(s, site, small, 'plain', ip(i)))).toEqual({
        suspect: 100,
      });
      expect(ofSite(small)).toBe(taken);
      expect(await solved(s, site, small, '198.51.100.7')).toMatchObject({ suspect: false });
    }
    const tiny = form({ perSite: { window: 3600, max: 12 }, proofAfter: 12 });
    expect(await sendMany(10, () => send(s, site, tiny, 'plain', from(1, 1, 1)))).toEqual({
      trusted: 10,
    });
    // A lane that empties each minute does not give the line the site's hour.
    const quick = form({
      perAddress: { window: 60, max: 10 },
      perSite: { window: 3600, max: 400 },
      proofAfter: 0,
    });
    for (let minute = 0; minute < 10; minute += 1) {
      await sendMany(50, (i) => send(s, site, quick, 'plain', from(1, 1, Math.floor(i / 10))));
      s.clock.at += 60_001;
    }
    expect(ofSite(quick)).toBe(201 + 50);
  }, 30_000);

  it('is counted by two processes together, and not at all below half of the number', async () => {
    const [s, site] = [standNow(), newSite()];
    const rule = form({ proofAfter: 0, perSite: { window: 3600, max: 200 } });
    const doors = [openDoor, (await otherProcess()).openDoor];
    const flood = (n: number, first: number) =>
      sendMany(n, async (i) => {
        const early = { ...s.deps, now: () => s.clock.at - 5_000 };
        const asked = await openDoor(sending(site, { place: newPlace() }), site, rule, early);
        const over = { ticket: confirmed(asked), ip: from(1, 1, first + Math.floor(i / 10)) };
        const door = doors[i % 2] as typeof openDoor;
        const result = await door(sending(site, over), site, rule, s.deps);
        return result.ok ? 'through' : result.code;
      });
    expect(await flood(100, 0)).toEqual({ through: 100 });
    expect(new Set(countersOf(s))).toEqual(new Set(PLAIN));
    // Each process learns it by its own next sending.
    expect(await flood(150, 10)).toEqual({ through: 150 });
    expect(countersOf(s).filter((what) => what === 'passed-site')).toHaveLength(102 + 50);
    expect(await solved(s, site, rule, '198.51.100.7')).toMatchObject({ suspect: false });
  }, 30_000);

  it('has its part once in a window of the site, also when its counter began in the window before', async () => {
    const [s, site] = [standNow(), newSite()];
    // A third of the site's number, 66, is the part of a /48: less than 25 x 10.
    const rule = form({ proofAfter: 0, perSite: { window: 3600, max: 200 } });
    const ofSite = () => s.counts.writes.filter((key) => key.includes(':passed-site:')).length;
    let sent = 0;
    /** Sendings of one /48: a new network after each 10, a new line after each 40. */
    const block = (n: number) =>
      sendMany(n, () => {
        sent += 1;
        const network = Math.floor(sent / 10);
        return send(s, site, rule, 'plain', from(9, Math.floor(network / 4), network % 4));
      });
    // The window before: half is taken, and half an hour later the /48 is counted once.
    await block(101);
    s.clock.at += 1_800_000;
    await block(1);
    expect(ofSite()).toBe(102);
    // The next window of the site. Half is free to all; then the /48 has its third of this window,
    // not what its counter of the window before had left and a third again when that one ends.
    s.clock.at += 1_800_001;
    await block(101 + 65);
    s.clock.at += 1_800_000;
    expect(await block(66)).toEqual({ suspect: 66 });
    expect(ofSite() - 102).toBe(101 + 66);
    expect(await solved(s, site, rule, '198.51.100.7')).toMatchObject({ suspect: false });
  }, 30_000);

  it('has a second part in the window that midnight UTC lies in: the key of the day changes', async () => {
    const [s, site] = [standNow(NOON + 11.75 * 3_600_000), newSite()];
    const rule = form({ proofAfter: 0, perSite: { window: 3600, max: 200 } });
    const ofSite = () => s.counts.writes.filter((key) => key.includes(':passed-site:')).length;
    const block = (n: number) =>
      sendMany(n, (i) =>
        send(s, site, rule, 'plain', from(9, Math.floor(i / 40), Math.floor(i / 10) % 4)),
      );
    // 23:45: half is free to all, then the /48 has its third.
    await block(101 + 80);
    expect(ofSite()).toBe(101 + 66);
    // 00:15 in the same window of the site: a part again, which ends at the site's own number.
    s.clock.at += 1_800_000;
    expect(await block(66)).toEqual({ suspect: 66 });
    expect(ofSite()).toBe(200 + 1);
  }, 30_000);

  it('has its part also where a count given in place of the table does not say when the window ends', async () => {
    const [s, site] = [standNow(), newSite()];
    const rule = form({ proofAfter: 0, perSite: { window: 3600, max: 200 } });
    const count: typeof s.deps.count = async (key, limit) => {
      const { ends: _, ...counted } = await s.counts.count(key, limit);
      return counted;
    };
    const stand = { ...s, deps: { ...s.deps, count } };
    const seen = await sendMany(250, (i) =>
      send(stand, site, rule, 'plain', from(3, 1, Math.floor(i / 10))),
    );
    expect(seen).toEqual({ suspect: 250 });
    expect(countersOf(s).filter((what) => what === 'passed-site')).toHaveLength(101 + 50);
  }, 30_000);
});

describe('the numbers of a rule', () => {
  /** The rule of the form (TWS8, Q45.811), word for word. */
  const form = listed({
    name: 'form',
    perAddress: { window: 3600, max: 10 },
    perSite: { window: 3600, max: 2000 },
    proofAfter: 30,
    usedBy: 'caller',
  });
  const address = (i: number) => `198.51.100.${i}`;

  it('ten from one address are trusted, the eleventh is too_many, the 31st at the site is asked', async () => {
    const [s, site] = [newStand(), newSite()];
    for (const lane of ['script', 'plain', 'script'] as const) {
      const ip = address(s.counts.writes.length);
      expect(await sendMany(10, () => send(s, site, form, lane, ip))).toEqual({ trusted: 10 });
      const before = s.counts.writes.length;
      expect(await send(s, site, form, lane, ip), lane).toBe('429 too_many');
      // The lane's last place was seen to go: nobody solves a sum in vain, and nothing is written.
      expect(s.counts.writes).toHaveLength(before);
    }
    expect(countersOf(s).filter((what) => what === 'trust-site')).toHaveLength(30);
    expect(await send(s, site, form, 'script', address(1))).toBe('429 proof_needed');
    expect(await send(s, site, form, 'plain', address(2))).toBe('suspect');
    // Another site has its own thirty.
    expect(await send(s, newSite(), form, 'script', address(3))).toBe('trusted');
    s.clock.at += 3_600_001;
    expect(await send(s, site, form, 'script', address(1))).toBe('trusted');
  });

  it('the eleventh is too_many also when another process counted the ten', async () => {
    const [s, site] = [newStand(), newSite()];
    // altcha reads the end of a sum from `Date`.
    s.clock.at = Date.now();
    const ip = address(4);
    const other = await otherProcess();
    for (let i = 0; i < 10; i += 1) {
      const request = sending(site, { ticket: ticketOf(site, form, s.deps), ip });
      expect(await other.openDoor(request, site, form, s.deps)).toMatchObject({ suspect: false });
    }
    // This process has not seen the ten: it asks for the sum, and the lane then refuses.
    const ticket = ticketOf(site, form, s.deps);
    const asked = await openDoor(sending(site, { ticket, ip }), site, form, s.deps);
    const proof = await proofOf(challenged(asked));
    const solved = await openDoor(sending(site, { ticket, ip, proof }), site, form, s.deps);
    expect(solved).toEqual({ ok: false, status: 429, code: 'too_many' });
  });

  it('one address in both lanes has no more trust than perAddress.max', async () => {
    const [s, site] = [newStand(), newSite()];
    const lanes = ['script', 'plain'] as const;
    const seen = await sendMany(20, (i) => send(s, site, form, lanes[i % 2] as Lane));
    expect(seen).toEqual({ trusted: 10, '429 proof_needed': 5, suspect: 5 });
    expect(countersOf(s).filter((what) => what === 'trust-site')).toHaveLength(10);
  });

  it('addressTrust tightens it for one address and leaves the others alone', async () => {
    const [s, site, rule] = [newStand(), newSite(), { ...form, addressTrust: 2 }];
    expect(await sendMany(11, () => send(s, site, rule, 'plain'))).toEqual({
      trusted: 2,
      suspect: 8,
      '429 too_many': 1,
    });
    expect(await sendMany(3, () => send(s, site, rule, 'script', address(5)))).toEqual({
      trusted: 2,
      '429 proof_needed': 1,
    });
  });

  it('above perSite a solved sum and a trusted sending pass as suspect, and nobody is refused', async () => {
    const [s, site] = [newStand(), newSite()];
    s.clock.at = Date.now();
    const rule = newRule({ perSite: { window: 600, max: 4 }, proofAfter: 3 });
    const solved = async (ip: string) => {
      const ticket = ticketOf(site, rule, s.deps);
      const asked = await openDoor(sending(site, { ticket, ip }), site, rule, s.deps);
      const proof = await proofOf(challenged(asked));
      return openDoor(sending(site, { ticket, ip, proof }), site, rule, s.deps);
    };
    expect(await sendMany(3, (i) => send(s, site, rule, 'script', address(10 + i)))).toEqual({
      trusted: 3,
    });
    expect(await solved(address(20))).toMatchObject({ ok: true, suspect: false });
    expect(await solved(address(21))).toMatchObject({ ok: true, suspect: true });
    const before = s.counts.writes.length;
    expect(await solved(address(22))).toMatchObject({ ok: true, suspect: true });
    // Known now: the site is not counted again.
    expect(countersOf(s, before)).toEqual(['script-here', 'script-everywhere']);
    expect(await sendMany(30, (i) => send(s, site, rule, 'plain', address(30 + i)))).toEqual({
      suspect: 30,
    });
    // Trust that is left does not help: sums alone can fill a site.
    const full = newRule({ perSite: { window: 600, max: 1 }, proofAfter: 1 });
    expect(await send(s, site, { ...full, proofAfter: 0 }, 'plain', address(70))).toBe('suspect');
    expect(await send(s, site, full, 'script', address(71))).toBe('suspect');
  });

  it('two processes count the networks of one /48 together', async () => {
    const [s, site, rule] = [newStand(), newSite(), newRule({ addressTrust: 1 })];
    const doors = [openDoor, (await otherProcess()).openDoor];
    const seen = await sendMany(60, async (i) => {
      const ip = `2001:db8:77:${(i * 0x100).toString(16)}::1`;
      const request = sending(site, { ticket: ticketOf(site, rule, s.deps), ip });
      const result = await (doors[i % 2] as typeof openDoor)(request, site, rule, s.deps);
      return result.ok ? 'trusted' : result.code;
    });
    expect(seen).toEqual({ trusted: 25, proof_needed: 35 });
  });
});

describe('a flood', () => {
  it('asks the database for at most 4 x perAddress.max sendings of an address, however many come', async () => {
    const [s, site, rule] = [newStand(), newSite(), newRule()];
    // A table that answers late: all of them are under way before the first refusal is known.
    let answer = () => {};
    const held = new Promise<void>((go) => {
      answer = go;
    });
    const askers = new Set<string>();
    const flood = (from: DoorDeps['count'], ip?: string) =>
      Array.from({ length: 200 }, (_, i) => {
        const count: DoorDeps['count'] = async (key, limit) => {
          askers.add(`${ip} ${i}`);
          await held;
          return (from as NonNullable<DoorDeps['count']>)(key, limit);
        };
        return send({ ...s, deps: { ...s.deps, count } }, site, rule, 'script', ip);
      });
    const [one, two] = ['203.0.113.7', '203.0.113.8'];
    const all = [...flood(s.counts.count, one), ...flood(s.counts.count, two)];
    // The rest is refused while nothing has answered yet.
    const refused = await Promise.race([
      Promise.all(all.slice(40, 200)),
      new Promise((_, fail) => setTimeout(() => fail(new Error('they waited')), 5_000)),
    ]);
    expect(new Set(refused as string[])).toEqual(new Set(['429 too_many']));
    answer();
    const results = await Promise.all(all);
    expect(askers.size).toBe(80);
    expect(results.filter((what) => what === 'trusted')).toHaveLength(6);
    // The next window starts afresh, and another site was never touched.
    expect(await send(s, newSite(), rule, 'script', '203.0.113.9')).toBe('trusted');
    s.clock.at += 600_001;
    expect(await send(s, site, rule, 'script', one)).toBe('trusted');
  });

  it('writes 3 x addressTrust + 1 counts for trust, 2 x max + 1 for the lane and one for each let through, then none', async () => {
    for (const [lane, writes, seen] of [
      // Trust 3 + 3 + 3 and the one that finds it over; the lane twice and the site once for each
      // let through.
      // The sums end at 50 x perAddress.max (proof.test.ts).
      ['script', 10 + 6 + 3, { trusted: 3, '429 proof_needed': 500, '429 too_many': 500 }],
      ['plain', 10 + 21 + 10, { trusted: 3, suspect: 7, '429 too_many': 1000 }],
    ] as const) {
      const [s, site, rule] = [newStand(), newSite(), newRule()];
      const through = lane === 'script' ? 3 : 10;
      expect(await sendMany(1000 + through, () => send(s, site, rule, lane))).toEqual(seen);
      expect(s.counts.writes, lane).toHaveLength(writes);
    }
  });

  it('does not use up the trust of a site, and is remembered only until its window ends', async () => {
    const [s, site] = [newStand(), newSite()];
    const rule = newRule({ addressTrust: 2, perAddress: { window: 60, max: 2 } });
    await sendMany(500, () => send(s, site, rule, 'plain'));
    expect(s.counts.writes.filter((key) => key.includes(':trust-site:'))).toHaveLength(2);
    const before = s.counts.writes.length;
    s.clock.at += 60_001;
    expect(await send(s, site, rule, 'plain')).toBe('trusted');
    expect(s.counts.writes.length).toBe(before + 6);
  });

  it('from many addresses keeps at most 10,000 counters in memory', async () => {
    const [s, site] = [newStand(), newSite()];
    const rule = newRule({ addressTrust: 1 });
    const over: typeof s.deps.count = async () => ({
      allowed: false,
      count: 1_000,
      retryAfter: 60,
    });
    // A plain ticket: every refused script ticket would cost a challenge.
    const early = { ...s.deps, now: () => s.clock.at - 5_000 };
    const first = await openDoor(sending(site, { place: newPlace() }), site, rule, early);
    const ticket = confirmed(first);
    for (let i = 0; i < MAX_REMEMBERED + 50; i += 1) {
      const ip = `10.${i >> 16}.${(i >> 8) & 255}.${i & 255}`;
      await openDoor(sending(site, { ticket, ip }), site, rule, { ...s.deps, count: over });
    }
    expect(rememberedCounters()).toBe(MAX_REMEMBERED);
  }, 30_000);

  it('from many senders keeps at most 10,000 counts of its own, the longest untouched goes first', async () => {
    const [s, site] = [newStand(), newSite()];
    // Two addresses use up their sums, one after the other: two counts kept in this process.
    const sums = newRule({ addressTrust: 0, perAddress: { window: 600, max: 1 } });
    const [first, second] = ['203.0.113.21', '203.0.113.22'];
    for (const ip of [first, second]) {
      expect(await sendMany(51, () => send(s, site, sums, 'script', ip)), ip).toEqual({
        '429 proof_needed': 50,
        '429 too_many': 1,
      });
    }
    // Then 9,999 other senders, each with a count of its own in this process.
    const many = newRule({
      addressTrust: 1,
      perSite: { window: 600, max: 1_000_000 },
      proofAfter: 1_000_000,
    });
    const from = (i: number) => `2001:${(i >> 8).toString(16)}:${(i & 255).toString(16)}::1`;
    const others = MAX_REMEMBERED - 1;
    expect(await sendMany(others, (i) => send(s, site, many, 'script', from(i)))).toEqual({
      trusted: others,
    });
    // The second address is the oldest of the 10,000 kept and is still refused. The count of the
    // first went for the last of the others: memory is bounded, at the price of asking it again.
    expect(await send(s, site, sums, 'script', second)).toBe('429 too_many');
    expect(await send(s, site, sums, 'script', first)).toBe('429 proof_needed');
  }, 30_000);
});

describe('a counter key', () => {
  const ip = '203.0.113.7';
  const keysOf = async (site: SiteRef, rule: DoorRule, at = NOON) => {
    const s = newStand();
    s.clock.at = at;
    await send(s, site, rule, 'script', ip);
    return s.counts.writes;
  };

  it('names the rule and the counter, never the key, the address, the tenant or the site', async () => {
    const [site, rule] = [newSite(), newRule()];
    const keys = await keysOf(site, rule);
    expect(keys).toHaveLength(6);
    expect(new Set(keys).size).toBe(6);
    for (const key of keys) {
      expect(key).toMatch(
        /^door:t-[0-9a-f-]{36}:(trust|script|passed)-(here|everywhere|site):[0-9a-f]{32}$/,
      );
      for (const secret of [KEY, ip, site.tenantId, site.siteId]) expect(key).not.toContain(secret);
    }
  });

  it('is the same in two processes with one key on one day', async () => {
    const [site, rule] = [newSite(), newRule()];
    const entry = fileURLToPath(new URL('./other-process.ts', import.meta.url));
    const input = JSON.stringify({ site, rule, ip, at: NOON + 3_600_000 });
    const run = spawnSync(process.execPath, ['--import', 'tsx', entry, input], {
      encoding: 'utf8',
      env: { ...process.env, SITES_SIGNING_KEY: KEY },
    });
    expect(run.stderr).toBe('');
    expect(JSON.parse(run.stdout)).toEqual({ ok: true, keys: await keysOf(site, rule) });
  }, 30_000);

  it('of an address is another one on the next UTC day; of the site it stays', async () => {
    const [site, rule] = [newSite(), newRule()];
    const midnight = Date.UTC(2026, 11, 24);
    const today = await keysOf(site, rule, midnight - 1);
    const tomorrow = await keysOf(site, rule, midnight);
    const same = today.filter((key) => tomorrow.includes(key));
    expect(same.map((key) => key.split(':')[2])).toEqual(['trust-site', 'passed-site']);
  });
});

describe('a rule that cannot be meant', () => {
  const site = newSite();
  const open = (over: Partial<DoorRule>) =>
    openDoor(sending(site), site, newRule(over), { env, ...lists, count: newStand().counts.count });

  it('is a TypeError, before anything of the request is looked at', async () => {
    const bad: Partial<DoorRule>[] = [
      { name: '' },
      { name: 'Contact' },
      { name: 'a:b' },
      { name: 'x'.repeat(41) },
      { perAddress: { window: 0, max: 10 } },
      { perAddress: { window: 86_401, max: 10 } },
      { perAddress: { window: 1.5, max: 10 } },
      { perAddress: { window: 60, max: 0 }, addressTrust: 0 },
      { perAddress: { window: 60, max: 2_147_483_648 } },
      { perSite: { window: 0, max: 10 } },
      { perSite: { window: 60, max: 0 } },
      { perSite: { window: 60, max: Number.NaN } },
      { proofAfter: -1 },
      { proofAfter: 1.5 },
      { proofAfter: 2001 },
      { addressTrust: -1 },
      { addressTrust: 1.5 },
      { addressTrust: 11 },
    ];
    for (const over of bad) {
      await expect(open(over), JSON.stringify(over)).rejects.toBeInstanceOf(TypeError);
    }
    const edge = { name: 'x', perAddress: { window: 86_400, max: 1 }, addressTrust: 1 };
    await expect(open(edge)).resolves.toMatchObject({ ok: false, status: 403 });
  });
});
