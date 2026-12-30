// The day's caps on tax quotes (T15US11 and T15US13, Q15.137): a question to the tax provider for a
// draft costs money. One counter per tenant and UTC day and one per person, in the shared daily
// counters of `ai-limit.ts`: no table. No posting and no retry counts in these. Each quote leaves an
// audit row with who asked and for which draft, from which `taxQuotesToday` says who asked how often.
//
// A posting that asked and posted nothing (another total than the one sent, a closed period, a draft
// changed meanwhile) was a quote in all but name: the same call again asks again. Those count for
// their person and day by themselves (`postingQuestions`): a posting that succeeds or waits takes no
// place, nor does a question without an answer, and the caps of the quotes refuse none. A refused
// posting writes nothing in the workspace, so these leave no audit row and stand in no number of
// Settings, Usage.
// Server only.
import { taxQuotesPerDayOf, taxQuotesPerPersonDayOf } from '@erp/config';
import { AUDIT_LOG_SOURCE, commitChange, type TenantDb, ValidationError } from '@erp/db';
import { fillDailyKey } from '../ai-limit.ts';
import type { MoneyCallContext } from '../money/entities.ts';

export const TAX_QUOTE_ACTION = 'invoicing.document.tax_quote';

/** The draft a question is asked for. */
export interface QuotedDocument {
  typeId: string;
  id: string;
}

const refused = (code: string) => new ValidationError([{ path: 'quote', code }]);

/**
 * Counts one quote, right before the provider is asked, and writes down who asks; at `quote`
 * `too_many` when the workspace's day is used up, `too_many_person` when the caller's is. The
 * assistant asks as its user, so it counts for them. Exact also when many ask at once, and what the
 * workspace's day refuses takes nothing of it, so a raised limit helps on the same day; of the
 * person's own day a refusal can take a place only while others use up the last of the workspace's.
 */
export async function countTaxQuote(
  ctx: MoneyCallContext,
  { typeId, id }: QuotedDocument,
  now: Date,
): Promise<void> {
  const { userId, staffId } = ctx.actor;
  const ofAll = `tax-quotes:${ctx.tenant.id}`;
  const limit = taxQuotesPerDayOf(ctx.limits);
  // Asked with no room it adds nothing and says what is used.
  if ((await fillDailyKey(ofAll, 0, 1, now)).used >= limit) throw refused('too_many');
  // A name of its own, so that no reader of the one takes the other for it. A support session acts as
  // a member (`userId`) for one of the staff: it is the staff's day, not the member's.
  const own = `tax-quotes-of:${ctx.tenant.id}:${staffId ?? userId ?? 'nobody'}`;
  if ((await fillDailyKey(own, taxQuotesPerPersonDayOf(ctx.limits), 1, now)).added === 0) {
    throw refused('too_many_person');
  }
  if ((await fillDailyKey(ofAll, limit, 1, now)).added === 0) throw refused('too_many');
  await commitChange(ctx.db, {
    actor: ctx.actor,
    action: TAX_QUOTE_ACTION,
    object: { kind: 'record', id },
    // Judged by the caller, with the sight of every line.
    authorize: async () => {},
    validate: async () => {},
    apply: async () => {},
    audit: () => ({ typeId, changes: {} }),
    events: () => [{ topic: 'invoicing.tax.quoted', payload: { typeId, id } }],
  });
}

/** A person's postings of a day that may ask and post nothing: as many as their quotes, never none. */
const UNPOSTED_AT_LEAST = 20;
const unpostedLimitOf = (ctx: MoneyCallContext): number =>
  Math.max(taxQuotesPerPersonDayOf(ctx.limits), UNPOSTED_AT_LEAST);

/** The questions of one posting, as they count for its person. */
export interface PostingQuestions {
  /**
   * Right before the provider is asked: takes a place of the person's day, or refuses,
   * `too_many_person` at `quote`, when their postings of the day asked and posted nothing as often as
   * one person may.
   */
  beforeQuestion(): Promise<void>;
  /** The provider did not answer the last question: it gives its place back. */
  unanswered(): Promise<void>;
  /** The invoice is posted, or its draft waits: every place is given back. */
  settled(): Promise<void>;
}

/**
 * The places are taken before the question and given back after it, so the cap also holds many at
 * once, and a process that dies in between leaves its question counted. The shared counters only go
 * up: what is given back is a counter of its own, and the difference is what counts. It is read first,
 * and only grows, so never more than the cap are asked. In the counters alone: a refused posting
 * leaves nothing in the workspace, no audit row either.
 */
export function postingQuestions(ctx: MoneyCallContext, clock: () => Date): PostingQuestions {
  // Like the person's quotes: a support session's count for its staff member.
  const { userId, staffId } = ctx.actor;
  const whose = `${ctx.tenant.id}:${staffId ?? userId ?? 'nobody'}`;
  const askedKey = `tax-post-asked-of:${whose}`;
  const givenBackKey = `tax-post-given-back-of:${whose}`;
  /** When each place was taken: it is given back to that day. */
  const taken: Date[] = [];
  const giveBack = async (): Promise<void> => {
    const at = taken.pop();
    if (at === undefined) return;
    try {
      await fillDailyKey(givenBackKey, Number.MAX_SAFE_INTEGER, 1, at);
    } catch (error) {
      // The outcome of the posting stands, and may be a posted invoice: one place too few is no
      // reason to call it failed.
      const name = error instanceof Error ? error.name : 'unknown';
      console.error(`invoicing: tax question not given back, tenant ${ctx.tenant.id} (${name})`);
    }
  };
  return {
    async beforeQuestion() {
      const at = clock();
      const { used } = await fillDailyKey(givenBackKey, 0, 1, at);
      const { added } = await fillDailyKey(askedKey, unpostedLimitOf(ctx) + used, 1, at);
      if (added === 0) throw refused('too_many_person');
      taken.push(at);
    },
    unanswered: giveBack,
    async settled() {
      while (taken.length > 0) await giveBack();
    },
  };
}

/**
 * The quotes of the UTC day of `now`, all and by person, the most first; staff count in `used` only,
 * also where they act as a member.
 */
export async function taxQuotesToday(
  db: TenantDb,
  now: Date,
): Promise<{ used: number; people: { userId: string; used: number }[] }> {
  const rows = await db.read((tx) =>
    tx.query<{ user_id: string | null; used: number }>(
      `select case when a.actor_staff_id is null then a.actor_user_id::text end as user_id,
              count(*)::int as used
         from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.at >= $2::date::timestamp at time zone 'UTC'
          and a.action = $3
        group by 1
        order by used desc, user_id`,
      [tx.tenantId, now.toISOString().slice(0, 10), TAX_QUOTE_ACTION],
    ),
  );
  return {
    used: rows.reduce((sum, row) => sum + row.used, 0),
    people: rows.flatMap(({ user_id: userId, used }) =>
      userId === null ? [] : [{ userId, used }],
    ),
  };
}
