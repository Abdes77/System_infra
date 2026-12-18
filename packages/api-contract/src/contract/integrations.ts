// `integrations`: a tenant's sync rules (autobuild/SPEC.md Q37.76, Q37.72; docs/design/part-37.md
// section 3). A rule pushes the records of one type, read as one role, to one object of a
// connection when they are created or updated and its conditions hold. Administrators list, add,
// change and remove rules. Needs the feature `integrations.core` and the grant
// `config.edit.workflows` (the grant that decides who may make the platform call outside, as for
// `connections.*`). No answer holds a secret of the connection or a value of a record.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { jsonObjectSchema } from '../schemas/config.ts';

const manage = {
  feature: 'integrations.core',
  scope: 'tenant',
  grant: 'config.edit.workflows',
} as const;

export const integrationEventSchema = z.enum(['created', 'updated']);

/**
 * One entry of a mapping: `source` a field id of the rule's type or a system name, `target` a
 * field of the vendor object, `transform` one of the server's transforms (`text`, `email`,
 * `phone_e164`, `number`, `boolean`, `money`, `date`, `dateTime`, `first_name`, `last_name`),
 * `country` (ISO 3166 alpha-2) only with `phone_e164`. The server checks the whole mapping.
 */
export const integrationMappingEntrySchema = z.object({
  source: z.string(),
  target: z.string(),
  transform: z.string().optional(),
  country: z.string().optional(),
});

export const integrationRuleSchema = z.object({
  id: z.string(),
  name: z.string(),
  connectionId: z.string(),
  /** The adapter's object the records go to (`contacts`, `deals`, ...). */
  object: z.string(),
  typeId: z.string(),
  events: z.array(integrationEventSchema),
  /** The role the records are read as. */
  roleId: z.string(),
  mapping: z.array(integrationMappingEntrySchema),
  /** The record store's condition (records.md §4) a record must meet; null: every record. */
  conditions: jsonObjectSchema.nullable(),
  active: z.boolean(),
  version: z.number().int(),
  updatedAt: z.string(),
});

const nameSchema = z.string().min(1).max(200);
const eventsSchema = z.array(integrationEventSchema).min(1).max(2);
const mappingSchema = z.array(integrationMappingEntrySchema).max(50);

/**
 * The `VALIDATION` codes of the save check (path, code): `connectionId` `connection_missing`
 * (also for another tenant's connection), `no_adapter` or `feature_off`; `object`
 * `unknown_object`; `typeId` `unknown_type` (also a type the saver cannot read); `roleId`
 * `role_gone`, `role_reads_nothing` or `run_as_exceeds` (the saver does not hold all of the role);
 * `mapping.<n>.source` `unknown_field` (also a field hidden from the saver or from the role),
 * `mapping.<n>.target` `unknown_target`, `mapping.<n>.transform` `transform_mismatch`,
 * `mapping.required.<field>` `missing_required` and the shape codes of a mapping; `conditions`
 * the record store's reason (`unknown_field`, `type_mismatch`, `operator_not_allowed`,
 * `invalid_shape`, `unsupported_version`, `too_complex`).
 */
const rules = {
  /** The tenant's rules, oldest first. */
  list: procedure({ ...manage, effect: 'read' }).output(
    z.object({ items: z.array(integrationRuleSchema) }),
  ),
  /** Adds a rule (with the id the client made, else a new one); a repeated id is `CONFLICT`. */
  create: procedure({ ...manage, effect: 'change' })
    .input(
      z.object({
        id: z.string().optional(),
        name: nameSchema,
        connectionId: z.string(),
        object: z.string(),
        typeId: z.string(),
        events: eventsSchema,
        roleId: z.string(),
        mapping: mappingSchema,
        conditions: jsonObjectSchema.nullable().optional(),
        active: z.boolean().optional(),
      }),
    )
    .output(z.object({ id: z.string(), version: z.number().int() })),
  /**
   * Changes a rule at `version` (`CONFLICT` when stale) and runs the whole save check again with
   * the caller as the saver. The connection, the object and the type are not changed: a vendor id
   * kept on the journal belongs to one of each, so another target is a new rule; an input that
   * names one of them is refused as malformed (400). `conditions: null` removes the conditions.
   */
  update: procedure({ ...manage, effect: 'change' })
    .input(
      // Strict: a `connectionId`, `object` or `typeId` in the input is refused, never ignored.
      z.strictObject({
        id: z.string(),
        version: z.number().int(),
        name: nameSchema.optional(),
        events: eventsSchema.optional(),
        roleId: z.string().optional(),
        mapping: mappingSchema.optional(),
        conditions: jsonObjectSchema.nullable().optional(),
        active: z.boolean().optional(),
      }),
    )
    .output(z.object({ version: z.number().int() })),
  /** Removes a rule at `version`; its journal rows stay (history). */
  remove: procedure({ ...manage, effect: 'change' })
    .input(z.object({ id: z.string(), version: z.number().int() }))
    .output(z.object({ ok: z.literal(true) })),
};

export const integrations = { rules };
