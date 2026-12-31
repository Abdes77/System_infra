// Tickets (`sites/door/ticket.ts`, `keys.ts`; Q45.1802, Q45.1805): what they hold, for whom and
// how long they hold, the place they name, and the key they need.
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import { askAgain, doorState, makeTicket, ticketPlace } from '../../../src/sites/door/index.ts';
import { doorKeys } from '../../../src/sites/door/keys.ts';
import { readTicket } from '../../../src/sites/door/ticket.ts';
import { env, KEY, lists, NOON, newPlace, newRule, newSite } from './support.ts';

const keysOf = (from: NodeJS.ProcessEnv = env) => {
  const keys = doorKeys(from);
  if (keys === null) throw new Error('no keys');
  return keys;
};
const at = (ms: number) => ({ env, ...lists, now: () => ms });
const site = newSite();
const place = newPlace();
const door = newRule().name;
const make = (ms = NOON): string => makeTicket(site, place, door, at(ms)) ?? '';
const read = (text: string | undefined, ms = NOON + 5_000, from = site) =>
  readTicket(keysOf(), from, door, text, ms);

describe('a ticket', () => {
  it('names its kind, an own id, its time and its place, and nothing secret', () => {
    const ticket = make();
    expect(ticket).toMatch(/^v2\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
    const id = read(ticket)?.id;
    expect(read(ticket)).toEqual({
      kind: 'script',
      id: expect.any(String),
      command: id,
      door,
      issuedAt: NOON,
      place,
      young: false,
    });
    expect(read(make())?.id).not.toBe(read(ticket)?.id);
    const [, payload = '', mac = ''] = ticket.split('.');
    const shown = [ticket, ...[payload, mac].map((p) => Buffer.from(p, 'base64url').toString())];
    for (const secret of [KEY, site.tenantId, site.siteId, site.host]) {
      for (const text of shown) expect(text).not.toContain(secret);
    }
  });

  it('is at most 1,024 characters for the longest place, and a longer one is not read', () => {
    const longDoor = newRule({ name: 'd'.repeat(40) }).name;
    const long = { ...place, pageKey: 'p'.repeat(80), sectionId: 's'.repeat(80) };
    const ticket = makeTicket(site, long, longDoor, at(NOON)) ?? '';
    expect(ticket.length).toBeLessThanOrEqual(1024);
    expect(readTicket(keysOf(), site, longDoor, ticket, NOON + 5_000)?.place).toEqual(long);
    expect(read(`v2.${'a'.repeat(1024)}.${'a'.repeat(43)}`)).toBeNull();
  });

  it('holds from 2 seconds to 24 hours', () => {
    const ticket = make();
    const day = 24 * 60 * 60 * 1000;
    expect(read(ticket, NOON + 1_999)?.young).toBe(true);
    expect(read(ticket, NOON + 2_000)?.young).toBe(false);
    expect(read(ticket, NOON + day)?.young).toBe(false);
    expect(read(ticket, NOON + day + 1)).toBeNull();
  });

  it('holds for its own tenant and site only, and only under its own key', () => {
    const ticket = make();
    expect(read(ticket, undefined, { ...site, siteId: newId() })).toBeNull();
    expect(read(ticket, undefined, { ...site, tenantId: newId() })).toBeNull();
    // Tenant and site swapped are two other names.
    const swapped = { ...site, tenantId: site.siteId, siteId: site.tenantId };
    expect(read(ticket, undefined, swapped)).toBeNull();
    const later = keysOf({ SITES_SIGNING_KEY: `${KEY}-next` } as NodeJS.ProcessEnv);
    expect(readTicket(later, site, door, ticket, NOON + 5_000)).toBeNull();
  });

  it('is refused with any character changed, parts of another ticket or parts missing', () => {
    const ticket = make();
    for (let i = 0; i < ticket.length; i += 1) {
      const other = ticket[i] === 'A' ? 'B' : 'A';
      expect(read(ticket.slice(0, i) + other + ticket.slice(i + 1)), String(i)).toBeNull();
    }
    const [a, b] = [ticket.split('.'), make(NOON - 60_000).split('.')];
    expect(read([a[0], b[1], a[2]].join('.'))).toBeNull();
    expect(read([a[0], a[1], b[2]].join('.'))).toBeNull();
    for (const text of [undefined, '', '.', '..', 'v2..', `${ticket}.x`, `${ticket}=`]) {
      expect(read(text), String(text)).toBeNull();
    }
    expect(read(ticket)).not.toBeNull();
  });
});

describe('a place', () => {
  it('is a lower-case UUID and two short keys', () => {
    expect(ticketPlace({ ...place, more: 1 } as never)).toEqual(place);
    const bad = [
      {},
      { ...place, versionId: place.versionId.toUpperCase() },
      { ...place, versionId: `${place.versionId}\n` },
      { ...place, versionId: [place.versionId] },
      { ...place, pageKey: '' },
      { ...place, pageKey: 'a b' },
      { ...place, pageKey: 'x'.repeat(81) },
      { ...place, sectionId: 'ä' },
      { ...place, sectionId: 'a/b' },
    ];
    for (const values of bad) {
      expect(ticketPlace(values), JSON.stringify(values)).toBeNull();
      expect(() => makeTicket(site, values as never, door, at(NOON))).toThrow(TypeError);
    }
  });
});

describe('the key', () => {
  const states: [string, string | undefined, 'open' | 'door_closed'][] = [
    ['missing', undefined, 'door_closed'],
    ['empty', '', 'door_closed'],
    ['blank', ' '.repeat(64), 'door_closed'],
    ['short', 'k'.repeat(31), 'door_closed'],
    ['short with blanks around it', ` ${'k'.repeat(31)} `, 'door_closed'],
    ['long enough', 'k'.repeat(32), 'open'],
  ];
  it.each(states)('%s', (_name, key, state) => {
    const from = { SITES_SIGNING_KEY: key } as NodeJS.ProcessEnv;
    expect(doorState(from)).toBe(state);
    const ticket = makeTicket(site, place, door, { env: from, ...lists });
    expect(ticket === null).toBe(state === 'door_closed');
    const ticketAgain = askAgain(
      site,
      {
        ticket: { ...place, id: newId(), command: newId(), door, digest: '0'.repeat(32) },
        body: { a: ['1'] },
      },
      { env: from },
    );
    expect(ticketAgain).toMatchObject({ code: 'confirm', body: { a: ['1'] } });
    expect(ticketAgain.ticket === '').toBe(state === 'door_closed');
  });

  it('gives different bytes for every purpose and day, the same with blanks around it', () => {
    const keys = keysOf();
    const proofs = [keys.proof, keys.proofKey].map((text) => Buffer.from(text, 'hex'));
    const days = [keys.address(NOON), keys.address(NOON + 86_400_000)];
    const all = [keys.ticket, keys.digest, ...proofs, ...days];
    expect(new Set(all.map((k) => k.toString('hex'))).size).toBe(6);
    expect(all.every((k) => k.length === 32 && !k.toString().includes(KEY))).toBe(true);
    const padded = keysOf({ SITES_SIGNING_KEY: ` ${KEY}\n` } as NodeJS.ProcessEnv);
    expect(padded.ticket).toEqual(keys.ticket);
  });
});
