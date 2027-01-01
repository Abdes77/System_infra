// Migration platform/5998 (TOF1S09a) over every combination of what it reads; the stories of one company are in
// offer-state.test.ts. The combinations have a file and so a database of their own: what is rolled back
// stays in the tables as dead rows until a vacuum, and after some thousand companies each small case beside
// them took ten times as long and more.
//   1. `billing_state` beside the body of before, read from 5990 and made in a schema of its own: nobody gets
//      another answer but a company on an offer without an end, and for that one only features and limits;
//   2. the token meter and `billing_state` name the same companies.
import { describe, expect, it } from 'vitest';
import {
  DAY,
  oldBody,
  ownDatabase,
  rolledBack,
  type Sub,
  seed,
  sub,
  type Time,
  type World,
  world,
} from './ended-support.ts';
import {
  ground,
  LIMITS,
  type OfferInput,
  OVERAGE,
  offer,
  POLICY,
  type Row,
} from './offer-state-support.ts';

ownDatabase();

describe('billing_state beside the body of 5990', () => {
  const ended = (more: Partial<Sub> = {}) =>
    sub('canceled', { ended: -20 * DAY, periodEnd: -20 * DAY, ...more });
  const SUBS: (() => Sub[])[] = [
    () => [],
    () => [sub('incomplete')],
    () => [sub('incomplete_expired')],
    () => [sub('paused')],
    () => [sub('trialing', { periodEnd: 5 * DAY })],
    () => [sub('active', { periodEnd: 5 * DAY })],
    () => [sub('past_due', { periodEnd: 5 * DAY })],
    () => [sub('unpaid')],
    () => [ended()],
    () => [ended({ periodEnd: 9 * DAY })],
    () => [ended(), sub('active', { periodEnd: 5 * DAY })],
    () => [sub('incomplete'), ended()],
  ];
  /** Never subscribed: the first payment never came, or it waits for a way to pay. */
  const NEVER = ['incomplete', 'incomplete_expired', 'paused'];
  const TRIAL_ENDS: Time[] = [null, 5 * DAY, -3 * DAY, -40 * DAY];
  const SINCE: Time[] = [null, -3 * DAY, -20 * DAY, -40 * DAY];
  const DATES_BY_STAFF: Partial<World>[] = [
    {},
    { shut: -2 * DAY },
    { grace: 4 * DAY, shut: 60 * DAY },
  ];
  const NAMED: [string, OfferInput | null][] = [
    ['no offer', null],
    ['an offer with an end', { days: 14 }],
    ['one with a card', { days: 14, card: true }],
    ['one without an end', {}],
    ['one without an end that takes nothing away', { limits: {}, featuresOff: [] }],
  ];
  const OFFERS = NAMED.map(([, o]) => o);

  it.each(NAMED)(
    'the same answer with %s, but its features and limits when it has no end',
    async (_name, o) => {
      const cases = SUBS.flatMap((subs) =>
        TRIAL_ENDS.flatMap((trialEnds) =>
          SINCE.flatMap((since) =>
            DATES_BY_STAFF.flatMap((dates) =>
              [null, -DAY].flatMap((closedAt) =>
                [false, true].map((own) => ({
                  offer: o,
                  own,
                  world: world(subs(), { trialEnds, since, closedAt, ...dates }),
                })),
              ),
            ),
          ),
        ),
      );
      expect(cases).toHaveLength(12 * 4 * 4 * 3 * 2 * 2);
      const seen = { onOffer: 0, trialing: 0, over: 0, states: new Set<unknown>() };
      // In parts, each in a transaction of its own of a second or two.
      for (let at = 0; at < cases.length; at += 1000) {
        await rolledBack(async (c) => {
          const part = cases.slice(at, at + 1000);
          await ground(c);
          await oldBody(c, '5990_workspace_end.sql', 'billing_state', 'state_before');
          const offerId = o && (await offer(c, o));
          await seed(
            c,
            part.map((one) => one.world),
          );
          const given = part.map((one) => ({
            id: one.world.id,
            offer: offerId,
            own: one.own,
          }));
          const x = 'jsonb_to_recordset($1::text::jsonb) as x(id uuid, offer uuid, own boolean)';
          await c.query(
            `update platform.tenant_billing b set trial_offer_id = x.offer from ${x} where b.tenant_id = x.id`,
            [JSON.stringify(given)],
          );
          await c.query(
            `update platform.tenant_overrides o
              set billing_policy = '${POLICY}', grace_days = 9, shut_days = 25
             from ${x} where o.tenant_id = x.id and x.own`,
            [JSON.stringify(given)],
          );
          const answers = async (schema: string) =>
            c.query(
              `select to_jsonb(s)::text as row from unnest($1::uuid[]) with ordinality t(id, n)
               cross join lateral ${schema}.billing_state(t.id) s order by t.n`,
              [given.map((one) => one.id)],
            );
          const before = (await answers('state_before')).map(
            (r) => JSON.parse(String(r.row)) as Row,
          );
          const after = (await answers('platform_api')).map(
            (r) => JSON.parse(String(r.row)) as Row,
          );
          for (const [n, one] of part.entries()) {
            const w = one.world;
            const [was, is] = [before[n] as Row, after[n] as Row];
            const goesOn =
              one.offer !== null &&
              one.offer.days === undefined &&
              w.closedAt === null &&
              w.since === null &&
              w.trialEnds === null &&
              w.subs.every((s) => NEVER.includes(s.status));
            seen.states.add(is.state);
            if (was.state === 'trialing') seen.trialing += 1;
            // With a subscription the offer is over, also while that one is in its own trial.
            const over =
              one.offer !== null &&
              one.offer.days === undefined &&
              was.state === 'trialing' &&
              !w.subs.every((s) => NEVER.includes(s.status));
            if (over) {
              seen.over += 1;
              expect(is).toEqual({ ...was, trial_features_off: null, trial_limits: null });
              continue;
            }
            if (!goesOn) {
              expect(is, JSON.stringify(one)).toEqual(was);
              continue;
            }
            seen.onOffer += 1;
            expect(was).toMatchObject({
              state: 'active',
              trial_features_off: null,
              trial_limits: null,
            });
            expect(is, JSON.stringify(one)).toEqual({
              ...was,
              trial_features_off: one.offer?.featuresOff ?? ['domains.custom'],
              trial_limits: one.offer?.limits ?? LIMITS,
            });
          }
        });
      }
      expect([...seen.states].sort()).toEqual([
        'active',
        'closed',
        'past_due',
        'restricted',
        'shut',
        'trialing',
      ]);
      // Four ways never to have subscribed, three dates by staff, two policies.
      const noEnd = o !== null && o.days === undefined;
      expect(seen.onOffer).toBe(noEnd ? 4 * 3 * 2 : 0);
      // The same beside a trial at Stripe, with four ends of a trial of before.
      expect(seen.over).toBe(noEnd ? 4 * 3 * 2 : 0);
      expect(seen.trialing).toBeGreaterThan(20);
    },
    30_000,
  );

  it('the meter takes the same companies for free as `billing_state` gives an offer', async () => {
    const cases = OFFERS.flatMap((o) =>
      SUBS.flatMap((subs) =>
        TRIAL_ENDS.flatMap((trialEnds) =>
          SINCE.map((since) => ({ offer: o, world: world(subs(), { trialEnds, since }) })),
        ),
      ),
    );
    await rolledBack(async (c) => {
      await ground(c);
      await seed(
        c,
        cases.map((one) => one.world),
      );
      for (const o of OFFERS) {
        const id = o && (await offer(c, o));
        const ids = cases.filter((one) => one.offer === o).map((one) => one.world.id);
        await c.query(
          'update platform.tenant_billing set trial_offer_id = $2::uuid where tenant_id = any($1::uuid[])',
          [ids, id],
        );
      }
      // Once for all of them: a new plan for each company would be noted company by company.
      await c.query(
        `update platform.plans p set limits = $1::jsonb
          where p.key in (select t.plan_key from platform.tenants t where t.id = $2::uuid)`,
        [JSON.stringify(OVERAGE), cases[0]?.world.id],
      );
      await c.query('select platform_api.meter_open()');
      const rows = await c.query(
        `select t.id, s.state = 'trialing' or s.trial_limits is not null as free,
                coalesce(m.allowance is null, true) as not_billed
           from unnest($1::uuid[]) t(id)
           cross join lateral platform_api.billing_state(t.id) s
           left join platform.meter_reports m on m.tenant_id = t.id`,
        [cases.map((one) => one.world.id)],
      );
      expect(rows).toHaveLength(cases.length);
      expect(rows.filter((r) => r.free !== r.not_billed)).toEqual([]);
      // Never subscribed: a running trial with each offer, and the two without an end and without a debt.
      // Subscribed: a trial at Stripe, without a debt, whatever the end of the one before.
      expect(rows.filter((r) => r.free)).toHaveLength(5 * 4 + 2 * 4 + 5 * 4);
    });
  }, 60_000);
});
