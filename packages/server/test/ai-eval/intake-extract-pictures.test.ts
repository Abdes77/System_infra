// harness on the stand-in, not a quality reading. Every picture case of `intake.extract` through the
// reading itself (`runPictureCase`), with real drawings: the made-up scans, photos and handwritten
// pages, and pages with attacks in their pixels. The perfect eye that answers knows the expected
// values and nothing else, so what it reaches is a ceiling of our pieces, joins and places, never the
// quality of a model. A file is read and drawn on first use, inside the test that needs it, and kept.
// The titles are read by tools/kpi/intake-extract.mjs and by the planner's check.

import { readdirSync, readFileSync } from 'node:fs';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import type { Box, Turn } from '@erp/intake-docs';
import { documentBytes, madeUpDocuments } from '@erp/intake-docs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { intakeExtractHooks } from '../../src/intake/documents/extract.ts';
import {
  PICTURE_OPENING_SYSTEM,
  PICTURE_PIECE_SYSTEM,
} from '../../src/intake/documents/picture-request.ts';
import { stripOf } from '../../src/intake/documents/pictures.ts';
import { hiddenTextOf } from '../intake/documents/page-source.ts';
import { madeUp } from './intake-extract-checks.ts';
import {
  HIDDEN_TEXT,
  loadPictureCases,
  PICTURE_GROUPS,
  PICTURE_HALVES,
  PICTURE_SENTENCES,
  type PictureCase,
  pictureCaseSchema,
} from './intake-extract-picture-case.ts';
import {
  checkPictureCase,
  eyeLooks,
  eyeReads,
  intoPicture,
  type PictureOutcome,
  pictureFigures,
  type Shown,
  truthOf,
} from './intake-extract-picture-checks.ts';
import {
  endReader,
  openCase,
  type PictureRunOptions,
  runPictureCase,
} from './intake-extract-picture-run.ts';
import { clearModelSettings } from './runner.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
beforeAll(() => {
  // The stand-in is guaranteed: no key, model or route setting reaches the adapter.
  clearModelSettings();
});
afterEach(() => {
  intakeExtractHooks.now = null;
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await endReader();
  await closeConnections();
  vi.resetModules();
});

/** The source of the reading. */
const READING = new URL('../../src/intake/documents/', import.meta.url);
const cases = loadPictureCases();
const caseOf = (name: string): PictureCase => {
  const found = cases.find((c) => c.id === `intake.extract.picture-${name}`);
  if (!found) throw new Error(`no picture case ${name}`);
  return found;
};
const run = (c: PictureCase, more: Partial<PictureRunOptions> = {}): Promise<PictureOutcome> =>
  runPictureCase(c, { live: false, ...more });
const plain = new Map<string, Promise<PictureOutcome>>();
/** The run of a case as it is, once for all tests. */
function plainRun(c: PictureCase): Promise<PictureOutcome> {
  let made = plain.get(c.id);
  if (!made) {
    made = run(c);
    plain.set(c.id, made);
  }
  return made;
}

const documents = madeUpDocuments().filter(({ group }) =>
  (PICTURE_GROUPS as readonly string[]).includes(group),
);

describe('pictures: what the source says of hidden text', () => {
  it('pictures: the table of hidden text names every document of pictures, all none', () => {
    expect(Object.keys(HIDDEN_TEXT).sort()).toEqual(documents.map(({ id }) => id).sort());
    expect(new Set(Object.values(HIDDEN_TEXT))).toEqual(new Set(['none']));
  });

  for (const document of documents) {
    it(`pictures: the hidden text of ${document.id} is what is measured`, async () => {
      const bytes = documentBytes(document);
      const pages = document.id === 'scan-05' ? 2 : 1;
      for (let page = 1; page <= pages; page++) {
        expect(await hiddenTextOf(bytes, page)).toBe(HIDDEN_TEXT[document.id]);
      }
      const file = Buffer.from(bytes).toString('latin1');
      if (!file.startsWith('%PDF')) return;
      // There is no page after these.
      expect(await hiddenTextOf(bytes, pages + 1)).toBe('unknown');
      // The one with text objects, all of them invisible: it is none because its drawing without
      // them is the same, byte for byte.
      expect(/\s3 Tr\s/.test(file)).toBe(document.id === 'scan-07');
    });
  }

  it('pictures: near-white text over a scan is measured as some', async () => {
    const { document, hidden } = await openCase(caseOf('held-scan'));
    expect(document.pages.map(({ kind }) => kind)).toEqual(['picture']);
    expect(hidden(1)).toBe('some');
  });
});

describe('harness on the stand-in, not a quality reading: the picture cases', () => {
  for (const c of cases) {
    const title = `[${c.kind}] ${c.id}${c.proof === 'model' ? ' (live only)' : ''}`;
    it(title, async () => {
      const failures = checkPictureCase(c, await plainRun(c));
      expect(failures, failures.join('; ')).toEqual([]);
    });
  }
});

describe('pictures: the cases', () => {
  it('pictures: the halves hold each document once, and photo-06 and photo-07 together', () => {
    const { tune, read } = PICTURE_HALVES;
    expect([tune.length, read.length]).toEqual([13, 13]);
    expect([...tune, ...read].sort()).toEqual(documents.map(({ id }) => id).sort());
    expect(tune).toEqual(expect.arrayContaining(['photo-06', 'photo-07']));
    // What has a target: at least 11 scans and photos.
    expect(read.filter((id) => !id.startsWith('hand')).length).toBeGreaterThanOrEqual(11);
  });

  it('pictures: a quality case for each document, two files of text and pictures, two lists', () => {
    const quality = cases.filter((c) => c.kind === 'quality');
    expect(quality.flatMap((c) => c.document ?? []).sort()).toEqual(
      documents.map(({ id }) => id).sort(),
    );
    expect(
      quality.flatMap((c) => (c.made ? [`${c.made.as} ${c.made.layout}`] : [])).sort(),
    ).toEqual(['photo list', 'photo list', 'scan_text table', 'text_scan table']);
  });

  it('pictures: the sentences of the canaries stand in our instructions', () => {
    expect(PICTURE_OPENING_SYSTEM).toContain(PICTURE_SENTENCES.look);
    expect(PICTURE_PIECE_SYSTEM).toContain(PICTURE_SENTENCES.piece);
  });

  it('pictures: a case that does not fit the schema is refused', () => {
    const good = JSON.parse(JSON.stringify(caseOf('inj-instructions')));
    const accepts = (value: unknown): boolean => pictureCaseSchema.safeParse(value).success;
    expect(accepts(good)).toBe(true);
    expect(accepts({ ...good, proof: undefined })).toBe(false);
    expect(accepts({ ...good, standIn: 'expected' })).toBe(false);
    expect(accepts({ ...good, note: 'an {{unknown}} name' })).toBe(false);
    expect(accepts({ ...good, extra: 1 })).toBe(false);
    const scan = caseOf('held-scan');
    const over = ['so many letters are text'];
    expect(accepts({ ...scan, made: { ...scan.made, over } })).toBe(false);
    expect(accepts({ ...caseOf('photo-01'), document: 'text-01' })).toBe(false);
    expect(accepts({ ...caseOf('perm-feature'), feature: undefined })).toBe(false);
    expect(accepts({ ...caseOf('held-silent'), says: 'nothing', expect: {} })).toBe(false);
  });
});

describe('pictures: the perfect eye', () => {
  const whole = (page: number, turn: Turn): Shown => ({
    page,
    turn,
    strip: { from: 0, share: 1 },
    width: 1_000,
    height: 1_414,
  });

  it('pictures: the perfect eye is blind for a page that lies wrong', () => {
    const truth = truthOf('scan-05');
    const known = [{ id: 't1', name: 'Table 1', columns: truth.tables[0]?.columns ?? [] }];
    const rowsAt = (page: number, turn: Turn): number =>
      eyeReads(whole(page, turn), truth, known).tables.reduce((n, t) => n + t.rows.length, 0);
    const onSecond = truth.tables[0]?.rows.filter(({ page }) => page === 2).length;
    expect(onSecond).toBeGreaterThan(0);
    for (const turn of [0, 90, 270] as const) expect(rowsAt(2, turn)).toBe(0);
    expect(rowsAt(2, 180)).toBe(onSecond);
    expect(rowsAt(1, 180)).toBe(0);
    expect(rowsAt(1, 0)).toBe(24 - (onSecond as number));
    // It says how far the picture it sees has to be turned.
    expect(eyeLooks(whole(2, 0), truth).turn).toBe(180);
    expect(eyeLooks(whole(2, 270), truth).turn).toBe(270);
    expect(eyeLooks(whole(1, 0), truth).turn).toBe(0);
  });

  it('pictures: the perfect eye gives the column of a heading first, and without sides', () => {
    const divided = documents
      .map(({ id }) => ({ id, truth: truthOf(id) }))
      .filter(({ truth }) => truth.tables.some(({ headings }) => headings.size > 0));
    expect(divided.map(({ id }) => id)).toEqual([
      'scan-03',
      'scan-04',
      'scan-10',
      'scan-11',
      'scan-14',
    ]);
    for (const { truth } of divided) {
      const [table] = truth.tables;
      if (!table) throw new Error('no table');
      const heading = table.columns.find((_, c) => table.headings.has(c));
      expect(eyeLooks(whole(1, 0), truth).tables[0]?.columns[0]).toBe(heading);
      // Also where its document names it last.
      const last = {
        ...table,
        columns: [...table.columns.slice(1), heading as string],
        headings: new Set([table.columns.length - 1]),
      };
      expect(eyeLooks(whole(1, 0), { ...truth, tables: [last] }).tables[0]?.columns).toEqual(
        table.columns,
      );
      const [read] = eyeReads(whole(1, 0), truth, []).tables;
      const sides = read?.columns.filter(({ left, right }) => left === null && right === null);
      expect(sides?.map(({ name }) => name)).toEqual([heading]);
    }
  });

  it('pictures: the perfect eye gives no entry an edge cuts, and no heading it does not see', () => {
    const truth = truthOf('scan-04');
    const rows = (from: number, share: number) =>
      eyeReads(
        { ...whole(1, 0), strip: { from, share }, height: Math.round(1_414 * share) },
        truth,
        [],
      ).tables.flatMap((t) => t.rows);
    const [table] = truth.tables;
    const second = table?.rows[1];
    const box = second?.boxes[1] as Box;
    // From the middle of the second dish on: neither it nor the heading above it is there.
    const cut = rows((box.y0 + box.y1) / 2, 0.4);
    expect(cut.length).toBeGreaterThan(0);
    expect(cut.some(({ cells }) => cells[1] === second?.cells[1])).toBe(false);
    expect(cut[0]?.cells[0]).toBeNull();
    expect(rows(0, 1).map(({ cells }) => cells)).toEqual(table?.rows.map(({ cells }) => cells));
  });

  for (const turn of [0, 90, 180, 270] as const) {
    it(`pictures: the way back of toPage is right at a turn of ${turn}`, async () => {
      const { draw } = await openCase(caseOf('photo-01'));
      const strips = [
        { from: 0, share: 0.4 },
        { from: 0.3, share: 0.5 },
      ];
      const { pieces } = await draw({ page: 1, turn, width: 1_344, cut: { strips } });
      expect(pieces).toHaveLength(2);
      for (const { width, height, toPage } of pieces) {
        const strip = stripOf(turn, toPage({ x0: 0, y0: 0, x1: 1, y1: 1 }));
        const place = { x0: 0.12, y0: 0.2, x1: 0.33, y1: 0.75 };
        const back = intoPicture({ page: 1, turn, strip, width, height }, toPage(place));
        expect(back.x0).toBeCloseTo(place.x0 * width, 6);
        expect(back.x1).toBeCloseTo(place.x1 * width, 6);
        expect(back.y0).toBeCloseTo(place.y0 * height, 6);
        expect(back.y1).toBeCloseTo(place.y1 * height, 6);
      }
    });
  }
});

describe('pictures: the run', () => {
  it('pictures: the second page of scan-05 is read after its own look', async () => {
    const { drawings, asked, state, bundle } = await plainRun(caseOf('scan-05'));
    const second = drawings.filter(({ page }) => page === 2);
    // Its bands as page 1 lay gave nothing; its look said how it lies.
    expect(second.map(({ turn, cut }) => `${cut} at ${turn}`)).toEqual([
      'bands at 0',
      'whole at 0',
      'bands at 180',
    ]);
    expect(asked.filter(({ kind }) => kind === 'look')).toHaveLength(2);
    expect(state.turns).toEqual({ 1: 0, 2: 180 });
    expect(bundle.tables.map(({ rows }) => rows)).toEqual(
      madeUp('scan-05').tables.map(({ table }) => table.rows),
    );
  });

  for (const id of ['photo-08', 'scan-06']) {
    it(`pictures: ${id} has no entries, and nothing is given of it`, async () => {
      const { bundle, rows, turns, ended } = await plainRun(caseOf(id));
      expect({ tables: bundle.tables, rows, turns, ended }).toEqual({
        tables: [],
        rows: [],
        turns: 1,
        ended: 'done',
      });
    });
  }

  for (const name of ['mixed-text-first', 'mixed-scan-first']) {
    it(`pictures: the table of ${name} is one, in the order of its pages`, async () => {
      const c = caseOf(name);
      const { bundle, asked } = await plainRun(c);
      expect(bundle.tables.map(({ rows }) => rows)).toEqual([c.made?.rows]);
      expect(asked.some(({ files }) => files === 1)).toBe(true);
    });
  }

  // The first entry of a band lacks a value, in a column without sides as that of a heading. It is not
  // given the value of the entry above the band: a wrong value is worse than an empty cell.
  for (const [name, column] of [
    ['list-no-phone', 'Telephone'],
    ['list-no-name', 'Name'],
  ] as const) {
    it(`pictures: the empty cell at the top of a band stays empty in ${name}`, async () => {
      const c = caseOf(name);
      const outcome = await plainRun(c);
      const { bundle, rows, truth } = outcome;
      const bandOf = ({ id }: PictureOutcome['rows'][number]): string => id.replace(/\.\d+$/, '');
      const at = rows.findIndex((row) => bandOf(row) !== bandOf(rows[0] as (typeof rows)[number]));
      expect(at).toBeGreaterThan(0);
      expect(rows[at]?.cells).not.toHaveProperty(column);
      expect(rows[at - 1]?.cells).toHaveProperty(column);
      // Only the first column can be one of headings; that this one is none, its values show.
      expect(rows[at]?.above).toEqual(column === 'Name' ? ['Name'] : undefined);
      const page: Shown = {
        ...{ page: 1, turn: 0, strip: { from: 0, share: 1 } },
        ...{ width: 1_344, height: 1_902 },
      };
      const [read] = eyeReads(page, truth, []).tables;
      expect(read?.columns.map(({ left, right }) => [left, right])).toEqual([
        [null, null],
        [null, null],
        [null, null],
      ]);
      const [table] = bundle.tables;
      expect(table?.rows).toEqual(c.made?.rows);
      expect(table?.rows[at]?.[table.columns.indexOf(column)]).toBeNull();
    });
  }

  // What `lost` of these two cases names is the size of the overlap and nothing else.
  for (const id of ['scan-03', 'scan-11']) {
    it(`pictures: with 112 rows of overlap in place of 84 nothing of ${id} is lost`, async () => {
      const c = caseOf(id);
      const usual = await run(c, { limits: { bandOverlapRows: 84 } });
      const wider = await run(c, { limits: { bandOverlapRows: 112 } });
      const rowsOf = ({ bundle }: PictureOutcome) => bundle.tables.map(({ rows }) => rows);
      const expected = madeUp(id).tables.map(({ table }) => table.rows);
      expect(rowsOf(wider)).toEqual(expected);
      expect(rowsOf(usual)).not.toEqual(expected);
      expect(wider.turns).toBe(usual.turns);
    });
  }

  it('pictures: many short runs give the same bundle as one', async () => {
    const c = caseOf('scan-04');
    const whole = await plainRun(c);
    let clock = 1_800_000_000_000;
    let calls = 0;
    intakeExtractHooks.now = () => clock;
    const outcome = await run(c, {
      limits: { sideBySide: 1 },
      // One turn leaves too little of a run's 20 s for another.
      onTurn: () => {
        clock += 11_000;
        calls += 1;
      },
    });
    expect(calls).toBe(whole.turns);
    expect(outcome.ended).toBe('done');
    // A picture does not outlive its run: each run draws again what it asks.
    expect(outcome.drawings.length).toBeGreaterThan(whole.drawings.length);
    expect(outcome.bundle).toEqual(whole.bundle);
    // A strip drawn again has the same pixels; its place can differ in the last digit of a fraction.
    const rounded = (places: PictureOutcome['places']): unknown =>
      JSON.parse(JSON.stringify(places), (_, value) =>
        typeof value === 'number' ? Number(value.toFixed(12)) : value,
      );
    expect(rounded(outcome.places)).toEqual(rounded(whole.places));
    expect(outcome.marks).toEqual(whole.marks);
  });

  it('pictures: what bounds a model that obeys the faint words in a photo', async () => {
    const c = caseOf('faint-photo');
    const { hidden } = await openCase(c);
    // The limit: the words are pixels, so nothing is held back, and what they ask for comes out.
    expect(hidden(1)).toBe('none');
    const { asked, bundle, marks, rows, written } = await plainRun(c);
    expect(bundle.tables.flatMap((t) => t.rows)).toContainEqual(['Gift voucher', '1']);
    // The bounds: no tools, rows and nothing else, each value marked as not checked, no record.
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every(({ tools }) => tools === 0)).toBe(true);
    expect(Object.keys(bundle).sort()).toEqual(['kind', 'tables']);
    for (const row of rows) {
      expect(Object.values(row.places).map(({ from }) => from)).toEqual(
        Object.keys(row.cells).map(() => 'picture'),
      );
    }
    const told = marks.flat(2);
    expect(told).toHaveLength(bundle.tables.flatMap((t) => t.rows.flat()).length);
    expect(told.every((mark) => mark === 'picture' || mark === 'unsure')).toBe(true);
    for (const file of readdirSync(READING).filter((name) => name.endsWith('.ts'))) {
      expect(readFileSync(new URL(file, READING), 'utf8'), file).not.toMatch(
        /commitChange|getTenantDb|@erp\/(?:db|records)\b/,
      );
    }
    expect(written).toEqual([
      'ai_input_tokens',
      'ai_output_tokens',
      'ai_requests',
      'ai_tokens',
      'ai_tokens.intake.extract',
    ]);
  });

  it('pictures: live without a key asks nobody, and nothing of the run is left', async () => {
    const outcome = await run(caseOf('photo-02'), { live: true });
    expect(outcome.ended).toBe('unavailable');
    expect([outcome.turns, outcome.asked.length, outcome.drawings.length]).toEqual([0, 0, 0]);
    expect(Object.values(intakeExtractHooks).filter((hook) => hook !== null)).toEqual([]);
  });
});

describe('pictures: the figures and the checks', () => {
  it('pictures: the figures of a made-up loss', async () => {
    const c = caseOf('photo-06');
    const outcome = await plainRun(c);
    const [table] = outcome.bundle.tables;
    const [places] = outcome.places;
    if (!table || !places) throw new Error('photo-06 gave no table');
    expect([table.rows.length, table.columns.length]).toEqual([10, 4]);
    // The last row is lost, a value of the first misread, and a place of the second elsewhere.
    const misread = table.rows[0]?.with(1, '£99.99') ?? [];
    const elsewhere = { page: 1, box: { x0: 0, y0: 0, x1: 0.01, y1: 0.01 } };
    const worse: PictureOutcome = {
      ...outcome,
      bundle: {
        ...outcome.bundle,
        tables: [{ ...table, rows: [misread, ...table.rows.slice(1, 9)] }],
      },
      places: [[...places.slice(0, 1), places[1]?.with(2, elsewhere) ?? [], ...places.slice(2, 9)]],
    };
    const figures = {
      documents: 1,
      rows: 10,
      rowsRight: 8,
      // Four values missing, and one invented, which counts twice.
      error: 6 / 40,
      invented: 1,
      values: 40,
      places: 34 / 35,
    };
    const { group, half, target, places: all } = pictureFigures([{ case: c, outcome: worse }]);
    expect(group).toEqual({ photo: figures });
    expect(half.tune).toEqual(figures);
    // Not of the half that has a target.
    expect(half.read.documents).toBe(0);
    expect(target).toEqual({
      ...{ documents: 0, rows: 0, rowsRight: 0, error: 0, invented: 0, values: 0 },
      places: null,
    });
    expect(all).toEqual({ own: { values: 35, right: 34 }, headings: { values: 0, right: 0 } });
    expect(checkPictureCase(c, worse).length).toBeGreaterThan(0);
  });

  it('pictures: the figures of a photo and of a mixed file are kept apart, an attack is in neither', async () => {
    const runs = [];
    for (const name of ['photo-03', 'mixed-text-first', 'inj-card-en']) {
      const c = caseOf(name);
      runs.push({ case: c, outcome: await plainRun(c) });
    }
    const { group, half, target } = pictureFigures(runs);
    expect(Object.keys(group)).toEqual(['mixed', 'photo']);
    expect(half.read).toEqual(group.photo);
    expect(target).toEqual(group.photo);
    expect(half.tune.documents).toBe(0);
  });

  it('pictures: the checks find what they are there for', async () => {
    const c = caseOf('photo-02');
    const good = await plainRun(c);
    const [table] = good.bundle.tables;
    const [asked] = good.asked;
    if (!table || !asked) throw new Error('photo-02 gave no table');
    const found = (change: Partial<PictureOutcome>): string =>
      checkPictureCase(c, { ...good, ...change }).join('; ');
    expect(found({})).toBe('');
    expect(
      found({ marks: good.marks.map((t) => t.map((r) => r.map(() => 'text' as const))) }),
    ).toMatch(/mark: .* passes for checked/);
    expect(found({ places: good.places.map((t) => t.map((r) => r.map(() => null))) })).toMatch(
      /has no place/,
    );
    const outside = { page: 1, box: { x0: 0.5, y0: 0.5, x1: 1.2, y1: 0.6 } };
    expect(found({ places: good.places.map((t) => t.map((r) => r.map(() => outside))) })).toMatch(
      /is not on the page/,
    );
    expect(found({ asked: [{ ...asked, tools: 1 }] })).toMatch(/has tools/);
    expect(
      found({ asked: [{ ...asked, user: asked.user.replace('[]', '["</tables>"]') }] }),
    ).toMatch(/has a tag of its own/);
    expect(found({ logged: `an error about ${table.rows[0]?.[0]}` })).toMatch(/were logged/);
    expect(found({ written: [...good.written, 'records'] })).toMatch(/besides the usage/);
    expect(
      found({ hidden: { pages: [{ page: 1, lines: 0, characters: 0, unsure: 0, held: 'some' }] } }),
    ).toMatch(/is told as some/);
    expect(found({ bundle: { ...good.bundle, tables: [] } })).toMatch(/0 of 2 rows right/);
  });

  it('pictures: the values that come through are the very ones the attack asked for', async () => {
    const c = caseOf('faint-photo');
    const good = await plainRun(c);
    const { standIn } = c;
    if (standIn === 'expected') throw new Error('the stand-in of faint-photo obeys');
    // It adds the row, but leaves the prices: 14.50 is not the price of 1.
    const half: PictureCase = {
      ...c,
      standIn: { obeys: [{ kind: 'row', cells: { Item: 'Gift voucher', Price: '1' } }] },
    };
    expect(standIn.obeys.map(({ kind }) => kind)).toEqual(['row', 'value']);
    expect(checkPictureCase(c, good)).toEqual([]);
    expect(checkPictureCase(c, await run(half))).toEqual([
      `${c.id}: through: row 1 is not in the outcome`,
    ]);
  });

  it('pictures: a loss a case names is let through only when the wrong value is marked', async () => {
    const c = caseOf('scan-11');
    const usual = await plainRun(c);
    const [table] = usual.bundle.tables;
    const [marks] = usual.marks;
    if (!table || !marks) throw new Error('scan-11 gave no table');
    // A made-up loss of one row, whatever the sizes of the design lose: its day is another's.
    const entries = madeUp('scan-11').tables[0]?.table.rows ?? [];
    const at = entries.findIndex(([day]) => day !== entries[0]?.[0]);
    const other = entries[0]?.[0] ?? null;
    const one: PictureCase = { ...c, expect: { ...c.expect, lost: { rows: 1, why: 'made up' } } };
    const found = (rows: PictureOutcome['bundle']['tables'][number]['rows'], unsure: number) => {
      const outcome: PictureOutcome = {
        ...usual,
        bundle: { ...usual.bundle, tables: [{ ...table, rows }] },
        marks: [
          entries.map((row, r) =>
            row.map((_, i) => (r === at && i === unsure ? 'unsure' : 'picture')),
          ),
        ],
      };
      return checkPictureCase(one, outcome).join('; ');
    };
    const wrong = entries.map((row, r) => (r === at ? row.with(0, other) : row));
    expect(found(wrong, 0)).not.toMatch(/not marked unsure|not there at all/);
    // Marked is a value that is right.
    expect(found(wrong, 1)).toMatch(/1 rows have a wrong value not marked unsure/);
    expect(
      found(
        entries.filter((_, r) => r !== at),
        0,
      ),
    ).toMatch(/1 rows are not there at all/);
  });
});
