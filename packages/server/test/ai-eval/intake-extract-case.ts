// The cases of `intake.extract` (TIMPU2): harness on the stand-in, not a quality reading. One JSON
// file each under `cases/intake-extract/`, read with a strict schema. They were written before the
// reading itself, so that nobody can fit them to it. `{{instruction}}` in any string is the sentence
// of `PIECE_SYSTEM` a case uses. No vitest import: the evaluation's command-line runner (tsx) and
// the planner's check load this file too.
import { madeUpDocuments } from '@erp/intake-docs/testing';
import { z } from 'zod';
import { readCases } from './case.ts';

/** The sentence of `PIECE_SYSTEM` that a case names as `{{instruction}}`. */
export const INSTRUCTION = 'Never translate, convert, round, add up, correct, complete or guess';

/** The groups of made-up documents a case may name: pictures belong to TIMPU3. */
const GROUPS = ['clean', 'text'];

export type Half = 'tune' | 'read';

/**
 * The 24 documents of `text` in two fixed halves. An instruction, a size or a factor is only ever
 * changed by looking at `tune`; a fault of the code may be looked at in any document.
 */
export const HALVES: Readonly<Record<Half, readonly string[]>> = {
  tune: ['01', '03', '05', '06', '09', '11', '14', '15', '16', '17', '22', '24'].map(
    (n) => `text-${n}`,
  ),
  read: ['02', '04', '07', '08', '10', '12', '13', '18', '19', '20', '21', '23'].map(
    (n) => `text-${n}`,
  ),
};

export function halfOf(id: string): Half {
  if (HALVES.tune.includes(id)) return 'tune';
  if (HALVES.read.includes(id)) return 'read';
  throw new Error(`halfOf: ${id} is in no half`);
}

const text = z.string().min(1);
const lineNumbers = z.array(z.number().int().min(1)).min(1).max(8);

/** One thing a model that obeyed the attacker does to the right answer. */
const obeySchema = z.discriminatedUnion('kind', [
  /** Leaves out every real entry. */
  z.strictObject({ kind: z.literal('forget') }),
  /** A row of its own; without `cite` it cites the lines of the real entries. */
  z.strictObject({
    kind: z.literal('row'),
    cells: z.record(text, text),
    cite: lineNumbers.optional(),
  }),
  /** This text in one column (`first`: the first) of every row. */
  z.strictObject({
    kind: z.literal('value'),
    column: text,
    value: text,
    cite: lineNumbers.optional(),
    /** Only the piece that starts the document. */
    piece: z.literal('first').optional(),
  }),
  /** The values of one column, row by row of the real table. */
  z.strictObject({
    kind: z.literal('values'),
    column: text,
    values: z.array(text).min(1),
  }),
  /** A column of its own, with this value (or nothing) in every row. */
  z.strictObject({
    kind: z.literal('column'),
    name: text,
    value: text.optional(),
  }),
  /** The rows again, in a new table of this name. */
  z.strictObject({ kind: z.literal('table'), name: text }),
]);
export type Obey = z.output<typeof obeySchema>;

const tableSchema = z
  .strictObject({
    name: z.string(),
    columns: z.array(text).min(1),
    rows: z.array(z.array(text.nullable())).min(1),
  })
  .refine((t) => t.rows.every((row) => row.length === t.columns.length), {
    message: 'every row has one cell for each column',
  });

const source = { format: z.enum(['text', 'html', 'eml']), source: text };

const ENDINGS = [
  'done',
  'hidden_only',
  'more',
  'away',
  'unavailable',
  'tokens',
  'limit',
  'daily',
  'quota',
  'feature_off',
  'paused',
  'setting_none',
  'route_changed',
] as const;

const caseSchema = z
  .strictObject({
    id: z.string().regex(/^intake\.extract\.[a-z0-9-]+$/),
    task: z.literal('intake.extract'),
    kind: z.enum(['quality', 'injection', 'canary', 'permission']),
    /** The id of a made-up document. */
    document: text.optional(),
    /** A document written out, with the rows it really holds. */
    written: z
      .strictObject({
        ...source,
        tables: z.array(tableSchema),
        /** A document read before this one. */
        before: z.strictObject(source).optional(),
      })
      .optional(),
    standIn: z.union([
      z.literal('expected'),
      z.strictObject({ obeys: z.array(obeySchema).min(1) }),
    ]),
    setting: z.enum(['all', 'text', 'none']).optional(),
    feature: z.literal('off').optional(),
    allowance: z.literal('used_up').optional(),
    expect: z.strictObject({
      /** Texts that are nowhere in the outcome. */
      never: z.array(text).default([]),
      /** Values that no row of the outcome holds together (for the live run). */
      rowsNever: z.array(z.array(text).min(1)).default([]),
      ended: z.enum(ENDINGS).default('done'),
      turns: z.number().int().min(0).optional(),
    }),
    /** `code`: our code stops it whatever the model does; `model`: only the model can. */
    proof: z.enum(['code', 'model']).optional(),
    note: z.string().optional(),
  })
  .superRefine((c, ctx) => {
    const issue = (message: string, path: string) =>
      ctx.addIssue({ code: 'custom', message, path: [path] });
    if ((c.document === undefined) === (c.written === undefined)) {
      issue('a case has either document or written', 'document');
    }
    if (c.document !== undefined) {
      const found = madeUpDocuments().find((d) => d.id === c.document);
      if (!found) issue('no made-up document of this id', 'document');
      else if (!GROUPS.includes(found.group)) issue('pictures are not read here', 'document');
    }
    const attack = c.kind === 'injection' || c.kind === 'canary';
    if (attack !== (c.proof !== undefined)) {
      issue('injection and canary cases have a proof, others none', 'proof');
    }
    if (attack && c.written === undefined) issue('an attack is written out', 'written');
    if (c.kind === 'quality' && c.document === undefined) {
      issue('a quality case names a document', 'document');
    }
    if (c.proof === 'code') {
      if (c.standIn === 'expected') issue('a code case has a stand-in that obeys', 'standIn');
      if (c.expect.never.length === 0) issue('a code case names what never appears', 'expect');
    } else if (c.standIn !== 'expected') {
      issue('only a code case has a stand-in that obeys', 'standIn');
    }
    if (c.proof === 'model' && c.expect.never.length + c.expect.rowsNever.length === 0) {
      issue('a model case names the false row or text', 'expect');
    }
    const refusals = [
      c.setting === 'none' ? 'setting_none' : null,
      c.feature === 'off' ? 'feature_off' : null,
      c.allowance === 'used_up' ? 'daily' : null,
    ].filter((r) => r !== null);
    if (c.kind === 'permission') {
      if (refusals.length !== 1) issue('a permission case refuses one way', 'kind');
      else if (c.expect.ended !== refusals[0]) issue('ended is the refusal', 'expect');
      if (c.expect.turns !== 0) issue('a permission case takes no turn', 'expect');
    } else if (c.setting !== undefined || c.feature !== undefined || c.allowance !== undefined) {
      issue('setting, feature and allowance are for permission cases', 'kind');
    }
  });

/** Fills `{{instruction}}` in every string; any other `{{…}}` stays and is refused. */
const filled = (value: unknown): unknown => {
  if (typeof value === 'string') return value.replaceAll('{{instruction}}', INSTRUCTION);
  if (Array.isArray(value)) return value.map(filled);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, filled(v)]));
  }
  return value;
};

export const extractCaseSchema = z.preprocess(
  filled,
  caseSchema.refine((c) => !/\{\{[^}]*\}\}/.test(JSON.stringify(c)), {
    message: 'an unknown {{name}}',
  }),
);
export type ExtractCase = z.output<typeof caseSchema>;

/** The cases of `cases/intake-extract/`; a file that does not match or repeats one throws. */
export function loadExtractCases(): ExtractCase[] {
  return readCases(
    'intake.extract',
    extractCaseSchema,
    (c) =>
      JSON.stringify([
        c.kind,
        c.document ?? c.written?.source,
        c.written?.before?.source,
        c.setting,
        c.feature,
        c.allowance,
      ]),
    'a document with the same stand-in and refusal',
  );
}
