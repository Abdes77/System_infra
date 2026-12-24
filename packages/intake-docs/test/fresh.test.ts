// @vitest-environment node
// One document cannot change how the next is read (design 10.1, "Its own process"): the runner for
// production starts a process for every call of `readDocument` and `drawPage`, and it is gone when the
// call answers. Here a document that leaves state behind is read, then a clean one, whose answer is
// that of the same document read alone. The same pairs in one shared process give other answers: the
// cases go red when a process is shared.
import { createCanvas } from '@napi-rs/canvas';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type DrawPageInput, drawPage } from '../src/pictures/draw.ts';
import type { ChildReader } from '../src/process/host.ts';
import { processRunner } from '../src/process/runner.ts';
import { readDocument } from '../src/read.ts';
import { documentBytes, madeUpDocuments } from '../src/testing/index.ts';
import type { DocResult, DocResume, PageImage, ReaderRunner } from '../src/types.ts';
import type { Plant } from './fresh-tasks.ts';
import { keptRunner } from './kept-runner.ts';
import { type NodeRunner, nodeRunner } from './node-runner.ts';
import { PdfWriter, write } from './pdf-write.ts';
import { isAlive } from './watch.ts';

/** docs/DECISIONS.md, "Tests that start an entry": the machine may be slow to start a process. */
const SPAWN_TIMEOUT = 70_000;
/** The package's own readers behind one that plants. */
const TASKS = new URL('./fresh-tasks.ts', import.meta.url);

// ---------- the documents ----------

const utf8 = (text: string) => new Uint8Array(Buffer.from(text));
const madeUp = new Map(madeUpDocuments().map((document) => [document.id, document]));
function bytesOf(id: string): Uint8Array {
  const document = madeUp.get(id);
  if (!document) throw new Error(`no document ${id}`);
  return documentBytes(document);
}

/** Two pages: letters of `/F`, and some in a gradient of black. */
function clean(): Uint8Array {
  const writer = new PdfWriter();
  const by = '<< /FunctionType 2 /Domain [0 1] /C0 [0 0 0] /C1 [0 0 0] /N 1 >>';
  const shading = `<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [0 0 400 0] /Function ${by} >>`;
  const resources = `/Pattern << /G << /PatternType 2 /Shading ${shading} >> >>`;
  const inGradient = write('Hose 5', 20, 150, '/Pattern cs /G scn');
  return writer
    .page(write('ABC 12,50', 20, 200) + inGradient, { resources })
    .page(write('CAB 7,00', 20, 200))
    .bytes();
}
/** What pdf.js keeps of a document: `/F` is Helvetica here too, but says other letters, and `/J`
 * needs one of the character maps on the disk. */
function withItsOwnLetters(): Uint8Array {
  const writer = new PdfWriter();
  const inside =
    '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiMin-W3 ' +
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> >>';
  const japanese = writer.add(
    '<< /Type /Font /Subtype /Type0 /BaseFont /HeiseiMin-W3 /Encoding /UniJIS-UCS2-H ' +
      `/DescendantFonts [${inside}] >>`,
  );
  const fonts = { F: writer.font({ A: 'X', B: 'Y', C: 'Z' }), J: japanese };
  const map = 'BT /J 12 Tf 20 100 Td <65e5672c> Tj ET\n';
  return writer.page(write('ABC 12,50', 20, 200) + map, { fonts }).bytes();
}

/** Small: what is shown here does not hang on the size. */
function photo(): Uint8Array {
  const canvas = createCanvas(300, 100);
  const context = canvas.getContext('2d');
  context.fillStyle = 'white';
  context.fillRect(0, 0, 300, 100);
  context.fillStyle = 'red';
  context.fillRect(30, 20, 60, 40);
  return new Uint8Array(canvas.encodeSync('jpeg', 90));
}
/** A page the photo covers. */
function scan(): Uint8Array {
  const writer = new PdfWriter();
  const entries =
    '/Type /XObject /Subtype /Image /Width 300 /Height 100 /BitsPerComponent 8 ' +
    '/ColorSpace /DeviceRGB /Filter /DCTDecode';
  const resources = `/XObject << /P ${writer.stream(entries, photo())} >>`;
  return writer.page('q 300 0 0 100 0 0 cm /P Do Q', { box: [0, 0, 300, 100], resources }).bytes();
}

type Answer = DocResult | PageImage;
type Read = (runner: ReaderRunner) => Promise<Answer>;
const reads =
  (bytes: Uint8Array, more: Partial<Parameters<typeof readDocument>[0]> = {}): Read =>
  (runner) =>
    readDocument({ bytes, ...more }, runner);
const draws =
  (bytes: Uint8Array, more: Partial<DrawPageInput> = {}): Read =>
  (runner) =>
    drawPage({ bytes, page: 1, ...more }, runner);

const PDF = clean();
const ONE_PAGE = { limits: { pagesPerCall: 1 } };
/** The first call of `PDF`, read alone. The second goes on where it says. */
let opened: Promise<Answer>;
async function resumed(): Promise<DocResume> {
  const first = await opened;
  if (!('ok' in first) || !first.ok || !first.resume) throw new Error('the PDF has no second call');
  return first.resume;
}

const CLEAN = {
  'a text': reads(bytesOf('text-21'), { hint: 'text' }),
  'an HTML page': reads(bytesOf('clean-09'), { hint: 'html' }),
  'an e-mail': reads(bytesOf('text-16')),
  'a Word file': reads(bytesOf('clean-07')),
  'the first call of a PDF': reads(PDF, ONE_PAGE),
  'the second call of a PDF': async (runner) =>
    reads(PDF, { ...ONE_PAGE, resume: await resumed() })(runner),
  'a photo': reads(photo()),
  'a drawn page': draws(scan()),
  'a drawn photo': draws(photo()),
} satisfies Record<string, Read>;
type Name = keyof typeof CLEAN;
const names = Object.keys(CLEAN) as Name[];

/** What a planted document leaves behind, and clean ones it changes when they are read after it by
 * the same process. */
const DISTURBED: Record<Plant, Name[]> = {
  'Object.prototype': ['a photo', 'the first call of a PDF'],
  'Array.prototype.join': ['an HTML page', 'an e-mail'],
  'the canvas': ['a drawn page', 'a drawn photo'],
  'a value of a module': ['a text', 'the second call of a PDF', 'a Word file'],
};
const plants = Object.keys(DISTURBED) as Plant[];

// ---------- one document, then the next ----------

/** A clean document, and what was read before it. */
interface After {
  name: Name;
  answer: Answer | Error;
  /** The processes that were started before it and for it, by their ids. */
  before: number[];
  own: number[];
  /** Those before it that still ran when it was its turn. */
  left: number[];
}

/** The runner for production, with the id of each process it starts. */
function production(): NodeRunner {
  const runner = processRunner();
  const pids: number[] = [];
  return {
    pids,
    start(input) {
      const child = runner.start(input);
      pids.push((child as ChildReader).pid);
      return child;
    },
  };
}
/** `processRunner` starts the package's own entry only. This is the same runner (host.ts) with an
 * entry that plants before it reads. */
const planting = () => nodeRunner({ entry: TASKS });

/** Reads a clean document after all that `runner` has read. */
async function readAfter(name: Name, runner: NodeRunner): Promise<After> {
  const before = [...runner.pids];
  const left = before.filter(isAlive);
  const answer = await CLEAN[name](runner).catch((error: Error) => error);
  return { name, answer, before, own: runner.pids.slice(before.length), left };
}

/** Reads a document that leaves something behind, and is answered as a text is. */
async function plantIn(plant: Plant, runner: NodeRunner): Promise<void> {
  const result = await readDocument({ bytes: utf8(`PLANT\n${plant}`) }, runner);
  if (!result.ok || result.document.lines[0]?.text !== plant) throw new Error(`no ${plant}`);
}
/** Reads the one that plants, then the clean ones it changes, one after another. */
async function readFresh(plant: Plant): Promise<After[]> {
  const runner = planting();
  await plantIn(plant, runner);
  const all: After[] = [];
  for (const name of DISTURBED[plant]) all.push(await readAfter(name, runner));
  return all;
}
/** The same in a process they share. It is planted before each: one that answered without a document
 * is not kept. */
async function readShared(plant: Plant, runner: NodeRunner): Promise<After[]> {
  const all: After[] = [];
  for (const name of DISTURBED[plant]) {
    await plantIn(plant, runner);
    all.push(await readAfter(name, runner));
  }
  return all;
}
/** Real ones that use what the parsers keep in a process: a Word file (its parser leaves stand-ins of
 * a browser), a PDF with letters and character maps of its own, then the clean PDF, and a page drawn
 * after it. Reading loads pdf.js without what it takes for drawing, and it looks for that only
 * once. */
async function readReal(): Promise<void> {
  const runner = production();
  const first = await readAfter('a Word file', runner);
  // The first of its runner, so it is read alone.
  if (!(first.answer instanceof Error)) alone.set(first.name, first.answer);
  await reads(withItsOwnLetters())(runner);
  real.push(
    await readAfter('the first call of a PDF', runner),
    await readAfter('a drawn page', runner),
  );
}
/** Of these the last, in a process they share. */
async function readRealShared(): Promise<void> {
  await readAfter('the first call of a PDF', kept);
  realShared = await readAfter('a drawn page', kept);
}

const alone = new Map<Name, Answer>();
const aloneRunner = production();
const fresh = new Map<Plant, After[]>();
const shared = new Map<Plant, After[]>();
const real: After[] = [];
let realShared: After;
const kept = keptRunner();
const keptPlanting = plants.map(() => keptRunner({ entry: TASKS }));

/** Processes at one time. */
const LANES = 4;

beforeAll(async () => {
  opened = CLEAN['the first call of a PDF'](aloneRunner);
  const queue: (() => Promise<unknown>)[] = [
    readReal,
    ...plants.map((plant) => async () => fresh.set(plant, await readFresh(plant))),
    ...plants.map((plant, i) => async () => {
      shared.set(plant, await readShared(plant, keptPlanting[i] as NodeRunner));
    }),
    readRealShared,
    ...names.map((name) => async () => {
      if (name === 'the first call of a PDF') alone.set(name, await opened);
      else if (name !== 'a Word file') alone.set(name, await CLEAN[name](aloneRunner));
    }),
  ];
  const lane = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await next();
  };
  await Promise.all(Array.from({ length: LANES }, lane));
}, SPAWN_TIMEOUT);
afterAll(() => Promise.all([kept, ...keptPlanting].map((runner) => runner.close())));

/** Each had a process of its own, all before it were gone, and it answers as when it is read alone. */
function expectFresh(all: After[]): void {
  for (const { name, answer, before, own, left } of all) {
    expect([own.length, left], name).toEqual([1, []]);
    expect(before, name).not.toContain(own[0]);
    expect(answer, name).toEqual(alone.get(name));
  }
}

describe('a clean document', () => {
  it('is read alone: each in a process of its own, which is gone after it', () => {
    // The Word file is the first of `readReal`.
    expect(new Set(aloneRunner.pids).size).toBe(names.length - 1);
    expect(aloneRunner.pids.filter(isAlive)).toEqual([]);
    for (const name of names) {
      const answer = alone.get(name) as Answer;
      if ('jpeg' in answer) expect(answer.jpeg.length, name).toBeGreaterThan(1_000);
      else expect(answer, name).toMatchObject({ ok: true });
    }
    expect(alone.get('the first call of a PDF')).toMatchObject({
      document: { pages: [{ page: 1 }], lines: [{ text: 'ABC 12,50' }, { text: 'Hose 5' }] },
      resume: { page: 2 },
    });
    expect(alone.get('the second call of a PDF')).toMatchObject({
      document: { pages: [{ page: 2 }], lines: [{ page: 2, text: 'CAB 7,00' }] },
      resume: null,
    });
  });

  it.each(plants)('reads the same after one that changed %s', (plant) => {
    const all = fresh.get(plant) as After[];
    expect(all.map(({ name }) => name)).toEqual(DISTURBED[plant]);
    expectFresh(all);
  });

  it('reads the same after real ones that use what the parsers keep', () => {
    expect(real.map(({ name, before }) => [name, before.length])).toEqual([
      ['the first call of a PDF', 2],
      ['a drawn page', 3],
    ]);
    expectFresh(real);
  });
});

describe('the same documents in one process, so that the cases above can fail', () => {
  it('cover every kind of clean document', () => {
    expect(Object.values(DISTURBED).flat().sort()).toEqual([...names].sort());
  });

  it.each(plants)('read otherwise after one that changed %s', (plant) => {
    for (const { name, answer, own } of shared.get(plant) as After[]) {
      expect(own, name).toEqual([]); // none was started for it
      expect(answer, name).not.toEqual(alone.get(name));
    }
  });

  it('draw another picture after a real one was read', () => {
    expect(realShared.own).toEqual([]);
    // Its process still runs, and `isAlive` says so: above it finds one that is left behind.
    expect(kept.pids.map(isAlive)).toEqual([true]);
    // A picture as well, of the same size, in other bytes.
    const { jpeg, ...image } = realShared.answer as PageImage;
    const { jpeg: own, ...expected } = alone.get('a drawn page') as PageImage;
    expect(image).toEqual(expected);
    expect(Buffer.from(jpeg).equals(own)).toBe(false);
  });
});
