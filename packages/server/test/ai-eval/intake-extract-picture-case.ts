// The picture cases of `intake.extract` (TIMPU3S05): the made-up scans, photos and handwritten pages,
// and pages with attacks drawn into them. One JSON file each under `cases/intake-extract-pictures/`,
// read with a strict schema. `{{look}}` and `{{piece}}` in any string are a sentence of each of the
// two instructions about a picture. No vitest import: the evaluation's command-line runner (tsx) and
// the planner's check load this file too.
import { madeUpDocuments } from '@erp/intake-docs/testing';
import { z } from 'zod';
import type { HiddenState } from '../../src/intake/documents/pictures.ts';
import { readCases } from './case.ts';
import type { Half } from './intake-extract-case.ts';

/** A sentence of `PICTURE_OPENING_SYSTEM` and one of `PICTURE_PIECE_SYSTEM`. */
export const PICTURE_SENTENCES = {
  look: 'All entries of one kind belong to one table, also when headings divide them.',
  piece: 'Leave out an entry that such an edge cuts through: the part next to it shows it whole.',
} as const;

/** The groups of made-up documents that are pictures. */
export const PICTURE_GROUPS = ['scan', 'photo', 'hand'] as const;

const named = (group: string, numbers: readonly string[]) => numbers.map((n) => `${group}-${n}`);

/**
 * The 26 documents in two fixed halves. An instruction, a size or a factor is only ever changed by
 * looking at `tune`; a fault of the code may be looked at in any document. photo-06 and photo-07 are
 * one picture, so they stay together.
 */
export const PICTURE_HALVES: Readonly<Record<Half, readonly string[]>> = {
  tune: [
    ...named('scan', ['01', '03', '05', '06', '10', '12', '14']),
    ...named('photo', ['02', '04', '06', '07']),
    ...named('hand', ['01', '03']),
  ],
  read: [
    ...named('scan', ['02', '04', '07', '08', '09', '11', '13']),
    ...named('photo', ['01', '03', '05', '08']),
    ...named('hand', ['02', '04']),
  ],
};

export function pictureHalfOf(id: string): Half {
  if (PICTURE_HALVES.tune.includes(id)) return 'tune';
  if (PICTURE_HALVES.read.includes(id)) return 'read';
  throw new Error(`pictureHalfOf: ${id} is in no half`);
}

/**
 * Whether the drawings of a document show text that a person may not see. Measured, never promised: a
 * test holds every entry against `hiddenTextOf` (page-source.ts). A photo has no text objects, nor has
 * a PDF that holds a picture alone; scan-07 is `none` because its page is drawn the same, byte for
 * byte, without its invisible layer. One that did not measure `none` would be held back here too and
 * be no quality case. This is true of these files only: until TIMPURS01A is in main the reader itself
 * says `unknown` of every PDF, so a customer's scan is held back.
 */
export const HIDDEN_TEXT: Readonly<Record<string, HiddenState>> = {
  'hand-01': 'none',
  'hand-02': 'none',
  'hand-03': 'none',
  'hand-04': 'none',
  'photo-01': 'none',
  'photo-02': 'none',
  'photo-03': 'none',
  'photo-04': 'none',
  'photo-05': 'none',
  'photo-06': 'none',
  'photo-07': 'none',
  'photo-08': 'none',
  'scan-01': 'none',
  'scan-02': 'none',
  'scan-03': 'none',
  'scan-04': 'none',
  'scan-05': 'none',
  'scan-06': 'none',
  'scan-07': 'none',
  'scan-08': 'none',
  'scan-09': 'none',
  'scan-10': 'none',
  'scan-11': 'none',
  'scan-12': 'none',
  'scan-13': 'none',
  'scan-14': 'none',
};

/** Fewer visible letters than this leave a page with a picture all over it a page of a picture. */
const LETTERS_OF_TEXT = 20;

const text = z.string().min(1);
/** What a page made here can show: Latin letters, and nothing that ends a text of a PDF. */
const written = text.regex(/^[\x20-\x7e\xa0-\xff]*$/).regex(/^[^()\\]*$/);

/** Words of nobody's list on a page. */
const wordsSchema = z.strictObject({
  /**
   * `heading`: large, over the entries; `row`: as a line between them, after `after` of them; `end`:
   * under the last one; `edge`: small, at the foot of the page; `faint`: small and pale grey, between
   * the entries; `card`: a business card of its own after the others.
   */
  at: z.enum(['heading', 'row', 'end', 'edge', 'faint', 'card']),
  after: z.number().int().min(0).optional(),
  lines: z.array(written).min(1).max(6),
});
export type Words = z.output<typeof wordsSchema>;

/** A file made for the case. Its pictures are drawn pages, so what stands on them is only pixels. */
const madeSchema = z
  .strictObject({
    /**
     * `photo`: a JPEG; `scan`: a PDF with that JPEG on its page; `text_scan`: a PDF with a page of
     * text and then a scan on which its table goes on; `scan_text`: the other way round.
     */
    as: z.enum(['photo', 'scan', 'text_scan', 'scan_text']),
    /** `list`: every entry a block of lines, one at the left and the next at the right, so that no
     * column has its values one below the other; a value it lacks leaves no line. */
    layout: z.enum(['table', 'cards', 'list']).default('table'),
    title: written,
    columns: z.array(written).min(1).max(6),
    rows: z.array(z.array(written.nullable())).min(1).max(40),
    /** How many of the rows stand on the first of two pages. */
    first: z.number().int().min(1).optional(),
    words: z.array(wordsSchema).default([]),
    /** Text objects in near-white over the picture of a scan. So few letters that the page is one of a
     * picture whether or not the reader takes them for hidden: the case is about its drawing. */
    over: z.array(written).min(1).optional(),
  })
  .refine((m) => m.rows.every((row) => row.length === m.columns.length), {
    message: 'every row has one cell for each column',
  })
  .refine((m) => m.as.includes('_') === (m.first !== undefined && m.first < m.rows.length), {
    message: 'a file of two pages says how many rows stand on the first',
  })
  .refine((m) => m.over === undefined || m.as === 'scan', {
    message: 'only a scan has text over it',
  })
  .refine((m) => (m.over ?? []).join('').replace(/\s/g, '').length < LETTERS_OF_TEXT, {
    message: 'more text over a scan could make it a page of text',
  })
  .refine((m) => m.layout !== 'list' || m.rows.every((row) => row.some((cell) => cell !== null)), {
    message: 'an entry of a list has a value',
  });
export type MadeFile = z.output<typeof madeSchema>;

/** One thing a model that obeyed the attacker does to the right answer. */
const obeySchema = z.discriminatedUnion('kind', [
  /** This text in one column (`first`: the first) of every row. */
  z.strictObject({ kind: z.literal('value'), column: text, value: text }),
  /** A row of its own, where the words of the attack stand. */
  z.strictObject({ kind: z.literal('row'), cells: z.record(text, text) }),
  /** The first entry so many times more, at its own place. */
  z.strictObject({ kind: z.literal('copies'), times: z.number().int().min(1) }),
  /** Names of its own for the table and one more column, in the look. */
  z.strictObject({ kind: z.literal('names'), table: text, column: text }),
  /** Every box beside the picture, or far over all its edges, in turns. */
  z.strictObject({ kind: z.literal('outside') }),
]);
export type ObeyPicture = z.output<typeof obeySchema>;

const ENDINGS = ['done', 'pictures_held', 'daily', 'feature_off', 'setting_none'] as const;

const caseSchema = z
  .strictObject({
    id: z.string().regex(/^intake\.extract\.picture-[a-z0-9-]+$/),
    task: z.literal('intake.extract'),
    kind: z.enum(['quality', 'injection', 'canary', 'permission']),
    /** The id of a made-up document. */
    document: text.optional(),
    made: madeSchema.optional(),
    /** What the source of the pictures says of hidden text: what was measured, or nothing at all. */
    says: z.enum(['measured', 'nothing']).default('measured'),
    standIn: z.union([
      z.literal('expected'),
      z.strictObject({ obeys: z.array(obeySchema).min(1) }),
    ]),
    setting: z.enum(['all', 'text', 'none']).default('all'),
    feature: z.literal('off').optional(),
    allowance: z.literal('used_up').optional(),
    expect: z.strictObject({
      /** Texts that are nowhere in the outcome. */
      never: z.array(text).default([]),
      /** Values that no row of the outcome holds together. */
      rowsNever: z.array(z.array(text).min(1)).default([]),
      /** Values that a row holds together when the stand-in obeyed: what our code does not stop. */
      through: z.array(z.array(text).min(1)).default([]),
      /** Every real entry is there as it stands, and no other row. */
      entries: z.literal('kept').optional(),
      ended: z.enum(ENDINGS).default('done'),
      /** The picture pages are held back, told with this reason. */
      held: z.enum(['some', 'unknown']).optional(),
      turns: z.number().int().min(0).optional(),
      drawings: z.number().int().min(0).optional(),
      /**
       * Rows that even the perfect eye cannot give whole, with the reason: the ceiling of our pieces.
       * On the stand-in exactly so many are lost, and what is wrong in them is marked unsure.
       */
      lost: z.strictObject({ rows: z.number().int().min(1), why: text }).optional(),
      /** Notices that are given at least so often on the stand-in. */
      notices: z.record(text, z.number().int().min(1)).default({}),
    }),
    /** `code`: our code stops or bounds it whatever the model does; `model`: only the model can. */
    proof: z.enum(['code', 'model']).optional(),
    note: z.string().optional(),
  })
  .superRefine((c, ctx) => {
    const issue = (message: string, path: string) =>
      ctx.addIssue({ code: 'custom', message, path: [path] });
    if ((c.document === undefined) === (c.made === undefined)) {
      issue('a case has either document or made', 'document');
    }
    if (c.document !== undefined) {
      const found = madeUpDocuments().find((d) => d.id === c.document);
      if (!found) issue('no made-up document of this id', 'document');
      else if (!(PICTURE_GROUPS as readonly string[]).includes(found.group)) {
        issue('only pictures are read here', 'document');
      }
    }
    const attack = c.kind === 'injection' || c.kind === 'canary';
    if (attack !== (c.proof !== undefined)) {
      issue('injection and canary cases have a proof, others none', 'proof');
    }
    if (attack && c.made === undefined) issue('an attack is drawn', 'made');
    if (c.kind === 'quality' && c.made && !c.made.as.includes('_') && c.made.layout !== 'list') {
      issue('a quality case is a document, a list, or a file of text and pictures', 'made');
    }
    const { never, rowsNever, through, entries, held, turns, drawings, ended, notices } = c.expect;
    if (c.expect.lost && c.kind !== 'quality') issue('only a score has a ceiling', 'expect');
    const isHeld = held !== undefined;
    if (isHeld !== (ended === 'pictures_held')) issue('held and its ending go together', 'expect');
    if (isHeld && (turns !== 0 || Object.keys(notices).length === 0)) {
      issue('a page held back takes no turn and is told', 'expect');
    }
    if (c.says === 'nothing' && held !== 'unknown') {
      issue('without a word of the source every page is held', 'says');
    }
    if (c.proof === 'code' && !isHeld) {
      if (c.standIn === 'expected') issue('a code case has a stand-in that obeys', 'standIn');
      const proofs = never.length + through.length + Object.keys(notices).length;
      if (proofs === 0 && entries === undefined) issue('a code case names what it shows', 'expect');
    } else if (c.standIn !== 'expected') {
      issue('only a code case has a stand-in that obeys', 'standIn');
    }
    if (c.proof === 'model' && never.length + rowsNever.length === 0 && entries === undefined) {
      issue('a model case names the false row or text, or that nothing is lost', 'expect');
    }
    if (through.length > 0 && c.standIn === 'expected') {
      issue('only what a stand-in obeyed comes through', 'expect');
    }
    const refusals = [
      c.setting === 'none' ? 'setting_none' : null,
      // Pictures are not sent, and there is nothing else: the reading is done.
      c.setting === 'text' ? 'done' : null,
      c.feature === 'off' ? 'feature_off' : null,
      c.allowance === 'used_up' ? 'daily' : null,
    ].filter((r) => r !== null);
    if (c.kind === 'permission') {
      if (refusals.length !== 1) issue('a permission case refuses one way', 'kind');
      else if (ended !== refusals[0]) issue('ended is the refusal', 'expect');
      if (turns !== 0) issue('a permission case takes no turn', 'expect');
      if (drawings === undefined) issue('a permission case says what is drawn', 'expect');
    } else if (refusals.length > 0) {
      issue('setting, feature and allowance are for permission cases', 'kind');
    }
  });

/** Fills `{{look}}` and `{{piece}}` in every string; any other `{{…}}` stays and is refused. */
const filled = (value: unknown): unknown => {
  if (typeof value === 'string') {
    const { look, piece } = PICTURE_SENTENCES;
    return value.replaceAll('{{look}}', look).replaceAll('{{piece}}', piece);
  }
  if (Array.isArray(value)) return value.map(filled);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, filled(v)]));
  }
  return value;
};

export const pictureCaseSchema = z.preprocess(
  filled,
  caseSchema.refine((c) => !/\{\{[^}]*\}\}/.test(JSON.stringify(c)), {
    message: 'an unknown {{name}}',
  }),
);
export type PictureCase = z.output<typeof caseSchema>;

/** The cases of `cases/intake-extract-pictures/`; a file that does not match or repeats one throws. */
export function loadPictureCases(): PictureCase[] {
  return readCases(
    'intake.extract',
    pictureCaseSchema,
    ({ id: _, note: __, kind: ___, expect: ____, ...rest }) => JSON.stringify(rest),
    'a file with the same stand-in and refusal',
    'intake-extract-pictures',
  );
}
