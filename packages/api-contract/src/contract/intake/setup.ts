// `intake.setup.*`: what the workspace lacks for a plan, item by item, each with a proposal
// (docs/design/part-40-settings.md sections 4.3 and 5.1; autobuild/SPEC.md Q40.518 to Q40.522). A set-up belongs
// to the person who made the project, as the project does. Nothing here changes the configuration of
// the workspace. The labels are names of the customer's old system: text, cleaned and cut.
import { DRAFT_OPS_MAX } from '@erp/config';
import { z } from 'zod';
import { procedure } from '../../meta.ts';
import { draftOpSchema } from '../../schemas/config.ts';
import { member } from './projects.ts';

/** The most items of a set-up, as the table holds them; a further round brings the rest. */
export const INTAKE_SETUP_ITEMS_MAX = 500;

const count = z.number().int();

/** One thing the plan or the old system asks for, with what is proposed or chosen for it. */
export const intakeSetupItemSchema = z.object({
  /** Stays the same in every proposal for as long as the plan asks for the thing. */
  key: z.string(),
  kind: z.enum(['type', 'field', 'options', 'look']),
  /** The item of the new record type a field belongs to. */
  parent: z.string().optional(),
  label: z.string(),
  /** The type of the field, the options that would be added, or the plural of a record type. */
  detail: z.string(),
  /** The id the object gets when it is made. */
  objectId: z.string(),
  /** By what a row holds for an option: the id it has or gets. */
  optionIds: z.record(z.string(), z.string()).optional(),
  /**
   * By the keys of `optionIds` the options the item adds that the old system gave no name for, only an id:
   * null while the name is open, else what the person called it. There are none in a table of a file: what
   * stands there is the name, digits as well. `detail` does not list them while they are open.
   */
  optionNames: z.record(z.string(), z.string().nullable()).optional(),
  /** `create`: make it; `map`: use `mapTo`; `leave`: leave it out. */
  choice: z.enum(['create', 'map', 'leave']),
  mapTo: z.string().optional(),
  /** Where options that are added to a field stand; without it none is added. */
  order: z.enum(['first', 'last']).optional(),
  notes: z.array(
    z.enum([
      'other_type_exists',
      'too_many_options',
      'became_text',
      'shared_stage',
      // An option it adds has no name yet: see `optionNames`.
      'names_open',
      // The person who applies it needs the grant `customize`.
      'needs_roles_grant',
    ]),
  ),
});

/** Why an item cannot be applied as it is: the item's key and a code, and nothing of the workspace. */
export const intakeSetupProblemSchema = z.object({
  key: z.string(),
  code: z.enum([
    'unknown_item',
    'unknown_type',
    'parent_left',
    'target_left',
    'not_fitting',
    'too_many_options',
    'stale',
    'names_open',
    'id_taken',
    'too_large',
  ]),
});

export const intakeSetupViewSchema = z.object({
  /** A new one with every write. */
  revision: z.string(),
  state: z.enum(['proposed', 'settled']),
  /** The version of the plan the proposal was made for. */
  planVersion: count,
  /** Whether that is still the version of the plan; if not, propose again: ids and choices stay. */
  current: z.boolean(),
  items: z.array(intakeSetupItemSchema).max(INTAKE_SETUP_ITEMS_MAX),
  /** The name shown and the logo the workspace is to get. */
  look: z.object({ appName: z.string().optional(), logoFileId: z.string().optional() }).nullable(),
  problems: z.array(intakeSetupProblemSchema).max(INTAKE_SETUP_ITEMS_MAX),
  /** How many things had no room; they come in a further round, once these are settled. */
  more: count,
  /**
   * How many things have no place: wrong or unplaced ones of the old system, options for which a field has
   * no room, and what the plan needs in a record type or field the person may not import into.
   */
  passedOver: count,
  /**
   * What the person may have made: `create` fields and options; `roles` new record types as well,
   * which change roles too; `look` the name and the logo. Where it is false an item can be mapped or
   * left out.
   */
  may: z.object({ create: z.boolean(), roles: z.boolean(), look: z.boolean() }),
  /** What an old system knows of a company and the import has no place for yet. */
  settings: z.array(
    z.object({
      key: z.enum(['address', 'language', 'fiscalYear']),
      code: z.literal('no_setting_yet'),
    }),
  ),
  /**
   * Whether the last settled round can be taken back, whatever `state` says, and by which step next:
   * `rollback`: `builder.rollback` with `toVersion` and `expectedVersion`, the version that is published now:
   * what a colleague publishes before that call is then not undone unseen (`CONFLICT` `stale_base`). Of any
   * other step both are null. `revert`: `intake.setup.revert`, as nothing the round made is published any
   * more, whoever took it away. `reason` says why not: `records_stand` while
   * records of a load of this project may be there: undo the load first. `records_kept` when the load was
   * undone, but that undo kept records, or does not say whether it did: it stays so, also once somebody
   * deletes them, for nothing here asks whether they are still there. A person can then delete them by hand,
   * remove in the builder what the set-up made, and begin again with a new project. `later_version` when something else was published
   * since, or with the round. No reason: no round is settled.
   */
  undo: z.object({
    possible: z.boolean(),
    toVersion: count.nullable(),
    expectedVersion: count.nullable(),
    next: z.enum(['rollback', 'revert']).nullable(),
    reason: z.enum(['later_version', 'records_stand', 'records_kept']).optional(),
  }),
});

/** What a person sets for one item. */
export const intakeSetupChoiceSchema = z.object({
  /** The item's. */
  key: z.string(),
  choice: z.enum(['create', 'map', 'leave']),
  /** Of `map`: the id of the record type, field or theme to use. */
  mapTo: z.string().optional(),
  /**
   * What a new record type or field is called; cleaned and cut. Without a text the item keeps its label,
   * and so do items of the kinds `options` and `look`.
   */
  label: z.string().optional(),
  /**
   * Names for options, by the keys of the item's `optionNames`; cleaned and cut, and an empty one changes
   * nothing. The name of an option the field has, or of another one of the item, uses that one.
   */
  optionNames: z.record(z.string(), z.string()).optional(),
  /** Where the options stand that are added to an existing field; a `map` without it adds none. */
  order: z.enum(['first', 'last']).optional(),
});

/** What `ops` answers; its procedure says when. */
export const intakeSetupOpsSchema = z.union([
  z.object({
    state: z.literal('ready'),
    /** What `builder.publish` takes. */
    baseVersion: count,
    /** What the first `builder.draftApply` takes; each answer has the `rev` of the next. */
    expectedRev: count,
    /** Each the `ops` of one `builder.draftApply`, in this order. */
    batches: z.array(z.array(draftOpSchema).min(1).max(DRAFT_OPS_MAX)).min(1),
  }),
  z.object({ state: z.literal('nothing') }),
  z.object({
    state: z.literal('not_allowed'),
    /** The keys that are lacking; both lists are empty where only a preview stands in the way. */
    missing: z.object({ features: z.array(z.string()), grants: z.array(z.string()) }),
  }),
  z.object({
    state: z.literal('not_ready'),
    problems: z.array(intakeSetupProblemSchema).min(1).max(INTAKE_SETUP_ITEMS_MAX),
  }),
  z.object({ state: z.literal('draft_open'), own: z.literal(false) }),
  z.object({
    state: z.literal('draft_open'),
    own: z.literal(true),
    /** What `builder.draftDiscard` takes. */
    expectedRev: count,
  }),
]);

const byProject = z.object({ projectId: z.string() });

export const setup = {
  /** The set-up as it stands; null before the first proposal. */
  get: procedure({ ...member, effect: 'read' })
    .input(byProject)
    .output(intakeSetupViewSchema.nullable()),
  /**
   * Proposes, for each thing the plan of version `planVersion` needs and the workspace lacks, to make
   * it or to use what is there. Only what the person sees and may write is used, and nothing tells of
   * the rest: a hidden or read-only field of the same name is no target, and its item says `create`.
   * A new proposal takes the place of the last one: an item with an equal key keeps its ids, its label
   * and what the person chose, and the look stays. A plan that needs nothing gives no items.
   *
   * A record type or field that somebody published since the last write is used and not made a second time,
   * also where the person had chosen `create`: the item says `map`, and a further `create` makes one beside
   * it. An option takes the name the platform has for it by now, but for one the person named.
   *
   * `CONFLICT`: `project_closed`, `project_removing`, `run_active` while a run of the project is queued,
   * running or paused, `version` when the plan is another one, `no_plan`, `already_settled` when the
   * set-up is settled and the plan needs nothing new.
   */
  propose: procedure({ ...member, effect: 'change' })
    .input(byProject.extend({ planVersion: count.min(0) }))
    .output(intakeSetupViewSchema),
  /**
   * Stores what the person chose for items of the set-up with the revision `expectedRevision`, all of it
   * or nothing. An item no choice names keeps what was chosen before, else it is matched again. A person
   * who may not have fields and options made (`may.create`) can map to a field, but adds no option to it:
   * `order` is not kept. What somebody published meanwhile is used as by `propose`, whatever is chosen.
   *
   * `look` is the name shown and the logo, in the place of the one there was; `null` takes it away, and
   * left out it stays. It is an item of kind `look`. When there is no room for it, the last items nobody
   * chose wait for a further round and count in `more`.
   *
   * `CONFLICT`: `project_closed`, `project_removing`, `run_active`, `version` when the set-up has another
   * revision or the plan changed since, `already_settled`.
   * `VALIDATION`: at `choices.<n>` `unknown_item`; `unknown_option` for a name of an option that is not in
   * `optionNames`; `parent_left` for a field whose new record type is left out; `not_fitting` for a target
   * that the person does not see or may not import into, that stands nowhere, whose type does not fit, or
   * that another column of the same table fills: one answer for all. At `choices` `too_many` when the names
   * have no room beside what is chosen. At `look` `required` when nothing is left of it, `too_many` when
   * every item is chosen; at `look.logoFileId` `unknown_file` for anything but a logo
   * `builder.themeUpload` stored.
   */
  save: procedure({ ...member, effect: 'change' })
    .input(
      byProject.extend({
        expectedRevision: z.string(),
        choices: z
          .array(intakeSetupChoiceSchema)
          .max(INTAKE_SETUP_ITEMS_MAX)
          .refine((choices) => new Set(choices.map(({ key }) => key)).size === choices.length, {
            message: 'repeated',
          }),
        look: z
          .object({ appName: z.string().optional(), logoFileId: z.string().optional() })
          .nullable()
          .optional(),
      }),
    )
    .output(intakeSetupViewSchema),
  /**
   * The operations of the builder that make what the set-up with the revision `expectedRevision` asks
   * for. It changes nothing, and the same call gives equal batches. The client applies them with the
   * builder's own procedures, which check every right again:
   *
   * 1. `builder.draftApply` batch by batch, the first with `expectedRev`, each next one with the `rev` of
   *    the answer before;
   * 2. `builder.publish` with `baseVersion` and the last `rev`;
   * 3. then settle the set-up. When publishing is refused, show the issues and offer
   *    `builder.draftDiscard`: the import has changed nothing.
   *
   * The other states, the first that holds:
   * - `not_allowed`: the features or grants in `missing` are lacking, or the call is a preview. Nothing in
   *   it tells of the draft.
   * - `not_ready`: items have problems; propose again or choose otherwise. `names_open`: name the options
   *   that are null in `optionNames`, or leave the item out. `stale` also when a record type, field or
   *   option of that name was published since: propose again, and that one is used; of one the person does
   *   not see nothing is said, and the item makes its own, as in a proposal. `id_taken` also when a new
   *   record type was published and taken back before the set-up was settled: propose again.
   * - `nothing`: all of it is published, mapped or left out.
   * - `draft_open`: the workspace's one draft is open; it is never touched here. `own`: it is this person's
   *   and holds nothing but a first part of these operations, as after a cut; it can be discarded with
   *   `builder.draftDiscard` and `expectedRev`, then ask again. Of any other draft no more is told.
   *
   * `CONFLICT`: `version` when the set-up has another revision or the plan changed since, or when
   * versions are being published meanwhile; `already_settled`.
   */
  ops: procedure({ ...member, effect: 'read' })
    .input(byProject.extend({ expectedRevision: z.string() }))
    .output(intakeSetupOpsSchema),
  /**
   * After the client published: puts the real record types, fields and options in the place of the new
   * ones of the plan, all or nothing, and answers the plan's new version. The published configuration is
   * read, never a draft. What an item leaves out stays new in the plan, and the load leaves it out. A
   * preview made before counts no more. The set-up is `settled` then. A repeat, also with the revision
   * of before, answers the same version for as long as the plan stays as it is, and writes nothing.
   *
   * `CONFLICT`: `project_closed`, `project_removing`, `run_active`; `version` when the set-up has another
   * revision or the plan changed since; `not_published` with the keys of the items in `fields` whose
   * object, or one of whose options, is not published or not to be used by this person: publish, or
   * choose otherwise, and settle again. `VALIDATION` with the plan's issues when the plan does not hold
   * any more, for example because a file was removed.
   */
  settle: procedure({ ...member, effect: 'change' })
    .input(byProject.extend({ expectedRevision: z.string() }))
    .output(z.object({ planVersion: count })),
  /**
   * Takes the last settled round back, after `builder.rollback`: the plan of before it is the plan again,
   * as a new version, and later edits of the plan are lost. The set-up is `proposed` for that plan, made
   * anew with what the person chose and the look; every id is a new one, for publishing refuses one that
   * an older version held.
   *
   * What a client does: `get`; at `undo.next` `rollback` call `builder.rollback` with
   * `toVersion` and `expectedVersion`, at `revert` this; after each call, whatever it answered (`stale_base`
   * too: somebody published in between), `get` again; at null it is finished, or `reason`
   * is to be shown. So a repeat that is answered `nothing_settled` is finished too.
   *
   * `CONFLICT`, in this order: `nothing_settled` when no settled round is left; `project_closed`,
   * `project_removing`; `version` when the set-up has another revision; `run_active`; `records_stand`
   * or `records_kept`, as in `undo`; `still_published` with the keys of the items in `fields` of which
   * something is published. `VALIDATION`
   * with the issues of the plan of before when it does not hold any more, for example because a file was
   * removed or read again: nothing changes then; save a new plan with `intake.plan.save`, and `propose`
   * begins a new round from it.
   *
   * What is known to have been made are the objects and options that were not published when the set-up
   * was last proposed or saved, and every object with an id of its own. When the person proposed again
   * between publishing and settling, the options added to fields that existed before and the look are not
   * among them: the versions of the configuration tell when they came, not whether this set-up or a person
   * put them there. `builder.rollback` takes them away with the rest; where nothing else was made, `next`
   * is `revert` at once and they stay.
   */
  revert: procedure({ ...member, effect: 'change' })
    .input(byProject.extend({ expectedRevision: z.string() }))
    .output(z.object({ planVersion: count })),
};
