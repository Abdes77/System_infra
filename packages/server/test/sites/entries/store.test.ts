// The table of entries and its one writer (track TWS8, step S01a; migration 4510): stored once for each
// command, also twenty at once; what the guard refuses to both roles of the app; released and closed;
// a withdrawal of consent before, during and after, in every state; and nothing a stranger wrote
// anywhere but in `answers` and `landing`. Tenants of this file only.
import { inspect } from 'node:util';
import { type DbRole, getTenantDb, TENANT_TABLES } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ENTRY_MAX, type EntryAnswer } from '../../../src/sites/entries/answers.ts';
import { personKeys } from '../../../src/sites/entries/keys.ts';
import { endWithoutLead } from '../../../src/sites/entries/store.ts';
import {
  closeEntry,
  type EntryInput,
  onConsentBack,
  recordSiteOutcome,
  registerSites,
  releaseEntry,
  storeEntry,
} from '../../../src/sites/index.ts';
import { fakeVisitors } from '../../../src/sites/testing.ts';
import { cutLanding } from '../../../src/sites/visitor.ts';
import { inChange, outcome, tracesOf } from '../seams-support.ts';
import { type MadeSite, makeSite, tenantSql } from '../support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let t: TestTenant;
let site: MadeSite;
let visitors: ReturnType<typeof fakeVisitors>;
/** The line of `onConsentBack` after all others: the entries are cleared, the change is open. */
let lastLine = async (): Promise<void> => {};

beforeAll(async () => {
  t = await createTestTenant();
  site = await makeSite(t);
  registerSites();
  visitors = fakeVisitors();
  onConsentBack('test', () => lastLine());
});
afterAll(async () => {
  visitors?.restore();
  if (t) await purgeTenant(t.tenantId);
});

const LANDING = 'https://www.example.test/offer?utm_source=paper&gclid=Click987';
const CUT = '/offer?utm_source=paper';
type State = 'held' | 'received' | 'done' | 'failed';

const input = (over: Partial<EntryInput> = {}): EntryInput => ({
  site: { tenantId: t.tenantId, siteId: site.siteId, host: 'www.example.test' },
  ticket: {
    command: newId(),
    versionId: site.versionId,
    pageKey: 'home',
    sectionId: 'contact',
  },
  kind: 'form',
  reference: null,
  hold: false,
  person: { name: 'Anna Example', email: 'anna@customer.example.test', phone: '+46 70 123 45 67' },
  answers: [{ label: 'Message', kind: 'message', value: 'Our roof leaks.' }],
  suspect: false,
  visitorId: null,
  landingUrl: null,
  consent: 'unknown',
  ...over,
});
const store = (over: Partial<EntryInput> = {}) => {
  const given = input(over);
  return inChange(t, (tx) => storeEntry(tx, given));
};

type EntryRow = Record<string, unknown> & { id: string; state: State };
const entries = (): Promise<EntryRow[]> =>
  getTenantDb(t.tenantId).read((tx) =>
    tx.query<EntryRow>(
      'select e.* from tenant.site_entries e where e.tenant_id = $1::uuid order by e.id',
      [tx.tenantId],
    ),
  );
const entry = async (id: string): Promise<EntryRow> => {
  const row = (await entries()).find((e) => e.id === id);
  if (!row) throw new Error('no such entry');
  return row;
};
const topics = async (): Promise<string[]> => {
  const [events] = JSON.parse(await tracesOf(t)) as [{ topic: string; payload: unknown }[]];
  return events.map((e) => `${e.topic} ${JSON.stringify(e.payload)}`).sort();
};
/** The entry as the job leaves it, written as the app. */
const finish = (id: string) =>
  tenantSql(t, 'client', [
    [
      `update tenant.site_entries
          set state = 'done', type_id = $3::uuid, record_id = $4::uuid, lead_command_id = $5::uuid
        where tenant_id = $1::uuid and id = $2::uuid`,
      [t.tenantId, id, newId(), newId(), newId()],
    ],
  ]);
/** An entry in `state`, stored with `over`. */
const entryIn = async (state: State, over: Partial<EntryInput> = {}): Promise<string> => {
  const { entryId } = await store({ hold: state === 'held' || state === 'failed', ...over });
  if (state === 'done') await finish(entryId);
  if (state === 'failed') await inChange(t, (tx) => closeEntry(tx, entryId, 'cancelled'));
  expect((await entry(entryId)).state).toBe(state);
  return entryId;
};
const release = (id: string, outcomeId: string) =>
  inChange(t, (tx) => releaseEntry(tx, id, outcomeId));
const close = (id: string, code: string) => inChange(t, (tx) => closeEntry(tx, id, code));
const bookingOutcome = (of: MadeSite = site) =>
  inChange(t, (tx) => recordSiteOutcome(tx, outcome(of, { via: 'booking', kind: 'booking' }))).then(
    (made) => made.id,
  );

describe('storeEntry', () => {
  it('stores what was sent, with one event that holds the id', async () => {
    const given = input({
      kind: 'booking',
      reference: 'booking:17',
      suspect: true,
      landingUrl: LANDING,
      consent: 'granted',
    });
    const made = await inChange(t, (tx) => storeEntry(tx, given));
    expect(made).toEqual({ entryId: expect.any(String), repeated: false });
    expect(await entry(made.entryId)).toEqual({
      tenant_id: t.tenantId,
      id: made.entryId,
      site_id: site.siteId,
      version_id: site.versionId,
      page_key: 'home',
      section_id: 'contact',
      kind: 'booking',
      reference: 'booking:17',
      command_id: given.ticket.command,
      answers: { person: given.person, items: given.answers },
      state: 'received',
      suspect: true,
      person_keys: personKeys(t.tenantId, given.person),
      visitor_id: null,
      // Nobody is known, so nobody agreed: `visitorNow` cuts and denies.
      landing: CUT,
      consent: 'denied',
      type_id: null,
      record_id: null,
      lead_command_id: null,
      outcome_id: null,
      error_code: null,
      told_at: null,
      created_at: expect.any(Date),
    });
    expect((await topics()).filter((e) => e.includes(made.entryId))).toEqual([
      `site.entry.stored {"id":"${made.entryId}"}`,
    ]);
    expect((await entry((await store({ hold: true })).entryId)).state).toBe('held');
  });

  it('the same command again gives the first entry and changes nothing', async () => {
    const first = await store();
    const before = await entries();
    const events = (await topics()).filter((e) => e.startsWith('site.entry.'));
    const command = (await entry(first.entryId)).command_id as string;
    const again = await store({
      ticket: { ...input().ticket, command },
      hold: true,
      person: { name: 'Somebody Else', email: null, phone: null },
    });
    expect(again).toEqual({ entryId: first.entryId, repeated: true });
    expect(await entries()).toEqual(before);
    expect((await topics()).filter((e) => e.startsWith('site.entry.'))).toEqual(events);
  });

  it('20 at once: one row for one command, 20 rows for 20 commands', async () => {
    const before = (await entries()).length;
    const { ticket } = input();
    const same = await Promise.all(Array.from({ length: 20 }, () => store({ ticket })));
    expect(new Set(same.map((s) => s.entryId)).size).toBe(1);
    expect(same.filter((s) => !s.repeated)).toHaveLength(1);
    expect((await entries()).length).toBe(before + 1);
    const each = await Promise.all(Array.from({ length: 20 }, () => store()));
    expect(new Set(each.map((s) => s.entryId)).size).toBe(20);
    expect(each.some((s) => s.repeated)).toBe(false);
    expect((await entries()).length).toBe(before + 21);
  });

  it('a transaction that is killed leaves nothing, and the command is free', async () => {
    await store();
    const [before, given] = [await entries(), input()];
    const events = await topics();
    await expect(
      inChange(t, async (tx) => {
        await storeEntry(tx, given);
        await tx.query('select pg_terminate_backend(pg_backend_pid())');
      }),
    ).rejects.toThrow();
    expect(await entries()).toEqual(before);
    expect(await topics()).toEqual(events);
    expect(await inChange(t, (tx) => storeEntry(tx, given))).toMatchObject({ repeated: false });
  });

  it('refuses what makes no sense, names the field, and writes nothing', async () => {
    const before = await entries();
    const secret = 'anna@secret.example.test';
    const place = input().ticket;
    const cases: [string, object][] = [
      ['site.tenantId', { site: { ...input().site, tenantId: newId() } }],
      ['site.siteId', { site: { ...input().site, siteId: secret } }],
      ['ticket.command', { ticket: { ...place, command: secret } }],
      ['ticket.versionId', { ticket: { ...place, versionId: secret } }],
      ['ticket.pageKey', { ticket: { ...place, pageKey: secret.repeat(9) } }],
      ['ticket.sectionId', { ticket: { ...place, sectionId: `${secret}\0` } }],
      ['kind', { kind: secret }],
      ['reference', { reference: secret.repeat(9) }],
      ['reference', { reference: '' }],
      ['hold', { hold: secret }],
      ['suspect', { suspect: undefined }],
      ['consent', { consent: secret }],
      ['landingUrl', { landingUrl: { secret } }],
      ['visitorId', { visitorId: secret }],
      ['person.phone', { person: { name: 'Anna', email: null, phone: secret.repeat(9) } }],
      ['answers[0].value', { answers: [{ label: 'Day', kind: 'date', value: secret }] }],
    ];
    for (const [field, over] of cases) {
      const error = await store(over as Partial<EntryInput>).catch((e: unknown) => e as Error);
      expect(error, field).toMatchObject({ name: 'EntryError', code: 'invalid' });
      expect((error as Error).message).toBe(`site entry: ${field} is not valid`);
      expect(inspect(error, { showHidden: true })).not.toContain('secret');
    }
    expect(await entries()).toEqual(before);
  });

  it('takes as many bytes as the table does, and not one more', async () => {
    const full = (last: string): EntryAnswer[] => [
      ...Array.from(
        { length: 3 },
        (): EntryAnswer => ({
          label: 'More, and more: "all"',
          kind: 'longText',
          value: '\n"\\\u0001'.padEnd(ENTRY_MAX.longText, 'b'),
        }),
      ),
      { label: 'Urgent', kind: 'yesNo', value: true },
      { label: 'Last', kind: 'longText', value: last },
    ];
    const lengthOf = (id: string) =>
      getTenantDb(t.tenantId)
        .read((tx) =>
          tx.query<{ n: number }>(
            `select octet_length(answers::text)::int as n from tenant.site_entries
              where tenant_id = $1::uuid and id = $2::uuid`,
            [tx.tenantId, id],
          ),
        )
        .then((rows) => rows[0]?.n as number);
    const some = await store({ answers: full('') });
    const room = ENTRY_MAX.bytes - (await lengthOf(some.entryId));
    const most = await store({ answers: full('a'.repeat(room)) });
    expect(await lengthOf(most.entryId)).toBe(ENTRY_MAX.bytes);
    await expect(store({ answers: full('a'.repeat(room + 1)) })).rejects.toMatchObject({
      message: 'site entry: answers is not valid',
    });
  });
});

describe('releaseEntry and closeEntry', () => {
  it('release: received, no longer suspect, with its outcome; again: nothing', async () => {
    const id = await entryIn('held', { kind: 'booking', suspect: true });
    const before = await entry(id);
    const outcomeId = await bookingOutcome();
    await release(id, outcomeId);
    const released = { ...before, state: 'received', suspect: false, outcome_id: outcomeId };
    expect(await entry(id)).toEqual(released);
    await release(id, outcomeId);
    expect(await entry(id)).toEqual(released);
    await expect(release(id, await bookingOutcome())).rejects.toMatchObject({
      name: 'EntryError',
      code: 'wrong_state',
    });
    await finish(id);
    const done = await entry(id);
    await release(id, outcomeId);
    expect(await entry(id)).toEqual(done);
    // At once: one of them does it.
    const other = await entryIn('held', { kind: 'booking' });
    const its = await bookingOutcome();
    await Promise.all(Array.from({ length: 6 }, () => release(other, its)));
    expect(await entry(other)).toMatchObject({ state: 'received', outcome_id: its });
  });

  it('release of an entry whose person was erased meanwhile leaves it as it is, also without the outcome', async () => {
    const id = await entryIn('held', { kind: 'booking' });
    await inChange(t, (tx) => endWithoutLead(tx, { id }, 'person_erased', { all: true }));
    const erased = await entry(id);
    await release(id, await bookingOutcome());
    expect(await entry(id)).toEqual(erased);
    await release(id, newId());
    expect(await entry(id)).toEqual(erased);
  });

  it('refuses another state, an outcome that is not there, and an entry that is not there', async () => {
    const outcomeId = await bookingOutcome();
    for (const state of ['received', 'done', 'failed'] as const) {
      const id = await entryIn(state);
      const before = await entry(id);
      await expect(release(id, outcomeId), state).rejects.toMatchObject({ code: 'wrong_state' });
      if (state !== 'failed') {
        await expect(close(id, 'cancelled'), state).rejects.toMatchObject({ code: 'wrong_state' });
      }
      expect(await entry(id)).toEqual(before);
    }
    const held = await entryIn('held');
    await expect(release(held, newId())).rejects.toMatchObject({
      message: 'site entry: outcomeId is not valid',
    });
    await expect(release(newId(), outcomeId)).rejects.toMatchObject({ code: 'no_entry' });
    await expect(close(newId(), 'cancelled')).rejects.toMatchObject({ code: 'no_entry' });
    await expect(close(held, 'Not a code')).rejects.toMatchObject({ code: 'invalid' });
    await expect(close('anna', 'cancelled')).rejects.toMatchObject({ code: 'invalid' });
    expect((await entry(held)).state).toBe('held');
  });

  it('close: failed, without a trace of the visit, the words kept; again: nothing', async () => {
    const visitorId = newId();
    await visitors.add(site.siteId, visitorId);
    const id = await entryIn('held', { visitorId, landingUrl: LANDING, consent: 'granted' });
    const before = await entry(id);
    expect(before).toMatchObject({ visitor_id: visitorId, landing: LANDING, consent: 'granted' });
    await close(id, 'cancelled');
    const closed = {
      ...before,
      state: 'failed',
      error_code: 'cancelled',
      consent: 'denied',
      visitor_id: null,
      landing: null,
    };
    expect(await entry(id)).toEqual(closed);
    await close(id, 'expired');
    expect(await entry(id)).toEqual(closed);
  });

  it('an end with `all` leaves no word, no key and no lead; what has ended is not ended again', async () => {
    const id = await entryIn('received');
    await tenantSql(t, 'client', [
      [
        `update tenant.site_entries set type_id = $2::uuid, record_id = $3::uuid,
           lead_command_id = $4::uuid where id = $1::uuid`,
        [id, newId(), newId(), newId()],
      ],
    ]);
    const end = (code: string) =>
      inChange(t, (tx) => endWithoutLead(tx, { id }, code, { all: true }));
    await end('lead_gone');
    expect(await entry(id)).toMatchObject({
      state: 'failed',
      error_code: 'lead_gone',
      answers: null,
      person_keys: [],
      type_id: null,
      record_id: null,
      lead_command_id: null,
    });
    await expect(end('person_erased')).rejects.toMatchObject({ code: 'wrong_state' });
    const done = await entryIn('done');
    await expect(
      inChange(t, (tx) => endWithoutLead(tx, { id: done }, 'lead_gone')),
    ).rejects.toMatchObject({ code: 'wrong_state' });
  });
});

describe('the guard of the table', () => {
  /** `ok`, or the code and message of what refused it; each statement alone, nothing kept. */
  const tried = (role: DbRole, id: string, statement: string) =>
    withConn(role, t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      try {
        const rows = await c.query(statement.replaceAll(':id', `'${id}'::uuid`));
        return rows.length > 0 ? 'ok' : 'no row';
      } catch (error) {
        const { code, message } = error as { code: string; message: string };
        return `${code}:${message}`;
      } finally {
        await c.query('rollback');
      }
    });
  const update = (set: string) =>
    `update tenant.site_entries set ${set} where id = :id returning 1`;
  const FIXED = '42501:SITE_ROW_FIXED';
  const ANY = 'gen_random_uuid()';
  const HEX = 'a'.repeat(64);

  const states: State[] = ['held', 'received', 'done', 'failed'];
  const ids = {} as Record<State, string>;
  beforeAll(async () => {
    for (const state of states) ids[state] = await entryIn(state, { reference: 'r1' });
  });

  it.each(['client', 'admin'] as const)(
    'refuses to erp_%s what was sent, in every state',
    async (role) => {
      const never = [
        `tenant_id = ${ANY}`,
        `id = ${ANY}`,
        `site_id = ${ANY}`,
        `version_id = ${ANY}`,
        `page_key = 'other'`,
        `section_id = 'other'`,
        `kind = 'order'`,
        `reference = 'r2'`,
        'reference = null',
        `command_id = ${ANY}`,
        `created_at = created_at + interval '1 microsecond'`,
        `person_keys = '{${HEX}}'`,
        'person_keys = person_keys[1:1]',
        `answers = '{}'`,
        `answers = 'null'`,
        `answers = answers || '{"items": []}'`,
      ];
      for (const state of states) {
        for (const set of never) {
          expect(await tried(role, ids[state], update(set)), `${state}: ${set}`).toBe(FIXED);
        }
        if (state !== 'held') {
          expect(await tried(role, ids[state], update(`state = 'held'`)), state).toBe(FIXED);
        }
        const over = `insert into tenant.site_entries
        select (jsonb_populate_record(e, '{"answers": {"person": {}}}')).*
          from tenant.site_entries e where id = :id
        on conflict (tenant_id, id) do update set answers = excluded.answers returning 1`;
        expect(await tried(role, ids[state], over), state).toBe(FIXED);
      }
    },
  );

  it.each(['client', 'admin'] as const)(
    'refuses to erp_%s to open what has ended',
    async (role) => {
      for (const state of ['done', 'failed'] as const) {
        for (const set of [
          `state = 'received'`,
          `state = '${state === 'done' ? 'failed' : 'done'}', consent = 'denied'`,
          `type_id = ${ANY}, record_id = ${ANY}`,
          `record_id = ${ANY}`,
          `lead_command_id = ${ANY}`,
        ]) {
          expect(await tried(role, ids[state], update(set)), `${state}: ${set}`).toBe(FIXED);
        }
      }
    },
  );

  it.each(['client', 'admin'] as const)(
    'refuses to erp_%s to give back a consent',
    async (role) => {
      for (const state of states) {
        const set = `consent = 'granted'`;
        expect(await tried(role, ids[state], update(set)), state).toBe(FIXED);
      }
      expect(await tried(role, ids.done, update(`consent = 'denied'`))).toBe('ok');
    },
  );

  describe('what a visit left', () => {
    type Trace = 'granted' | 'cut' | 'empty';
    const WHOLE = `'https://www.example.test/offer?utm_source=paper&gclid=Click988'`;
    /** One entry of each state that can hold it, for each trace; `failed` holds none. */
    const held: [State, Trace][] = (['held', 'received', 'done'] as const).flatMap((state) =>
      (['granted', 'cut', 'empty'] as const).map((trace): [State, Trace] => [state, trace]),
    );
    const kept: [State, Trace][] = [...held, ['failed', 'empty']];
    /** The entry of each of them, by `state, trace`. */
    const made = new Map<string, string>();
    const madeId = (state: State, trace: Trace): string => {
      const id = made.get(`${state}, ${trace}`);
      if (!id) throw new Error('no such entry');
      return id;
    };
    beforeAll(async () => {
      for (const [state, trace] of held) {
        const visitorId = newId();
        await visitors.add(site.siteId, visitorId);
        const visit = { visitorId, landingUrl: LANDING, consent: 'granted' } as const;
        const id = await entryIn(state, { reference: 'r1', ...visit });
        if (trace !== 'granted') {
          const who = { siteId: site.siteId, visitorId, all: trace === 'empty' };
          await visitors.takeBack(getTenantDb(t.tenantId), who);
        }
        made.set(`${state}, ${trace}`, id);
      }
      made.set('failed, empty', ids.failed);
    });
    /** The same change as an update and as `on conflict do update`, by both unique keys. */
    const ways = (set: string): string[] => [
      update(set),
      ...['id', 'command_id'].map(
        (key) => `insert into tenant.site_entries select * from tenant.site_entries where id = :id
          on conflict (tenant_id, ${key}) do update set ${set} returning 1`,
      ),
    ];

    // One test for each entry: all of them at once are some 800 statements, each on a transaction.
    it.each(
      (['client', 'admin'] as const).flatMap((role) =>
        kept.map(([state, trace]) => [role, state, trace] as const),
      ),
    )(
      'refuses to erp_%s another visitor, a consent after a withdrawal and a landing that is not cut (%s, %s)',
      async (role, state, trace) => {
        const id = madeId(state, trace);
        const UNCUT =
          '23514:new row for relation "site_entries" violates check constraint "site_entries_denied_landing"';
        const visitor = [`visitor_id = ${ANY}`, `visitor_id = ${ANY}, consent = 'denied'`];
        const denied = [
          `landing = ${WHOLE}`,
          `landing = '//www.example.test/offer'`,
          `landing = '/offer?gclid=Click987'`,
          `landing = '/offer?utm_source=paper&gclid=Click987'`,
          `landing = '/offer?utm_=paper'`,
          `landing = '/offer#Click987'`,
          `landing = 'offer'`,
        ];
        const never: Record<Trace, string[]> = {
          granted: visitor,
          cut: [
            ...visitor,
            ...denied,
            `landing = '/other'`,
            `landing = '/offer?utm_source=paper&utm_term=more'`,
            `consent = 'unknown'`,
            `consent = 'granted'`,
            `consent = 'unknown', landing = ${WHOLE}`,
          ],
          empty: [
            ...visitor,
            ...denied,
            `landing = '/offer'`,
            `consent = 'unknown'`,
            `consent = 'granted'`,
          ],
        };
        // What the guard lets through meets the check of the table.
        const uncut: Record<Trace, string[]> = {
          // The first one leaves the whole address as it stands.
          granted: [
            `consent = 'denied'`,
            `consent = 'denied', visitor_id = null`,
            ...denied.map((set) => `consent = 'denied', ${set}`),
          ],
          cut: [`landing = ''`],
          empty: [],
        };
        for (const [sets, answer] of [
          [never[trace], FIXED],
          [uncut[trace], UNCUT],
        ] as const) {
          for (const statement of sets.flatMap(ways)) {
            expect(await tried(role, id, statement), `${state}, ${trace}: ${statement}`).toBe(
              answer,
            );
          }
        }
        if (trace !== 'granted') return;
        // A new row that says denied beside the whole address, in each of these states.
        const added = `insert into tenant.site_entries
          select (jsonb_populate_record(e, jsonb_build_object('id', ${ANY}, 'command_id', ${ANY},
            'consent', 'denied'))).* from tenant.site_entries e where id = :id returning 1`;
        expect(await tried(role, id, added), state).toBe(UNCUT);
      },
    );

    it.each(['client', 'admin'] as const)(
      'lets erp_%s cut and empty it, and move on an entry that holds it',
      async (role) => {
        const back = [
          `consent = 'denied', landing = '${CUT}'`,
          `consent = 'denied', landing = null, visitor_id = null`,
          ['visitor_id', 'landing', 'consent'].map((c) => `${c} = site_entries.${c}`).join(', '),
          'landing = null',
          'visitor_id = null',
          `told_at = now(), outcome_id = null`,
        ];
        for (const [state, trace] of kept) {
          const id = madeId(state, trace);
          // Cutting an address that was emptied is nothing any function does.
          for (const set of trace === 'empty' ? back.slice(1) : back) {
            for (const statement of ways(set)) {
              expect(await tried(role, id, statement), `${state}, ${trace}: ${statement}`).toBe(
                'ok',
              );
            }
          }
        }
      },
    );
  });

  it.each(['client', 'admin'] as const)(
    'lets erp_%s move an entry on, empty and delete it',
    async (role) => {
      const lead = `type_id = ${ANY}, record_id = ${ANY}, lead_command_id = ${ANY}`;
      const none = 'type_id = null, record_id = null, lead_command_id = null';
      const allowed: [State, string][] = [
        ['held', `state = 'received', outcome_id = ${ANY}`],
        ['received', lead],
        ['received', none],
        ['received', `${lead}, state = 'done', error_code = null`],
        ['received', `state = 'failed', consent = 'denied', error_code = 'lead_gone'`],
        ['done', `${none}, answers = null, person_keys = '{}', landing = null`],
        ['done', `told_at = now(), suspect = false, outcome_id = ${ANY}`],
        ['failed', `answers = null, person_keys = '{}'`],
      ];
      for (const [state, set] of allowed) {
        expect(await tried(role, ids[state], update(set)), `${state}: ${set}`).toBe('ok');
      }
      for (const state of states) {
        const gone = 'delete from tenant.site_entries where id = :id returning 1';
        expect(await tried(role, ids[state], gone), state).toBe('ok');
      }
    },
  );

  it.each(['client', 'admin'] as const)(
    'no failed row says granted or keeps a visit, for erp_%s',
    async (role) => {
      for (const set of [`consent = 'unknown'`, `visitor_id = ${ANY}`, `landing = '/offer'`]) {
        expect(await tried(role, ids.failed, update(set)), set).toBe(FIXED);
      }
      // The guard is asked first there. A new row, and one that fails while it holds them, meet the check.
      const trace = /^23514:.*site_entries_failed_trace/;
      for (const over of [
        `'consent', 'granted'`,
        `'consent', 'unknown'`,
        `'visitor_id', ${ANY}`,
        `'landing', '/offer'`,
      ]) {
        const made = `insert into tenant.site_entries
        select (jsonb_populate_record(e, jsonb_build_object('id', ${ANY}, 'command_id', ${ANY},
          ${over}))).* from tenant.site_entries e where id = :id returning 1`;
        expect(await tried(role, ids.failed, made), over).toMatch(trace);
      }
      expect(await tried(role, ids.received, update(`state = 'failed'`))).toMatch(trace);
    },
  );

  it.each(['client', 'admin'] as const)(
    'no entry keeps the keys of a person whose words are emptied, for erp_%s',
    async (role) => {
      for (const state of states) {
        expect(await tried(role, ids[state], update('answers = null')), state).toMatch(
          /^23514:.*site_entries_keys_answers/,
        );
      }
    },
  );
});

describe('a withdrawal of consent', () => {
  const newVisitor = async (): Promise<string> => {
    const visitorId = newId();
    await visitors.add(site.siteId, visitorId);
    return visitorId;
  };
  const granted = (visitorId: string) => ({
    visitorId,
    landingUrl: LANDING,
    consent: 'granted' as const,
  });
  const back = (visitorId: string, all: boolean) =>
    visitors.takeBack(getTenantDb(t.tenantId), { siteId: site.siteId, visitorId, all });
  const EMPTY = { consent: 'denied', visitor_id: null, landing: null };
  const signal = () => {
    let give = (): void => {};
    const given = new Promise<void>((resolve) => {
      give = resolve;
    });
    return { given, give };
  };
  const pause = () => new Promise((resolve) => setTimeout(resolve, 200));

  it('before: the entry is stored without a trace', async () => {
    const visitorId = await newVisitor();
    await back(visitorId, false);
    const cut = await store(granted(visitorId));
    expect(await entry(cut.entryId)).toMatchObject({
      consent: 'denied',
      visitor_id: visitorId,
      landing: CUT,
    });
    await back(visitorId, true);
    expect(await entry((await store(granted(visitorId))).entryId)).toMatchObject(EMPTY);
  });

  it.each<State>(['held', 'received', 'done', 'failed'])(
    'after, %s: nothing is left',
    async (state) => {
      const visitorId = await newVisitor();
      const [first, second] = [
        await entryIn(state, granted(visitorId)),
        await entryIn(state, granted(visitorId)),
      ];
      const neighbour = await store(granted(await newVisitor()));
      const kept = await entry(neighbour.entryId);
      const before = [await entry(first), await entry(second)];
      const ended = state === 'failed';
      expect(before[0]).toMatchObject(ended ? EMPTY : { consent: 'granted', landing: LANDING });
      await back(visitorId, false);
      const cut = ended ? {} : { consent: 'denied', landing: CUT };
      expect([await entry(first), await entry(second)]).toEqual(
        before.map((row) => ({ ...row, ...cut })),
      );
      await back(visitorId, true);
      expect([await entry(first), await entry(second)]).toEqual(
        before.map((row) => ({ ...row, ...EMPTY })),
      );
      expect(await entry(neighbour.entryId)).toEqual(kept);
    },
  );

  it('the table takes every address as it is cut, also a second time', async () => {
    const host = 'https://www.example.test';
    const addresses = [
      host,
      `${host}//two//slashes/../up?UTM_Source=Paper&utm_x&gclid=Click987#part`,
      `${host}/å ä/"<b>"/🏠?utm_campaign=å ä&utm_term=a%26b%3Dc%23d&utm_=no`,
      `${host}/a\\b|c^d;e=f&g?;&=?utm_id=1?2&utm_source=`,
      // Cut in the middle of a sign, and where the rest is read as the folder above.
      `/${'a'.repeat(1997)}å`,
      `/b/å${'a'.repeat(1988)}/..b`,
      `/b/å${'a'.repeat(1989)}/.b`,
    ];
    for (const landingUrl of addresses) {
      const visitorId = await newVisitor();
      const { entryId } = await store({ ...granted(visitorId), landingUrl });
      let landing = (await entry(entryId)).landing as string;
      for (const _time of [1, 2, 3]) {
        landing = cutLanding(landing) as string;
        await back(visitorId, false);
        expect(await entry(entryId)).toMatchObject({ consent: 'denied', landing });
      }
      await back(visitorId, true);
      expect(await entry(entryId)).toMatchObject(EMPTY);
    }
  });

  it('during: it waits for the sending that asked first, and clears it', async () => {
    const visitorId = await newVisitor();
    const [stored, go] = [signal(), signal()];
    const order: string[] = [];
    const given = input(granted(visitorId));
    const write = inChange(t, async (tx) => {
      const made = await storeEntry(tx, given);
      stored.give();
      await go.given;
      order.push('sending');
      return made;
    });
    await stored.given;
    const withdrawal = back(visitorId, true).then(() => order.push('withdrawal'));
    await pause();
    expect(order).toEqual([]);
    go.give();
    const { entryId } = await write;
    await withdrawal;
    expect(order).toEqual(['sending', 'withdrawal']);
    expect(await entry(entryId)).toMatchObject(EMPTY);
  });

  it('during: the sending waits for the withdrawal that came first, and finds nobody', async () => {
    const visitorId = await newVisitor();
    const [cleared, go] = [signal(), signal()];
    lastLine = async () => {
      cleared.give();
      await go.given;
    };
    try {
      const withdrawal = back(visitorId, true);
      await cleared.given;
      let done = false;
      const write = store(granted(visitorId)).then((made) => {
        done = true;
        return made;
      });
      await pause();
      expect(done).toBe(false);
      go.give();
      await withdrawal;
      expect(await entry((await write).entryId)).toMatchObject(EMPTY);
    } finally {
      go.give();
      lastLine = async () => {};
    }
  });

  it('locks the entries in the order of their ids', async () => {
    const visitorId = await newVisitor();
    const [first, second] = [await store(granted(visitorId)), await store(granted(visitorId))];
    expect(first.entryId < second.entryId).toBe(true);
    // Written anew with other indexed values, the first one lies behind the second in table and index.
    await tenantSql(t, 'client', [
      [
        'update tenant.site_entries set type_id = $2::uuid, record_id = $3::uuid where id = $1::uuid',
        [first.entryId, newId(), newId()],
      ],
    ]);
    let clearing: Promise<unknown> = Promise.resolve();
    const free = await inChange(t, async (tx) => {
      const lock = (id: string, how: string) =>
        tx.query(
          `select 1 from tenant.site_entries where tenant_id = $1::uuid and id = $2::uuid
           for update ${how}`,
          [tx.tenantId, id],
        );
      await lock(first.entryId, '');
      clearing = back(visitorId, true);
      await pause();
      return lock(second.entryId, 'skip locked');
    });
    await clearing;
    expect(free).toHaveLength(1);
  });

  it('200 rounds against a release and a close at the same time: no deadlock, no trace', async () => {
    for (let round = 0; round < 200; round += 1) {
      const visitorId = await newVisitor();
      const held = { ...granted(visitorId), hold: true, kind: 'booking' as const };
      const [one, two] = [await store(held), await store(held)];
      const booked = () =>
        inChange(t, async (tx) => {
          const booking = outcome(site, {
            ...granted(visitorId),
            via: 'booking',
            kind: 'booking',
          });
          const made = await recordSiteOutcome(tx, booking);
          await releaseEntry(tx, one.entryId, made.id);
        });
      const acts = [booked, () => back(visitorId, round % 4 < 2), () => close(two.entryId, 'gone')];
      if (round % 2 === 1) acts.reverse();
      await Promise.all(acts.map((act) => act()));
      const [released, closed] = [await entry(one.entryId), await entry(two.entryId)];
      const all = round % 4 < 2;
      expect(released, `round ${round}`).toMatchObject({
        state: 'received',
        consent: 'denied',
        visitor_id: all ? null : visitorId,
        landing: all ? null : CUT,
      });
      expect(closed, `round ${round}`).toMatchObject({ state: 'failed', ...EMPTY });
    }
  }, 120_000);
});

describe('what a stranger wrote', () => {
  it('stands in answers and landing alone: not in the audit, the outbox, a log or an error', async () => {
    const logged: unknown[][] = [];
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const spies = methods.map((method) =>
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logged.push(args);
      }),
    );
    try {
      const visitorId = newId();
      await visitors.add(site.siteId, visitorId);
      const mark = 'Wombat';
      const marked: Partial<EntryInput> = {
        person: {
          name: `${mark} Name`,
          email: `${mark}@customer.example.test`,
          phone: `+46 70 123 45 67 ${mark}`,
        },
        answers: (['message', 'text', 'longText', 'choice'] as const).map((kind) => ({
          label: 'Question',
          kind,
          value: `${mark} ${kind}`,
        })),
        visitorId,
        landingUrl: `https://www.example.test/${mark}?utm_source=${mark}&gclid=${mark}`,
        consent: 'granted',
      };
      const { entryId } = await store({ ...marked, hold: true });
      const row = await entry(entryId);
      const holds = Object.entries(row).filter(([, v]) => JSON.stringify(v)?.includes(mark));
      expect(holds.map(([column]) => column).sort()).toEqual(['answers', 'landing']);
      for (const value of [marked.person, marked.answers]) {
        for (const text of JSON.stringify(value).match(/Wombat[^"]*/g) ?? []) {
          expect(JSON.stringify(row.answers)).toContain(text);
        }
      }

      const everywhere = async (): Promise<string[]> => {
        const found: string[] = [];
        await withConn('migrator', t.target, async (c) => {
          await c.query('begin');
          await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
          for (const table of Object.keys(TENANT_TABLES)) {
            const [seen] = await c.query<{ n: number }>(
              `select count(*)::int as n from tenant."${table}" x
                where x.tenant_id = $1::uuid and to_jsonb(x)::text ilike $2`,
              [t.tenantId, `%${mark}%`],
            );
            if (seen?.n) found.push(table);
          }
          await c.query('rollback');
        });
        return found;
      };
      expect(await everywhere()).toEqual(['site_entries']);
      await release(entryId, await bookingOutcome());
      const other = await store({ ...marked, hold: true });
      await close(other.entryId, 'cancelled');
      await visitors.takeBack(getTenantDb(t.tenantId), {
        siteId: site.siteId,
        visitorId,
        all: false,
      });
      expect(await everywhere()).toEqual(['site_entries']);
      expect(await tracesOf(t)).not.toContain(mark);
      expect(await tracesOf(t)).not.toContain(visitorId);

      // A site that is not there: the database itself refuses, with the row in its hands.
      const nowhere = { ...input().site, siteId: newId() };
      for (const over of [{ site: nowhere }, { answers: [{ label: 'Day', kind: 'date' }] }]) {
        const wrong = { ...marked, visitorId: null, ...over } as Partial<EntryInput>;
        const error = await store(wrong).then(
          () => null,
          (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(Error);
        expect(inspect(error, { showHidden: true, depth: 9 })).not.toContain(mark);
      }
      // A check the store would have to have missed: the error of the statement itself names no row.
      const refused = await inChange(t, (tx) =>
        storeEntry(
          {
            ...tx,
            query: (text: string, p?: readonly unknown[]) =>
              tx.query(
                text,
                p?.map((v) => (v === 'contact' ? '' : v)),
              ),
          } as typeof tx,
          input(marked),
        ),
      ).catch((e: unknown) => e);
      expect(refused).toMatchObject({ code: '23514' });
      expect(inspect(refused, { showHidden: true, depth: 9 })).not.toContain(mark);
      // A connection lost while the insert waits for another sending of its command: the driver fails
      // the whole change with its own error, whatever the store threw.
      const twice = { ...marked, ticket: input().ticket };
      const lost = await inChange(t, async (tx) => {
        await storeEntry(tx, input(twice));
        let pid = 0;
        const second = inChange(t, async (other) => {
          const [own] = await other.query<{ pid: number }>('select pg_backend_pid() as pid');
          pid = own?.pid ?? 0;
          return storeEntry(other, input(twice));
        }).catch((e: unknown) => e);
        await withConn('client', t.target, async (c) => {
          const waits = `select 1 from pg_stat_activity where pid = $1::int and wait_event_type = 'Lock'`;
          await vi.waitFor(async () => expect(await c.query(waits, [pid])).toHaveLength(1), 5_000);
          await c.query('select pg_terminate_backend($1::int)', [pid]);
        });
        return second;
      });
      expect(lost).toMatchObject({ code: '57P01' });
      expect(inspect(lost, { showHidden: true, depth: 9 })).not.toContain(mark);
      expect(inspect(logged, { depth: 9 })).not.toContain(mark);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
});
