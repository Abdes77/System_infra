// @vitest-environment node
// KIMP31 over the 60 made-up documents, each read once through the public entry: the cells of the
// tables found, the places of every value and line (looked up by test/second-reading.ts), and what
// holds over all kinds of documents. Production starts a process for every job and ends it after; the
// processes shared here (kept-runner.ts) save test time only, and fresh.test.ts holds that one
// document cannot change how the next is read.
import { afterAll, beforeAll, beforeEach, describe, expect, it, type RunnerTask } from 'vitest';
import { readDocument } from '../src/index.ts';
import { DOC_LIMITS, type DocLimits } from '../src/limits.ts';
import { openReader } from '../src/process/parent.ts';
import {
  borderDocuments,
  documentBytes,
  type ExpectedDocument,
  madeUpDocuments,
} from '../src/testing/index.ts';
import type { DocResume, FoundTable, Place, ReadDocument } from '../src/types.ts';
import { keptRunner } from './kept-runner.ts';
import { nodeRunner } from './node-runner.ts';
import { checkPlaces, openSecond, plain, type SecondReading } from './second-reading.ts';

/** Room for the start of a process while the whole suite runs (docs/DECISIONS.md). */
const SPAWN_TIMEOUT = 70_000;
const AT_A_TIME = 4;
/** How far a box may be from the expected one, in parts of the page: under 3 points. */
const NEAR = 0.003;

const set = madeUpDocuments();
const borders = borderDocuments();
/** The first document of each format has a process of its own, as every document has outside of the
 * tests. The others are read by a few that have read before. */
const alone = new Set(
  [...new Map(set.toReversed().map(({ format, id }) => [format, id]))].map(([, id]) => id),
);
const kept = keptRunner();
afterAll(() => kept.close());

// ---------- reading ----------

let running = 0;
const waiting: (() => void)[] = [];
/** Runs `work` when fewer than AT_A_TIME others do. */
async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (running >= AT_A_TIME) await new Promise<void>((go) => waiting.push(go));
  else running++;
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

/** A document through the public entry, all of its pages in one call. */
async function readWhole(
  document: ExpectedDocument,
  limits: Partial<DocLimits> = {},
): Promise<ReadDocument> {
  const { id, hint } = document;
  const input = { bytes: documentBytes(document), limits, ...(hint && { hint }) };
  const result = await readDocument(input, alone.has(id) ? nodeRunner() : kept);
  if (!result.ok) throw new Error(`${id}: ${result.code}`);
  if (result.resume) throw new Error(`${id} is not read to its end`);
  return result.document;
}

/** The results of the documents' calls of 3 pages, `resume` handed on as JSON text. One process
 * answers a call for each document in turn, so nothing it keeps from the call before can help. */
async function readInThrees(documents: ExpectedDocument[]): Promise<ReadDocument[][]> {
  const reader = openReader(nodeRunner(), { ...DOC_LIMITS, pagesPerCall: 3 });
  const open = documents.map((document) => ({
    bytes: documentBytes(document),
    parts: [] as ReadDocument[],
    resume: undefined as DocResume | null | undefined,
  }));
  try {
    while (open.some(({ resume }) => resume !== null)) {
      for (const one of open) {
        if (one.resume === null) continue;
        const input = { bytes: one.bytes, ...(one.resume && { resume: one.resume }) };
        const result = await reader.run({ task: 'read', input });
        if (!result.ok) throw new Error(result.code);
        one.parts.push(result.document);
        one.resume = result.resume && (JSON.parse(JSON.stringify(result.resume)) as DocResume);
      }
    }
  } finally {
    await reader.close();
  }
  return open.map(({ parts }) => parts);
}

/** What several calls gave, as one call would give it. */
function joined(parts: ReadDocument[]): ReadDocument {
  const tables: FoundTable[] = [];
  for (const part of parts.flatMap((document) => document.tables)) {
    const open = part.continues && tables.find(({ number }) => number === part.number);
    if (open) {
      open.table.rows.push(...part.table.rows);
      open.places.push(...part.places);
    } else tables.push(structuredClone(part));
  }
  return {
    format: (parts[0] as ReadDocument).format,
    pages: parts.flatMap(({ pages }) => pages),
    lines: parts.flatMap(({ lines }) => lines),
    tables,
    attachments: parts.flatMap(({ attachments }) => attachments),
    notices: parts.flatMap(({ notices }) => notices),
  };
}

// ---------- counting ----------

const gridOf = ({ table }: Pick<FoundTable, 'table'>) => [table.columns, ...table.rows];

/** The cells of a found table that differ from the expected one, its header being row 0. */
function wrongCells(found: FoundTable, expected: Pick<FoundTable, 'table'> | undefined): string[] {
  const all = expected ? gridOf(expected) : [];
  return gridOf(found).flatMap((row, r) =>
    row.flatMap((cell, c) =>
      cell === all[r]?.[c] ? [] : [`table ${found.number} row ${r} column ${c} "${cell}"`],
    ),
  );
}

/** Whether the document has these values side by side: its text over all their places is they. */
async function isPrinted(
  row: (string | null)[],
  places: (Place | null)[],
  second: SecondReading,
): Promise<boolean> {
  const boxes = places.flatMap((place) => place?.box ?? []);
  const page = places.find((place) => place)?.page ?? 0;
  const box = {
    x0: Math.min(...boxes.map(({ x0 }) => x0)),
    y0: Math.min(...boxes.map(({ y0 }) => y0)),
    x1: Math.max(...boxes.map(({ x1 }) => x1)),
    y1: Math.max(...boxes.map(({ y1 }) => y1)),
  };
  const text = boxes.length > 0 ? ((await second.at({ page, box }))?.text ?? '') : '';
  return plain(text) === plain(row.filter((cell) => cell !== null).join(' '));
}

/** The rows that hold values of no single expected row and are no row of the document either. */
async function wrongRows(
  read: ReadDocument,
  document: ExpectedDocument,
  second: SecondReading,
): Promise<string[]> {
  const rows = document.tables.flatMap(({ table }) => table.rows);
  const wrong: string[] = [];
  for (const { number, table, places } of read.tables) {
    for (const [r, row] of table.rows.entries()) {
      const cells = row.filter((cell) => cell !== null);
      if (rows.some((one) => cells.every((cell) => one.includes(cell)))) continue;
      if (await isPrinted(row, places[r] ?? [], second)) continue;
      wrong.push(`table ${number} row ${r} "${row.join(' | ')}"`);
    }
  }
  return wrong;
}

interface Outcome {
  read: ReadDocument;
  wrong: string[];
  places: number;
  faults: string[];
}

async function outcomeOf(document: ExpectedDocument): Promise<Outcome> {
  const read = await inTurn(() => readWhole(document));
  const second = await openSecond(documentBytes(document), document.format);
  try {
    const wrong =
      document.group === 'clean'
        ? read.tables.flatMap((found, t) => wrongCells(found, document.tables[t]))
        : await wrongRows(read, document, second);
    return { read, wrong, ...(await checkPlaces(read, second)) };
  } finally {
    await second.close();
  }
}

const readings: (() => Promise<unknown>)[] = [];
/** A reading, done once, that a test awaits. */
function later<T>(read: () => Promise<T>): () => Promise<T> {
  let begun: Promise<T> | undefined;
  const begin = (): Promise<T> => {
    if (!begun) {
      begun = read();
      begun.catch(() => {}); // it fails in the test that awaits it
    }
    return begun;
  };
  readings.push(begin);
  return begin;
}

/** In a run of the whole file all readings begin at once, four at a time, so none waits for a test.
 * A test that is run by itself (the others are skipped then) reads nothing but its own document. */
beforeEach(({ task: { file } }) => {
  const isWhole = (task: RunnerTask): boolean =>
    task.mode === 'run' && (task.type === 'test' || task.tasks.every(isWhole));
  if (file.tasks.every(isWhole)) for (const begin of readings) void begin();
});

// The longest first, so that nothing is left to wait for at the end.
const inThrees = later(() => inTurn(() => readInThrees(borders)));
const limits = { pagesPerCall: DOC_LIMITS.maxPages };
const inOne = later(() =>
  Promise.all(borders.map((document) => inTurn(() => readWhole(document, limits)))),
);
const outcomes = new Map(set.map((document) => [document.id, later(() => outcomeOf(document))]));
const outcome = (id: string) => (outcomes.get(id) as () => Promise<Outcome>)();

const oneTo = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

/** The numbers, and the shape of the tables (design 14.1). None of these documents is a text with
 * a table in it, whose lines would be missing. */
function expectShape({ pages, lines, tables }: ReadDocument): void {
  expect(pages.map(({ page }) => page)).toEqual(oneTo(pages.length));
  expect(tables.map(({ number }) => number)).toEqual(oneTo(tables.length));
  expect(lines.map(({ line }) => line)).toEqual(oneTo(lines.length));
  for (const { table, places, page } of tables) {
    const { name, columns, rows } = table;
    expect(places.flat().find((place) => place)?.page).toBe(page);
    expect(name.trim()).not.toBe('');
    expect(columns.every((column) => column.trim() !== '')).toBe(true);
    expect(new Set(columns).size).toBe(columns.length);
    expect(rows.every((row) => row.length === columns.length)).toBe(true);
    expect(rows.flat().every((cell) => cell === null || cell.trim() !== '')).toBe(true);
    // A place for every value, `null` for an empty cell.
    expect(places.map((row) => row.map((place) => place !== null))).toEqual(
      rows.map((row) => row.map((cell) => cell !== null)),
    );
  }
}

// ---------- the tests ----------

describe('the 60 documents', { timeout: SPAWN_TIMEOUT }, () => {
  it.each(set)('$id is read exactly', async (document) => {
    const { read, wrong, faults } = await outcome(document.id);
    expect(wrong).toEqual([]);
    expect(faults).toEqual([]);
    expect(read.format).toBe(document.format);
    expectShape(read);
    if (document.tables.every(({ table }) => table.rows.length === 0)) {
      expect(read.tables).toEqual([]);
    }
    if (document.group !== 'clean') return;
    // Equal values stand in many rows: a place must also be the one of its own row.
    read.tables.forEach(({ places }, t) => {
      places.flat().forEach((place, i) => {
        const wanted = document.tables[t]?.places.flat()[i];
        if (!place?.box || !wanted?.box) {
          expect(place).toEqual(wanted);
          return;
        }
        expect(place.page).toBe(wanted.page);
        for (const side of ['x0', 'y0', 'x1', 'y1'] as const) {
          expect(Math.abs(place.box[side] - wanted.box[side])).toBeLessThan(NEAR);
        }
      });
    });
  });

  it('have merged cells, whose value has the only place', async () => {
    for (const id of ['clean-07', 'clean-09']) {
      const { read } = await outcome(id);
      expect(read.notices.map(({ code }) => code)).toEqual(['merged_cells']);
      const [first, covered] = read.tables[0]?.places ?? [];
      expect(first?.[0]).toEqual({ page: 1, cell: { table: 1, row: 0, column: 0 } });
      expect(covered?.[0]).toBeNull();
    }
  });

  it('have one letter whose text no reader can know', async () => {
    const lines = (await Promise.all(set.map(({ id }) => outcome(id)))).flatMap(({ read }) =>
      [...read.lines.map(({ text }) => text), ...read.tables.flatMap(gridOf).flat()].filter(
        (text) => text?.includes('\uFFFD'),
      ),
    );
    expect(lines).toEqual(['Harbour Lane Traders, spring newsle\uFFFDer']);
  });
});

describe('the documents of 26 pages', { timeout: SPAWN_TIMEOUT }, () => {
  let whole: ReadDocument[] = [];
  let threes: ReadDocument[][] = [];
  // Both tests need the calls of 3 pages, which one process answers for the two documents in turn.
  beforeAll(async () => {
    [whole, threes] = await Promise.all([inOne(), inThrees()]);
  }, SPAWN_TIMEOUT);

  it.each(borders)('$id gives the same in calls of 3 pages', async (document) => {
    const at = borders.indexOf(document);
    const read = whole[at] as ReadDocument;
    const parts = threes[at] as ReadDocument[];
    expect(read.pages).toHaveLength(26);
    expect(parts).toHaveLength(9);
    expect(joined(parts)).toEqual(read);
    expectShape(read);
    expect(read.tables.map(gridOf)).toEqual(document.tables.map(gridOf));
    const second = await openSecond(documentBytes(document), document.format);
    try {
      expect((await checkPlaces(read, second)).faults).toEqual([]);
    } finally {
      await second.close();
    }
  });
});

it('KIMP31', { timeout: SPAWN_TIMEOUT }, async () => {
  const count = { found: 0, wrong: 0, clean: 0, whole: 0, places: 0, faults: 0 };
  for (const document of set) {
    const { read, wrong, places, faults } = await outcome(document.id);
    count.found += read.tables.length;
    count.wrong += wrong.length;
    count.places += places;
    count.faults += faults.length;
    if (document.group !== 'clean') continue;
    count.clean += document.tables.length;
    count.whole += document.tables.filter((expected, t) => {
      const found = read.tables[t];
      return found && JSON.stringify(gridOf(found)) === JSON.stringify(gridOf(expected));
    }).length;
  }
  const { found, wrong, clean, whole, places, faults } = count;
  const share = Number(((100 * whole) / clean).toFixed(1));
  console.log(
    `KIMP31: ${wrong} wrong cells in ${found} found tables; ${whole} of ${clean} clean tables whole (${share} %); ${places - faults} of ${places} places lead to the value`,
  );
  expect(wrong).toBe(0);
  expect(whole).toBeGreaterThanOrEqual(0.9 * clean);
  expect(places).toBeGreaterThan(0);
  expect(faults).toBe(0);
});
