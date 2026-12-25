// `settings.module`: a workspace's module settings (track TSET, docs/design/part-37.md section 4;
// autobuild/SPEC.md Q37.123, Q37.125). A workspace administrator (grant `customize`) reads a
// module's declared settings with the value in force and the layer it comes from (default, the
// tenant's preset, the tenant's own value), and sets or resets a setting that is
// `tenantEditable`; `list` names the modules there are. The tenant always comes from the request. This package does not import
// `@erp/settings-registry`: a setting's field description and every value are plain JSON here.
//
// Errors: an unknown module or key `NOT_FOUND`; a setting a tenant may not change `FORBIDDEN`
// (no data); an invalid value `VALIDATION` with one issue per problem (path `value.<path>`); a
// stale `expectedVersion` or a lost race `CONFLICT` (reason `version`).
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { jsonObjectSchema } from '../schemas/config.ts';

const admin = { feature: 'settings.module', scope: 'tenant', grant: 'customize' } as const;

/** A module name, as `@erp/settings-registry` declares it (`MODULE_PATTERN`). */
export const SETTINGS_MODULE_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
/** A setting key, as `@erp/settings-registry` declares it (`KEY_PATTERN`): at most 64 characters. */
export const SETTINGS_KEY_PATTERN = /^(?=.{1,64}$)[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/;
/** The largest value a set takes: UTF-8 bytes of its JSON (`MAX_VALUE_BYTES`; the store checks again). */
export const SETTINGS_VALUE_MAX_BYTES = 16_384;
/** The largest version a row can have (a PostgreSQL `integer`). */
const VERSION_MAX = 2_147_483_647;

const encoder = new TextEncoder();
/** Bytes of the JSON of a value; null when it has none (`undefined`) or cannot be written. */
function jsonBytes(value: unknown): number | null {
  try {
    const text = JSON.stringify(value);
    return text === undefined ? null : encoder.encode(text).length;
  } catch {
    return null;
  }
}

const moduleNameSchema = z.string().max(40).regex(SETTINGS_MODULE_PATTERN);
const settingKeySchema = z.string().max(64).regex(SETTINGS_KEY_PATTERN);
const versionSchema = z.number().int().min(1).max(VERSION_MAX);
/** Any JSON value up to the size limit; its shape is checked by the setting's declaration. */
const settingValueSchema = z.unknown().refine(
  (value) => {
    const bytes = jsonBytes(value);
    return bytes !== null && bytes <= SETTINGS_VALUE_MAX_BYTES;
  },
  { message: 'a JSON value of at most 16384 bytes' },
);

export const settingSourceSchema = z.enum(['default', 'preset', 'tenant']);

/** One declared setting of a module, as `settings.module.get` answers it. */
export const moduleSettingSchema = z.object({
  key: z.string(),
  labelKey: z.string(),
  helpKey: z.string().nullable(),
  /** The field's description (kind, limits, options with their label keys), as JSON. */
  field: jsonObjectSchema,
  default: z.unknown(),
  /** Where an override may be stored. */
  scopes: z.array(z.enum(['preset', 'tenant'])),
  tenantEditable: z.boolean(),
  /** The value in force and the layer it comes from. */
  value: z.unknown(),
  source: settingSourceSchema,
  /** What applies without the tenant's own value. */
  inherited: z.object({ value: z.unknown(), source: z.enum(['default', 'preset']) }),
  /** The tenant's live row as stored, also when invalid; null when there is none or it was reset. */
  tenant: z
    .object({ value: z.unknown(), version: z.number().int().nullable(), valid: z.boolean() })
    .nullable(),
  /** The version the next set or reset must name (a reset row's too); null when none ever existed. */
  tenantVersion: z.number().int().nullable(),
});

/** A stored value that was skipped (the layer below applies). Never carries the value. */
export const moduleSettingIssueSchema = z.object({
  layer: z.enum(['preset', 'tenant']),
  key: z.string(),
  reason: z.enum(['unknown_key', 'scope_not_allowed', 'invalid_value']),
  codes: z.array(z.string()),
});

/** A module that declares settings, as `settings.module.list` answers it. */
export const settingsModuleSchema = z.object({
  module: z.string(),
  /** How many settings the module declares. */
  settings: z.number().int(),
  /** How many of them a workspace administrator may change (`tenantEditable`). */
  editable: z.number().int(),
});

export const settings = {
  module: {
    /**
     * The modules `get` answers for, in the order of the registry (by name), each with two counts.
     * The same answer for every workspace: no stored value is read.
     */
    list: procedure({ ...admin, effect: 'read' }).output(
      z.object({ modules: z.array(settingsModuleSchema) }),
    ),
    /**
     * A module's settings in declaration order, each with its value, source, inherited value,
     * the tenant's own row and the version a write must name; `hash` changes exactly when a
     * value in force changes; `issues` names stored values that were skipped.
     */
    get: procedure({ ...admin, effect: 'read' })
      .input(z.object({ module: moduleNameSchema }))
      .output(
        z.object({
          module: z.string(),
          hash: z.string(),
          settings: z.array(moduleSettingSchema),
          issues: z.array(moduleSettingIssueSchema),
        }),
      ),
    /**
     * Sets the tenant's value of one `tenantEditable` setting. `expectedVersion`: null when no
     * row exists yet, else the `tenantVersion` `get` gave. The same value at the expected version
     * writes nothing (`changed: false`).
     */
    set: procedure({ ...admin, effect: 'change' })
      .input(
        z.object({
          module: moduleNameSchema,
          key: settingKeySchema,
          value: settingValueSchema,
          expectedVersion: versionSchema.nullable(),
        }),
      )
      .output(z.object({ version: z.number().int(), changed: z.boolean() })),
    /**
     * Resets the tenant's value of one `tenantEditable` setting to what applies without it. No
     * live value writes nothing (`removed: false`).
     */
    reset: procedure({ ...admin, effect: 'change' })
      .input(
        z.object({
          module: moduleNameSchema,
          key: settingKeySchema,
          expectedVersion: versionSchema,
        }),
      )
      .output(z.object({ removed: z.boolean() })),
  },
};
