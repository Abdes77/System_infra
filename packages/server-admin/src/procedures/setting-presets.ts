// `staff.settingPresets.*` (track TSET, autobuild/SPEC.md Q37.121, Q37.123, Q37.125; design part
// 37, M9): staff write the presets of module settings, a plan's (`plan:<plan key>`, for every
// tenant on that plan) or a named one, and give one tenant a named preset instead of its plan's
// (`platform.tenant_overrides.setting_preset`). Written by the admin role, as overrides.ts does,
// each write in one transaction with its `platform.staff_audit` row (the value itself is redacted
// from the row, `REDACTED_INPUT` of ../audit.ts). A tenant only reads the result: the server's
// reader (`createModuleSettingsReader` of @erp/server) reads the preset rows per request, so a
// change reaches a tenant on its next request. A value is validated against the setting's
// declaration before it is stored; the reader validates it again when it resolves. `modules`
// answers those declarations, from the registry in the code, so a staff form can be drawn from them.
import type { SettingDeclarationInfo } from '@erp/api-contract-admin';
import { authDb } from '@erp/db';
import { moduleSettingsRegistry } from '@erp/server';
import {
  KEY_PATTERN,
  MODULE_PATTERN,
  type SettingDeclaration,
  validateSetting,
} from '@erp/settings-registry';
import { impl } from './base.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The check of migration 3791 on `platform.module_setting_presets.preset`. */
const PLAN_PRESET = /^plan:[!-~]{1,64}$/;
const NAMED_PRESET = /^[a-z][a-z0-9_-]{0,39}$/;
/** At most this many preset names in `list`. */
const MAX_PRESETS = 500;

type Raise = Record<string, (options?: { data?: unknown }) => Error>;
type Issue = { path: string; code: string };

const refuse = (errors: unknown, issues: Issue[]): never => {
  throw (errors as Raise).VALIDATION?.({ data: { issues } });
};
const invalid = (errors: unknown, path: string, code: string): never =>
  refuse(errors, [{ path, code }]);

const isPresetName = (preset: string): boolean =>
  PLAN_PRESET.test(preset) || NAMED_PRESET.test(preset);
const checkPreset = (errors: unknown, preset: string): void => {
  if (!isPresetName(preset)) invalid(errors, 'preset', 'invalid_preset');
};

/** The page cursor: the module and key of the last row of the page, as base64url JSON. */
const cursorOf = (module: string, key: string): string =>
  Buffer.from(JSON.stringify([module, key]), 'utf8').toString('base64url');
function readCursor(errors: unknown, cursor: string): [string, string] {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    // Only a module and key the table can hold: a cursor is the caller's text (TSETS09).
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === 'string' &&
      typeof parsed[1] === 'string' &&
      MODULE_PATTERN.test(parsed[0]) &&
      KEY_PATTERN.test(parsed[1])
    ) {
      return [parsed[0], parsed[1]];
    }
  } catch {
    // Falls through to the refusal below.
  }
  return invalid(errors, 'cursor', 'invalid_cursor');
}

const json = (value: unknown): unknown => (typeof value === 'string' ? JSON.parse(value) : value);
const iso = (value: unknown): string => new Date(value as string | Date).toISOString();

/** A field description as plain JSON (no `undefined` members), as `settings.module.get` gives it. */
const fieldJson = (field: SettingDeclaration['field']): SettingDeclarationInfo['field'] =>
  JSON.parse(JSON.stringify(field.description));

export const settingPresetsModules = impl.staff.settingPresets.modules.handler(async () => ({
  modules: moduleSettingsRegistry()
    .modules()
    .map(({ module, settings }) => ({
      module,
      settings: settings.map((declaration) => ({
        key: declaration.key,
        labelKey: declaration.labelKey,
        helpKey: declaration.helpKey,
        field: fieldJson(declaration.field),
        default: declaration.default,
        scopes: [...declaration.scopes],
      })),
    })),
}));

export const settingPresetsList = impl.staff.settingPresets.list.handler(
  async ({ input, errors }) => {
    checkPreset(errors, input.preset);
    const after = input.cursor === undefined ? null : readCursor(errors, input.cursor);
    const limit = input.limit ?? 100;
    const db = authDb('admin');
    const found = await db.query<{
      module: string;
      key: string;
      value: unknown;
      updated_at: Date;
      updated_by: string | null;
    }>(
      `select module, key, value::text as value, updated_at, updated_by::text as updated_by
         from platform.module_setting_presets
        where preset = $1 and ($2::text is null or (module, key) > ($2::text, $3::text))
        order by module, key
        limit $4`,
      [input.preset, after?.[0] ?? null, after?.[1] ?? null, limit + 1],
    );
    const page = found.slice(0, limit);
    const last = page[page.length - 1];
    const presets = await db.query<{ preset: string }>(
      `select distinct preset from platform.module_setting_presets order by preset limit $1`,
      [MAX_PRESETS],
    );
    return {
      rows: page.map((row) => ({
        preset: input.preset,
        module: row.module,
        key: row.key,
        value: json(row.value),
        updatedAt: iso(row.updated_at),
        updatedBy: row.updated_by,
      })),
      nextCursor: found.length > limit && last ? cursorOf(last.module, last.key) : null,
      presets: presets.map((row) => row.preset),
    };
  },
);

export const settingPresetsSet = impl.staff.settingPresets.set.handler(
  async ({ input, context, errors }) => {
    checkPreset(errors, input.preset);
    const declaration = moduleSettingsRegistry().find(input.module, input.key);
    if (!declaration) return invalid(errors, 'key', 'unknown_setting');
    if (!declaration.scopes.includes('preset')) invalid(errors, 'key', 'scope_not_allowed');
    const checked = validateSetting(declaration, input.value);
    if (!checked.ok) {
      return refuse(
        errors,
        checked.problems.map((problem) => ({
          path: ['value', ...problem.path].join('.'),
          code: problem.code,
        })),
      );
    }
    if (input.preset.startsWith('plan:')) {
      const [plan] = await authDb('admin').query('select 1 from platform.plans where key = $1', [
        input.preset.slice('plan:'.length),
      ]);
      if (!plan) invalid(errors, 'preset', 'unknown_plan');
    }
    await authDb('admin').transaction(async (tx) => {
      await tx.query(
        `insert into platform.module_setting_presets (preset, module, key, value, updated_at, updated_by)
         values ($1, $2, $3, $4::text::jsonb, now(), $5::uuid)
         on conflict (preset, module, key) do update
            set value = excluded.value, updated_at = excluded.updated_at,
                updated_by = excluded.updated_by`,
        [
          input.preset,
          declaration.module,
          declaration.key,
          JSON.stringify(checked.value),
          context.staff.staffId,
        ],
      );
      await context.audit.record(tx, { target: `preset:${input.preset}` });
    });
    return { preset: input.preset, module: declaration.module, key: declaration.key };
  },
);

export const settingPresetsRemove = impl.staff.settingPresets.remove.handler(
  async ({ input, context, errors }) => {
    checkPreset(errors, input.preset);
    // A row of a setting no longer declared can still be removed, so the names are checked by the
    // patterns of the table, not the registry: text the table cannot hold (a NUL character) is a
    // refusal, never a database error (TSETS09).
    if (!MODULE_PATTERN.test(input.module)) invalid(errors, 'module', 'invalid_module');
    if (!KEY_PATTERN.test(input.key)) invalid(errors, 'key', 'invalid_key');
    const removed = await authDb('admin').transaction(async (tx) => {
      const gone = await tx.query(
        `delete from platform.module_setting_presets
          where preset = $1 and module = $2 and key = $3
        returning 1`,
        [input.preset, input.module, input.key],
      );
      await context.audit.record(tx, { target: `preset:${input.preset}` });
      return gone.length > 0;
    });
    return { removed };
  },
);

export const settingPresetsAssign = impl.staff.settingPresets.assign.handler(
  async ({ input, context, errors }) => {
    if (!UUID.test(input.tenantId)) invalid(errors, 'tenantId', 'invalid_id');
    if (input.preset !== null) {
      if (PLAN_PRESET.test(input.preset) || input.preset.startsWith('plan:')) {
        invalid(errors, 'preset', 'plan_preset_not_assignable');
      }
      if (!NAMED_PRESET.test(input.preset)) invalid(errors, 'preset', 'invalid_preset');
    }
    await authDb('admin').transaction(async (tx) => {
      const [tenant] = await tx.query('select 1 from platform.tenants where id = $1::uuid', [
        input.tenantId,
      ]);
      if (!tenant) throw (errors as Raise).NOT_FOUND?.();
      await tx.query(
        `insert into platform.tenant_overrides (tenant_id, setting_preset) values ($1::uuid, $2)
         on conflict (tenant_id) do update set setting_preset = excluded.setting_preset`,
        [input.tenantId, input.preset],
      );
      await context.audit.record(tx);
    });
    return { tenantId: input.tenantId, preset: input.preset };
  },
);
