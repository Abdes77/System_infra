// The independent review of the door (TWS18S05): the probes of a stranger outside that hold, by the
// questions P1 to P9 of autobuild/reports/TWS18S05.md. What the review found wrong stands in that
// report with its probe, not here. `receive` is the caller the door asks for, as in
// test/isolation/sites-door.test.ts.
import {
  type Change,
  claimCommand,
  commitChange,
  completeCommand,
  getTenantDb,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { createChallenge } from 'altcha-lib';
import { deriveKey } from 'altcha-lib/algorithms/pbkdf2';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TestTenant } from '../../../../db/src/contract.ts';
import { doorClient } from '../../../../site/src/client/ticket.ts';
import {
  askAgain,
  type Confirm,
  type DoorDeps,
  type DoorResult,
  type DoorRule,
  doorRefusal,
  makeTicket,
  openDoor,
  type SiteRef,
  ticketAnswer,
} from '../../../src/sites/door/index.ts';
import { counterKey, doorKeys } from '../../../src/sites/door/keys.ts';
import {
  challenged,
  confirmed,
  encoded,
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

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const HOUR = 3_600_000;
/** One word for what the door said. */
const word = (result: DoorResult): string => {
  if (result.ok) return result.suspect ? 'suspect' : 'trusted';
  return `${result.status} ${result.code}`;
};
/** The payload of a ticket as anybody can read it: kind, id, command, door, time, place. */
const read = (ticket: string): unknown[] =>
  JSON.parse(Buffer.from(ticket.split('.')[1] ?? '', 'base64url').toString());
const idOf = (ticket: string): unknown => read(ticket)[1];
/** The counter a key belongs to, without the rule and the hash. */
const counterOf = (key: string): string => key.split(':')[2] ?? '';
const wait = (ms: number) => new Promise((go) => setTimeout(go, ms));
/** A stand whose clock is the real one: altcha reads the time from `Date`. */
function standNow() {
  const s = newStand();
  s.clock.at = Date.now();
  return s;
}
/** A `plain` ticket, as the page with the button carries it. */
async function plainTicket(site: SiteRef, rule: DoorRule, deps: DoorDeps): Promise<string> {
  const early = { ...deps, now: () => (deps.now ?? Date.now)() - 5_000 };
  return confirmed(await openDoor(sending(site, { place: newPlace() }), site, rule, early));
}

describe('P1: a ticket made for somewhere else, or made up', () => {
  it('written anew, cut, joined from two or for ids that only read alike is no ticket', async () => {
    const s = newStand();
    const site = newSite();
    const place = newPlace();
    const rule = newRule();
    const good = ticketOf(site, rule, s.deps, 5_000, place);
    const foreign = ticketOf(newSite(), rule, s.deps, 5_000, place);
    const [v, payload = '', mac = ''] = good.split('.');
    const [, foreignPayload = '', foreignMac = ''] = foreign.split('.');
    const respaced = Buffer.from(JSON.stringify(read(good), null, 1)).toString('base64url');
    const asPlain = Buffer.from(JSON.stringify(read(good).with(0, 'plain'))).toString('base64url');
    const [, elsewhere = ''] = ticketOf(site, newRule(), s.deps, 5_000, place).split('.');
    const swapped = (at: number, value: unknown) =>
      Buffer.from(JSON.stringify(read(good).with(at, value))).toString('base64url');
    const tries = [
      foreign,
      // A ticket of this site for another endpoint, and that endpoint's name written into this one.
      ticketOf(site, newRule(), s.deps, 5_000, place),
      `${v}.${elsewhere}.${mac}`,
      // Another ticket's command written in, with which a ticket would not wait.
      `${v}.${swapped(2, newId())}.${mac}`,
      `${v}.${foreignPayload}.${mac}`,
      `${v}.${payload}.${foreignMac}`,
      `${v}.${payload}.${Buffer.from(mac, 'base64url').toString('base64')}`,
      `${v}.${payload}.${mac}=`,
      `${v}.${payload}=.${mac}`,
      `${v}.${respaced}.${mac}`,
      `${v}.${asPlain}.${mac}`,
      `${good}.`,
      ` ${good}`,
      `${good} `,
      `${good}\n`,
      `V1.${payload}.${mac}`,
      `v1.${payload}.${mac}`,
      `v3.${payload}.${mac}`,
      `${v}.${payload}`,
      `${v}.${payload}.`,
      `${v}..${mac}`,
      `${v}.${payload}.${mac.toUpperCase()}`,
    ];
    for (const ticket of tries) {
      const result = await openDoor(sending(site, { ticket, place }), site, rule, s.deps);
      expect(word(result), ticket).toBe('200 confirm');
      // What comes back is a new ticket of this site, with nothing of the one sent.
      expect(idOf(confirmed(result)), ticket).not.toBe(idOf(good));
      expect(idOf(confirmed(result)), ticket).not.toBe(idOf(foreign));
    }
    expect(s.counts.writes).toEqual([]);
    // Tenant and site id put side by side read the same; the ticket still tells them apart.
    const pairs: [Partial<SiteRef>, Partial<SiteRef>][] = [
      [
        { tenantId: 'ab', siteId: 'c' },
        { tenantId: 'a', siteId: 'bc' },
      ],
      [
        { tenantId: 'a","b', siteId: 'c' },
        { tenantId: 'a', siteId: 'b","c' },
      ],
    ];
    for (const [made, used] of pairs) {
      const [from, at] = [newSite(made), newSite(used)];
      const ticket = ticketOf(from, rule, s.deps, 5_000, place);
      expect(word(await openDoor(sending(at, { ticket, place }), at, rule, s.deps))).toBe(
        '200 confirm',
      );
    }
    // The control: the ticket itself passes.
    expect(word(await openDoor(sending(site, { ticket: good }), site, rule, s.deps))).toBe(
      'trusted',
    );
  });

  it('two sites of one tenant share what two tenants share: an address over all sites', async () => {
    const s = newStand();
    const rule = newRule();
    const tenantId = newId();
    const sites = [newSite({ tenantId }), newSite({ tenantId }), newSite()];
    const keys: string[][] = [];
    for (const site of sites) {
      const from = s.counts.writes.length;
      await openDoor(sending(site, { ticket: ticketOf(site, rule, s.deps) }), site, rule, s.deps);
      keys.push(s.counts.writes.slice(from));
    }
    const [first = [], second = [], third = []] = keys;
    expect(first.map(counterOf)).toEqual([
      'trust-here',
      'trust-everywhere',
      'trust-site',
      'script-here',
      'script-everywhere',
      'passed-site',
    ]);
    for (const other of [second, third]) {
      const shared = first.filter((key) => other.includes(key));
      expect(shared.map(counterOf)).toEqual(['trust-everywhere', 'script-everywhere']);
    }
  });
});

describe('P2: one ticket, sent more than once', () => {
  const ACTION = 'site.sending';
  const TOPIC = 'doorreview.sent';
  const deps = { env, ...lists };
  const rule = newRule({
    perAddress: { window: 600, max: 500 },
    addressTrust: 500,
    usedBy: 'caller',
  });
  const place = newPlace();
  /** The first sending of these words was stored; the transaction of this one rolls back. */
  class Replay extends Error {
    constructor(readonly storedId: string) {
      super('the ticket was used with the same words');
    }
  }
  type Answer = { stored: string } | Exclude<DoorResult, { ok: true }> | Confirm;

  /** A public endpoint as the door asks for it. */
  async function receive(site: SiteRef, request: Request): Promise<Answer> {
    const sent = await openDoor(request, site, rule, deps);
    if (!sent.ok) return sent;
    const { ticket, body } = sent;
    const id = newId();
    const actor = { userId: null, staffId: null, requestId: `door-review-${id}` };
    const change: Change<void> = {
      actor,
      action: ACTION,
      object: { kind: 'site.sending', id },
      authorize: async (tx) => {
        const claim = await claimCommand(tx, {
          commandId: ticket.command,
          actor,
          action: ACTION,
          object: { kind: 'site.sending', id: `${site.siteId}:${ticket.digest}` },
        });
        if (claim.replay) throw new Replay((claim.result as { id: string }).id);
      },
      validate: async () => {},
      apply: (tx) => completeCommand(tx, ticket.command, { typeId: site.siteId, id, version: 1 }),
      audit: () => ({}),
      events: () => [{ topic: TOPIC, payload: { id, words: { ...body } as never } }],
    };
    try {
      await commitChange(getTenantDb(site.tenantId), change);
      return { stored: id };
    } catch (error) {
      if (error instanceof Replay) return { stored: error.storedId };
      if (error instanceof ValidationError && error.issues.some((i) => i.code === 'key_reused')) {
        return askAgain(site, sent, deps);
      }
      throw error;
    }
  }

  let a: TestTenant;
  let b: TestTenant;
  let siteA: SiteRef;
  let beforeB: Record<string, string[]>;

  /** The rows of a tenant a sending could write, as text. */
  const rowsOf = (tenant: TestTenant) =>
    withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      const out: Record<string, string[]> = {};
      for (const table of ['command_log', 'audit_log', 'outbox']) {
        const rows = await c.query<{ row: string }>(
          `select to_jsonb(x)::text as row from tenant.${table} x order by 1`,
        );
        out[table] = rows.map(({ row }) => row);
      }
      await c.query('rollback');
      return out;
    });
  /** The messages stored in A, each with its claim. */
  async function storedInA(): Promise<string[]> {
    const { command_log = [], outbox = [] } = await rowsOf(a);
    const events = outbox
      .filter((row) => row.includes(TOPIC))
      .map((row) => JSON.parse(row) as { payload: { words: { message: string[] } } });
    expect(command_log.filter((row) => row.includes(ACTION))).toHaveLength(events.length);
    return events.map(({ payload }) => payload.words.message.join('|'));
  }
  const say = (message: string, ticket: string, over: Sending = {}) =>
    sending(siteA, { fields: { message }, ticket, place, ...over });

  beforeAll(async () => {
    [a, b] = await Promise.all([createTestTenant(), createTestTenant()]);
    siteA = { tenantId: a.tenantId, siteId: newId(), host: 'www.a.test' };
    beforeB = await rowsOf(b);
  });
  afterAll(async () => {
    await Promise.all([a, b].map((tenant) => tenant && purgeTenant(tenant.tenantId)));
  });

  it('and the plain twin the door makes of it when it comes too early are one use', async () => {
    const script = ticketOf(siteA, rule, deps, 300, place);
    const twin = confirmed(await openDoor(say('too early', script), siteA, rule, deps));
    expect(twin).not.toBe(script);
    expect(read(twin)).toEqual(read(script).with(0, 'plain'));
    await wait(1_800);
    // Two people, one with each: one of them is stored, the other keeps their words.
    const words = ['with the ticket', 'with its twin'];
    const answers = await Promise.all([
      receive(siteA, say(words[0] ?? '', script, { ip: '198.51.100.1' })),
      receive(siteA, say(words[1] ?? '', twin, { ip: '198.51.100.2' })),
    ]);
    const kept = answers.findIndex((answer) => 'stored' in answer);
    expect(answers.filter((answer) => 'stored' in answer)).toHaveLength(1);
    const asked = answers[1 - kept] as Confirm;
    expect(asked).toMatchObject({ code: 'confirm', body: { message: [words[1 - kept]] } });
    expect(idOf(asked.ticket)).not.toBe(idOf(script));
    expect(JSON.stringify(asked)).not.toContain(words[kept]);
    const stored = await storedInA();
    expect(stored).toContain(words[kept]);
    expect(stored).not.toContain(words[1 - kept]);
  });

  it('by ten people at once with other words: one is stored, nobody loses or sees words', async () => {
    const before = await storedInA();
    const ticket = ticketOf(siteA, rule, deps, 5_000, place);
    const people = Array.from({ length: 10 }, (_, i) => ({
      words: `the words of person ${i} ${newId()}`,
      ip: `198.51.100.${10 + i}`,
    }));
    const answers = await Promise.all(
      people.map(({ words, ip }) => receive(siteA, say(words, ticket, { ip }))),
    );
    expect(answers.filter((answer) => 'stored' in answer)).toHaveLength(1);
    const tickets = new Set<unknown>();
    for (const [i, answer] of answers.entries()) {
      if ('stored' in answer) continue;
      expect(answer).toMatchObject({ code: 'confirm', body: { message: [people[i]?.words] } });
      const text = JSON.stringify(answer);
      for (const [j, other] of people.entries())
        if (j !== i) expect(text).not.toContain(other.words);
      tickets.add(idOf(confirmed(answer)));
    }
    expect(tickets.size).toBe(9);
    expect(tickets).not.toContain(idOf(ticket));
    expect(await storedInA()).toHaveLength(before.length + 1);

    // Each presses the button of the page they were shown: everybody's words are stored once.
    await wait(2_050);
    const again = await Promise.all(
      answers.map((answer, i) =>
        'stored' in answer
          ? answer
          : receive(siteA, say(people[i]?.words ?? '', confirmed(answer), { ip: people[i]?.ip })),
      ),
    );
    for (const answer of again) expect(answer).toEqual({ stored: expect.any(String) });
    expect(new Set(again.map((answer) => (answer as { stored: string }).stored)).size).toBe(10);
    const stored = await storedInA();
    for (const { words } of people) expect(stored.filter((m) => m === words)).toHaveLength(1);
  });

  it('with the same words in another order is a repeat; words that only look alike are not', async () => {
    const before = await storedInA();
    const ticket = ticketOf(siteA, rule, deps, 5_000, place);
    const send = (fields: Record<string, string | string[]>, over: Sending = {}) =>
      receive(siteA, sending(siteA, { fields, ticket, place, ...over }));
    const first = await send({ name: 'Ada', message: 'once' });
    expect(first).toEqual({ stored: expect.any(String) });
    // Another order of the names, the empty trap, other hidden fields, another address.
    const turned = await send(
      { message: 'once', _more: '', name: 'Ada' },
      { place: newPlace(), ip: '198.51.100.99' },
    );
    expect(turned).toEqual(first);
    const alike: Record<string, string | string[]>[] = [
      { name: 'Ada', message: 'once ' },
      { name: 'Ada', message: 'Once' },
      { name: ['Ada', ''], message: 'once' },
      { name: 'Ada', message: ['once', 'once'] },
      { name: 'Ada', message: 'once', other: '' },
      { 'name,message': 'Ada,once' },
      { name: 'Ada"],["message', message: 'once' },
      { message: 'once' },
    ];
    for (const fields of alike) {
      const answer = await send(fields);
      expect(answer, JSON.stringify(fields)).toMatchObject({ code: 'confirm' });
      expect(JSON.stringify(answer)).not.toContain((first as { stored: string }).stored);
    }
    expect(await storedInA()).toHaveLength(before.length + 1);
  });

  it('leaves the other tenant as it was', async () => {
    expect(await rowsOf(b)).toEqual(beforeB);
  });
});

describe('P3: what a network may keep, and what a page may show', () => {
  it('no answer of the door may be kept, sets a cookie, opens to a foreign page or repeats words', async () => {
    const s = standNow();
    const site = newSite();
    const place = newPlace();
    const rule = newRule({ addressTrust: 0, perAddress: { window: 600, max: 1 } });
    const words = 'WORDS-OF-A-PERSON';
    const fields = { message: words };
    const query = `?for=${rule.name}&version=${place.versionId}&page=${place.pageKey}&section=${place.sectionId}`;
    const ask = (q: string, deps: DoorDeps = s.deps) =>
      ticketAnswer(new Request(`https://${site.host}/_s/ticket${q}`), site, deps);
    const refusal = async (over: Sending, deps: DoorDeps = s.deps) => {
      const result = await openDoor(sending(site, { fields, ...over }), site, rule, deps);
      if (result.ok) throw new Error('passed');
      return doorRefusal(result);
    };
    const plain = await plainTicket(site, rule, s.deps);
    const used = { fields, ticket: plain };
    expect(word(await openDoor(sending(site, used), site, rule, s.deps))).toBe('suspect');
    const answers: [string, Response][] = [
      ['a ticket', ask(query)],
      ['a ticket for no place', ask('')],
      ['a ticket of a closed door', ask(query, { env: {} as NodeJS.ProcessEnv, ...lists })],
      ['door_closed', await refusal({ place }, { env: {} as NodeJS.ProcessEnv, ...lists })],
      ['bad_request', await refusal({ headers: { 'content-type': 'text/plain' } })],
      ['refused', await refusal({ headers: { origin: 'https://evil.test' } })],
      ['too_large', await refusal({ body: `message=${words}${'x'.repeat(66_000)}` })],
      ['confirm', await refusal({ place })],
      ['confirm of a young ticket', await refusal({ ticket: ticketOf(site, rule, s.deps, 100) })],
      ['proof_needed', await refusal({ ticket: ticketOf(site, rule, s.deps) })],
      ['too_many', await refusal({ ticket: await plainTicket(site, rule, s.deps) })],
      [
        'asked again',
        doorRefusal(
          askAgain(site, {
            ticket: { id: newId(), command: newId(), door: rule.name, digest: '', ...place },
            body: { m: [words] },
          }),
        ),
      ],
    ];
    const codes = new Set<string | null>();
    for (const [name, answer] of answers) {
      expect([...answer.headers.keys()].sort(), name).toEqual(
        [
          'cache-control',
          'content-type',
          ...(answer.headers.has('x-door') ? ['x-door'] : []),
        ].sort(),
      );
      expect(answer.headers.get('cache-control'), name).toBe('no-store');
      expect(answer.headers.get('content-type'), name).toBe('application/json');
      expect(await answer.text(), name).not.toContain(words);
      codes.add(answer.headers.get('x-door'));
    }
    // The control: every answer the door has was among them.
    expect([...codes].map(String).sort()).toEqual(
      [
        'bad_request',
        'confirm',
        'door_closed',
        'null',
        'proof_needed',
        'refused',
        'too_large',
        'too_many',
      ].sort(),
    );
  });

  it('the script of the page puts ticket, sum and words in the body of a POST, never in an address', async () => {
    const s = standNow();
    const site = newSite();
    const place = newPlace();
    const rule = newRule({ addressTrust: 0 });
    const words = 'WORDS-OF-A-PERSON';
    const calls: { url: string; method: string; body: string }[] = [];
    const request = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? String(init.body) : '';
      calls.push({ url: String(input), method, body });
      if (method === 'GET') {
        return ticketAnswer(
          new Request(new URL(String(input), `https://${site.host}`)),
          site,
          s.deps,
        );
      }
      const result = await openDoor(sending(site, { body }), site, rule, s.deps);
      return result.ok ? Response.json({ sent: true }) : doorRefusal(result);
    }) as typeof fetch;
    const client = doorClient({
      action: '/_s/form',
      door: rule.name,
      place,
      fetch: request,
      now: () => s.clock.at,
      wait: async (ms) => {
        s.clock.at += ms;
      },
    });
    client.touch();
    const answer = await client.send(new URLSearchParams({ message: words, _more: '' }));
    expect(answer.state).toBe('answered');
    // A ticket, the sending that is asked for a sum, the sending with the sum.
    expect(calls.map(({ method }) => method)).toEqual(['GET', 'POST', 'POST']);
    const sent = new URLSearchParams(calls[2]?.body);
    const [ticket, proof] = [sent.get('_ticket') ?? '', sent.get('_proof') ?? ''];
    expect(ticket).toMatch(/^v2\./);
    expect(proof.length).toBeGreaterThan(100);
    expect(sent.get('message')).toBe(words);
    for (const { url, method, body } of calls) {
      if (method === 'GET') {
        expect(body).toBe('');
        expect(url).toBe(
          `/_s/ticket?for=${rule.name}&version=${place.versionId}&page=${place.pageKey}&section=${place.sectionId}`,
        );
      } else expect(url).toBe('/_s/form');
      for (const secret of [ticket, idOf(ticket) as string, proof, words]) {
        expect(url).not.toContain(secret);
        expect(decodeURIComponent(url)).not.toContain(secret);
      }
    }
  });
});

describe('P4: what a refusal tells', () => {
  it('a ticket that does not hold is answered as no ticket is, whatever is wrong with it', async () => {
    const s = newStand();
    const site = newSite();
    const place = newPlace();
    const rule = newRule();
    const otherKey = {
      ...s.deps,
      env: { SITES_SIGNING_KEY: 'another-key-of-the-same-length-0123456789' } as NodeJS.ProcessEnv,
    };
    const good = ticketOf(site, rule, s.deps);
    const wrong = [
      undefined,
      'made-up',
      `v2.e30.${'A'.repeat(43)}`,
      `${good.slice(0, -1)}${good.endsWith('A') ? 'B' : 'A'}`,
      ticketOf(newSite(), rule, s.deps),
      ticketOf({ ...site, siteId: newId() }, rule, s.deps),
      ticketOf({ ...site, tenantId: newId() }, rule, s.deps),
      ticketOf(site, rule, otherKey),
      ticketOf(site, rule, s.deps, 24 * HOUR + 1),
      ticketOf(site, rule, s.deps, 240 * HOUR),
    ];
    /** The answer as the script gets it, the ticket in it taken out. */
    const shown = async (over: Sending): Promise<{ line: string; ticket: string }> => {
      const result = await openDoor(sending(site, over), site, rule, s.deps);
      if (result.ok) throw new Error('passed');
      const answer = doorRefusal(result);
      const ticket = 'ticket' in result ? result.ticket : '';
      const text = (await answer.text()).replace(ticket || '\0', 'TICKET');
      return { line: `${answer.status} ${JSON.stringify([...answer.headers])} ${text}`, ticket };
    };
    const withPlace = await Promise.all(wrong.map((ticket) => shown({ ticket, place })));
    for (const [i, { line, ticket }] of withPlace.entries()) {
      expect(line).toBe(withPlace[0]?.line);
      expect(line).toContain('"code":"confirm"');
      // The same form to the character: a new plain ticket of this moment for the place sent.
      expect(ticket).toHaveLength(withPlace[0]?.ticket.length ?? 0);
      const { versionId, pageKey, sectionId } = place;
      // Only one that ran out hands something on: its `command`, which its sender knew.
      const command = i >= wrong.length - 2 ? read(wrong[i] ?? '')[2] : idOf(ticket);
      expect(read(ticket)).toEqual([
        'plain',
        expect.any(String),
        command,
        rule.name,
        NOON,
        versionId,
        pageKey,
        sectionId,
      ]);
    }
    expect(new Set(withPlace.map(({ ticket }) => idOf(ticket))).size).toBe(wrong.length);
    // Without the place: the answer to a filled trap and to a foreign origin, to the byte.
    const trap = await shown({ ticket: good, fields: { _more: 'x' } });
    const origin = await shown({ ticket: good, headers: { origin: 'https://evil.test' } });
    expect(origin.line).toBe(trap.line);
    for (const ticket of wrong) expect((await shown({ ticket })).line).toBe(trap.line);
    expect(s.counts.writes).toEqual([]);
  });
});

describe('P5: one stranger and everybody else', () => {
  it('addresses a sender writes in front of x-forwarded-for, or in other headers, earn nothing', async () => {
    expect(process.env.TRUSTED_PROXY_HOPS).toBeUndefined();
    expect(process.env.CLIENT_IP_HEADER).toBeUndefined();
    const s = newStand();
    const site = newSite();
    const rule = newRule({ addressTrust: 2 });
    const seen: Record<string, number> = {};
    for (let i = 0; i < 30; i += 1) {
      const headers = {
        'x-forwarded-for': `10.0.${i}.1, 2001:db8::${i + 1},203.0.113.7`,
        'x-real-ip': `10.1.${i}.1`,
        forwarded: `for=10.2.${i}.1`,
        'cf-connecting-ip': `10.3.${i}.1`,
        'x-client-ip': `10.4.${i}.1`,
      };
      const request = sending(site, { ticket: ticketOf(site, rule, s.deps), headers });
      const result = word(await openDoor(request, site, rule, s.deps));
      seen[result] = (seen[result] ?? 0) + 1;
    }
    expect(seen).toEqual({ trusted: 2, '429 proof_needed': 28 });
    expect([...new Set(s.counts.writes)].map(counterOf)).toEqual([
      'trust-here',
      'trust-everywhere',
      'trust-site',
      'script-here',
      'script-everywhere',
      'passed-site',
    ]);
    // The control: the same sender without all that has no trust left either.
    const plainly = sending(site, { ticket: ticketOf(site, rule, s.deps), ip: '203.0.113.7' });
    expect(word(await openDoor(plainly, site, rule, s.deps))).toBe('429 proof_needed');
  });

  it('an IPv6 address written in other ways, and its neighbours in the /64, are one sender', async () => {
    const s = newStand();
    const site = newSite();
    const rule = newRule({ addressTrust: 2 });
    const forms = [
      '2001:db8:1:2::1',
      '2001:DB8:1:2::1',
      '2001:0db8:0001:0002:0000:0000:0000:0001',
      '[2001:db8:1:2::1]',
      '2001:db8:1:2::1%eth0',
      '2001:db8:1:2:0:0:0:1',
      '2001:db8:1:2:ffff:ffff:ffff:ffff',
      '2001:db8:1:2::203.0.113.7',
    ];
    const seen: string[] = [];
    for (const ip of forms) {
      const request = sending(site, { ticket: ticketOf(site, rule, s.deps), ip });
      seen.push(word(await openDoor(request, site, rule, s.deps)));
    }
    expect(seen).toEqual(['trusted', 'trusted', ...forms.slice(2).map(() => '429 proof_needed')]);
    expect([...new Set(s.counts.writes)].map(counterOf)).toEqual([
      'trust-here',
      'trust-everywhere',
      'trust-block',
      'trust-site',
      'script-here',
      'script-everywhere',
      'passed-site',
    ]);
    // An IPv4 address is the same sender when a proxy writes it as IPv6.
    const four = ['198.51.100.4', '::ffff:198.51.100.4', '::FFFF:c633:6404', '198.51.100.4'];
    const again: string[] = [];
    for (const ip of four) {
      const request = sending(site, { ticket: ticketOf(site, rule, s.deps), ip });
      again.push(word(await openDoor(request, site, rule, s.deps)));
    }
    expect(again).toEqual(['trusted', 'trusted', '429 proof_needed', '429 proof_needed']);
  });

  it('at midnight UTC an address has a second window, as admitted, not a third; the site counts on', async () => {
    const s = newStand();
    const site = newSite();
    const rule = newRule({ addressTrust: 2, perAddress: { window: 3600, max: 10 } });
    const midnight = Date.UTC(2026, 11, 24);
    const one = async () => {
      const request = sending(site, { ticket: ticketOf(site, rule, s.deps) });
      return word(await openDoor(request, site, rule, s.deps));
    };
    s.clock.at = midnight - 2_000;
    expect([await one(), await one(), await one()]).toEqual([
      'trusted',
      'trusted',
      '429 proof_needed',
    ]);
    s.clock.at = midnight + 1_000;
    expect([await one(), await one(), await one(), await one()]).toEqual([
      'trusted',
      'trusted',
      '429 proof_needed',
      '429 proof_needed',
    ]);
    const ofSite = s.counts.writes.filter((key) => counterOf(key) === 'trust-site');
    expect(ofSite).toHaveLength(4);
    expect(new Set(ofSite).size).toBe(1);
  });

  it('a flood from one address in both lanes takes proofAfter of a site’s trust and nobody’s place', async () => {
    const s = newStand();
    const [site, otherSite] = [newSite(), newSite()];
    const rule = newRule({
      addressTrust: 2,
      perAddress: { window: 600, max: 5 },
      proofAfter: 20,
    });
    const seen: Record<string, number> = {};
    for (let i = 0; i < 300; i += 1) {
      const ticket = i % 2 ? ticketOf(site, rule, s.deps) : await plainTicket(site, rule, s.deps);
      const request = sending(site, { ticket, ip: '203.0.113.66' });
      const result = word(await openDoor(request, site, rule, s.deps));
      seen[result] = (seen[result] ?? 0) + 1;
    }
    // One trusted in each lane; four more as suspect until the plain lane is full; then sums.
    expect(seen).toEqual({ trusted: 2, suspect: 4, '429 too_many': 145, '429 proof_needed': 149 });
    const site20 = s.counts.writes.filter((key) => counterOf(key) === 'trust-site');
    expect(site20).toHaveLength(2);
    // It wrote a handful of counts, not one for each sending.
    expect(s.counts.writes.length).toBeLessThan(40);
    // People at other addresses, with and without script, at this site and at another.
    for (const at of [site, otherSite]) {
      for (const ip of ['203.0.113.67', '2001:db8:9::1']) {
        const script = sending(at, { ticket: ticketOf(at, rule, s.deps), ip });
        expect(word(await openDoor(script, at, rule, s.deps))).toBe('trusted');
        const plain = sending(at, { ticket: await plainTicket(at, rule, s.deps), ip });
        expect(word(await openDoor(plain, at, rule, s.deps))).toBe('trusted');
      }
    }
  });
});

describe('P6: the sum', () => {
  it('made by the sender for a ticket whose id anybody can read proves nothing', async () => {
    const s = standNow();
    const site = newSite();
    const rule = newRule({ addressTrust: 0 });
    const ticket = ticketOf(site, rule, s.deps);
    const send = (proof: string) => openDoor(sending(site, { ticket, proof }), site, rule, s.deps);
    const real = challenged(await openDoor(sending(site, { ticket }), site, rule, s.deps));
    const make = (over: object) =>
      createChallenge({
        algorithm: 'PBKDF2/SHA-256',
        cost: 5_000,
        counter: 1,
        deriveKey,
        data: { t: idOf(ticket) as string },
        expiresAt: Math.floor(s.clock.at / 1000) + 600,
        hmacSignatureSecret: 'a-secret-of-the-sender',
        hmacKeySignatureSecret: 'another-secret-of-the-sender',
        ...over,
      });
    const own = await make({});
    const cheap = await make({ cost: 1 });
    const unsigned = await make({
      hmacSignatureSecret: undefined,
      hmacKeySignatureSecret: undefined,
    });
    const { parameters, signature } = real;
    const zeros = { counter: 0, derivedKey: `${parameters.keyPrefix}${'0'.repeat(32)}` };
    const proofs = [
      await proofOf(own),
      await proofOf(cheap),
      await proofOf(unsigned),
      // The door's own challenge with the sender's easier numbers, its signature kept.
      encoded({
        challenge: { parameters: { ...parameters, cost: 1 }, signature },
        solution: zeros,
      }),
      encoded({
        challenge: { parameters: { ...parameters, keyPrefix: '00' }, signature },
        solution: zeros,
      }),
      encoded({
        challenge: {
          parameters: { ...parameters, expiresAt: parameters.expiresAt + 1 },
          signature,
        },
        solution: zeros,
      }),
      // Unsolved: the first half of the key is in the challenge, the second is not.
      encoded({ challenge: real, solution: zeros }),
      encoded({ challenge: real, solution: { ...zeros, counter: Number.MAX_SAFE_INTEGER } }),
      encoded({ challenge: real, solution: { ...zeros, counter: 1.5 } }),
      encoded({ challenge: real }),
      encoded([real]),
    ];
    for (const proof of proofs) expect(word(await send(proof)), proof).toBe('429 proof_needed');
    // The control: solved, it passes.
    expect(word(await send(await proofOf(real)))).toBe('trusted');
  });

  it('solved once passes the door as far as the lane goes, and for no other ticket', async () => {
    const s = standNow();
    const site = newSite();
    const rule = newRule({ addressTrust: 0, perAddress: { window: 600, max: 3 } });
    const ticket = ticketOf(site, rule, s.deps);
    const asked = await openDoor(sending(site, { ticket }), site, rule, s.deps);
    const proof = await proofOf(challenged(asked));
    const other = ticketOf(site, rule, s.deps);
    const elsewhere = sending(site, { ticket: other, proof, ip: '198.51.100.7' });
    expect(word(await openDoor(elsewhere, site, rule, s.deps))).toBe('429 proof_needed');
    const seen: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      const request = sending(site, { ticket, proof, fields: { message: `other words ${i}` } });
      seen.push(word(await openDoor(request, site, rule, s.deps)));
    }
    expect(seen).toEqual(['trusted', 'trusted', 'trusted', ...Array(3).fill('429 too_many')]);
    // After its ten minutes it is none, from an address with room in its lane.
    s.clock.at += 601_000;
    const late = sending(site, { ticket, proof, ip: '198.51.100.8' });
    expect(word(await openDoor(late, site, rule, s.deps))).toBe('429 proof_needed');
  });
});

describe('P6: the sum, where the door uses the ticket up', () => {
  it('solved once passes once; the ticket of the repeat needs a sum of its own', async () => {
    const s = standNow();
    const site = newSite();
    const rule = newRule({ addressTrust: 0, usedBy: 'door' });
    const ticket = ticketOf(site, rule, s.deps);
    const send = (over: Sending) => openDoor(sending(site, over), site, rule, s.deps);
    const proof = await proofOf(challenged(await send({ ticket })));
    expect(word(await send({ ticket, proof }))).toBe('trusted');
    const second = await send({ ticket, proof, fields: { message: 'other words' } });
    expect(second).toMatchObject({ code: 'confirm', repeat: true });
    const again = confirmed(second);
    expect(read(again)[2]).toBe(idOf(ticket));
    expect(word(await send({ ticket: again, proof }))).toBe('429 proof_needed');
  });
});

describe('P7: the body', () => {
  it('of a sending a foreign page can make without asking is refused unread', async () => {
    const s = newStand();
    const site = newSite();
    let pulls = 0;
    const body = () =>
      new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            pulls += 1;
            controller.enqueue(new TextEncoder().encode('a=1&'));
            if (pulls > 20) controller.close();
          },
        },
        { highWaterMark: 0 },
      );
    const rows: [Record<string, string>, string][] = [
      [{ 'content-type': 'text/plain' }, '400 bad_request'],
      [{ 'content-type': 'multipart/form-data; boundary=x' }, '400 bad_request'],
      [{ 'content-type': 'application/x-www-form-urlencoded; charset=utf-16' }, '400 bad_request'],
      [{ 'content-encoding': 'gzip' }, '400 bad_request'],
      [{ origin: 'https://evil.test' }, '403 refused'],
      [{ origin: 'null' }, '403 refused'],
      [{ origin: 'null', referer: 'https://evil.test/www.shop.test' }, '403 refused'],
    ];
    for (const [headers, answer] of rows) {
      pulls = 0;
      const request = sending(site, { body: body(), headers });
      expect(word(await openDoor(request, site, newRule(), s.deps)), JSON.stringify(headers)).toBe(
        answer,
      );
      expect(pulls, JSON.stringify(headers)).toBe(0);
    }
    // The control: from the site's own page it is read to its end.
    expect(word(await openDoor(sending(site, { body: body() }), site, newRule(), s.deps))).toBe(
      '403 refused',
    );
    expect(pulls).toBe(21);
  });

  it('full of fields, separators or escapes is answered at once', async () => {
    const s = newStand();
    const site = newSite();
    const place = newPlace();
    const hidden = `_version=${place.versionId}&_page=${place.pageKey}&_section=${place.sectionId}`;
    const rows: [string, string][] = [
      ['a&'.repeat(32_768), '400 bad_request'],
      [`${hidden}${'&'.repeat(65_000)}`, '200 confirm'],
      [`${hidden}&a=${'%41'.repeat(21_000)}`, '200 confirm'],
      [`${hidden}&${'%41'.repeat(100)}=1`, '200 confirm'],
      [`${hidden}&${'%41'.repeat(101)}=1`, '400 bad_request'],
      [`${hidden}&a=${'+'.repeat(65_000)}`, '200 confirm'],
      [`${hidden}&a=${'%'.repeat(60_000)}`, '400 bad_request'],
    ];
    for (const [body, answer] of rows) {
      const from = performance.now();
      const result = await openDoor(sending(site, { body }), site, newRule(), s.deps);
      expect(word(result), body.slice(-12)).toBe(answer);
      expect(performance.now() - from, body.slice(-12)).toBeLessThan(1_000);
    }
  });

  it('hides neither the trap nor a NUL behind an escape, an overlong form or half a pair', async () => {
    const s = newStand();
    const site = newSite();
    const place = newPlace();
    const hidden = `_version=${place.versionId}&_page=${place.pageKey}&_section=${place.sectionId}`;
    const bytes = (...tail: number[]) =>
      Buffer.concat([Buffer.from(`${hidden}&a=`), Buffer.from(tail)]);
    const rows: [string | Buffer, string][] = [
      [`${hidden}&%5Fmore=x`, '403 refused'],
      [`${hidden}&_m%6Fre=x`, '403 refused'],
      [`${hidden}&_more=&_more=%20`, '403 refused'],
      [`${hidden}&a=%00`, '400 bad_request'],
      [`${hidden}&%00=a`, '400 bad_request'],
      [`${hidden}&a=%C0%80`, '400 bad_request'],
      [`${hidden}&a=%ED%A0%80`, '400 bad_request'],
      [`${hidden}&a=%F4%90%80%80`, '400 bad_request'],
      [bytes(0x00), '400 bad_request'],
      [bytes(0xc0, 0x80), '400 bad_request'],
      [bytes(0xed, 0xa0, 0x80), '400 bad_request'],
      [bytes(0xe2, 0x82), '400 bad_request'],
      // The control: the same form without any of it.
      [`${hidden}&a=%E2%82%AC&_more=`, '200 confirm'],
    ];
    for (const [body, answer] of rows) {
      const request = sending(site, { body: body as BodyInit });
      expect(word(await openDoor(request, site, newRule(), s.deps)), String(body)).toBe(answer);
    }
  });
});

describe('P8: the origin', () => {
  it('is the host of the site and no other, however a foreign one is written', async () => {
    const s = newStand();
    const site = newSite();
    const place = newPlace();
    const there = 'https://www.shop.test';
    const rows: [string, { origin?: string; referer?: string }, boolean][] = [
      ['the page', { origin: there }, true],
      ['upper case', { origin: 'HTTPS://WWW.SHOP.TEST' }, true],
      ['no Origin, as old browsers', { referer: `${there}/contact?x=1` }, true],
      ['Origin null with the Referer', { origin: 'null', referer: `${there}/contact` }, true],
      ['a privacy tool that takes the Referer', { origin: there, referer: '' }, true],
      // Read by the door as the same host: `isFromHost` says so for ports, the scheme is not asked.
      ['another port', { origin: `${there}:8443` }, true],
      ['http', { origin: 'http://www.shop.test' }, true],
      ['neither header', {}, false],
      ['Origin null alone', { origin: 'null' }, false],
      [
        'Origin null, foreign Referer',
        { origin: 'null', referer: `https://evil.test/${there}` },
        false,
      ],
      ['foreign Origin, own Referer', { origin: 'https://evil.test', referer: `${there}/` }, false],
      ['the host as user name', { origin: 'https://www.shop.test@evil.test' }, false],
      [
        'the host as user name and password',
        { origin: 'https://www.shop.test:443@evil.test' },
        false,
      ],
      ['a final dot', { origin: 'https://www.shop.test.' }, false],
      ['a look-alike', { origin: 'https://www.xn--shp-fmc.test' }, false],
      ['a subdomain', { origin: 'https://a.www.shop.test' }, false],
      ['the parent', { origin: 'https://shop.test' }, false],
      ['the host as a prefix', { origin: 'https://www.shop.test.evil.test' }, false],
      ['the host as a suffix', { origin: 'https://evilwww.shop.test' }, false],
      ['two origins', { origin: `${there}, https://evil.test` }, false],
      ['the host in the path', { origin: `https://evil.test/${there}` }, false],
      ['the host in the query', { referer: `https://evil.test/?u=${there}` }, false],
      ['another scheme', { origin: 'ftp://www.shop.test' }, false],
      ['a file', { origin: 'file://www.shop.test/' }, false],
      ['an address', { origin: 'https://203.0.113.7' }, false],
      ['no scheme', { origin: 'www.shop.test' }, false],
    ];
    for (const [name, headers, taken] of rows) {
      const request = sending(site, { place });
      request.headers.delete('origin');
      for (const [header, value] of Object.entries(headers)) {
        if (value !== '') request.headers.set(header, value);
      }
      const result = await openDoor(request, site, newRule(), s.deps);
      expect(word(result), name).toBe(taken ? '200 confirm' : '403 refused');
    }
    // A site whose host names a port is that port only.
    const local = newSite({ host: 'localhost:3000' });
    for (const [origin, answer] of [
      ['http://localhost:3000', '200 confirm'],
      ['http://localhost:3001', '403 refused'],
      ['http://localhost', '403 refused'],
    ] as const) {
      const request = sending(local, { place, headers: { origin } });
      expect(word(await openDoor(request, local, newRule(), s.deps)), origin).toBe(answer);
    }
  });
});

describe('P9: the key', () => {
  it('and every key made of it are in no answer, no error, no counter and no log line', async () => {
    const said = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => {}),
    );
    const s = standNow();
    const site = newSite();
    const place = newPlace();
    const rule = newRule({ addressTrust: 1, perAddress: { window: 600, max: 2 } });
    const texts: string[] = [];
    const note = (value: unknown): void => {
      if (value instanceof Response) return void texts.push(JSON.stringify([...value.headers]));
      texts.push(
        value instanceof Error ? `${value.message}\n${value.stack}` : JSON.stringify(value),
      );
    };
    const open = async (over: Sending, deps: DoorDeps = s.deps) => {
      const result = await openDoor(sending(site, over), site, rule, deps);
      note(result);
      if (!result.ok) {
        const answer = doorRefusal(result);
        note(answer);
        texts.push(await answer.text());
      }
      return result;
    };
    await open({ place });
    await open({ ticket: 'v2.e30.AAAA', place });
    await open({ ticket: ticketOf(site, rule, s.deps, 100) });
    await open({ ticket: ticketOf(site, rule, s.deps) });
    const asked = await open({ ticket: ticketOf(site, rule, s.deps) });
    await open({ ticket: ticketOf(site, rule, s.deps), proof: await proofOf(challenged(asked)) });
    await open({ ticket: ticketOf(site, rule, s.deps), proof: encoded({ challenge: null }) });
    await open({ ticket: await plainTicket(site, rule, s.deps) });
    await open({ ticket: await plainTicket(site, rule, s.deps) });
    await open({ fields: { _more: 'x' } });
    await open({ body: 'a=%' });
    await open(
      { place },
      {
        env: { SITES_SIGNING_KEY: KEY.slice(0, 31) } as NodeJS.ProcessEnv,
        ...lists,
      },
    );
    note(
      await ticketAnswer(
        new Request('https://www.shop.test/_s/ticket?version=x'),
        site,
        s.deps,
      ).text(),
    );
    await openDoor(sending(site, {}), site, { ...rule, name: 'Not A Name' }, s.deps).catch(note);
    await openDoor(sending(site, {}), site, { ...rule, addressTrust: 99 }, s.deps).catch(note);
    const spent = sending(site, {});
    await spent.text();
    await openDoor(spent, site, rule, s.deps).catch(note);
    try {
      makeTicket(site, { ...place, pageKey: '' }, rule.name, s.deps);
    } catch (error) {
      note(error);
    }
    const failing = { ...s.deps, count: () => Promise.reject(new Error('the database is away')) };
    await openDoor(
      sending(site, { ticket: ticketOf(site, rule, s.deps) }),
      site,
      rule,
      failing,
    ).catch(note);
    texts.push(...s.counts.writes);
    for (const spy of said) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
    expect(texts.length).toBeGreaterThan(30);

    const keys = doorKeys(env);
    if (keys === null) throw new Error('the door is closed');
    const made = [
      keys.ticket,
      keys.digest,
      keys.address(s.clock.at),
      keys.address(s.clock.at - 24 * HOUR),
      counterKey(env),
    ];
    const secrets = [
      KEY,
      Buffer.from(KEY).toString('base64'),
      Buffer.from(KEY).toString('hex'),
      keys.proof,
      keys.proofKey,
      ...made.flatMap((key) => [
        key.toString('hex'),
        key.toString('base64'),
        key.toString('base64url'),
      ]),
      site.tenantId,
      site.siteId,
      '203.0.113.7',
    ];
    const all = texts.join('\n');
    for (const secret of secrets) expect(all).not.toContain(secret);
    // Half a key is as bad: no 16 characters in a row of any of them either.
    for (const secret of secrets.slice(0, 5)) {
      for (let i = 0; i + 16 <= secret.length; i += 8)
        expect(all).not.toContain(secret.slice(i, i + 16));
    }
  });
});
