# TADMS05c · Review

**The review changed migration 4126 in the file itself** (`packages/db/migrations/platform/4126_ads_closed_accounts.sql`, sha256 `2e725331edc6f539a031939fce93e6ddd69444b05f25dc1755964a513b6231a3`, before `218a8b0b…`). It was undone and applied again in lane 5's `erp_dev` and `erp_test` only. No column, argument, grant or name changed. The exact change:

- view `platform.ads_slots_watched`: a stored `tenant_billing.state` `closed` beside a tenant whose status is not `closed` counts only while `platform_api.billing_state` computes `closed` too; `tenant_closed_at` is null unless the tenant's status is `closed`.
- `ads_watch_note`: (a) running, cap, parent, currency and zone are checked before anything is read or written; (b) `new_days` keeps the newest 400 days, `new_minor` grows by what a reading adds, and a day older than the oldest kept one is passed over once 400 are kept; (c) a task whose `last_at` is 24 hours or more ahead does not silence `unread`.

Changed in the lane before the full run: `packages/db/migrations/platform/4126_ads_closed_accounts.sql`, `packages/db/test/ads-closed-accounts.test.ts`, `packages/server-admin/test/export-delete/ads-watch-races.test.ts` (new), `docs/THREAT_MODEL.md` (row `CF-8 (TADMS05c)`), `autobuild/reports/TADMS05c.md` (sentences that had become false)

No frozen contract file was changed, by the step or by the review.

## Found and mended

1. **MUST: the open account of a tenant that staff just brought back was handed out.** The view believed the stored billing state. `billing_advance` writes status and state together, so `closed` beside an `active` tenant is the old copy that stands until its next run. With an old `tenants.closed_at` left in place, `ads_watch_next` also closed the slot for good, and the job would then remove a live customer's campaigns. Shown by a test that failed on the old file. It departs from the letter of contract point 24, which names the stored state; a billing closing that still holds is watched as before.
2. **MUST: a refusal told the tenant.** As `erp_client`, `ads_watch_note` with `running` -1 answered 23514 with "Failing row contains (…)": the whole slot row with the tenant's id and the account id. Shown on the old file. A test now breaks each rule a caller can reach and looks at message, detail, hint and context. `ads_slot_closed` and `ads_watch_next` write nothing that a check could refuse.
3. **SHOULD: after about 650 days with spending every note was refused for good** by the size check of 4121: no reading, no `failed_since`, no task, no end. Now 400 days are kept and the sum goes on; 700 days of the largest amount in one note fit.
4. **SHOULD: a task with a time far ahead silenced `unread` for good** once it was ended.
5. **SHOULD: the races with the real `deleteTenant` were tested for `ads_watch_note` only.** `ads-watch-races.test.ts` runs all three functions that lock against it: the function first, the deletion first with only the tenant's row, and the deletion first with the places too. Beside `ads_look_end` and `ads_slot_take`, both orders each, the pairs stand in `ads-closed-accounts.test.ts`. None deadlocks.

One test was corrected, not loosened: "by the billing state alone" planted a state `closed` that billing would not compute. It now has a trial that is over.

## Checked and left

- **Locks.** Tenant's row, slot, tasks. Each function locks one slot and writes by the id it locked; `ads_slot_closed` is one update on the unique `(platform, external_id)`. So the fault of 4123's `ads_look_note` is not here.
- **Two callers at once:** each gets another account, and the due time is read again under the lock. A tenant brought back between the two statements of `ads_watch_next` gives no row.
- **The 21 hours, `close_ok_at`, the fifth member of `since`:** sound. A false time ahead or behind makes an account due sooner, never later. An account that spends after its look ended comes back when it is listed.
- **`ads_closed_accounts()`:** granted to `erp_admin` only, and no app role has a right on the view.
- **Callers and readers:** only `platform-api.ts` and the tests use the four functions; no code outside 4126 reads the view. The later briefs that name them are TADMS00, 09, 10, 24, 24b, 26, 28, 29b and 33.
- **Speed:** `ads_watch_next` took 16 to 28 ms with 5,000 closed accounts.
- **Left as it is, now in the threat model:** a caller with a false time can end a tenant's 30 days of grace early, for good. Contract point 1 leaves clocks to TADMS10.
- **In 4122 and 4123** I found nothing beyond what their own reviews mended.

## Not done

- No full `pnpm verify` (the orchestrator's).
- 4122 and 4123 were tested as they stand in this lane, without what their reviews changed since. By the coordinator's description those changes fit the order of locks here.

Lines for docs/DECISIONS.md:
- TADMS05c (review): a stored `tenant_billing.state` `closed` beside a tenant whose status is not `closed` makes its accounts watched only while `platform_api.billing_state` computes `closed` too, against the letter of contract point 24: otherwise it is the old copy of a tenant that staff just brought back, and its live campaigns would be paused or removed. `tenants.closed_at` counts only while the status is `closed`.
- TADMS05c (review): `ads_slots.new_days` keeps the newest 400 days with spending; older ones stay in `new_minor` and are not counted again.
- TADMS05c (review): a definer function checks its arguments itself before it writes: a refusal by a table's check quotes the whole row, the tenant's id included.

Lines for autobuild/FINDINGS.md: none

For later steps:
- TADMS23b: staff who bring a tenant back must clear `tenants.closed_at` as well as `closed_at` of its slots. `tenants.close` keeps an old one (`coalesce`), so a second closing would count from the first: no time of grace, and spending while the tenant was open would read as spending after closing.
- TADMS23b: a deletion that writes `close_by_hand` again without a tenant touches the same task rows as the end of a look (`ads_watch_note` ends the tasks of an account whichever tenant they name). Lock them in the order of their ids, and test both orders.
- TADMS24b: `watch_from` is counted in UTC until the slot has a zone. When the look learns the zone, count the day again before reading: east of UTC the closing day itself could otherwise be booked as spending after closing, and `new_minor` never goes down.
- TADMS24b: pass null for a currency, zone, parent or cap that a slot cannot have; the whole note is refused otherwise.
- TADMS10, TADMS28: a model of "which accounts are open" must take the computed billing state, not the stored one.

Ran:
- New tests on the old 4126: 8 of 65 failed. Four were findings 1 to 4; four were a mistake in my own new race test (a wrong slot id), mended. On the new 4126: 65 passed.
- The lock on the tenant's row taken out of `ads_watch_note`, then `ads-watch-races.test.ts`: 40P01, 4 of 9 failed (three of them only because the first left its slot behind; the file now cleans after each test).
- Ten faults planted one at a time in the view and the four functions, then `ads-closed-accounts.test.ts`: each made 1 to 3 named tests fail; the unchanged control passed 56 of 56. A first run of these showed exit codes only, no test names, so it was done again with the control.
- After the restart and again after the faults: checksum, function texts, rights and view of both databases compared with the file, 4126 rebuilt, compared again: all equal.
- `pnpm db:migrate` and `pnpm db:migrate --target test`, twice each: the second time 0 files applied, exit 0.
- `node autobuild/steps/tadm-checks.mjs free`, `contract`, `attacks --step TADMS05c`, `scope TADMS05c`, `report TADMS05c 'Rule 14:' 'Provides:'`: exit 0 each.
- `node autobuild/steps/tadm-checks.mjs tests` on the three files of the plan: 698 passed, exit 0.
- `pnpm test packages/db`: 112 files, 3186 passed, exit 0.
- `pnpm test packages/server-admin/test/export-delete packages/server-admin/test/restore`: 18 files, 168 passed, exit 0.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks, 2591 cases (it wrote `autobuild/kpi.json`).
- `autobuild/steps/phases.sh`: typecheck, lint and check exit 0.
- Two of my background runs were stopped at a time limit while they waited for the machine; what they had not done was run again.

Read:
- `/var/tmp/tadm-lanes/REVIEW.md`, `/var/tmp/tadm-lanes/RULES.md`, `autobuild/steps/TADMS05c.md`, `autobuild/reports/TADMS05c.md`, `autobuild/steps/TADM-contract.md` (the parts the brief names), Q41.1202, Q41.1253
- `packages/db/migrations/platform/`: `4121_ads_slots.sql`, `4122_ads_tasks.sql`, `4123_ads_daily_look.sql`, `4126_ads_closed_accounts.sql`; of `0641_billing_state.sql` and `0644_billing_notices.sql` the parts on state and closing
- the whole diff of the step, `packages/db/test/ads-closed-accounts.test.ts`, `packages/db/test/dated/scratch.ts`
- `packages/server-admin/src/procedures/delete.ts`, and in `tenants.ts` and `trials.ts` there the lines on closing
- `packages/server-admin/test/export-delete/ads-slots-races.test.ts`, `ads-look-races.test.ts`
- case M1-18 in `packages/server/test/advertising/managed/attacks/foreign-ids.json`; `autobuild/steps/TADMS10r.md`, and part of `TADMS24b.md`
