// KWS8 (./kws8.mjs), the judge: is an entry lost or stored twice, a lead doubled or changed, a trace
// left? Pure, and it asks nothing of the code it judges: no function of packages/ is imported here.
// It has three things to go by:
//
// - what was typed, and what the sender's own browser was answered (`sent`);
// - the rows as they lie in the tables when all is done, read by a statement of its own (`rows`);
// - every row that was ever written, as triggers of the measurement's own database noted it in the
//   change itself (`log`, ./kws8-database.ts). By it an entry is still known once it was emptied, and a
//   lead is seen that was there twice and is there once again.
//
// And what the run itself did on purpose (`acts`): only that excuses an entry that is gone or a lead
// that is no longer what it was. An excuse holds for the very entry or lead, never for a history.
//
// What counts as what:
//
// lost     A sending that was answered "sent" and was never stored with exactly its words. An entry,
//          answered or not, that is gone or empty without an excuse; whose words are not the ones
//          that were sent; that nobody works on though nobody holds it back (not done, or suspect
//          without a reason); that is done with a lead that is not there or is somebody else's; that
//          is done and no outcome says so.
// twice    The same words stored in two entries, or two outcomes of one entry. Each sending has a
//          message of its own, and a browser that sends again sends the same ticket.
// doubled  Two leads with the same e-mail, or with the same phone where no two different e-mails
//          stand against it (Q45.804), that were there at the same time, and the later one was made by
//          the run.
// changed  A lead with another value or another version than when it was made; one that is gone; one
//          that was made with values nobody of its entries sent.
// trace    An entry or an outcome of a person who took the consent back, or an entry that ended
//          without a lead, that says `granted` or has a visitor or a landing address. Of a person who
//          only took back the yes to advertising the visitor stays and the address is cut to its path
//          and `utm_` values (Q45.803). What a person sent who was no visitor any more, or never
//          was, holds no visitor, no `granted` and no more than the cut address. Nothing of a person
//          who was erased, and nothing of a lead that was deleted but that there was one.

export interface Words {
  name: string;
  email: string | null;
  phone: string | null;
  message: string;
}
export interface Sent {
  words: Words;
  kind: 'form' | 'booking' | 'order';
  /** What the sender was told in the end; `unknown`: no answer arrived. */
  said: 'sent' | 'refused' | 'unknown';
  /** It went, at least once, without the script, where the day was over: it may be suspect. */
  mayBeSuspect: boolean;
  /** Whose browser it was; null for one without a visitor's id. */
  visitorId: string | null;
}
type Json = Record<string, unknown>;
export interface EntryRow extends Json {
  id: string;
  state: string;
  kind: string;
  suspect: boolean;
  answers: { person: Omit<Words, 'message'>; items: { kind: string; value: unknown }[] } | null;
  person_keys: string[];
  visitor_id: string | null;
  landing: string | null;
  consent: string;
  record_id: string | null;
  lead_command_id: string | null;
  outcome_id: string | null;
  error_code: string | null;
}
export interface OutcomeRow extends Json {
  id: string;
  source_id: string;
  record_id: string | null;
  lead_record_id: string | null;
  visitor_id: string | null;
  landing: string | null;
  consent: string;
}
export interface LeadRow extends Json {
  id: string;
  version: number;
  deleted_at: string | null;
  data: Record<string, unknown>;
}
export interface LogRow {
  seq: number;
  what: 'entry' | 'outcome' | 'lead';
  op: 'insert' | 'update' | 'delete';
  id: string;
  old: Json | null;
  new: Json | null;
}
export interface Facts {
  sent: Sent[];
  /** The ids of the fields of a lead. */
  fields: { name: string; email: string; phone: string };
  /** The leads there were before the first sending, as rows. */
  before: LeadRow[];
  acts: {
    accepted: string[];
    discarded: string[];
    closed: string[];
    /** Held, and neither released nor closed. */
    held: string[];
    back: { visitorId: string; all: boolean }[];
    deleted: string[];
    /** What the outcome is that a held entry was released with. */
    released: { id: string; outcomeId: string }[];
    /**
     * `from` and `until`: the last row of the log before the erasure and when it was over. `there`:
     * the entries that were committed before it began.
     */
    erased: { id: string; from: number; until: number; there: string[] }[];
  };
  rows: { entries: EntryRow[]; outcomes: OutcomeRow[]; leads: LeadRow[] };
  log: LogRow[];
}
export type FaultKind = 'lost' | 'twice' | 'doubled' | 'changed' | 'trace';
export interface Fault {
  kind: FaultKind;
  why: string;
  /** Of the entry, the outcome or the lead; else the message. */
  of: string;
}

// ---------- who is who, in the judge's own few lines ----------

/** An address in small letters. */
export const emailOf = (text: unknown): string | null =>
  typeof text === 'string' && text.trim() !== '' ? text.trim().toLowerCase() : null;
/**
 * The digits of a number, `00` in front read as `+`; one without a country stays apart. Every number
 * of the run is Swedish, and a zero behind `+46` is one nobody dials: `+46 (0)70 …`.
 */
export function phoneOf(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  const digits = text.replace(/\D/g, '');
  if (digits === '') return null;
  const number = text.includes('+') ? `+${digits}` : digits.replace(/^00/, '+');
  return number.replace(/^\+460/, '+46');
}
interface Who {
  email: string | null;
  phone: string | null;
}
const whoOf = (one: { email: unknown; phone: unknown }): Who => ({
  email: emailOf(one.email),
  phone: phoneOf(one.phone),
});
/** One person, by the rule of Q45.804: the phone says so only where no two e-mails say otherwise. */
export function samePerson(a: Who, b: Who): boolean {
  if (a.email !== null && b.email !== null) return a.email === b.email;
  return a.phone !== null && a.phone === b.phone;
}
const anyInCommon = (a: Who, b: Who): boolean =>
  (a.email !== null && a.email === b.email) || (a.phone !== null && a.phone === b.phone);

// ---------- what may stand of a visit ----------

/** An address that is a path with `utm_` values and nothing else. */
export function isCut(landing: string | null): boolean {
  if (landing === null) return true;
  const [path = '', ...rest] = landing.split('?');
  if (!path.startsWith('/') || path.startsWith('//') || landing.includes('#')) return false;
  if (rest.length > 1) return false;
  return rest.length === 0 || (rest[0] ?? '').split('&').every((one) => /^utm_\w+=/i.test(one));
}
type Visit = Pick<EntryRow, 'visitor_id' | 'landing' | 'consent'>;
const visitLeft = ({ visitor_id, landing, consent }: Visit): string[] => [
  ...(consent === 'granted' ? ['granted'] : []),
  ...(visitor_id !== null ? ['a visitor'] : []),
  ...(landing !== null ? ['a landing address'] : []),
];
/** What a visit may not have without a yes to advertising. */
const moreThanCut = ({ landing, consent }: Visit): string[] => [
  ...(consent === 'granted' ? ['granted'] : []),
  ...(isCut(landing) ? [] : ['a landing address that is not cut']),
];

// ---------- the judgement ----------

const textOf = (w: Words): string => JSON.stringify([w.name, w.email, w.phone, w.message]);
function wordsIn(row: Pick<EntryRow, 'answers'>): Words | null {
  if (row.answers === null) return null;
  const { person, items } = row.answers;
  const messages = items.filter((item) => item.kind === 'message');
  return {
    name: person.name,
    email: person.email,
    phone: person.phone,
    message: messages.length === 1 ? String(messages[0]?.value) : `${messages.length} messages`,
  };
}

interface Life<R> {
  id: string;
  born: R;
  bornAt: number;
  /** Every state it was in, the first among them, with the place in the log. */
  states: { seq: number; row: R }[];
  goneAt: number | null;
}
function livesOf<R extends { id: string }>(log: readonly LogRow[], what: LogRow['what']) {
  const lives = new Map<string, Life<R>>();
  for (const { seq, op, id, new: row } of log.filter((one) => one.what === what)) {
    const life = lives.get(id);
    if (op === 'insert') {
      lives.set(id, {
        id,
        born: row as unknown as R,
        bornAt: seq,
        states: [{ seq, row: row as unknown as R }],
        goneAt: null,
      });
    } else if (life === undefined) throw new Error(`the log has a ${what} it did not see made`);
    else if (op === 'delete') life.goneAt = seq;
    else life.states.push({ seq, row: row as unknown as R });
  }
  return lives;
}

/** Everything that is wrong with one history. */
export function judge(facts: Facts): Fault[] {
  const { sent, fields, before, acts, rows } = facts;
  const log = [...facts.log].sort((a, b) => a.seq - b.seq);
  const faults: Fault[] = [];
  const fault = (kind: FaultKind, of: string, why: string): void => {
    faults.push({ kind, of, why });
  };
  const entries = livesOf<EntryRow>(log, 'entry');
  const outcomes = livesOf<OutcomeRow>(log, 'outcome');
  const leads = livesOf<LeadRow>(log, 'lead');
  const now = {
    entries: new Map(rows.entries.map((row) => [row.id, row])),
    outcomes: new Map(rows.outcomes.map((row) => [row.id, row])),
    leads: new Map(rows.leads.map((row) => [row.id, row])),
  };
  // A witness that missed something is none.
  for (const [what, lives] of [
    ['entries', entries],
    ['outcomes', outcomes],
  ] as const) {
    for (const id of now[what].keys()) {
      if (!lives.has(id)) throw new Error(`the log does not have one of the ${what}`);
    }
  }
  const deleted = new Set(acts.deleted);
  const erased = new Map(acts.erased.map((one) => [one.id, one]));
  const personOf = (lead: LeadRow): Who =>
    whoOf({ email: lead.data[fields.email], phone: lead.data[fields.phone] });

  // ---- each sending ----
  const sentBy = new Map(sent.map((one) => [textOf(one.words), one]));
  if (sentBy.size !== sent.length) throw new Error('two sendings have the same words');
  const storedOf = new Map<string, EntryRow[]>();
  for (const { born } of entries.values()) {
    const words = wordsIn(born);
    const text = words === null ? '' : textOf(words);
    storedOf.set(text, [...(storedOf.get(text) ?? []), born]);
    if (!sentBy.has(text)) fault('lost', born.id, 'stored with words nobody sent');
    else if (sentBy.get(text)?.kind !== born.kind) fault('lost', born.id, 'stored as another kind');
  }
  for (const one of sent) {
    const stored = storedOf.get(textOf(one.words)) ?? [];
    if (stored.length > 1) fault('twice', one.words.message, `stored ${stored.length} times`);
    if (stored.length === 0 && one.said === 'sent') {
      fault('lost', one.words.message, 'answered "sent" and never stored');
    }
  }

  // ---- what became of each entry ----
  /** The lead an entry had last, and whether it was done with it or the one to make it. */
  const lastLead = (life: Life<EntryRow>) => {
    const had = life.states.filter(({ row }) => row.record_id !== null);
    return {
      all: new Set(had.map(({ row }) => row.record_id as string)),
      doneWith: had.findLast(({ row }) => row.state === 'done')?.row.record_id ?? null,
      last: had.at(-1)?.row ?? null,
    };
  };
  /** By whom an erasure finds entries: the lead itself, and whoever sent an entry of it. */
  const erasedPeople = [...erased.values()].map(({ id, until }) => {
    const people: Who[] = [];
    for (const { row } of leads.get(id)?.states ?? []) people.push(personOf(row));
    for (const life of entries.values()) {
      if (life.bornAt > until || !lastLead(life).all.has(id)) continue;
      const words = wordsIn(life.born);
      if (words) people.push(whoOf(words));
    }
    return { id, until, people };
  });
  const wasErased = (life: Life<EntryRow>): boolean => {
    const words = wordsIn(life.born);
    const { doneWith, all } = lastLead(life);
    return erasedPeople.some(
      ({ id, until, people }) =>
        life.bornAt < until &&
        (all.has(id) ||
          // One that is done with another lead is that lead's person.
          (doneWith === null &&
            words !== null &&
            people.some((p) => anyInCommon(p, whoOf(words))))),
    );
  };
  const leadWasDeleted = (life: Life<EntryRow>): boolean => {
    const { doneWith, last } = lastLead(life);
    if (doneWith !== null) return deleted.has(doneWith);
    if (last === null || !deleted.has(last.record_id as string)) return false;
    if (last.lead_command_id !== null) return true;
    // One that took the lead over ends with it as its maker does, while that one is not done
    // either (autobuild/reports/TWS8S03.md); after that it begins anew and is emptied by nobody.
    return [...entries.values()].some((other) => {
      const { last: was } = lastLead(other);
      return (
        was?.record_id === last.record_id && was.lead_command_id !== null && was.state !== 'done'
      );
    });
  };

  /** A form's outcome names the entry; that of a booking or an order is named by it. */
  const outcomesOf = ({ id, states }: Life<EntryRow>): string[] =>
    [...outcomes.values()]
      .filter(
        ({ born }) => born.source_id === id || states.some(({ row }) => row.outcome_id === born.id),
      )
      .map((outcome) => outcome.id);

  for (const life of entries.values()) {
    const { id, born } = life;
    const row = now.entries.get(id);
    const own = sentBy.get(
      textOf(wordsIn(born) ?? { name: '', email: null, phone: null, message: '' }),
    );
    // Whatever became of it: nobody else may be asked about before it is a lead.
    if (born.suspect && born.kind === 'form' && !own?.mayBeSuspect) {
      fault('lost', id, 'held back as suspect without a reason');
    }
    if (row === undefined) {
      const excused =
        acts.discarded.includes(id) || (born.suspect && born.kind === 'form' && wasErased(life));
      if (!excused) fault('lost', id, 'deleted, and nobody asked for it');
      continue;
    }
    if (acts.discarded.includes(id)) fault('lost', id, 'discarded and still there');
    if (row.answers === null) {
      if (!wasErased(life) && !leadWasDeleted(life)) {
        fault('lost', id, `emptied (${row.error_code ?? row.state}), and nobody asked for it`);
      }
      continue;
    }
    if (textOf(wordsIn(row) as Words) !== textOf(wordsIn(born) as Words)) {
      fault('lost', id, 'its words are not the ones that were stored');
    }
    if (acts.closed.includes(id)) {
      if (row.state !== 'failed') fault('lost', id, `closed, and it is ${row.state}`);
      continue;
    }
    if (acts.held.includes(id)) {
      if (row.state !== 'held') fault('lost', id, `held, and it is ${row.state}`);
      continue;
    }
    if (row.state === 'received' && row.suspect) {
      if (acts.accepted.includes(id)) fault('lost', id, 'accepted and still suspect');
      else if (!born.suspect) fault('lost', id, 'held back as suspect afterwards');
      continue;
    }
    if (row.state !== 'done') {
      fault('lost', id, `nobody works on it: ${row.state} ${row.error_code ?? ''}`.trim());
      continue;
    }
    const lead = row.record_id === null ? undefined : now.leads.get(row.record_id);
    if (row.record_id !== null && (erased.has(row.record_id) || deleted.has(row.record_id))) {
      fault('trace', id, 'the words of a person whose lead was erased or deleted');
    } else if (lead === undefined || lead.deleted_at !== null) {
      fault('lost', id, 'done with a lead that is not there');
    } else if (!samePerson(personOf(lead), whoOf(wordsIn(row) as Words))) {
      fault('lost', id, "done with somebody else's lead");
    }
    if (row.kind === 'form') {
      const made = [...now.outcomes.values()].filter((o) => o.source_id === id);
      if (made.length === 0) fault('lost', id, 'done without an outcome');
      if (made.some((o) => o.record_id !== row.record_id || o.lead_record_id !== row.record_id)) {
        fault('lost', id, 'its outcome names another lead');
      }
    } else {
      const made = now.outcomes.get(row.outcome_id ?? '');
      if (made === undefined) fault('lost', id, 'done without its outcome');
      else if (made.lead_record_id !== row.record_id) {
        fault('lost', id, 'its outcome does not name its lead');
      }
    }
  }
  for (const life of entries.values()) {
    if (outcomesOf(life).length > 1) fault('twice', life.id, 'two outcomes');
  }

  // ---- the leads ----
  const planted = new Map(before.map((row) => [row.id, row]));
  /** From when on a lead names nobody any more: deleted, emptied by an erasure, or gone. */
  const overAt = (life: Life<LeadRow>): number =>
    life.states.find(
      ({ row }) =>
        row.deleted_at !== null || (erased.has(life.id) && Object.keys(row.data).length === 0),
    )?.seq ??
    life.goneAt ??
    Number.POSITIVE_INFINITY;
  const all = [...leads.values()].sort((a, b) => a.bornAt - b.bornAt);
  for (const [i, later] of all.entries()) {
    if (planted.has(later.id)) continue;
    for (const first of all.slice(0, i)) {
      if (overAt(first) < later.bornAt) continue;
      const [a, b] = [personOf(first.born), personOf(later.born)];
      if (!samePerson(a, b)) continue;
      const by = a.email !== null && a.email === b.email ? 'e-mail' : 'phone';
      fault('doubled', later.id, `a second lead with the same ${by}`);
      break;
    }
  }
  // Once more by the rows alone, in case one came past the log.
  const there = rows.leads.filter((row) => row.deleted_at === null && !erased.has(row.id));
  for (const [i, later] of there.entries()) {
    if (leads.has(later.id)) continue;
    if (there.some((first, j) => i !== j && samePerson(personOf(first), personOf(later)))) {
      fault('doubled', later.id, 'a second lead the log does not know');
    }
  }
  const same = (a: LeadRow, b: LeadRow): boolean => {
    // Every column, whatever it is called.
    const sorted = (value: unknown): unknown =>
      typeof value === 'object' && value !== null && !Array.isArray(value)
        ? Object.fromEntries(
            Object.entries(value)
              .sort(([x], [y]) => (x < y ? -1 : 1))
              .map(([key, one]) => [key, sorted(one)]),
          )
        : value;
    return JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
  };
  for (const life of all) {
    const first = planted.get(life.id) ?? life.born;
    const over = overAt(life);
    const excused = deleted.has(life.id) || erased.has(life.id);
    const changes = life.states.filter(
      ({ seq, row }) => !same(row, first) && !(excused && seq >= over),
    );
    const row = now.leads.get(life.id);
    if (changes.length > 0) fault('changed', life.id, `written again ${changes.length} times`);
    else if (!excused) {
      if (row === undefined) fault('changed', life.id, 'the lead is gone');
      else if (!same(row, first)) fault('changed', life.id, 'the lead is not what it was');
    }
    if (planted.has(life.id)) continue;
    const { email, phone } = personOf(life.born);
    const name = life.born.data[fields.name];
    const fits = [...entries.values()].some((entry) => {
      const words = wordsIn(entry.born);
      if (words === null || !lastLead(entry).all.has(life.id)) return false;
      const who = whoOf(words);
      return words.name === name && who.email === email && who.phone === phone;
    });
    if (!fits) fault('changed', life.id, 'made with values nobody of its entries sent');
  }

  // ---- the traces ----
  const back = new Map<string, boolean>();
  for (const { visitorId, all: whole } of acts.back) {
    back.set(visitorId, whole || (back.get(visitorId) ?? false));
  }
  const judgeVisit = (row: EntryRow | OutcomeRow, born: EntryRow, what: string): void => {
    const visitor = born.visitor_id;
    const sender = sentBy.get(textOf(wordsIn(born) as Words))?.visitorId;
    if (visitor !== null && sender !== undefined && visitor !== sender) {
      fault('trace', row.id, `${what} has somebody else's visitor`);
    }
    const gone = visitor === null ? undefined : back.get(visitor);
    // The one who came with a visitor nobody knew any more: nothing of the visit may be kept.
    const unknown = visitor === null && born.consent === 'denied';
    const left =
      gone === true || unknown
        ? visitLeft(row)
        : gone === false || visitor === null || born.consent !== 'granted'
          ? moreThanCut(row)
          : [];
    if (row.visitor_id !== null && row.visitor_id !== visitor) left.push('another visitor');
    if (left.length > 0) fault('trace', row.id, `${what} has ${left.join(', ')}`);
  };
  for (const row of rows.entries) {
    const born = entries.get(row.id)?.born as EntryRow;
    judgeVisit(row, born, 'the entry');
    if (row.state === 'failed' && visitLeft(row).length > 0) {
      fault('trace', row.id, `ended without a lead and has ${visitLeft(row).join(', ')}`);
    }
    if (row.state === 'done' && row.landing !== null) {
      fault('trace', row.id, 'done and has a landing address');
    }
    if (row.answers === null && (visitLeft(row).length > 0 || row.person_keys.length > 0)) {
      fault('trace', row.id, 'emptied and not empty');
    }
  }
  for (const row of rows.outcomes) {
    // A booking's outcome has an id of the booking as its source; the entry names it.
    const entry = [...entries.values()].find(
      ({ born, states }) =>
        born.id === row.source_id ||
        states.some((state) => state.row.outcome_id === row.id) ||
        // Released after its person was erased: the entry does not name it any more.
        acts.released.some((one) => one.id === born.id && one.outcomeId === row.id),
    );
    if (entry === undefined) {
      fault('trace', row.id, 'an outcome of no entry');
      continue;
    }
    judgeVisit(row, entry.born, 'the outcome');
    for (const id of [row.record_id, row.lead_record_id]) {
      if (id !== null && (erased.has(id) || deleted.has(id))) {
        fault('trace', row.id, 'the outcome names a lead that was erased or deleted');
      }
    }
    const { all: had } = lastLead(entry);
    if ([...had].some((id) => erased.has(id)) && visitLeft(row).length > 0) {
      fault('trace', row.id, `of a person who was erased, and has ${visitLeft(row).join(', ')}`);
    }
  }

  // ---- what an erasure had to take ----
  const stateAt = (life: Life<EntryRow>, seq: number): EntryRow | undefined =>
    life.states.findLast((state) => state.seq <= seq)?.row;
  for (const { id, from, until, there } of erased.values()) {
    const lives = there.flatMap((one) => entries.get(one) ?? []);
    const people = (leads.get(id)?.states ?? []).map(({ row }) => personOf(row));
    for (const life of lives) {
      const words = wordsIn(life.born);
      if (words && stateAt(life, from)?.record_id === id) people.push(whoOf(words));
    }
    for (const life of lives) {
      const row = now.entries.get(life.id);
      const words = wordsIn(life.born);
      const then = stateAt(life, until);
      if (row === undefined || row.answers === null || words === null) continue;
      // One that is done with another lead is that lead's person.
      if (then?.state === 'done' && then.record_id !== id) continue;
      if (people.some((one) => anyInCommon(one, whoOf(words)))) {
        fault('trace', life.id, 'the words of a person who was erased');
      }
    }
  }
  return faults;
}
