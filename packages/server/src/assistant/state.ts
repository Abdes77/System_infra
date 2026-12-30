// Whether the assistant may work, and may save without asking, as it is stored now: the staff's stop,
// the features of the tenant, and the user's own settings (docs/design/part-46.md section 3; tracks TAS1
// and TAS8). The one place that answers it for a request, for a turn that works on, and for a save.
import type { TenantDb } from '@erp/db';
import type { TenantContext, TenantState } from '../middleware/context.ts';
import { stageRefusal } from '../middleware/stage.ts';
import { type AssistantMode, assistantMode } from './mode.ts';

/** What the assistant works with; without one of them no turn starts. */
const PARTS = ['ai.chat', 'ai.history', 'ai.actions'];
export const hasParts = ({ features }: Pick<TenantContext, 'features'>): boolean =>
  PARTS.every((key) => features.includes(key));

/** Whether a tenant in this state may use the assistant: what the request path asks, once more. */
const mayWork = (now: TenantState | null | undefined): boolean =>
  now?.status === 'active' &&
  stageRefusal({}, now.billing.stage) === null &&
  now.features.includes('assistant.core') &&
  hasParts(now);

/** The feature that lets a save go unasked. */
export const AUTOSAVE_FEATURE = 'assistant.autosave';

/**
 * May the assistant go on now (`TurnDeps.state`)? The answer may be as old as the caches behind it:
 * the mode 5 s, the features 30 s, or as new as a read with `fresh`. The mode is asked on both sides
 * of the features, so that no read of the one makes the other older than that: the first may take 4 s
 * and stands before the features, the second comes from memory unless the features were just read.
 */
export async function assistantState(
  ctx: TenantContext,
  {
    fresh,
    mode = assistantMode,
  }: { fresh?: boolean; mode?: typeof assistantMode | undefined } = {},
): Promise<{ mode: AssistantMode; featuresOn: boolean; autosave: boolean }> {
  await mode();
  const now = await ctx.runtimeNow?.(fresh === undefined ? undefined : { fresh });
  const featuresOn = mayWork(now);
  const autosave = featuresOn && now?.features.includes(AUTOSAVE_FEATURE) === true;
  return { mode: await mode(), featuresOn, autosave };
}

export interface AssistantSettings {
  askBeforeSaving: boolean;
  speakAnswers: boolean;
}
export type SettingsRow = { ask_before_saving: boolean; speak_answers: boolean };

/** The settings of a user without a row: the column defaults of migration 4600. */
const DEFAULTS: AssistantSettings = { askBeforeSaving: true, speakAnswers: false };

export const settingsOf = (row: SettingsRow | undefined): AssistantSettings =>
  row
    ? { askBeforeSaving: row.ask_before_saving, speakAnswers: row.speak_answers }
    : { ...DEFAULTS };

/** The user's settings as their table has them now. Without the feature every save is asked. */
export async function readSettings(db: TenantDb, userId: string): Promise<AssistantSettings> {
  const rows = await db.read((tx) =>
    tx.query<SettingsRow>(
      `select ask_before_saving, speak_answers from tenant.assistant_settings
        where tenant_id = $1::uuid and user_id = $2::uuid`,
      [tx.tenantId, userId],
    ),
  );
  return settingsOf(rows[0]);
}
