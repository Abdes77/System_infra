// `automations.*` of the staff contract (track TSI1, autobuild/archive/TSI1/steps/TSI1-contract.md section F):
// what the platform does by itself, the versions each automation has, what happened to them, and
// the switches of staff. The shapes of parts, limits and figures are those of `AutomationDef` in
// `@erp/automations`. No answer holds tenant data but the id and name in `tenantSwitches`. A
// refusal is `VALIDATION` with `issues` (a problem of a content has the path `content.<part>`),
// `NOT_FOUND`, or `CONFLICT` with a `reason`: `stale`, `already_in_use`, `not_used_before`,
// `needs_confirm`, `other_format`.
import { z } from 'zod';
import { adminProcedure } from './meta.ts';

/** The largest number the database holds in these columns (`int`). */
const MOST = 2 ** 31 - 1;
const versionNumber = z.number().int().min(1).max(MOST);
const rev = z.number().int().min(0).max(MOST);
const page = {
  /** The `nextCursor` of the page before. */
  cursor: z.string().optional(),
  /** 50 when absent. */
  limit: z.number().int().min(1).max(100).optional(),
};

export const automationSwitchSchema = z.object({
  /** Nothing new is tried. */
  freeze: z.boolean(),
  /** Every run uses the version of the code. */
  base: z.boolean(),
  /** To be sent back with the next change; 0 when nothing is stored. */
  rev: z.number().int(),
  setBy: z.string().nullable(),
  setByName: z.string().nullable(),
  at: z.string().nullable(),
});
export type AutomationSwitch = z.infer<typeof automationSwitchSchema>;

export const automationVersionHeadSchema = z.object({
  number: z.number().int(),
  origin: z.enum(['code', 'improver', 'staff']),
  state: z.enum([
    'written',
    'checking',
    'refused',
    'ready',
    'trial',
    'in_use',
    'kept',
    'returned',
    'no_better',
    'undecided',
    'waits_for_staff',
  ]),
  /** Replaced by staff: no deployment brings it back by itself. */
  setAside: z.boolean(),
  /** The version it was written from. */
  parent: z.number().int().nullable(),
  /** Versions of different formats have different parts. */
  format: z.number().int(),
  sha256: z.string(),
  createdBy: z.string().nullable(),
  createdByName: z.string().nullable(),
  createdAt: z.string(),
});
export type AutomationVersionHead = z.infer<typeof automationVersionHeadSchema>;

const texts = z.array(z.string()).readonly();
export const automationPartValueSchema = z.union([z.string(), z.number(), z.boolean(), texts]);
export type AutomationPartValue = z.infer<typeof automationPartValueSchema>;

export const automationVersionSchema = automationVersionHeadSchema.extend({
  content: z.record(z.string(), automationPartValueSchema),
});
export type AutomationVersion = z.infer<typeof automationVersionSchema>;

const part = { key: z.string(), purpose: z.string() };
export const automationPartSchema = z.discriminatedUnion('kind', [
  z.object({
    ...part,
    kind: z.literal('text'),
    maxChars: z.number().int(),
    placeholders: texts.optional(),
  }),
  z.object({
    ...part,
    kind: z.literal('texts'),
    maxItems: z.number().int(),
    maxChars: z.number().int(),
  }),
  z.object({
    ...part,
    kind: z.literal('number'),
    min: z.number(),
    max: z.number(),
    decimals: z.number().int(),
  }),
  z.object({ ...part, kind: z.literal('choice'), of: texts }),
  z.object({ ...part, kind: z.literal('switch') }),
]);
export type AutomationPart = z.infer<typeof automationPartSchema>;

export const automationLimitSchema = z.object({
  code: z.string(),
  kind: z.enum(['never', 'output', 'most']),
  act: z.string(),
  fact: z.string(),
  op: z.enum(['is', 'in', 'below', 'at_most']),
  why: z.string().optional(),
  value: z.union([
    z.object({ fixed: automationPartValueSchema }),
    z.object({ staff: z.literal(true) }),
  ]),
});

export const automationFigureSchema = z.object({
  key: z.string(),
  type: z.enum(['share', 'ratio', 'grade']),
  better: z.enum(['more', 'less']),
  /** Hours after the unit began at which it counts as finished. */
  after: z.number(),
  names: z.literal('winner').optional(),
  early: z.literal(true).optional(),
});

export const automationSummarySchema = z.object({
  key: z.string(),
  /** This build has the definition; without it the automation can be read, not written. */
  inCode: z.boolean(),
  /** The tick has made its base a version. */
  registered: z.boolean(),
  inUse: automationVersionHeadSchema.nullable(),
  previous: automationVersionHeadSchema.nullable(),
  /** The version in use holds the text of this build. */
  isBase: z.boolean(),
  /** What holds now: the switch for all, or the one of this automation. */
  freeze: z.boolean(),
  base: z.boolean(),
  /** The switch of this automation alone. */
  switch: automationSwitchSchema,
  replacedAt: z.string().nullable(),
  /** To be sent with `putBack`; 0 when it is not registered. */
  rev: z.number().int(),
  lastEvent: z
    .object({
      event: z.string(),
      number: z.number().int().nullable(),
      at: z.string(),
      staffName: z.string().nullable(),
    })
    .nullable(),
});
export type AutomationSummary = z.infer<typeof automationSummarySchema>;

export const automationDetailSchema = automationSummarySchema.extend({
  /** What one run is about; null and empty lists below when this build has no definition. */
  unit: z.enum(['case', 'tenant']).nullable(),
  parts: z.array(automationPartSchema).readonly(),
  limits: z.array(automationLimitSchema).readonly(),
  figures: z.array(automationFigureSchema).readonly(),
  acts: texts,
  /** Null: there is no version yet. */
  version: automationVersionSchema.nullable(),
  /** Tenants with a switch of their own that is on, for this automation or for all. */
  tenantsSwitched: z.number().int(),
});
export type AutomationDetail = z.infer<typeof automationDetailSchema>;

export const automationEventSchema = z.object({
  id: z.string(),
  /** Empty: about all automations. */
  key: z.string(),
  /** Of a move: the version that came into use; `from` is the one that was left. */
  number: z.number().int().nullable(),
  from: z.number().int().nullable(),
  event: z.string(),
  code: z.string().nullable(),
  reason: z.string().nullable(),
  /** Of a switch: `all`, `automation` or `tenant`. Which tenant stands in the audit log only. */
  scope: z.string().nullable(),
  staffId: z.string().nullable(),
  staffName: z.string().nullable(),
  at: z.string(),
});
export type AutomationEvent = z.infer<typeof automationEventSchema>;

export const automations = {
  /** Every automation of this build and of the table, by key; also before the first tick ran. */
  list: adminProcedure('automations.read').output(
    z.object({ all: automationSwitchSchema, items: z.array(automationSummarySchema) }),
  ),
  /**
   * The switches of one tenant: one for key `''` (every automation) and one for every key of
   * `list`, also where nothing is stored. An unknown or closed tenant is `NOT_FOUND`.
   */
  tenantSwitches: adminProcedure('automations.read')
    .input(z.object({ tenantId: z.string() }))
    .output(
      z.object({
        tenant: z.object({ id: z.string(), name: z.string() }),
        items: z.array(automationSwitchSchema.extend({ key: z.string() })),
      }),
    ),
  /** One automation with one version: `number`, else the one in use, else the newest. */
  get: adminProcedure('automations.read')
    .input(z.object({ key: z.string(), number: versionNumber.optional() }))
    .output(automationDetailSchema),
  /** The versions without their contents, newest first. */
  versions: adminProcedure('automations.read')
    .input(z.object({ key: z.string(), ...page }))
    .output(
      z.object({ items: z.array(automationVersionHeadSchema), nextCursor: z.string().nullable() }),
    ),
  /**
   * What `number` changes against another version, by default the one in use. `comparable` is false,
   * and `changes` empty, when the two have different parts.
   */
  differences: adminProcedure('automations.read')
    .input(z.object({ key: z.string(), number: versionNumber, against: versionNumber.optional() }))
    .output(
      z.object({
        number: z.number().int(),
        against: z.number().int(),
        comparable: z.boolean(),
        changes: z.array(
          z.object({
            part: z.string(),
            before: automationPartValueSchema,
            after: automationPartValueSchema,
          }),
        ),
      }),
    ),
  /** What happened, newest first; `number` only together with `key`. */
  events: adminProcedure('automations.read')
    .input(z.object({ key: z.string().optional(), number: versionNumber.optional(), ...page }))
    .output(z.object({ items: z.array(automationEventSchema), nextCursor: z.string().nullable() })),
  /**
   * A version of staff's own, written from version `basedOn`. It is not put in use. A content that
   * is there already answers its row with `existed: true`.
   */
  write: adminProcedure('automations.manage')
    .input(
      z.object({
        key: z.string(),
        basedOn: versionNumber,
        content: z.record(z.string(), z.unknown()),
      }),
    )
    .output(automationVersionHeadSchema.extend({ existed: z.boolean() })),
  /**
   * Puts a version in use that was in use before (`kept`, `returned`), or one of the code that
   * staff set aside while it was waiting (`ready`). `reason`: 3 to 500 characters. `CONFLICT`:
   * `stale` when `rev` is not the automation's, `already_in_use`, `not_used_before`,
   * `other_format` when this build cannot run it, `needs_confirm` when a returned version comes
   * without `confirm: true`.
   */
  putBack: adminProcedure('automations.manage')
    .input(
      z.object({
        key: z.string(),
        number: versionNumber,
        rev,
        reason: z.string(),
        confirm: z.boolean().optional(),
      }),
    )
    .output(
      z.object({
        key: z.string(),
        inUse: z.number().int(),
        previous: z.number().int().nullable(),
        rev: z.number().int(),
      }),
    ),
  /**
   * Sets `freeze`, `base` or both for everything (`all`), one automation (`key`) or one tenant
   * (`tenantId`, with `key` for one automation of it). `rev` is that of the switch's own row, 0
   * when nothing is stored; another one is `CONFLICT` `stale`.
   */
  switch: adminProcedure('automations.manage')
    .input(
      z.object({
        scope: z.enum(['all', 'automation', 'tenant']),
        key: z.string().optional(),
        tenantId: z.string().optional(),
        freeze: z.boolean().optional(),
        base: z.boolean().optional(),
        rev,
      }),
    )
    .output(automationSwitchSchema),
};
