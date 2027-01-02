# Review of TOF1S06aa · Offers with versions, in the database

Four problems found and repaired, one circle of locks left open because neither of its two functions may be replaced here. The rest of the step holds.

Changed frozen contract file of this step (by the builder, not by this review): `docs/contracts/tenancy.md`, rows `trial_offer_resolve`, `signup_set_offer` and `signup_mark_trial`. Read against the code: each sentence is true, and the record line in `docs/DECISIONS.md` names this file.

## Found and changed

| # | How serious | Problem | Change |
|---|---|---|---|
| 1 | High | **A circle of locks the header did not show.** `billing_clock_save` (5981) writes `tenant_billing` twice. The second write makes the foreign key look at the company's offer (11) while the lock of the token meter (13) is held. `tenant_take_offer` held the rows of the offer `for update` and then waited for the meter; `signup_mark_trial` held one `for update` while it could wait for somebody who waits for the meter. A run of all writers at once ended calls with "deadlock detected". | Both lock `for no key update`, for which a foreign key does not wait. The header of 4201 says it at 11 and under "Out of this order". Test: "a use that is not committed yet keeps no foreign key waiting". |
| 2 | Medium | **A company could come onto a retired plan.** `plans.save` retires a plan only while no company is on it, and a retired plan is sold to nobody, but `tenant_take_offer` did not look. | `OFFER_CHANGED`, decided under the lock of the plan's row. Test: "the plan of the next offer was retired, also while the call waits for it". |
| 3 | Medium | **A test that could make others red.** `offer-versions.test.ts` stored drafts and offers without days in the shared test database. `trials.offers.list` cannot answer such a row before S06b and says 500, so `packages/server-admin/test/trials/trials.test.ts` could fail when both ran at once. I saw it fail with such a row of my own; I did not catch the builder's file doing it. | The file has a database of its own (`scratchDatabases`), so its clean-up is gone. No case was taken out or loosened. |
| 4 | Low | **No test** for "the signup treats an offer without an end as no offer" (`packages/server/src/procedures/signup.ts`). | One case in `packages/server/test/signup/terms.test.ts`, with the answer of the database replaced, not a stored row. S09a changes it. |

Problems 1 and 2 were also tried by hand on a copy of the database with the functions of before and of now: before, the row was locked (55P03) in both functions and the retired plan was taken; now the row is free and the answer is `OFFER_CHANGED`.

Two lines for 1 and 2 are at the end of `docs/DECISIONS.md`. `4201_offers.sql` changed, so a local database that had it must be made again. I dropped and made again `erp_test`, `erp_multi_*` and `erp_moved_*`; that also shows the migration on an empty database, which the builder had not repeated.

## Left open

**`provision_tenant` and `billing_clock_save` can still wait for each other.** `provision_tenant` holds the offer's row `for update` for an offer with a card (since 0642) and then asks for the meter. It needs a plan that bills tokens beyond its allowance, a signup that paid, and a payment event of another company on the same version, at the same moment. PostgreSQL ends one of the two, which writes nothing; `signup.status` and the payment event ask again. It is older than this step by the text of the two functions; I did not run it on a database without 4201. **For whoever next replaces either function:** `for no key update` in `provision_tenant` ends it.

## The order of locks, drawn from the code

Numbers as in the header of `packages/db/migrations/platform/4201_offers.sql`. "Holds > waits for".

| Who | In turn |
|---|---|
| `signup_mark_trial` | 1 > 10 > 11 (one version) > 12 address, network > 11 (the other versions, by the trigger) |
| `signup_set_offer` | 1 > 11 `for key share` (foreign key) |
| Provisioning | 1 > 2 > 10 (`offer_family_lock`) > 11 `for update`, with a card only > the database row of `tenants_place` > 8 `for key share` > 13 > 11, 12 (its own family, free by then) |
| `tenant_take_offer` | 4 > 5 > 7 > 8 `for key share` > 10 > 11 > 12 address > 13 |
| Payment: subscription | 4 > 5 > 8 `for key share` > 6 > 13 |
| Payment: clock (`billing_clock_save`) | 5 > 7 > 13 > **11 `for key share`** |
| `trials.extend` | 5 > 7 > 13 |
| Staff: `plans.setLimit` | 8 `for update` > 13 |
| Staff: `plans.save` | 8 `for update`, then nothing |
| Staff: `trials.offers.save` of today | 8 `for share` > **11 > 9** (its own order) |
| Staff: `trials.offers.end` of today | 11, then nothing |
| Deletion of a company | 5 > 1 (provisioned ones) > 6 > 13 > 7 > the shelf of import profiles |

- **No circle** among these but the one left open. The header agrees with this drawing now.
- **Tried:** 22 connections for 60 to 90 seconds on a copy of the database, on plans with an allowance: signups on two families and two single offers, provisioning, `tenant_take_offer`, subscriptions, clocks, `trials.extend`, limits of plans, staff's changes, `billing_advance`, `meter_open`, deletions. Staff's changes, `trials.extend` and the deletion were their statements written again, not the procedures. Without the clock: no deadlock, in the order of today and in that of S06b. With it, after the repair: only circles that hold both functions named under "Left open".

## The questions of the brief

- **Can the numbers of a family come apart?** I found no way. In every run `uses` was the same on all versions and equal to the rows of `trial_uses`. A new version and a use that is not committed yet wait for each other in both directions.
- **Can a company that pays lose its plan?** No. The subscription is read after 4 and 5, and `billing_subscription_save` takes both. Whichever is first, the paid plan stands.
- **The trigger that clears the date to shut, and "TSET attack 3".** What that test protects still holds, by what the functions do. The test protects a company's preset (`setting_preset`). `tenant_offer_taken` writes `shut_until` alone, to null alone, for the company of the changed row. The client role cannot write `tenant_billing`, so only `tenant_take_offer` reaches the trigger, after its refusals. No caller chooses a value. It is the same form as `billing_clock_turned` (5985). "of what staff gave a company only a date to shut before the new end goes, all else stays" holds the rest. No repair needed.

## For later steps

- **S06b, the release:** a server of before locks the offer's row and then 9; the new one takes 9, 10, 11. Side by side they can wait for each other (seen in the run above). PostgreSQL ends one; staff save again. It belongs under `Deploy:`.
- **S06b, drafts:** opening an ended family makes every version of it `active`, also one that was a draft before the end. With drafts in families of their own, as its brief says, it cannot happen.
- **S06b, locks:** `for no key update` is enough for the offer rows.
- **S06b, tests:** until the contract answers drafts and "no end", no test stores such a row in the shared database.
- **S09a:** `offer_get` still names what follows when the plan of that offer is retired; `tenant_take_offer` refuses it.
- **S09a, S09b:** a company that went on to a paid plan still counts as an open workspace for `per_person`. That is the word of the brief ("open": not closed); say so if the owner wants it otherwise.

## Checked without finding anything

Search paths, grants and owners of every function; the isolation inputs and verdicts; the THREAT_MODEL row; `offer_get` shows no code, address, count or draft; the six migration files and their order; the one line of `export.ts`; no file copied, no secret, nothing in the protected paths.

## Runs, on the final code

| Run | Result |
|---|---|
| The brief's command (63 files) | exit 0, 3,319 tests |
| `packages/server-admin/test/export-delete/`, `packages/server/test/export/`, `settings-module.test.ts`, and beyond the brief `packages/server-admin/test/plans/`, `packages/server/test/billing/` | exit 0, 49 files, 1,054 tests |
| `ERP_SLOW_TESTS=1`, the two slow files | exit 0, 8 tests |
| `verify.mjs --only typecheck`, `lint`, `check`; `frozen.mjs`; the first three checks of the step in `plan.json` | exit 0 each |

**Not run:** the whole `pnpm verify` and the six parts of `tof1-gate.mjs`, as the brief says. The gate runs all six again, because code changed.

**Deviation:** the brief asks that source files are changed with Edit and Write only. My first changes to `4201_offers.sql`, the two test files and `docs/DECISIONS.md` were made by short scripts; I noticed late, read the whole diff again, and made every later change with Edit.
