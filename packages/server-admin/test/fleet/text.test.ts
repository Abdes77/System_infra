// T11DS03: the words of the fleet (contract section 5). Alert titles and bodies, health reasons and
// the alert email's words come only from `fleet/locales/en.json` through `catalogText`; `{{name}}`
// is filled from the params; a code without text gets the generic text naming the code.
import type { PriceDiffersReason } from '@erp/db';
import { catalogText } from '@erp/server/emails';
import { describe, expect, it } from 'vitest';
import en from '../../src/fleet/locales/en.json' with { type: 'json' };
import { alertEmailText, alertText, reasonText } from '../../src/fleet/text.ts';

const TENANT = '0190f5c2-7d1e-7a00-8000-00000000abcd';
const CHECK = '0190f5c2-7d1e-7a00-8000-00000000c0de';

/** The rules of the fleet tick, each with every param it declares. */
const RULES: Record<string, Record<string, string | number>> = {
  tenant_bad: { tenantId: TENANT, reason: 'errors_high', refreshedAt: '2026-12-17T10:00:00.000Z' },
  worker_down: { databaseId: 'main', kind: 'staff' },
  jobs_failing: { open: 27 },
  isolation_defect: { databaseId: 'main', defects: 3, checkId: CHECK },
  credits_pending: { month: '2026-11' },
  signup_plan_unavailable: { state: 'not_public' },
  // No rule evaluates it: the billing webhook writes it (TUI08S12a, migration 5980).
  billing_duplicate: {
    tenantId: TENANT,
    keptSubscriptionId: 'sub_kept',
    duplicateSubscriptionId: 'sub_second',
    invoiceId: 'in_second',
    kind: 'second_checkout',
    state: 'not_cancelled_yet',
  },
  // The same rule for an old subscription paid late (migration 5980).
  billing_duplicate_late: {
    tenantId: TENANT,
    keptSubscriptionId: 'sub_kept',
    duplicateSubscriptionId: 'sub_old',
    invoiceId: 'in_old',
    kind: 'late_payment',
    state: 'cancelled',
  },
  // The same webhook (migration 5980).
  billing_unattached: {
    tenantId: TENANT,
    subscriptionId: 'sub_lost',
    invoiceId: 'in_lost',
    reason: 'other_customer',
  },
  // The same webhook, for a paid signup (TUI08S12c, migration 5981).
  billing_unprovisioned: {
    signupId: TENANT,
    subscriptionId: 'sub_waiting',
    invoiceId: 'in_waiting',
    reason: 'address_taken',
  },
  // The same webhook, for a payment that is not what a signup bought (migration 5987).
  billing_unmatched: {
    sessionId: 'cs_strange',
    signupId: TENANT,
    subscriptionId: 'sub_strange',
    invoiceId: 'in_strange',
    reason: 'other_reference',
  },
  // The press that cancels and the billing sweep, for an older subscription (TUI26S03a, migration 5994).
  billing_end_refused: {
    tenantId: TENANT,
    subscriptionId: 'sub_older',
    reason: 'refused',
    code: 'invalid_request_error',
  },
  // The server of the clients, when a price is not charged (TOF2S02, migration 4220).
  billing_price_differs: { planKey: 'standard', reason: 'archived' },
  // The billing sweep and its mail, for a price staff gave one company (TOF3S07, migration 4246).
  billing_price_untold: { tenantId: TENANT, code: 'nobody' },
  billing_price_refused: { tenantId: TENANT, code: 'resource_missing' },
  finder_canary_missing: {},
  billing_event_open: { open: 4 },
  billing_closed_charged: { tenantId: TENANT, subscriptions: 2 },
  billing_end_left: { tenantId: TENANT },
  signin_rule_unmet: { count: 3 },
  staff_not_enrolled: { staffId: TENANT },
  database_last_open: { databaseId: 'main', reason: 'bytes', percent: 93 },
  experiment_figures_missing: { test: TENANT, count: 21, percent: 2.1 },
  experiment_waits: { test: TENANT },
  experiment_applied: { test: TENANT },
  experiment_returned: { test: TENANT, at: '2026-12-17T10:00:00.000Z' },
  experiment_worse: { test: TENANT, at: '2026-12-17T10:00:00.000Z' },
  experiment_undo_blocked: { test: TENANT, at: '2026-12-17T10:00:00.000Z' },
  experiment_undo_blocked_no_test: { apply: CHECK, at: '2026-12-17T10:00:00.000Z' },
  experiment_none_allowed: { test: TENANT, count: 4, at: '2026-12-17T10:00:00.000Z' },
  experiment_watch_silent: { test: TENANT, at: '2026-12-17T10:00:00.000Z' },
};

describe('alertText', () => {
  it('has a title and a body for each rule of the track, filled from its params', () => {
    for (const [code, params] of Object.entries(RULES)) {
      const { title, body } = alertText(code, params);
      expect(title, code).not.toMatch(/\{\{/);
      expect(body, code).not.toMatch(/\{\{/);
      expect(title, code).not.toBe(alertText('test_none', {}).title);
      // Every placeholder of the catalog text is a declared param, and every value shows up.
      const source = (en.alerts as Record<string, { title: string; body: string }>)[code];
      const names = [...`${source?.title} ${source?.body}`.matchAll(/\{\{(\w+)\}\}/g)].map(
        (m) => m[1],
      );
      for (const name of names) expect(Object.keys(params), `${code}: ${name}`).toContain(name);
      for (const value of Object.values(params)) {
        expect(`${title} ${body}`, `${code}: ${value}`).toContain(String(value));
      }
    }
  });

  it('says only for an old subscription paid late that it is not simply refunded', () => {
    const owed =
      'A late payment of an old invoice may be owed for a past period and is not simply refunded';
    const textOf = (code: string) => alertText(code, RULES[code]).body;
    expect(textOf('billing_duplicate_late')).toContain(owed);
    expect(textOf('billing_duplicate_late')).not.toContain('refund the invoice');
    expect(textOf('billing_duplicate')).not.toContain('owed');
    expect(textOf('billing_duplicate')).toContain('refund the invoice by hand');
  });

  it('says for each reason what is wrong with the end of an older subscription, and what to do', () => {
    const { body } = alertText('billing_end_refused', RULES.billing_end_refused);
    const about = (from: string, to: string) => body.slice(body.indexOf(from), body.indexOf(to));
    const missing = about('refused (Stripe answered no)', 'back_refused or');
    expect(missing).toContain('no_answer');
    expect(missing).toContain('set it to cancel on a day after the last paid day');
    // The opposite: an end that staff set there is never taken back by us, so the debt would go with it.
    const back = about('back_refused or back_no_answer', 'ends_too_early');
    expect(back).toContain('remove the planned cancellation, and set no other day');
    expect(about('ends_too_early', 'Never cancel')).toContain('move it at Stripe to a day after');
  });

  it('says for each reason what to do about a price that is not ours at Stripe, and where', () => {
    // Typed as a whole: a reason that is added in the code does not compile here.
    const todo: Record<PriceDiffersReason, string> = {
      archived: 'activate it there again',
      differs: 'take away at Stripe what was added',
      missing: 'check first that the payment key of this server is the one of the right account',
    };
    for (const [reason, words] of Object.entries(todo)) {
      const { title, body } = alertText('billing_price_differs', { planKey: 'pro', reason });
      expect(title).toContain('The plan pro is not sold');
      expect(body).toContain(`(${reason})`);
      const from = body.indexOf(`${reason}: `);
      expect(body.slice(from, body.indexOf('.', from)), reason).toContain(words);
      expect(body).toContain('/plans/pro)');
      expect(body).toContain('close this alert with a note');
    }
  });

  it('says for each code what to do about a price given to one company, and that nobody paid a wrong amount', () => {
    const todo: Record<string, Record<string, string>> = {
      billing_price_untold: {
        nobody: 'have the workspace name a person for payment',
        mail_failed: 'look at the logs of the server and at the mail service',
      },
      billing_price_refused: {
        billed_before: 'give it back the difference in Stripe',
        free_now: 'end that subscription in Stripe and then give the price again',
        other_terms: 'give it a price that fits, or take this one back',
        other_plan: 'put the plan right first',
        price_moved: 'give the price again, so that it is told as a higher one',
        other_mode: 'give a price of the right mode',
        taken_back_late: 'give the price of before if it is to come back',
      },
    };
    for (const [rule, codes] of Object.entries(todo)) {
      for (const [code, words] of Object.entries(codes)) {
        const { body } = alertText(rule, { tenantId: TENANT, code });
        const from = body.indexOf(`${code}: `);
        expect(from, code).toBeGreaterThan(0);
        expect(body.slice(from, body.indexOf('.', from)), code).toContain(words);
      }
    }
    expect(alertText('billing_price_untold', RULES.billing_price_untold).body).toContain(
      'Nothing changes at Stripe before the company was told',
    );
    expect(alertText('billing_price_refused', RULES.billing_price_refused).body).toContain(
      'the company pays what it paid before',
    );
  });

  it('tells staff what to do when nobody can sign up', () => {
    const { body } = alertText('signup_plan_unavailable', { state: 'retired' });
    expect(body).toContain('open the plan standard and make it active and public');
    expect(body).toContain('pnpm seed:platform');
  });

  it('fills {{name}} from the params and leaves a missing one as written', () => {
    expect(alertText('jobs_failing', { open: 42 }).body).toContain('42 background jobs');
    expect(alertText('credits_pending', { month: '2026-10' }).title).toBe(
      'Service credits of 2026-10 are not applied',
    );
    expect(alertText('credits_pending', {}).title).toContain('{{month}}');
  });

  it('gives a code without text the generic text naming the code', () => {
    const { title, body } = alertText('test_no_text_here', { open: 1 });
    expect(title).toBe(
      catalogText({ en }, 'alerts.unknown.title', 'en', { code: 'test_no_text_here' }),
    );
    expect(title).toContain('test_no_text_here');
    expect(body).toContain('test_no_text_here');
    // `unknown` itself and a code that is not a code get the generic text too, never raw input.
    expect(alertText('unknown').title).toBe('Alert unknown');
    const odd = alertText('Not <a> code', {});
    expect(odd.title).toBe('Alert ?');
    expect(odd.body).not.toContain('<a>');
  });

  it('falls back to English for another language', () => {
    expect(alertText('jobs_failing', { open: 3 }, 'de-AT')).toEqual(
      alertText('jobs_failing', { open: 3 }, 'en'),
    );
  });
});

describe('reasonText', () => {
  it('has a text for each health reason of T11DS02', () => {
    expect(reasonText('errors_high', { value: 61 })).toBe('61 server errors in the last 7 days');
    expect(reasonText('jobs_failing', { value: 4 })).toContain('4 background jobs');
    expect(reasonText('near_limit', { metric: 'records', value: 95, limit: 100 })).toBe(
      'records is at 95 of its limit of 100',
    );
    expect(reasonText('inactive')).toBe(en.reasons.inactive);
    expect(reasonText('unreadable')).toBe(en.reasons.unreadable);
  });

  it('gives an unknown reason the generic text naming it', () => {
    expect(reasonText('test_reason')).toBe('Reason test_reason');
    expect(reasonText('no such reason')).toBe('Reason ?');
  });
});

describe('alertEmailText', () => {
  it('has the link label and the footer reason', () => {
    expect(alertEmailText()).toEqual({ linkLabel: en.email.linkLabel, reason: en.email.reason });
    expect(alertEmailText('en', 'plan')).toEqual({
      linkLabel: 'Open the plan',
      reason: en.email.reason,
    });
  });
});
