// The rules of KIP10 (tools/kpi/industry/KIP10.mjs) with a stand-in reader and stand-in builds: no
// picture is drawn and nothing is built here.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { FoundCode } from '../../../packages/ui/src/components/code-reader/types.ts';
import { buildReport, COMPONENT_MARKER, READER_MARKERS } from '../../bundle/report.mjs';
import { figures, measure, percentOf, readPictures } from '../industry/KIP10.mjs';
import { type buildClient, measureBytes, startBytesOf } from '../industry/kip10/bytes.mjs';
import { checkPictures, countReadings, standingStill } from '../industry/kip10/count.ts';
import { judge } from '../industry.mjs';
import { repoRoot } from '../lib.mjs';

const log = () => {};
const QR: FoundCode = { format: 'qr', text: 'SN-1' };
const EAN: FoundCode = { format: 'ean_8', text: '20123451' };
const FALSE_EAN: FoundCode = { format: 'ean_8', text: '68902902' };

describe('the counting', () => {
  /** One picture with a code and what the reader answers; `camera` is its first frame. */
  const countOne = (picture: FoundCode, file: FoundCode[], camera: FoundCode[] = []) =>
    countReadings(
      [{ id: 'one', ...picture }],
      [],
      {
        code:
          () =>
          ({ kind }) =>
            kind === 'picture' ? file : camera,
        empty: () => () => [],
      },
      23,
    );

  it.each<[string, FoundCode[], number, number]>([
    ['the right code', [QR], 1, 0],
    ['nothing', [], 0, 0],
    ['a wrong text', [{ ...QR, text: 'SN-7' }], 0, 1],
    ['a wrong format', [{ ...QR, format: 'data_matrix' }], 0, 1],
    ['the right code and a wrong one behind it', [QR, FALSE_EAN], 1, 1],
    ['a wrong code and the right one behind it', [FALSE_EAN, QR], 0, 1],
    // What `readPicture` passes over is not read, and still a code that is not the picture's.
    ['an unusable code and the right one behind it', [{ ...QR, text: '\0' }, QR], 1, 1],
    ['an unusable code alone', [{ ...QR, text: '\0' }], 0, 1],
  ])('%s', (_name, found, read, wrong) => {
    const counts = countOne(QR, found);
    expect(counts).toMatchObject({ codes: 1, read, wrong, camera: 0, byFormat: { qr: [read, 1] } });
    expect(counts.notRead).toEqual(read === 1 ? [] : ['one']);
    expect(counts.faults).toHaveLength(wrong);
  });

  it('a camera frame is counted apart, and changes neither figure', () => {
    expect(countOne(QR, [], [QR])).toMatchObject({ read: 0, wrong: 0, camera: 1 });
    const other = countOne(QR, [QR], [FALSE_EAN]);
    expect(other).toMatchObject({ read: 1, wrong: 0, camera: 0 });
    expect(other.faults).toEqual(['one read wrongly in a camera frame: ean_8 "68902902"']);
  });

  it('a format the reader does not read stays in the count as not read', () => {
    const codes = [QR, EAN].map((code, i) => ({ id: `${i}`, ...code }));
    const show = { code: (one: FoundCode) => () => (one.format === 'qr' ? [one] : []) };
    const counts = countReadings(codes, [], { ...show, empty: () => () => [] }, 23);
    expect(counts).toMatchObject({ codes: 2, read: 1, wrong: 0, notRead: ['1'] });
    expect(counts.byFormat).toEqual({ qr: [1, 1], ean_8: [0, 1] });
  });

  it('anything read from a picture without a code is wrong; standing still it is counted apart', () => {
    const show = (file: FoundCode[], camera: FoundCode[]) => ({
      code: () => () => [],
      empty:
        () =>
        ({ kind }: { kind: string }) =>
          kind === 'picture' ? file : camera,
    });
    const empty = [{ id: 'text' }, { id: 'grid' }];
    const file = countReadings([], empty, show([QR, FALSE_EAN], []), 23);
    expect(file).toMatchObject({ codes: 0, empty: 2, read: 0, wrong: 4, still: 0 });
    const still = countReadings([], empty, show([], [FALSE_EAN]), 23);
    expect(still).toMatchObject({ wrong: 0, still: 2 });
    expect(still.faults[0]).toBe('text standing still: ean_8 "68902902"');
  });

  it('a picture that stands still is looked at once more where a bar code was seen', () => {
    // Read by one attempt alone: only the frame the worker looks at again confirms it.
    for (const at of [0, 5, 23]) {
      const seen: number[] = [];
      const counted = standingStill((options) => {
        if (options.kind !== 'camera') throw new Error('Not a file');
        seen.push(options.attempt);
        return options.attempt === at ? [FALSE_EAN] : [];
      }, 23);
      expect(counted, `attempt ${at}`).toContainEqual(FALSE_EAN);
      expect(new Set(seen).size).toBe(24);
      expect(Math.max(...seen)).toBe(23);
    }
  });

  it('takes no other pictures than the 60 and the 40 of the target', () => {
    const planned = { qr: 10, data_matrix: 10, code_128: 10, code_39: 8, ean_13: 8, ean_8: 6 };
    const codes = Object.entries({ ...planned, pdf417: 8 }).flatMap(([format, count]) =>
      Array.from({ length: count }, () => ({ id: '', text: '1', format: format as 'qr' })),
    );
    const empty = Array.from({ length: 40 }, () => ({ id: '' }));
    expect(() => checkPictures(codes, empty)).not.toThrow();
    expect(() => checkPictures(codes.slice(1), empty)).toThrow('9 pictures of qr, not 10');
    expect(() => checkPictures(codes, empty.slice(1))).toThrow('39 pictures without a code');
  });
});

const COUNTS = { codes: 60, read: 60, wrong: 0, camera: 41, empty: 40, still: 0 };
const BYTES = { startBytes: 0, stylesheet: 0, texts: 512, inStart: [] as string[] };
const measured = (counts = {}, bytes = {}, quick = false) =>
  measure(
    { root: repoRoot, quick, log },
    {
      readPictures: async () => ({ ...COUNTS, ...counts }),
      measureBytes: async () => ({ ...BYTES, ...bytes }),
    },
  );

describe('the reading', () => {
  it.each([
    [60, 100, true],
    [57, 95, true],
    [56, 93.3, false],
    [0, 0, false],
  ])('%i of 60 are %f %%', async (read, percent, isMet) => {
    expect(percentOf(read, 60)).toBe(percent);
    const answer = await measured({ read });
    expect(answer.values).toEqual({ read: percent, wrong: 0, startBytes: 0 });
    const verdict = judge(figures, answer);
    expect(verdict).toMatchObject({ value: percent, pass: isMet, isUnreadable: false });
    const start = isMet
      ? 'target met;'
      : `target missed: pictures read ${percent} % (at least 95 %);`;
    expect(verdict.note.startsWith(start)).toBe(true);
  });

  it.each([
    [{ wrong: 1 }, {}, 'read wrongly 1 (at most 0)'],
    [{}, { startBytes: 123 }, 'bytes added to the start 123 (exactly 0)'],
    [{}, { startBytes: -4 }, 'bytes added to the start -4 (exactly 0)'],
  ])('a miss: %j %j', async (counts, bytes, why) => {
    const verdict = judge(figures, await measured(counts, bytes));
    expect(verdict.pass).toBe(false);
    expect(verdict.note).toContain(`target missed: ${why};`);
  });

  it('has its three figures as values, and all without a target in the detail, named so', async () => {
    const { values, detail } = await measured({ read: 58, still: 2 }, { stylesheet: 7 });
    expect(Object.keys(values)).toEqual(['read', 'wrong', 'startBytes']);
    expect(detail).toBe(
      '58 of 60; without a target: one camera frame reads 41 of 60, the 40 pictures standing still give 2 codes, stylesheet 7 bytes, texts 512 bytes gzip',
    );
  });

  it('a quick run builds nothing and gives no number of bytes', async () => {
    const noBuild = () => Promise.reject(new Error('built'));
    const use = { readPictures: async () => COUNTS, measureBytes: noBuild };
    const answer = await measure({ root: repoRoot, quick: true, log }, use);
    expect(judge(figures, answer).note).toContain('bytes added to the start not given');
  });
});

describe('what cannot be measured throws', () => {
  const folder = mkdtempSync(join(tmpdir(), 'kip10-'));
  afterAll(() => rmSync(folder, { recursive: true }));
  /** `measure` with a stand-in for the reader's process. */
  function withReader(code: string, ms?: number) {
    const script = join(folder, 'reader.mjs');
    writeFileSync(script, code);
    const read = () => readPictures({ root: repoRoot, script, ms });
    return measure({ root: repoRoot, quick: true, log }, { readPictures: read, measureBytes });
  }

  it('a reader that ends badly, prints something else or never ends', async () => {
    await expect(withReader('throw new TypeError("no picture")')).rejects.toThrow(
      "the reader's process ended with 1. TypeError: no picture",
    );
    await expect(withReader('console.log("done")')).rejects.toThrow('did not print its counts');
    const { still: _, ...rest } = COUNTS;
    await expect(withReader(`console.log('${JSON.stringify(rest)}')`)).rejects.toThrow(
      'gave no number for still',
    );
    await expect(withReader('setInterval(() => {}, 1000)', 50)).rejects.toThrow('SIGTERM');
  });

  const START = 'assets/index.js';
  const LAZY = 'assets/builder.js';
  const WORKER = 'assets/worker-1.js';
  const PROBE = 'globalThis.__kip10=()=>import("./b.js")';
  const manifest = {
    'index.html': { file: START, isEntry: true, dynamicImports: ['b'] },
    b: { file: LAZY, isDynamicEntry: true },
  };
  type Files = Record<string, string>;
  const PLAIN: Files = { [START]: 'start', [LAZY]: 'lazy' };
  const OTHER: Files = {
    [START]: 'start',
    [LAZY]: PROBE,
    'assets/code.js': `t("${COMPONENT_MARKER}")`,
    [WORKER]: READER_MARKERS.join(),
  };
  const buildOf = (files: Files) => {
    const read = (file: string) => Buffer.from(files[file] ?? '');
    const scripts = Object.keys(files).map((file) => ({ file, bytes: read(file) }));
    return { report: buildReport(manifest, read), scripts };
  };
  /** What a client adds whose two builds have these files. */
  const bytesOf = (plain: Files, other: Files) => startBytesOf(buildOf(plain), buildOf(other));

  it.each<[string, Files, Files, string]>([
    ['no import', PLAIN, { ...OTHER, [LAZY]: 'lazy' }, 'the import __kip10 is in no file'],
    ['no component', PLAIN, { ...OTHER, 'assets/code.js': '' }, 'the component is in no file'],
    ['no package', PLAIN, { ...OTHER, [WORKER]: '' }, 'the package is in no file'],
    [
      'the package twice',
      PLAIN,
      { ...OTHER, 'assets/more.js': READER_MARKERS.join() },
      'the package is in assets/worker-1.js and assets/more.js',
    ],
    [
      'the package outside a worker',
      PLAIN,
      { ...OTHER, [WORKER]: '', 'assets/more.js': READER_MARKERS.join() },
      'the package is in assets/more.js, no worker',
    ],
    ['the import in the start', PLAIN, { ...OTHER, [LAZY]: '', [START]: PROBE }, 'is not lazy'],
    ['the import in the first build', { ...PLAIN, [LAZY]: PROBE }, OTHER, 'the first build proves'],
  ])('builds that prove nothing: %s', (_name, plain, other, why) => {
    expect(() => bytesOf(plain, other)).toThrow(why);
  });

  it('a build that fails, and a second one without its proof', async () => {
    const withBuild = (build: typeof buildClient) =>
      measure(
        { root: repoRoot, quick: false, log },
        {
          readPictures: async () => COUNTS,
          measureBytes: () => measureBytes({ root: repoRoot, log }, build),
        },
      );
    await expect(withBuild(() => Promise.reject(new Error('no build')))).rejects.toThrow(
      'no build',
    );
    await expect(withBuild(async () => buildOf(PLAIN))).rejects.toThrow(
      'the second build proves nothing',
    );
  });

  it('good builds give the difference of the start, and never 0 with the reader in it', () => {
    expect(bytesOf(PLAIN, OTHER)).toMatchObject({ startBytes: 0, inStart: [] });
    const more = { ...OTHER, [START]: 'start and more' };
    expect(bytesOf(PLAIN, more)).toMatchObject({ startBytes: 9, inStart: [] });
    // A screen of the start has it: both builds do, and their difference is 0.
    const held = `t("${COMPONENT_MARKER}")`;
    const inBoth = bytesOf(
      { ...PLAIN, [START]: held },
      { ...OTHER, [START]: held, 'assets/code.js': '' },
    );
    expect(inBoth).toMatchObject({ startBytes: held.length, inStart: [START] });
  });
});
