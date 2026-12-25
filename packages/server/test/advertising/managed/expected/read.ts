// Expected results of managed accounts (TADMS02b): which accounts are opened for a tenant (Q41.1217),
// how much money may move (Q41.1240 to Q41.1243) and the six fixed timelines (Q41.1282). Every number
// was worked out by hand from the spec, before the code: a rule that disagrees with one is wrong, or the
// spec says why the number is. This file holds the types and the readers, which refuse a wrong form.
import { readdirSync, readFileSync } from 'node:fs';
import { z } from 'zod';

/** A whole number of minor units; `z.int()` also refuses what is beyond the safe integers. */
const minor = z.int();
const count = z.int().min(0);
const instant = z.iso.datetime({ precision: 3 });
const filled = z.string().trim().min(1);
const platform = z.enum(['google', 'meta', 'microsoft', 'tiktok', 'linkedin']);

// ---------- which accounts to open: the members of choose-rules.ts ----------

const choiceRequest = z.strictObject({
  accountId: z.uuid(),
  state: z.enum([
    'waiting',
    'ready',
    'sending',
    'unknown',
    'made',
    'open',
    'refused',
    'leaving',
    'left',
  ]),
  reason: filled.nullable(),
  waitingSince: instant.nullable(),
  waitsFor: z.enum(['staff', 'tenant']).nullable(),
  passedOverAt: instant.nullable(),
  wantedBy: z.enum(['choice', 'asked']),
  barredAt: instant.nullable(),
});
const choicePlatform = z.strictObject({
  canOpen: z.boolean(),
  request: choiceRequest.nullable(),
  managedAccountId: z.uuid().nullable(),
  connectedAccountId: z.uuid().nullable(),
});
const choiceInput = z.strictObject({
  now: instant,
  tenant: z.enum(['off', 'starting', 'on', 'stopping']),
  only: platform.nullable(),
  wanted: z.array(platform).nullable(),
  noAnswerSince: instant.nullable(),
  platforms: z.strictObject({
    google: choicePlatform,
    meta: choicePlatform,
    microsoft: choicePlatform,
    tiktok: choicePlatform,
    linkedin: choicePlatform,
  }),
});
/**
 * `states`: compare by platform, because the spec gives the list no order. Of `not_possible` it does not
 * say the `id` either, so there is none here. `passedOverAt` has each platform whose request is `waiting`
 * or `ready`; a platform that is not named is the same as null.
 */
const choiceExpect = z.strictObject({
  open: z.array(platform),
  places: z.int().min(1),
  filled: count,
  begin: z.array(platform),
  leave: z.array(platform),
  nothingToOpen: z.boolean(),
  states: z.array(
    z.union([
      z.strictObject({ id: z.uuid(), platform, state: z.enum(['ready', 'preparing']) }),
      z.strictObject({ platform, state: z.literal('not_possible') }),
    ]),
  ),
  passedOverAt: z.partialRecord(platform, instant.nullable()),
});
const choiceAnswer = { why: filled, given: choiceInput, expect: choiceExpect };
/** `next`: the same tenant later, in order: what changed, and the answer after the change. */
export const choiceCase = z.strictObject({
  id: filled,
  ...choiceAnswer,
  next: z.array(z.strictObject(choiceAnswer)).optional(),
});
export type ChoiceCase = z.infer<typeof choiceCase>;

// ---------- how much money: the members of deposit-amount.ts and deposit-loss.ts ----------

const depositFact = z.strictObject({
  id: filled,
  deltaMinor: minor.refine((n) => n !== 0),
  movedMinor: minor.nullable(),
  cause: z.enum(['top_up', 'lower', 'idle', 'stopped', 'leaving', 'staff', 'outside', 'loss']),
  state: z.enum(['ready', 'sending', 'unknown', 'done', 'failed']),
  failedHow: z.enum(['answer', 'silence', 'staff']).nullable(),
  sentAt: instant.nullable(),
  transactionId: filled.nullable(),
  transfer: z.boolean(),
  netMinor: minor.nullable(),
  endedAt: instant.nullable(),
});
const moneyGiven = z.strictObject({
  /** `seenMinor` as it is kept: deposits in claimed since the reading added, those back done since off. */
  account: z.strictObject({
    rows: z.array(depositFact),
    spentMinor: count,
    seenMinor: minor.nullable(),
  }),
  balanceMinor: minor,
  /** For `freeMinor`: its `putIns` are the `putIn` of this account and `otherPutIns`. */
  receivedMinor: minor.nullable(),
  costs: z.array(count.nullable()),
  otherPutIns: z.array(count.nullable()),
  /** For `monthMinor`, with the `putIn` of this account and `balanceMinor`. */
  limitMinor: count,
  nextLimitMinor: count.nullable(),
  figuresMonthMinor: count,
  baseMinor: minor.nullable(),
  spentBeforeMonthMinor: count,
  /** For `amountIn`. */
  needMinor: count.nullable(),
  minInMinor: count.nullable(),
  /** For `heldMinor`. */
  untilEndMinor: count.nullable(),
  /** For `amountBack`, with `balanceMinor`; `lower` takes `month` and `free` of `expect`. */
  back: z
    .strictObject({ how: z.enum(['all', 'lower']), maxBackMinor: count.nullable() })
    .optional(),
});
export const moneyState = z
  .strictObject({
    id: filled,
    why: filled,
    given: moneyGiven,
    expect: z.strictObject({
      putIn: count,
      free: minor,
      month: minor,
      /** What `amountIn` answers. */
      in: z.strictObject({ deltaMinor: count, small: z.boolean() }),
      held: count,
      back: minor.max(0).optional(),
      /** What `unexplained` answers, where it is not 0. */
      unexplained: z.int().min(1).optional(),
    }),
  })
  .refine((s) => (s.given.back === undefined) === (s.expect.back === undefined), {
    message: 'back: given and expected together',
  });
export type MoneyState = z.infer<typeof moneyState>;

// ---------- the six timelines ----------

const step = {
  hour: count,
  why: filled,
  /** `putIn` of each TikTok account of the tenant after this step; empty once the tenant is deleted. */
  putIn: z.record(filled, count),
};
const account = filled;
/** `none`: the answer was lost. `movedAtHour`: when the platform really did it; null: never. */
const sent = {
  answer: z.enum(['done', 'refused', 'none']),
  movedAtHour: count.nullable(),
};
export const timelineStep = z.discriminatedUnion('event', [
  z.strictObject({ ...step, event: z.literal('paid'), minor: z.int().min(1) }),
  /** The job runs and the account needs `wantMinor` beyond its balance: this much goes, 0 when `sent` is null. */
  z
    .strictObject({
      ...step,
      event: z.literal('in'),
      account,
      wantMinor: z.int().min(1),
      deltaMinor: count,
      sent: z.strictObject({ deposit: filled, ...sent }).nullable(),
    })
    .refine((s) => s.deltaMinor <= s.wantMinor && s.deltaMinor > 0 === (s.sent !== null)),
  z.strictObject({
    ...step,
    event: z.literal('back'),
    account,
    deltaMinor: z.int().max(-1),
    sent: z.strictObject({ deposit: filled, ...sent }),
  }),
  /** Really spent at the platform: so much more. Nobody of ours knows it yet. */
  z.strictObject({ ...step, event: z.literal('spent'), account, minor: z.int().min(1) }),
  /** So much more of the spending stands in the figures from now on. */
  z.strictObject({ ...step, event: z.literal('reported'), account, minor: z.int().min(1) }),
  /** The balance is read. `reversedMinor`: the row `loss` above 0 that this reading brings. */
  z.strictObject({
    ...step,
    event: z.literal('reading'),
    account,
    balanceMinor: minor,
    reversedMinor: z.int().min(1).optional(),
  }),
  /**
   * The list is read completely and holds this entry, not seen before; null: nothing new. `deposit`: the row
   * that becomes `done` by it, or is and gets its id. `silence`: the row that this read ends as `failed`.
   */
  z.strictObject({
    ...step,
    event: z.literal('list'),
    account,
    entry: z.strictObject({ id: filled, deltaMinor: minor, atHour: count }).nullable(),
    deposit: filled.nullable(),
    silence: filled.optional(),
  }),
  /** The platform suspends the account and shows no balance: it keeps this much. */
  z.strictObject({ ...step, event: z.literal('suspended'), account, keptMinor: z.int().min(1) }),
  /** The suspension ends: this much lies in the account again. */
  z.strictObject({ ...step, event: z.literal('lifted'), account, minor: z.int().min(1) }),
  z.strictObject({ ...step, event: z.literal('written_off'), account, minor: z.int().min(1) }),
  /** `accounts.close { force: true }`. The tenant may come back with a new account. */
  z.strictObject({ ...step, event: z.literal('force'), account }),
  /** The tenant is closed. */
  z.strictObject({ ...step, event: z.literal('closed') }),
  z.strictObject({ ...step, event: z.literal('deleted') }),
]);
export type TimelineStep = z.infer<typeof timelineStep>;

export const moneyTimeline = z
  .strictObject({
    id: filled,
    title: filled,
    steps: z.array(timelineStep).min(1),
    expect: z.strictObject({
      why: filled,
      /** What really left for TikTok in all, less what really came back. */
      outMinor: count,
      /** What stays written down when nobody looks any more. */
      leftMinor: count.optional(),
      /** A task that is then open for staff; others may be open beside it. */
      openTask: filled.optional(),
    }),
  })
  .refine((t) => t.steps.every((s, n) => n === 0 || s.hour >= (t.steps[n - 1]?.hour ?? 0)), {
    message: 'the hours do not run on',
  });
export type MoneyTimeline = z.infer<typeof moneyTimeline>;

// ---------- readers ----------

const here = new URL('./', import.meta.url);
const attacks = new URL('../attacks/', import.meta.url);
const read = (name: string, from: URL): unknown =>
  JSON.parse(readFileSync(new URL(name, from), 'utf8'));

/** The twelve tenants of `choice.json`. */
export const choiceCases = (): ChoiceCase[] => z.array(choiceCase).parse(read('choice.json', here));

/** The thirty-five states of `money.json`. */
export const moneyStates = (): MoneyState[] => z.array(moneyState).parse(read('money.json', here));

/** The timelines `attacks/money-1.json` to `money-6.json`, in that order. */
export const moneyTimelines = (): MoneyTimeline[] =>
  readdirSync(attacks)
    .filter((name) => /^money-\d+\.json$/.test(name))
    .sort()
    .map((name) => moneyTimeline.parse(read(name, attacks)));
