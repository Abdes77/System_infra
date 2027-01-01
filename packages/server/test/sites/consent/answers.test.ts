// `giveAnswer` and the numbers (step TWS3S05, packages/server/src/sites/consent/answers.ts;
// autobuild/SPEC.md Q45.304): what each answer leaves in the rows, in the audit row, the event and
// the log of commands; what a new visitor keeps of the address; what runs with a yes; that an answer
// of somebody known changes the row and its token stays; and what a network may use of the numbers.
import { createHash } from 'node:crypto';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type GivenAnswer,
  giveAnswer,
  NEW_VISITORS,
  REFUSALS,
  roomForRefusal,
  roomForVisitor,
} from '../../../src/sites/consent/answers.ts';
import { onConsent } from '../../../src/sites/consent/given.ts';
import { visitorToken } from '../../../src/sites/consent/visitors.ts';
import { DOOR_RULES } from '../../../src/sites/door/index.ts';
import { onConsentBack, recordSiteOutcome, registerSites } from '../../../src/sites/index.ts';
import { inChange, outcome, outcomesOf } from '../seams-support.ts';
import { type Online, SITES } from '../serve-support.ts';
import { removeSiteNames } from '../support.ts';
import {
  consentsAt,
  countsInMemory,
  KEY,
  keepingSite,
  tracesAt,
  visitorsAt,
} from './answers-support.ts';
import { addVisitor, dropVisitor } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

let site: Online;
const ran: unknown[] = [];
const fail = { next: false };
beforeAll(async () => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  vi.stubEnv('SITES_SIGNING_KEY', KEY);
  registerSites();
  onConsent('b-test', async (_tx, given) => void ran.push(given));
  onConsent('a-test', async () => {
    ran.push('first');
    if (fail.next) throw new Error('the draw failed');
  });
  site = await keepingSite();
});
afterAll(async () => {
  await removeSiteNames();
  await purgeTenant(site.t.tenantId);
});

const NOW = new Date('2027-01-01T10:20:30.000Z');
const ref = () => ({ tenantId: site.t.tenantId, siteId: site.siteId, host: site.host });
const ticketOf = (command = newId(), digest = 'd'.repeat(32)) => ({
  id: newId(),
  command,
  door: 'consent',
  digest,
  versionId: site.versionId,
  pageKey: 'home',
  sectionId: 'consent',
});
const input = (over: Partial<GivenAnswer> = {}): GivenAnswer => ({
  site: ref(),
  ticket: ticketOf(),
  visitor: null,
  what: 'all',
  basis: 'yes',
  scripted: true,
  mayAdd: true,
  language: 'sv',
  fresh: false,
  from: null,
  ref: null,
  country: 'SE',
  now: NOW,
  ...over,
});
const give = (given: GivenAnswer) => giveAnswer(getTenantDb(site.t.tenantId), given);
const visitorOf = async (token: string | null) => {
  const hash = createHash('sha256')
    .update(token ?? '')
    .digest('hex');
  return (await visitorsAt(site)).find((row) => row.token_hash === hash);
};
const said = (what: string, basis: string) => ({ wording: 1, day: '20270101', what, basis });

describe('a new visitor', () => {
  it('is made with its proof, and what runs with a yes runs once, in order, in the change', async () => {
    ran.length = 0;
    const given = input({ fresh: true, from: '/?utm_source=x&gclid=g1' });
    const result = await give(given);
    const token = visitorToken(ref(), given.ticket.command);
    expect(result).toEqual({ state: 'given', answer: said('all', 'yes'), token });
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const row = await visitorOf(token);
    expect(row).toMatchObject({ basis: 'yes', scripted: true, marketing: true, country: 'SE' });
    expect((await consentsAt(site)).at(-1)).toMatchObject({
      visitor_id: row?.id,
      basis: 'yes',
      statistics: true,
      marketing: true,
      wording: 1,
      language: 'sv',
      country: 'SE',
    });
    expect(ran).toEqual([
      'first',
      {
        visitor: { id: row?.id, marketing: true, landingUrl: '/?utm_source=x&gclid=g1' },
        siteId: site.siteId,
        versionId: site.versionId,
        pageKey: 'home',
        fresh: true,
      },
    ]);
    // The list fails: nothing of the answer stays, and the same ticket may be sent again.
    fail.next = true;
    const second = input({ basis: 'not_asked' });
    await expect(give(second)).rejects.toThrow('the draw failed');
    fail.next = false;
    expect(await visitorOf(visitorToken(ref(), second.ticket.command))).toBeUndefined();
    expect(await give(second)).toMatchObject({ state: 'given', answer: said('all', 'unasked') });
  });

  it('keeps of the address what the answer allows, and never another site’s', async () => {
    const long = `/${'p'.repeat(1_990)}?utm_source=x&gclid=1`;
    const cases: [string | null, string | null, string | null][] = [
      // what was sent, with advertising, with statistics alone
      ['/a?utm_source=x&gclid=1&q=me', '/a?utm_source=x&gclid=1&q=me', '/a?utm_source=x'],
      ['/a#frag', '/a', '/a'],
      ['//evil.example.test/a?gclid=1', null, null],
      ['https://evil.example.test/a', null, null],
      ['javascript:alert(1)', null, null],
      ['https://', null, null],
      [long, `/${'p'.repeat(1_990)}`, `/${'p'.repeat(1_990)}`],
      [null, null, null],
    ];
    for (const [from, whole, cut] of cases) {
      for (const [what, landing] of [
        ['all', whole],
        ['stats', cut],
      ] as const) {
        const result = await give(input({ what, from }));
        const row = await visitorOf(result.state === 'given' ? result.token : null);
        expect([row?.landing, row?.marketing], `${what} ${from?.slice(0, 40)}`).toEqual([
          landing,
          what === 'all',
        ]);
      }
    }
  });

  it('keeps the host of the address that led here, never its path, and not our own', async () => {
    const cases: [string, string | null][] = [
      ['https://www.Search.example.test/find?q=secret', 'www.search.example.test'],
      [`https://${site.host}/kontakt`, null],
      ['android-app://com.example', null],
      ['not an address', null],
      // No address of anybody's network is kept, not even as the one that led here.
      ['http://192.0.2.7:8080/list', null],
      ['http://[2001:db8::7]/list', null],
      ['http://3221225991/list', null],
      [`https://${'a'.repeat(260)}.example.test/`, null],
    ];
    for (const [from, host] of cases) {
      const result = await give(input({ what: 'stats', ref: from }));
      const row = await visitorOf(result.state === 'given' ? result.token : null);
      expect(row?.referrer_host ?? null, from.slice(0, 50)).toBe(host);
    }
  });

  it('is not added where none may be: nothing is stored, and the ticket may come again', async () => {
    const before = [await visitorsAt(site), await consentsAt(site), await tracesAt(site)];
    const given = input({ mayAdd: false });
    expect(await give(given)).toEqual({ state: 'full' });
    expect([await visitorsAt(site), await consentsAt(site), await tracesAt(site)]).toEqual(before);
    expect(await give({ ...given, mayAdd: true })).toMatchObject({ state: 'given' });
    // What is there already needs no room.
    expect(await give(given)).toMatchObject({ state: 'given', answer: said('all', 'yes') });
  });
});

describe('a refusal', () => {
  it('without a visitor is one row that names nobody, and no token', async () => {
    for (const basis of ['no', 'signal'] as const) {
      const before = (await visitorsAt(site)).length;
      const result = await give(input({ what: 'none', basis }));
      expect(result).toEqual({ state: 'given', answer: said('none', 'no'), token: null });
      expect((await consentsAt(site)).at(-1)).toMatchObject({
        visitor_id: null,
        basis,
        statistics: false,
        marketing: false,
      });
      expect((await visitorsAt(site)).length).toBe(before);
    }
  });

  it('above the number is answered all the same, and nothing is written', async () => {
    const before = [await consentsAt(site), await tracesAt(site)];
    expect(await give(input({ what: 'none', basis: 'no', mayAdd: false }))).toEqual({
      state: 'given',
      answer: said('none', 'no'),
      token: null,
    });
    expect([await consentsAt(site), await tracesAt(site)]).toEqual(before);
  });

  it('above the number too, with the ticket of a yes, takes that visitor back and is asked again', async () => {
    const yes = input();
    const given = await give(yes);
    const made = await visitorOf(given.state === 'given' ? given.token : null);
    const ticket = { ...yes.ticket, digest: 'e'.repeat(32) };
    const no = input({ ticket, what: 'none', basis: 'no', mayAdd: false });
    expect(await give(no)).toEqual({ state: 'reused' });
    expect((await visitorsAt(site)).map(({ id }) => id)).not.toContain(made?.id);
    expect((await consentsAt(site)).at(-1)).toMatchObject({ visitor_id: made?.id, basis: 'no' });
    // Once more: nobody is there, and nothing is written.
    const before = [await visitorsAt(site), await consentsAt(site), await tracesAt(site)];
    expect(await give(no)).toEqual({ state: 'reused' });
    expect([await visitorsAt(site), await consentsAt(site), await tracesAt(site)]).toEqual(before);
  });

  it('that is a yes, and a yes that is none, is the caller’s mistake', async () => {
    await expect(give(input({ what: 'none' }))).rejects.toThrow(TypeError);
    await expect(give(input({ basis: 'signal' }))).rejects.toThrow(TypeError);
  });
});

describe('somebody known', () => {
  const rowOf = async (id: string) => (await visitorsAt(site)).find((row) => row.id === id);

  it('changes the row and adds a proof; the token stays', async () => {
    const { id, token } = await addVisitor(site.t, site.siteId, { marketing: false });
    const before = await rowOf(id);
    const first = input({ visitor: { id }, basis: 'yes_over_signal' });
    const answered = { state: 'given', answer: said('all', 'over'), token: null };
    expect(await give(first)).toEqual(answered);
    expect(await rowOf(id)).toEqual({ ...before, basis: 'yes_over_signal', marketing: true });
    expect((await visitorOf(token))?.id).toBe(id);
    expect((await consentsAt(site)).at(-1)).toMatchObject({ visitor_id: id, marketing: true });
    // The same words again: the first answer, and nothing written.
    const proofs = (await consentsAt(site)).length;
    expect(await give(first)).toEqual(answered);
    expect((await consentsAt(site)).length).toBe(proofs);
  });

  it('above the number of changes: nothing is written, but for what ends advertising', async () => {
    const { id } = await addVisitor(site.t, site.siteId);
    const before = [await rowOf(id), await consentsAt(site), await tracesAt(site)];
    for (const over of [{}, { basis: 'not_asked' }, { basis: 'yes_over_signal' }] as const) {
      expect(await give(input({ visitor: { id }, mayAdd: false, ...over }))).toEqual({
        state: 'full',
      });
    }
    expect([await rowOf(id), await consentsAt(site), await tracesAt(site)]).toEqual(before);
    const ends = () => give(input({ visitor: { id }, mayAdd: false, what: 'stats' }));
    expect(await ends()).toEqual({ state: 'given', answer: said('stats', 'yes'), token: null });
    expect(await rowOf(id)).toMatchObject({ marketing: false });
    // It has ended: the same again is a change like any other.
    expect(await ends()).toEqual({ state: 'full' });
  });

  it('who ends advertising ends it wherever a trace is kept', async () => {
    const { id } = await addVisitor(site.t, site.siteId, { landing: '/a?utm_source=x&gclid=1' });
    const made = { siteId: site.siteId, versionId: site.versionId, approvalId: site.approvalId };
    await inChange(site.t, (tx) =>
      recordSiteOutcome(
        tx,
        outcome(made, { visitorId: id, consent: 'granted', landingUrl: '/a?gclid=1' }),
      ),
    );
    await give(input({ visitor: { id }, what: 'stats' }));
    expect(await rowOf(id)).toMatchObject({ marketing: false, landing: '/a?utm_source=x' });
    expect((await outcomesOf(site.t)).filter((row) => row.visitor_id === id)).toMatchObject([
      { consent: 'denied', landing: '/a' },
    ]);
  });

  it('and not asked never adds to what was allowed', async () => {
    for (const marketing of [true, false]) {
      const { id } = await addVisitor(site.t, site.siteId, { marketing });
      const what = marketing ? 'all' : 'stats';
      expect(await give(input({ visitor: { id }, basis: 'not_asked' }))).toMatchObject({
        answer: said(what, 'unasked'),
        token: null,
      });
      expect(await rowOf(id)).toMatchObject({ basis: 'not_asked', marketing });
    }
  });

  it('who is gone by then gets the refusal, and nothing is written', async () => {
    const { id } = await addVisitor(site.t, site.siteId);
    await dropVisitor(site.t, id);
    const before = await tracesAt(site);
    expect(await give(input({ visitor: { id } }))).toEqual({
      state: 'given',
      answer: said('none', 'no'),
      token: null,
    });
    expect(await tracesAt(site)).toEqual(before);
  });
});

describe('what stays behind', () => {
  it('the audit row, the event and the command of each answer hold ids and codes alone', async () => {
    const known = await addVisitor(site.t, site.siteId);
    const words = { from: '/secret-path?gclid=secret-click', ref: 'https://secret.example.test/' };
    const cases: [GivenAnswer, string, string][] = [
      [input(words), 'all', 'yes'],
      [input({ ...words, what: 'stats', basis: 'yes_over_signal' }), 'stats', 'yes_over_signal'],
      [input({ ...words, basis: 'not_asked', country: 'US' }), 'all', 'not_asked'],
      [input({ ...words, visitor: known, what: 'stats' }), 'stats', 'yes'],
      [input({ ...words, what: 'none', basis: 'no' }), 'none', 'no'],
      [input({ ...words, what: 'none', basis: 'signal' }), 'none', 'signal'],
    ];
    for (const [given, what, basis] of cases) {
      const before = await tracesAt(site);
      const result = await give(given);
      const after = await tracesAt(site);
      const consentId = (await consentsAt(site))
        .map(({ id }) => id)
        .sort()
        .at(-1);
      const fresh = <T>(rows: T[], old: T[]) => rows.slice(old.length);
      expect(fresh(after.audit, before.audit)).toEqual([
        {
          tenant_id: site.t.tenantId,
          id: expect.any(String),
          at: expect.any(Date),
          actor_user_id: null,
          actor_staff_id: null,
          action: 'site.consent',
          object_kind: 'site',
          object_id: site.siteId,
          detail: { consentId, what, basis },
          request_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        },
      ]);
      expect(fresh(after.events, before.events)).toMatchObject([
        { topic: 'site.consent', payload: { siteId: site.siteId, consentId, what, basis } },
      ]);
      expect(Object.keys((after.events.at(-1)?.payload ?? {}) as object).sort()).toEqual([
        'basis',
        'consentId',
        'siteId',
        'what',
      ]);
      const command = after.commands.find((row) => row.command_id === given.ticket.command);
      expect(command).toEqual({
        tenant_id: site.t.tenantId,
        command_id: given.ticket.command,
        actor_user_id: null,
        actor_staff_id: null,
        actor_principal: null,
        action: 'site.consent',
        object_kind: 'site.sending',
        object_id: `${site.siteId}:${given.ticket.digest}`,
        result: null,
        created_at: expect.any(Date),
      });
      // Nor anywhere else in them: the visitor, the token, its hash, a word of the sender.
      const all = JSON.stringify([
        fresh(after.audit, before.audit),
        fresh(after.events, before.events),
        command,
      ]);
      const token = result.state === 'given' ? result.token : null;
      const row = given.visitor
        ? { id: known.id, token_hash: known.token }
        : await visitorOf(token);
      for (const secret of [row?.id, row?.token_hash, token, 'secret', 'US', 'SE"', 'home']) {
        if (secret) expect(all.includes(secret), `${what} ${basis}: ${secret}`).toBe(false);
      }
    }
  });
});

describe('the numbers', () => {
  const ipv6 = '2001:db8:7:1234::1';
  const person = '198.51.100.9';

  it('no single network can use up those of the site or of the company', () => {
    for (const name of ['consent', 'unasked']) {
      const rule = DOOR_RULES.find((line) => line.name === name);
      if (!rule) throw new Error(`no rule ${name}`);
      // What the door lets one /48 have above half: 25 addresses' worth, or a third of the site's.
      const block = Math.min(25 * rule.perAddress.max, Math.floor(rule.perSite.max / 3));
      expect(rule.perSite.max / 2 + block).toBeLessThan(NEW_VISITORS.site.max);
      // Across the end of a window of the door: two of ours for a network lie in one of the site.
      expect(NEW_VISITORS.block.window).toBe(NEW_VISITORS.site.window);
      expect(2 * NEW_VISITORS.block.max).toBeLessThan(NEW_VISITORS.site.max);
    }
    expect(NEW_VISITORS.site.max).toBeLessThan(NEW_VISITORS.tenant.max);
  });

  it('each holds to the last one, and a number that is full takes none from the wider ones', async () => {
    const { tenantId, siteId } = ref();
    for (const kind of ['yes', 'unasked'] as const) {
      const keys = {
        block: `consent-new:${kind}:block:${tenantId}:2001:db8:7::/48`,
        site: `consent-new:${kind}:site:${tenantId}:${siteId}`,
        tenant: `consent-new:${kind}:tenant:${tenantId}`,
      };
      const order = ['block', 'site', 'tenant'] as const;
      for (const [at, part] of order.entries()) {
        const counts = countsInMemory();
        counts.rows.set(keys[part], NEW_VISITORS[part].max - 1);
        const ask = () => roomForVisitor(ref(), kind, ipv6, { count: counts.count });
        expect([await ask(), await ask(), await ask()], part).toEqual([true, false, false]);
        for (const wider of order.slice(at + 1)) expect(counts.rows.get(keys[wider])).toBe(1);
        // The other kind has numbers of its own.
        const other = kind === 'yes' ? 'unasked' : 'yes';
        expect(await roomForVisitor(ref(), other, ipv6, { count: counts.count })).toBe(true);
        // Another network is held by what it shares alone.
        expect(await roomForVisitor(ref(), kind, person, { count: counts.count })).toBe(
          part === 'block',
        );
      }
    }
    const counts = countsInMemory();
    counts.rows.set(`consent-no:${tenantId}:${siteId}`, REFUSALS.max - 1);
    const ask = () => roomForRefusal(ref(), { count: counts.count });
    expect([await ask(), await ask()]).toEqual([true, false]);
  });
});

// Used by the case on advertising: the list of this process is the product's.
it('the list of whoever keeps a trace is the one of the product', () => {
  expect(() => onConsentBack('outcomes', async () => {})).toThrow(TypeError);
});
