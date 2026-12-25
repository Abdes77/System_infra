// @vitest-environment node
// Deciding 100,000 rows takes under 2 s (Q40.614). "Deciding" is `matchRows` and `decideRecord`
// with the keys hashed already (contract C7.9); making keys is measured and printed, not limited.
// The time that counts is the CPU time of the process, the best of three runs, so that other work
// beside the suite does not decide the result.
import { describe, expect, it } from 'vitest';
import { matchRows } from '../../../src/intake/decide/candidates.ts';
import { decideRecord, fieldHash } from '../../../src/intake/decide/fields.ts';
import { keyHash, matchKey } from '../../../src/intake/decide/keys.ts';
import type {
  FieldAnswer,
  FieldFacts,
  MatchInput,
  RecordAnswer,
  RowMatch,
  Stored,
  Wins,
} from '../../../src/intake/decide/types.ts';

const ROWS = 100_000;
const PROJECT = 'project-1';
const LIMIT_MS = 2_000;

// ---------- matching ----------

const recordId = (i: number) => `record-${String(i).padStart(6, '0')}`;

/**
 * 100,000 records, each with a key in both match fields, and one row per record. Of every ten
 * rows: five are found by the first key, one by the second alone, one by none, one has a key two
 * records hold, one reaches a record the row before reaches too, and one only a linked record.
 */
function matchInput(): MatchInput {
  const first = new Map<string, string[]>();
  const second = new Map<string, string[]>();
  const taken = new Set<string>();
  const rows: { rowNo: number; keys: (string | null)[] }[] = [];
  for (let i = 0; i < ROWS; i++) {
    const mail = keyHash(PROJECT, `person${i}@example.com`);
    const phone = keyHash(PROJECT, `number-${i}`);
    const kind = i % 10;
    const ids = [recordId(i)];
    // Kind 7: the record of the next row holds the key as well.
    if (kind === 7) ids.push(recordId(i + 1));
    first.set(mail, ids);
    second.set(phone, [recordId(i)]);
    if (kind === 9) taken.add(recordId(i));
    const nobody = keyHash(PROJECT, `nobody-${i}`);
    let keys: (string | null)[] = [mail, phone];
    if (kind === 5) keys = [null, phone];
    else if (kind === 6) keys = [nobody, null];
    else if (kind === 9) keys = [mail, null];
    rows.push({ rowNo: i + 1, keys });
  }
  return { rows, holders: [first, second], taken };
}

/** What the mix above must give. */
const MATCHES: Record<RowMatch['found'], number> = {
  one: (ROWS / 10) * 6,
  none: (ROWS / 10) * 2,
  several_records: ROWS / 10,
  several_rows: ROWS / 10,
};

// ---------- fields ----------

/** Five fields of five types, each with three different values per row. */
const FIELDS: readonly { fieldId: string; value: (row: number, which: number) => Stored }[] = [
  { fieldId: 'name', value: (i, w) => `Person number ${i}, version ${w}` },
  { fieldId: 'mail', value: (i, w) => `person${i}.${w}@example.com` },
  { fieldId: 'number', value: (i, w) => i * 10 + w + 0.5 },
  // The members of an amount come in both orders, as two readers may give them.
  {
    fieldId: 'amount',
    value: (i, w) =>
      (i + w) % 2 === 0
        ? { amount: i * 10 + w, currency: 'EUR' }
        : { currency: 'EUR', amount: i * 10 + w },
  },
  { fieldId: 'tags', value: (i, w) => [`tag-${i}-${w}`, 'imported'] },
];

/** A side of a case: one of the three values of the field, or empty. */
type Side = 0 | 1 | 2 | null;
interface Line {
  /** `unread`: the source could not be read. */
  source: Side | 'unread';
  here: Side;
  base: Side | 'none';
  wins?: Wins;
  required?: boolean;
  does: FieldAnswer['does'];
}

/**
 * Every line of the table of D5, its `does` written from the table. The takes stand together, so
 * that among records of five fields following each other there are all three outcomes.
 */
const LINES: readonly Line[] = [
  { source: 0, here: 0, base: 1, does: 'same' }, // 2
  { source: 'unread', here: 0, base: 1, does: 'keep' }, // 1
  { source: null, here: 0, base: 0, required: true, does: 'keep' }, // 3
  { source: 0, here: 1, base: 0, does: 'keep' }, // 4
  { source: 0, here: 1, base: 2, wins: 'here', does: 'keep' }, // 6, here
  { source: null, here: 0, base: 'none', does: 'keep' }, // 7
  { source: 0, here: 1, base: 'none', does: 'keep' }, // 9, nothing said
  { source: 0, here: 1, base: 2, wins: 'ask', does: 'ask' }, // 6, ask
  { source: 0, here: 1, base: 'none', wins: 'ask', does: 'ask' }, // 9, ask
  { source: 0, here: 1, base: 1, does: 'take' }, // 5
  { source: null, here: 0, base: 0, does: 'take' }, // 5, emptied there
  { source: 0, here: 1, base: 2, wins: 'source', does: 'take' }, // 6, source
  { source: 0, here: null, base: 'none', does: 'take' }, // 8
  { source: 0, here: 1, base: 'none', wins: 'source', does: 'take' }, // 9, source
];

/** The facts of every row's five fields, and how many answers of each kind they must give. */
function fieldInput() {
  const does: Record<FieldAnswer['does'], number> = { same: 0, take: 0, keep: 0, ask: 0 };
  const outcomes: Record<RecordAnswer['outcome'], number> = { update: 0, same: 0, conflict: 0 };
  let next = 0;
  const records = Array.from({ length: ROWS }, (_, row) => {
    const kinds = new Set<FieldAnswer['does']>();
    const facts = FIELDS.map(({ fieldId, value }): FieldFacts => {
      const line = LINES[next++ % LINES.length] as Line;
      // A value of its own each time, so that equal values are not the same object.
      const side = (which: Side) => (which === null ? null : value(row, which));
      does[line.does]++;
      kinds.add(line.does);
      return {
        fieldId,
        required: line.required ?? false,
        wins: line.wins ?? null,
        source:
          line.source === 'unread' ? { read: false } : { read: true, value: side(line.source) },
        here: side(line.here),
        base: line.base === 'none' ? null : fieldHash(PROJECT, fieldId, side(line.base)),
      };
    });
    outcomes[kinds.has('take') ? 'update' : kinds.has('ask') ? 'conflict' : 'same']++;
    return facts;
  });
  return { records, does, outcomes };
}

// ---------- the clock ----------

/** CPU time of the process and wall time of `work`, in milliseconds, and what it gave. */
function timed<T>(work: () => T): { cpu: number; wall: number; result: T } {
  const wallStart = performance.now();
  const cpuStart = process.cpuUsage();
  const result = work();
  const { user, system } = process.cpuUsage(cpuStart);
  return { cpu: (user + system) / 1_000, wall: performance.now() - wallStart, result };
}

function countBy<T, K extends string>(items: Iterable<T>, key: (item: T) => K) {
  const counts: Partial<Record<K, number>> = {};
  for (const item of items) counts[key(item)] = (counts[key(item)] ?? 0) + 1;
  return counts;
}

/** The time of `matchKey` for `ROWS` values of one type; every one of them has a key. */
function keyTime(type: 'email' | 'phone', value: (i: number) => string): number {
  const values = Array.from({ length: ROWS }, (_, i) => value(i));
  const { cpu, result } = timed(() => values.map((v) => matchKey(type, v)));
  expect(result.filter((key) => key !== null)).toHaveLength(ROWS);
  return cpu;
}

describe('Q40.614 speed', () => {
  it('decides 100,000 rows in under 2 s of CPU time', () => {
    const matching = matchInput();
    const { records, does, outcomes } = fieldInput();
    // Every line of the table is met by every field, and all three outcomes occur.
    for (const n of [...Object.values(does), ...Object.values(outcomes)]) {
      expect(n).toBeGreaterThan(1_000);
    }

    const runs = [1, 2, 3].map(() => {
      const { cpu, wall, result } = timed(() => {
        const matches = matchRows(matching);
        // Each record's answer is counted and let go, as a job that writes page by page does:
        // the time is that of deciding, not of keeping 500,000 answers.
        const did = { same: 0, take: 0, keep: 0, ask: 0 };
        const became = { update: 0, same: 0, conflict: 0 };
        for (const facts of records) {
          const { outcome, answers } = decideRecord(PROJECT, facts);
          became[outcome]++;
          for (const answer of answers) did[answer.does]++;
        }
        return { matches, did, became };
      });
      expect(countBy(result.matches.values(), (m) => m.found)).toEqual(MATCHES);
      expect(result.became).toEqual(outcomes);
      expect(result.did).toEqual(does);
      return { cpu, wall };
    });
    const best = runs.reduce((a, b) => (b.cpu < a.cpu ? b : a));

    // Numbers of the ranges kept for fiction: 555-0100 to 555-0199 of every area code.
    const areas = ['212', '312', '415', '512', '617', '718', '202', '206', '303', '305'];
    const mails = keyTime('email', (i) => ` Person.${i}@Example.COM `);
    const phones = keyTime(
      'phone',
      (i) => `+1 (${areas[i % areas.length]}) 555-01${String(i % 100).padStart(2, '0')}`,
    );
    const ms = (n: number) => `${Math.round(n)} ms`;
    console.log(
      `Q40.614 decide ${ROWS} rows: CPU ${ms(best.cpu)}, wall ${ms(best.wall)} (best of ` +
        `${runs.length}; CPU of each ${runs.map((r) => ms(r.cpu)).join(', ')}); matchKey of ` +
        `${ROWS} e-mail addresses ${ms(mails)}, of ${ROWS} telephone numbers ${ms(phones)}`,
    );
    expect(best.cpu).toBeLessThan(LIMIT_MS);
  }, 30_000);
});
