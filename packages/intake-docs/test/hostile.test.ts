// @vitest-environment node
// Hostile documents (KIMP32, design 10.1 and D14): each attack of attacks.ts, in a process of its
// own, ends with the one answer it must have; nothing throws, goes out, or holds this process.
import { deflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DocResult } from '../src/types.ts';
import { ATTACKS, attack, png } from './attacks.ts';
import { readMany } from './read-many.ts';
import { isAlive, type Watched, watchedRunner } from './watch.ts';

/** docs/DECISIONS.md, "Tests that start an entry": the machine may be slow to start a process. */
const SPAWN_TIMEOUT = 70_000;
/** Processes at one time. */
const LANES = 4;
const TICK_MS = 20;
/** For attacks with `isLoaded`. */
const LOADS_PDF = new URL('./fixtures/loads-pdf.ts', import.meta.url).href;
/** The one that takes longest to be read. It has the machine with two others only, so that its time
 * is not that of the test. */
const LONGEST = 'Word: merged cells in every row of a long table';

/** The next longest: they come early, or the last lane would end long after the others. */
const LONG = [
  'PDF: a picture of 600 MB that says 10 by 10, drawn',
  'PDF: a million objects',
  'PDF: 10 million text operators on a page',
  'PDF: a page that unpacks to 800 MB, between two others',
  'PDF: 2 million lines, drawn',
  'PDF: 2 million lines, drawn without a clock',
];

const names = Object.keys(ATTACKS);
const ends = new Map<string, { answer: string; text: string; watched: Watched[] }>();
const errors: string[] = [];
const pids: number[] = [];
/** The ways out of fixtures/goes-out.ts, by the text that it reads, and the call each one is. */
const WAYS_OUT = {
  'ask for an address': 'dns.lookup',
  connect: 'net.Socket.connect',
  'send a packet': 'dgram.Socket.send',
};
/** By the same texts: the calls that were seen, of each process. */
const wentOut: Record<string, string[][]> = {};
/** Of `CASES`, below. */
let results: Record<string, DocResult> = {};

/** Runs the first, then all, a few side by side. */
async function inLanes(work: (() => Promise<void>)[]): Promise<void> {
  const queue = [...work];
  const lane = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await next();
  };
  const first = queue.shift()?.();
  const lanes = Array.from({ length: LANES }, async (_, i) => {
    if (i >= LANES / 2) await first;
    await lane();
  });
  await Promise.all(lanes);
}

async function readAttacks(): Promise<void> {
  // Made before the clock of this process runs: what holds it then is the package.
  const files = Object.entries(ATTACKS).map(([name, one]) => ({ name, one, bytes: one.make() }));
  // Those that wait for a clock of the package come early, so that the others run beside them.
  const rank = ({ name, one }: (typeof files)[number]) => {
    if (name === LONGEST) return 3;
    if (one.limits !== undefined && !one.limits.maxMemory) return 2;
    return Number(LONG.includes(name));
  };
  files.sort((a, b) => rank(b) - rank(a));

  let held = 0;
  let last = performance.now();
  const tick = () => {
    const now = performance.now();
    held = Math.max(held, now - last - TICK_MS);
    last = now;
  };
  const timer = setInterval(tick, TICK_MS);
  const attacks = files.map(({ name, one, bytes }) => async () => {
    const runner = watchedRunner(one.isLoaded ? ['--import', LOADS_PDF] : []);
    try {
      const { answer, text } = await attack(one, bytes, runner);
      ends.set(name, { answer, text, watched: runner.watched });
    } catch (error) {
      errors.push(`${name}: ${error}`);
    }
    pids.push(...runner.pids);
  });
  await inLanes([...attacks, readCases]);
  tick();
  clearInterval(timer);

  const all = [...ends.values()].flatMap(({ watched }) => watched);
  const most = (of: (one: Watched) => number[]) => Math.ceil(Math.max(0, ...all.flatMap(of)));
  const right = names.filter(isRight).length;
  console.log(
    names
      .map((name) => {
        const { answer = 'an exception', watched = [] } = ends.get(name) ?? {};
        const did = watched.map(({ stretches, peak }) =>
          peak === null
            ? `${[...stretches.map(Math.ceil), 'ended'].join(' + ')}`
            : `${stretches.map(Math.ceil).join(' + ')} ms, ${Math.ceil(peak)} MB`,
        );
        return `${name}: ${answer} (${did.join('; ')})`;
      })
      .join('\n'),
  );
  console.log(
    `KIMP32 attacks: ${right} of ${names.length} built attacks end as expected; ` +
      `${errors.length} exceptions; slowest page read ${most((one) => one.stretches)} ms; ` +
      `peak ${most(({ peak }) => (peak === null ? [] : [peak]))} MB; ` +
      `host held at most ${Math.ceil(held)} ms`,
  );
}

let reading: Promise<void> | undefined;
/** Reads the attacks and the cases once, for the groups of tests below that need them. */
function read(): Promise<void> {
  reading ??= readAttacks();
  return reading;
}

/** A reader that goes out in one way while it reads. */
async function goOut(way: string): Promise<void> {
  const reader = new URL('./fixtures/goes-out.ts', import.meta.url).href;
  const runner = watchedRunner(['--import', reader]);
  const bytes = utf8(way);
  await attack({ answer: '', make: () => bytes }, bytes, runner);
  wentOut[way] = runner.watched.map(({ calls }) => calls);
  pids.push(...runner.pids);
}

afterAll(() => {
  expect(pids.filter(isAlive)).toEqual([]);
});

function isRight(name: string): boolean {
  const end = ends.get(name);
  const { answer, holds = '' } = ATTACKS[name] ?? {};
  return end !== undefined && end.answer === answer && end.text.includes(holds);
}

describe('an attack', () => {
  beforeAll(read, SPAWN_TIMEOUT);

  it.each(names)('%s', (name) => {
    const { answer, holds = '' } = ATTACKS[name] as (typeof ATTACKS)[string];
    expect(ends.get(name)?.answer).toBe(answer);
    expect(ends.get(name)?.text).toContain(holds);
  });

  it('throws nothing out of the package', () => {
    expect(errors).toEqual([]);
    expect(names.length).toBeGreaterThanOrEqual(25);
  });

  it('makes nothing go out', () => {
    const calls = [...ends].map(([name, { watched }]) => [
      name,
      watched.flatMap((one) => one.calls),
    ]);
    expect(calls.filter(([, tried]) => tried?.length)).toEqual([]);
  });

  it('of slow pages costs three processes, over two calls', () => {
    expect(ends.get('PDF: four slow pages')?.watched).toHaveLength(3);
  });
});

// With a hook of its own: this test, run by itself, does not wait for the attacks.
describe('a call of a reader', () => {
  beforeAll(async () => {
    await Promise.all(Object.keys(WAYS_OUT).map(goOut));
  }, SPAWN_TIMEOUT);

  it('would be seen going out, also by a reader that catches the error', () => {
    // Of each way one process, which made its one call.
    const each = Object.entries(WAYS_OUT).map(([way, call]) => [way, [[call]]]);
    expect(wentOut).toEqual(Object.fromEntries(each));
  });
});

// ---------- small cases of what was repaired for them ----------

const utf8 = (text: string) => new Uint8Array(Buffer.from(text));
const MAIL =
  'From: ann@example.com\nMIME-Version: 1.0\nContent-Type: text/html\n\n' +
  '<p>seen<p hidden>SECRET\n';
const ENVELOPE = 'From ann@example.com Mon Jan  5 10:00:00 2026\n';
/** Four bytes a pixel, the last rows see-through, and the byte before each row. */
const seeThrough = (height: number) => deflateSync(Buffer.alloc(height * (1 + 4 * 20)));
/** The longest text that is looked at in one piece. */
const STEP = 65_536;

const CASES: Record<string, { bytes: Uint8Array; hint?: 'text' | 'eml' }> = {
  'see-through at its end': { bytes: png(20, 20, seeThrough(20), { kind: 6 }) },
  'see-through and cut off': { bytes: png(20, 20, seeThrough(10), { kind: 6 }) },
  // 8 by 8 pixels of three bytes in seven passes, with a byte before each of their 15 rows.
  'in passes': { bytes: png(8, 8, deflateSync(Buffer.alloc(207)), { inPasses: true }) },
  'in passes and cut off': { bytes: png(8, 8, deflateSync(Buffer.alloc(100)), { inPasses: true }) },
  // One byte a pixel, and the byte before each row.
  'of greys': { bytes: png(20, 20, deflateSync(Buffer.alloc(420)), { kind: 0 }) },
  'of greys and cut off': { bytes: png(20, 20, deflateSync(Buffer.alloc(399)), { kind: 0 }) },
  // Two bytes for the nine pixels of a row, and the byte before it.
  'of black and white': { bytes: png(9, 20, deflateSync(Buffer.alloc(60)), { kind: 0, bits: 1 }) },
  'of black and white and cut off': {
    bytes: png(9, 20, deflateSync(Buffer.alloc(57)), { kind: 0, bits: 1 }),
  },
  'one message of a mailbox': { bytes: utf8(ENVELOPE + MAIL) },
  'a mailbox': { bytes: utf8(`${ENVELOPE}${MAIL}\n${ENVELOPE}${MAIL}`) },
  'a mailbox behind a blank line': { bytes: utf8(`\n${ENVELOPE}${MAIL}\n${ENVELOPE}${MAIL}`) },
  'a mailbox behind a mark': { bytes: utf8(`\ufeff${ENVELOPE}${MAIL}\n${ENVELOPE}${MAIL}`) },
  'a mailbox in UTF-16': {
    bytes: new Uint8Array(Buffer.from(`\ufeff${ENVELOPE}${MAIL}\n${ENVELOPE}${MAIL}`, 'utf16le')),
  },
  'a mailbox given as an e-mail': {
    bytes: utf8(`${ENVELOPE}${MAIL}\n${ENVELOPE}${MAIL}`),
    hint: 'eml',
  },
  'a mailbox given as a text': {
    bytes: utf8(`${ENVELOPE}${MAIL}\n${ENVELOPE}${MAIL}`),
    hint: 'text',
  },
  'a text that begins like one': { bytes: utf8('From Monday 10:00 to 12:00\nwe are closed\n') },
  'importance with spaces': {
    bytes: utf8('<p>seen<p style="display:none  !  important; display:block">SECRET'),
  },
  'numbers in a style': { bytes: utf8('<p>seen<p style="opacity:.0">a<p style="opacity:0.0e0">b') },
  'a long text': {
    bytes: utf8(`<p>${'x'.repeat(STEP - 1)}\u{1f600}${'x'.repeat(STEP - 2)} y${' '.repeat(STEP)}z`),
  },
  'a long text with line ends': {
    bytes: utf8(`<pre>${'x'.repeat(STEP - 1)}\r\n${'x'.repeat(STEP - 1)}y`),
  },
  'a long hidden text': { bytes: utf8(`<p>seen<p hidden>${'x'.repeat(STEP - 1)}\u{e0041}y`) },
};

async function readCases(): Promise<void> {
  const runner = watchedRunner();
  const all = await readMany(Object.values(CASES), { runner });
  results = Object.fromEntries(Object.keys(CASES).map((name, i) => [name, all[i] as DocResult]));
  pids.push(...runner.pids);
}

describe('a document of the kind an attack is made of', () => {
  beforeAll(read, SPAWN_TIMEOUT);

  const no = (code: string) => ({ ok: false, code });
  const documentOf = (name: string) => {
    const result = results[name];
    if (!result?.ok) throw new Error(`${name}: ${result?.code}`);
    const { format, lines, notices } = result.document;
    return { format, lines: lines.map(({ text }) => text), notices };
  };
  const hidden = (count: number) => [{ code: 'hidden_text', page: 1, count }];

  it('a PNG is read with see-through rows and in passes, and is corrupt without its pixels', () => {
    expect(documentOf('see-through at its end').format).toBe('image');
    expect(documentOf('in passes').format).toBe('image');
    expect(results['see-through and cut off']).toEqual(no('corrupt'));
    expect(results['in passes and cut off']).toEqual(no('corrupt'));
  });

  it('so is a PNG of greys, whose missing rows would be black', () => {
    expect(documentOf('of greys').format).toBe('image');
    expect(documentOf('of black and white').format).toBe('image');
    expect(results['of greys and cut off']).toEqual(no('corrupt'));
    expect(results['of black and white and cut off']).toEqual(no('corrupt'));
  });

  it('a message with the line of a mailbox above it is an e-mail; a mailbox is no document', () => {
    expect(documentOf('one message of a mailbox')).toEqual({
      format: 'eml',
      lines: ['seen'],
      notices: hidden(6),
    });
    expect(results['a mailbox']).toEqual(no('unknown_format'));
    expect(results['a mailbox behind a blank line']).toEqual(no('unknown_format'));
    expect(results['a mailbox behind a mark']).toEqual(no('unknown_format'));
    expect(results['a mailbox in UTF-16']).toEqual(no('unknown_format'));
    expect(results['a mailbox given as an e-mail']).toEqual(no('unknown_format'));
    expect(documentOf('a mailbox given as a text').format).toBe('text');
    expect(documentOf('a text that begins like one').format).toBe('text');
  });

  it('a style says the same as before', () => {
    expect(documentOf('importance with spaces')).toMatchObject({
      lines: ['seen'],
      notices: hidden(6),
    });
    expect(documentOf('numbers in a style')).toMatchObject({ lines: ['seen'], notices: hidden(2) });
  });

  it('a text longer than one piece comes whole, whatever stands where it is cut', () => {
    const [line, ...others] = documentOf('a long text').lines;
    expect(others).toEqual([]);
    expect(line === `${'x'.repeat(STEP - 1)}\u{1f600}${'x'.repeat(STEP - 2)} y z`).toBe(true);
    const lengths = documentOf('a long text with line ends').lines.map((one) => one.length);
    expect(lengths).toEqual([STEP - 1, STEP]);
    expect(documentOf('a long hidden text')).toMatchObject({
      lines: ['seen'],
      notices: hidden(STEP),
    });
  });
});
