No changes needed.

Step TOF1S01a, diff `a3dd7e91e8..19bba7e878`. No source file, test or document was changed by this
review. No frozen contract file was changed by the step or by the review.

## What was checked by reading

- **`signup.terms`:** the order is that of the brief (signed in, deploy mode, limits, seats, plan,
  offer, `offer_get`, price). The shared parts are functions both procedures call (`seatsIssue`,
  `withinTries`, `soldTo`); nothing is written twice. It writes nothing. The refusal of a plan is the
  one of `start`, also when the offer that opened a private plan ends between two reads.
- **The limits:** calls are counted before anything is looked up, and `start` counts in the same order and
  with the same numbers as before. `signup.offer` and `signup.address` are shared by both procedures.
- **Limits in force:** `limitsWithSeats` and `applyTrial` are used, not copied, with the seats bought only
  for an offer with a card. `signin.network` is not said to be left out, as it never is.
- **`seen`:** it is read in `stillHolds` only, and no field of it reaches the database, Checkout, a log or
  the answer. The comparison is before `signup_create`. Without `seen` the calls to the payment service
  are those of before. An absent `tax` is not compared.
- **The payment service away:** only an error of the payment library counts as away, and only for an
  offer without a card. That includes a hosted deployment without a key (the library wraps it as a
  connection error; read, not run). In every other case the error stays.
- **`offer_get`:** active offers only; security definer, fixed `search_path` with `pg_temp` last, revoked
  from public, granted to the two roles by name; no code, address, uses, creator, id or date in the answer.
- **`priceView`:** moved without a change; both users import it from the new place.
- **Registrations:** assistant rule, isolation inputs, matrix, `client-role.extras.json`, `SURFACE`, the
  row of the threat model.
- **Tests:** they run against the database and the payment stand-in behind a relay; what they replace is a
  state between two calls, not the thing they prove. No test was weakened.
- **Rule 7:** nothing was copied from elsewhere; no dependency was added.

## What was run

| Command | Result |
| --- | --- |
| `node tools/checks/frozen.mjs` | exit 0, 54 frozen files match |
| `node tools/verify.mjs --only typecheck` | exit 0 |
| `node tools/verify.mjs --only lint` | exit 0 |
| `node tools/verify.mjs --only check` | exit 0 |
| `pnpm test` of signup, billing, the three isolation files, `matrix.test.ts`, assistant, `deploy-mode.test.ts` | exit 0, 79 files, 3,532 tests |
| `pnpm test packages/db/test/{platform,security,contract}/ packages/api-contract/` | exit 0, 50 files, 2,344 tests |

Not run: the whole `pnpm verify` (the brief forbids it for the reviewer too) and the six long parts of
`tof1-gate.mjs`, which are the gate's.

## Notes for later steps; not faults of this step

1. **Low, known before this step.** An offer that stops being valid between the comparison and its
   storing on the signup is dropped, and `start` answers with a `checkoutUrl` and no `trial`. The brief puts
   the comparison before the first write, so `seen` cannot cover this moment. The page of S02 should
   not send a visitor who confirmed an offer to the payment page when `trial` is missing from the answer.
2. **Low.** `docs/ARCHITECTURE.md`, "Which plan a signup may take", still describes the limits of
   `signup.start` alone. The tries with a code are now shared with `signup.terms`, and `seen` is not
   described there. The brief limits that file to what the patch changes, so it was left; the closing
   step of the track can add it.
3. **Low, as the brief orders.** An offer whose stored limits are the text of a map shows the plan's limits
   in `terms`, while the workspace would read the numbers in that text (`trialLimitsOf`). Migration 5984
   repairs such rows.
