No fault found in the code. Three behaviours had no test that would notice their loss; tests added. No file under `src` changed.

Two test files changed, so the full run was made again after the last change, as the gate note asks.

Verify: exit 0 in 1570 s

50,840 passed, 46 skipped, 0 failed. This was the second full run. In the first (`exit 1 in 1543 s`) one test outside this step failed, see "The failed run". `node autobuild/steps/verify-proof.mjs check TADYS04 packages/server-admin/test/advertising/fees.test.ts`: ok.

## Problems found and fixed

Each is low. Each was shown by breaking the code: all 38 tests of the step still passed before, one fails now.

1. **Who set a plan's fee last was not tested.** With `set_by = excluded.set_by` removed from `fees.setPlan`, the row kept the first person's id. Both changes in the test were made by the same person. Added: `keeps who set a plan's fee last`, with two owners.
2. **That a plan's fee and its staff audit row are one transaction was not tested.** The row could be written on another connection. Added: `a plan's fee and its staff audit row are one transaction`. The audit writer must see the new fee on the connection it is given; it then fails, and no fee may remain.
3. **The event of an override was not tested.** Contract section 0 item 4 allows a code only; the percentage could have been added to the payload. The test of the tenant's audit row in `fee.test.ts` now also compares the payloads.

## What was checked

- **Another tenant:** `fees.setTenant` takes the tenant only from `tenantId` of its input, after the UUID check and the lookup in `platform.tenants`. The write goes through `getTenantDb` and `commitChange`, and each statement of `book.ts` it uses names `tx.tenantId`. The step's test shows that a second tenant on the same plan keeps its fee and gets no audit row.
- **`support`:** has `advertising.read` only; both writes answer 403 and leave nothing. With `setTenant` moved to `advertising.read`, 4 tests fail.
- **0 and null:** `resolveFee` compares with `null`, the list uses a left join, the database column of the override is nullable. Treating 0 as "not set" at the tenant, at the plan, or when storing fails 2 to 4 tests each; so does an inner join in the list.
- **Other mistakes put in and caught:** no check of the staff id, no check that the tenant exists.
- **By a temporary test, now removed:** five changes for one tenant at once all succeed, and their audit rows form one unbroken chain of before and after. A tenant id in capitals reaches the same tenant. A closed tenant still resolves its fee and can be changed.
- **Existing charges:** no code of the step names `tenant.ads_charges`.
- **Contract:** the four signatures of section 6 and the three rows of Q41.524 match, with the error codes of the brief. In the four suites that pin lists, only the entries of this step were added.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `tsc` on the two changed test files: no error in them; the one it reports is the older one in `test/overrides/support.ts` that the builder names.
- No frozen contract file changed. No file was copied, so `THIRD_PARTY.md` needs no row.

## The failed run

`packages/server-admin/test/plans/billing-policies.test.ts`, "edits default with the values it has; there is no procedure that removes a policy". It reads the policy `default`, saves it and compares the answer, which lists every plan that names no policy. A plan that another test file made in between (`planb70705b857`) was in the second list only. Its name is not one of this step's (`ads-fee-…`), but the plans of `fees.test.ts` name no policy either, so they can cause the same, as those of many other files can. The test passes alone (9 of 9). I ran `pnpm db:setup` and the full run again, and did not edit the test. Its cause is that test: it should compare without `plans`, or only plans of its own.

Before the first run I cleared the closed tenants of the local test database with `tools/db/prune-test-tenants.mjs --all` (2,361 deleted).

## Not changed

- The tenant's change and its `platform.staff_audit` row are two transactions, as for `tenantConfig.*`. If the second failed, the staff audit row would be missing, but the tenant's own audit row holds the staff id and both values. It is recorded in `docs/DECISIONS.md`.
- `platform.plans.key` has no check in the database. A plan put in by SQL with a key outside `PLAN_KEY` would be listed, and `fees.setPlan` would answer `unknown_plan`. The staff procedures that make plans refuse such keys, and `trials.ts` answers the same way.

The line for the Fable review is at the end of `autobuild/FABLE_OWED.md`.

Rule 14: nothing searched; the step is specific to the product.
