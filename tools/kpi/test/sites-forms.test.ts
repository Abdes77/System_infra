// KWS8 (tools/kpi/sites/kws8.mjs), as far as it needs no process and no database: the judge on a
// made-up history, each fault and each excuse alone; what the plan deals out; and what a run answers.
// That the judge sees each fault in real rows is proven at the start of every run (kws8-faults.ts).
import { describe, expect, it } from 'vitest';
import {
  HISTORIES,
  kpi,
  LEAST,
  MOMENTS,
  parseArgs,
  SEAMS,
  together,
  verdict,
} from '../sites/kws8.mjs';
import { HOLDS } from '../sites/kws8-database.ts';
import { PLANTS, proofHistory } from '../sites/kws8-faults.ts';
import {
  type EntryRow,
  type Facts,
  isCut,
  judge,
  type LeadRow,
  type LogRow,
  type OutcomeRow,
  phoneOf,
  samePerson,
} from '../sites/kws8-judge.ts';
import * as plan from '../sites/kws8-plan.ts';

const fields = { name: 'f-name', email: 'f-email', phone: 'f-phone' };
const VISITOR = 'visitor-1';
const LANDING = 'https://site.example.test/contact?utm_source=paper&gclid=1';

const words = (message: string, email: string | null, phone: string | null) => ({
  name: 'Ada',
  email,
  phone,
  message,
});
const entryRow = (id: string, over: Partial<EntryRow> = {}): EntryRow => ({
  id,
  state: 'received',
  kind: 'form',
  suspect: false,
  answers: {
    person: { name: 'Ada', email: 'ada@example.test', phone: '+46 70 1' },
    items: [{ kind: 'message', value: `message ${id}` }],
  },
  person_keys: ['k'],
  visitor_id: VISITOR,
  landing: LANDING,
  consent: 'granted',
  record_id: null,
  lead_command_id: null,
  outcome_id: null,
  error_code: null,
  ...over,
});
const outcomeRow = (id: string, entry: string, lead: string | null, over = {}): OutcomeRow => ({
  id,
  source_id: entry,
  record_id: lead,
  lead_record_id: lead,
  visitor_id: VISITOR,
  landing: LANDING,
  consent: 'granted',
  ...over,
});
const leadRow = (
  id: string,
  email: string | null,
  phone: string | null,
  over: Partial<LeadRow> = {},
): LeadRow => ({
  id,
  version: 1,
  deleted_at: null,
  data: {
    [fields.name]: 'Ada',
    ...(email === null ? {} : { [fields.email]: email }),
    ...(phone === null ? {} : { [fields.phone]: phone }),
  },
  ...over,
});

/** A history that writes its rows down as the triggers do. */
class Made {
  readonly facts: Facts = {
    sent: [],
    fields,
    before: [],
    acts: {
      accepted: [],
      discarded: [],
      closed: [],
      held: [],
      released: [],
      back: [],
      deleted: [],
      erased: [],
    },
    rows: { entries: [], outcomes: [], leads: [] },
    log: [],
  };
  #tables = { entry: 'entries', outcome: 'outcomes', lead: 'leads' } as const;

  put(what: LogRow['what'], row: EntryRow | OutcomeRow | LeadRow): void {
    const rows = this.facts.rows[this.#tables[what]] as { id: string }[];
    const at = rows.findIndex(({ id }) => id === row.id);
    this.#note(what, at < 0 ? 'insert' : 'update', row.id, rows[at] ?? null, row);
    if (at < 0) rows.push(row);
    else rows[at] = row;
  }
  take(what: LogRow['what'], id: string): void {
    const rows = this.facts.rows[this.#tables[what]] as { id: string }[];
    const at = rows.findIndex((row) => row.id === id);
    this.#note(what, 'delete', id, rows[at] ?? null, null);
    rows.splice(at, 1);
  }
  change(what: 'entry', id: string, over: Partial<EntryRow>): void;
  change(what: 'outcome', id: string, over: Partial<OutcomeRow>): void;
  change(what: 'lead', id: string, over: Partial<LeadRow>): void;
  change(what: LogRow['what'], id: string, over: object): void {
    const rows = this.facts.rows[this.#tables[what]] as { id: string }[];
    this.put(what, { ...rows.find((row) => row.id === id), ...over } as EntryRow);
  }
  #note(what: LogRow['what'], op: LogRow['op'], id: string, old: unknown, now: unknown): void {
    const seq = this.facts.log.length + 1;
    this.facts.log.push({ seq, what, op, id, old: old as never, new: now as never });
  }

  /** Somebody sends and is told so; the entry is stored. */
  send(id: string, over: Partial<EntryRow> = {}): void {
    const row = entryRow(id, over);
    const { person, items } = row.answers as NonNullable<EntryRow['answers']>;
    this.facts.sent.push({
      words: { ...person, message: String(items[0]?.value) },
      kind: row.kind as 'form',
      said: 'sent',
      mayBeSuspect: false,
      visitorId: VISITOR,
    });
    this.put('entry', row);
  }
  /** The entry is done with this lead. */
  done(id: string, lead: string, command: string | null = null): void {
    this.change('entry', id, { record_id: lead, lead_command_id: command });
    this.change('entry', id, { state: 'done', landing: null });
    this.put('outcome', outcomeRow(`o-${id}`, id, lead));
  }
  faults(): string[] {
    return judge(this.facts).map(({ kind, of }) => `${kind} ${of}`);
  }
}
/** One that has sent, whose lead was made, and somebody of old. */
function history(): Made {
  const made = new Made();
  made.put('lead', leadRow('old', 'eve@example.test', '+46702'));
  made.facts.before = [...made.facts.rows.leads];
  made.send('e1');
  made.change('entry', 'e1', { record_id: 'l1', lead_command_id: 'c1' });
  made.put('lead', leadRow('l1', 'ada@example.test', '+46701'));
  made.change('entry', 'e1', { state: 'done', landing: null });
  made.put('outcome', outcomeRow('o-e1', 'e1', 'l1'));
  return made;
}

describe('KWS8: who is who', () => {
  it('reads a number by its digits, 00 as + and without the zero nobody dials', () => {
    for (const text of ['+46701', '0046 70-1', '(0046) 701', '+46 (0)70 1', '00460701']) {
      expect(phoneOf(text), text).toBe('+46701');
    }
    expect(phoneOf('0701')).toBe('0701');
    expect(phoneOf('')).toBeNull();
    expect(phoneOf(undefined)).toBeNull();
  });
  it('takes two e-mails at their word and the phone only where they do not disagree', () => {
    const who = (email: string | null, phone: string | null) => ({ email, phone });
    expect(samePerson(who('a', '1'), who('a', '2'))).toBe(true);
    expect(samePerson(who('a', '1'), who('b', '1'))).toBe(false);
    expect(samePerson(who('a', '1'), who(null, '1'))).toBe(true);
    expect(samePerson(who(null, null), who(null, null))).toBe(false);
  });
  it('knows an address that is cut', () => {
    for (const cut of [null, '/', '/contact', '/contact?utm_source=a&utm_term=b']) {
      expect(isCut(cut), String(cut)).toBe(true);
    }
    for (const whole of [LANDING, '/a?gclid=1', '/a?utm_source=a&gclid=1', '//x', '/a#b', '']) {
      expect(isCut(whole), whole).toBe(false);
    }
  });
});

describe('KWS8: the judge', () => {
  it('finds nothing in a history that is right', () => {
    expect(history().faults()).toEqual([]);
  });

  it.each<[string, (made: Made) => void, string]>([
    ['deleted', (m) => m.take('entry', 'e1'), 'lost e1'],
    ['emptied', (m) => m.change('entry', 'e1', { answers: null, person_keys: [] }), 'lost e1'],
    ['left to itself', (m) => m.change('entry', 'e1', { state: 'received' }), 'lost e1'],
    ['held by nobody', (m) => m.change('entry', 'e1', { state: 'held' }), 'lost e1'],
    ['failed', (m) => m.change('entry', 'e1', { state: 'failed' }), 'lost e1'],
    ['suspect', (m) => m.change('entry', 'e1', { state: 'received', suspect: true }), 'lost e1'],
    ['with no lead', (m) => m.change('entry', 'e1', { record_id: 'l9' }), 'lost e1'],
    ['with another lead', (m) => m.change('entry', 'e1', { record_id: 'old' }), 'lost e1'],
    ['without its outcome', (m) => m.take('outcome', 'o-e1'), 'lost e1'],
    ['with two outcomes', (m) => m.put('outcome', outcomeRow('o2', 'e1', 'l1')), 'twice e1'],
  ])('sees an entry %s', (_what, plant, fault) => {
    const made = history();
    plant(made);
    expect(made.faults()).toContain(fault);
  });

  it('sees words that were told "sent" and never stored, and lets go what nobody answered', () => {
    const made = history();
    const one = {
      words: words('m', 'x@example.test', null),
      kind: 'form' as const,
      visitorId: null,
    };
    made.facts.sent.push({ ...one, said: 'unknown', mayBeSuspect: false });
    expect(made.faults()).toEqual([]);
    made.facts.sent.splice(1, 1, { ...one, said: 'sent', mayBeSuspect: false });
    expect(made.faults()).toEqual(['lost m']);
  });
  it('sees words that were stored as others, and as they were and changed later', () => {
    const made = history();
    const { answers } = entryRow('e1');
    const person = { ...answers?.person, phone: '+46709' } as never;
    made.change('entry', 'e1', { answers: { person, items: answers?.items ?? [] } });
    expect(made.faults()).toContain('lost e1');
    const other = history();
    (other.facts.sent[0] as { words: { name: string } }).words.name = 'Ada B';
    expect(other.faults()).toEqual(expect.arrayContaining(['lost e1', 'lost message e1']));
  });
  it('sees the same words in two entries', () => {
    const made = history();
    const { answers } = entryRow('e1');
    made.put('entry', entryRow('e2', { answers }));
    made.done('e2', 'l1');
    expect(made.faults()).toEqual(['twice message e1']);
  });

  it('sees a lead doubled by e-mail and by phone, also one that is gone again', () => {
    for (const second of [
      leadRow('l2', 'ADA@example.test', null),
      leadRow('l2', null, '0046 (0)70-1'),
    ]) {
      const made = history();
      made.put('lead', second);
      expect(made.faults()).toContain('doubled l2');
      made.take('lead', 'l2');
      expect(made.faults()).toContain('doubled l2');
    }
  });
  it('takes two e-mails with one phone for two people', () => {
    const made = history();
    made.put('lead', leadRow('l2', 'ben@example.test', '+46701'));
    expect(made.faults()).not.toContain('doubled l2');
  });
  it('lets a lead be made again once the first is deleted', () => {
    const made = history();
    made.change('lead', 'l1', { deleted_at: 'now', version: 2 });
    made.facts.acts.deleted.push('l1');
    made.change('entry', 'e1', {
      answers: null,
      person_keys: [],
      record_id: null,
      visitor_id: null,
      consent: 'denied',
    });
    made.change('outcome', 'o-e1', { record_id: null, lead_record_id: null });
    made.send('e2');
    made.change('entry', 'e2', { record_id: 'l2', lead_command_id: 'c2' });
    made.put('lead', leadRow('l2', 'ada@example.test', '+46701'));
    made.done('e2', 'l2', 'c2');
    expect(made.faults()).toEqual([]);
  });

  it.each<[string, (made: Made) => void]>([
    ['another value', (m) => m.change('lead', 'old', { data: { [fields.name]: 'Eva' } })],
    ['another version', (m) => m.change('lead', 'old', { version: 2 })],
    ['another owner', (m) => m.change('lead', 'old', { owner_id: 'u' })],
    ['a deletion nobody asked for', (m) => m.change('lead', 'old', { deleted_at: 'now' })],
    ['nothing left of it', (m) => m.take('lead', 'old')],
    [
      'a change that was taken back',
      (m) => {
        m.change('lead', 'old', { version: 2 });
        m.change('lead', 'old', { version: 1 });
      },
    ],
  ])('sees an existing lead with %s', (_what, plant) => {
    const made = history();
    plant(made);
    expect(made.faults()).toContain('changed old');
  });
  it('sees a lead made with a value nobody sent', () => {
    const made = history();
    made.put('lead', leadRow('l2', 'who@example.test', null));
    expect(made.faults()).toEqual(['changed l2']);
  });

  it('sees what a consent taken back has left, on the entry and on the outcome', () => {
    const right = history();
    right.facts.acts.back.push({ visitorId: VISITOR, all: true });
    const none = { visitor_id: null, landing: null, consent: 'denied' };
    expect(right.faults()).toEqual(['trace e1', 'trace o-e1']);
    right.change('entry', 'e1', none);
    expect(right.faults()).toEqual(['trace o-e1']);
    right.change('outcome', 'o-e1', none);
    expect(right.faults()).toEqual([]);
    for (const one of [{ visitor_id: VISITOR }, { landing: '/' }, { consent: 'granted' }]) {
      right.change('outcome', 'o-e1', { ...none, ...one });
      expect(right.faults(), JSON.stringify(one)).toEqual(['trace o-e1']);
    }
  });
  it('leaves the visitor of one who only took back the yes to advertising', () => {
    const made = history();
    made.facts.acts.back.push({ visitorId: VISITOR, all: false });
    made.change('entry', 'e1', { consent: 'denied' });
    made.change('outcome', 'o-e1', { consent: 'denied', landing: '/contact?utm_source=paper' });
    expect(made.faults()).toEqual([]);
    made.change('outcome', 'o-e1', { landing: LANDING });
    expect(made.faults()).toEqual(['trace o-e1']);
  });
  it('sees a trace on an entry that was closed', () => {
    const made = history();
    made.send('e2', { kind: 'order', state: 'held' });
    made.facts.acts.closed.push('e2');
    made.change('entry', 'e2', {
      state: 'failed',
      visitor_id: null,
      landing: null,
      consent: 'denied',
    });
    expect(made.faults()).toEqual([]);
    made.change('entry', 'e2', { visitor_id: VISITOR });
    expect(made.faults()).toEqual(['trace e2']);
  });

  it('excuses what was held, discarded and still suspect, each for the very entry', () => {
    const made = history();
    made.send('e2', { kind: 'booking', state: 'held' });
    made.send('e3', { suspect: true });
    made.send('e4', { suspect: true });
    made.take('entry', 'e4');
    // e4 twice: it had no reason to be suspect, and nobody asked for it to go.
    expect(made.faults().sort()).toEqual(['lost e2', 'lost e3', 'lost e4', 'lost e4']);
    made.facts.acts.held.push('e2');
    made.facts.acts.discarded.push('e4');
    for (const at of [2, 3]) {
      (made.facts.sent[at] as { mayBeSuspect: boolean }).mayBeSuspect = true;
    }
    expect(made.faults()).toEqual([]);
    // Discarded or accepted, it was held back without a reason.
    (made.facts.sent[3] as { mayBeSuspect: boolean }).mayBeSuspect = false;
    expect(made.faults()).toEqual(['lost e4']);
    (made.facts.sent[3] as { mayBeSuspect: boolean }).mayBeSuspect = true;
    // One that was accepted is worked on.
    made.facts.acts.accepted.push('e3');
    expect(made.faults()).toEqual(['lost e3']);
  });
  it('excuses an entry that shares a lead deleted before its maker was done, and no later one', () => {
    for (const makerDone of [false, true]) {
      const made = history();
      const person = { name: 'Ben', email: 'ben@example.test', phone: null };
      const of = (id: string) => ({
        answers: { person, items: [{ kind: 'message', value: id }] },
      });
      const gone = {
        answers: null,
        person_keys: [],
        state: 'failed',
        error_code: 'lead_gone',
        visitor_id: null,
        landing: null,
        consent: 'denied',
        record_id: null,
        lead_command_id: null,
      };
      made.send('e2', of('e2'));
      made.change('entry', 'e2', { record_id: 'l2', lead_command_id: 'c2' });
      made.send('e3', of('e3'));
      made.change('entry', 'e3', { record_id: 'l2' });
      const lead = leadRow('l2', 'ben@example.test', null);
      made.put('lead', { ...lead, data: { ...lead.data, [fields.name]: 'Ben' } });
      if (makerDone) made.done('e2', 'l2', 'c2');
      made.facts.acts.deleted.push('l2');
      made.change('lead', 'l2', { deleted_at: 'now', version: 2 });
      made.change('entry', 'e3', gone);
      made.change('entry', 'e2', { ...gone, ...(makerDone ? { state: 'done' } : {}) });
      if (makerDone) made.change('outcome', 'o-e2', { record_id: null, lead_record_id: null });
      expect(made.faults()).toEqual(makerDone ? ['lost e3'] : []);
    }
  });
  it('excuses what was emptied for a person who was erased, and not what came after', () => {
    const made = history();
    const none = { visitor_id: null, landing: null, consent: 'denied' };
    made.change('entry', 'e1', { ...none, answers: null, person_keys: [], record_id: null });
    made.change('outcome', 'o-e1', { ...none, record_id: null, lead_record_id: null });
    made.change('lead', 'l1', { data: {} });
    expect(made.faults()).toEqual(expect.arrayContaining(['lost e1', 'changed l1']));
    const until = made.facts.log.length;
    made.facts.acts.erased.push({ id: 'l1', from: 7, until, there: ['e1'] });
    expect(made.faults()).toEqual([]);
    made.send('e2', { state: 'failed' });
    made.change('entry', 'e2', { ...none, answers: null, person_keys: [] });
    expect(made.faults()).toEqual(['lost e2']);
  });
  it('sees what an erasure has left, and lets go what came during it or is somebody else', () => {
    const made = history();
    const none = { visitor_id: null, landing: null, consent: 'denied' };
    const from = made.facts.log.length;
    made.change('entry', 'e1', { ...none, answers: null, person_keys: [], record_id: null });
    made.change('outcome', 'o-e1', { ...none, record_id: null, lead_record_id: null });
    made.change('lead', 'l1', { data: {} });
    made.send('e2');
    const until = made.facts.log.length;
    made.change('entry', 'e2', { record_id: 'l2', lead_command_id: 'c2' });
    made.put('lead', leadRow('l2', 'ada@example.test', '+46701'));
    made.done('e2', 'l2', 'c2');
    made.facts.acts.erased.push({ id: 'l1', from, until, there: ['e1'] });
    expect(made.faults()).toEqual([]);
    (made.facts.acts.erased[0] as { there: string[] }).there.push('e2');
    expect(made.faults()).toEqual(['trace e2']);
  });
  it("sees somebody else's visitor", () => {
    const made = history();
    (made.facts.sent[0] as { visitorId: string }).visitorId = 'visitor-2';
    expect(made.faults()).toEqual(['trace e1', 'trace o-e1']);
  });
  it('sees a second outcome of an order, and knows the one of an erased person', () => {
    const made = history();
    made.send('e2', { kind: 'order', state: 'held' });
    made.put('outcome', outcomeRow('o2', 'order', null));
    made.change('entry', 'e2', { state: 'received', outcome_id: 'o2' });
    made.change('entry', 'e2', { record_id: 'l1' });
    made.change('entry', 'e2', { state: 'done', landing: null });
    made.change('outcome', 'o2', { lead_record_id: 'l1' });
    expect(made.faults()).toEqual([]);
    made.put('outcome', outcomeRow('o3', 'e2', 'l1'));
    expect(made.faults()).toEqual(['twice e2']);
    made.take('outcome', 'o3');
    made.put('outcome', outcomeRow('o4', 'order-2', null));
    expect(made.faults()).toEqual(expect.arrayContaining(['trace o4']));
    made.facts.acts.released.push({ id: 'e2', outcomeId: 'o4' });
    expect(made.faults()).not.toContain('trace o4');
  });
  it('takes no log that has missed a row', () => {
    const made = history();
    made.facts.rows.entries.push(entryRow('e9'));
    expect(() => judge(made.facts)).toThrow('the log does not have one of the entries');
  });
});

describe('KWS8: the plan', () => {
  const all = Array.from({ length: HISTORIES }, (_, n) => plan.historyOf(7, n));

  it('has the seams and the moments the verdict asks for', () => {
    expect([...plan.SEAMS]).toEqual(SEAMS);
    expect([...plan.MOMENTS]).toEqual(MOMENTS);
    expect(plan.HISTORIES).toBe(HISTORIES);
    for (const held of HOLDS) expect(SEAMS).toContain(held);
  });
  it('makes a history again from its seed and its number', () => {
    expect(plan.historyOf(7, 123)).toEqual(all[123]);
    expect(plan.historyOf(8, 123)).not.toEqual(all[123]);
  });
  it('deals out twice as many kills and withdrawals as a reading needs', () => {
    for (const seam of SEAMS) {
      expect(all.filter((h) => h.kill === seam).length, seam).toBeGreaterThanOrEqual(2 * LEAST);
    }
    for (const moment of MOMENTS) {
      const planned = all.filter((h) => h.back?.moment === moment);
      expect(planned.length, moment).toBeGreaterThanOrEqual(2 * LEAST);
      expect(planned.every(({ people }) => people[0]?.visitor)).toBe(true);
    }
  });
  it('has known people, whose number is typed another way than their lead has it', () => {
    const typed = all.flatMap(({ people }) =>
      people.flatMap(({ known, sendings }) =>
        known.flatMap(({ phone }) =>
          sendings.flatMap((s) => (phone && s.phone ? [[phone, s.phone]] : [])),
        ),
      ),
    );
    expect(typed.length).toBeGreaterThan(500);
    // The lead has the zero of home behind its country too, and the person then types it without.
    const zero = typed.filter(([lead]) => /^(\+|00)46 \(0\)/.test(lead as string));
    expect(zero.length).toBeGreaterThan(100);
    expect(zero.some(([, person]) => !person?.includes('(0)'))).toBe(true);
    for (const [lead, person] of typed) {
      expect(person).not.toBe(lead);
      expect(phoneOf(person)).toBe(phoneOf(lead));
    }
  });
  it('plants every kind of fault in a history that kills nothing', () => {
    expect(new Set(PLANTS.map(({ kind }) => kind))).toEqual(
      new Set(['lost', 'twice', 'doubled', 'changed', 'trace']),
    );
    expect(proofHistory()).toMatchObject({ kill: null, lead: null });
  });
});

describe('KWS8: what a run answers', () => {
  const counts = (names: string[], count: number) =>
    Object.fromEntries(names.map((name) => [name, count]));
  const found = (over = {}) => ({
    histories: HISTORIES,
    wrong: { lost: 0, twice: 0, doubled: 0, changed: 0, trace: 0 },
    kills: counts(SEAMS, LEAST),
    back: counts(MOMENTS, LEAST),
    acts: {},
    said: { sent: 5 },
    entries: {},
    together: {},
    ...over,
  });
  const of = { histories: HISTORIES, seed: 7, seconds: 1, small: false };

  it('passes with no fault, and fails with one of any kind', () => {
    const { pass, value, reading, detail } = verdict(found(), of);
    expect(pass).toBe(true);
    expect(reading).toBe(
      'in 1000 histories 0 entries lost and 0 stored twice, 0 leads doubled, 0 changed, 0 traces',
    );
    expect(value).toEqual({
      histories: HISTORIES,
      lost: 0,
      twice: 0,
      doubled: 0,
      changed: 0,
      traces: 0,
    });
    expect(detail).toContain('seed 7');
    expect(detail).toContain(`read ${LEAST}`);
    for (const kind of Object.keys(found().wrong)) {
      const wrong = { ...found().wrong, [kind]: 1 };
      expect(verdict(found({ wrong }), of).pass, kind).toBe(false);
    }
  });
  it.each([...SEAMS.map((seam) => ['kills', seam]), ...MOMENTS.map((moment) => ['back', moment])])(
    'is no reading with too few %s at %s',
    (what, name) => {
      const few = found({
        [what]: { ...counts([...SEAMS, ...MOMENTS], LEAST), [name]: LEAST - 1 },
      });
      expect(() => verdict(few, of)).toThrow('no reading');
      expect(verdict(few, { ...of, small: true }).pass).toBe(true);
      // What was found is found.
      const wrong = { ...found().wrong, lost: 1 };
      expect(verdict({ ...few, wrong }, of).pass).toBe(false);
    },
  );
  it('is no reading when the door refused somebody', () => {
    expect(() => verdict(found({ said: { sent: 5, refused: 1 } }), of)).toThrow('nobody refused');
  });
  it('is no reading without all its histories', () => {
    expect(() => verdict(found({ histories: HISTORIES - 1 }), of)).toThrow('were played');
  });
  it('adds up what the workers found', () => {
    expect(
      together([
        { a: 1, b: { c: 2 } },
        { a: 2, b: { c: 1, d: 4 } },
      ]),
    ).toEqual({
      a: 3,
      b: { c: 3, d: 4 },
    });
  });
  it('takes a seed, and calls less than the whole a trial', () => {
    expect(parseArgs(['--seed', '4'])).toEqual({
      histories: HISTORIES,
      history: null,
      seed: 4,
      small: false,
    });
    expect(parseArgs(['--histories', '5'], () => 9)).toMatchObject({ seed: 9, small: true });
    expect(parseArgs(['--history', '0'], () => 9)).toMatchObject({ history: 0, small: true });
    expect(() => parseArgs(['--histories', '0'])).toThrow('--histories takes');
    expect(kpi.id).toBe('KWS8');
  });
});
