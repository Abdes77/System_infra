// The staff alert `billing_event_open` (chain F repairs 14, review R14 S2): which payment events
// count as open, and what the rule makes of their number. The rows are planted and read inside one
// transaction that is rolled back, as the admin role the rule reads with: nothing is left for the
// rule of another file's tick to see.
import { withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { FLEET_RULES } from '../../src/fleet/alert-rules.ts';
import {
  BILLING_EVENT_OPEN_RULE,
  billingEventOpenRule,
  openBillingEvents,
} from '../../src/fleet/billing-events.ts';
import { alertText } from '../../src/fleet/text.ts';

describe('billing_event_open', () => {
  it('is a warning about the platform, asked once an hour, one of the fleet’s rules', () => {
    expect(BILLING_EVENT_OPEN_RULE).toMatchObject({
      code: 'billing_event_open',
      severity: 'warning',
      subjectKind: 'platform',
      everySeconds: 3600,
      params: { open: 'count' },
    });
    expect(FLEET_RULES).toContain(BILLING_EVENT_OPEN_RULE);
  });

  it('has no condition without an open event, and one that carries their number', async () => {
    const now = new Date();
    expect(await billingEventOpenRule(async () => 0).evaluate({ now })).toEqual([]);
    expect(await billingEventOpenRule(async () => 3).evaluate({ now })).toEqual([
      { key: 'billing_event_open', subjectId: null, params: { open: 3 } },
    ]);
    const { title, body } = alertText('billing_event_open', { open: 3 });
    expect(title).not.toMatch(/\{\{/);
    expect(body).toContain('3 payment events');
  });

  it('open: taken more than an hour ago and not done; a run at work or released counts alike', async () => {
    const id = (name: string) => `evt_open_test_${name}_${crypto.randomUUID()}`;
    const [released, held, young, done] = ['released', 'held', 'young', 'done'].map(id);
    await withConn('admin', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(
          `insert into platform.billing_event_claims (event_id, token, claimed_at, first_at, tries)
           values ($1, null, null, now() - interval '61 minutes', 4),
                  ($2, gen_random_uuid(), now(), now() - interval '2 hours', 2),
                  ($3, null, null, now() - interval '59 minutes', 9),
                  ($4, null, null, now() - interval '3 hours', 1)`,
          [released, held, young, done],
        );
        // What the old build does with a released event: it records it, so it is done.
        await c.query('insert into platform.billing_events (event_id) values ($1)', [done]);
        const open = await openBillingEvents((text, params) => c.query(text, params));
        const mine = open.filter((e) => e.startsWith('evt_open_test_'));
        // Oldest first.
        expect(mine).toEqual([held, released]);
      } finally {
        await c.query('rollback');
      }
    });
    // Nothing of it is left.
    expect((await openBillingEvents()).filter((e) => e.startsWith('evt_open_test_'))).toEqual([]);
  });
});
