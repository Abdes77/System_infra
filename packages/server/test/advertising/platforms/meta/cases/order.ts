// The order of requests at Meta: which leave for each kind of change, what each is called, how a lost
// answer is cleared up, which can raise spending, and how the change ends (Q41.1545 to Q41.1551,
// Q41.1554). `order.json` was written from the spec before `nextStep`, by somebody who does not write
// that code; what builds `nextStep` runs every case and changes none.
import { readFileSync } from 'node:fs';
import { z } from 'zod';

export interface OrderStep {
  /** `<A>`, `<B>`, `<C>`: our ids of ad sets. null: a step of the core whose key the spec does not name. */
  key: string | null;
  /**
   * 'core': a step that the table of Q41.1545 leaves to `defaultStep`, or the one of a lead form. The checks
   * before a start are the binding's, and so is what the table names without `defaultStep`.
   */
  from: 'core' | 'binding';
  /** A name of the wire, or `readDsaDefaults` / `setDsaDefaults`. */
  operation: string;
  /** null: the core owns the read-back (a lead form is found again by its marker). */
  after: 'marker' | 'value' | 'repeat' | null;
  /** What the core counts as raising (Q41.1519, 4): never a step of `set_account_cap`. */
  raises: boolean;
  /** When it is built, in milliseconds from the first step. Left out: 0; no step after a later one leaves it out. */
  atMs?: number;
  /** What of the case's facts is another from this step on: each member named here replaces the old one whole. */
  facts?: Record<string, unknown>;
  /** The ids it names besides the account. 'object': what this step changes, the ad set of its key if it has one. */
  names: string[];
  /** What the wire makes of Meta's answer, only what matters here; or `{ error: { class, code } }`. */
  answer: unknown;
  /** `waitWhen` answers this time: the step is not recorded, and the same one is built again after it. */
  waitMs?: number;
}

export interface OrderCase {
  /** `<change>.<what>`. */
  id: string;
  /** `Q41.1547`, or with its point `Q41.1547.2`. */
  requirement: string;
  /** A row of the table of Q41.1545. */
  change: string;
  origin: 'managed' | 'connected';
  /** The situation, in one sentence. */
  given: string;
  /** Only what the case needs, by the names of `FACTS`. */
  facts: Record<string, unknown>;
  /** The requests that leave, in order; none when nothing is sent. */
  steps: OrderStep[];
  /** 'waiting': a person must settle a refusal (Q41.1553, 4). 'in_flight': the core tries again by itself. */
  end: 'applied' | 'failed' | 'waiting' | 'in_flight';
  /** The refusal, Meta's code as the wire writes it, or 'not_confirmed'; null when nothing was refused for good. */
  code: string | null;
}

/**
 * What a case may say about its situation. A fact that a case leaves out never stands in the way of the
 * change: its places are found, its campaign has an end day, and the like. One that holds null is unknown.
 */
export const FACTS = {
  action: 'what the change asks for: status, toMinor, toDay, endDay, bid, moreMinor, ad',
  objectRow: 'the kind of the object that a status is for',
  goal: 'the goal of the campaign; left out: visits',
  campaign:
    'of the plan: categories, bid, and targeting.places: left out, the United States; null, nobody knows them',
  managedPlaces:
    "'any': played without the shared rule, as on the day it is lifted; left out: with it",
  campaignRow: 'of the mirror: the last day of the campaign',
  adGroupRows: 'of the mirror: the ad sets that are not removed now, in the order they are served',
  appliedBid: 'the last bid of the campaign that was applied; null: unknown',
  advertiser: 'legalName: the customer; payerName: our own company; null: nobody told us',
  account:
    'spentMinor: our own figures; shareLeftMinor: the share of the funds left; null: unknown',
  currency: 'left out: USD, and all amounts are cents',
  assets: 'ids found or uploaded before; a place, picture, video or form it lacks is not there yet',
  media: 'the files of an ad: mime, bytes (how many)',
  identityId: 'the Page; null: none is known',
  points: "points of live.json; one that is left out is 'open'",
} as const;

const facts = z.partialRecord(z.enum(Object.keys(FACTS) as (keyof typeof FACTS)[]), z.unknown());
const instant = z.int().min(0);
const step = z
  .strictObject({
    key: z.string().min(1).nullable(),
    from: z.enum(['core', 'binding']),
    operation: z.string().regex(/^[a-z][A-Za-z]+$/),
    after: z.enum(['marker', 'value', 'repeat']).nullable(),
    raises: z.boolean(),
    atMs: instant.optional(),
    facts: facts.optional(),
    names: z.array(z.enum(['page', 'campaign', 'ad_set', 'picture', 'video', 'form', 'object'])),
    answer: z.json(),
    waitMs: instant.min(1).optional(),
  })
  .refine((s) => s.from === 'core' || (s.key !== null && s.after !== null), {
    message: 'only a step of the core may leave its key or its read-back open',
  });
const orderCase = z
  .strictObject({
    id: z.string().regex(/^[a-z0-9_]+\.[a-z0-9_]+$/),
    requirement: z.string().regex(/^Q41\.\d{4}(\.\d{1,2})?$/),
    change: z.string(),
    origin: z.enum(['managed', 'connected']),
    given: z.string().min(1),
    facts,
    steps: z.array(step),
    end: z.enum(['applied', 'failed', 'waiting', 'in_flight']),
    code: z.string().min(1).nullable(),
  })
  .refine((c) => c.id.startsWith(`${c.change}.`), { message: 'the id must begin with the change' })
  .refine((c) => (c.code !== null) === (c.end === 'failed' || c.end === 'waiting'), {
    message: 'a code belongs to a change that failed or waits for a person, and only there',
  });

/** Checks what `order.json` holds. Throws with the id of the case and the member that is wrong. */
export function readOrderCases(json: unknown): OrderCase[] {
  const { cases } = z.strictObject({ cases: z.array(z.unknown()).min(1) }).parse(json);
  return cases.map((value, index) => {
    const read = orderCase.safeParse(value);
    if (read.success) return read.data;
    const { id } = z
      .object({ id: z.string() })
      .catch({ id: `number ${index}` })
      .parse(value);
    const wrong = read.error.issues.map((i) => `${i.path.join('.') || 'case'}: ${i.message}`);
    throw new Error(`order.json, ${id}: ${wrong.join('; ')}`);
  });
}

export function orderCases(): OrderCase[] {
  return readOrderCases(JSON.parse(readFileSync(new URL('order.json', import.meta.url), 'utf8')));
}
