// The alert `billing_event_open` (chain F repairs 14, review R14 S2): payment events of Stripe that
// were taken more than an hour ago and whose work is still not done. Such an event failed at every
// delivery, or its run died and no delivery came after: `platform.billing_event_claims` keeps it
// until it is done (migration 0647). Without the alert nobody sees it before the customer
// complains. What to do: docs/RUNBOOK.md, "A payment event that is never done".
//
// Reads two platform tables, ids of Stripe and times only; the condition carries a count. The hour
// is judged on the database's clock, which also wrote the time it is compared with.
import { authDb } from '@erp/db';
import { type AlertRule, defineAlertRule } from './alerts.ts';

const CODE = 'billing_event_open';

/** An event counts as open from this age of its first claim. */
export const BILLING_EVENT_OPEN_SECONDS = 3600;

type Run = (text: string, params: readonly unknown[]) => Promise<{ event_id: string }[]>;

/** The ids of the open events, oldest first (at most 1000). `run`: a seam for the test. */
export async function openBillingEvents(
  run: Run = (text, params) => authDb('admin').query<{ event_id: string }>(text, [...params]),
): Promise<string[]> {
  const rows = await run(
    `select c.event_id
       from platform.billing_event_claims c
      where c.first_at < now() - make_interval(secs => $1::int)
        and not exists (select 1 from platform.billing_events e where e.event_id = c.event_id)
      order by c.first_at
      limit 1000`,
    [BILLING_EVENT_OPEN_SECONDS],
  );
  return rows.map((r) => r.event_id);
}

export const billingEventOpenRule = (look: () => Promise<number>): AlertRule =>
  defineAlertRule({
    code: CODE,
    severity: 'warning',
    subjectKind: 'platform',
    everySeconds: 3600,
    params: { open: 'count' },
    async evaluate() {
      const open = await look();
      return open === 0 ? [] : [{ key: CODE, subjectId: null, params: { open } }];
    },
  });

export const BILLING_EVENT_OPEN_RULE = billingEventOpenRule(
  async () => (await openBillingEvents()).length,
);
