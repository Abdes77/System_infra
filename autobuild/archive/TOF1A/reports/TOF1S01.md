STATUS: BLOCKED

The code of the step is complete and its own checks pass. Two of the four long checks do not hold, so
"the gate runs the long ones" is not met:

1. `node tools/verify.mjs --only test --shard 1/4` needs more than its limit of 1,200 s in
   `autobuild/plan.json`. No test fails.
2. `node tools/verify.mjs --only test --shard 4/4` ended with exit 1 (one failed test), and also needs
   more than 1,200 s.

## The four quarters

None of them was run in this attempt. Figures of the track session on this working tree, each quarter
once to its end; for 1/4 the log of the gate was read as well.

| Quarter | Exit | Time | Files | Tests | Failed | Limit |
| --- | --- | --- | --- | --- | --- | --- |
| 1/4 | green | 1,268 s | 961 | 45,995 | 0 | 1,200 s: over |
| 2/4 | 0 | 1,108 s | 961 | 45,355 | 0 | inside |
| 3/4 | 0 | 1,181 s | 961 | 46,288 | 0 | inside, by 19 s |
| 4/4 | **1** | 1,356 s | 962 | 36,344 | **1** | 1,200 s: over |

- Quarter 1/4 in the gate (`autobuild/logs/TOF1S01.build.1.log`): `Test Files 951 passed | 10 skipped
  (961)`, `Tests 45970 passed | 25 skipped (45995)`, `Duration 1265.73s`. The limit is in the plan,
  which a builder does not edit.
- The failed test of 4/4: `packages/server/test/connectors/call.test.ts:1001`, "callConnector: no
  transaction open during the gate call takes an exclusive lock on the connection and call tables while
  the server answers": expected `'55P03'` to be `'free'`. The track session looks into it.

**Is this step the cause of it?** No direct cause was found; an indirect one is not ruled out.
- The test asks for an exclusive lock on `tenant.connector_calls` and `tenant.integration_connections`
  and waits 3 s. `55P03` says that another session held one of the two for longer. Which one is not
  known: the output does not name it.
- Read for it: the diff and the four new files name neither table, take no lock and purge no tenant.
  The function and the new test rows are in the schema `platform`; `terms.test.ts` starts signups and
  makes no workspace of them.
- `call.test.ts` alone passed three times out of three in this attempt (104 of 104 each), before the
  word came not to run it. That shows it can pass on this tree when no other file runs. It does not
  show why it failed in the quarter.
- The step adds two test files, so it adds some load and may change what runs beside what.
- There is no run of 4/4 without this step to compare with.

**Needed to go on:** a higher limit for the quarters (1/4 and 4/4 at least; 3/4 has 19 s left) or more
parts, and the cause of the failure in `call.test.ts`. No code, test or limit was changed for either.

## Done when

This attempt changed no code and no test; it read the work of attempt 1 and ran the short commands on it.

| Command | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck` | exit 0, 11 s |
| `node tools/verify.mjs --only lint` | exit 0, 23 s |
| `node tools/verify.mjs --only check` | exit 0, 140 s, `check ok: layout, pins, licences, ... selftest` |
| `node tools/checks/frozen.mjs` | exit 0, `frozen ok: 54 frozen files match the manifest` |
| the server run of the brief (signup, billing, isolation, matrix, assistant) | exit 0, 78 files, 3,466 tests passed |
| the db run of the brief (platform, security, contract) | exit 0, 39 files, 2,099 tests passed |
| `pnpm test` of `deploy-mode.test.ts`, `terms.test.ts`, `offer-get.test.ts` | exit 0, 3 files, 113 tests passed |

- **`terms`, on own plans and offers:** holds. `terms.test.ts`, "signup.terms": plan offer, prospect
  offer, code, private plan by a code, card and no card, no offer, no price, tax said and not said,
  totals, six cases of the limits, seats 0 and 100,001 `out_of_range`, a fraction refused.
- **The limits:** holds. "asking teaches nobody anything": tries shared between `terms` and `start` both
  ways, by user and by address; the 61st question refused; one signup with a code and three changes of
  seats; refusals equal byte for byte; no word of the reason in the log.
- **`seen`:** holds. "seen of signup.start": each field wrong gives `terms_changed` and leaves no signup,
  funnel event, mail or object in the stand-in; right and absent go on; a forged `amount` changes
  nothing of what is paid.
- **The payment service away:** holds. "the payment service is away", with the connection cut and with an
  answer 500: without a card it goes on, with a card and without an offer the error stays.
- **`offer-get.test.ts` as `erp_client`:** holds. Every key, null for unknown and ended, limits that are
  no map, no other column.
- **The registrations:** hold. Assistant rule `never`, both isolation inputs, `matrix.test.ts`,
  `client-role.extras.json`, `client-functions.test.ts`, `platform-api.test.ts`, the row CF-7 (TOF1S01).
- **No frozen file changed:** holds, see the table.
- **Every short command exits 0:** holds, see the table. The two file checks of the plan (the four new
  files; the lines `Deploy:` and `## Closing block` here) read this report and are left to the gate.
- **The gate runs the long ones:** does not hold, see above.

Deploy: one additive migration, `packages/db/migrations/platform/4200_offer_get.sql` (it creates `platform_api.offer_get`, replaces nothing), applied with `pnpm db:migrate` before the new code: `signup.terms` calls it.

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
| `seen` / `terms_changed` | `start` | ask `terms` again and show them; nothing was started |
| `planKey` / `no_price` | `start` | it would have to be paid and has no price; `terms` answers `price: null` |

- A code that gives nothing is no issue in `terms`: the answer is that without a code.
- Not signed in is `UNAUTHENTICATED`. A fraction of a seat is refused by the contract, without one of these issues.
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
- `docs/ARCHITECTURE.md` (one word, `terms` in the list of `signup`) and
  `packages/server/test/tenant-domain/deploy-mode.test.ts` (`terms` refuses too where self-signup is off)
  are outside "Owns"; both belong to the new procedure.
- `sale-price.ts` also exports `isPriceAway`, which tells an error of the payment service from any other.
- With `seen`, `start` compares before it says `no_price` (a line in `docs/DECISIONS.md`).

Skipped: none. No live check belongs to this step; only the stand-in was called. No command was refused.
