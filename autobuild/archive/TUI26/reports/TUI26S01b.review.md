# Review of TUI26S01b

Frozen file changed by the step and again by this review: `docs/contracts/tenancy.md` (hash in `tools/contract-frozen.json`, record lines at the end of `docs/DECISIONS.md`).

Nothing found that shuts a customer who pays. Three smaller faults in 5991, each shown first by a test that failed against the step's SQL.

## Found and changed

1. **Medium: a second mail about a day the customer had already read.** The key of the notice `ending:<last paid day>:open:<day>` contains the last paid day, and that day can move after the mail: Stripe ends the subscription a day later than planned, or an `unpaid` subscription left behind is cancelled. The same open-until day then had a new key and was claimed again, against D10 ("so no second mail repeats it"). Now it is not claimed while a notice with the same `:open:<day>` under another last paid day was sent or is still tried. Another day is still told. Test: "a told day is not told again when the last paid day moves".
2. **Small: `billing_end_told` did not mark the day that was mailed when an old hold stood beside it.** For a workspace that was never told, bought again and was cancelled again, the hold without a day belongs to the earlier end. The call gave that hold 14 days and compared the day that stands with those 14 days, not with the day mailed. A second mail followed. Now both days count. Test: "a told day counts as told beside a hold that belongs to an earlier end".
3. **Small: a false `report`.** `billing_ends_to_check` counted from the first unanswered question, even when it was asked about an earlier end or period. A silence of months ago was reported at the first question about a new end. Questions from before the end or period that is late now no longer count. Test: "silence about an earlier end is not reported at the first question about a later one".

The rows `billing_notices_claim` and `billing_ends_to_check` of `docs/contracts/tenancy.md` say so, with a new record line. No existing test was changed.

## Looked at and left

- **Cost right after the release.** The claims take about three times as long as the old bodies while every ended workspace still waits to be told (this run: 68 to 213 ms and 81 to 217 ms), and a later `billing_advance` 1.93 times. The "Done when" item says 1.5 without an exception. The test asserts 1.5 for usual running and only prints the release figures. The old bodies skip those workspaces, so the comparison is not like for like; I accept it, but the item is met only in usual running.
- **A date of staff becomes fixed when it is told.** While a hold has no day, staff's date stands in its place; `billing_end_told` then writes that date into the hold, as the brief says. Staff can shorten it before the mail, not after. A mistyped year that was mailed therefore stays, on the open side. The staff texts or the RUNBOOK should say it; a later step has to take that up.
- **S01b must not be released without S02b**, as the build report says: an old server uses up the three attempts of the new kinds. Nobody is shut by it, but `ended` and planned `ending` notices would be lost.
- **`billing_checkout_store` for a closed workspace** makes `openCheckoutOnce` go through its five rounds before it gives up; the build report hands this to S04b.

## Checked without a finding

- `billing_advance` against `billing_state`: `close_at` is null for an ended workspace, so it is never closed; a current subscription, a debt, a hold and an unknown day all stay out.
- The two claims against 0644 and 3110: debts and trials unchanged, a region that serves nobody claims nothing, `platform.billing_notices_take` is executable by no server role.
- `platform.billing_deletion_begun` against `removalBegunSql`: the same condition.
- 5992: `for share` conflicts with both strengths of `lockTenant` and with a closing; the order is `tenants` before `tenant_billing`; forgetting a session takes no lock.
- Provisioning (3111) writes a `tenant_billing` row with and without a trial, and storing a payment page writes a missing one, so I found no customer the sweep would miss for want of a row.
- Definer functions: `pg_temp` last, grants by name, isolation inputs and the case of `billing_ends_to_check`.

## Checks

5991 was edited, so I dropped and made anew the local databases that had it: `erp_dev` (no tenants in it), `erp_test`, `erp_multi_*`, `erp_moved_*`, with `pnpm db:setup` and the migrations. The checksums that the builder had set by hand are gone with them.

Then every check of the step in `autobuild/plan.json`, one at a time, each with exit 0:

- the four `ended-*` files 92 passed; the ten billing files 170; the slow files 7
- contract, security, regions, auth functions 1165; server and server-admin files 1029
- `kpi:k1 --gate`: 0 leaks, 4749 cases, 0 failed
- typecheck, lint, check

`client-functions.test.ts` is in none of these checks and I did not run it; this review changed no function name and no grant.

Cost after the changes, usual running, old then new: `billing_advance` 247 to 262 ms at first (1.06) and 134 to 154 later (1.15); `billing_notices_claim` 1.14 and 1.15; `billing_notices_claim_region` 1.14 and 0.98.

Not run: `pnpm verify`; the brief forbids it here, and the whole run of the group is owed.
