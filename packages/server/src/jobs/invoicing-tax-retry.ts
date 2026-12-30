// The job `invoicing.tax_retry` (design part 15, R5; Q15.134): a draft whose posting waits for its tax
// provider is posted once the provider answers, by the person or the role that asked, with the rights
// they have now. `runDueWaits` decides the order, the limits and what is passed over; here is what one
// attempt does with one wait. Every five minutes, for each tenant with `finance.tax_provider`.
//
// WHOSE RIGHTS. The principal of the wait is built anew at each attempt (`principalOf`, by the rules of
// a request of theirs), but with their roles read now, never from the cache of 30 seconds: they asked
// hours ago, and whoever took the right away may have done it to stop this. The job lends none of its
// own. Whoever is gone, or may not post this invoice any more, ends the wait as `not_allowed`.
// `retryPosting` asks for the right of the row it posts, and with a principal built anew once more after
// the provider's answer.
//
// WHAT IS POSTED. Only what was asked for: the draft must still have the hash of the wait, the total the
// one the poster was shown, and the wait must be open and not renewed under the document's lock. The
// stored command makes the posting one, however many runs try it: one that dies before its commit
// wrote nothing, one that dies after it left the wait ended.
//
// NO LOCK while the provider is asked. What was read before it is therefore judged again: by `retryPosting`
// and `endTaxWait` under the document's lock, by `changeWait` under the wait's. Another end than the one
// meant here, or none, is what they found, and it stands.
//
// AN ACCOUNT THAT IS NOT OPEN (`waits`) is passed by: nothing is asked, counted or ended, though the
// 14 days run on. Every due wait is tried once before it can end as exhausted.
import {
  commitChange,
  ForbiddenError,
  platformApi,
  TenantBusyError,
  TenantNotFoundError,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import {
  defineJob,
  defineSchedule,
  type JobContext,
  type JobResult,
  jobByName,
  jobFeatures,
} from '@erp/jobs';
import { createAttributeCache, createRoleCache } from '@erp/permissions/server';
import { entitiesWithSameAccount } from '../finance/tax-provider-accounts.ts';
import type { VatDeps } from '../finance/vat.ts';
import { requireInvoicingTypes } from '../invoicing/context.ts';
import {
  InvoicingConflict,
  InvoicingNotFound,
  InvoicingTotalChanged,
} from '../invoicing/errors.ts';
import {
  endTaxWait,
  readTaxDocument,
  retryPosting,
  type TaxJobContext,
} from '../invoicing/post.ts';
import { runDueWaits, type WaitOutcome } from '../invoicing/tax-wait-run.ts';
import {
  endWait,
  lockWait,
  postponeWait,
  type TaxWait,
  type WaitEnd,
} from '../invoicing/tax-waits.ts';
import { defaultSchemaOf } from '../usage-sweep.ts';
import { RunFailure } from '../workflows/errors.ts';
import { principalOf, type RunPrincipal } from '../workflows/principal.ts';

export const INVOICING_TAX_RETRY_JOB = 'invoicing.tax_retry';
/** The schedule's period. */
export const TAX_RETRY_EVERY_SECONDS = 300;
/**
 * A conflict passes by itself, so its wait is left for the next run. One that is still there this long
 * after the wait was due is postponed, or it would stand before every later wait for ever.
 */
export const CONFLICT_PATIENCE_MS = 30 * 60_000;

const POSTPONE_ACTION = 'invoicing.document.tax_wait_postpone';
const GIVE_UP_ACTION = 'invoicing.document.tax_wait_give_up';
const SETTLED: WaitOutcome = { kind: 'settled' };
const LEFT: WaitOutcome = { kind: 'left' };

type RetryContext = Pick<JobContext, 'db' | 'tenantId' | 'signal'>;
/** What the postings are given; `now` is the clock of the whole run. */
type RetryDeps = VatDeps & { now: () => Date };

/** The tenant cannot be served now: the whole run ends, and nothing is written of the wait. */
const endsRun = (error: unknown): boolean =>
  error instanceof TenantBusyError || error instanceof TenantNotFoundError;

/** The wait is not the one that was read any more: nothing is written. */
class NotOurs extends Error {}

/** The code of a refusal; the texts of an issue are not repeated. */
function codeOf({ issues }: ValidationError): string {
  const code = issues[0]?.code ?? '';
  return /^[a-z][a-z0-9_]{0,99}$/.test(code) ? code : 'refused';
}

/** A change of the open wait alone, as the job. */
interface WaitChange<T> {
  action: string;
  topic: string;
  issue: string;
  apply: (tx: TenantWriteTx) => Promise<T>;
}

/**
 * Carries out `change` while `wait` is as it is given; null, with nothing written, when it ended, was
 * renewed, or another run counted an attempt since: two runs that try a wait at once count one.
 */
async function changeWait<T>(
  { db, actor }: TaxJobContext,
  wait: TaxWait,
  { action, topic, issue, apply }: WaitChange<T>,
): Promise<T | null> {
  const { documentId: id, legalEntityId } = wait;
  try {
    return await commitChange<T>(db, {
      actor,
      action,
      object: { kind: 'record', id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const locked = await lockWait(tx, wait);
        if (locked?.attempts !== wait.attempts) throw new NotOurs();
        return apply(tx);
      },
      audit: () => ({ waitId: wait.id, issue }),
      events: () => [{ topic, payload: { id, legalEntityId, issue } }],
    });
  } catch (error) {
    if (error instanceof NotOurs) return null;
    throw error;
  }
}

/** Counts a failed attempt of `wait`, and ends it when that was its last one. */
async function postpone(
  job: TaxJobContext,
  wait: TaxWait,
  issue: string,
  now: () => Date,
): Promise<void> {
  const count = (of: TaxWait, why: string) =>
    changeWait(job, of, {
      action: POSTPONE_ACTION,
      topic: 'invoicing.tax.postponed',
      issue: why,
      apply: (tx) => postponeWait(tx, wait.id, { issue: why, now: now() }),
    });
  if ((await count(wait, issue)) !== 'exhausted') return;
  const end = { state: 'failed', issue: 'exhausted' } as const;
  try {
    await endTaxWait(job, wait, end, now());
  } catch (error) {
    // The next run tries it again. When the attempt before this one ended by an error too, the document
    // cannot be written (its record types are gone, say): the wait then ends without it, or it would
    // stand before every other one for ever.
    if (endsRun(error)) throw error;
    const counted = { ...wait, attempts: wait.attempts + 1 };
    if (wait.lastIssue !== 'internal_error') {
      // Kept as the issue: with the provider down for good, the next run would not know of this error.
      if (issue !== 'internal_error') await count(counted, 'internal_error');
      throw error;
    }
    await changeWait(job, counted, {
      action: GIVE_UP_ACTION,
      topic: 'invoicing.tax.wait_ended',
      issue: end.issue,
      apply: (tx) => endWait(tx, wait.id, { ...end, now: now() }),
    });
  }
}

/** The principal of the wait, their rights read now, past the caches; null when there is none any more. */
async function principalNow(
  { db, actor }: TaxJobContext,
  { principal }: TaxWait,
): Promise<RunPrincipal | null> {
  try {
    const caches = { roles: createRoleCache(), attributes: createAttributeCache() };
    return await principalOf(db, principal, actor.requestId, caches);
  } catch (error) {
    if (error instanceof RunFailure && ['principal_gone', 'role_gone'].includes(error.code)) {
      return null;
    }
    throw error;
  }
}

/** Tries `wait` once: posts its draft, ends it, postpones it or leaves it. */
async function tryWait(
  { tenantId }: RetryContext,
  job: TaxJobContext,
  wait: TaxWait,
  deps: RetryDeps,
): Promise<WaitOutcome> {
  const { db } = job;
  const { now } = deps;
  const { documentId: id } = wait;
  // `endTaxWait` judges the document again under its lock: one posted meanwhile never fails.
  const end = async (as: WaitEnd): Promise<WaitOutcome> => {
    await endTaxWait(job, wait, as, now());
    return SETTLED;
  };
  const fail = (issue: string) => end({ state: 'failed', issue });

  const schema = await defaultSchemaOf(tenantId);
  const document = await readTaxDocument({ ...job, schema }, id);
  if (document === null) return end({ state: 'done', issue: 'deleted' });
  if (document.status !== 'draft') return end({ state: 'done', issue: '' });
  if (document.contentHash !== wait.contentHash) return end({ state: 'done', issue: 'changed' });

  const invoice = requireInvoicingTypes(schema).invoice.id;
  const mayPost = async (who: RunPrincipal | null) =>
    who !== null && (await who.store.allows(invoice, 'post', id));
  const principal = await principalNow(job, wait);
  if (principal === null || !(await mayPost(principal))) return fail('not_allowed');
  const { actor, store, policy } = principal;
  const tenant = { id: tenantId, name: '' };
  const theirs = { db, actor, tenant, limits: {}, schema, policy, store };
  let answer: Awaited<ReturnType<typeof retryPosting>>;
  try {
    const stillAllowed = async () => mayPost(await principalNow(job, wait));
    answer = await retryPosting(theirs, wait, { ...deps, stillAllowed });
  } catch (error) {
    // Also what they may not read once it is posted: the posting ended the wait then.
    if (error instanceof ForbiddenError || error instanceof InvoicingNotFound) {
      return fail('not_allowed');
    }
    if (error instanceof InvoicingTotalChanged) return fail('total_changed');
    if (error instanceof InvoicingConflict) {
      if (now().getTime() - wait.nextAttemptAt.getTime() < CONFLICT_PATIENCE_MS) return LEFT;
      await postpone(job, wait, error.reason, now);
      return SETTLED;
    }
    if (!(error instanceof ValidationError)) throw error;
    const code = codeOf(error);
    // Switched off while this run was at work: the wait stays as it is, as with no run at all.
    return code === 'tax_provider_off' ? LEFT : fail(code);
  }
  if (answer === 'provider_unavailable') {
    const legalEntityIds = await entitiesWithSameAccount(db, wait.legalEntityId);
    await postpone(job, wait, answer, now);
    return { kind: 'unavailable', legalEntityIds };
  }
  // The command was carried out before and the document is a draft all the same: a restore of the
  // workspace brought it back. Only a person with a new command posts it.
  const after = await readTaxDocument({ ...job, schema }, id);
  return after?.status === 'draft' ? fail('command_used') : SETTLED;
}

/** One attempt with one wait. An error postpones it, and is thrown on without its text. */
async function attempt(ctx: RetryContext, wait: TaxWait, deps: RetryDeps): Promise<WaitOutcome> {
  const requestId = `${INVOICING_TAX_RETRY_JOB}:${wait.id}:${wait.attempts + 1}`;
  const job: TaxJobContext = { db: ctx.db, actor: { userId: null, staffId: null, requestId } };
  try {
    return await tryWait(ctx, job, wait, deps);
  } catch (error) {
    if (endsRun(error) || ctx.signal.aborted) throw error;
    let failure = error;
    try {
      await postpone(job, wait, 'internal_error', deps.now);
    } catch (second) {
      if (endsRun(second)) throw second;
      failure = second;
    }
    const name = failure instanceof Error ? failure.name : 'Error';
    throw new Error(`${INVOICING_TAX_RETRY_JOB}: an attempt failed (${name})`);
  }
}

/** One run of `invoicing.tax_retry`: the due waits of the tenant, each tried once. */
export async function retryTaxWaits(ctx: RetryContext, deps: VatDeps = {}): Promise<JobResult> {
  // The runner asks for the provider's feature only. A workspace whose invoicing is switched off posts
  // nothing: its waits stay, as with the other feature off.
  const api = platformApi();
  const runtime = await api.tenant_runtime(ctx.tenantId);
  if (runtime === null) return;
  const billing = await api.billing_state(ctx.tenantId);
  if (!jobFeatures(runtime.features, billing).includes('invoicing.core')) return;
  const now = deps.now ?? (() => new Date());
  return runDueWaits(ctx.db, {
    attempt: (wait) => attempt(ctx, wait, { ...deps, now }),
    clock: now,
    signal: ctx.signal,
  });
}

/** Defines `invoicing.tax_retry` and its schedule, unless this process knows it already. */
export function registerInvoicingTaxRetryJob(deps: VatDeps = {}): void {
  if (jobByName(INVOICING_TAX_RETRY_JOB)) return;
  const job = defineJob({
    name: INVOICING_TAX_RETRY_JOB,
    queue: 'automation',
    feature: 'finance.tax_provider',
    // It issues legal documents and asks a provider that costs money.
    account: 'waits',
    handler: (ctx) => retryTaxWaits(ctx, deps),
  });
  defineSchedule({
    name: INVOICING_TAX_RETRY_JOB,
    job,
    everySeconds: TAX_RETRY_EVERY_SECONDS,
  });
}
