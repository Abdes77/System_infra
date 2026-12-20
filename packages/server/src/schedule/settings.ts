// The schedule's meeting rules (step TSCHS04b; autobuild/SPEC.md Q37.33): one zod schema
// (`scheduleRulesSchema` of `@erp/api-contract`) read from and written to `tenant.schedule_settings.rules`.
// `version` counts the administrator's saves: only `setScheduleSettings` and `bindSchedule` bump
// it (docs/DECISIONS.md, TSCH review round 1). The booking's `for update` lock of the row and
// every other writer leave it as it is. Who may set is the caller's check (TSCHS09).

import { isDeepStrictEqual } from 'node:util';
import { schemas } from '@erp/api-contract';
import { type Actor, commitChange, type TenantDb, ValidationError } from '@erp/db';

export type ScheduleRules = schemas.ScheduleRules;
export type ScheduleRulesInput = schemas.ScheduleRulesInput;

export interface ScheduleSettings {
  rules: ScheduleRules;
  /** 0 while the tenant has no row; 1 after the first bind or save; plus one per save. */
  version: number;
}

/** The stored version is not the one the administrator saw (TSCHS09 answers `CONFLICT`). */
export class ScheduleSettingsConflictError extends Error {
  readonly code = 'schedule_settings_version';
  constructor(
    readonly expectedVersion: number,
    readonly actualVersion: number,
  ) {
    super('schedule settings changed since they were read');
    this.name = 'ScheduleSettingsConflictError';
  }
}

const shape = schemas.scheduleRulesSchema.shape;
const KEYS = Object.keys(shape) as schemas.ScheduleRulesKey[];

/**
 * The stored rules with every missing or no longer valid value replaced by its default, key by
 * key, so one bad value never hides the others.
 */
function rulesOf(stored: unknown): ScheduleRules {
  const source =
    stored !== null && typeof stored === 'object' && !Array.isArray(stored)
      ? (stored as Record<string, unknown>)
      : {};
  const rules: Record<string, unknown> = {};
  for (const key of KEYS) {
    const field = shape[key];
    const parsed = field.safeParse(source[key]);
    rules[key] = parsed.success ? parsed.data : field.parse(undefined);
  }
  return rules as ScheduleRules;
}

/** The tenant's meeting rules and settings version; defaults where the row or a value is missing. */
export async function readScheduleSettings(db: TenantDb): Promise<ScheduleSettings> {
  const [row] = await db.read((tx) =>
    tx.query<{ rules: unknown; version: number }>(
      'select rules, version from tenant.schedule_settings where tenant_id = $1::uuid',
      [tx.tenantId],
    ),
  );
  return { rules: rulesOf(row?.rules), version: row?.version ?? 0 };
}

/**
 * Stores `rules` (validated by `scheduleRulesSchema`; a missing key takes its default) in one
 * `commitChange`, audit action `schedule.settings.set` with only the names of the changed keys.
 * An upsert of `rules` that bumps `version` by one, on the row locked `for update`. Refused with
 * `ValidationError` (`{ path, code }` per problem) or, when `expectedVersion` is not the stored
 * version (0 when there is no row), `ScheduleSettingsConflictError`; nothing is written then.
 */
export async function setScheduleSettings(
  db: TenantDb,
  actor: Actor,
  rules: ScheduleRulesInput,
  expectedVersion: number,
): Promise<ScheduleSettings> {
  let next: ScheduleRules | null = null;
  return commitChange(db, {
    actor,
    action: 'schedule.settings.set',
    object: { kind: 'schedule_settings', id: db.tenantId },
    authorize: async () => {},
    validate: async () => {
      const parsed = schemas.scheduleRulesSchema.safeParse(rules);
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((issue) => ({
            path: issue.path.join('.'),
            code: issue.code === 'custom' ? issue.message : issue.code,
          })),
        );
      }
      next = parsed.data;
    },
    apply: async (tx) => {
      if (!next) throw new Error('schedule settings were not validated');
      const [row] = await tx.query<{ rules: unknown; version: number }>(
        'select rules, version from tenant.schedule_settings where tenant_id = $1::uuid for update',
        [tx.tenantId],
      );
      const actual = row?.version ?? 0;
      if (actual !== expectedVersion) {
        throw new ScheduleSettingsConflictError(expectedVersion, actual);
      }
      const before = rulesOf(row?.rules);
      const changed = KEYS.filter((key) => !isDeepStrictEqual(before[key], next?.[key]));
      const [saved] = await tx.query<{ version: number }>(
        `insert into tenant.schedule_settings (tenant_id, rules, version, updated_by)
         values ($1::uuid, $2::jsonb, 1, $3::uuid)
         on conflict (tenant_id) do update
           set rules = excluded.rules,
               version = tenant.schedule_settings.version + 1,
               updated_at = now(),
               updated_by = excluded.updated_by
         returning version`,
        [tx.tenantId, JSON.stringify(next), actor.userId],
      );
      // With no row there is nothing to lock: a concurrent first save or bind may insert the row
      // first, and the upsert then lands on it. Anything but `expectedVersion + 1` means the row
      // moved under this save; throwing rolls the upsert back.
      const version = saved?.version ?? 0;
      if (version !== expectedVersion + 1) {
        throw new ScheduleSettingsConflictError(expectedVersion, version - 1);
      }
      return { settings: { rules: next, version }, changed };
    },
    audit: (result) => ({ changed: result.changed }),
    events: (result) => [{ topic: 'schedule.settings.set', payload: { changed: result.changed } }],
  }).then((result) => result.settings);
}
