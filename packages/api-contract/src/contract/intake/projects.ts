// `intake.projects.*` and `intake.runs.*`: import projects and their runs
// (docs/design/part-40-core.md sections 4.2 and 4.3). No answer holds a run's `cursor` or
// `progress`, a value of a staged row or the account of a connected source.
import { z } from 'zod';
import { procedure } from '../../meta.ts';

/** Every procedure of the intake: any member of a workspace with the module. */
export const member = { feature: 'intake.core', scope: 'tenant' } as const;

/** The projects of one page of `intake.projects.list`. */
export const INTAKE_PROJECTS_LIMIT_DEFAULT = 25;
export const INTAKE_PROJECTS_LIMIT_MAX = 100;
export const INTAKE_PROJECT_NAME_MAX = 100;

/** What an imported record may set off; nothing unless the project says so (C7). */
export const intakeNoiseKindSchema = z.enum([
  'workflows',
  'notifications',
  'webhooks',
  'integrations',
  'ai',
]);
export const intakeProjectStateSchema = z.enum(['open', 'closed', 'removing']);
export const intakeRunKindSchema = z.enum([
  'collect',
  'preview',
  'load',
  'changes',
  'undo',
  'extract',
  'people',
  'files',
  'propose',
]);
export const intakeRunStateSchema = z.enum([
  'queued',
  'running',
  'paused',
  'done',
  'failed',
  'cancelled',
]);

/** The options of a project; a member left out of an input keeps its value. */
export const intakeOptionsInputSchema = z.object({
  /** Two capital letters (ISO 3166); for phone numbers without a country. */
  defaultCountry: z.string().optional(),
  /** ISO 4217. */
  defaultCurrency: z.string().optional(),
  /** An IANA time zone; without one the workspace's counts, else UTC. */
  zone: z.string().optional(),
  setsOff: z.array(intakeNoiseKindSchema).optional(),
  /** What happens to a linked record somebody changed here since the last import. */
  onChangedHere: z.enum(['skip', 'overwrite']).optional(),
});
export const intakeOptionsSchema = intakeOptionsInputSchema.required({
  setsOff: true,
  onChangedHere: true,
});

const count = z.number().int();
/** The numbers of a run: names of tables and columns, numbers and codes, never a value of a row. */
export const intakeCountsSchema = z.object({
  /** By the key of the table. */
  objects: z.record(
    z.string(),
    z.object({
      rows: count,
      create: count,
      update: count,
      unchanged: count,
      skip: count,
      created: count,
      updated: count,
      skipped: count,
      /** The code of a skip, and its rows. */
      reasons: z.record(z.string(), count),
      /** The code of a dropped value, and its values. */
      issues: z.record(z.string(), count),
      identicalRows: count,
      /** Only of a preview: the key of a field, and how many updates would empty it. */
      clears: z.record(z.string(), count).optional(),
    }),
  ),
  /** Sums of money in whole minor units. */
  totals: z.array(
    z.object({
      object: z.string(),
      fieldKey: z.string(),
      currency: z.string(),
      source: z.number(),
      written: z.number().nullable(),
    }),
  ),
  /** What of the source has no place here. */
  noHome: z.object({
    objects: z.array(
      z.object({ object: z.string(), rows: count, reason: z.enum(['not_in_plan', 'needs_new']) }),
    ),
    columns: z.array(
      z.object({
        object: z.string(),
        column: z.string(),
        filled: count,
        reason: z.enum(['not_in_plan', 'needs_new']),
      }),
    ),
    options: z.array(
      z.object({ object: z.string(), column: z.string(), distinct: count, count: count }),
    ),
  }),
  undo: z.object({ removed: count, restored: count, kept: z.record(z.string(), count) }).optional(),
  /**
   * Only of a proposal that failed as `too_wide`: the tables, all their columns, and the fields of
   * the record types they were held against. Fewer tables in one project are proposed.
   */
  tooWide: z.object({ tables: count, headers: count, targetFields: count }).optional(),
});

/**
 * The tables whose rows a `collect` put others in place of; none for every other kind of run.
 * `count` is the number of all, `tables` names the first 200.
 */
export const intakeReplacedSchema = z.object({
  count,
  tables: z.array(
    z.object({
      /** The key of the table, which it keeps; `intake.projects.get` tells what it is called now. */
      table: z.string(),
      /** `signature`: the same columns; `file_name`: other columns in a file of the same name. */
      by: z.enum(['signature', 'file_name']),
      /** Its rows before the run; 0 when they counted no more, for example after its file was removed. */
      rowsBefore: count,
      /** Its rows from the run; 0 until they are read to their end, and when their file failed. */
      rowsAfter: count,
    }),
  ),
});

export const intakeRunSchema = z.object({
  id: z.string(),
  kind: intakeRunKindSchema,
  state: intakeRunStateSchema,
  /** The step the run stands at, a code. */
  phase: z.string(),
  done: count,
  total: count,
  counts: intakeCountsSchema,
  replaced: intakeReplacedSchema,
  errorCode: z.string().nullable(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  undoneByRunId: z.string().nullable(),
});

/** A run in the list of projects. */
export const intakeRunBriefSchema = intakeRunSchema.pick({
  id: true,
  kind: true,
  state: true,
  errorCode: true,
  createdAt: true,
  finishedAt: true,
});

/** An uploaded file. */
export const intakeSourceSchema = z.object({
  id: z.string(),
  name: z.string(),
  size: z.number(),
  state: z.enum(['uploading', 'uploaded', 'staged', 'failed']),
  errorCode: z.string().nullable(),
  /** What the reader of the file has to say (part design 14.2, `ReadNotice`). */
  notices: z.array(
    z.object({
      table: z.string().optional(),
      code: z.string(),
      count: z.number().optional(),
      detail: z.string().optional(),
    }),
  ),
  createdAt: z.string(),
});

/** A table found in the sources; only a `ready` one is proposed, previewed and loaded. */
export const intakeObjectSchema = z.object({
  key: z.string(),
  name: z.string(),
  columns: z.array(z.string()),
  rows: count,
  state: z.enum(['staging', 'ready', 'stale']),
});

export const intakeProjectSchema = z.object({
  id: z.string(),
  name: z.string(),
  state: intakeProjectStateSchema,
  sourceKind: z.enum(['files', 'connector']),
  options: intakeOptionsSchema,
  planVersion: count,
  createdAt: z.string(),
  touchedAt: z.string(),
  sources: z.array(intakeSourceSchema),
  objects: z.array(intakeObjectSchema),
  /** The newest 50, newest first. */
  runs: z.array(intakeRunSchema),
});

const byProject = z.object({ projectId: z.string() });
const byRun = byProject.extend({ runId: z.string() });

export const projects = {
  /**
   * `VALIDATION`: `invalid_name` (1 to 100 characters, no control character), `options.<member>`
   * `invalid` or `repeated`, `too_many_projects` (path `projects`: the limit `intake.projects` of
   * open projects in the workspace).
   */
  create: procedure({ ...member, effect: 'change' })
    .input(z.object({ name: z.string(), options: intakeOptionsInputSchema.optional() }))
    .output(z.object({ projectId: z.string() })),
  /** The caller's own projects, the last touched first, without those being removed. */
  list: procedure({ ...member, effect: 'read' })
    .input(
      z.object({
        cursor: z.string().optional(),
        limit: z.number().int().min(1).max(INTAKE_PROJECTS_LIMIT_MAX).optional(),
      }),
    )
    .output(
      z.object({
        projects: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            state: intakeProjectStateSchema,
            createdAt: z.string(),
            touchedAt: z.string(),
            /** The run that is queued, running or paused. */
            activeRun: intakeRunBriefSchema.nullable(),
            /** The newest run that has ended. */
            lastRun: intakeRunBriefSchema.nullable(),
          }),
        ),
        nextCursor: z.string().nullable(),
      }),
    ),
  get: procedure({ ...member, effect: 'read' })
    .input(byProject)
    .output(intakeProjectSchema),
  /**
   * Renames, sets options (merged into those there are) or closes. `CONFLICT`: `run_active` for
   * options and for closing while a run is queued, running or paused; `project_removing`.
   */
  update: procedure({ ...member, effect: 'change' })
    .input(
      byProject.extend({
        name: z.string().optional(),
        options: intakeOptionsInputSchema.optional(),
        state: z.literal('closed').optional(),
      }),
    )
    .output(intakeProjectSchema),
  /** Takes the project away; the imported records stay. `CONFLICT` `run_active`. */
  remove: procedure({ ...member, effect: 'change' })
    .input(byProject)
    .output(z.object({ state: z.literal('removing') })),
};

export const runs = {
  get: procedure({ ...member, effect: 'read' })
    .input(byRun)
    .output(intakeRunSchema),
  /**
   * Stops a run: a queued or running one is asked to end at its next slice, a paused one ends at
   * once, a finished one is answered as it is.
   */
  cancel: procedure({ ...member, effect: 'change' })
    .input(byRun)
    .output(intakeRunSchema),
};
