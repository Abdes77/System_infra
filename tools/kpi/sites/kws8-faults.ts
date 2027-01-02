// KWS8 (./kws8.mjs): every fault the judge has to see, planted once before anything is counted, in
// the rows of a real history that was played without a kill and is right. Each is planted past the
// guards of the tables, read and judged as every history is, and undone.
import { type Facts, type Fault, type FaultKind, judge } from './kws8-judge.ts';
import type { Contact, History, PlannedPerson } from './kws8-plan.ts';

export type Query = <R>(text: string, params?: unknown[]) => Promise<R[]>;

/** The number of the history of the proof; no run has it. */
const PROOF = 9_001;
const BEA = 'bea@people.example.test';
const KNOWN_PHONE = '+46 70 900 10 02';

const person = (name: string, contacts: Omit<Contact, 'name'>[], more = {}): PlannedPerson => ({
  known: [],
  visitor: true,
  atOnce: false,
  sendings: contacts.map((contact) => ({
    name: `Person ${PROOF} ${name}`,
    ...contact,
    script: true,
    manner: 'once',
    waitMs: 0,
    cutMs: 0,
  })),
  ...more,
});

/**
 * Three people: one takes the consent back, one is known by the e-mail and one by the phone. And an
 * order that is not paid. Nothing is killed.
 */
export function proofHistory(): History {
  return {
    n: PROOF,
    crowded: false,
    people: [
      person('Ada', [{ email: 'ada@people.example.test', phone: '+46 70 900 10 01' }]),
      person('Bea', [{ email: BEA.toUpperCase(), phone: null }], {
        known: [{ name: `Person ${PROOF} Bea known`, email: BEA, phone: null }],
      }),
      person('Cai', [{ email: null, phone: '0046709001002' }], {
        known: [{ name: `Person ${PROOF} Cai known`, email: null, phone: KNOWN_PHONE }],
      }),
    ],
    holds: [
      {
        person: 1,
        name: `Person ${PROOF} Bea`,
        email: BEA,
        phone: null,
        kind: 'order',
        suspect: false,
        end: 'close',
      },
    ],
    kill: null,
    killAfterMs: 0,
    early: false,
    pair: null,
    back: { moment: 'after', all: true },
    lead: null,
    decide: [1],
  };
}

/** The ids the plants need, and the table of the leads. */
interface Of {
  /** Ada's, Bea's and Cai's entries, and the one that was closed. */
  ada: string;
  bea: string;
  cai: string;
  closed: string;
  /** The leads that were there before. */
  beaLead: string;
  caiLead: string;
  records: string;
  fields: Facts['fields'];
}
interface Plant {
  what: string;
  kind: FaultKind;
  /** What the judge has to say of it, not only that something is wrong. */
  why: RegExp;
  plant: (query: Query, of: Of) => Promise<unknown[]>;
}

/** A row once more with other values in some columns. */
const again = (table: string, id: string, other: Record<string, unknown>): [string, unknown[]] => [
  `insert into ${table}
       select (jsonb_populate_record(r, $2::jsonb)).* from ${table} r where r.id = $1::uuid
     returning id`,
  [id, other],
];
const ENTRIES = 'tenant.site_entries';
const OUTCOMES = 'tenant.site_outcomes';
const uuid = (): string => crypto.randomUUID();
const change = (query: Query, table: string, id: string, set: string, ...more: unknown[]) =>
  query(`update ${table} set ${set} where id = $1::uuid returning id`, [id, ...more]);

export const PLANTS: readonly Plant[] = [
  {
    what: 'an entry deleted',
    kind: 'lost',
    why: /deleted, and nobody asked/,
    plant: (query, { ada }) =>
      query(`delete from ${ENTRIES} where id = $1::uuid returning id`, [ada]),
  },
  {
    what: 'an entry that was never stored though its sender was told "sent"',
    kind: 'lost',
    why: /answered "sent" and never stored/,
    plant: async (query, { ada }) => {
      // Past the log, too, as if it had never been there.
      const gone = await query(`delete from ${ENTRIES} where id = $1::uuid returning id`, [ada]);
      await query('delete from kws8.log where id = $1::uuid', [ada]);
      return gone;
    },
  },
  {
    what: 'an entry with other words',
    kind: 'lost',
    why: /its words are not the ones/,
    plant: (query, { ada }) =>
      change(query, ENTRIES, ada, `answers = jsonb_set(answers, '{person,phone}', '"+46700"')`),
  },
  {
    what: 'an entry that was emptied',
    kind: 'lost',
    why: /emptied/,
    plant: (query, { ada }) => change(query, ENTRIES, ada, `answers = null, person_keys = '{}'`),
  },
  {
    what: 'an entry nobody works on',
    kind: 'lost',
    why: /nobody works on it/,
    plant: (query, { ada }) => change(query, ENTRIES, ada, `state = 'received'`),
  },
  {
    what: 'an entry held back as suspect',
    kind: 'lost',
    why: /suspect afterwards/,
    plant: (query, { ada }) => change(query, ENTRIES, ada, `state = 'received', suspect = true`),
  },
  {
    what: 'an entry done with a lead that is not there',
    kind: 'lost',
    why: /a lead that is not there/,
    plant: (query, { ada }) => change(query, ENTRIES, ada, 'record_id = $2::uuid', uuid()),
  },
  {
    what: "an entry done with somebody else's lead",
    kind: 'lost',
    why: /somebody else's lead/,
    plant: (query, { ada, beaLead }) =>
      change(query, ENTRIES, ada, 'record_id = $2::uuid', beaLead),
  },
  {
    what: 'an entry done and no outcome',
    kind: 'lost',
    why: /without an outcome/,
    plant: (query, { ada }) =>
      query(`delete from ${OUTCOMES} where source_id = $1::uuid returning id`, [ada]),
  },
  {
    what: 'an entry stored twice',
    kind: 'twice',
    why: /stored 2 times/,
    plant: (query, { ada }) =>
      query(...again(ENTRIES, ada, { id: uuid(), command_id: uuid(), lead_command_id: null })),
  },
  {
    what: 'a form held back as suspect for a while',
    kind: 'lost',
    why: /suspect without a reason/,
    plant: (query, { ada }) =>
      query(
        `update kws8.log set new = new || '{"suspect": true}'
          where id = $1::uuid and op = 'insert' returning id`,
        [ada],
      ),
  },
  {
    what: 'an entry with two outcomes',
    kind: 'twice',
    why: /two outcomes/,
    plant: async (query, { ada }) => {
      const [one] = await query<{ id: string }>(
        `select id::text as id from ${OUTCOMES} where source_id = $1::uuid`,
        [ada],
      );
      // As the calendar would have written it: the table takes only one of the same kind.
      const id = uuid();
      const made = await query(...again(OUTCOMES, one?.id ?? '', { id, source_id: uuid() }));
      await change(query, ENTRIES, ada, 'outcome_id = $2::uuid', id);
      return made;
    },
  },
  {
    what: 'a lead doubled by e-mail, in other letters',
    kind: 'doubled',
    why: /the same e-mail/,
    plant: async (query, { beaLead, records, fields }) => {
      const data = { [fields.name]: 'Bea', [fields.email]: 'Bea@People.Example.Test' };
      return query(...again(records, beaLead, { id: uuid(), data }));
    },
  },
  {
    what: 'a lead doubled by phone, written another way',
    kind: 'doubled',
    why: /the same phone/,
    plant: async (query, { caiLead, records, fields }) => {
      const data = { [fields.name]: 'Cai', [fields.phone]: '(0046) 70-900 1002' };
      return query(...again(records, caiLead, { id: uuid(), data }));
    },
  },
  {
    what: 'a lead doubled for a moment, and one of them deleted again',
    kind: 'doubled',
    why: /the same phone/,
    plant: async (query, { caiLead, records, fields }) => {
      const id = uuid();
      const data = { [fields.name]: 'Cai', [fields.phone]: '004670 9001002' };
      await query(...again(records, caiLead, { id, data }));
      return query(`delete from ${records} where id = $1::uuid returning id`, [id]);
    },
  },
  {
    what: 'a field of a lead changed',
    kind: 'changed',
    why: /written again 1 times/,
    plant: (query, { beaLead, records, fields }) =>
      change(query, records, beaLead, 'data = data || $2::jsonb', {
        [fields.phone]: '+46709001009',
      }),
  },
  {
    what: 'the version of a lead changed and nothing else',
    kind: 'changed',
    why: /written again 1 times/,
    plant: (query, { beaLead, records }) =>
      change(query, records, beaLead, 'version = version + 1'),
  },
  {
    what: 'a lead changed and changed back',
    kind: 'changed',
    why: /written again 1 times/,
    plant: async (query, { caiLead, records }) => {
      await change(query, records, caiLead, 'version = version + 1');
      return change(query, records, caiLead, 'version = version - 1');
    },
  },
  {
    what: 'a lead gone',
    kind: 'changed',
    why: /the lead is gone/,
    plant: (query, { caiLead, records }) =>
      query(`delete from ${records} where id = $1::uuid returning id`, [caiLead]),
  },
  {
    what: 'a trace on the entry of a person who took the consent back',
    kind: 'trace',
    why: /the entry has granted/,
    plant: (query, { ada }) => change(query, ENTRIES, ada, `consent = 'granted'`),
  },
  {
    what: 'a trace on the outcome of a person who took the consent back',
    kind: 'trace',
    why: /the outcome has a landing address/,
    plant: (query, { ada }) =>
      query(
        `update ${OUTCOMES} set landing = '/contact?utm_source=paper' where source_id = $1::uuid
         returning id`,
        [ada],
      ),
  },
  {
    what: "an entry with somebody else's visitor",
    kind: 'trace',
    why: /somebody else's visitor/,
    plant: (query, { cai }) =>
      query(
        `update kws8.log set new = jsonb_set(new, '{visitor_id}', to_jsonb($2::text))
          where id = $1::uuid and op = 'insert' returning id`,
        [cai, uuid()],
      ),
  },
  {
    what: 'a trace on a closed entry',
    kind: 'trace',
    why: /ended without a lead and has a visitor/,
    plant: async (query, { closed }) => {
      await query(`alter table ${ENTRIES} drop constraint site_entries_failed_trace`);
      return change(query, ENTRIES, closed, 'visitor_id = $2::uuid', uuid());
    },
  },
];

/** Takes the guards of the product off its tables, for as long as the transaction lasts. */
async function unguarded(query: Query, records: string): Promise<void> {
  for (const table of [ENTRIES, OUTCOMES, records]) {
    const guards = await query<{ name: string }>(
      `select quote_ident(tgname) as name from pg_trigger
        where tgrelid = $1::regclass and not tgisinternal and tgname not like 'kws8%'`,
      [table],
    );
    for (const { name } of guards) await query(`alter table ${table} disable trigger ${name}`);
  }
}

/**
 * Plants them all, each in a transaction of its own that `undone` takes back, and gives what was
 * planted with what the judge said of it. Throws when the history was not right to begin with, or
 * when a fault is not seen for what it is.
 */
export async function plantAll(
  undone: <T>(work: (query: Query) => Promise<T>) => Promise<T>,
  factsOf: (query: Query) => Promise<Facts>,
  records: string,
): Promise<{ what: string; kind: FaultKind; seen: string }[]> {
  const right = await undone(factsOf);
  const wrong = judge(right);
  if (wrong.length > 0) {
    throw new Error(`the history of the proof is not right: ${JSON.stringify(wrong)}`);
  }
  const entryOf = (name: string, state: string): string => {
    const found = right.rows.entries.filter(
      (row) => row.answers?.person.name === `Person ${PROOF} ${name}` && row.state === state,
    );
    if (found.length !== 1) throw new Error(`${found.length} entries of ${name} are ${state}`);
    return (found[0] as { id: string }).id;
  };
  const leadOf = (name: string): string => {
    const named = `Person ${PROOF} ${name} known`;
    const found = right.before.find((row) => row.data[right.fields.name] === named);
    if (found === undefined) throw new Error(`no lead of ${name}: ${JSON.stringify(right.before)}`);
    return found.id;
  };
  const of: Of = {
    ada: entryOf('Ada', 'done'),
    bea: entryOf('Bea', 'done'),
    cai: entryOf('Cai', 'done'),
    closed: entryOf('Bea', 'failed'),
    beaLead: leadOf('Bea'),
    caiLead: leadOf('Cai'),
    records,
    fields: right.fields,
  };
  const seen: { what: string; kind: FaultKind; seen: string }[] = [];
  for (const { what, kind, why, plant } of PLANTS) {
    const faults: Fault[] = await undone(async (query) => {
      await unguarded(query, records);
      const touched = await plant(query, of);
      if (touched.length !== 1) throw new Error(`"${what}" was planted ${touched.length} times`);
      return judge(await factsOf(query));
    });
    const one = faults.find((fault) => fault.kind === kind && why.test(fault.why));
    if (one === undefined) {
      throw new Error(`the judge does not see "${what}": ${JSON.stringify(faults)}`);
    }
    seen.push({ what, kind, seen: one.why });
  }
  return seen;
}
