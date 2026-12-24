Verify: exit 0 in 2252 s

One low fault fixed and two missing assertions added. Nothing serious was found: every planted permission and tenant fault was caught by the tests as they were. Of the money faults, two that could matter were not, and are now.

## Problems found

| # | How serious | Problem | Change |
| --- | --- | --- | --- |
| 1 | low | A tenant id sent in capitals is accepted, and was used as sent. `funds.refund` then wrote it in capitals into the metadata of the credit note at Stripe, where every other object of the tenant has it in lower case. The money and the tenant were right. | `openTenant` in `packages/server-admin/src/procedures/advertising/funds.ts` hands on the id in lower case. The refund test in `packages/server-admin/test/advertising/funds.test.ts` now asks with capitals and checks the metadata; it failed before the change. |
| 2 | test gap | No test looked at our fee on the smaller renewal that money put in makes: with a fee of 0 there, everything passed. The code was right. | `staff.test.ts`, "too little: a smaller renewal is due", checks `feeBp` 1,500 and `feeMinor` 3,150. |
| 3 | test gap | No test said that the currency of the ledger goes before the one of the funding row in a correction. The code was right. | `staff.test.ts`, "refused: nobody but staff ...", has a case with the two different. |

As the brief asks, `autobuild/FABLE_OWED.md` has one more line. No frozen contract file was changed by the step or by this review. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Planted faults

40 faults, one at a time, each against `staff.test.ts` and `funds.test.ts`, each taken out again. After the last one I read the whole `git diff`: only the changes above are in it. 39 are caught, 2 of them only since the new assertions; 1 changes nothing.

**Permissions and logs**

| Fault | Caught by |
| --- | --- |
| `adjust` needs only `advertising.read`; the same for `refund` | "each procedure without its permission", "support reads and cannot write" |
| the engine lets anybody correct or pay back | "refused: nobody but staff", "nobody but staff" |
| `adjust` listed as read only; opened as `config_read`; its reason not redacted | "adjust: booked with the staff actor, one row in each log" |

**Tenant boundary and what is shown**

| Fault | Caught by |
| --- | --- |
| `compare` opens the tenant of the first line for every line | "compare: line by line in the order given" |
| an unknown tenant passes | "a malformed tenant id, and a tenant that does not exist" |
| the tenant id used as sent | "refund: pays back at Stripe once" (new check) |
| the address of the payment page in the overview | "a running tenant with a raise that is not paid" |
| a page repeats the row of the cursor | "in pages, newest first", "list: page by page" |
| markers known by the note, not the key | "every kind by its code", "a reason that reads like a marker" |
| failed refunds not shown; failed ones always among the open; `waiting` ones not open | "refunds that wait and that failed" |

**Money: correction and renewal**

| Fault | Caught by |
| --- | --- |
| another ledger key for each call | "the same request twice books once" |
| a fee booked with the correction | 26 cases |
| no `day` | "up and down, with the day of the clock" |
| `below_zero` not named | "below 0, and a refund while spending is open" |
| no `lowered` event | "up and down, with the day of the clock" |
| what was left before is wrong in the audit row | "adjust: booked with the staff actor" |
| the currency of the funding row first | not caught at first; now "refused: nobody but staff ..." |
| a repeat renews again | "the same request twice: one renewal" |
| money taken out renews; renews without the key | "money taken out, collection ended or the key off" |
| the present month taken as over; no new renewal made | "two turns of the month", "adjust: money put in makes the unpaid renewal anew" |
| fee of the new renewal 0 | not caught at first; now "too little: a smaller renewal is due" |
| nobody told of a renewal of 0 | "two turns of the month" |
| Stripe not told of the void; the answer given before it is | "the old invoice was paid meanwhile" |

**Money: refund and comparison**

| Fault | Caught by |
| --- | --- |
| open spending not asked | "while spending is open" and 3 more |
| the open share of lead finding ignored | "lead finding under way", "this process has no port" |
| a refund whose answer was lost not followed | "the answer lost, the tenant open", and "closed" |
| refund with the cause `stopped` | "a failed refund again" |
| corrections left out; every account counted; the month of booking, not of the day | "the spending of the account in the month" |
| 101 basis points still `ok` | "just above 1%", "a hair above 1%" |
| another currency may be `ok` | not caught, and changes nothing: the ledger counts as 0 there, so the difference is 100%, and an invoice of 0 has its own branch, which is tested |

I planted none in the `tenant_id = $1` of the two new queries: the row policies of the database hold there as well, so taking it out would show nothing.

## Callers and readers followed

- `openRefunds`: the new option is used by `fundsOverview` alone; every other caller gets `sending` and `waiting` as before.
- `FundsError`: `path` is optional; the callers in `set-budget.ts` and `agreement.ts` are as before. The staff procedures name `bad_input`, `below_zero` and `spend_open`; the other two codes cannot come from the functions they call.
- `advertising.funds.lowered` with the new cause `adjusted`: nothing on this branch reads the cause yet.
- `adjustFunds`, `staffRefund`, `fundsOverview`, `fundsRows`, `ledgerSpendOf`, `checkInvoiced`, `compareSpend`: called by the five procedures only.
- Tables: `ads_funds`, `ads_charges`, `ads_funding` and `ads_refunds` are written only through functions that were there. The request id has at most 64 characters and fits the ledger key; a reason of 500 characters fits `note`.

## Left as it is, for the next steps

- **No staff log row after a late fault.** The app writes `platform.staff_audit` once a call has succeeded. If a call commits and then fails on something other than Stripe, that row is missing; the tenant's own log has the change with the staff id. All staff procedures without a transaction of their own work this way.
- **A closed tenant that was never stopped** is refused with `spend_open`, as the builder says. This follows contract section 13; TADYS13b stops it.
- **A tenant without a currency cannot be corrected**, as the builder says; TADYS13c has to show that refusal.
- `platform.staff_audit` keeps the input as sent, so an id in capitals stands there in capitals.

## What I ran

| Command | Result |
| --- | --- |
| `npx vitest run` on `staff.test.ts` and `packages/server-admin/test/advertising`, before any change | 4 files, 78 tests passed |
| the 40 planted faults, each with `staff.test.ts` and `funds.test.ts` | as above |
| the new tenant id check before its fix | failed, as it should: 1 of 64 |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `node autobuild/steps/verify-proof.mjs tests TADYS13d ...` with the suites of the gate, all of `staff-roles`, and `tenant-access` | 18 files, 777 tests passed |
| `dropdb erp_test`, `pnpm db:setup`, `pnpm db:migrate --target test` | exit 0, 173 migrations applied |
| `node autobuild/steps/verify-proof.mjs run TADYS13d`, once, after the last source change | exit 0 in 2252 s; 1,965 files passed, 29 skipped; 80,532 tests passed, 54 skipped, 0 failed |
| `node autobuild/steps/verify-proof.mjs check TADYS13d packages/server-admin/test/advertising/funds.test.ts` | `ok` |

The usage limit stopped the review once, before the full run. No test process was left running.

## What I read

- `autobuild/steps/TADYS13d.md`; `TADY-contract.md` sections 11, 12 (in part), 13 and 17; parts of `autobuild/SPEC.md`; the builder's report; the lines of the step in `docs/DECISIONS.md` and `docs/ARCHITECTURE.md`
- The diff of the step, with both new test files and both `support.ts` (that of the engine in part)
- In `packages/server/src/advertising/funds/`, in full: `staff.ts`, `refund.ts`, `refund-rows.ts`, `spend.ts`, `book.ts`, `fee.ts`, `charges.ts`, `renewal.ts`, `set-budget.ts`, `share.ts`, `deps.ts`, `tell.ts`, `agreement.ts`, `amounts.ts`, `ledger.ts`, `failure.ts`, `key-off.ts`. In part: `invoice.ts`, `sync.ts`, `events.ts`. Not opened: `coverage.ts`; `job.ts` was only searched
- `packages/server/src/tenant-admins.ts`; `billing/stripe.ts` and `auth/members.ts` in part
- `packages/api-contract-admin/src/advertising/funds.ts`; `roles.ts` in part
- `packages/server-admin/src/`: `procedures/advertising/funds.ts` (the diff), `tenant-access.ts`; `audit.ts`, `app.ts` and `procedures/overrides.ts` in part
- Migration 4105; `apps/admin/server/hosted.ts`; `autobuild/steps/verify-proof.mjs` in part
