// `openDoor` as a whole (Q45.1801, Q45.1803, Q45.1805): the order of its checks, that nothing is
// counted before a valid ticket, what refusals tell, the confirm answer, the digest, and the
// real counter table.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import {
  askAgain,
  type Confirm,
  DOOR_FIELDS,
  type DoorDeps,
  type DoorResult,
  type DoorRule,
  DoorUnavailable,
  makeTicket,
  nextTicket,
  openDoor,
  type SiteRef,
  ticketAnswer,
} from '../../../src/sites/door/index.ts';
import { counterKey, mac } from '../../../src/sites/door/keys.ts';
import { countMarks } from '../../../src/sites/door/table.ts';
import {
  challenged,
  confirmed,
  env,
  KEY,
  lists,
  NOON,
  newPlace,
  newRule,
  newSite,
  newStand,
  proofOf,
  type Sending,
  sending,
  ticketOf,
} from './support.ts';

const site = newSite();
const place = newPlace();
/** The endpoint of these cases, with plenty of room: the counters are not what is tested here. */
const rule = newRule({ perAddress: { window: 600, max: 1_000 }, addressTrust: 1_000 });
const refused = { ok: false, status: 403, code: 'refused' };
/** Counting is a failure of the test. */
const uncounted: DoorDeps = {
  env,
  ...lists,
  now: () => NOON,
  count: () => Promise.reject(new Error('counted')),
};
const open = (over: Sending, deps: DoorDeps = uncounted, at: SiteRef = site) =>
  openDoor(sending(at, over), at, rule, deps);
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
    ['the ticket', { ticket: 'v2.x.y' }, uncounted, refused],
  ];
  it.each(rows)('%s answers, and nothing is counted', async (_name, over, deps, answer) => {
    expect(await open(over, deps)).toEqual(answer);
  });

  it('counts only with a valid ticket', async () => {
    for (const ticket of [undefined, 'x', ticketOf(newSite(), rule, uncounted)]) {
      expect(await open({ ticket, place })).toMatchObject({ code: 'confirm' });
    }
    expect(await open({ ticket: ticketOf(site, rule, uncounted, 1_000) })).toMatchObject({
      code: 'confirm',
    });
    await expect(open({ ticket: ticketOf(site, rule, uncounted) })).rejects.toThrow('counted');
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
    const ticket = ticketOf(site, rule, uncounted);
    const origin = await open({ ticket, headers: { origin: 'https://evil.test' } });
    const trap = await open({ ticket, fields: { [DOOR_FIELDS.trap]: 'http://spam.test' } });
    const twice = await open({ ticket, fields: { [DOOR_FIELDS.trap]: ['', 'x'] } });
    expect(JSON.stringify(origin)).toBe(JSON.stringify(refused));
    expect(JSON.stringify(trap)).toBe(JSON.stringify(origin));
    expect(JSON.stringify(twice)).toBe(JSON.stringify(origin));
    // An empty trap field is what a person sends.
    const s = newStand();
    const fine = {
      ticket: ticketOf(site, rule, s.deps),
      fields: { [DOOR_FIELDS.trap]: '', a: '1' },
    };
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
    note(
      await openDoor(
        sending(site, { ip, ticket: ticketOf(site, rule, s.deps) }),
        site,
        rule,
        s.deps,
      ),
    );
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
      repeat: false,
      place,
      body: { name: ['Åsa'], topic: ['a', 'b'] },
    });
    const later = { ...s.deps, now: () => s.clock.at + 3_000 };
    const second = passed(await open({ fields, ticket: confirmed(first) }, later));
    expect(second).toMatchObject({ body: { name: ['Åsa'], topic: ['a', 'b'] }, suspect: false });
    expect(second.ticket).toEqual({
      ...place,
      id: expect.any(String),
      command: second.ticket.id,
      door: rule.name,
      digest: expect.stringMatching(/^[0-9a-f]{32}$/),
    });
  });

  it('answers a ticket that ran out, was altered, sent twice or is another site’s', async () => {
    const good = ticketOf(site, rule, s.deps);
    const unusable: Sending[] = [
      { ticket: ticketOf(site, rule, s.deps, 24 * 60 * 60 * 1000 + 1) },
      { ticket: `${good.slice(0, -2)}${/x.$/.test(good) ? 'yy' : 'xx'}` },
      { ticket: ticketOf(newSite(), rule, s.deps) },
      { ticket: ticketOf({ ...site, siteId: newId() }, rule, s.deps) },
      {
        ticket: ticketOf(site, rule, { ...s.deps, env: { SITES_SIGNING_KEY: `${KEY}!` } as never }),
      },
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
    const young = ticketOf(site, rule, s.deps, 1_500, place);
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
    const strict = { ...rule, proofAfter: 0 };
    const result = await openDoor(sending(site, { ticket: again }), site, strict, later);
    expect(result).toMatchObject({ ok: true, suspect: true });
  });

  it('carries the place, so a page left open for 25 hours is asked again with its words', async () => {
    const own = newStand();
    const fields = { name: 'Åsa', topic: ['a', 'b'], empty: '' };
    const body = { name: ['Åsa'], topic: ['a', 'b'], empty: [''] };
    // One page of each kind: without a ticket, with a young one, for a used one.
    const used = passed(
      await open({ fields, ticket: ticketOf(site, rule, own.deps, 5_000, place) }, own.deps),
    );
    const pages = [
      await open({ fields, place }, own.deps),
      await open({ fields, ticket: ticketOf(site, rule, own.deps, 500, place) }, own.deps),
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
    const used = passed(await open({ ticket: ticketOf(site, rule, s.deps, 5_000, place) }, s.deps));
    const again = askAgain(site, used, s.deps);
    expect(again).toMatchObject({ place, body: used.body });
    // Without trust it passes as suspect: who has no script is not asked for a proof.
    const later = { ...s.deps, now: () => s.clock.at + 3_000 };
    const strict = { ...rule, proofAfter: 0 };
    const result = passed(
      await openDoor(sending(site, { ticket: again.ticket }), site, strict, later),
    );
    expect(result).toMatchObject({ suspect: true, ticket: place });
    expect(result.ticket.id).not.toBe(used.ticket.id);
  });
});

describe('at an endpoint whose tickets the door uses up', () => {
  const HOUR = 3_600_000;
  const lost = new DoorUnavailable('a test');
  /** A stand by the real clock, as altcha reads it, and an endpoint that notes by `command`. */
  function newEndpoint(over: Partial<DoorRule> = {}) {
    const s = newStand();
    s.clock.at = Date.now();
    const own = newRule({ usedBy: 'door', addressTrust: 10, ...over });
    const noted = new Set<string>();
    const send = async (sent: Sending, deps: DoorDeps = s.deps) => {
      const result = await openDoor(sending(site, sent), site, own, deps);
      if (result.ok) noted.add(result.ticket.command);
      return result;
    };
    const ticket = (age?: number) => ticketOf(site, own, s.deps, age, place);
    return { s, rule: own, noted, send, ticket };
  }
  const asked = (result: DoorResult): Confirm => {
    if (!('repeat' in result)) throw new Error(`expected confirm: ${JSON.stringify(result)}`);
    return result;
  };
  const payload = (ticket: string): unknown[] =>
    JSON.parse(Buffer.from(ticket.split('.')[1] ?? '', 'base64url').toString());

  it('lets a ticket through once, remembered 25 hours, then asks with its command', async () => {
    const { s, rule: own, send, ticket, noted } = newEndpoint();
    const fields = { message: 'Hej' };
    const one = ticket(5_000);
    const first = passed(await send({ ticket: one, fields }));
    expect(first.ticket).toMatchObject({ command: first.ticket.id, door: own.name, ...place });
    expect([...s.uses.used]).toEqual([[first.ticket.id, new Date(s.clock.at - 5_000 + 25 * HOUR)]]);
    const second = asked(await send({ ticket: one, fields }));
    expect(second).toEqual({
      ok: false,
      status: 200,
      code: 'confirm',
      ticket: expect.any(String),
      repeat: true,
      place,
      body: { message: ['Hej'] },
    });
    const [kind, id, command, door, issuedAt] = payload(second.ticket);
    expect([kind, command, door, issuedAt]).toEqual([
      'script',
      first.ticket.id,
      own.name,
      s.clock.at,
    ]);
    expect(id).not.toBe(command);
    // The ticket of the repeat has not to wait, and is itself good for one use.
    const third = passed(await send({ ticket: second.ticket, fields }));
    expect(third.ticket).toMatchObject({ id, command });
    expect(asked(await send({ ticket: second.ticket, fields })).repeat).toBe(true);
    expect(noted.size).toBe(1);
  });

  it('takes the ticket of a repeat at once; a fetched one and the twin of a young one wait', async () => {
    const { send, ticket } = newEndpoint();
    const young = ticket(0);
    const twin = asked(await send({ ticket: young }));
    expect(twin.repeat).toBe(false);
    expect(payload(twin.ticket)).toEqual(payload(young).with(0, 'plain'));
    expect(asked(await send({ ticket: twin.ticket })).repeat).toBe(false);
    const used = ticket();
    passed(await send({ ticket: used }));
    passed(await send({ ticket: asked(await send({ ticket: used })).ticket }));
  });

  it('a ticket and its plain twin are one use, and a repeat of the twin stays plain', async () => {
    const { s, send, ticket, noted } = newEndpoint();
    const young = ticket(1_500);
    const twin = asked(await send({ ticket: young })).ticket;
    s.clock.at += 600;
    passed(await send({ ticket: young }));
    const again = asked(await send({ ticket: twin }));
    expect(again.repeat).toBe(true);
    expect(payload(again.ticket)[0]).toBe('plain');
    passed(await send({ ticket: again.ticket }));
    expect(noted.size).toBe(1);
  });

  it('a challenge is answered with the same ticket, and the repeat needs a sum of its own', async () => {
    const { s, send, ticket, noted } = newEndpoint({ proofAfter: 0 });
    const one = ticket();
    const proof = await proofOf(challenged(await send({ ticket: one })));
    expect(s.uses.ids).toEqual([]);
    expect(passed(await send({ ticket: one, proof })).suspect).toBe(false);
    const again = asked(await send({ ticket: one, proof }));
    expect(again.repeat).toBe(true);
    // Still a script's ticket: it is asked for a sum, and the old one is another ticket's.
    const next = challenged(await send({ ticket: again.ticket, proof }));
    expect(s.uses.ids).toHaveLength(2);
    const last = await send({ ticket: again.ticket, proof: await proofOf(next) });
    expect(passed(last).suspect).toBe(false);
    expect(noted.size).toBe(1);
  });

  it('too_many, proof_needed and DoorUnavailable leave the ticket unused', async () => {
    const slow = newEndpoint();
    const first = slow.ticket();
    // Whichever of the six counts fails.
    for (const failsAt of [1, 2, 3, 4, 5, 6]) {
      let n = 0;
      const count: DoorDeps['count'] = async (key, limit) => {
        n += 1;
        if (n === failsAt) throw lost;
        return slow.s.counts.count(key, limit);
      };
      await expect(slow.send({ ticket: first }, { ...slow.s.deps, count })).rejects.toBe(lost);
      expect(n).toBe(failsAt);
    }
    expect(slow.s.uses.ids).toEqual([]);
    passed(await slow.send({ ticket: first }));

    const { s, send, ticket } = newEndpoint({
      addressTrust: 0,
      perAddress: { window: 60, max: 1 },
    });
    const [one, other] = [ticket(), ticket()];
    const solved = async (it: string) => ({
      ticket: it,
      proof: await proofOf(challenged(await send({ ticket: it }))),
    });
    const [mine, theirs] = [await solved(one), await solved(other)];
    passed(await send(theirs));
    for (let i = 0; i < 2; i += 1) {
      expect(await send(mine)).toMatchObject({ ok: false, code: 'too_many' });
    }
    expect(s.uses.ids).toEqual([payload(other)[1]]);
    s.clock.at += 60_001;
    passed(await send(mine));
    expect(s.uses.ids).toEqual([payload(other)[1], payload(one)[1]]);
  });

  it('a use whose answer was lost is a repeat at the next sending, which passes', async () => {
    const { s, send, ticket, noted } = newEndpoint();
    const one = ticket();
    const use: DoorDeps['use'] = async (id, until) => {
      await s.uses.use(id, until);
      throw lost;
    };
    await expect(send({ ticket: one }, { ...s.deps, use })).rejects.toBe(lost);
    expect(noted.size).toBe(0);
    const again = asked(await send({ ticket: one }));
    expect(again.repeat).toBe(true);
    passed(await send({ ticket: again.ticket }));
    expect([...noted]).toEqual([payload(one)[1]]);
  });

  it('a chain of ten repeats has one command and ten counted sendings', async () => {
    const perAddress = { window: 600, max: 30 };
    const { s, send, ticket, noted } = newEndpoint({ perAddress, addressTrust: undefined });
    const counted = () => s.counts.writes.filter((key) => key.includes(':script-here:')).length;
    let next = ticket();
    const command = payload(next)[1];
    const ids = new Set([command]);
    passed(await send({ ticket: next }));
    for (let i = 0; i < 10; i += 1) {
      const before = counted();
      const again = asked(await send({ ticket: next }));
      expect(counted()).toBe(before + 1);
      expect(again.repeat).toBe(true);
      next = again.ticket;
      ids.add(payload(next)[1]);
      expect(payload(next)[2]).toBe(command);
      passed(await send({ ticket: next }));
    }
    expect(ids.size).toBe(11);
    expect([...noted]).toEqual([command]);
    // Of 30 for the address 21 are used: the lane holds whoever goes on.
    const seen = [];
    for (let i = 0; i < 11; i += 1) {
      const result = await send({ ticket: next });
      seen.push(result.ok || result.code);
    }
    expect(seen).toEqual([...Array(9).fill('confirm'), 'too_many', 'too_many']);
  });

  it('one report pressed again after 25 hours is one report, however long the chain was', async () => {
    const { s, rule: own, send, ticket, noted } = newEndpoint();
    const one = ticket();
    passed(await send({ ticket: one }));
    const repeat = asked(await send({ ticket: one })).ticket;
    s.clock.at += 25 * HOUR;
    for (const old of [one, repeat]) {
      // Nothing is counted for a ticket that ran out.
      const before = s.counts.writes.length;
      const page = asked(await send({ ticket: old, place }));
      expect(s.counts.writes).toHaveLength(before);
      expect(page.repeat).toBe(false);
      expect(payload(page.ticket).slice(0, 5)).toEqual([
        'plain',
        expect.any(String),
        payload(one)[1],
        own.name,
        s.clock.at,
      ]);
      expect([payload(old)[1], payload(one)[1]]).not.toContain(payload(page.ticket)[1]);
      // The one before it has waited.
      passed(await send({ ticket: page.ticket }));
    }
    expect([...noted]).toEqual([payload(one)[1]]);
    // Without the place there is nothing to make a ticket for.
    expect(await send({ ticket: one })).toEqual(refused);
  });

  it('an expired ticket hands its command on at its own site and endpoint, nowhere else', async () => {
    const { s, rule: own, ticket } = newEndpoint();
    const old = ticket(25 * HOUR);
    const [version, body = '', mac] = old.split('.');
    const command = payload(old)[1];
    const altered = Buffer.from(JSON.stringify(payload(old).with(0, 'plain'))).toString(
      'base64url',
    );
    const otherRule = newRule({ usedBy: 'door' });
    const otherKey = { ...s.deps, env: { SITES_SIGNING_KEY: `${KEY}!` } as NodeJS.ProcessEnv };
    const rows: [string, string, SiteRef, DoorRule, DoorDeps, boolean][] = [
      ['its own', old, site, own, s.deps, true],
      ['another endpoint', old, site, otherRule, s.deps, false],
      ['another site', old, { ...site, siteId: newId() }, own, s.deps, false],
      ['another tenant', old, { ...site, tenantId: newId() }, own, s.deps, false],
      ['another key', old, site, own, otherKey, false],
      ['altered', [version, altered, mac].join('.'), site, own, s.deps, false],
      ['unsigned', `${version}.${body}.${'A'.repeat(43)}`, site, own, s.deps, false],
    ];
    for (const [what, sent, at, of, deps, handed] of rows) {
      const page = asked(await openDoor(sending(at, { ticket: sent, place }), at, of, deps));
      const [, id, carried] = payload(page.ticket);
      expect(page.repeat, what).toBe(false);
      expect(carried, what).toBe(handed ? command : id);
      expect(id, what).not.toBe(command);
    }
  });
});

describe('at an endpoint that uses its tickets up itself', () => {
  it('the door notes nothing, and other words get a ticket of their own that waits', async () => {
    const own = newStand();
    const used = ticketOf(site, rule, own.deps, 5_000, place);
    const first = passed(await open({ ticket: used }, own.deps));
    const second = passed(await open({ ticket: used, fields: { message: 'other' } }, own.deps));
    expect(second.ticket.command).toBe(first.ticket.command);
    expect(own.uses.ids).toEqual([]);
    const again = askAgain(site, second, own.deps);
    expect(again.repeat).toBe(false);
    expect(await open({ ticket: again.ticket }, own.deps)).toMatchObject({ code: 'confirm' });
    own.clock.at += 2_000;
    const third = passed(await open({ ticket: again.ticket }, own.deps));
    expect(third.ticket.command).toBe(third.ticket.id);
    expect(third.ticket.command).not.toBe(first.ticket.command);
  });
});

describe('a ticket for the page that leads on', () => {
  const next = newRule({ usedBy: 'door', addressTrust: 1 });
  const opened = async (own = newStand(), at = site) => {
    const sent = passed(
      await open({ ticket: ticketOf(at, rule, own.deps, 5_000, place) }, own.deps, at),
    );
    return { own, sent };
  };

  it('opens the endpoint it names, once, from the place of the sending', async () => {
    const { own, sent } = await opened();
    const ticket = nextTicket(site, sent, next.name, own.deps) ?? '';
    const send = () => openDoor(sending(site, { ticket }), site, next, own.deps);
    // It was made for a page: who sends within two seconds is no person, and is asked.
    expect(await send()).toMatchObject({ code: 'confirm', repeat: false });
    own.clock.at += 2_000;
    const result = passed(await send());
    expect(result.ticket).toMatchObject({ ...place, door: next.name });
    // A chain of its own: what the first sending did is not done again under its name.
    expect(result.ticket.command).toBe(result.ticket.id);
    expect(result.ticket.command).not.toBe(sent.ticket.command);
    expect(await send()).toMatchObject({ code: 'confirm', repeat: true });
  });

  it('is of the kind without script: no trust is a mark and never a sum', async () => {
    const { own, sent } = await opened();
    const strict = { ...next, proofAfter: 0 };
    const ticket = nextTicket(site, sent, next.name, own.deps) ?? '';
    own.clock.at += 2_000;
    const result = await openDoor(sending(site, { ticket }), site, strict, own.deps);
    expect(result).toMatchObject({ ok: true, suspect: true });
  });

  it('opens no other endpoint and no other site', async () => {
    const { own, sent } = await opened();
    const ticket = nextTicket(site, sent, next.name, own.deps) ?? '';
    own.clock.at += 2_000;
    const fresh = { code: 'confirm', repeat: false };
    expect(await open({ ticket, place }, own.deps)).toMatchObject(fresh);
    const elsewhere = newSite();
    const there = openDoor(sending(elsewhere, { ticket, place }), elsewhere, next, own.deps);
    expect(await there).toMatchObject(fresh);
  });

  it('is made only from what the door said ok to, for that site and for an endpoint there is', async () => {
    const { own, sent } = await opened();
    const asked = await open({ place }, own.deps);
    const made = (from: unknown, at = site, name = next.name) =>
      nextTicket(at, from as typeof sent, name, own.deps);
    const wrong: [string, () => unknown][] = [
      ['a question', () => made(asked)],
      ['a question that says ok', () => made({ ...asked, ok: true, ticket: sent.ticket })],
      ['a copy', () => made({ ...sent })],
      ['another ticket in it', () => made({ ...sent, ticket: { ...sent.ticket, ...newPlace() } })],
      ['nothing', () => made(undefined)],
      ['another site', () => made(sent, newSite())],
      ['the site of another company', () => made(sent, newSite({ siteId: site.siteId }))],
      ['an endpoint without a line', () => made(sent, site, 'nowhere')],
      ['a site without a host', () => made(sent, { ...site, host: '' })],
    ];
    for (const [what, make] of wrong) expect(make, what).toThrow(TypeError);
    expect(made(sent)).toMatch(/^v2\./);
  });

  it('is none when the door is closed', async () => {
    const { sent } = await opened();
    expect(
      nextTicket(site, sent, next.name, { ...lists, env: {} as NodeJS.ProcessEnv }),
    ).toBeNull();
  });
});

describe('the digest', () => {
  const s = newStand();
  const digest = async (body: string) =>
    passed(
      await open({ body: `${body}&_ticket=${ticketOf(site, rule, s.deps)}`, ip: newId() }, s.deps),
    ).ticket.digest;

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
    const used = passed(await open({ ticket: ticketOf(site, rule, s.deps) }, s.deps));
    const { versionId: version, pageKey: page, sectionId: section } = place;
    const asked = `https://internal.invalid/_s/ticket?${new URLSearchParams({ for: rule.name, version, page, section })}`;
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
        async () => makeTicket(holed, place, rule.name, s.deps),
        async () => askAgain(holed, used, s.deps),
        // The answer to the page's script makes a ticket too.
        async () => ticketAnswer(new Request(asked), holed, s.deps),
        // Before the key is asked for, like a rule that cannot be meant.
        async () =>
          openDoor(sending(site), holed, rule, { env: {} as NodeJS.ProcessEnv, ...lists }),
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
      ...lists,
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
