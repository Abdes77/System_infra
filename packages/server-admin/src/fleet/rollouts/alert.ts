// The alert `rollout_paused` (track T11E, docs/design/part-11.md 2.21 and 2.23,
// autobuild/steps/T11E-contract.md section 4 "Alert rule"): a rollout the gate paused. The rule
// returns every `paused` rollout whose `pause_reason` is a gate reason (`wave_failures`,
// `job_failures`, `errors`), so the alert resolves itself once staff resume or cancel the rollout;
// a staff pause (any other `pause_reason`) raises none. One whose starter is no longer staff (`STARTER_GONE`)
// has words of its own (`alerts.rollout_starter_gone`). With `ctx.rolloutIds` only those rollouts
// are read. The words come from the fleet catalog (`alerts.rollout_paused`).
import { authDb } from '@erp/db';
import { type AlertCondition, type AlertRule, defineAlertRule } from '../alerts.ts';
import { GATE_REASONS } from './gate.ts';
import { STARTER_GONE } from './plan.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ROLLOUT_PAUSED_RULE: AlertRule = defineAlertRule({
  code: 'rollout_paused',
  severity: 'warning',
  subjectKind: 'rollout',
  everySeconds: 60,
  params: { rolloutId: 'uuid', reason: GATE_REASONS, wave: 'count' },
  async evaluate(ctx): Promise<AlertCondition[]> {
    const only = ctx.rolloutIds !== undefined ? ctx.rolloutIds.filter((id) => UUID.test(id)) : null;
    if (only !== null && only.length === 0) return [];
    const rows = await authDb('admin').query<{ id: string; reason: string; wave: number }>(
      `select id::text as id, pause_reason as reason, coalesce(current_wave, 0) as wave
         from platform.rollouts
        where state = 'paused' and not one_off and pause_reason = any($1::text[])
          and ($2::uuid[] is null or id = any($2::uuid[]))
        order by id`,
      [[...GATE_REASONS, STARTER_GONE], only],
    );
    return rows.map((r) => pausedCondition(r.id, r.reason, Number(r.wave)));
  },
});

/** The condition of one rollout paused for `reason`, the same from the rule and at the pause itself. */
export const pausedCondition = (id: string, reason: string, wave: number): AlertCondition => ({
  key: `rollout_paused:${id}`,
  subjectId: id,
  ...(reason === STARTER_GONE
    ? { code: 'rollout_starter_gone', params: { rolloutId: id } }
    : { params: { rolloutId: id, reason, wave } }),
});
