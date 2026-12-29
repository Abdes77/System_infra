// `importSchedules`: imports of an outside system's rows that run on a schedule
// (docs/design/part-09.md 2.43 and 4.6). A definition names an operation of one of the tenant's
// connections, where the rows are in its answer, which value of a row goes into which field, and
// the record type. Needs the feature `imports.scheduled` and the grant `config.edit.workflows`
// (`customize` implies it): the grant of whoever makes the platform call outside. What a person may
// have written is judged on the server with their own rights
// (packages/server/src/import-schedules/definition.ts).
import { DATA_SOURCE_PATH_MAX, type JsonObject } from '@erp/config';
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { importStatusSchema } from './records.ts';

const manage = {
  feature: 'imports.scheduled',
  scope: 'tenant',
  grant: 'config.edit.workflows',
} as const;

/** The most fields one import fills, an amount and its currency counted apart. */
export const IMPORT_MAPPING_MAX = 100;
/** The most bytes `input` takes in the column `tenant.import_schedules.input`. */
export const IMPORT_INPUT_MAX_BYTES = 16_384;
/** The most rows `importSchedules.preview` answers. */
export const IMPORT_PREVIEW_ROWS = 20;
/** The most runs `importSchedules.list` gives of each schedule, the newest. */
export const IMPORT_RUNS_LISTED = 5;
/** The most characters of a schedule's name. */
const NAME_MAX = 100;
/** Longer than every name of a time zone. */
const TIME_ZONE_MAX = 64;

/** A lower-case UUID, as `newId()` makes them. */
const idSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

/** Whether `jsonb` can hold a text: no NUL character and no half of a surrogate pair. */
const storable = (text: string): boolean => !text.includes('\u0000') && !/\p{Cs}/u.test(text);

/** The digits of a number as `jsonb` writes it: never with an exponent. */
function numberLength(value: number): number {
  const text = JSON.stringify(value);
  const [mantissa = '', exponent] = text.split('e');
  if (exponent === undefined) return text.length;
  const sign = mantissa.startsWith('-') ? 1 : 0;
  const digits = mantissa.replace(/[-.]/g, '').length;
  const e = Number(exponent);
  // 1e21 has 22 digits; 1.5e-7 is `0.`, six zeros and the two digits.
  return sign + (e > 0 ? e + 1 : 1 - e + digits);
}

/** Whether an object is one of JSON; the RPC protocol can also send a date, a URL, a map or a set. */
function isPlain(value: object): boolean {
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * The bytes of a value as the text of a `jsonb` column, which the table's check counts: a space
 * after each `:` and `,`. Infinity for what `jsonb` cannot hold and for what is no JSON.
 */
function jsonbBytes(value: unknown): number {
  if (typeof value === 'string') {
    if (!storable(value)) return Number.POSITIVE_INFINITY;
    return new TextEncoder().encode(JSON.stringify(value)).length;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? numberLength(value) : Number.POSITIVE_INFINITY;
  }
  if (value === null || typeof value === 'boolean') return String(value).length;
  if (typeof value !== 'object' || !(Array.isArray(value) || isPlain(value))) {
    return Number.POSITIVE_INFINITY;
  }
  const sizes = Array.isArray(value)
    ? value.map(jsonbBytes)
    : Object.entries(value).map(([name, item]) => jsonbBytes(name) + 2 + jsonbBytes(item));
  return 2 + sizes.reduce((sum, size) => sum + size, 0) + 2 * Math.max(0, sizes.length - 1);
}

/** Whether a value is an object the column `input` takes; false when it is nested too deep. */
function isInput(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  try {
    return jsonbBytes(value) <= IMPORT_INPUT_MAX_BYTES;
  } catch {
    return false;
  }
}

/** A JSON pointer or the name of a CSV column; whether it is one is `pointer_invalid`. */
const pathSchema = z.string().max(DATA_SOURCE_PATH_MAX).refine(storable);

/** What a scheduled import does, without its name and its schedule. */
export const importDefinitionSchema = z.strictObject({
  connectionId: idSchema,
  /** An operation of that connection's connector. */
  operation: z.string().min(1).max(100),
  // Judged as it stands: a recursive schema fails on an input nested very deep.
  input: z.unknown().refine(isInput) as unknown as z.ZodType<JsonObject, JsonObject>,
  rows: z.discriminatedUnion('format', [
    /** The list of rows in a JSON answer, by a JSON pointer. */
    z.strictObject({ format: z.literal('json'), pointer: pathSchema }),
    /** A CSV answer, whose first line is the header. */
    z.strictObject({ format: z.literal('csv') }),
  ]),
  mapping: z
    .array(
      z.strictObject({
        /** A JSON pointer inside a row, or the name of a CSV column. */
        from: pathSchema,
        fieldId: idSchema,
        /** The currency of a money field; without it the value (of money: whole minor units). */
        part: z.literal('currency').optional(),
      }),
    )
    .min(1)
    .max(IMPORT_MAPPING_MAX),
  typeId: idSchema,
  /** A row updates the record that holds its value of this field; absent: every row creates. */
  matchFieldId: idSchema.optional(),
});
export type ImportDefinition = z.infer<typeof importDefinitionSchema>;

/**
 * A scheduled import as a person writes it. `schedule` is a workflow's schedule trigger without its
 * `kind`; whether it is a sound one is `invalid_schedule`.
 */
export const importScheduleDefinitionSchema = importDefinitionSchema.extend({
  name: z
    .string()
    .max(NAME_MAX)
    .refine((name) => name.trim() !== '' && storable(name)),
  schedule: z.strictObject({
    every: z.enum(['hour', 'day', 'week', 'month']),
    minute: z.number(),
    hour: z.number().optional(),
    /** 1 Monday to 7 Sunday. */
    weekday: z.literal([1, 2, 3, 4, 5, 6, 7]).optional(),
    monthDay: z.number().optional(),
    timeZone: z.string().max(TIME_ZONE_MAX),
  }),
});
export type ImportScheduleDefinition = z.infer<typeof importScheduleDefinitionSchema>;

export const importScheduleStatusSchema = z.enum(['active', 'paused']);

/** One import a schedule started. Its row errors quote cells: `records.importStatus`, the owner's. */
export const importRunSchema = z.object({
  importId: z.string(),
  status: importStatusSchema,
  rows: z.number().int(),
  created: z.number().int(),
  updated: z.number().int(),
  failed: z.number().int(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
});

export const importScheduleSchema = z.object({
  ...importScheduleDefinitionSchema.shape,
  id: z.string(),
  version: z.number().int(),
  status: importScheduleStatusSchema,
  /** Whose rights the imports write with. */
  ownerUserId: z.string(),
  /** Null while paused. */
  nextAt: z.string().nullable(),
  lastFiredAt: z.string().nullable(),
  /** Why the last firing started no import; null when it started one. */
  lastCode: z.string().nullable(),
  /** The newest first, at most `IMPORT_RUNS_LISTED`. */
  runs: z.array(importRunSchema),
});
export type ImportScheduleItem = z.infer<typeof importScheduleSchema>;

export const importScheduleStateSchema = z.object({
  id: z.string(),
  version: z.number().int(),
  status: importScheduleStatusSchema,
  nextAt: z.string().nullable(),
});
export type ImportScheduleState = z.infer<typeof importScheduleStateSchema>;

const byId = z.strictObject({ id: idSchema });
const atVersion = z.strictObject({ id: idSchema, expectedVersion: z.number().int() });
const done = z.object({ ok: z.literal(true) });

export const importPreviewSchema = z.object({
  /** The columns of `rows`, in the order of the definition's `mapping`. */
  columns: z.array(z.object({ fieldId: z.string(), part: z.literal('currency').optional() })),
  /** At most 20 rows, each cell the text the import would read. */
  rows: z.array(z.array(z.string())),
  /** Whether the outside system answered more rows than these. */
  truncated: z.boolean(),
});

/**
 * A schedule writes as its owner. Whoever creates, updates or resumes one becomes its owner, and the
 * definition is judged with their rights, so nobody decides what is written in another's name. A
 * support session may do none of these three nor `runNow`, and in a builder preview everything but
 * `list` is refused (`FORBIDDEN`). An unknown id is `NOT_FOUND`.
 */
export const importSchedules = {
  /** The workspace's schedules, the oldest first, with their newest runs. */
  list: procedure({ ...manage, effect: 'read' }).output(
    z.object({ items: z.array(importScheduleSchema) }),
  ),
  /**
   * Adds an active schedule with the id the client made (`newId()`). `VALIDATION`: the codes of
   * `preview` before its call, `invalid_schedule` at `schedule`, and `limit_reached` at `id` when
   * the workspace has as many as `imports.schedules` allows, paused ones counted. `CONFLICT`:
   * `id_taken`; `connection` when the connection changed meanwhile.
   */
  create: procedure({ ...manage, effect: 'change' })
    .input(importScheduleDefinitionSchema.extend({ id: idSchema }))
    .output(importScheduleStateSchema),
  /**
   * Replaces the whole definition; a paused schedule stays paused. Codes as `create`, and
   * `CONFLICT` `version` for a stale `expectedVersion`.
   */
  update: procedure({ ...manage, effect: 'change' })
    .input(importScheduleDefinitionSchema.extend(atVersion.shape))
    .output(importScheduleStateSchema),
  /** Stops the firings; a paused schedule stays as it is. */
  pause: procedure({ ...manage, effect: 'change' })
    .input(byId)
    .output(importScheduleStateSchema),
  /** Starts the firings again; judges the stored definition anew, with the codes of `update`. */
  resume: procedure({ ...manage, effect: 'change' })
    .input(atVersion)
    .output(importScheduleStateSchema),
  /** Removes the schedule; its imports and what they wrote stay. */
  remove: procedure({ ...manage, effect: 'change' })
    .input(byId)
    .output(done),
  /**
   * Fires an active schedule once now, as its owner; its next firing stays. `VALIDATION` at `id`:
   * `paused`, `rate_limited` (more than 6 in an hour).
   */
  runNow: procedure({ ...manage, effect: 'change' })
    .input(byId)
    .output(done),
  /**
   * Calls the operation once and answers its first rows as the import would read them; nothing is
   * written. `VALIDATION` codes of the definition, before any call: at `feature` `feature_off`
   * (`records.csv`); at `connectionId` `unknown_connection`, `connection_disabled`,
   * `connector_off`; at `operation` `operation_not_allowed`; at `rows` and `mapping.<i>.from`
   * `pointer_invalid`; at `typeId` `unknown_type`, `forbidden`; at `mapping.<i>.fieldId`
   * `unknown_field`, `field_unsupported`, `field_computed`, `field_readonly`, `duplicate_field`; at
   * `mapping.<i>.part` `part_mismatch`; at `matchFieldId` `match_unusable`, `match_not_indexed`.
   * After it, at `rows`, why there are no rows (`upstream_status`, `upstream_invalid`, `too_large`,
   * `timeout`, ...). `FORBIDDEN` in a builder preview.
   */
  preview: procedure({ ...manage, effect: 'change', quota: 'datasources.calls_month' })
    .input(importDefinitionSchema)
    .output(importPreviewSchema),
};
