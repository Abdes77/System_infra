// The door's counters (`sites/door/counters.ts`; TWS18S01 points 7 and 8), through `openDoor`:
// trust, the two lanes, what a flood writes, and what a counter key says about its sender.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import { MAX_REMEMBERED, rememberedCounters } from '../../../src/sites/door/counters.ts';
import { type DoorRule, openDoor, type SiteRef } from '../../../src/sites/door/index.ts';
import {
  confirmed,
  env,
  KEY,
  NOON,
  newPlace,
  newRule,
  newSite,
  newStand,
  sending,
  ticketOf,
} from './support.ts';

type Stand = ReturnType<typeof newStand>;
type Lane = 'script' | 'plain';

/** Opens the door with a ready ticket of the lane's kind; one word for the result. */
async function send(s: Stand, site: SiteRef, rule: DoorRule, lane: Lane, ip?: string | null) {
  let ticket = ticketOf(site, s.deps);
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

describe('trust and lanes', () => {
  it('trusts an address proofAfter times, then asks script for a proof and marks plain', async () => {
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
    const rule = newRule({ proofAfter: 4, perAddress: { window: 600, max: 6 } });
    expect(await sendMany(20, () => send(s, site, rule, 'plain'))).toEqual({
      trusted: 4,
      suspect: 2,
      '429 too_many': 14,
    });
    // The other lane is its own: its trust is gone, its room is not.
    expect(await send(s, site, rule, 'script')).toBe('429 proof_needed');
    const all = newRule({ proofAfter: 6, perAddress: { window: 600, max: 6 } });
    expect(await sendMany(20, () => send(s, site, all, 'script'))).toEqual({
      trusted: 6,
      '429 proof_needed': 14,
    });
  });

  it('proofAfter 0 trusts nobody, in either lane', async () => {
    const [s, site, rule] = [newStand(), newSite(), newRule({ proofAfter: 0 })];
    expect(await send(s, site, rule, 'script')).toBe('429 proof_needed');
    expect(s.counts.writes).toHaveLength(0);
    expect(await send(s, site, rule, 'plain')).toBe('suspect');
    expect(s.counts.writes.every((key) => key.includes(':plain-'))).toBe(true);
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

  it('a site over its limit loses trust and refuses nobody without script', async () => {
    const [s, site] = [newStand(), newSite()];
    const rule = newRule({ perSite: { window: 600, max: 5 } });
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
    expect(s.counts.writes.slice(before).every((key) => key.includes(':plain-'))).toBe(true);
    // Another site of the same tenant, and another tenant's site with the same id, are their own.
    expect(await send(s, { ...site, siteId: newId() }, rule, 'script', address(201))).toBe(
      'trusted',
    );
    expect(await send(s, { ...site, tenantId: newId() }, rule, 'script', address(202))).toBe(
      'trusted',
    );
  });

  it('senders without an address share one counter; an IPv6 network counts as one', async () => {
    const [s, site, rule] = [newStand(), newSite(), newRule({ proofAfter: 1 })];
    expect(await send(s, site, rule, 'script', null)).toBe('trusted');
    expect(await send(s, site, rule, 'script', null)).toBe('429 proof_needed');
    expect(await send(s, site, rule, 'script', '2001:db8:1:2::1')).toBe('trusted');
    expect(await send(s, site, rule, 'script', '2001:db8:1:2:ffff::9')).toBe('429 proof_needed');
    expect(await send(s, site, rule, 'script', '2001:db8:1:3::1')).toBe('trusted');
  });

  it('the networks of one IPv6 /56, or of one /48, do not take the trust of a site (TWS18-F2)', async () => {
    // The third and the fourth group of the address of the nth sending, two from each network.
    const hex = (n: number) => n.toString(16);
    for (const [name, group, trusted] of [
      ['one /56', (i: number) => hex(0xaa00 + (i >> 1)), 10],
      ['one /48', (i: number) => hex((i >> 1) * 0x100), 50],
    ] as const) {
      const [s, site] = [newStand(), newSite()];
      const rule = newRule({ proofAfter: 2, perSite: { window: 600, max: 400 } });
      const from = (i: number) => `2001:db8:77:${group(i)}::1`;
      const seen = await sendMany(512, (i) => send(s, site, rule, 'script', from(i)));
      expect(seen, name).toEqual({ trusted, '429 proof_needed': 512 - trusted });
      // Once it is known nothing is counted, and the site's trust was only asked for the trusted.
      const ofSite = s.counts.writes.filter((key) => key.includes(':trust-site:'));
      expect(ofSite, name).toHaveLength(trusted);
      const before = s.counts.writes.length;
      expect(await send(s, site, rule, 'script', from(511)), name).toBe('429 proof_needed');
      expect(s.counts.writes, name).toHaveLength(before);
      // Trust only: a neighbour without script is let through, and others are still trusted.
      expect(await send(s, site, rule, 'plain', from(300)), name).toBe('suspect');
      for (const ip of ['198.51.100.9', '2001:db8:78::1']) {
        expect(await send(s, site, rule, 'plain', ip), name).toBe('trusted');
      }
      s.clock.at += 600_001;
      expect(await send(s, site, rule, 'script', from(511)), name).toBe('trusted');
    }
  });

  it('the networks of a /48 lose trust at the site it was used up at, nowhere else', async () => {
    const [s, site, rule] = [newStand(), newSite(), newRule({ proofAfter: 1 })];
    const from = (i: number) => `2001:db8:77:${(i * 0x100).toString(16)}::1`;
    expect(await sendMany(30, (i) => send(s, site, rule, 'script', from(i)))).toEqual({
      trusted: 25,
      '429 proof_needed': 5,
    });
    expect(await send(s, newSite(), rule, 'script', from(40))).toBe('trusted');
  });

  it('an address written with its port is one sender, whatever the port (TWS18-F7)', async () => {
    const [s, site, rule] = [newStand(), newSite(), newRule({ proofAfter: 1 })];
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

describe('a flood', () => {
  it('writes 3 x proofAfter + 1 counts for trust and 2 x max + 1 for the lane, then none', async () => {
    for (const [lane, writes, seen] of [
      // Trust 3 + 3 + 3 and the one that finds it over; the lane twice for each let through.
      // The sums end at 50 x perAddress.max (proof.test.ts).
      ['script', 10 + 6, { trusted: 3, '429 proof_needed': 500, '429 too_many': 500 }],
      ['plain', 10 + 21, { trusted: 3, suspect: 7, '429 too_many': 1000 }],
    ] as const) {
      const [s, site, rule] = [newStand(), newSite(), newRule()];
      const through = lane === 'script' ? 3 : 10;
      expect(await sendMany(1000 + through, () => send(s, site, rule, lane))).toEqual(seen);
      expect(s.counts.writes, lane).toHaveLength(writes);
    }
  });

  it('does not use up the trust of a site, and is remembered only until its window ends', async () => {
    const [s, site] = [newStand(), newSite()];
    const rule = newRule({ proofAfter: 2, perAddress: { window: 60, max: 2 } });
    await sendMany(500, () => send(s, site, rule, 'plain'));
    expect(s.counts.writes.filter((key) => key.includes(':trust-site:'))).toHaveLength(2);
    const before = s.counts.writes.length;
    s.clock.at += 60_001;
    expect(await send(s, site, rule, 'plain')).toBe('trusted');
    expect(s.counts.writes.length).toBe(before + 5);
  });

  it('from many addresses keeps at most 10,000 counters in memory', async () => {
    const [s, site] = [newStand(), newSite()];
    const rule = newRule({ proofAfter: 1 });
    const over: typeof s.deps.count = async () => ({ allowed: false, retryAfter: 60 });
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
    const sums = newRule({ proofAfter: 0, perAddress: { window: 600, max: 1 } });
    const [first, second] = ['203.0.113.21', '203.0.113.22'];
    for (const ip of [first, second]) {
      expect(await sendMany(51, () => send(s, site, sums, 'script', ip)), ip).toEqual({
        '429 proof_needed': 50,
        '429 too_many': 1,
      });
    }
    // Then 9,999 networks of /48, each with a count of its own in this process.
    const many = newRule({ proofAfter: 1, perSite: { window: 600, max: 1_000_000 } });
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
    expect(keys).toHaveLength(5);
    expect(new Set(keys).size).toBe(5);
    for (const key of keys) {
      expect(key).toMatch(
        /^door:t-[0-9a-f-]{36}:(trust|script)-(here|everywhere|site):[0-9a-f]{32}$/,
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
    expect(same).toHaveLength(1);
    expect(same[0]).toContain(':trust-site:');
  });
});

describe('a rule that cannot be meant', () => {
  const site = newSite();
  const open = (over: Partial<DoorRule>) =>
    openDoor(sending(site), site, newRule(over), { env, count: newStand().counts.count });

  it('is a TypeError, before anything of the request is looked at', async () => {
    const bad: Partial<DoorRule>[] = [
      { name: '' },
      { name: 'Contact' },
      { name: 'a:b' },
      { name: 'x'.repeat(41) },
      { perAddress: { window: 0, max: 10 } },
      { perAddress: { window: 86_401, max: 10 } },
      { perAddress: { window: 1.5, max: 10 } },
      { perAddress: { window: 60, max: 0 }, proofAfter: 0 },
      { perSite: { window: 0, max: 10 } },
      { perSite: { window: 60, max: 0 } },
      { perSite: { window: 60, max: Number.NaN } },
      { proofAfter: -1 },
      { proofAfter: 1.5 },
      { proofAfter: 11 },
    ];
    for (const over of bad) {
      await expect(open(over), JSON.stringify(over)).rejects.toBeInstanceOf(TypeError);
    }
    const edge = { name: 'x', perAddress: { window: 86_400, max: 1 }, proofAfter: 1 };
    await expect(open(edge)).resolves.toMatchObject({ ok: false, status: 403 });
  });
});
