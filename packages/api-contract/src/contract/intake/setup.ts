// `intake.setup.*`: what the workspace lacks for a plan, item by item, each with a proposal
// (docs/design/part-40-settings.md sections 4.3 and 5.1; autobuild/SPEC.md Q40.518). A set-up belongs
// to the person who made the project, as the project does. Nothing here changes the configuration of
// the workspace. The labels are names of the customer's old system: text, cleaned and cut.
import { z } from 'zod';
import { procedure } from '../../meta.ts';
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
   * How many things have no place: wrong or unplaced ones of the old system, and what the plan needs in
   * a record type or field the person may not import into.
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
  /** Whether a settled set-up can be taken back, to which version, and by which step next. */
  undo: z.object({
    possible: z.boolean(),
    toVersion: count.nullable(),
    next: z.enum(['rollback', 'revert']).nullable(),
    reason: z.enum(['later_version', 'records_stand']).optional(),
  }),
});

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
   * `CONFLICT`: `project_closed`, `project_removing`, `run_active` while a run of the project is queued,
   * running or paused, `version` when the plan is another one, `no_plan`, `already_settled` when the
   * set-up is settled and the plan needs nothing new.
   */
  propose: procedure({ ...member, effect: 'change' })
    .input(byProject.extend({ planVersion: count.min(0) }))
    .output(intakeSetupViewSchema),
};
