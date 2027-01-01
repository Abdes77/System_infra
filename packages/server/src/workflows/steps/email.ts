// The runner of `email` (docs/design/part-08.md 2.30, 2.38, 2.40, 4.5 "Step runners"): mail to
// addresses (never to people of the workspace: they are reached by `notify`), rendered as the
// run's principal, never as a recipient or the system.
//   1. The addresses: each formula of `to` evaluated as the principal (a text or a list of texts),
//      empty values left out, each address once; more than 20 fail `too_many_recipients`, one
//      that is not an address (`plausibleAddress`, the check of tenant mail) `invalid_address`.
//      With `sendToUnconfirmed: false` (every step made since the setting) an address that a lead has
//      from a sender nobody confirmed is left out (`../unconfirmed.ts`), and the step's output says
//      `email: 'unconfirmed'`, also when the other addresses got the message; with nobody left it is
//      done without a claim. While the email that proves an address is being taken in the step is
//      retried (`SenderPendingError`); its last attempt takes the address as not confirmed. A step without the setting is older than it and sends as it always did.
//   2. The claim (a step run whose `email_state` is `sent` is done without sending), one commit
//      that locks the step run and today's usage row (T08E merge-check L1): today's `emails` + the
//      addresses against `workflows.emailsPerDay` (over: `limit_emails`, nothing claimed), then the
//      messages are counted ahead (`reserveUsage`) and `email_state` goes from `none` to `sending`,
//      so email steps running at the same time cannot pass the day's limit. A run of the job after
//      a crash finds `sending` and its reservation (it checks only addresses beyond it) and sends
//      again: the idempotency key of each message is the same, so the provider gets it once. The
//      subject and body are rendered before the claim, so nothing between the claim and the sends
//      can fail the step without its commit.
//   3. With no transaction open, `sendEmail` as tenant mail (`external`, kind `workflow`, ref the
//      step run) for each address, with the subject and body rendered by `render.ts`.
//      A step that a person retried keeps the keys of the tries before it for what they may have
//      sent (`mailKeys`), and counts ahead only what is not known to be out. Once the step's time is
//      over nothing more is sent (`signal`).
//   4. The outcome: `invalid` fails `invalid_address`; otherwise done with `output.email` (`sent`,
//      or the first refusal: `held`, `suppressed`, `limited`, `paused`, else `unconfirmed`) and, in the step's
//      commit, `email_state = 'sent'` and the reservation settled to the messages sent
//      (`settleUsage`: today's `emails` + the messages sent in all). A transient `EmailSendError`
//      is thrown (the job is retried with the same keys and reservation). A failure after some
//      messages went (a permanent refusal of a later address) settles to those in the step's
//      commit (T08ES15), so a step cannot send past the day's limit.
import { createHash } from 'node:crypto';
import { commitChange } from '@erp/db';
import type { Step } from '@erp/workflow';
import { type EmailResult, EmailSendError, sendEmail } from '../../adapters/email.ts';
import { plausibleAddress } from '../../email/sender.ts';
import { workflowLimitsOf } from '../limits.ts';
import { renderTemplate } from '../render.ts';
import { STEP_RUN_OPEN } from '../runs.ts';
import { type GivenAddress, unconfirmedAddresses } from '../unconfirmed.ts';
import { dayUsage, lockUsage, reserveUsage, settleUsage } from '../usage.ts';
import type { StepContext, StepOutcome } from './index.ts';
import { defineStepRunner } from './registry.ts';
import { mailKeys } from './tries.ts';

type EmailStep = Extract<Step, { type: 'email' }>;

/** The most addresses one email step sends to. */
export const EMAIL_STEP_MAX_ADDRESSES = 20;

/** The tenant mail kind and the `ref` kind of a workflow email. */
export const WORKFLOW_EMAIL_KIND = 'workflow';
export const WORKFLOW_EMAIL_REF = 'workflow_step';

/** The addresses a value of a `to` formula gives: a text, a list of texts, or none. */
function addressesOf(value: unknown): unknown[] {
  if (value === null || value === undefined || value === '') return [];
  if (Array.isArray(value)) return value.flatMap(addressesOf);
  return [typeof value === 'string' ? value.trim() : value];
}

type Addresses = { ok: true; to: GivenAddress[] } | { ok: false; outcome: StepOutcome };

/** Step 1: the addresses of the step, each once, or the failure they are. */
async function addressesOfStep(ctx: StepContext, step: EmailStep): Promise<Addresses> {
  const found: { address: unknown; formula: string }[] = [];
  for (const { formula } of step.to) {
    const value = await ctx.evaluate(formula, 'value');
    found.push(...addressesOf(value).map((address) => ({ address, formula })));
  }
  const seen = new Map<string, { address: string; formulas: string[] }>();
  for (const { address, formula } of found) {
    if (!plausibleAddress(address)) {
      return { ok: false, outcome: { kind: 'fail', code: 'invalid_address' } };
    }
    const key = address.toLowerCase();
    const known = seen.get(key);
    if (known) known.formulas.push(formula);
    else seen.set(key, { address, formulas: [formula] });
  }
  const to = [...seen.values()];
  if (to.length > EMAIL_STEP_MAX_ADDRESSES) {
    return {
      ok: false,
      outcome: { kind: 'fail', code: 'too_many_recipients', detail: String(to.length) },
    };
  }
  return { ok: true, to };
}

type Claim = 'claimed' | 'sending' | 'sent' | 'closed' | 'limit';

/**
 * Step 2's commit for `count` addresses under the day's limit `limit`: `email_state` from `none`
 * to `sending` with the messages counted ahead, or `limit`; what the row held otherwise (`sending`
 * counts ahead only the addresses beyond its reservation, `limit` when they do not fit).
 */
function claim(ctx: StepContext, count: number, limit: number): Promise<Claim> {
  const { run, stepRun } = ctx;
  return commitChange(ctx.job.db, {
    actor: { userId: null, staffId: null, requestId: `wf:${run.id}:${stepRun.id}` },
    action: 'workflow.step.email_claim',
    object: { kind: 'workflow_run', id: run.id },
    authorize: async () => {},
    validate: async () => {},
    async apply(tx): Promise<Claim> {
      const [row] = await tx.query<{
        status: string;
        email_state: string | null;
        usage_reserved: number;
      }>(
        `select status, email_state, usage_reserved from tenant.workflow_step_runs
          where tenant_id = $1::uuid and id = $2::uuid for update`,
        [tx.tenantId, stepRun.id],
      );
      if (!row || !(STEP_RUN_OPEN as readonly string[]).includes(row.status)) return 'closed';
      if (row.email_state === 'sent') return 'sent';
      // T08E merge-check L1: the messages beyond what this step run reserved, checked and
      // counted under the lock of today's usage row.
      const need = Math.max(0, count - Number(row.usage_reserved ?? 0));
      if (need > 0) {
        await lockUsage(tx);
        if ((await dayUsage(tx)).emails + need > limit) return 'limit';
        await reserveUsage(tx, stepRun.id, 'emails', need);
      }
      if (row.email_state === 'sending') return 'sending';
      await tx.query(
        `update tenant.workflow_step_runs set email_state = 'sending'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, stepRun.id],
      );
      return 'claimed';
    },
    audit: (r) => ({ runId: run.id, stepRunId: stepRun.id, claim: r }),
    events: (r) => [
      {
        topic: 'workflow.step.email_claim',
        payload: { runId: run.id, stepRunId: stepRun.id, claim: r },
      },
    ],
  });
}

/**
 * The idempotency key of the message of step run `stepRunId` to `address`: the step run id and
 * a digest of the address, so a repeated job sends each address the same key (and the address
 * itself is in no key).
 */
export function emailKeyOf(stepRunId: string, address: string): string {
  const digest = createHash('sha256').update(address.toLowerCase()).digest('hex').slice(0, 16);
  return `${stepRunId}:${digest}`;
}

/**
 * The failure `code` of a claimed step that sent some of its messages: its reservation is settled
 * to the ones sent in the step's commit (today's `emails` keeps them, the rest is given back), as
 * a step that ends `done` settles.
 */
function failedAfter(
  stepRunId: string,
  results: readonly EmailResult[],
  /** Those of them that an earlier try of the step had sent and counted. */
  before: number,
  code: 'invalid_address',
  detail?: string,
) {
  const sent = results.filter((r) => r.status === 'sent').length;
  const outcome: StepOutcome = {
    kind: 'fail',
    code,
    ...(detail === undefined ? {} : { detail }),
    inCommit: (tx) => settleUsage(tx, stepRunId, 'emails', Math.max(0, sent - before)),
  };
  return outcome;
}

const escapeHtml = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

/** The HTML of a plain body: one paragraph per blank-line block, line breaks kept. */
export function htmlOf(text: string): string {
  const paragraphs = text
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter((p) => p !== '')
    .map((p) => `<p>${escapeHtml(p).replace(/\r?\n/g, '<br>')}</p>`);
  return `<!doctype html><html><body>${paragraphs.join('')}</body></html>`;
}

defineStepRunner('email', async (ctx) => {
  const step = ctx.step as EmailStep;
  if (ctx.stepRun.emailState === 'sent') return { kind: 'done', output: { email: 'sent' } };
  const addresses = await addressesOfStep(ctx, step);
  if (!addresses.ok) return addresses.outcome;
  if (addresses.to.length === 0) return { kind: 'done', output: { email: 'none', sent: 0 } };
  const left =
    step.sendToUnconfirmed === false
      ? await unconfirmedAddresses(ctx, addresses.to)
      : new Set<string>();
  const to = addresses.to.flatMap(({ address }) => (left.has(address) ? [] : [address]));
  if (to.length === 0) return { kind: 'done', output: { email: 'unconfirmed', sent: 0 } };

  // Rendered as the principal: the values the run's principal reads, nobody else's.
  const subject = (await renderTemplate(ctx, step.subject)).replace(/[\r\n]+/g, ' ').trim();
  const text = await renderTemplate(ctx, step.body);
  const html = htmlOf(text);

  const keys = await mailKeys(ctx, to, emailKeyOf);
  /** What earlier tries of the step sent and counted. */
  const out = to.filter((address) => keys.get(address)?.sent).length;
  ctx.job.signal.throwIfAborted();
  const claimed = await claim(ctx, to.length - out, workflowLimitsOf(ctx.limits).emailsPerDay);
  if (claimed === 'limit') return { kind: 'fail', code: 'limit_emails' };
  // Closed meanwhile (a cancel): nothing is sent, and `advanceRun` records nothing.
  if (claimed === 'closed') return { kind: 'done' };
  if (claimed === 'sent') return { kind: 'done', output: { email: 'sent' } };

  const results: EmailResult[] = [];
  for (const address of to) {
    const { key, begun } = keys.get(address) ?? {
      key: emailKeyOf(ctx.stepRun.id, address),
      begun: false,
    };
    try {
      ctx.job.signal.throwIfAborted();
      results.push(
        await sendEmail({
          to: address,
          subject,
          html,
          text,
          tenant: {
            id: ctx.job.tenantId,
            audience: 'external',
            kind: WORKFLOW_EMAIL_KIND,
            ref: { kind: WORKFLOW_EMAIL_REF, id: ctx.stepRun.id },
          },
          idempotencyKey: key,
          signal: ctx.job.signal,
          // The provider has this key with another mail id: a try before this one, whose time is
          // over, got its mail out and died before it could write its row.
          ...(begun || claimed === 'sending' ? { keyTaken: 'sent' as const } : {}),
        }),
      );
    } catch (error) {
      // The provider refused the message for good: the address is what it refuses.
      if (error instanceof EmailSendError && !error.transient) {
        return failedAfter(ctx.stepRun.id, results, out, 'invalid_address', error.code);
      }
      throw error;
    }
  }
  if (results.some((r) => r.status === 'invalid')) {
    return failedAfter(ctx.stepRun.id, results, out, 'invalid_address');
  }
  const sent = results.filter((r) => r.status === 'sent').length;
  const refused = results.find((r) => r.status !== 'sent');
  return {
    kind: 'done',
    output: { email: refused?.status ?? (left.size > 0 ? 'unconfirmed' : 'sent'), sent },
    async inCommit(tx) {
      await tx.query(
        `update tenant.workflow_step_runs set email_state = 'sent'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, ctx.stepRun.id],
      );
      await settleUsage(tx, ctx.stepRun.id, 'emails', Math.max(0, sent - out));
    },
  };
});
