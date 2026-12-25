// @vitest-environment node
// 1,000 damaged files (KIMP32, design 10.1), made by damage.ts from a fixed seed: each ends with a
// document that keeps its rules or with an error code; none throws, goes out or passes a limit.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, it, type RunnerTask } from 'vitest';
import { DOC_LIMITS } from '../src/limits.ts';
import { checkImage } from '../src/pictures/bands.ts';
import { NO_SUCH_PAGE } from '../src/pictures/errors.ts';
import { type DrawResult, openReader } from '../src/process/parent.ts';
import { readDocument } from '../src/read.ts';
import type { Box, DocResult, FoundTable, ReadDocument, ReaderRunner } from '../src/types.ts';
import { type Damaged, damagedFiles, mulberry32, PARTS, SEED } from './damage.ts';
import { isAlive, type Watched, watchedRunner } from './watch.ts';

/** docs/DECISIONS.md, "Tests that start an entry": the machine may be slow to start a process. */
const SPAWN_TIMEOUT = 70_000;
/** Processes at one time, whatever else the machine does. A third made hostile.test.ts fail now and
 * then when both run beside each other: its slow pages have a clock that also runs on a busy
 * machine. */
const LANES = 2;
/** While cores have nothing to do, as when no other test file runs. */
const MOST_LANES = 4;
const TICK_MS = 20;
/** The time over which it is seen how busy the machine is: longer than another file takes to begin. */
const LOOK_MS = 300;
/** What takes longer is read again alone. */
const SLOW_MS = 2_000;
const CHOSEN = 40;
/** Of the PDFs and pictures that are read, every third is drawn. Most files have no pages to
 * draw, and one in ten of all that are read must be. */
const DRAWN_EACH = 3;

// ---------- the rules of a document ----------

const oneTo = (count: number) => Array.from({ length: count }, (_, i) => i + 1);
const isOneTo = (numbers: number[]) => numbers.every((number, i) => number === i + 1);
const isBox = ({ x0, y0, x1, y1 }: Box) =>
  0 <= x0 && x0 < x1 && x1 <= 1 && 0 <= y0 && y0 < y1 && y1 <= 1;

function tableFaults({ number, table, places, page }: FoundTable, isPdf: boolean): string[] {
  const { name, columns, rows } = table;
  const faults: string[] = [];
  const no = (what: string) => faults.push(`table ${number}: ${what}`);
  if (name.trim() === '' || columns.some((column) => column.trim() === '')) no('no name');
  if (columns.length < 2 || new Set(columns).size < columns.length) no('columns');
  if (rows.length < 1 || rows.length !== places.length) no('rows');
  if (places.flat().find((place) => place)?.page !== page) no('page');
  rows.forEach((row, r) => {
    if (row.length !== columns.length || places[r]?.length !== columns.length) no(`row ${r}`);
    row.forEach((value, c) => {
      const place = places[r]?.[c] ?? null;
      const at = `row ${r} column ${c}`;
      if ((value === null) !== (place === null)) no(`${at}: a place without a value, or none`);
      if (value === null || place === null) return;
      const { box, cell, line, from = 0, to = 0 } = place;
      // The cells of a table in a text are kept as they stand, spaces included (TIMPU1S04).
      if (line === undefined && value.trim() === '') no(`${at}: blank`);
      const leads = isPdf
        ? box && isBox(box)
        : cell
          ? isDeepStrictEqual(cell, { table: number, row: r, column: c })
          : line && from < to;
      if (!leads) no(`${at}: its place`);
    });
  });
  return faults;
}

function documentFaults({ format, pages, lines, tables, notices }: ReadDocument): string[] {
  const faults: string[] = [];
  const isPdf = format === 'pdf';
  const isThere = ({ page = 1 }: { page?: number }) => page >= 1 && page <= pages.length;
  if (pages.length === 0 || !isOneTo(pages.map(({ page }) => page))) faults.push('pages');
  if (!pages.every(({ width, height }) => width >= 0 && height >= 0)) faults.push('sizes');

  const places = tables.flatMap((found) => found.places.flat().flatMap((place) => place ?? []));
  // The lines of a table in a text count, but are not given: only then a number is missing.
  const inTables = new Set(places.flatMap(({ line }) => line ?? []));
  const numbers = lines.map(({ line }) => line);
  if (inTables.size === 0 && !isOneTo(numbers)) faults.push('numbers of lines');
  if (numbers.some((number, i) => inTables.has(number) || number <= (numbers[i - 1] ?? 0))) {
    faults.push('lines in a wrong order');
  }
  for (const line of lines) {
    if (line.text.trim() === '') faults.push(`line ${line.line}: blank`);
    if (isPdf !== (line.box !== undefined)) faults.push(`line ${line.line}: a box or none`);
    if (line.box && !isBox(line.box)) faults.push(`line ${line.line}: its box`);
  }
  if (![...lines, ...tables, ...places, ...notices].every(isThere)) faults.push('no such page');

  if (!isOneTo(tables.map(({ number }) => number))) faults.push('numbers of tables');
  const cells = places.map(({ page, box, cell, line, from }) =>
    JSON.stringify([page, box ?? cell ?? [line, from]]),
  );
  if (new Set(cells).size < cells.length) faults.push('two values in one place');
  if (!notices.every(({ count = 1 }) => count >= 1)) faults.push('a notice of nothing');
  return [...faults, ...tables.flatMap((table) => tableFaults(table, isPdf))];
}

/** What a result says against the rules of design 10.1; a code is always an answer, because the
 * parent takes no other than those there are. */
const faultsOf = (result: DocResult): string[] =>
  result.ok
    ? [...documentFaults(result.document), ...(result.resume ? ['not read to its end'] : [])]
    : [];

/** A code, or `read` and the notices. */
const answerOf = (result: DocResult): string =>
  result.ok
    ? ['read', ...new Set(result.document.notices.map(({ code }) => code).sort())].join(' ')
    : result.code;

// ---------- reading ----------

interface Read {
  file: Damaged;
  /** Also of the start of the process, when it needed one. */
  ms: number;
  /** A process ended while it was read: for a clock, for memory or by itself. */
  wasEnded: boolean;
  /** Without what damaged-tasks.ts adds. */
  result: DocResult;
  /** The class and place of an error that its reader did not expect. */
  unexpected?: string;
}

const exceptions: string[] = [];
/** Processes that ended while a page was drawn. */
let endedDrawing = 0;
const watched: Watched[] = [];
const pids: number[] = [];

let running = 0;
const waiting: (() => void)[] = [];
/** How many cores had nothing to do, over the last LOOK_MS. */
let free = 0;
let looked = { at: 0, idle: 0 };

/** Counts the free cores, and starts one more of those that wait when there is one. */
function useFreeCore(): void {
  const at = performance.now();
  if (at - looked.at < LOOK_MS) return;
  let idle = 0;
  try {
    // user, nice, system, idle: in hundredths of a second, of all cores together.
    idle = Number(readFileSync('/proc/stat', 'latin1').split(/\s+/, 5)[4]) * 10;
  } catch {
    return; // not Linux
  }
  free = looked.at === 0 ? 0 : (idle - looked.idle) / (at - looked.at);
  looked = { at, idle };
  if (free < 1 || running < LANES || running >= MOST_LANES) return;
  const next = waiting.shift();
  if (!next) return;
  running++;
  next();
}

/** Runs `work` when fewer than LANES others do, or a core is free for it. */
async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (running >= LANES) await new Promise<void>((go) => waiting.push(go));
  else running++;
  try {
    return await work();
  } finally {
    // One more than LANES goes on only while the machine is not full.
    const next = running <= LANES || free > 0.4 ? waiting.shift() : undefined;
    if (next) next();
    else running--;
  }
}

interface Counting {
  runner: ReaderRunner;
  /** How many of its processes have ended. */
  ended(): number;
  /** Tells what its processes did; called when they are closed. */
  finish(): void;
}

/** A runner with the package's own entry, or with `entry` in its place. */
function countingRunner(entry?: URL): Counting {
  // Node starts the first file it is given; the package's entry is then only an argument of it.
  const runner = watchedRunner(entry ? [entry.pathname] : []);
  let ended = 0;
  const counting: ReaderRunner = {
    start(input) {
      const process = runner.start(input);
      let isOver = false;
      const over = () => {
        if (!isOver) ended++;
        isOver = true;
      };
      return {
        ...process,
        kill() {
          over();
          process.kill();
        },
        onEnd: (listener) =>
          process.onEnd((end) => {
            over();
            listener(end);
          }),
      };
    },
  };
  return {
    runner: counting,
    ended: () => ended,
    finish() {
      watched.push(...runner.watched);
      pids.push(...runner.pids);
    },
  };
}

/** Runs `work` with a runner of its own. */
async function withRunner<T>(
  work: (runner: ReaderRunner, ended: () => number) => Promise<T>,
): Promise<T> {
  const { runner, ended, finish } = countingRunner();
  try {
    return await work(runner, ended);
  } finally {
    finish();
  }
}

/** The readers of the parts that no part uses now. The next part goes on with one, so that a
 * process is started for each lane and not for each part. */
const readers: { reader: ReturnType<typeof openReader>; counting: Counting }[] = [];
async function closeReaders(): Promise<void> {
  for (const { reader, counting } of readers.splice(0)) {
    await reader.close();
    counting.finish();
  }
}

/** The files of a part one after another in one process, as `readMany` does it, which tells neither
 * the time of each nor whether it ended the process. */
async function readPart(part: number): Promise<Read[]> {
  const reads: Read[] = [];
  let one = readers.pop();
  if (!one) {
    const counting = countingRunner(new URL('./damaged-tasks.ts', import.meta.url));
    one = { reader: openReader(counting.runner, DOC_LIMITS), counting };
  }
  const { reader, counting } = one;
  for (const file of damagedFiles(part)) {
    const { bytes, hint, name } = file;
    const before = counting.ended();
    const since = performance.now();
    try {
      const answer = await reader.run({
        task: 'read',
        input: { bytes, ...(hint && { hint }) },
      });
      const ms = performance.now() - since;
      const one = { file, ms, wasEnded: counting.ended() > before };
      if (answer.ok || answer.detail === undefined) reads.push({ ...one, result: answer });
      else {
        const { detail: unexpected, ...result } = answer;
        reads.push({ ...one, result, unexpected });
      }
    } catch (error) {
      exceptions.push(`${name}: ${error}`);
    }
  }
  readers.push(one);
  return reads;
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

/** In a run of the whole file all parts begin at once, a few at a time, so none waits for a test. A
 * test that is run by itself (the others are skipped then) reads nothing but its own part. */
beforeEach(({ task: { file } }) => {
  const isWhole = (task: RunnerTask): boolean =>
    task.mode === 'run' && (task.type === 'test' || task.tasks.every(isWhole));
  if (file.tasks.every(isWhole)) for (const begin of readings) void begin();
});

const parts = PARTS.map(({ name, files }, part) => ({
  name,
  files,
  read: later(() => inTurn(() => readPart(part))),
}));

const readAll = async (): Promise<Read[]> => {
  const reads = await Promise.all(parts.map(({ read }) => read()));
  await closeReaders();
  return reads.flat();
};

interface DrawnFile {
  file: Damaged;
  result: DrawResult;
}

/** The first pages of files one after another in one process, which is none that has read: pdf.js
 * draws only when it was loaded for that. */
const drawSome = (files: Damaged[]): Promise<DrawnFile[]> =>
  withRunner(async (runner, ended) => {
    const drawn: DrawnFile[] = [];
    const reader = openReader(runner, DOC_LIMITS);
    for (const file of files) {
      try {
        const input = { bytes: file.bytes, page: 1 };
        const result = await reader.run({ task: 'draw', input });
        if (result.ok) checkImage(result.image);
        drawn.push({ file, result });
      } catch (error) {
        exceptions.push(`${file.name}, drawn: ${error}`);
      }
    }
    endedDrawing += ended();
    await reader.close();
    return drawn;
  });

const drawings = later(async (): Promise<DrawnFile[]> => {
  const files = (await readAll())
    .filter(({ result }) => result.ok && ['pdf', 'image'].includes(result.document.format))
    .map(({ file }) => file)
    .filter((_, i) => i % DRAWN_EACH === 0);
  const lanes = oneTo(MOST_LANES).map((lane) =>
    files.filter((_, i) => i % MOST_LANES === lane - 1),
  );
  return (await Promise.all(lanes.map((some) => inTurn(() => drawSome(some))))).flat();
});

interface Again {
  read: Read;
  result: DocResult;
  isChosen: boolean;
}

/** Read again, each in a process of its own through the public entry: those that were slow or ended
 * a process, and some chosen by the seed. */
const again = later(async (): Promise<Again[]> => {
  const all = await readAll();
  const chance = mulberry32(SEED);
  const rest = [...all];
  const chosen = new Set(
    oneTo(CHOSEN).flatMap(() => rest.splice(Math.floor(chance() * rest.length), 1)),
  );
  const wanted = all.filter((read) => chosen.has(read) || read.wasEnded || read.ms > SLOW_MS);
  const results = wanted.map((read) =>
    inTurn(async () => {
      const { bytes, hint, name } = read.file;
      try {
        const result = await withRunner((runner) =>
          readDocument({ bytes, ...(hint && { hint }) }, runner),
        );
        return [{ read, result, isChosen: chosen.has(read) }];
      } catch (error) {
        exceptions.push(`${name}, alone: ${error}`);
        return [];
      }
    }),
  );
  return (await Promise.all(results)).flat();
});

// ---------- how long this process is held ----------

let held = 0;
let last = 0;
let timer: ReturnType<typeof setInterval>;
function tick(): void {
  const now = performance.now();
  held = Math.max(held, now - last - TICK_MS);
  last = now;
  useFreeCore();
}
beforeAll(() => {
  // Made before the clock runs: what holds this process then is the package, and the test's looks
  // at the results.
  PARTS.forEach((_, part) => {
    damagedFiles(part);
  });
  last = performance.now();
  timer = setInterval(tick, TICK_MS);
});
afterAll(async () => {
  clearInterval(timer);
  await closeReaders();
  expect(pids.filter(isAlive)).toEqual([]);
});

// ---------- the tests ----------

/** `<count> <name>` of each name, the most first. */
function counted(names: string[]): string {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts]
    .sort(([a, one], [b, two]) => two - one || (a < b ? -1 : 1))
    .map(([name, count]) => `${count} ${name}`)
    .join(', ');
}

describe('damaged files', { timeout: SPAWN_TIMEOUT }, () => {
  it.each(parts)('$name: each is a document or a code', async ({ read, files }) => {
    const reads = await read();
    expect(
      reads.flatMap(({ file, result }) => faultsOf(result).map((f) => `${file.name}: ${f}`)),
    ).toEqual([]);
    expect(reads).toHaveLength(files);
  });

  it('that are read are drawn too, or have a code', async () => {
    const drawn = await drawings();
    expect(drawn.length).toBeGreaterThan(0);
    // A file that was read has a first page.
    const none = drawn.filter(({ result }) => !result.ok && result.detail === NO_SUCH_PAGE);
    expect(none.map(({ file }) => file.name)).toEqual([]);
  });

  it('give the same when they are read again alone', async () => {
    const all = await again();
    const slow = all.filter(({ read }) => read.wasEnded || read.ms > SLOW_MS);
    const chosen = all.filter(({ isChosen }) => isChosen);
    const different = chosen.filter(({ read, result }) => !isDeepStrictEqual(read.result, result));
    for (const { read, result } of slow) {
      const how = `${Math.ceil(read.ms)} ms${read.wasEnded ? ', ended' : ''}`;
      console.log(
        `${read.file.name}: ${answerOf(read.result)} (${how}), alone ${answerOf(result)}`,
      );
    }
    console.log(
      `Read again alone: ${slow.length} slow or ended, ${chosen.length} chosen, ${different.length} different`,
    );
    expect(
      all.flatMap(({ read, result }) => faultsOf(result).map((f) => `${read.file.name}: ${f}`)),
    ).toEqual([]);
    expect(chosen).toHaveLength(CHOSEN);
    expect(different.map(({ read }) => read.file.name)).toEqual([]);
  });
});

it('KIMP32', { timeout: SPAWN_TIMEOUT }, async () => {
  const reads = await readAll();
  const drawn = (await drawings()).map(({ result }) => result);
  const alone = new Map((await again()).map(({ read, result }) => [read, result]));
  tick();
  // The result of a file that was read alone is the one that counts.
  const results = reads.map((read) => alone.get(read) ?? read.result);
  const files = reads.map(({ file }) => file);
  const right = results.filter((result) => faultsOf(result).length === 0).length;
  const isRead = results.filter(({ ok }) => ok).length;
  const most = (of: (one: Watched) => number[]) => Math.ceil(Math.max(0, ...watched.flatMap(of)));
  const answers = JSON.stringify(results.map((result) => [answerOf(result), result]));

  console.log(
    [
      `Seed ${SEED}. Damaged: ${counted(files.map(({ format, damage }) => `${format} ${damage}`))}`,
      ...[...new Set(files.map(({ format }) => format))].map((format) => {
        const some = results.filter((_, i) => files[i]?.format === format);
        return `${format}: ${some.length} files, ${counted(some.map(answerOf))}`;
      }),
      `Drawn: ${drawn.length} of ${isRead} read, ${counted(drawn.map((one) => (one.ok ? 'drawn' : one.code)))}; ` +
        `${endedDrawing} processes ended`,
      `Not expected by a reader: ${counted(reads.flatMap(({ unexpected }) => unexpected ?? [])) || 'none'}`,
      `All answers: ${createHash('sha256').update(answers).digest('hex').slice(0, 16)}`,
      `KIMP32 damaged: ${right} of ${files.length} damaged files end as expected; ` +
        `${exceptions.length} exceptions; slowest page read ${most((one) => one.stretches)} ms; ` +
        `peak ${most(({ peak }) => (peak === null ? [] : [peak]))} MB; ` +
        `host held at most ${Math.ceil(held)} ms`,
    ].join('\n'),
  );

  expect(exceptions).toEqual([]);
  expect(right).toBe(1_000);
  expect(
    new Set(files.map(({ bytes }) => createHash('sha256').update(bytes).digest('hex'))).size,
  ).toBe(1_000);
  expect(drawn.length * 10).toBeGreaterThanOrEqual(isRead);
  expect(watched.flatMap(({ calls }) => calls)).toEqual([]);
});
