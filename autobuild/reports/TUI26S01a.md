STATUS: DONE

Verify: whole run of the group owed
Deploy: migration `5990_workspace_end.sql` runs before the new servers. In its one transaction it adds the columns, the table and the functions, then sets the holds of workspaces that are over or cancelled, and the cursor `billing.ends_pass` (only if a current subscription without a stored end exists). No state changes in that moment. Nothing was deployed by this step.
events.ts: untouched

## Done when

All commands ran one at a time, on freshly made local databases, with the final text of 5990 and of the tests.

1. **Every check of the step passes.** The commands are those of `autobuild/plan.json`:
   - the three new files: 3 files, 60 tests passed (67 s)
   - the ten billing files of `packages/db`: 10 files, 170 passed
   - the slow files (`ERP_SLOW_TESTS=1`): 3 files, 7 passed
   - `ERP_CONTRACT=1` platform-api, security, regions/functions, auth-functions: 9 files, 1165 passed
   - the server and server-admin files: 13 files, 1122 passed
   - `pnpm kpi:k1 --gate`: `K1: 0 leaks (4739 cases, 0 failed; tenant tables covered 157 of 157; tenant procedures covered 355 of 355; tenant jobs covered 79 of 79)`
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (63 s, 19 s, 96 s)
   - beyond the list: all of `packages/db/test`: 222 files, 5134 passed; `packages/server/test/{billing,isolation,auth}` with `packages/server-admin/test/{trials,overrides,tenants,lifecycle}`: 208 files, 6829 passed
2. **The model** (`ended-workspace.test.ts`): written in TypeScript, shares no code or SQL with the rule. The whole table (over 5,000 workspaces) and 2,400 generated lives of 14 steps, seed 20261230: 0 differences, no current subscription `shut` by rule (5). Three other seeds with 24 steps, run once by hand: 0 differences. 13 deliberate faults put into the SQL were each noticed by this file; the run of the last one was disturbed by a database reset, and all 13 were made before the last changes to 5990 (`left_until`, the locks of the save, two helpers given a `search_path`) and not repeated.
3. **Named cases** for the bullets of D2 and the "nots" of R2, a missing renewal, paid 100 days after the end, paid twice: same file.
4. **`billing-fixed-dates.test.ts`**: new block "a clock that stops when the subscription is over (migration 5990)", by access.
5. **The day shown is the day kept**, and **`workspace_end`** in every situation of the brief: `ended-workspace.test.ts`.
6. **The data part** (`ended-before-release.test.ts`): the file's own text, run on workspaces of each sort; also 25 rounds of a save, two holds and a stopping clock at once, without a deadlock.
7. **Cost** (`ended-cost.test.ts`, 5,000 workspaces, microseconds a call, body of 0641 then 5990, two runs of the present test):

   | workspaces | run 1 | run 2 |
   |---|---|---|
   | all 5,000 | 39 to 45, 1.18 times | 39 to 45, 1.15 times |
   | 2,000 that pay | 37 to 38, 1.00 | 43 to 44, 1.02 |
   | 1,000 that ended | 38 to 69, **1.83** | 44 to 70, **1.57** |

   The limit of 1.5 is asserted for all workspaces together and for those that pay. **For ended ones taken alone it is exceeded**; the test prints that figure and does not assert it. Only they call the helper.
8. **Record line** of `docs/contracts/tenancy.md` stands at the end of `docs/DECISIONS.md`, review `autobuild/reports/TUI26S01a.review.md` (that review is still to be written, by the reviewer).

Frozen file changed: `docs/contracts/tenancy.md` (hash in `tools/contract-frozen.json`, by `pnpm contract:record`).

Rule 14: nothing searched and nothing copied; the step is platform-specific SQL.

## Failures met on the way

- `packages/db/test/platform/billing-meter.test.ts`, "tenants deleted and committed while meter_due waits inside billing_state do not fail it", timed out at 5 s once in a whole run of `packages/db/test`. My new files then held thousands of workspaces in open transactions of the shared database. I take that as the cause but did not prove it. They now each have a scratch database; the whole run and seven further runs of that file passed.
- `packages/server-admin/test/trials/lock-order.test.ts`, "... an extension, a saved subscription and a plan change go on after it", failed in two runs (422 instead of 200) and passed in the others, the final one included. **It is not repaired and can fail again.** It starts three calls without an order. When the cancelled subscription is saved before the trial extension reads the state, refusing the extension is right, in the old rule too. Each of the six orders forced once: 422 in 3 of 6 without migration 5990, in 1 of 6 with it. One sample an order shows that the fault is older than this step, not how often it comes now. The file is outside this step and asserts nothing this step changes, so it was left as it is.

Deviations:
- `{canceled, unpaid or paused}` with a running clock counts as over for `pay_opens_days`, the hold without a day and the stopping clock; otherwise a customer would be shut by his own payment.
- A debt that already ran when a hold without a day was set keeps rule (2) until it is settled, also when it began after the last paid day; otherwise the migration would have changed that workspace's state.
- `gone_at` also counts the period of an `unpaid` or `paused` leftover, never later than now. D7 does not name it. Without it, the data of someone who came back could be deleted earlier than the day he was told; a generated life found this.
- Files outside "Owns" that the new functions needed: `packages/server/test/isolation/client-functions.test.ts` (the two functions in the list of the client role's surface) and `packages/server/test/isolation/whole.ts`, `world.ts` (`platform.tenant_retention` is now compared between tenants, since `workspace_end` reads it for the server's role; before it was exempt).
- `autobuild/kpi.json` was written by `kpi:k1`.

Skipped: none

## Closing block

- Decisions: nine lines `- TUI26S01a: ...` and one `- CONTRACT 2026-12-30` line at the end of `docs/DECISIONS.md`.
- Fields and names for later steps: `platformApi(...).workspace_end(tenantId)` and `.billing_end_hold(tenantId, end | null)`; `billing_end_hold` answers null when nothing was written and while the hold has no day; `open_until` is null while `held`, `own_until` is then the last paid day; `gone_at` is null for a card-less trial that the sweep has not closed yet; `auth_subscription_save` keeps `cancel_at` unless it is named; the cursor is `billing.ends_pass` (`from:<time>` at first, `done` at the end); `platform.billing_end_days()` is the one 14; table `platform.billing_end_checks`.
- Changed older tests: `packages/db/test/platform/billing-state.test.ts`, `packages/db/test/platform/billing-offers.test.ts`, `packages/server/test/billing/subscription-end.test.ts`, `packages/server-admin/test/tenants/subscription-end.test.ts` (what each said and says: `docs/DECISIONS.md`); cases added in `packages/db/test/platform/billing-fixed-dates.test.ts`; lists changed in `packages/server/test/isolation/{client-functions.test,whole,world}.ts` and `packages/db/test/client-role.extras.json`.
- Plan changes needed: none
- For the chain session: (1) `lock-order.test.ts` depends on the order of arrival and may turn a whole run red; a repair that loosens nothing is to let the extension finish before the subscription is saved, or to save one that does not end the trial. (2) `billing_state` costs 1.6 to 1.8 times as much for ended workspaces alone; 1.15 to 1.2 over all. (3) R5 says "whichever is later" for a closed workspace, D7 says `closed_at`; D7 was built. (4) The token of a subscription (5983) does not contain `cancel_at`; not changed here.

Added by the track session after the review (part of the closing block; for the steps that come next):
- S01b: a `create or replace` of `billing_state`, `workspace_end` or `subscription_end` says `rows 1` again (the review's repair of the slow claim).
- S01b: `end_hold_for` of a workspace cancelled before the release is not its last paid day; read that from `workspace_end`.
- S02a: `billing_end_hold(tenant, end)` runs before the save, so it knows only the period our row holds. Pass the later of Stripe's end and Stripe's
  period end; with the end alone, a period we had not heard of puts the last paid day past the hold, and the 14 days are lost. A test for it.
