// K1, the door of the websites (docs/design/part-45.md section 13; TWS18S01): one ticket is one
// stored change, in the tenant and at the site it was made for and nowhere else. `receive` is a
// caller as the head of `sites/door/index.ts` asks for: it claims the ticket inside its
// `commitChange`, gives a repeat the first answer and asks again for other words. Two tenants,
// A with two sites. In A a ticket of B, a ticket of A's other site and an altered one store
// nothing; the same words twice, one after the other and at once, are one stored change with one
// answer; other words with a used ticket store nothing, tell nothing and pass with the new
// ticket. At an endpoint `usedBy: 'door'` (`noteOnce` of ../sites/door/drivers.ts) a double press,
// eight at once and a crash between ticket and effect leave one row. A sum solved for a ticket of one tenant does nothing at the other. B's rows are the same before and after every case.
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
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { TestTenant } from '../../../db/src/contract.ts';
import {
  askAgain,
  type Confirm,
  type DoorResult,
  openDoor,
  type SiteRef,
} from '../../src/sites/door/index.ts';
import { notedAt, noteOnce } from '../sites/door/drivers.ts';
import {
  challenged,
  confirmed,
  env,
  lists,
  newPlace,
  newRule,
  proofOf,
  type Sending,
  sending,
  ticketOf,
} from '../sites/door/support.ts';

const ACTION = 'site.sending';
const deps = { env, ...lists };
/** Plenty of room: the counters are not what is tested here. */
const roomy = { perAddress: { window: 600, max: 500 }, addressTrust: 500 };
const rule = newRule({ ...roomy, usedBy: 'caller' });
const place = newPlace();

/** The first sending of these words was stored; the transaction of this one rolls back. */
class Replay extends Error {
  constructor(readonly storedId: string) {
    super('the ticket was used with the same words');
  }
}
type Answer = { stored: string } | Exclude<DoorResult, { ok: true }> | Confirm;

/** A public endpoint as the door asks for it. */
async function receive(site: SiteRef, request: Request, limits = rule): Promise<Answer> {
  const sent = await openDoor(request, site, limits, deps);
  if (!sent.ok) return sent;
  const { ticket, body } = sent;
  const id = newId();
  const actor = { userId: null, staffId: null, requestId: `door-test-${id}` };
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
    events: () => [{ topic: 'doortest.sent', payload: { id, words: { ...body } as never } }],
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
let otherSiteA: SiteRef;
let siteB: SiteRef;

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
/** The stored words of A, and that each has its claim, its audit row and its event. */
async function storedInA(): Promise<{ id: string; message: string }[]> {
  const { command_log = [], audit_log = [], outbox = [] } = await rowsOf(a);
  const own = <T>(rows: string[], mark: string): T[] =>
    rows.filter((row) => row.includes(mark)).map((row) => JSON.parse(row));
  const events = own<{ payload: { id: string; words: { message: string[] } } }>(
    outbox,
    'doortest.sent',
  );
  expect(own(command_log, ACTION)).toHaveLength(events.length);
  expect(own(audit_log, ACTION)).toHaveLength(events.length);
  return events.map(({ payload }) => ({
    id: payload.id,
    message: payload.words.message.join('|'),
  }));
}
const say = (message: string, ticket: string, over: Sending = {}) =>
  sending(siteA, { fields: { message }, ticket, place, ...over });
/** The ticket of an answer that asks again. */
const ticketIn = (answer: Answer): string => {
  if ('stored' in answer) throw new Error('stored, not asked again');
  return confirmed(answer);
};
const wait = (ms: number) => new Promise((go) => setTimeout(go, ms));

let beforeA: { id: string; message: string }[];
let beforeB: Record<string, string[]>;

beforeAll(async () => {
  [a, b] = await Promise.all([createTestTenant(), createTestTenant()]);
  siteA = { tenantId: a.tenantId, siteId: newId(), host: 'www.a.test' };
  // The same host in all three, so that the ticket is what tells them apart.
  otherSiteA = { ...siteA, siteId: newId() };
  siteB = { ...siteA, tenantId: b.tenantId };
  // B has a sending of its own.
  const own = sending(siteB, { ticket: ticketOf(siteB, rule, deps, 5_000, place) });
  expect(await receive(siteB, own)).toEqual({ stored: expect.any(String) });
});
afterAll(async () => {
  await Promise.all([a, b].map((tenant) => tenant && purgeTenant(tenant.tenantId)));
});
beforeEach(async () => {
  [beforeA, beforeB] = [await storedInA(), await rowsOf(b)];
  expect(beforeB.command_log).toHaveLength(1);
});
afterEach(async () => {
  expect(await rowsOf(b)).toEqual(beforeB);
});

describe('a ticket at a site it was not made for', () => {
  it('of another tenant, of another site of the tenant or altered stores nothing', async () => {
    const good = ticketOf(siteA, rule, deps, 5_000, place);
    const [version, payload = '', mac] = good.split('.');
    const values = JSON.parse(Buffer.from(payload, 'base64url').toString()) as unknown[];
    const altered = values.with(1, newId());
    const madeUp = Buffer.from(JSON.stringify(altered)).toString('base64url');
    for (const ticket of [
      ticketOf(siteB, rule, deps, 5_000, place),
      ticketOf(otherSiteA, rule, deps, 5_000, place),
      [version, madeUp, mac].join('.'),
      `${good.slice(0, -4)}${good.endsWith('AAAA') ? 'BBBB' : 'AAAA'}`,
    ]) {
      const answer = await receive(siteA, say('from elsewhere', ticket));
      expect(answer).toMatchObject({ code: 'confirm', body: { message: ['from elsewhere'] } });
    }
    expect(await storedInA()).toEqual(beforeA);
    // The control: the ticket of this site stores.
    const { stored } = (await receive(siteA, say('from here', good))) as { stored: string };
    expect(await storedInA()).toContainEqual({ id: stored, message: 'from here' });
  });
});

describe('one ticket', () => {
  it('with the same words twice is one stored change with the same answer', async () => {
    const ticket = ticketOf(siteA, rule, deps, 5_000, place);
    const first = await receive(siteA, say('once', ticket));
    const second = await receive(siteA, say('once', ticket));
    expect(first).toEqual({ stored: expect.any(String) });
    expect(second).toEqual(first);
    expect(await storedInA()).toHaveLength(beforeA.length + 1);
  });

  it('with the same words eight times at once is one stored change with one answer', async () => {
    const ticket = ticketOf(siteA, rule, deps, 5_000, place);
    const answers = await Promise.all(
      Array.from({ length: 8 }, () => receive(siteA, say('at once', ticket))),
    );
    expect(answers[0]).toEqual({ stored: expect.any(String) });
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    expect(await storedInA()).toHaveLength(beforeA.length + 1);
  });

  it('with other words stores nothing and asks again; the new ticket stores them', async () => {
    const ticket = ticketOf(siteA, rule, deps, 5_000, place);
    const first = (await receive(siteA, say('the first words', ticket))) as { stored: string };
    const other = await receive(siteA, say('other words', ticket));
    expect(other).toEqual({
      ok: false,
      status: 200,
      code: 'confirm',
      ticket: expect.any(String),
      repeat: false,
      place,
      body: { message: ['other words'] },
    });
    // Nothing of the first sending is in the answer, and nothing of the second in the tables.
    expect(JSON.stringify(other)).not.toContain(first.stored);
    expect(JSON.stringify(other)).not.toContain('the first words');
    expect(await storedInA()).toHaveLength(beforeA.length + 1);

    await wait(2_050);
    const again = await receive(siteA, say('other words', ticketIn(other)));
    expect(again).toEqual({ stored: expect.any(String) });
    expect(again).not.toEqual(first);
    const messages = (await storedInA()).map(({ message }) => message);
    expect(messages.filter((m) => m === 'the first words')).toHaveLength(1);
    expect(messages.filter((m) => m === 'other words')).toHaveLength(1);
  });

  it('with other words at once stores one of them and asks the other sender again', async () => {
    const ticket = ticketOf(siteA, rule, deps, 5_000, place);
    const words = ['mine', 'yours'];
    const answers = await Promise.all(words.map((m) => receive(siteA, say(m, ticket))));
    const kept = answers.findIndex((answer) => 'stored' in answer);
    expect(answers.filter((answer) => 'stored' in answer)).toHaveLength(1);
    expect(answers[1 - kept]).toMatchObject({
      code: 'confirm',
      body: { message: [words[1 - kept]] },
    });
    const messages = (await storedInA()).map(({ message }) => message);
    expect(messages).toContain(words[kept]);
    expect(messages).not.toContain(words[1 - kept]);
  });
});

describe('at an endpoint whose tickets the door uses up', () => {
  const doorRule = newRule({ ...roomy, usedBy: 'door' });
  const ticketAt = (site: SiteRef) => ticketOf(site, doorRule, deps, 5_000, place);
  /** Notes by `ticket.command` in the tenant; `crash` ends it between the ticket and the note. */
  async function report(site: SiteRef, ticket: string, crash = false): Promise<Confirm | 'noted'> {
    const request = sending(site, { fields: { message: 'a report' }, ticket, place });
    const sent = await openDoor(request, site, doorRule, deps);
    if (!sent.ok) return 'repeat' in sent ? sent : Promise.reject(new Error(sent.code));
    if (crash) throw new Error('crashed');
    await noteOnce(site, doorRule, sent.ticket);
    return 'noted';
  }
  const noted = () => Promise.all([siteA, siteB].map((site) => notedAt(site, doorRule)));
  const repeatIn = (answer: Confirm | 'noted'): string => {
    expect(answer).toMatchObject({ code: 'confirm', repeat: true });
    return (answer as Confirm).ticket;
  };

  it('a double press leaves one row, at A and not at B', async () => {
    const [before, atB] = await noted();
    expect(atB).toBe(0);
    const ticket = ticketAt(siteA);
    expect(await report(siteA, ticket)).toBe('noted');
    const again = repeatIn(await report(siteA, ticket));
    // The ticket of the repeat is A's as well: at B and at A's other site it opens nothing.
    for (const site of [siteB, otherSiteA]) {
      expect(await report(site, again)).toMatchObject({ code: 'confirm', repeat: false });
    }
    expect(await report(siteA, again)).toBe('noted');
    expect(await noted()).toEqual([(before ?? 0) + 1, 0]);
  });

  it('eight at once leave one row, and all of them get through', async () => {
    const [before = 0] = await noted();
    const ticket = ticketAt(siteA);
    const answers = await Promise.all(Array.from({ length: 8 }, () => report(siteA, ticket)));
    expect(answers.filter((answer) => answer === 'noted')).toHaveLength(1);
    const repeats = answers.filter((answer) => answer !== 'noted').map(repeatIn);
    const again = await Promise.all(repeats.map((one) => report(siteA, one)));
    expect(again).toEqual(Array(7).fill('noted'));
    expect(await noted()).toEqual([before + 1, 0]);
  });

  it('a crash between the ticket and the effect locks nobody out and leaves one row', async () => {
    const [before = 0] = await noted();
    const ticket = ticketAt(siteA);
    await expect(report(siteA, ticket, true)).rejects.toThrow('crashed');
    expect(await noted()).toEqual([before, 0]);
    const again = repeatIn(await report(siteA, ticket));
    await expect(report(siteA, again, true)).rejects.toThrow('crashed');
    expect(await report(siteA, repeatIn(await report(siteA, again)))).toBe('noted');
    expect(await noted()).toEqual([before + 1, 0]);
  });
});

describe('a proof', () => {
  it('solved for a ticket of one tenant does nothing at the other', async () => {
    // Nobody is trusted without a proof, at either.
    const strict = newRule({ proofAfter: 0 });
    const ticketB = ticketOf(siteB, strict, deps, 5_000, place);
    const atB = await openDoor(sending(siteB, { ticket: ticketB }), siteB, strict, deps);
    const proof = await proofOf(challenged(atB));

    const ticketA = ticketOf(siteA, strict, deps, 5_000, place);
    const over = { proof };
    // With a ticket of A it is no proof; with its own ticket not even the ticket holds.
    const refused = await receive(siteA, say('not proven', ticketA, over), strict);
    expect(refused).toMatchObject({ status: 429, code: 'proof_needed' });
    expect(await receive(siteA, say('not proven', ticketB, over), strict)).toMatchObject({
      code: 'confirm',
    });
    expect(await storedInA()).toEqual(beforeA);

    // The control: the sum of this ticket stores at A.
    const own = { proof: await proofOf(challenged(refused as DoorResult)) };
    const { stored } = (await receive(siteA, say('proven', ticketA, own), strict)) as {
      stored: string;
    };
    expect(await storedInA()).toContainEqual({ id: stored, message: 'proven' });
  });
});
