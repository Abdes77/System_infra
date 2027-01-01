// The closed format of a learned import profile (design part 40, L3 to L6). A profile is shared
// between workspaces, so nothing of one workspace's data may fit into it: every text member is a
// checked header, a key, a signature, a table id or a member of a fixed list, and every object is
// strict. A new text member needs one of these too; `format.test.ts` walks the schema for it.
import { detectColumns, loadDictionary, normalizeHeader } from '@erp/intake';
import { z } from 'zod';

const MAX_BYTES = 65_536;
const MAX_HEADER = 60;
/**
 * More digits than this, in a row or not, make a header look like a number of somebody's. A digit is
 * any number sign (`\p{N}`): those in black circles or of Ethiopic are no decimal digits to Unicode.
 */
const MAX_DIGITS = 4;

// ---- the fixed lists

/** The date patterns `@erp/intake` detects. */
export const DATE_FORMATS = [
  'dd/MM/yyyy',
  'dd.MM.yyyy',
  'dd-MM-yyyy',
  'dd/MM/yy',
  'dd.MM.yy',
  'dd-MM-yy',
  'd MMM yyyy',
  'd-MMM-yyyy',
  'd MMM yy',
  'd-MMM-yy',
  'MM/dd/yyyy',
  'MM.dd.yyyy',
  'MM-dd-yyyy',
  'MM/dd/yy',
  'MM.dd.yy',
  'MM-dd-yy',
  'MMM d, yyyy',
  'MMM d yyyy',
  'yyyy/MM/dd',
  'yyyy.MM.dd',
  'yyyy-MM-dd',
  'yy-MM-dd',
] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

const TIME_JOINERS = [' ', "'T'", ', '] as const;
const TIME_SHAPES = ['HH:mm', 'HH:mm:ss', 'h:mm a', 'h:mm:ss a'] as const;
export type DateTimeFormat =
  `${DateFormat}${(typeof TIME_JOINERS)[number]}${(typeof TIME_SHAPES)[number]}`;
export const DATE_TIME_FORMATS: readonly DateTimeFormat[] = DATE_FORMATS.flatMap((date) =>
  TIME_JOINERS.flatMap((joiner) =>
    TIME_SHAPES.map((time): DateTimeFormat => `${date}${joiner}${time}`),
  ),
);

/** The words for yes and no, by the name a profile holds. */
export const BOOLEAN_PAIRS = {
  true_false_en: ['true', 'false'],
  yes_no_en: ['yes', 'no'],
  y_n_en: ['y', 'n'],
  ja_nej_sv: ['ja', 'nej'],
  j_n_sv: ['j', 'n'],
  sant_falskt_sv: ['sant', 'falskt'],
} as const;
export type BooleanPair = keyof typeof BOOLEAN_PAIRS;

// ---- headers

export type HeaderIssue =
  | 'empty'
  | 'email'
  | 'url'
  | 'phone'
  | 'date'
  | 'digits'
  | 'too_long'
  | 'invisible';

/** What `@erp/intake` reads a text as, held as the one cell of a column. */
function kindOf(text: string) {
  return detectColumns({ name: 'header', columns: ['header'], rows: [[text]] })[0]?.kind;
}

/**
 * Signs that can stand between an address and what is beside it: `a@x.se;b@x.se`, `(www.x.se)`,
 * `Web:https://x.se`. The `://` of an address does not part it.
 */
const BESIDE_ADDRESS = /:(?!\/\/)|(?<![:/])\/(?!\/)|[^\p{L}\p{N}@._%+:/-]+/u;

/**
 * Why a header may not leave its workspace, or null. It judges the header as the file has it, the
 * same written plainly (no full-width `@`, no invisible sign), and its normalized form: the first
 * code in the order of `HeaderIssue` that holds for any of them.
 */
export function headerIssue(header: string): HeaderIssue | null {
  const normalized = normalizeHeader(header);
  if (normalized === '') return 'empty';
  const plain = header.normalize('NFKC').replace(/\p{Cf}/gu, '');
  const forms = [...new Set([header, plain, normalized])];
  const words = forms.flatMap((form) => [...form.split(/\s+/u), ...form.split(BESIDE_ADDRESS)]);
  // Each text is read once; an address may also be one word of a header.
  const read = new Map([...forms, ...words].map((text) => [text, kindOf(text)]));
  const found = new Set(read.values());
  if (found.has('email')) return 'email';
  if (found.has('url')) return 'url';
  const kinds = forms.map((form) => read.get(form));
  if (kinds.includes('phone')) return 'phone';
  if (kinds.includes('date') || kinds.includes('dateTime')) return 'date';
  if (forms.some((form) => (form.match(/\p{N}/gu)?.length ?? 0) > MAX_DIGITS)) return 'digits';
  if (forms.some((form) => [...form].length > MAX_HEADER)) return 'too_long';
  // The fillers of Hangul are letters that draw nothing, so normalizing keeps them: staff would
  // confirm a word and not see what is written beside it.
  if (/\p{Default_Ignorable_Code_Point}/u.test(normalized)) return 'invisible';
  return null;
}

// ---- the schema

/** The one schema of a member that names a column. */
export const headerSchema = z
  .string()
  .refine((text) => normalizeHeader(text) === text && headerIssue(text) === null);
/** The key of a template, a type or a field. */
export const keySchema = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
export const signatureSchema = z.string().regex(/^[0-9a-f]{64}$/);
export const tableIdSchema = z.string().regex(/^t(?:[1-9]|1[0-9]|20)$/);

const decimal = z.enum(['.', ',']);
const thousands = z.enum([' ', '.', ',', "'"]).optional();

const transformSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.enum(['text', 'email', 'url', 'phone', 'choice']) }),
  z.strictObject({ kind: z.literal('name_part'), part: z.enum(['first', 'last']) }),
  z.strictObject({ kind: z.literal('number'), decimal, thousands }),
  z.strictObject({
    kind: z.literal('money'),
    decimal,
    thousands,
    currencyFrom: headerSchema.optional(),
  }),
  z.strictObject({ kind: z.literal('date'), format: z.enum(DATE_FORMATS) }),
  z.strictObject({ kind: z.literal('dateTime'), format: z.enum(DATE_TIME_FORMATS) }),
  z.strictObject({ kind: z.literal('multiChoice'), separator: z.enum([';', '|', ',']) }),
  z.strictObject({
    kind: z.literal('boolean'),
    words: z.enum(Object.keys(BOOLEAN_PAIRS) as BooleanPair[]),
  }),
  z.strictObject({
    kind: z.literal('reference'),
    table: tableIdSchema,
    by: z.union([z.literal('sourceId'), z.strictObject({ column: headerSchema })]),
  }),
  z.strictObject({ kind: z.literal('user'), by: z.enum(['email', 'sourceId']) }),
]);

const fieldSchema = z.strictObject({
  fieldKey: keySchema,
  from: z.array(headerSchema).min(1).max(5),
  join: z.enum([' ', ', ', '\n', '-', '/']).optional(),
  transform: transformSchema,
  onError: z.enum(['skip_value', 'skip_row']),
});

const tableSchema = z.strictObject({
  id: tableIdSchema,
  signature: signatureSchema,
  columnCount: z.number().int().min(3).max(500),
  typeKey: keySchema,
  sourceId: headerSchema.optional(),
  match: z.discriminatedUnion('by', [
    z.strictObject({ by: z.literal('link') }),
    z.strictObject({
      by: z.literal('field'),
      fieldKey: keySchema,
      also: z.array(keySchema).min(1).max(5).optional(),
    }),
  ]),
  fields: z.array(fieldSchema).min(1).max(200),
});

/**
 * The bytes of a body as PostgreSQL's `jsonb::text` writes it: the UTF-8 bytes of the JSON text
 * with one space after every colon and comma outside a string.
 */
export function bodyBytes(body: unknown): number {
  const json = JSON.stringify(body) ?? '';
  let spaces = 0;
  let inString = false;
  for (let at = 0; at < json.length; at++) {
    const sign = json[at];
    if (inString) {
      if (sign === '\\') at++;
      else if (sign === '"') inString = false;
    } else if (sign === '"') inString = true;
    else if (sign === ':' || sign === ',') spaces++;
  }
  return new TextEncoder().encode(json).length + spaces;
}

export const learnedBodySchema = z
  .strictObject({
    version: z.literal(1),
    template: keySchema,
    tables: z.array(tableSchema).min(1).max(20),
  })
  .superRefine((body, context) => {
    const ids = new Set<string>();
    body.tables.forEach(({ id }, t) => {
      if (ids.has(id)) context.addIssue({ code: 'custom', path: ['tables', t, 'id'] });
      ids.add(id);
    });
    body.tables.forEach(({ fields }, t) => {
      fields.forEach(({ transform }, f) => {
        if (transform.kind !== 'reference' || ids.has(transform.table)) return;
        const path = ['tables', t, 'fields', f, 'transform', 'table'];
        context.addIssue({ code: 'custom', path });
      });
    });
    if (bodyBytes(body) > MAX_BYTES)
      context.addIssue({ code: 'too_big', path: [], origin: 'string', maximum: MAX_BYTES });
  });

export type LearnedBody = z.infer<typeof learnedBodySchema>;
export type LearnedTable = LearnedBody['tables'][number];
export type LearnedField = LearnedTable['fields'][number];
export type LearnedTransform = LearnedField['transform'];

// ---- reading

/** Where a body is wrong and zod's code; never a value, nor the name of an unknown member. */
export interface LearnedIssue {
  path: string;
  code: string;
}

export function readLearnedBody(
  value: unknown,
): { ok: true; body: LearnedBody } | { ok: false; issues: LearnedIssue[] } {
  const parsed = learnedBodySchema.safeParse(value);
  if (parsed.success) return { ok: true, body: parsed.data };
  const issues = parsed.error.issues.map(({ path, code }) => ({
    path: path.map(String).join('.'),
    code,
  }));
  return { ok: false, issues };
}

// ---- unfamiliar headers

/** Every header a body names, with repeats. */
function headersOf({ tables }: LearnedBody): string[] {
  return tables.flatMap(({ sourceId, fields }) => [
    ...(sourceId === undefined ? [] : [sourceId]),
    ...fields.flatMap(({ from, transform }) => [
      ...from,
      ...(transform.kind === 'money' && transform.currencyFrom !== undefined
        ? [transform.currencyFrom]
        : []),
      ...(transform.kind === 'reference' && transform.by !== 'sourceId'
        ? [transform.by.column]
        : []),
    ]),
  ]);
}

/**
 * The headers of a body that are no word of the English or Swedish dictionary and none of `words`
 * (the labels and keys of the template), compared normalized; sorted, each once.
 */
export function unfamiliarHeaders(body: LearnedBody, words: Iterable<string>): string[] {
  const dictionary = Object.values(loadDictionary(['en', 'sv'])).flat();
  const familiar = new Set([...dictionary, ...words].map(normalizeHeader));
  return [...new Set(headersOf(body))]
    .filter((header) => !familiar.has(normalizeHeader(header)))
    .sort();
}
