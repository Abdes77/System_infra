# TWS9: independent review of the closing merge (25 December 2026)

Reviewed: merge commit 1a70614d9 (main f4948a84c into b3ef62b13) and d3ff0e2d5 after it, by
`git show --remerge-diff 1a70614d9`, `git diff 1a70614d9 d3ff0e2d5`, and for the 48 files both sides
changed since the merge base d156b873f a count of every line in base, ours, main and the merge. The
code was read before the builder's account (`autobuild/reports/TWS9merge.md`).

Verdict: the merge itself is right. One fault between main's new deletion and this track's event
address was found and repaired in the working tree (product code and a test). Four faults of documents
were repaired. Nothing is committed.

The frozen file both sides changed is `docs/contracts/tenancy.md`; it is judged under point 7.

## Findings

| # | Severity | Finding | Changed |
| --- | --- | --- | --- |
| 1 | medium | **The event address wrote into a closed workspace.** `receivePaymentEvent` took the tenant from the account and worked the event off whatever the tenant's status: a look at Stripe, the payment row, a row in `payment_events`, an audit row, outbox rows. The pay address, the jobs and the hooks of the inbox and of Calendly all stop at a tenant that is not `active`; this one did not. Since T11F, which reaches this track with the merge, a closed tenant is deleted table by table. An event row written after `payment_events` was emptied stops the batch of `tenant.payments` on its foreign key (`23503`), and the deletion ends `failed` after its attempts. No data of another tenant is touched and no money moves. | `packages/server/src/tenant-payments/events.ts`: an event about a payment of a tenant that is not `active` is ignored (200), before the tenant's database is opened. Events of the account itself go on: they write in the platform database only, where the deletion locks the tenant first. Test in `packages/server/test/tenant-payments/hook.test.ts` ("of a closed workspace is ignored, and worked off once the workspace is open again"), red before: `expected { status: 200, calls: 3 } to deeply equal { status: 200, calls: 0 }`. `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`, one line in `docs/DECISIONS.md`. |
| 2 | low | **Units of money in another currency are not said anywhere a reader of the API looks.** The twelve currencies we ask for are right (point 5). Money that came in another currency is stored, compared, answered by `payments.refund` and given back in Stripe's own smallest unit. For 13 currencies (HUF, ISK, UGX and the others with digits 2 in `STRIPE_DIGITS`) that is 100 times the minor unit of `@erp/money`, and the contract said only "whole minor units". A screen that formats `receivedMinor` with `currencyDigits` would show 100 times the sum. Keeping Stripe's units is right: Stripe can hold 10.45 HUF, and a refund must be exact. | Comments of `packages/api-contract/src/contract/payments.ts` and `packages/server/src/tenant-payments/types.ts`; a paragraph "Units of another currency" in `docs/ARCHITECTURE.md`; one line in `docs/DECISIONS.md`. No behaviour changed. |
| 3 | low | **A line of 24 December in `docs/DECISIONS.md` is untrue.** "TWS9 merge of main (frozen contracts)" says that this side changed `docs/contracts/tenancy.md` for the functions `payment_account_*` and `door_*`. It never held `payment_account_*`. | A correcting line at the end of `docs/DECISIONS.md`; the old line is left as it is. |
| 4 | low | **`docs/ARCHITECTURE.md` did not say what a deletion does with an open payment or an owed refund.** The code does nothing about them, see point 2. | The paragraph "A closed workspace and its deletion" in the track's section, and a paragraph for operators in `docs/RUNBOOK.md`. |
| 5 | low | **`docs/THREAT_MODEL.md` named `pnpm kpi:payments`.** No such script exists or ever did. | The line names `node tools/kpi/payments.mjs --only KWS20 --gate`. |

Not repaired, for the track session or the keeper:

- **Clause 1.7 of `docs/contracts/tenancy.md` and the three door rows disagree.** 1.7 gives `erp_admin`
  `EXECUTE` on every `platform_api` function; the rows `door_count`, `door_use` and `door_clean` say
  "`erp_client` only", and migration 4578 revokes them from `erp_admin`. The rows are the true ones.
  This is from TWS18S09, not from the merge. Changing 1.7 is a change of a frozen contract with its
  own record and review, so it is not done here.
- **Two lines of `docs/DECISIONS.md` were changed in place by the merge**, though the file only grows
  at its end: the merge line of 24 December was taken out (it is now the change record at the end),
  and the line above it was reworded to point there. The frozen check leaves no other way, and
  T11F, TAB1 and T12E did the same. Accepted.
- **K1 and K2 were over their suite limits on the merged tree** (283 s of 240, 101 s of 100, the
  builder's readings, both complete and passed). Outside the eight points; the limits may not be raised.
- **An owner's question:** should closing or deleting a workspace wait for refunds that are still
  `asked`? Today it does not (point 2).
- One finding about code that main has, outside this track, is in the reviewer's final message only.

## What was checked, point by point

**1. Entries of both sides.** For each of the 48 files both sides changed: every line is in the merge
as often as ours plus main's minus the base. The only lines that differ are the ones that had to be
written anew: the title of the feature key test, the two counts of `tenant-tables.test.ts` (67 keep: main's
64 and the three payment tables; 62 without the five counted apart), one comment of
`test/billing/support.ts`, the hash of `tools/contract-frozen.json`, and the statement that moved to
`lifecycle/delete.ts`. Read by eye for place and order: `PlatformApi` and its implementation, the
schema, `TENANT_TABLES`, `client-role.extras.json` (the four grants of `payment_account_*`, the three of
`door_*`, the three tables), the CF-8 rows, the isolation inputs, jobs, cron (`doorCleanJob()` before
`feedExpireJob()`, the rates fetch last, its comment once), notification kinds and their texts,
`RESTORE_OUTSIDE`, `procedures/audit.ts` (a reader without `customize` gets `{}` for the three payment
kinds, after the counter and file rules, before the money rules). Route limits and private paths: main
did not touch those files since the base, so they are the track's. No new migration of main grants
or revokes on a whole schema, so the order of numbers does not change the rights of 4530 to 4578.

**2. Deletion.** `deleteTenant` (`packages/server-admin/src/lifecycle/delete.ts`) locks the tenant's
row first (`for update`), removes the accounts before the tenant row, in one transaction.
`payment_account_put` takes the same row first (`for no key update`, status `active`), then the
account rows: same order, no ring. Put first: the deletion waits and then sees the new row (read
committed). Deletion first: put waits, finds no tenant, `TENANT_NOT_FOUND`. `payment_account_set`
changes one existing row and makes none; `erp_admin` cannot insert. So no account outlives a deletion.
Both tests are honest: without `lockTenant` the new case fails on `payment_accounts_tenant_id_fkey`,
without the delete statement two cases fail on it (run here, file restored). The batch deletion takes
the three tables in the order the foreign keys ask (`purge_order`); their guards fire on insert and
update only. Export: all three tables from the catalog, not the accounts (`PLATFORM_TABLES`), as
`docs/ARCHITECTURE.md` now says. Restore: the three tables `keep`, the accounts `keep` in
`RESTORE_OUTSIDE`. An open payment or an owed refund: nothing looks at them, see findings 1 and 4.

**3. Fingerprint.** `platform.payment_accounts` is compared as the whole row (`x::text`) of the
tenant; the three tenant tables as whole rows of every table of the catalog under the tenant's
setting. No column is left out and none of the four stands in `NOT_COMPARED`. `platform.door_marks`
has no column the catalog search knows and no entry: its keys are hashes, and every stranger's request
counts there as in `usage_daily`.

**4. JSON.** Main's change gives every connection the types the tenant connection had already. The
track's product code writes one document, `tenant.payments.lines` (`JSON.stringify` for `$8::jsonb`),
through a tenant transaction: unchanged, stored as an array (`payments_lines_check`), read as before.
Job payloads, audit and outbox go through `enqueueJob` and `commitChange` on the same connection. The
platform functions of the track take and give no json. `tools/kpi/payments.mjs` now opens its
connection with `JSON_TYPES` and sends no json parameter.

**5. Money.** Amounts go to Stripe and are compared as whole numbers, no `Intl`, no `/100`, no
`toFixed` in the track's product code. The twelve currencies have 2 digits in `@erp/money` and none is
in `STRIPE_DIGITS`; `prepare.test.ts` holds both. `adaptive_pricing` is off, so a payer pays in our
currency. Main's change of the Stripe Tax driver does not reach the track: it sends
`automatic_tax` and `tax_behavior: 'inclusive'` to Checkout and never calls that driver. Another
currency: `differs`, never accepted, given back exactly; its units are finding 2.

**6. The door.** `URL.canParse(text)` is by its definition "would `new URL(text)` throw": the same
answer for every text, hostile ones too (user info, a backslash, a trailing dot, two origins, another
scheme are in `request.test.ts`, and the host with `ü` that the long-running process refused).
`void fresh()` in `browser/ticket.ts`: `ask` catches everything, so nothing is left unhandled.

**7. The frozen contract `docs/contracts/tenancy.md`.** Its change is right. The merged text
(sha256 6b113b4d…) is main's text (3c8c2417…) plus exactly the three rows `door_count`, `door_use` and
`door_clean` of section 3, at the same place as before; the track's text before the merge (5c44baad…)
is the base (371461f1…) plus the same three rows. I compared the rows with migration 4578: arguments,
answers, refusals, "`erp_client` only" and "the commit does not wait for the disk" are what the SQL
does. The record lines: the change record of 5c44baad… is true (it was the merge line `98f856f1…,
371461f1…` at line 9871 of this branch's file; main's own merge line of 2bf8d45d… names 371461f1…
since; the text is unchanged) and is what `docs/HOWTO.md` asks ("anything else is a change and needs
its own record and review"); the merge line names the hashes the two parents of 1a70614d9 hold. Should
the contract list `payment_account_*`? No: it names 61 of the 177 functions the migrations create and
has no rule that every function stands in section 3; clause 1.2 binds the four through
`client-role.extras.json`. The claim that it listed them is finding 3.

**8. Acceptance list, as the coordinator changed the point.** The fifteen limits were not judged one
by one. Against main: no suite lost, none higher, 15 lower, no other field and no order changed, one
new suite. Every place that expects `kpi:payments` in the list:

- `tools/accept/suites.json`, the entry itself (step TWS9S08b, 280 s, kpi KWS20). Without it and with
  main's limits the file must equal main's (core 12,594 s, all 15,849 s, 110 suites).
- `docs/acceptance/suites.json`, the entry `kpi:payments` (pass, 199.9 s). `tools/checks/report.mjs`
  asks for a row of `docs/BUILD_REPORT.md` for every entry of this file, so entry and row stay
  together or go together. `accept:run --check` reads the list only and does not mind a leftover entry;
  a full `pnpm accept:run` writes the file anew and drops it.
- `docs/BUILD_REPORT.md`, the row `kpi:payments` of the suite table (line 182).
- `pnpm accept:run --only kpi:payments` then ends with "unknown suite". It stands in
  `autobuild/reports/TWS9merge.md` (a reading) and in the archived plan, steps, reports and
  `HANDOFF.md` of `autobuild/archive/TWS9/`, which are not run again; `HANDOFF.md` tells the keeper
  that the core suites stand at exactly 12,600 s, which will be untrue.
- `autobuild/reports/TWS9merge.md`: the conflicts table, "Acceptance time" and the readings.
- `docs/DECISIONS.md`: the lines of TWS9S08b and of both merges about the room for `kpi:payments` are
  history; a new line at the end has to say that the suite left the list and the limits are main's.
- Not touched by the change: `tools/kpi/payments.mjs` (the name is only its log prefix; it writes
  `KWS20` into `autobuild/kpi.json` and `docs/KPI_LOG.md` itself), `tools/kpi/test/payments.test.ts`,
  `tools/accept/test/accept.test.ts` (it holds the two caps and two suites of main), `report.mjs` for
  KPIs (K1 to K8 only), `docs/design/part-45.md` (names the direct command), `docs/THREAT_MODEL.md`
  (now the direct command), the workflow of GitHub and `package.json` (no script of that name).
- After it nothing in the acceptance run measures KWS20 again: its reading in `autobuild/kpi.json`
  ages until somebody runs the command.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm verify` of d3ff0e2d5, by the track session in its own copy | 0 | 2,877 s; 112,223 passed, 68 skipped in 2,528 files |
| `pnpm test packages/server/test/tenant-payments/hook.test.ts -t "closed workspace"`, repair switched off | 1 | red: 3 calls to Stripe and rows written for a closed tenant |
| `pnpm test packages/server/test/tenant-payments/hook.test.ts` | 0 | 44 passed |
| a scratch test, removed again: `purge_tenant_batch` of `payments` after an event row written late | 0 | refused with `23503` |
| `pnpm test packages/server/test/tenant-payments packages/server/test/procedures/payments.test.ts packages/api-contract` | 0 | 809 passed in 26 files, 180 s |
| `pnpm test packages/server/test/isolation/payments.test.ts` | 0 | 18 passed |
| `pnpm test packages/server-admin/test/export-delete/export-delete.test.ts -t "payment account"`, `lockTenant` taken out | 1 | 1 failed, as it must |
| the same, the delete statement taken out | 1 | 2 failed, as they must; the file is as before |
| `KWS_STEP=TWS9merge node tools/kpi/payments.mjs --only KWS20 --gate` | 0 | all five counts 0 in 1,000 histories (seed 472395), 222.5 s |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | 0, 0, 0 | |
| `node tools/checks/frozen.mjs` | 0 | 54 frozen files match |
| `node tools/checks/frozen.mjs --reviewed`, before this report | 1 | only this report was missing |
| `node tools/checks/frozen.mjs --reviewed`, with this report | 0 | 54 frozen files match the manifest and are reviewed |

Not run on the working tree with the repairs: the whole `pnpm verify` (48 minutes here; the parts
above cover the change), K1, K2 and the browser suites.

## What stays open

- The five points under "Not repaired" above.
- The repair of finding 1 changes product code on the way of money and was reviewed by nobody but
  its writer.
- A refund or dispute made on an older payment while a workspace was closed is missed if the
  workspace is opened again; the daily run finds the rest (`docs/RUNBOOK.md`).
- Nothing was run against the real Stripe (`docs/HUMAN_TODO.md`, 12.TWS9-1).
