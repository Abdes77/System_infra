# TADMS12a · review

Four problems found and mended, none of them critical. No migration, no frozen contract file touched.

Changed in the lane before the full run: packages/server/src/advertising/managed/tasks.ts, packages/server/src/advertising/managed/locales/en.json, packages/server/test/advertising/managed/tasks.test.ts, packages/server-admin/src/fleet/locales/en.json

## Found and changed

1. **Medium: one customer's amount could stand in a task.** `center_empty` took a tenant, and `accountId` or `depositId` beside `needUnits`. `putAdsTask({ tenantId, code: 'center_empty', params: { needUnits: 5000, accountId } })` was written: a figure of money with a customer's name on it. Q41.1244 wants the task "for the platform and no tenant". New member `platformOnly` of the rule: such a task is refused with a tenant and with any of `TASK_IDS`. Test: "center_empty holds its number for the platform alone, never beside a customer".
2. **Low: an amount, a phone number or an id could stand in an alarm's code.** `alarm_paid_7654321` passed and would have been shown in the text of the task. No alarm code in the specs of TADS, TADH, TADA, TADI or in TADY's branch has a digit, so the form is now lower case words joined by single underscores. Test: the case on `alarm_<code>`.
3. **Low: two texts said more than is so.** The task `deposit_unclear` and the alert `ads_deposit_unclear` said that the account gets no new money until somebody looks. Money that is `failed` by silence holds up no other deposit (Q41.1242); it only counts as sent. Both now say that the money counts as sent and that the account may get no new money, and which finding means "done" and which "failed".
4. **Low: two texts left the reader guessing.** `deposit_outside`: "settle it: done or failed" read like an answer to the task, which takes none. It now says that settling the deposit ends the task, and that ending only the task leaves the money counted as before (contract section 6, point 14). `center_empty` spoke of "the number in this task", which is not there when TADMS21 puts it with null: now "as soon as we know it".

The new cases of 1 and 2 fail on the code as it was before (run once with the two rules taken out: 2 failed, 47 passed), then the file was put back.

## Judged

- **`TASKS` against Q41.1260**, row by row: the 26 codes *hand*, 8 by itself, 7 of the tenant and the pattern `alarm_<code>` agree. Subjects agree with Q41.1202, with `smart_plus` by contract point 16.
- **`attach_billing`** with done, `again` and `give_up`: right. Q41.1225 needs "ended", Q41.1220 needs the two answers, and neither code nor task says which of the two it is.
- **`deposit_unclear`, `deposit_loss`**: right. `mayEnd` refuses everything and `endAdsTask` refuses every answer; only a call with `how` null ends them, which the deposits' own code needs, also when the look finds the money.
- **`center_empty` and "no amount"**: with change 1 both sections are kept as well as they can be. While only one customer has an account at TikTok the sum is that customer's need, but the task does not say whose.
- **Params**: tried by reading and by the tests: getters, `__proto__`, inherited names, line ends after a uuid, capitals, lists with doubles. What is written is built from checked values; errors repeat no value.
- **What a form cannot stop**: a subject `external_id` is 1 to 30 digits, so a phone number or an amount written as bare digits has that form. All five platforms use bare digits, so there is nothing to tell them apart by; the caller must pass a slot's or a wire's id. In the same way a code like `alarm_bakery` has the right form; the types of the alarms are closed lists in their own tracks.
- **Alert rules**: exactly 3 days gives nothing, 1 ms more counts; the other two raise each open task at once and resolve when it ends. No external id in key, subject or params; tasks without a tenant are seen. They stand directly after `ISOLATION_DEFECT_RULE`, before `CREDITS_PENDING_RULE`.
- **Texts**: all 42 of the tasks and the 3 of the alerts read as the person who acts; but for points 3 and 4 they are plain, right and say why.

## Checked

- The plan's commands: `free`, `contract`, `tests` on the three files (72 passed), `attacks --step TADMS12a`, `scope TADMS12a`, `report TADMS12a 'Rule 14:' 'Provides:'`: exit 0 each.
- `autobuild/steps/phases.sh`: typecheck, lint, check: exit 0 each.
- `pnpm test packages/server/test/advertising packages/server/test/isolation/fleet.test.ts`: 483 passed. `pnpm test packages/server-admin/test/fleet`: 119 passed.
- `THIRD_PARTY.md`: nothing was copied, no row needed.
- Corrected in the builder's report: the numbers of tests and the sentences on `center_empty`, `AdsTaskRule` and the form of `alarm_<code>`.
- Not done: the full `pnpm verify` (the orchestrator's), and nothing against a platform.

Lines for docs/DECISIONS.md:
- TADMS12a (review): `center_empty` holds a figure of money (Q41.1244), so it is refused with a tenant and with any of our ids in its params: the number is all customers' together and is never written beside one.
- TADMS12a (review): the code in `alarm_<code>` has letters and underscores only, no digit, so that no amount, phone number or id passes for one; no track has an alarm code with a digit.

Lines for autobuild/FINDINGS.md: none

For later steps:
- TADMS21, TADMS24: put and end `center_empty` with `tenantId` null and no id in `params`; anything else throws.
- TADMS12b, TADMS25: an alarm code with a digit is refused by `putAdsTask`; a listener must not fail its caller for it.
- TADMS26: done without an answer on `attach_billing` does not free a request that waits with the reason `billing`: ask for `again` or `give_up` there, and for done when the account is made.
- TADMS26, TADMS27: staff who end `deposit_outside` in the task list leave the row counted; show `deposits.settle` first.
- TADMS33: docs/RUNBOOK.md, "Alerts and fleet health", says that the tick evaluates five rules and explains each; add `ads_task_old`, `ads_deposit_unclear` and `ads_account_twice`.
