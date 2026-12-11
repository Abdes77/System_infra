// The runner of `email` (docs/design/part-08.md 2.30, 2.38, 2.40, 4.5 "Step runners"): mail to
// addresses (never to people of the workspace: they are reached by `notify`), rendered as the
// run's principal, never as a recipient or the system.
//   1. The addresses: each formula of `to` evaluated as the principal (a text or a list of texts),
//      empty values left out, each address once; more than 20 fail `too_many_recipients`, one
//      that is not an address (`plausibleAddress`, the check of tenant mail) `invalid_address`.
//   2. The claim (a step run whose `email_state` is `sent` is done without sending): today's
//      `emails` against `workflows.emailsPerDay` (over: `limit_emails`), then one commit sets
//      `email_state` from `none` to `sending`. A run of the job after a crash finds `sending` and
//      sends again: the idempotency key of each message is the same, so the provider gets it once.
//   3. With no transaction open, `sendEmail` as tenant mail (`external`, kind `workflow`, ref the
//      step run) for each address, with the subject and body rendered by `render.ts`.
//   4. The outcome: `invalid` fails `invalid_address`; otherwise done with `output.email` (`sent`,
//      or the first refusal: `held`, `suppressed`, `limited`, `paused`) and, in the step's
//      commit, `email_state = 'sent'` and today's `emails` + the messages sent. A transient
//      `EmailSendError` is thrown (the job is retried with the same keys). A failure after some
//      messages went (a permanent refusal of a later address) still adds those to today's
//      `emails` in the step's commit (T08ES15), so a step cannot send past the day's limit.
import { createHash } from 'node:crypto';
import { commitChange } from '@erp/db';
import type { Step } from '@erp/workflow';
import { type EmailResult, EmailSendError, sendEmail } from '../../adapters/email.ts';
import { plausibleAddress } from '../../email/sender.ts';
import { workflowLimitsOf } from '../limits.ts';
import { renderTemplate } from '../render.ts';
import { STEP_RUN_OPEN } from '../runs.ts';
import { addUsage, dayUsage } from '../usage.ts';
import type { StepContext, StepOutcome } from './index.ts';
import { defineStepRunner } from './registry.ts';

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

type Addresses = { ok: true; to: string[] } | { ok: false; outcome: StepOutcome };

/** Step 1: the addresses of the step, each once, or the failure they are. */
async function addressesOfStep(ctx: StepContext, step: EmailStep): Promise<Addresses> {
  const found: unknown[] = [];
  for (const f of step.to) found.push(...addressesOf(await ctx.evaluate(f.formula, 'value')));
  const to: string[] = [];
  const seen = new Set<string>();
  for (const address of found) {
    if (!plausibleAddress(address)) {
      return { ok: false, outcome: { kind: 'fail', code: 'invalid_address' } };
    }
    const key = address.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    to.push(address);
  }
  if (to.length > EMAIL_STEP_MAX_ADDRESSES) {
    return {
      ok: false,
      outcome: { kind: 'fail', code: 'too_many_recipients', detail: String(to.length) },
    };
  }
  return { ok: true, to };
}

type Claim = 'claimed' | 'sending' | 'sent' | 'closed';

/** Step 2's commit: `email_state` from `none` to `sending`; what the row held otherwise. */
function claim(ctx: StepContext): Promise<Claim> {
  const { run, stepRun } = ctx;
  return commitChange(ctx.job.db, {
    actor: { userId: null, staffId: null, requestId: `wf:${run.id}:${stepRun.id}` },
    action: 'workflow.step.email_claim',
    object: { kind: 'workflow_run', id: run.id },
    authorize: async () => {},
    validate: async () => {},
    async apply(tx): Promise<Claim> {
      const [row] = await tx.query<{ status: string; email_state: string | null }>(
        `select status, email_state from tenant.workflow_step_runs
          where tenant_id = $1::uuid and id = $2::uuid for update`,
        [tx.tenantId, stepRun.id],
      );
      if (!row || !(STEP_RUN_OPEN as readonly string[]).includes(row.status)) return 'closed';
      if (row.email_state === 'sent') return 'sent';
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
 * The failure `code` of a step that sent some of its messages: today's `emails` gets the ones
 * sent in the step's commit, as a step that ends `done` adds them.
 */
function failedAfter(results: readonly EmailResult[], code: 'invalid_address', detail?: string) {
  const sent = results.filter((r) => r.status === 'sent').length;
  const outcome: StepOutcome = {
    kind: 'fail',
    code,
    ...(detail === undefined ? {} : { detail }),
    ...(sent === 0
      ? {}
      : {
          async inCommit(tx) {
            await addUsage(tx, { emails: sent });
          },
        }),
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
  const { to } = addresses;
  if (to.length === 0) return { kind: 'done', output: { email: 'none', sent: 0 } };

  if (ctx.stepRun.emailState !== 'sending') {
    const limit = workflowLimitsOf(ctx.limits).emailsPerDay;
    const used = (await ctx.job.db.read((tx) => dayUsage(tx))).emails;
    if (used + to.length > limit) return { kind: 'fail', code: 'limit_emails' };
  }
  const claimed = await claim(ctx);
  // Closed meanwhile (a cancel): nothing is sent, and `advanceRun` records nothing.
  if (claimed === 'closed') return { kind: 'done' };
  if (claimed === 'sent') return { kind: 'done', output: { email: 'sent' } };

  // Rendered as the principal: the values the run's principal reads, nobody else's.
  const subject = (await renderTemplate(ctx, step.subject)).replace(/[\r\n]+/g, ' ').trim();
  const text = await renderTemplate(ctx, step.body);
  const html = htmlOf(text);

  const results: EmailResult[] = [];
  for (const address of to) {
    try {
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
          idempotencyKey: emailKeyOf(ctx.stepRun.id, address),
        }),
      );
    } catch (error) {
      // The provider refused the message for good: the address is what it refuses.
      if (error instanceof EmailSendError && !error.transient) {
        return failedAfter(results, 'invalid_address', error.code);
      }
      throw error;
    }
  }
  if (results.some((r) => r.status === 'invalid')) return failedAfter(results, 'invalid_address');
  const sent = results.filter((r) => r.status === 'sent').length;
  const refused = results.find((r) => r.status !== 'sent');
  return {
    kind: 'done',
    output: { email: refused ? refused.status : 'sent', sent },
    async inCommit(tx) {
      await tx.query(
        `update tenant.workflow_step_runs set email_state = 'sent'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, ctx.stepRun.id],
      );
      await addUsage(tx, { emails: sent });
    },
  };
});
