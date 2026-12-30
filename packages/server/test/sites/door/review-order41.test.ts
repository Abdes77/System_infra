// The independent review of the rebuilt door (TWS18S14, after order 41): the probes of a stranger
// outside that hold, by the questions P1 to P9 of autobuild/reports/TWS18S14.md. What the review
// found wrong stands in that report with its probe, not here; `review.test.ts` holds the probes of
// the first review. Probes with "the real table" count in `platform.door_marks` of the run's
// database, under rules and sites of their own.
import { AsyncLocalStorage, createHook } from 'node:async_hooks';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import {
  askAgain,
  countDoor,
  type DoorDeps,
  type DoorResult,
  type DoorRule,
  DoorUnavailable,
  doorRefusal,
  makeTicket,
  openDoor,
  type SiteRef,
  ticketAnswer,
} from '../../../src/sites/door/index.ts';
import { counterKey, doorKeys, mac } from '../../../src/sites/door/keys.ts';
import { newChallenge, provesTicket } from '../../../src/sites/door/proof.ts';
import {
  challenged,
  confirmed,
  encoded,
  env,
  lists,
  NOON,
  newPlace,
  newRule,
  newSite,
  newStand,
  type Sending,
  sending,
  ticketOf,
} from './support.ts';

const HOUR = 3_600_000;
/** One word for what the door said. */
const word = (result: DoorResult): string => {
  if (result.ok) return result.suspect ? 'suspect' : 'trusted';
  return `${result.status} ${result.code}${'repeat' in result && result.repeat ? ' repeat' : ''}`;
};
/** The payload of a ticket as anybody can read it: kind, id, command, door, time, place. */
const read = (ticket: string): unknown[] =>
  JSON.parse(Buffer.from(ticket.split('.')[1] ?? '', 'base64url').toString());
const idOf = (ticket: string): string => String(read(ticket)[1]);
const commandOf = (ticket: string): string => String(read(ticket)[2]);
const packed = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');
const open = (
  site: SiteRef,
  rule: DoorRule,
  deps: DoorDeps,
  over: Sending = {},
): Promise<DoorResult> => openDoor(sending(site, over), site, rule, deps);
/** What the door let through, or an error that says what it answered instead. */
function through(result: DoorResult): Extract<DoorResult, { ok: true }> {
  if (!result.ok) throw new Error(`not let through: ${JSON.stringify(result)}`);
  return result;
}
/** The question of the door, or an error that says what it answered instead. */
function asked(result: DoorResult): Extract<DoorResult, { code: 'confirm' }> {
  if (result.ok || !('repeat' in result)) throw new Error(`no confirm: ${JSON.stringify(result)}`);
  return result;
}
const caught = (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    (value) => ({ passed: value }),
    (error) => error,
  );
/**
 * The jobs Node's native crypto did for `work`, by their names: derivations (`PBKDF2REQUEST`,
 * `SCRYPTREQUEST`), signatures (`SIGNREQUEST`) and the like, whichever module asked for them,
 * awaited or synchronous. Counted, not timed, so the load of the machine cannot change it; a job
 * that other work in this process starts meanwhile is not counted.
 */
async function cryptoJobs(work: () => Promise<unknown>): Promise<string[]> {
  const jobs: string[] = [];
  const mine = new AsyncLocalStorage<true>();
  const hook = createHook({
    init(_id, type) {
      if (type.endsWith('REQUEST') && mine.getStore()) jobs.push(type);
    },
  }).enable();
  try {
    await mine.run(true, work);
  } finally {
    hook.disable();
  }
  return jobs.toSorted();
}
/** The rows of the door's table under these keys, in JavaScript's order, read as the table's owner. */
const marksOf = (keys: string[]) =>
  withConn('migrator', 'platform', (c) =>
    c.query<{ key: string; count: number }>(
      `select key, count from platform.door_marks where key = any($1::text[])
        order by key collate "C"`,
      [keys],
    ),
  );
/** The SQLSTATE of what the database refused, or `passed`. */
const refusedWith = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => 'passed',
    (error: { code?: string }) => String(error.code),
  );

describe('P1: a ticket that is not this endpoint’s own', () => {
  it('of another endpoint, site or tenant, with a part of another written in, or of the form before order 41, is answered as no ticket is: nothing counted, used or handed on', async () => {
    const s = newStand();
    const site = newSite();
    const place = newPlace();
    const door = newRule({ usedBy: 'door' });
    const caller = newRule({ usedBy: 'caller' });
    const keys = doorKeys(env);
    if (keys === null) throw new Error('the door is closed');

    // What a stranger can hold of the endpoint `door`: a used ticket, the ticket of its repeat
    // (which would not wait), one that ran out (which would hand its command on), another one.
    const good = ticketOf(site, door, s.deps, 5_000, place);
    through(await open(site, door, s.deps, { ticket: good }));
    const repeat = asked(await open(site, door, s.deps, { ticket: good }));
    expect(repeat.repeat).toBe(true);
    expect(commandOf(repeat.ticket)).toBe(idOf(good));
    const old = ticketOf(site, door, s.deps, 25 * HOUR, place);
    const other = ticketOf(site, door, s.deps, 60_000, place);
    const [v = '', , sign = ''] = good.split('.');
    const [, otherPayload = '', otherSign = ''] = other.split('.');
    const rewritten = (at: number, value: unknown): string =>
      `${v}.${packed(read(good).with(at, value))}.${sign}`;
    // The form of the first build, signed with the real key as it signed then.
    const before = packed([
      'script',
      newId(),
      NOON - 5_000,
      place.versionId,
      place.pageKey,
      place.sectionId,
    ]);
    const signedBefore = mac(keys.ticket, ['v1', before, site.tenantId, site.siteId]).toString(
      'base64url',
    );

    const wrong: [DoorRule, string][] = [
      // At the other endpoint of the same site and place.
      [caller, good],
      [caller, repeat.ticket],
      [caller, old],
      [caller, rewritten(3, caller.name)],
      // At its own endpoint.
      [door, ticketOf(newSite(), door, s.deps, 5_000, place)],
      [door, ticketOf({ ...site, siteId: newId() }, door, s.deps, 5_000, place)],
      [door, ticketOf({ ...site, tenantId: newId() }, door, s.deps, 5_000, place)],
      [door, rewritten(1, idOf(other))],
      [door, rewritten(2, idOf(other))],
      [
        door,
        `${v}.${packed(read(repeat.ticket).with(2, idOf(other)))}.${repeat.ticket.split('.')[2]}`,
      ],
      [door, rewritten(4, NOON - 25 * HOUR)],
      [door, rewritten(4, NOON - 60_000)],
      [door, rewritten(0, 'plain')],
      [door, `${v}.${otherPayload}.${sign}`],
      [door, `${v}.${good.split('.')[1]}.${otherSign}`],
      [door, `v1.${before}.${signedBefore}`],
      [door, `v2.${before}.${signedBefore}`],
      [door, `v1.${good.split('.')[1]}.${sign}`],
      [door, ticketOf(site, door, { ...s.deps, env: { SITES_SIGNING_KEY: 'x'.repeat(40) } })],
    ];
    const counted = s.counts.writes.length;
    const used = s.uses.ids.length;
    for (const [rule, ticket] of wrong) {
      const answer = asked(await open(site, rule, s.deps, { ticket, place }));
      expect(answer.repeat).toBe(false);
      const [kind, id, command, name, issuedAt] = read(answer.ticket);
      // A fresh ticket of this endpoint with a command of its own, which waits like any other.
      expect([kind, name, issuedAt]).toEqual(['plain', rule.name, NOON]);
      expect(command).toBe(id);
      expect([idOf(good), idOf(other), idOf(old)]).not.toContain(command);
      expect(word(await open(site, rule, s.deps, { ticket: answer.ticket }))).toBe('200 confirm');
    }
    expect(s.counts.writes).toHaveLength(counted);
    expect(s.uses.ids).toHaveLength(used);
    // The control: the ticket that ran out hands its command on at its own endpoint, and only there.
    const handed = asked(await open(site, door, s.deps, { ticket: old, place }));
    expect([handed.repeat, commandOf(handed.ticket)]).toEqual([false, idOf(old)]);
  });

  it('`for` gives a ticket for one listed endpoint and tells a stranger nothing but that the name is listed', async () => {
    const s = newStand();
    const site = newSite();
    const door = newRule({ usedBy: 'door' });
    const caller = newRule({ usedBy: 'caller' });
    const { versionId, pageKey, sectionId } = newPlace();
    const where = `version=${versionId}&page=${pageKey}&section=${sectionId}`;
    const ask = async (query: string, at: SiteRef = site) => {
      const response = ticketAnswer(
        new Request(`https://${at.host}/_s/ticket?${query}`),
        at,
        s.deps,
      );
      const headers = [...response.headers].sort().join('|');
      return { status: response.status, headers, text: await response.text() };
    };
    const given = await ask(`for=${door.name}&${where}`);
    expect(given.status).toBe(200);
    const { ticket } = JSON.parse(given.text) as { ticket: string };
    expect(Object.keys(JSON.parse(given.text))).toEqual(['ticket']);
    const [kind, id, command, name] = read(ticket);
    expect([kind, name, command]).toEqual(['script', door.name, id]);
    expect(given.headers).toContain('cache-control,no-store');
    expect(given.headers).not.toMatch(/set-cookie|access-control|etag/);

    const none = await ask(where);
    expect(none).toMatchObject({ status: 400, text: '{"code":"bad_request"}' });
    for (const asking of [
      'for=',
      'for=no-such-endpoint',
      `for=${door.name.toUpperCase()}`,
      `for=${door.name}%20`,
      `for=${door.name},${caller.name}`,
      `for=${door.name}&for=${caller.name}`,
      `for=${door.name}&for=${door.name}`,
      'for=__proto__',
      'for=constructor',
      'for=toString',
      'for=0',
      'for=*',
    ]) {
      expect(await ask(`${asking}&${where}`), asking).toEqual(none);
    }
    // The same answer at any site: a name is listed for all of them or for none.
    const elsewhere = await ask(`for=${door.name}&${where}`, newSite({ host: 'www.other.test' }));
    expect(elsewhere.status).toBe(200);
    // What was asked `for` one endpoint opens no other, not even with that one's name sent along.
    s.clock.at += 5_000;
    const sent = { ticket, place: { versionId, pageKey, sectionId }, fields: { for: caller.name } };
    expect(word(await open(site, caller, s.deps, sent))).toBe('200 confirm');
    expect(word(await open(site, door, s.deps, { ticket }))).toBe('trusted');
    // Asking wrote nothing; only the one sending that passed did.
    expect(s.counts.writes.every((key) => key.startsWith(`door:${door.name}:`))).toBe(true);
    expect(s.uses.ids).toEqual([id]);
  });
});

describe('P2: one ticket, many times, by many', () => {
  it('eight people at once with one ticket, at the real table: one passes, each of the others is asked with their own words and a ticket of their own that passes once', async () => {
    const deps: DoorDeps = { env, ...lists };
    const site = newSite();
    const rule = newRule({
      usedBy: 'door',
      perAddress: { window: 600, max: 50 },
      addressTrust: 50,
    });
    const ticket = ticketOf(site, rule, deps);
    const wordsOf = (i: number) => ({ message: `the words of person ${i}` });
    const press = (text: string, i: number) =>
      open(site, rule, deps, { ticket: text, fields: wordsOf(i), ip: `198.51.100.${i + 1}` });
    const eight = await Promise.all(Array.from({ length: 8 }, (_, i) => press(ticket, i)));
    const first = eight.filter((result) => result.ok).map(through);
    expect(first).toHaveLength(1);
    expect(first[0]?.ticket).toMatchObject({ id: idOf(ticket), command: idOf(ticket) });
    const again: { i: number; ticket: string }[] = [];
    for (const [i, result] of eight.entries()) {
      if (result.ok) {
        expect(result.body).toEqual({ message: [`the words of person ${i}`] });
        continue;
      }
      const answer = asked(result);
      expect(answer.repeat).toBe(true);
      // Their own words, nobody else's; what goes to a script holds no words at all.
      expect(answer.body).toEqual({ message: [`the words of person ${i}`] });
      expect(await doorRefusal(answer).text()).not.toContain('person');
      expect(commandOf(answer.ticket)).toBe(idOf(ticket));
      again.push({ i, ticket: answer.ticket });
    }
    expect(new Set(again.map((one) => idOf(one.ticket))).size).toBe(7);
    // Each of the seven twice at once: nobody is locked out, and no ticket opens twice.
    const second = await Promise.all(
      again.flatMap((one) => [press(one.ticket, one.i), press(one.ticket, one.i)]),
    );
    const done = second.filter((result) => result.ok).map(through);
    expect(done).toHaveLength(7);
    expect(new Set(done.map((result) => result.ticket.id)).size).toBe(7);
    expect(new Set(done.map((result) => result.ticket.command))).toEqual(new Set([idOf(ticket)]));
    expect(second.filter((result) => !result.ok).map(word)).toEqual(
      Array.from({ length: 7 }, () => '200 confirm repeat'),
    );
    // One mark for each ticket that opened, none counted up.
    const ids = [idOf(ticket), ...again.map((one) => idOf(one.ticket))];
    const marks = await marksOf(ids);
    expect(marks.map(({ key }) => key)).toEqual(ids.toSorted());
    expect(marks.every(({ count }) => count === 1)).toBe(true);
  });

  it('where the caller uses the ticket up the door lets all eight through with one command and notes nothing of the ticket', async () => {
    const deps: DoorDeps = { env, ...lists };
    const site = newSite();
    const rule = newRule({
      usedBy: 'caller',
      perAddress: { window: 600, max: 50 },
      addressTrust: 50,
    });
    const ticket = ticketOf(site, rule, deps);
    const eight = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        open(site, rule, deps, { ticket, ip: `198.51.100.${i + 1}` }),
      ),
    );
    const all = eight.map(through);
    expect(new Set(all.map((result) => result.ticket.command))).toEqual(new Set([idOf(ticket)]));
    // The same words: one digest, by which the caller's row tells a repeat from other words.
    expect(new Set(all.map((result) => result.ticket.digest)).size).toBe(1);
    expect(await marksOf([idOf(ticket)])).toEqual([]);
  });
});

describe('P3: the fresh ticket of a repeat, and of a ticket that ran out', () => {
  it('is spared the 2 seconds and nothing else: it keeps its lane and kind, is counted and used up like any other, and a chain ends at the lane', async () => {
    const s = newStand();
    const site = newSite();
    const place = newPlace();
    const rule = newRule({
      usedBy: 'door',
      perAddress: { window: 600, max: 4 },
      addressTrust: undefined,
    });
    const send = (ticket: string) => open(site, rule, s.deps, { ticket });
    const first = ticketOf(site, rule, s.deps, 5_000, place);
    expect(word(await send(first))).toBe('trusted');
    const one = asked(await send(first));
    expect(one.repeat).toBe(true);
    // Its own id and time, the first one's command, the same kind and place.
    expect(read(one.ticket)).toEqual([
      'script',
      expect.not.stringMatching(idOf(first)),
      idOf(first),
      rule.name,
      NOON,
      place.versionId,
      place.pageKey,
      place.sectionId,
    ]);
    // At once, though it is not a millisecond old; a ticket without a command of another waits.
    expect(word(await send(one.ticket))).toBe('trusted');
    const young = ticketOf(site, rule, s.deps, 0, place);
    const twin = asked(await send(young));
    expect([twin.repeat, idOf(twin.ticket), read(twin.ticket)[0]]).toEqual([
      false,
      idOf(young),
      'plain',
    ]);
    expect(word(await send(twin.ticket))).toBe('200 confirm');
    // Used up like any other, and every link of the chain took a place of the script lane: the
    // fifth sending of the address is refused, whatever ticket it holds.
    const two = asked(await send(one.ticket));
    expect([two.repeat, commandOf(two.ticket)]).toEqual([true, idOf(first)]);
    expect(idOf(two.ticket)).not.toBe(idOf(one.ticket));
    expect(word(await send(two.ticket))).toBe('429 too_many');
    expect(s.counts.writes.filter((key) => key.includes(':script-here:'))).toHaveLength(4);
    expect(s.counts.writes.some((key) => key.includes(':plain-'))).toBe(false);
    // Two effects for four counted sendings, both under one command.
    expect(s.uses.ids).toEqual([idOf(first), idOf(first), idOf(one.ticket), idOf(one.ticket)]);
  });

  it('a ticket that ran out is good for fresh ones without end and for nothing a sending without a ticket does not get: all plain, all of its command, none past the lane', async () => {
    const s = newStand();
    const site = newSite();
    const place = newPlace();
    const rule = newRule({
      usedBy: 'door',
      perAddress: { window: 600, max: 3 },
      addressTrust: 3,
    });
    const old = ticketOf(site, rule, s.deps, 25 * HOUR, place);
    const fresh: string[] = [];
    for (let i = 0; i < 50; i += 1) {
      const answer = asked(await open(site, rule, s.deps, { ticket: old, place }));
      expect(answer.repeat).toBe(false);
      fresh.push(answer.ticket);
    }
    // Asking costs nothing and is counted nowhere.
    expect(s.counts.writes).toHaveLength(0);
    expect(s.uses.ids).toHaveLength(0);
    expect(new Set(fresh.map(idOf)).size).toBe(50);
    for (const ticket of fresh) {
      expect([read(ticket)[0], commandOf(ticket), read(ticket)[4]]).toEqual([
        'plain',
        idOf(old),
        NOON,
      ]);
    }
    // They do not wait, and the lane of the address holds them as it holds everybody.
    const said: string[] = [];
    const commands = new Set<string>();
    for (const ticket of fresh) {
      const result = await open(site, rule, s.deps, { ticket });
      said.push(word(result));
      if (result.ok) commands.add(result.ticket.command);
    }
    expect(said.slice(0, 3)).toEqual(['trusted', 'trusted', 'trusted']);
    expect(new Set(said.slice(3))).toEqual(new Set(['429 too_many']));
    // What an endpoint notes by `command` it notes once for all of them.
    expect([...commands]).toEqual([idOf(old)]);
    // Without the place the old ticket gets nothing at all.
    expect(word(await open(site, rule, s.deps, { ticket: old }))).toBe('403 refused');
  });
});

describe('P4: when the ticket is used up', () => {
  it('whatever the door refuses, asks or cannot count leaves the ticket unused, and it passes afterwards; only a use whose answer was lost costs it, and then the repeat passes', async () => {
    const s = newStand();
    const site = newSite();
    // Without an `addressTrust`, so a full lane says `too_many` at once and asks for no sum first.
    const rule = newRule({
      usedBy: 'door',
      perAddress: { window: 600, max: 2 },
      addressTrust: undefined,
    });
    const ticket = ticketOf(site, rule, s.deps);
    const from = (ip: string, over: Sending = {}, deps: DoorDeps = s.deps, limits = rule) =>
      open(site, limits, deps, { ticket, ip, ...over });
    const said: string[] = [];
    const say = async (work: Promise<DoorResult>) => said.push(word(await work));

    await say(from('10.1.0.1', { headers: { 'content-type': 'text/plain' } }));
    await say(from('10.1.0.1', { headers: { origin: 'https://evil.test' } }));
    await say(from('10.1.0.1', { fields: { message: 'Hello', _more: 'filled' } }));
    await say(from('10.1.0.1', { fields: { message: 'x'.repeat(70_000) } }));
    // The lane of the address filled by two other tickets, as this process knows.
    for (let i = 0; i < 2; i += 1) {
      const filler = ticketOf(site, rule, s.deps);
      expect(word(await open(site, rule, s.deps, { ticket: filler, ip: '10.1.0.2' }))).toBe(
        'trusted',
      );
    }
    await say(from('10.1.0.2'));
    // The lane filled as only the table knows: another process let them through.
    const full: DoorDeps = {
      ...s.deps,
      count: async (key, limit) =>
        key.includes(':script-here:')
          ? { allowed: false, count: limit.max + 1, retryAfter: 60 }
          : s.counts.count(key, limit),
    };
    await say(from('10.1.0.3', {}, full));
    // A sum asked for, and the sums of an address used up (50 x perAddress.max, TWS18-F1).
    const noTrust = { ...rule, addressTrust: 0 };
    const sum = await from('10.1.0.4', {}, s.deps, noTrust);
    expect(challenged(sum).parameters.data).toEqual({ t: idOf(ticket) });
    said.push(word(sum));
    for (let i = 0; i < 100; i += 1) await from('10.1.0.5', {}, s.deps, noTrust);
    await say(from('10.1.0.5', {}, s.deps, noTrust));
    // The table away: nothing is let through, and an address that goes on asking is told so.
    const away: DoorDeps = {
      ...s.deps,
      count: async () => {
        throw new DoorUnavailable('a test');
      },
    };
    for (let i = 0; i < 8; i += 1) {
      expect(await caught(from('10.1.0.6', {}, away))).toBeInstanceOf(DoorUnavailable);
    }
    await say(from('10.1.0.6', {}, away));
    expect(said).toEqual([
      '400 bad_request',
      '403 refused',
      '403 refused',
      '413 too_large',
      '429 too_many',
      '429 too_many',
      '429 proof_needed',
      '429 too_many',
      '429 too_many',
    ]);
    expect(s.uses.ids).not.toContain(idOf(ticket));

    // After all of them the ticket opens. Its use is noted and the answer lost: nothing is let
    // through, the next sending is a repeat, and the ticket of that passes with the same command.
    const lost: DoorDeps = {
      ...s.deps,
      use: async (id, until) => {
        await s.uses.use(id, until);
        throw new DoorUnavailable('the answer was lost');
      },
    };
    expect(await caught(from('10.1.0.7', {}, lost))).toBeInstanceOf(DoorUnavailable);
    const repeat = asked(await from('10.1.0.8'));
    expect(repeat.repeat).toBe(true);
    const last = through(await open(site, rule, s.deps, { ticket: repeat.ticket, ip: '10.1.0.8' }));
    expect(last.ticket.command).toBe(idOf(ticket));
    expect(s.uses.ids.filter((id) => id === idOf(ticket))).toHaveLength(2);
  });
});

describe('P5: the table of the door, through every role', () => {
  const FUNCTIONS = [
    'platform_api.door_count(text, int)',
    'platform_api.door_count_all(jsonb)',
    'platform_api.door_use(uuid, timestamptz)',
    'platform_api.door_clean(int)',
  ];

  it('no role but erp_client may call a function, no role but the owner holds anything on the table, and erp_client reaches it through the functions alone', async () => {
    const rights = await withConn('migrator', 'platform', (c) =>
      c.query<{ role: string; calls: number; table: boolean; columns: boolean }>(
        `with roles as (
           select r.rolname::text as role from pg_roles r
            where not r.rolsuper and r.rolname !~ '^pg_'
              and r.rolname <> (select tableowner from pg_tables
                                 where schemaname = 'platform' and tablename = 'door_marks')
           union all select 'public')
         select role,
                (select count(*)::int from unnest($1::text[]) f
                  where has_function_privilege(role, f, 'execute')) as calls,
                has_table_privilege(role, 'platform.door_marks',
                  'select, insert, update, delete, truncate, references, trigger') as "table",
                has_any_column_privilege(role, 'platform.door_marks',
                  'select, insert, update, references') as columns
           from roles order by role`,
        [FUNCTIONS],
      ),
    );
    expect(rights.length).toBeGreaterThanOrEqual(4);
    for (const { role, calls, table, columns } of rights) {
      expect([role, calls, table, columns]).toEqual([
        role,
        role === 'erp_client' ? FUNCTIONS.length : 0,
        false,
        false,
      ]);
    }
    const id = newId();
    await withConn('client', 'platform', async (c) => {
      const refused = (text: string) => refusedWith(c.query(text));
      for (const statement of [
        'select count(*) from platform.door_marks',
        'select key from platform.door_marks limit 1',
        `insert into platform.door_marks values ('${id}', 1, now())`,
        'update platform.door_marks set count = 0',
        'delete from platform.door_marks',
        'truncate platform.door_marks',
        'copy platform.door_marks to stdout',
        'alter table platform.door_marks disable trigger all',
        `create or replace function platform_api.door_use(p_ticket uuid, p_until timestamptz)
           returns bool language sql as 'select true'`,
      ]) {
        expect(await refused(statement), statement).toBe('42501');
      }
      await c.query('begin');
      expect(await refused('lock table platform.door_marks in share mode')).toBe('42501');
      await c.query('rollback');
      // What the planner knows of the keys is not shown to it either.
      expect(await c.query(`select 1 from pg_stats where tablename = 'door_marks'`)).toHaveLength(
        0,
      );
    });
    for (const role of ['admin', 'dispatch'] as const) {
      await withConn(role, role === 'admin' ? 'platform' : 'tenant', async (c) => {
        const refused = (text: string) => refusedWith(c.query(text));
        expect(await refused(`select platform_api.door_use('${id}', now())`)).toBe('42501');
        expect(await refused(`select platform_api.door_count('${'k'.repeat(20)}', 60)`)).toBe(
          '42501',
        );
        expect(await refused(`select platform_api.door_count_all('[]')`)).toBe('42501');
        expect(await refused('select platform_api.door_clean(1)')).toBe('42501');
        expect(await refused('select 1 from platform.door_marks')).toBe('42501');
      });
    }
    expect(await marksOf([id])).toEqual([]);
  });

  it('a counter’s key is never a ticket’s mark: no way of writing an id counts on it, and a mark is no counter', async () => {
    const id = newId();
    const bare = id.replaceAll('-', '');
    await withConn('client', 'platform', async (c) => {
      const use = async (text: string) =>
        (
          await c.query(`select platform_api.door_use($1::uuid, now() + interval '1 hour') u`, [
            text,
          ])
        )[0]?.u;
      const count = (key: string) =>
        c.query('select count from platform_api.door_count($1::text, 60)', [key]);
      const all = (key: string) =>
        c.query('select count from platform_api.door_count_all($1::text::jsonb)', [
          JSON.stringify([[key, 60, 5]]),
        ]);
      expect(await use(id)).toBe(true);
      // In the form of a ticket's id: refused, by either function, in either case.
      for (const key of [id, id.toUpperCase()]) {
        expect(await count(key)).toEqual([]);
        expect(await all(key)).toEqual([]);
      }
      // Every other way of writing it is a text of its own, and a row of its own.
      const others = [`{${id}}`, `urn:uuid:${id}`, bare, ` ${id}`, `${id}\n`, `${id} `];
      for (const key of others) expect(await count(key)).toEqual([{ count: 1 }]);
      // The mark stands as it stood, also for every form PostgreSQL reads as the same id.
      for (const text of [id, id.toUpperCase(), `{${id}}`, bare])
        expect(await use(text)).toBe(false);
      // A counter cannot be marked as a ticket: its key is no id.
      expect(await refusedWith(use(`door:form:passed-site:${'0'.repeat(32)}`))).toBe('22P02');
    });
    const rows = await marksOf([id, id.toUpperCase(), `{${id}}`, bare]);
    expect(rows).toEqual(
      [
        { key: id, count: 1 },
        { key: bare, count: 1 },
        { key: `{${id}}`, count: 1 },
      ].toSorted((a, b) => (a.key < b.key ? -1 : 1)),
    );
  });

  it('a counter held by another session of the app’s role fails closed within 2 s, holds up no other counter, and loses no count', async () => {
    const name = `review41:held:${newId()}`;
    const stored = mac(counterKey(env), [name]).toString('hex');
    const limit = { window: 600, max: 5 };
    await withConn('client', 'platform', async (c) => {
      await c.query('begin');
      await c.query('select count from platform_api.door_count($1::text, 600)', [stored]);
      const from = performance.now();
      const waits = caught(countDoor(name, limit, { env }));
      // Another counter is answered while that one waits.
      const beside = await countDoor(`review41:free:${newId()}`, limit, { env });
      expect(beside).toEqual({ allowed: true, count: 1, retryAfter: null });
      expect(performance.now() - from).toBeLessThan(1_000);
      expect(await waits).toBeInstanceOf(DoorUnavailable);
      const took = performance.now() - from;
      expect(took).toBeGreaterThan(1_300);
      expect(took).toBeLessThan(2_000);
      // The statement that got no answer is cancelled; until that has reached the database it
      // still waits, and would count if the holder let go in that moment (as admitted).
      await new Promise((go) => setTimeout(go, 500));
      await c.query('commit');
    });
    // The holder's count stands, and the cancelled one was not counted.
    expect(await countDoor(name, limit, { env })).toMatchObject({ allowed: true, count: 2 });
  });
});

describe('P6: what a flood costs', () => {
  it('10,000 sendings that hold no good ticket reach neither the table nor a sum', async () => {
    const s = newStand();
    const site = newSite();
    const place = newPlace();
    const rule = newRule({ usedBy: 'door', addressTrust: 0 });
    const good = ticketOf(site, rule, s.deps);
    const [v, payload, sign = ''] = good.split('.');
    const kinds: Sending[] = [
      { place },
      { ticket: `${v}.${payload}.${sign.startsWith('A') ? 'B' : 'A'}${sign.slice(1)}`, place },
      { ticket: ticketOf(newSite(), rule, s.deps), place },
      { ticket: ticketOf(site, rule, s.deps, 25 * HOUR), place },
      { ticket: ticketOf(site, rule, s.deps, 100) },
      { ticket: good, headers: { origin: 'https://evil.test' } },
      { ticket: good, fields: { message: 'Hello', _more: 'x' } },
      { ticket: good, headers: { 'content-type': 'application/json' } },
      { ticket: good, headers: { origin: 'null', referer: 'https://evil.test/contact' } },
      {},
    ];
    const said = new Map<string, number>();
    for (let i = 0; i < 10_000; i += 1) {
      const over = kinds[i % kinds.length] as Sending;
      const result = await open(site, rule, s.deps, { ...over, ip: `10.${i >> 8}.${i & 255}.1` });
      expect('challenge' in result).toBe(false);
      said.set(word(result), (said.get(word(result)) ?? 0) + 1);
    }
    expect(Object.fromEntries(said)).toEqual({
      '200 confirm': 5_000,
      '400 bad_request': 1_000,
      '403 refused': 4_000,
    });
    expect(s.counts.writes).toHaveLength(0);
    expect(s.uses.ids).toHaveLength(0);
  }, 30_000);

  it('a wrong proof is checked without the derivation a sum costs, so checking is cheaper than asking', async () => {
    const keys = doorKeys(env);
    if (keys === null) throw new Error('the door is closed');
    const id = newId();
    const at = Date.now();
    const challenge = await newChallenge(keys, id, at);
    const solution = { counter: 150, derivedKey: 'ab'.repeat(32) };
    const wrong = encoded({ challenge, solution });
    expect(await provesTicket(keys, id, wrong, at)).toBe(false);
    // Asking: one derivation of at least 5,000 rounds, and the signatures of the sum and of its key.
    expect(challenge.parameters.cost).toBeGreaterThanOrEqual(5_000);
    const signatures = ['SIGNREQUEST', 'SIGNREQUEST'];
    const asking = await cryptoJobs(() => newChallenge(keys, newId(), at));
    expect(asking.filter((job) => job !== 'RANDOMBYTESREQUEST')).toEqual([
      'PBKDF2REQUEST',
      ...signatures,
    ]);
    // Checking: the two signatures and nothing else, so it went to the last comparison without a
    // derivation; and the same each time, so no later one costs more.
    for (let i = 0; i < 200; i += 1)
      expect(await cryptoJobs(() => provesTicket(keys, id, wrong, at))).toEqual(signatures);
    // A wrong proof that is refused earlier costs less. Without the signature of its key altcha
    // would derive the key itself.
    const { keySignature: _, ...unsigned } = challenge.parameters;
    for (const [challengeSent, jobs] of [
      [{ ...challenge, signature: 'ab'.repeat(32) }, ['SIGNREQUEST']],
      [{ ...challenge, parameters: { ...challenge.parameters, cost: 5_000_000 } }, []],
      [{ ...challenge, parameters: unsigned }, []],
    ] as const) {
      const sent = encoded({ challenge: challengeSent, solution });
      expect(await cryptoJobs(() => provesTicket(keys, id, sent, at))).toEqual(jobs);
    }
  }, 30_000);
});

describe('P7: one stranger and everybody else', () => {
  /** The rule of TWS8's form as its caller writes it (Q45.811): no `addressTrust`. */
  const form = () =>
    newRule({
      perAddress: { window: 3600, max: 10 },
      perSite: { window: 3600, max: 2000 },
      proofAfter: 30,
      addressTrust: undefined,
      usedBy: 'caller',
    });
  const plainTicket = async (site: SiteRef, rule: DoorRule, deps: DoorDeps): Promise<string> => {
    const early = { ...deps, now: () => (deps.now ?? Date.now)() - 5_000 };
    return confirmed(await open(site, rule, early, { place: newPlace() }));
  };

  it('TWS8’s rule is taken as written; a flood from one address in both lanes passes 20 times and refuses nobody else, here or at another site', async () => {
    const s = newStand();
    const [site, otherSite] = [newSite(), newSite()];
    const rule = form();
    const said: Record<string, number> = {};
    for (let i = 0; i < 400; i += 1) {
      const ticket = i % 2 ? ticketOf(site, rule, s.deps) : await plainTicket(site, rule, s.deps);
      const result = await open(site, rule, s.deps, { ticket, ip: '203.0.113.9' });
      said[word(result)] = (said[word(result)] ?? 0) + 1;
    }
    // Ten of trust for the address, whatever the lane. Then a script is asked for a sum, which
    // this flood does not solve, and the lane without script goes on to its tenth as suspect.
    expect(said).toEqual({
      trusted: 10,
      suspect: 5,
      '429 proof_needed': 195,
      '429 too_many': 190,
    });
    // The flood stopped writing: 15 let through, and the counts that found a limit.
    expect(s.counts.writes.length).toBeLessThan(80);
    // Everybody else passes with trust: the neighbour address, and the flood's own at another site.
    for (const [at, ip] of [
      [site, '203.0.113.10'],
      [otherSite, '203.0.113.9'],
    ] as const) {
      const script = await open(at, rule, s.deps, { ticket: ticketOf(at, rule, s.deps), ip });
      const plain = await open(at, rule, s.deps, {
        ticket: await plainTicket(at, rule, s.deps),
        ip,
      });
      expect([word(script), word(plain)]).toEqual(['trusted', 'trusted']);
    }
  });

  it('with the trust of a site used up, as admitted, nobody is refused: a script is asked for a sum, a sending without script is suspect', async () => {
    const s = newStand();
    const site = newSite();
    const rule = form();
    // Three addresses, ten sendings each: the 30 of the site.
    for (let i = 0; i < 30; i += 1) {
      const ip = `203.0.113.${20 + (i % 3)}`;
      const ticket = ticketOf(site, rule, s.deps);
      expect(word(await open(site, rule, s.deps, { ticket, ip }))).toBe('trusted');
    }
    const ip = '198.51.100.77';
    const script = await open(site, rule, s.deps, { ticket: ticketOf(site, rule, s.deps), ip });
    expect(word(script)).toBe('429 proof_needed');
    const plain = await open(site, rule, s.deps, {
      ticket: await plainTicket(site, rule, s.deps),
      ip,
    });
    expect(word(plain)).toBe('suspect');
  });

  it('what the door does not cap a caller caps with countDoor: one key, one window, refused above its number', async () => {
    const s = newStand();
    const key = `review41:orders:${newId()}`;
    const limit = { window: 3600, max: 3 };
    const answers = [];
    for (let i = 0; i < 5; i += 1) answers.push(await countDoor(key, limit, s.deps));
    expect(answers.map((one) => one.allowed)).toEqual([true, true, true, false, false]);
    expect(answers[4]).toEqual({ allowed: false, count: 5, retryAfter: 3600 });
  });
});

describe('P8: what an answer tells', () => {
  it('status, body and headers hold the code, a ticket or a sum, and nothing of records, other sites, the key or another sender', async () => {
    const s = newStand();
    const site = newSite();
    const place = newPlace();
    const rule = newRule({
      usedBy: 'door',
      perAddress: { window: 600, max: 1 },
      addressTrust: undefined,
    });
    const words = 'words-that-must-not-come-back';
    const fields = { message: words };
    const ticket = ticketOf(site, rule, s.deps, 5_000, place);
    const results: DoorResult[] = [
      await open(site, rule, { ...s.deps, env: {} as NodeJS.ProcessEnv }, { fields, place }),
      await open(site, rule, s.deps, { fields, headers: { origin: 'https://evil.test' } }),
      await open(site, rule, s.deps, { fields, place }),
      await open(site, rule, s.deps, { fields, ticket: ticketOf(site, rule, s.deps, 100) }),
      await open(site, { ...rule, addressTrust: 0 }, s.deps, { fields, ticket, ip: '10.2.0.1' }),
    ];
    through(await open(site, rule, s.deps, { fields, ticket, ip: '10.2.0.2' }));
    results.push(
      await open(site, rule, s.deps, { fields, ticket, ip: '10.2.0.3' }),
      await open(site, rule, s.deps, { fields, ticket, ip: '10.2.0.2' }),
    );
    expect(results.map(word)).toEqual([
      '403 door_closed',
      '403 refused',
      '200 confirm',
      '200 confirm',
      '429 proof_needed',
      '200 confirm repeat',
      '429 too_many',
    ]);
    const secrets = [words, site.tenantId, site.siteId, site.host, '10.2.0', env.SITES_SIGNING_KEY];
    for (const result of results) {
      if (result.ok) throw new Error('let through');
      const response = doorRefusal(result);
      const text = await response.text();
      const body = JSON.parse(text) as Record<string, unknown>;
      const more =
        result.code === 'confirm'
          ? ['ticket', 'repeat']
          : result.code === 'proof_needed'
            ? ['challenge']
            : [];
      expect(Object.keys(body)).toEqual(['code', ...more]);
      expect(response.status).toBe(result.status);
      expect([...response.headers.keys()].sort()).toEqual([
        'cache-control',
        'content-type',
        'x-door',
      ]);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('x-door')).toBe(result.code);
      for (const secret of secrets) expect(text).not.toContain(String(secret));
    }
  });

  it('whether a ticket was used is told to who sends that very ticket and to nobody who only knows its id; once it ran out, to nobody', async () => {
    const s = newStand();
    const site = newSite();
    const place = newPlace();
    const rule = newRule({ usedBy: 'door' });
    const [used, unused] = [0, 1].map(() => ticketOf(site, rule, s.deps, 5_000, place));
    if (used === undefined || unused === undefined) throw new Error('no ticket');
    through(await open(site, rule, s.deps, { ticket: used }));
    // A ticket of the stranger's own with the id, or the command, of the used one written in.
    const own = ticketOf(site, rule, s.deps, 5_000, place);
    const [v = '', , sign = ''] = own.split('.');
    for (const at of [1, 2]) {
      const guess = `${v}.${packed(read(own).with(at, idOf(used)))}.${sign}`;
      const answer = asked(await open(site, rule, s.deps, { ticket: guess, place }));
      expect([answer.repeat, commandOf(answer.ticket) === idOf(used)]).toEqual([false, false]);
    }
    // 25 hours later both are asked again in the same way, each with its own command and no more.
    s.clock.at += 25 * HOUR;
    const shape = async (ticket: string) => {
      const response = doorRefusal(asked(await open(site, rule, s.deps, { ticket, place })));
      const body = (await response.json()) as { ticket: string; repeat: boolean; code: string };
      const [kind, , command, name, issuedAt] = read(body.ticket);
      return {
        status: response.status,
        code: body.code,
        repeat: body.repeat,
        kind,
        own: command === idOf(ticket),
        name,
        issuedAt,
      };
    };
    expect(await shape(used)).toEqual(await shape(unused));
    expect((await shape(used)).repeat).toBe(false);
  });

  it('DoorUnavailable says the kind of failure and nothing of the database, the key or the sender', async () => {
    const s = newStand();
    const site = newSite();
    const rule = newRule();
    const failing: DoorDeps = {
      ...s.deps,
      count: async (key) => {
        throw Object.assign(new Error(`connect ECONNREFUSED 10.9.8.7:5432 for ${key}`), {
          code: 'ECONNREFUSED',
        });
      },
    };
    const ticket = ticketOf(site, rule, s.deps);
    const direct = await caught(open(site, rule, failing, { ticket }));
    // A count given in place of the table's is the caller's own: what it throws passes as it is.
    expect(String(direct)).toContain('ECONNREFUSED');
    // The door's own way to the table names only the kind.
    const error = new DoorUnavailable('ECONNREFUSED');
    expect([error.message, error.code, error.name]).toEqual([
      'the door cannot count: ECONNREFUSED',
      'door_unavailable',
      'DoorUnavailable',
    ]);
  });
});

describe('P9: the repairs of the first review, in the rebuilt door', () => {
  it('F2: the networks of one IPv6 /56 share a trust over all sites, those of one /48 a trust at a site, and nobody of them is refused for it', async () => {
    const s = newStand();
    const rule = newRule({ addressTrust: 2, perAddress: { window: 600, max: 10 } });
    const said: string[] = [];
    // 40 networks of one /56, each once at a site of its own: 5 x addressTrust are trusted.
    for (let i = 0; i < 40; i += 1) {
      const site = newSite();
      const ip = `2001:db8:1:${(0x1200 + i).toString(16)}::1`;
      said.push(word(await open(site, rule, s.deps, { ticket: ticketOf(site, rule, s.deps), ip })));
    }
    expect(said.filter((one) => one === 'trusted')).toHaveLength(10);
    expect(new Set(said.slice(10))).toEqual(new Set(['429 proof_needed']));
    // 100 networks of one /48, each of a /56 of its own, at one site: 25 x addressTrust.
    const site = newSite();
    const here: string[] = [];
    for (let i = 0; i < 100; i += 1) {
      const ip = `2001:db8:2:${(i << 8).toString(16)}::1`;
      here.push(word(await open(site, rule, s.deps, { ticket: ticketOf(site, rule, s.deps), ip })));
    }
    expect(here.filter((one) => one === 'trusted')).toHaveLength(50);
    expect(new Set(here.slice(50))).toEqual(new Set(['429 proof_needed']));
  });

  it('F5, F6, F7: __proto__ is refused, a site or a rule that cannot be meant is the caller’s TypeError, an address with its port is one sender', async () => {
    const s = newStand();
    const site = newSite();
    const place = newPlace();
    const rule = newRule({ perAddress: { window: 600, max: 2 }, addressTrust: undefined });
    const proto = await open(site, rule, s.deps, { body: '__proto__=x&message=Hello' });
    expect(word(proto)).toBe('400 bad_request');
    for (const bad of [
      { ...site, tenantId: '' },
      { ...site, siteId: '' },
      { ...site, host: '' },
      { ...site, siteId: undefined as unknown as string },
    ]) {
      await expect(open(bad, rule, s.deps, { place })).rejects.toBeInstanceOf(TypeError);
      expect(() => makeTicket(bad, place, rule.name, s.deps)).toThrow(TypeError);
      const sent = {
        ticket: { id: newId(), command: newId(), door: rule.name, digest: '', ...place },
        body: {},
      };
      expect(() => askAgain(bad, sent, s.deps)).toThrow(TypeError);
    }
    const unlisted = { ...rule, name: 'not-in-the-list' };
    await expect(open(site, unlisted, s.deps, { place })).rejects.toBeInstanceOf(TypeError);
    expect(() => makeTicket(site, place, unlisted.name, s.deps)).toThrow(TypeError);
    await expect(open(site, { ...rule, usedBy: 'door' }, s.deps, { place })).rejects.toBeInstanceOf(
      TypeError,
    );
    // Five ports of one address, with and without brackets: two pass, as for one sender.
    const said: string[] = [];
    for (const ip of [
      '192.0.2.9:1',
      '192.0.2.9:2',
      '192.0.2.9',
      '192.0.2.9:65535',
      '192.0.2.9:4',
    ]) {
      said.push(word(await open(site, rule, s.deps, { ticket: ticketOf(site, rule, s.deps), ip })));
    }
    expect(said).toEqual(['trusted', 'trusted', '429 too_many', '429 too_many', '429 too_many']);
    const six: string[] = [];
    for (const ip of [
      '[2001:db8:9::1]:1',
      '[2001:db8:9::2]:2',
      '2001:db8:9::3',
      '[2001:db8:9::4]',
    ]) {
      six.push(word(await open(site, rule, s.deps, { ticket: ticketOf(site, rule, s.deps), ip })));
    }
    expect(six).toEqual(['trusted', 'trusted', '429 too_many', '429 too_many']);
  });
});
