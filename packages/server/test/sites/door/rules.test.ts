// The endpoints of the door (`sites/door/rules.ts`; Q45.1802): `openDoor` takes only a rule with a
// line, and every endpoint is sent the same ticket twice, eight times at once and one of each
// other endpoint, through the drivers of drivers.ts, against the real tables. A new endpoint needs
// nothing here: its line and its driver are enough, and a line without a driver fails.
import { randomInt } from 'node:crypto';
import { TENANT_TABLES } from '@erp/db';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { checkRule } from '../../../src/sites/door/counters.ts';
import {
  CALLER_KEEPS,
  DOOR_RULES,
  type DoorDeps,
  type DoorRule,
  makeTicket,
  openDoor,
} from '../../../src/sites/door/index.ts';
import { type DoorDriver, DRIVERS, driverIssues, driverLists, type OpenDriver } from './drivers.ts';
import {
  env,
  KEY,
  newPlace,
  newRule,
  newSite,
  newStand,
  proofOf,
  sending,
  ticketOf,
} from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const wait = (ms: number) => new Promise((go) => setTimeout(go, ms));

describe('the lists', () => {
  it('hold rules that can be meant, one a name and in its order, each caller with its table', () => {
    const names = DOOR_RULES.map(({ name }) => name);
    expect(names).toEqual([...new Set(names)].sort());
    for (const rule of DOOR_RULES) {
      expect(() => checkRule(rule)).not.toThrow();
      if (rule.usedBy === 'caller') expect(CALLER_KEEPS).toHaveProperty(rule.name);
    }
    expect(Object.keys(CALLER_KEEPS)).toEqual(['booking', 'form', 'order']);
    for (const [name, table] of Object.entries(CALLER_KEEPS)) {
      expect(Object.keys(TENANT_TABLES), name).toContain(table);
    }
  });

  it('have a driver for every line; a line without one, or with another rule, is an issue', () => {
    expect(driverIssues()).toEqual([]);
    const [first, second] = DRIVERS.map(({ rule }) => rule) as [DoorRule, DoorRule];
    expect(driverIssues([first, second])).toEqual([]);
    const madeUp: DoorRule = { ...first, name: 'made-up' };
    expect(driverIssues([first, madeUp])).toEqual(['"made-up": no driver in drivers.ts']);
    const differs = [
      { ...first, usedBy: 'caller' } as const,
      { ...first, proofAfter: 1 },
      { ...first, addressTrust: 1 },
    ];
    for (const line of differs) {
      expect(driverIssues([line])).toEqual([
        `"${first.name}": the rule of its driver is not the line in DOOR_RULES`,
      ]);
    }
    expect(driverIssues([first], [...DRIVERS, ...DRIVERS])).toEqual([`"${first.name}": 2 drivers`]);
  });
});

describe('a rule', () => {
  const site = newSite();
  const open = (rule: DoorRule, over: DoorDeps) => {
    const { rules: _rules, keeps: _keeps, ...deps } = newStand().deps;
    return openDoor(sending(site), site, rule, { ...deps, ...over });
  };

  it('without its line, or with another usedBy, is a TypeError before anything is read', async () => {
    const door = newRule({ usedBy: 'door' });
    const caller = newRule({ usedBy: 'caller' });
    // Not given to `lists`: every door file of this worker shares them, and review-order41.test.ts
    // asks for a door of this name, which must not exist.
    const inherited: DoorRule = { ...caller, name: 'constructor' };
    const keeps = { [caller.name]: 'command_log' };
    const bad: [string, DoorRule, DoorDeps][] = [
      ['the lists of the door itself', door, {}],
      ['no line', door, { rules: [caller] }],
      ['door in the rule, caller in the line', { ...caller, usedBy: 'door' }, { rules: [caller] }],
      ['caller in the rule, door in the line', { ...door, usedBy: 'caller' }, { rules: [door] }],
      ['a caller whose table is not named', caller, { rules: [caller] }],
      ['a name every object has', inherited, { rules: [inherited] }],
      ['neither of the two', { ...door, usedBy: 'nobody' as never }, { rules: [door] }],
    ];
    for (const [what, rule, over] of bad) {
      // Also with the door closed: it is the caller's mistake, whatever was sent.
      for (const from of [env, {} as NodeJS.ProcessEnv]) {
        await expect(open(rule, { ...over, env: from }), what).rejects.toBeInstanceOf(TypeError);
      }
    }
    // The controls; the numbers may be others than the line's.
    const answered = { ok: false, code: 'refused' };
    expect(await open(door, { rules: [door] })).toMatchObject(answered);
    expect(await open({ ...door, proofAfter: 0 }, { rules: [door] })).toMatchObject(answered);
    expect(await open(caller, { rules: [caller], keeps })).toMatchObject(answered);
  });

  it('that is not there has no tickets', () => {
    const { rules: _rules, ...deps } = newStand().deps;
    const { name } = newRule();
    expect(() => makeTicket(site, newPlace(), name, deps)).toThrow(TypeError);
    expect(makeTicket(site, newPlace(), name, newStand().deps)).toMatch(/^v2\./);
  });
});

/** What came back: `code` of the door, or `done` when the endpoint itself answered well. */
interface Pressed {
  code: string;
  ticket?: string;
  repeat?: boolean;
}
/** Sends one ticket as a page's script does: a sum is solved when asked for. */
async function press(to: OpenDriver, ticket: string, message = 'the same words') {
  // An address of its own: the counters are not what is tested here.
  const ip = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`;
  const headers = { accept: 'application/json' };
  const send = (proof?: string) =>
    to.send(
      sending(to.site, {
        fields: { message, _more: '' },
        ticket,
        place: to.place,
        proof,
        ip,
        headers,
      }),
    );
  let response = await send();
  if (response.headers.get('x-door') === 'proof_needed') {
    const { challenge } = (await response.json()) as { challenge: never };
    response = await send(await proofOf(challenge));
  }
  if (response.headers.has('x-door')) return (await response.json()) as Pressed;
  return { code: response.ok ? 'done' : `status ${response.status}` } as Pressed;
}

describe.each(DRIVERS.map((driver) => [driver.rule.name, driver] as const))('%s', (_, driver) => {
  let here: OpenDriver;
  let others: { driver: DoorDriver; open: OpenDriver }[];
  beforeAll(async () => {
    vi.stubEnv('SITES_SIGNING_KEY', KEY);
    here = await driver.open();
    others = [];
    for (const other of DRIVERS) {
      if (other !== driver) others.push({ driver: other, open: await other.open() });
    }
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    for (const open of [here, ...(others ?? []).map((other) => other.open)]) await open?.close();
  });
  const lists = driverLists();
  const own = () => ticketOf(here.site, driver.rule, lists, 5_000, here.place);
  /** What a second sending gets: the first answer, or the question with a ticket that passes. */
  const passes = async (answer: Pressed): Promise<void> => {
    if (driver.rule.usedBy === 'door' && answer.code !== 'done') {
      expect(answer).toMatchObject({ code: 'confirm', repeat: true });
      expect(await press(here, answer.ticket ?? '')).toEqual({ code: 'done' });
    } else expect(answer).toEqual({ code: 'done' });
  };

  it('the same ticket twice does one thing, and the second sending gets through', async () => {
    const before = await here.effects();
    const ticket = own();
    expect(await press(here, ticket)).toEqual({ code: 'done' });
    expect(await here.effects()).toBe(before + 1);
    const second = await press(here, ticket);
    if (driver.rule.usedBy === 'door') expect(second.repeat).toBe(true);
    await passes(second);
    expect(await here.effects()).toBe(before + 1);
    // The control: another ticket is another thing.
    expect(await press(here, own())).toEqual({ code: 'done' });
    expect(await here.effects()).toBe(before + 2);
  });

  it('the same ticket eight times at once does one thing, and nobody is locked out', async () => {
    const before = await here.effects();
    const ticket = own();
    const answers = await Promise.all(Array.from({ length: 8 }, () => press(here, ticket)));
    const done = answers.filter(({ code }) => code === 'done');
    expect(done).toHaveLength(driver.rule.usedBy === 'door' ? 1 : 8);
    await Promise.all(answers.map(passes));
    expect(await here.effects()).toBe(before + 1);
  });

  it('its ticket opens no other endpoint, and is answered there as no ticket is', async () => {
    expect(others.length).toBeGreaterThan(0);
    await Promise.all(
      others.map(async ({ open }) => {
        const before = await open.effects();
        // For that very site and place: only the endpoint is another.
        const foreign = ticketOf(open.site, driver.rule, lists, 5_000, open.place);
        const answer = await press(open, foreign);
        expect(answer).toMatchObject({ code: 'confirm', repeat: false });
        expect(await open.effects()).toBe(before);
        await wait(2_050);
        expect(await press(open, answer.ticket ?? '')).toEqual({ code: 'done' });
        expect(await open.effects()).toBe(before + 1);
      }),
    );
  });
});
