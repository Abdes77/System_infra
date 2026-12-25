// The two alerts about what the AI proposes to test (track TAB4), both for the staff and without mail:
//
//   experiment_proposal_waits  info, platform  300 s  a proposal of the platform waits for a member of
//                                                     staff to confirm it
//   experiment_ai_month        info, platform  300 s  the month has no room for one more question
//
// The params are the id of the proposal with the day it began to wait, and the month: nothing of what
// was proposed. No alert names a tenant's proposal: the AI never lets one wait, only a member of staff
// does who is starting it, and nothing of a tenant is read here.
import { authDb } from '@erp/db';
import { type AlertRule, defineAlertRule } from '../../fleet/alerts.ts';
import { monthIsUsed, monthOf } from './money.ts';

export const EXPERIMENT_PROPOSAL_WAITS_RULE: AlertRule = defineAlertRule({
  code: 'experiment_proposal_waits',
  severity: 'info',
  subjectKind: 'platform',
  everySeconds: 300,
  params: { proposalId: 'uuid', day: 'day' },
  async evaluate() {
    const rows = await authDb('admin').query<{ id: string; day: string }>(
      `select id::text as id, to_char(waits_since at time zone 'UTC', 'YYYY-MM-DD') as day
         from platform.experiment_proposals where state = 'waits' order by id`,
    );
    return rows.map(({ id, day }) => ({
      key: `experiment_proposal_waits:${id}`,
      subjectId: null,
      params: { proposalId: id, day },
    }));
  },
});

export const EXPERIMENT_AI_MONTH_RULE: AlertRule = defineAlertRule({
  code: 'experiment_ai_month',
  severity: 'info',
  subjectKind: 'platform',
  everySeconds: 300,
  params: { month: 'month' },
  async evaluate({ now }) {
    if (!(await monthIsUsed(now))) return [];
    const month = monthOf(now);
    return [{ key: `experiment_ai_month:${month}`, subjectId: null, params: { month } }];
  },
});
