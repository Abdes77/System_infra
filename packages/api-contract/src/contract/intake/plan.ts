// `intake.plan.*`: which column goes where (docs/design/part-40-core.md sections 4.3 and 5.2;
// autobuild/SPEC.md Q40.107). The plan, the targets and what is open have the forms of `@erp/intake`,
// imported as types only, so that the package's code stays out of the client's bundle; here stands
// their outer form, and the server judges the inside. The answers hold names of the customer's source
// and texts of its cells: only the person who made the project gets them.
import type {
  IntakePlan,
  OpenItem,
  PlanField,
  PlanIssueCode,
  PlanObject,
  TargetType,
} from '@erp/intake';
import { z } from 'zod';
import { procedure } from '../../meta.ts';
import { INTAKE_ASK_CODES, INTAKE_CANNOT_CODES } from './codes.ts';
import { member } from './projects.ts';

/** The most tables of a plan. */
export const INTAKE_PLAN_OBJECTS_MAX = 50;
/** The most columns a save names as looked at, and as open: every field of the largest plan. */
const INTAKE_CHECKED_MAX = 10_000;

const planSchema = z.looseObject({
  version: z.literal(1),
  objects: z.array(z.unknown()).max(INTAKE_PLAN_OBJECTS_MAX),
}) as unknown as z.ZodType<IntakePlan>;

/**
 * What is wrong with a plan. `path` is made of the plan's own members and of numbers
 * (`objects.0.fields.2.from.column`); an entry of a map of choices is named by its number, never by
 * its text. A plan with one of level `error` is not saved. The codes are those of `@erp/intake` and
 * - `invalid_shape`: not a plan at all, with a member it does not know, or a text that cannot be kept;
 * - `reference_type_mismatch`: the table referred to becomes another type than the field takes;
 * - `match_by_field_not_ready`: records are found by their link alone as yet.
 */
export interface IntakePlanIssue {
  path: string;
  code: PlanIssueCode | 'invalid_shape' | 'reference_type_mismatch' | 'match_by_field_not_ready';
  level: 'error' | 'warning';
}
const issueSchema = z.object({
  path: z.string(),
  code: z.string(),
  level: z.enum(['error', 'warning']),
}) as unknown as z.ZodType<IntakePlanIssue>;

const targetSchema = z.looseObject({
  key: z.string(),
  labels: z.array(z.string()),
  fields: z.array(z.looseObject({ key: z.string(), type: z.string() })),
}) as unknown as z.ZodType<TargetType>;

const openSchema = z.looseObject({
  kind: z.string(),
  table: z.string(),
}) as unknown as z.ZodType<OpenItem>;
/** The same as a person gives it; the server says which of them are questions of the plan. */
const openInputSchema = z.object({
  kind: z.string(),
  table: z.string(),
  column: z.string().optional(),
}) as unknown as z.ZodType<OpenItem>;

/**
 * A column whose field the model made and that a person should look at. `signs`: no cell proves the
 * decimal or group sign of the number; `unread`: none of the first filled cells gives a value as the
 * column is read now. It stops nothing, and goes when the person changes the field, names the column in
 * `checked` of `intake.plan.save`, or the plan does not use the column any more.
 */
export const intakePlanCheckSchema = z.object({
  table: z.string(),
  column: z.string(),
  code: z.enum(['signs', 'unread']),
});

const count = z.number().int();
export const intakePlanOutputSchema = z.object({
  /** Null until one is proposed or saved. */
  plan: planSchema.nullable(),
  /**
   * One more with every save. Never read it as "there is a plan": a restore of the workspace raises it,
   * also in a project without one (`plan` is null then).
   */
  planVersion: count,
  /**
   * Every table that can be imported, with the type the plan gives it, also when nothing is open;
   * null for one the plan says nothing of.
   */
  tables: z.array(
    z.object({
      table: z.string(),
      target: (z.looseObject({}) as unknown as z.ZodType<PlanObject['target']>).nullable(),
    }),
  ),
  /** What the proposal could not settle and nobody has settled since. */
  open: z.array(openSchema),
  /** What the model was not asked about yet, only to be told whether there is any; empty: done. */
  stillToAsk: z.array(z.unknown()),
  /** The columns to look at; none of them stops a save or an import. */
  checks: z.array(intakePlanCheckSchema),
  /** The plan against the tables and the rights of now; none without a plan. */
  issues: z.array(issueSchema),
  /**
   * The record types the person may import into and their fields, `writable: false` for one that
   * cannot be filled. What is not here cannot be named by a plan.
   */
  targets: z.array(targetSchema),
  /** How many types, fields and options the plan names that do not exist yet. */
  needs: z.object({ types: count, fields: count, options: count }),
  /**
   * What a person settled (see `save`): a column, or with `column` null a table. One that the plan does
   * not use was left out on purpose. A new field or type that was set up since becomes a real one by a
   * save in the person's name, so what it touches stands here too, chosen by them like everything else.
   *
   * `withType`: settled by the same save as the entry of its table, so the person chose the type and
   * not this column; false for a table. The time of a save is all that tells it: when a table is settled
   * anew the columns settled before it count as chosen by themselves, and when a new type becomes a real
   * one every column of the table is settled anew with it, and has `withType`.
   */
  settled: z.array(
    z.object({ table: z.string(), column: z.string().nullable(), withType: z.boolean() }),
  ),
});

const byProject = z.object({ projectId: z.string() });

/** The run in which the rules propose the plan; when it is `done`, `intake.plan.get` answers it. */
export const intakeProposeOutputSchema = z.object({ runId: z.string() });

/** The plan after one turn of the model, with what came of this one call. */
export const intakePlanTurnOutputSchema = intakePlanOutputSchema.extend({
  /**
   * What a next call would ask about; empty: do not call again. It is empty too when nobody was asked,
   * and then `intake.plan.get` still tells what is left for a later try.
   */
  stillToAsk: z.array(z.unknown()),
  /** `rules+ai`: the model settled something of the plan, as far as this call knows. */
  source: z.enum(['rules', 'rules+ai']),
  /**
   * What the model settled in this call; `column` null: the type of the table. Never something a person
   * settled.
   */
  taken: z.array(
    z.object({
      table: z.string(),
      column: z.string().nullable(),
      check: z.enum(['signs', 'unread']).optional(),
    }),
  ),
  /**
   * What came to nothing in this call, with a code: `not_finished` for a table whose turn failed, which
   * counts as asked; `not_asked` for one that nobody could be asked about; every other code is the
   * reason why one item of the answer was not taken. It stays open for a person. Two of them say that
   * the answer gave way to what a person settled (see `save`), which opens no question again:
   * - `settled_by_person`: the model wanted something else of the column, which is as the person left
   *   it, or could not stand beside one that is; `column` null: the whole table is as it was;
   * - `table_kept`: the model had settled this column too, and it went back with its table.
   * What the model only agreed with a person about stands neither here nor in `taken`.
   */
  dropped: z.array(
    z.object({ table: z.string().nullable(), column: z.string().nullable(), code: z.string() }),
  ),
});

// ---------- `suggest` ----------

const text = z.string().max(200);
/** The words for yes, or for no. */
const words = z.array(text).max(100);
/** What the person says of how the values are read; a member left out was not said. */
const answersSchema = z.strictObject({
  /** The order of day and month, as a pattern of `date-fns`: one the column's profile names. */
  dateFormat: z.string().max(40).optional(),
  decimal: z.enum(['.', ',']).optional(),
  /** The sign between the groups of digits. */
  thousands: z.enum([' ', '.', ',', "'"]).optional(),
  currency: z
    .union([z.strictObject({ fixed: text }), z.strictObject({ column: z.string().min(1) })])
    .optional(),
  /** Of telephone numbers without a country code, in two letters. */
  country: text.optional(),
  zone: text.optional(),
  trueValues: words.optional(),
  falseValues: words.optional(),
  /** What stands between the choices of a cell. */
  separator: z.string().max(10).optional(),
  reference: z
    .strictObject({
      table: z.string(),
      by: z.union([z.literal('sourceId'), z.strictObject({ column: z.string().min(1) })]),
    })
    .optional(),
});

const NEW_FIELD_TYPES = [
  'text',
  'longText',
  'number',
  'money',
  'date',
  'dateTime',
  'boolean',
  'choice',
  'multiChoice',
  'reference',
  'user',
  'email',
  'phone',
  'url',
  'multiReference',
  'attachment',
  'orgUnit',
] as const satisfies readonly TargetType['fields'][number]['type'][];
/** What a column is to fill: `to` of a field of the plan. */
const toSchema = z.union([
  z.strictObject({ fieldKey: z.string().min(1) }),
  z.strictObject({
    newField: z.strictObject({
      key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
      type: z.enum(NEW_FIELD_TYPES),
      label: z.string().min(1).max(200),
    }),
  }),
  z.strictObject({ system: z.literal('ownerId') }),
]);

const ofTable = z.strictObject({
  projectId: z.string(),
  expectedVersion: count.min(0),
  table: z.string(),
});
const suggested = z.object({
  /** The version of the plan it was held against: `expectedVersion`. */
  planVersion: count,
  /**
   * What stays open when the answer is saved as it is, in the form `open` of `save` takes it. Of a
   * whole table every question of it; of a column none with a `field`, else that it has no place.
   */
  open: z.array(openSchema),
  /**
   * Whether every row of the tables it goes by was read. If not: values further down may read
   * otherwise, choices among them become new options, the source's own id is the one the plan had or
   * none, and a reference is as the person said it, not as the rows show it.
   */
  isWhole: z.boolean(),
});
const objectSchema = z.looseObject({ source: z.string() }) as unknown as z.ZodType<PlanObject>;
const fieldSchema = z.looseObject({
  transform: z.looseObject({}),
}) as unknown as z.ZodType<PlanField>;
export const intakeSuggestOutputSchema = z.union([
  /** The table as records of the type, in the place of what the plan makes of it. */
  suggested.extend({ object: objectSchema }),
  /** The one field of the column; nothing else of the plan is in it. */
  suggested.extend({ field: fieldSchema }),
  /** The person has to say this first, in `answers`; `options`: what stands between the choices. */
  suggested.extend({ ask: z.enum(INTAKE_ASK_CODES) }),
  /** The column cannot fill the field, whatever is said. */
  suggested.extend({ cannot: z.enum(INTAKE_CANNOT_CODES) }),
]);

export const plan = {
  get: procedure({ ...member, effect: 'read' })
    .input(byProject)
    .output(intakePlanOutputSchema),
  /**
   * Starts a run (kind `propose`) in which fixed rules make a complete plan of every table that can
   * be imported, in the place of the version `expectedVersion`, and answers it; how far it is
   * answers `intake.runs.get`. While one is active every call answers that same run. Until it is
   * `done` the earlier plan stays, and it stays for good when the run fails or is cancelled. It fails
   * as `too_wide` when so many columns could not be compared in time (`counts.tooWide`),
   * `nothing_staged` when no table is left, `no_access` when the person is no member any more.
   * `CONFLICT`: `project_closed`, `project_removing`, `run_active` while a run of another kind is
   * queued, running or paused, `version` when another plan was saved meanwhile, `nothing_staged`
   * when no table can be imported.
   *
   * With `goOn: true` no run starts and the rules do not run: the model is asked once about what they
   * left open, for a few tables, and the plan is answered. The caller repeats with the `planVersion` of
   * the answer until `stillToAsk` is empty; a person who stops half-way keeps a complete plan. What of
   * the file may leave is the setting `ai.sends` of the workspace; `useAi: false` only makes it less:
   * nothing. When the model fails the plan stays, and that is no refusal. What a person settled with
   * `save` stays as they left it, whatever the model says: `dropped` tells it once a turn. A new run of
   * the rules, once it is `done`, starts anew and nothing is settled any more. `CONFLICT` as above, but
   * `run_active` for every active run, `version` also when a plan was saved or a file read while the
   * model was asked, and `no_plan` before the rules proposed one for the tables as they are now.
   */
  propose: procedure({ ...member, effect: 'change' })
    .input(
      z.union([
        byProject.extend({
          expectedVersion: count.min(0),
          goOn: z.literal(true),
          useAi: z.boolean(),
        }),
        byProject.extend({
          expectedVersion: count.min(0),
          goOn: z.literal(false).optional(),
          useAi: z.boolean().optional(),
        }),
      ]),
    )
    .output(z.union([intakeProposeOutputSchema, intakePlanTurnOutputSchema])),
  /**
   * Saves a plan in the place of the one with the version `expectedVersion`; a preview made before
   * counts no more. `CONFLICT`: `project_closed`, `project_removing`, `run_active` while a run of the
   * project is queued, running or paused, `version` when another plan was saved meanwhile.
   * `VALIDATION`: every issue of level `error`, and nothing is saved.
   *
   * `checked` names the columns the person looked at: each leaves `checks`, and the guessed order of its
   * day and month (`date_order` in `open`) is agreed to. With `column` null it names a table: its type
   * is agreed to, and one without a type is left out on purpose, so that the model is not asked about it
   * any more; nor is it about a table the save takes out. A name that stands nowhere is passed over.
   *
   * `open` names what the save leaves open, in the form of `open` of the answer: `type_unknown` of a
   * table without a type, `date_order` of a column a date is read from, `column_unmatched` or
   * `reference_unresolved` of one that is not used. Each is of a table or column the save changes, of a
   * table whose type it changes any column, or is open already and may be tried once more; anything else
   * is `VALIDATION` `unknown_open` with the path `open.<n>`, and nothing is saved. They join `open`, the
   * model may be asked about their tables again, and none is settled, also when it was before, but for a
   * `date_order` whose column is in `checked`, and a table left out by `checked`, which stays left out.
   * With the type of a table go the columns that were settled with it (`withType` of the answer).
   *
   * What the save changes of a column or table, and every column in `checked`, is settled by the person:
   * no later turn of the model changes it. Also what is not in the plan any more: a column left out, a
   * table taken out. A plan saved as it was settles nothing. A person may change it again at any time.
   * Who gives a table another type settles that type and what the plan then makes of its columns; a
   * column that only lost its field with the old type is not settled, unless `checked` names it.
   *
   * **New fields nobody settled.** A column whose only field is a new one, and which does not stand in
   * `settled`, is in no question, but the model is asked about it too. `open` may name it as
   * `column_unmatched` when the save changes nothing of it: its table may be asked about again from its
   * first column on, the item does not join `open`, and nothing is settled by it. What may still be
   * asked is emptied by a save that leaves nothing open and no such column in a table still on the
   * list; and by the one that answers the last question of `open`, unless it asks for another try.
   */
  save: procedure({ ...member, effect: 'change' })
    .input(
      byProject.extend({
        expectedVersion: count.min(0),
        plan: planSchema,
        checked: z
          .array(z.object({ table: z.string(), column: z.string().nullable() }))
          .max(INTAKE_CHECKED_MAX)
          .optional(),
        open: z.array(openInputSchema).max(INTAKE_CHECKED_MAX).optional(),
      }),
    )
    .output(intakePlanOutputSchema),
  /**
   * Works out how a table is read as records of a type (`typeKey`), or one column of a table of the
   * plan for the field `to`, from the rows as they were read. It saves nothing and asks no model: the
   * caller puts the answer into the plan and saves that.
   *
   * A column has one of three answers: the `field`; `ask`, what the person has to say first, given in
   * `answers` of the next call; or `cannot`. What they said goes before what the cells show, but the
   * cells judge it: an order of day and month, a sign or a currency they rule out is asked again. So is a
   * reference that would close a circle, or to a table that is not there or becomes another type. The key
   * of a new field comes back as it was given.
   *
   * `NOT_FOUND`: no such project of the person, or no such table in it. `CONFLICT` as `save`, then
   * `object_stale` for a table whose file was removed, and for a column `no_plan` when the plan does not
   * have its table. `VALIDATION`: `unknown_column`, `unknown_type`, `unknown_field` (one the person may
   * not know of is answered so too), `field_not_writable`, `invalid` for a time zone that is none, and
   * `too_wide` when so many columns cannot be compared within a request.
   */
  suggest: procedure({ ...member, effect: 'read' })
    .input(
      z.union([
        ofTable.extend({ typeKey: z.string() }),
        ofTable.extend({
          column: z.string(),
          to: toSchema,
          answers: answersSchema.optional(),
        }),
      ]),
    )
    .output(intakeSuggestOutputSchema),
};
