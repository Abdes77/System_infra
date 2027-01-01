STATUS: DONE

The saved patch of TOF1S01 was applied and is complete. New in this step: `tax` in `seen` of
`signup.start`, with its tests, and one line in `docs/DECISIONS.md`. Reading the whole against the brief
found nothing else to repair.

Whole run: owed until TOF1S03b
Deploy: one additive migration, `packages/db/migrations/platform/4200_offer_get.sql` (it creates `platform_api.offer_get` and replaces nothing), applied with `pnpm db:migrate` before the new code: `signup.terms` calls it.

**Not run here:** the six long parts of `autobuild/steps/tof1-gate.mjs`; they are the gate's. Only
`--list` of part 1/6 was asked ("phase build: everything runs"). The report of TOF1S01 names one test
that failed once in a full quarter, `packages/server/test/connectors/call.test.ts:1001` (a lock was held
longer than 3 s). Its cause was not found, it was not looked into here, and that file is in the gate's
parts, so it may show again.

## Done when

| Command | Result |
| --- | --- |
| `git apply --check`, then `git apply` of `autobuild/failed/TOF1S01.patch` | exit 0 |
| `node tools/verify.mjs --only typecheck` | exit 0, 79 s |
| `node tools/verify.mjs --only lint` | exit 0, 22 s |
| `node tools/verify.mjs --only check` | exit 0, 129 s, `check ok: layout, pins, licences, ... selftest` |
| `node tools/checks/frozen.mjs` | exit 0, `frozen ok: 54 frozen files match the manifest` |
| `pnpm test` of signup, billing, the three isolation files, `matrix.test.ts`, assistant, and `deploy-mode.test.ts` | exit 0, 79 files, 3,532 tests passed |
| `pnpm test packages/db/test/{platform,security,contract}/` | exit 0, 39 files, 2,099 tests passed |
| `pnpm test packages/api-contract` | exit 0, 14 files, 413 tests passed |
| the file check of `autobuild/plan.json` (four new files, the line in `docs/DECISIONS.md`) | exit 0 |

- **`terms`, on own plans and offers:** `terms.test.ts`, "signup.terms": plan offer, prospect offer,
  code, a private plan by a code, card and no card, no offer, no price, tax said and not said, totals of
  several seats, six cases of the limits (10 users and 10,000 records of the offer, the plan's own, fewer
  seats bought than the plan holds), seats 0 and 100,001 `out_of_range`, a fraction refused.
- **The limits:** "asking teaches nobody anything": tries shared between `terms` and `start` both ways, by
  user and by address; the 61st question refused; one signup with a code and three changes of seats stays
  inside; refusals of one kind equal byte for byte; no word of the reason in the log.
- **`seen`:** "seen of signup.start": each of the six fields wrong, `tax` alone included, gives
  `terms_changed` and leaves no signup, funnel event, mail or object in the stand-in, with a card and
  without. `tax` absent and the rest right goes on; all right goes on; `seen` absent goes on. A price that
  says something else of the tax than was seen is a difference. A forged `amount` equal to the real one
  changes nothing of what is paid.
- **The payment service away:** with the connection cut and with an answer 500. Without a card `terms`
  says `priceUnknown` and `start` goes on, whatever the price fields and `tax` say; a changed id or day
  refuses; back with an amount refuses. With a card and without an offer the error stays, nothing written.
- **`offer-get.test.ts` as `erp_client`:** every key, null for an unknown id and an ended offer, limits
  that are no map, no other column in the answer.
- **The patch is complete:** all 20 files the brief lists are in the working copy. It holds one more,
  `autobuild/PLAN_REVIEW.md` (see Deviations).
- **The registrations are complete:** assistant rule `never`, the isolation inputs of the procedure and
  the function, `matrix.test.ts` (reads and app scope), `client-role.extras.json`,
  `client-functions.test.ts`, `platform-api.test.ts`, the row CF-7 (TOF1S01) of the threat model.
- **No frozen file changed:** see the table; no file under `docs/contracts` or `test/contract` differs.

## Closing block

For S02. The contract is `packages/api-contract/src/contract/signup.ts`.

```ts
// signup.terms, input; each as in start
{ planKey?: string; offer?: string; seats?: number }

// signup.terms, output
{
  plan: { key: string; name: string; description: Record<string, string> };
  offer: {
    id: string;
    days: number | null;
    cardRequired: boolean;
    featuresOff: string[];                                   // keys, sorted; the page names them
    limits: { seats: number | null; records: number | null };
    title?: Record<string, string>;                          // not sent yet
    description?: Record<string, string>;                    // not sent yet
    kinds?: string[];                                        // not sent yet
  } | null;
  seller?: string;                                           // not sent yet
  price: {
    amount: number;                                          // per user, minor units
    currency: string;                                        // lower case
    interval: 'month' | 'year';
    tax: 'exclusive' | 'inclusive' | 'unspecified';
  } | null;
  seats: number;
  total: number | null;
  priceUnknown?: true;
  after: { kind: string; title?: Record<string, string> } | null; // kind now: 'charged' | 'read_only'
}

// signup.start, new optional input
seen?: {
  offerId: string | null;   // offer.id
  days: number | null;      // offer.days
  amount: number | null;    // price.amount, not total
  currency: string | null;
  interval: string | null;
  tax?: 'exclusive' | 'inclusive' | 'unspecified' | null; // price.tax; null: no price; absent: not compared
}
```

Issue codes, all as `VALIDATION` with `data.issues` of `{ path, code, message? }`:

| Issue | From | Meaning |
| --- | --- | --- |
| `signup` / `self_signup_off` | both | nobody signs up by themselves here |
| `signup` / `too_many_tries` | both | above one of the limits below |
| `seats` / `out_of_range` | both | not a number from 1 to 100,000 |
| `seats` / `too_few`, `too_many` | both | outside the plan's bounds; `message` is the bound |
| `planKey` / `unknown` | both | unknown, retired or not public, never told apart |
| `planKey` / `standard_unavailable` | both | no plan was named and the standard one is not sold |
| `seen` / `terms_changed` | `start` | ask `terms` again and show them; nothing was started |
| `planKey` / `no_price` | `start` | it would have to be paid and has no price; `terms` answers `price: null` |

The other issues of `start` (name, subdomain, region, codes by mail) are as before.

- A code that gives nothing is no issue in `terms`: the answer is that without a code.
- Not signed in is `UNAUTHENTICATED`. A fraction of a seat, or a word for `tax` that is none of the three,
  is refused by the contract, without one of these issues.
- The price cannot be read, with a card or without an offer: a server error in both, never "no price".

Buckets, per minute; a call is counted before anything is looked up:

| Bucket | Limit | Counts |
| --- | --- | --- |
| `signup.terms:<user>` | 60 | each `terms` |
| `signup.start:<user>` | 60 | each `start`, as before |
| `signup.offer:<user>` | 20 | `terms` and `start` with a code, together |
| `signup.address:<hash>` | 60 | the same, by client address |

A page asks `terms` once when it opens and once per change that has settled, not per key press.

## Existing code

No search was needed: nothing here is a generic format or protocol. `priceView`, `priceObjectOf`,
`judgeSale`, `limitsWithSeats`, `applyTrial` and `storedMap` are used, not copied. No dependency added.

Deviations:
- The patch also changes `autobuild/PLAN_REVIEW.md` (nine lines of the track session about the gates). They
  came with the command the brief orders; they were not written or edited here and were left as they are.
- `sale-price.ts` also exports `isPriceAway`, which tells an error of the payment service from any other.
- With `seen`, `start` compares before it says `no_price` (a line in `docs/DECISIONS.md`).
- An offer that stops being valid between the comparison and its storing on the signup is handled as
  before this step: the signup goes on without it, to the payment page. The brief places the comparison
  before `signup_create`, so `seen` does not cover that moment.

Skipped: none. No live check belongs to this step; only the stand-in was called. No command was refused.
