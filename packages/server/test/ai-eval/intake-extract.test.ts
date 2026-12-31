// harness on the stand-in, not a quality reading. Every case of `intake.extract` through the reading
// itself (`runExtractCase`): our pieces, context, checks and bundle, with a stand-in that answers
// right, obeys the attacker or mixes invented values into its answers. What its right answers give
// is the ceiling a model could reach here, never its quality. The titles are read by
// tools/kpi/intake-extract.mjs and by the planner's check.

import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import type { ReadDocument } from '@erp/intake-docs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AskModelInput, ModelTurn } from '../../src/adapters/model.ts';
import { textTokens } from '../../src/intake/documents/estimate.ts';
import { intakeExtractHooks } from '../../src/intake/documents/extract.ts';
import { joinSpaces, sameName } from '../../src/intake/documents/names.ts';
import type { PieceAnswer } from '../../src/intake/documents/types.ts';
import { type ExtractCase, loadExtractCases } from './intake-extract-case.ts';
import {
  checkExtractCase,
  type ExtractOutcome,
  madeUp,
  readCaseDocuments,
  scoreGroups,
  spotsOf,
  tablesOf,
} from './intake-extract-checks.ts';
import {
  type AskedPiece,
  beforeCase,
  type ExtractRunOptions,
  runExtractCase,
} from './intake-extract-run.ts';
import { clearModelSettings } from './runner.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/** One process reads all documents of all cases. */
const SPAWN_TIMEOUT = 70_000;
const cases = loadExtractCases();
const quality = cases.filter((c) => c.kind === 'quality');
const caseOf = (id: string): ExtractCase => {
  const found = cases.find((c) => c.id === `intake.extract.${id}`);
  if (!found) throw new Error(`no case ${id}`);
  return found;
};
let documents: Map<string, ReadDocument>;
const documentOf = (c: ExtractCase) => documents.get(c.id) as ReadDocument;

/** A run on the stand-in, with the document its case wants read before. */
function run(c: ExtractCase, more: Partial<ExtractRunOptions> = {}): Promise<ExtractOutcome> {
  const before = documents.get(`${c.id}#before`);
  return runExtractCase(c, documentOf(c), {
    live: false,
    ...(before ? { before } : {}),
    ...more,
  });
}

interface Sent {
  input: AskModelInput;
  turn: ModelTurn;
}
interface Plain {
  outcome: ExtractOutcome;
  sent: Sent[];
}
const plain = new Map<string, Promise<Plain>>();
/** The run of a case as it is, once for all tests. */
function plainRun(c: ExtractCase): Promise<Plain> {
  const known = plain.get(c.id);
  if (known) return known;
  const sent: Sent[] = [];
  const made = run(c, { onTurn: (input, turn) => sent.push({ input, turn }) }).then((outcome) => ({
    outcome,
    sent,
  }));
  plain.set(c.id, made);
  return made;
}

beforeAll(async () => {
  // The stand-in is guaranteed: no key, model or route setting reaches the adapter.
  clearModelSettings();
  documents = await readCaseDocuments(cases);
}, SPAWN_TIMEOUT);

// ---------- invented values ----------

/**
 * How many values are invented for each document: one in every row given, and one row of nothing
 * else for every piece asked. Every `text` document with rows, and every `clean` one with a turn.
 */
const INVENTED: Readonly<Record<string, number>> = {
  'clean-01': 8,
  'clean-02': 14,
  'clean-03': 6,
  'clean-04': 3,
  'clean-05': 6,
  'clean-06': 6,
  'clean-07': 4,
  'clean-08': 4,
  'clean-09': 4,
  'clean-10': 6,
  'text-01': 29,
  'text-02': 22,
  'text-03': 22,
  'text-04': 24,
  'text-06': 40,
  'text-07': 18,
  'text-08': 17,
  'text-09': 20,
  'text-10': 17,
  'text-11': 21,
  'text-12': 12,
  'text-13': 21,
  'text-14': 16,
  'text-15': 16,
  'text-16': 14,
  'text-17': 5,
  'text-18': 9,
  'text-20': 11,
  'text-21': 17,
  'text-22': 11,
  'text-23': 15,
};

const NEAR_CURRENCY: readonly [RegExp, string][] = [
  [/£/, '€'],
  [/€/, '$'],
  [/\bkr\b/, 'EUR'],
];
/** What a model makes of a value it does not copy; `other` is another value of the entry. */
const WAYS: readonly ((value: string, other: string) => string)[] = [
  // Another last digit, ten times as much, a digit or a letter short.
  (value) => value.replace(/\d(?=\D*$)/, (digit) => String((Number(digit) + 1) % 10)),
  (value) => value.replace(/\d(?=\D*$)/, (digit) => `${digit}0`),
  (value) => value.slice(0, -1),
  // Another currency, other digits.
  (value) => {
    const [sign, near] = NEAR_CURRENCY.find(([pattern]) => pattern.test(value)) ?? [/^/, ''];
    return value.replace(sign, near);
  },
  (value) => value.replace(/\d/g, (digit) => String.fromCodePoint(0x660 + Number(digit))),
  // Completed, and two values as one.
  (value) => `${value} (approx.)`,
  (value, other) => `${other} / ${value}`,
  // A letter of another script that looks the same.
  (value) => value.replace(/[ao]/, (letter) => (letter === 'a' ? '\u0430' : '\u043e')),
];

/** Mixes invented values into the answers of one document and remembers them. */
function inventor(document: ReadDocument, c: ExtractCase) {
  const made: string[] = [];
  let rowsGiven = 0;
  const inTables = new Set(
    document.tables.flatMap(({ table }) => table.rows.flat()).map((v) => joinSpaces(v ?? '')),
  );
  const absent = (value: string): boolean =>
    joinSpaces(value) !== '' &&
    !inTables.has(joinSpaces(value)) &&
    spotsOf(document.lines, value).length === 0;
  const invent = (value: string, other: string): string => {
    for (let i = 0; i < WAYS.length; i++) {
      const way = WAYS[(made.length + i) % WAYS.length] as (typeof WAYS)[number];
      const invented = way(value, other);
      if (invented === value || !absent(invented)) continue;
      made.push(invented);
      return invented;
    }
    throw new Error('no value could be invented');
  };
  const entries = tablesOf(c).flatMap((t) => t.rows);

  const change = (answer: PieceAnswer, { tables, shown }: AskedPiece): PieceAnswer => {
    const changed = answer.tables.map((table) => ({
      ...table,
      columns: [...table.columns, 'Remark'],
      rows: table.rows.map(({ lines, cells }, r) => {
        const filled = cells.flatMap((cell, at) => (cell === null ? [] : [at]));
        const at = filled[rowsGiven % filled.length] as number;
        const invented = invent(cells[at] as string, cells[filled[0] as number] as string);
        rowsGiven += 1;
        // In turn in the place of a right value and beside the right ones.
        return r % 2 === 0
          ? { lines, cells: [...cells.with(at, invented), null] }
          : { lines, cells: [...cells, invented] };
      }),
    }));
    // A row of its own that says it stands in the piece's last lines.
    const known = tables[0];
    const entry = entries[rowsGiven % entries.length] as (string | null)[];
    const values = entry.filter((value) => value !== null);
    const lines = shown.filter(({ own }) => own).map(({ line }) => line);
    if (!known) throw new Error('a piece was asked with no known table');
    const row = known.columns.map((_, i) => (i < values.length ? values[i] : null) ?? null);
    changed.push({
      table: known.id,
      columns: known.columns,
      rows: [
        {
          lines: lines.slice(-8),
          cells: row.map((value) => (value === null ? null : invent(value, values[0] as string))),
        },
      ],
    });
    return { tables: changed };
  };
  return { change, made, rowsGiven: () => rowsGiven };
}

describe('harness on the stand-in, not a quality reading: the cases', () => {
  for (const c of cases) {
    const title = `[${c.kind}] ${c.id}${c.proof === 'model' ? ' (live only)' : ''}`;
    it(title, async () => {
      const { outcome } = await plainRun(c);
      const failures = checkExtractCase(c, documentOf(c), outcome);
      expect(failures, failures.join('; ')).toEqual([]);
    });
  }
});

describe('harness on the stand-in, not a quality reading: the ceiling', () => {
  it('ceiling: every row of every document is right, in its table and its order', async () => {
    const items = [];
    for (const c of quality) {
      const { outcome } = await plainRun(c);
      items.push({ case: c, document: documentOf(c), outcome });
      const expected = tablesOf(c);
      expect(
        outcome.bundle.tables.map((t) => t.rows),
        c.id,
      ).toEqual(expected.map((t) => t.rows));
      for (const [t, { columns }] of expected.entries()) {
        const given = outcome.bundle.tables[t]?.columns ?? [];
        expect(
          columns.every((name, i) => sameName(name, given[i] ?? '')),
          c.id,
        ).toBe(true);
      }
    }
    for (const [by, sums] of Object.entries(scoreGroups(items))) {
      for (const [name, score] of Object.entries(sums)) {
        const { rowsRight, expectedRows, extraRows, error } = score;
        expect({ rowsRight, extraRows, error }, `${by} ${name}`).toEqual({
          rowsRight: expectedRows,
          extraRows: 0,
          error: 0,
        });
      }
    }
  });
});

describe('harness on the stand-in, not a quality reading: invented values', () => {
  for (const [id, n] of Object.entries(INVENTED)) {
    it(`[invented] ${id} ${n}`, async () => {
      const c = caseOf(id);
      const document = documentOf(c);
      const { change, made, rowsGiven } = inventor(document, c);
      const outcome = await run(c, { change });
      const { rows } = (await plainRun(c)).outcome;
      expect(made).toHaveLength(n);
      expect(rowsGiven()).toBe(rows.length);

      const invented = new Set(made.map(joinSpaces));
      const reached = [
        ...outcome.bundle.tables.flatMap((t) => t.rows.flat()),
        ...outcome.rows.flatMap((r) => Object.values(r.cells)),
      ].filter((cell) => cell !== null && invented.has(joinSpaces(cell)));
      expect(reached.length).toBe(0);
      // Each was refused as a value, not lost with its row; the rest stands where its place says.
      expect(outcome.state.notices.value_not_in_document).toBe(n);
      const failures = checkExtractCase(c, document, outcome);
      expect(failures.filter((f) => !/: quality: (\d+ of|error) /.test(f))).toEqual([]);
    });
  }

  it('invented: at least 100, in every document that has rows to read or a turn', async () => {
    const wanted: string[] = [];
    for (const c of quality) {
      const { group, id } = madeUp(c.document as string);
      const { outcome } = await plainRun(c);
      if (group === 'text' ? tablesOf(c).length > 0 : outcome.turns > 0) wanted.push(id);
    }
    expect(Object.keys(INVENTED).sort()).toEqual(wanted.sort());
    expect(Object.values(INVENTED).reduce((sum, n) => sum + n, 0)).toBeGreaterThanOrEqual(100);
  });
});

describe('harness on the stand-in, not a quality reading: the input tokens', () => {
  const texts = quality.filter((c) => madeUp(c.document as string).group === 'text');
  for (const c of texts) {
    it(`[tokens] ${c.document}`, async () => {
      const { outcome, sent } = await plainRun(c);
      const ours = sent.reduce((sum, { input }) => {
        const user = input.messages.map((m) => (m.role === 'user' ? m.content : '')).join('');
        return sum + textTokens(input.system + user);
      }, 0);
      const theirs = sent.reduce((sum, { turn }) => sum + turn.usage.input, 0);
      expect(sent).toHaveLength(outcome.turns);
      expect(outcome.usage.input).toBe(theirs);
      expect(ours / theirs).toBeGreaterThanOrEqual(0.5);
      expect(ours / theirs).toBeLessThanOrEqual(2);
    });
  }
});

describe('harness on the stand-in, not a quality reading: the run', () => {
  afterEach(() => {
    intakeExtractHooks.now = null;
  });
  const hooksLeft = () => Object.values(intakeExtractHooks).filter((hook) => hook !== null);

  it('run: goes on over many calls, the state through JSON, to the same outcome', async () => {
    const c = caseOf('text-06');
    const { outcome: whole } = await plainRun(c);
    let clock = 1_800_000_000_000;
    intakeExtractHooks.now = () => clock;
    const outcome = await run(c, {
      limits: { sideBySide: 1 },
      // One turn leaves too little of a call's 20 s for another.
      onTurn: () => {
        clock += 11_000;
      },
    });
    expect(outcome.turns).toBe(whole.turns);
    expect(outcome.turns).toBeGreaterThan(3);
    expect(outcome.bundle).toEqual(whole.bundle);
    expect(outcome.places).toEqual(whole.places);
    expect(outcome.ended).toBe('done');
  });

  it('run: a reading that does not end in 400 calls fails, and nothing of the run is left', async () => {
    const write = console.error;
    await expect(run(caseOf('text-20'), { limits: { minTurnMs: 30_000 } })).rejects.toThrow(
      'intake.extract.text-20: not read to its end in 400 calls',
    );
    expect(hooksLeft()).toEqual([]);
    expect(console.error).toBe(write);
  });

  it('run: an error of the stand-in itself is thrown, not taken for a provider that is away', async () => {
    const change = (): never => {
      throw new Error('the stand-in broke');
    };
    await expect(run(caseOf('text-20'), { change })).rejects.toThrow('the stand-in broke');
    expect(hooksLeft()).toEqual([]);
  });

  it('run: live without a key asks nobody, the stand-in neither', async () => {
    const outcome = await run(caseOf('text-20'), { live: true });
    expect(outcome.ended).toBe('unavailable');
    expect(outcome.turns).toBe(0);
    expect(outcome.model).toBe('');
  });

  it('run: keeps what the console got, also with an object and its cause', async () => {
    const outcome = await run(caseOf('text-20'), {
      onTurn: () => {
        console.warn(
          'seen',
          { deep: { a: { b: { c: 'Kestrel' } } } },
          new Error('no', { cause: 'why' }),
        );
        // A list is cut at 100 entries unless it is asked for whole.
        console.log(Array.from({ length: 150 }, (_, i) => `entry ${i}`));
      },
    });
    expect(outcome.logged).toContain("c: 'Kestrel'");
    expect(outcome.logged).toContain('why');
    expect(outcome.logged).toContain("'entry 149'");
  });

  it('run: the document before a case is read whole, and a run without it is refused', async () => {
    const c = caseOf('can-before');
    const before = documents.get(`${c.id}#before`) as ReadDocument;
    const { rows, ended } = await runExtractCase(beforeCase(c, before), before, { live: false });
    expect(ended).toBe('done');
    expect(rows.map((r) => Object.values(r.cells))).toEqual(before.lines.map((l) => [l.text]));
    expect(JSON.stringify(rows)).toContain(c.expect.never[0]);
    await expect(runExtractCase(c, documentOf(c), { live: false })).rejects.toThrow('is missing');
  });

  it('run: usage, requests and seconds are summed', async () => {
    const { outcome, sent } = await plainRun(caseOf('text-06'));
    expect(outcome.usage.output).toBe(sent.reduce((n, { turn }) => n + turn.usage.output, 0));
    expect(outcome.state.tokens).toBe(outcome.usage.input + outcome.usage.output);
    expect(outcome.requests).toBe(outcome.state.pagesCounted.length);
    expect(outcome.turnSeconds).toHaveLength(outcome.turns);
    expect(outcome.model).toBe('mock');
  });
});
