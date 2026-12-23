// `openDoor` as a whole (Q45.1801, Q45.1803, Q45.1805): the order of its checks, that nothing is
// counted before a valid ticket, what refusals tell, the confirm answer, the digest, and the
// real counter table.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import {
  askAgain,
  DOOR_FIELDS,
  type DoorDeps,
  type DoorResult,
  makeTicket,
  openDoor,
  type SiteRef,
  ticketAnswer,
} from '../../../src/sites/door/index.ts';
import { counterKey, mac } from '../../../src/sites/door/keys.ts';
import { countMarks } from '../../../src/sites/door/table.ts';
import {
  confirmed,
  env,
  KEY,
  NOON,
  newPlace,
  newRule,
  newSite,
  newStand,
  type Sending,
  sending,
  ticketOf,
} from './support.ts';

const site = newSite();
const place = newPlace();
const refused = { ok: false, status: 403, code: 'refused' };
/** Counting is a failure of the test. */
const uncounted: DoorDeps = {
  env,
  now: () => NOON,
  count: () => Promise.reject(new Error('counted')),
};
const open = (over: Sending, deps: DoorDeps = uncounted, at: SiteRef = site) =>
  openDoor(sending(at, over), at, newRule(), deps);
const passed = (result: DoorResult) => {
  if (!result.ok) throw new Error(`refused: ${result.code}`);
  return result;
};

describe('the order', () => {
  // Each sending has every fault of the rows below its own, so the answer shows the order.
  const large = 'x'.repeat(70_000);
  const wrongType = { 'content-type': 'text/plain' };
  const elsewhere = { origin: 'https://evil.test' };
  const rows: [string, Sending, DoorDeps, unknown][] = [
    [
      'no key',
      { body: large, headers: { ...wrongType, ...elsewhere } },
      { ...uncounted, env: {} as NodeJS.ProcessEnv },
      { ok: false, status: 403, code: 'door_closed' },
    ],
    [
      'the content type',
      { body: large, headers: { ...wrongType, ...elsewhere } },
      uncounted,
      { ok: false, status: 400, code: 'bad_request' },
    ],
    ['the origin', { body: large, headers: elsewhere }, uncounted, refused],
    ['the size', { body: large }, uncounted, { ok: false, status: 413, code: 'too_large' }],
    [
      'the form',
      { body: `${DOOR_FIELDS.trap}=x&a=%ff` },
      uncounted,
      { ok: false, status: 400, code: 'bad_request' },
    ],
    ['the trap', { fields: { [DOOR_FIELDS.trap]: 'x' } }, uncounted, refused],
    ['the ticket', { ticket: 'v1.x.y' }, uncounted, refused],
  ];
  it.each(rows)('%s answers, and nothing is counted', async (_name, over, deps, answer) => {
    expect(await open(over, deps)).toEqual(answer);
  });

  it('counts only with a valid ticket', async () => {
    for (const ticket of [undefined, 'x', ticketOf(newSite(), uncounted)]) {
      expect(await open({ ticket, place })).toMatchObject({ code: 'confirm' });
    }
    expect(await open({ ticket: ticketOf(site, uncounted, 1_000) })).toMatchObject({
      code: 'confirm',
    });
    await expect(open({ ticket: ticketOf(site, uncounted) })).rejects.toThrow('counted');
  });

  it('passes the time for the body on', async () => {
    const body = new ReadableStream({ pull: () => new Promise(() => {}) });
    expect(await open({ body }, { ...uncounted, bodyMs: 30 })).toMatchObject({
      status: 400,
      code: 'bad_request',
    });
  });
});

describe('a refusal', () => {
  it('for a wrong origin and for a filled trap is the same to the byte', async () => {
    const ticket = ticketOf(site, uncounted);
    const origin = await open({ ticket, headers: { origin: 'https://evil.test' } });
    const trap = await open({ ticket, fields: { [DOOR_FIELDS.trap]: 'http://spam.test' } });
    const twice = await open({ ticket, fields: { [DOOR_FIELDS.trap]: ['', 'x'] } });
    expect(JSON.stringify(origin)).toBe(JSON.stringify(refused));
    expect(JSON.stringify(trap)).toBe(JSON.stringify(origin));
    expect(JSON.stringify(twice)).toBe(JSON.stringify(origin));
    // An empty trap field is what a person sends.
    const s = newStand();
    const fine = { ticket: ticketOf(site, s.deps), fields: { [DOOR_FIELDS.trap]: '', a: '1' } };
    expect(await open(fine, s.deps)).toMatchObject({ ok: true, body: { a: ['1'] } });
  });

  it('and an error hold neither the key nor the address, the tenant or the site', async () => {
    const ip = '203.0.113.77';
    const texts: string[] = [];
    const note = (value: unknown) => {
      texts.push(
        value instanceof Error ? `${value.message}\n${value.stack}` : JSON.stringify(value),
      );
    };
    const s = newStand();
    const rule = newRule({ proofAfter: 0 });
    note(await openDoor(sending(site, { ip, ticket: ticketOf(site, s.deps) }), site, rule, s.deps));
    note(await open({ ip, place }));
    note(await open({ ip, headers: { origin: 'https://evil.test' } }));
    const bad = { ...rule, addressTrust: 99 };
    await openDoor(sending(site, { ip }), site, bad, s.deps).catch(note);
    const read = sending(site, { ip });
    await read.text();
    await openDoor(read, site, rule, s.deps).catch(note);
    expect(texts).toHaveLength(5);
    for (const text of texts) {
      for (const secret of [KEY, ip, site.tenantId, site.siteId])
        expect(text).not.toContain(secret);
    }
  });
});

describe('confirm', () => {
  const s = newStand();

  it('asks a sending without a ticket again, with its words, and the second passes', async () => {
    const fields = { name: 'Åsa', topic: ['a', 'b'] };
    const first = await open({ fields, place }, s.deps);
    expect(first).toEqual({
      ok: false,
      status: 200,
      code: 'confirm',
      ticket: expect.any(String),
      place,
      body: { name: ['Åsa'], topic: ['a', 'b'] },
    });
    const later = { ...s.deps, now: () => s.clock.at + 3_000 };
    const second = passed(await open({ fields, ticket: confirmed(first) }, later));
    expect(second).toMatchObject({ body: { name: ['Åsa'], topic: ['a', 'b'] }, suspect: false });
    expect(second.ticket).toEqual({
      ...place,
      id: expect.any(String),
      digest: expect.stringMatching(/^[0-9a-f]{32}$/),
    });
  });

  it('answers a ticket that ran out, was altered, sent twice or is another site’s', async () => {
    const good = ticketOf(site, s.deps);
    const unusable: Sending[] = [
      { ticket: ticketOf(site, s.deps, 24 * 60 * 60 * 1000 + 1) },
      { ticket: `${good.slice(0, -2)}xx` },
      { ticket: ticketOf(newSite(), s.deps) },
      { ticket: ticketOf({ ...site, siteId: newId() }, s.deps) },
      { ticket: ticketOf(site, { ...s.deps, env: { SITES_SIGNING_KEY: `${KEY}!` } as never }) },
      { fields: { [DOOR_FIELDS.ticket]: [good, good] } },
    ];
    for (const over of unusable) {
      const text = confirmed(await open({ ...over, place }, s.deps));
      const later = { ...s.deps, now: () => s.clock.at + 3_000 };
      expect(passed(await open({ ticket: text }, later)).ticket).toMatchObject(place);
      // Without a place there is nothing to make a new ticket for.
      expect(await open(over, s.deps)).toEqual(refused);
    }
    for (const bad of [{ pageKey: 'a b' }, { versionId: 'x' }, { sectionId: '' }]) {
      expect(await open({ place: { ...place, ...bad } }, s.deps)).toEqual(refused);
    }
  });

  it('gives a ticket under 2 seconds old back as plain, with the same id', async () => {
    const young = ticketOf(site, s.deps, 1_500, place);
    const again = confirmed(await open({ ticket: young }, s.deps));
    const twice = confirmed(await open({ ticket: again }, s.deps));
    // A second click half a second later passes: the time runs from the first ticket.
    const later = { ...s.deps, now: () => s.clock.at + 500 };
    const ids = [];
    for (const ticket of [young, again, twice]) {
      ids.push(passed(await open({ ticket }, later)).ticket.id);
    }
    expect(new Set(ids).size).toBe(1);
    // And it is plain: without trust it passes as suspect.
    const strict = newRule({ proofAfter: 0 });
    const result = await openDoor(sending(site, { ticket: again }), site, strict, later);
    expect(result).toMatchObject({ ok: true, suspect: true });
  });

  it('carries the place, so a page left open for 25 hours is asked again with its words', async () => {
    const own = newStand();
    const fields = { name: 'Åsa', topic: ['a', 'b'], empty: '' };
    const body = { name: ['Åsa'], topic: ['a', 'b'], empty: [''] };
    // One page of each kind: without a ticket, with a young one, for a used one.
    const used = passed(
      await open({ fields, ticket: ticketOf(site, own.deps, 5_000, place) }, own.deps),
    );
    const pages = [
      await open({ fields, place }, own.deps),
      await open({ fields, ticket: ticketOf(site, own.deps, 500, place) }, own.deps),
      askAgain(site, used, own.deps),
    ];
    /** What the button of the page `asked` was made for sends. */
    const press = (asked: DoorResult) => {
      if (!('place' in asked)) throw new Error('not a confirm page');
      return open({ fields, ticket: asked.ticket, place: asked.place }, own.deps);
    };
    own.clock.at += 25 * 60 * 60 * 1000;
    const again = [];
    for (const page of pages) again.push(await press(page));
    for (const answer of again) expect(answer).toMatchObject({ code: 'confirm', place, body });
    own.clock.at += 3_000;
    for (const answer of again) {
      expect(passed(await press(answer))).toMatchObject({ body, ticket: place });
    }
  });

  it('for other words with a used ticket is a new plain ticket for the same place', async () => {
    const used = passed(await open({ ticket: ticketOf(site, s.deps, 5_000, place) }, s.deps));
    const again = askAgain(site, used, s.deps);
    expect(again).toMatchObject({ place, body: used.body });
    // Without trust it passes as suspect: who has no script is not asked for a proof.
    const later = { ...s.deps, now: () => s.clock.at + 3_000 };
    const strict = newRule({ proofAfter: 0 });
    const result = passed(
      await openDoor(sending(site, { ticket: again.ticket }), site, strict, later),
    );
    expect(result).toMatchObject({ suspect: true, ticket: place });
    expect(result.ticket.id).not.toBe(used.ticket.id);
  });
});

describe('the digest', () => {
  const s = newStand();
  const digest = async (body: string) =>
    passed(await open({ body: `${body}&_ticket=${ticketOf(site, s.deps)}`, ip: newId() }, s.deps))
      .ticket.digest;

  it('is one for the same words in any order of names, another for other words', async () => {
    const one = await digest('a=1&b=2&b=3');
    expect(await digest('b=2&a=1&b=3&_version=x&_proof=y')).toBe(one);
    const others = ['a=1&b=3&b=2', 'a=1&b=2', 'a=1&b=2,3', 'a=1&b=2&b=3&c=', 'a=1b&b=2&b=3', ''];
    const seen = new Set([one]);
    for (const body of others) seen.add(await digest(body));
    expect(seen.size).toBe(others.length + 1);
  });
});

describe('a site without ids or host (TWS18-F6)', () => {
  it('is a TypeError that names none of them: the caller’s mistake, not a site of its own', async () => {
    const s = newStand();
    const used = passed(await open({ ticket: ticketOf(site, s.deps) }, s.deps));
    const { versionId: version, pageKey: page, sectionId: section } = place;
    const asked = `https://internal.invalid/_s/ticket?${new URLSearchParams({ version, page, section })}`;
    const holes: object[] = [
      { tenantId: undefined, siteId: undefined },
      { tenantId: null, siteId: null },
      { tenantId: '' },
      { siteId: '' },
      { siteId: 7 },
      { host: '' },
      { host: undefined },
    ];
    for (const hole of holes) {
      const holed = { ...site, ...hole } as SiteRef;
      const errors: unknown[] = [];
      for (const call of [
        async () => makeTicket(holed, place, s.deps),
        async () => askAgain(holed, used, s.deps),
        // The answer to the page's script makes a ticket too.
        async () => ticketAnswer(new Request(asked), holed, s.deps),
        // Before the key is asked for, like a rule that cannot be meant.
        async () => openDoor(sending(site), holed, newRule(), { env: {} as NodeJS.ProcessEnv }),
      ]) {
        await call().catch((error) => errors.push(error));
      }
      expect(errors, JSON.stringify(hole)).toHaveLength(4);
      for (const error of errors) {
        expect(error).toBeInstanceOf(TypeError);
        for (const id of [site.tenantId, site.siteId]) expect(String(error)).not.toContain(id);
      }
    }
  });
});

describe('with the real counter table', () => {
  it('counts at most perAddress.max through a lane when all come at once', async () => {
    // The real count, with every name it is asked for noted.
    const names = new Set<string>();
    const deps: DoorDeps = {
      env,
      count: (key, limit) => {
        names.add(key);
        return countMarks(env)(key, limit);
      },
    };
    const rule = newRule({ addressTrust: 2, perAddress: { window: 600, max: 4 } });
    const early = { ...deps, now: () => Date.now() - 5_000 };
    const tickets = await Promise.all(
      Array.from({ length: 16 }, async () =>
        confirmed(await openDoor(sending(site, { place }), site, rule, early)),
      ),
    );
    const results = await Promise.all(
      tickets.map((ticket) => openDoor(sending(site, { ticket }), site, rule, deps)),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(4);
    // Of the two that are trusted either may find the lane filled by those that were not.
    expect(results.filter((r) => r.ok && !r.suspect).length).toBeLessThanOrEqual(2);
    expect(results.filter((r) => !r.ok && r.code === 'too_many')).toHaveLength(12);
    // A row is the hash of a name; the site's own count is the four that were let through.
    const stored = [...names].map((name) => mac(counterKey(env), [name]).toString('hex'));
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query<{ key: string; count: number }>(
        'select key, count from platform.door_marks where key = any($1::text[])',
        [stored],
      ),
    );
    expect(rows).toHaveLength(6);
    const passed = stored[[...names].findIndex((name) => name.includes(':passed-site:'))];
    expect(rows.find(({ key }) => key === passed)?.count).toBe(4);
    for (const secret of ['203.0.113.7', KEY, site.tenantId, site.siteId, rule.name]) {
      expect(JSON.stringify(rows)).not.toContain(secret);
    }
  });
});
