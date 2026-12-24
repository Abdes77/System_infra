# Independent review: lock order (7988be5bf) and currency digits (ddad960c7)

Reviewed on 24 December 2026 in a separate worktree. The reviewer did not see the work being made.
Every planted fault was restored; the worktree is clean.

| Commit | Verdict |
| --- | --- |
| A, 7988be5bf, lock order (TADM-F33) | PASS WITH FINDINGS |
| B, ddad960c7, currency digits | FAIL: `pnpm check:imports` is red, so `pnpm verify` cannot pass |

## Commit A: findings

The repair does what was asked. On the parent's sources the new test is red with `deadlock detected`; on the commit it is green.

- **A-1, medium. `emailOps.pause` does not follow the written order and now answers 500.** `packages/server-admin/src/procedures/email.ts:125` reads the tenant without a lock and then inserts into `email_tenant_state`. While a deletion holds the tenant's row, the insert waits on its foreign key and fails. Same interleaving on the parent: 200, and the deletion succeeded. So this error answer is new. Reproduce: hold the tenant's `tenant_domains` row, start `deleteTenant`, call `emailOps.pause` for a tenant with no `email_tenant_state` row, release. Repair: `lockTenant(tx, id, 'no key update')` in pause (and in resume, for one rule).
- **A-2, low. A new deadlock: deletion against `platform_api.usage_add`.** The deletion now holds `tenants` while it deletes `usage_daily`. A `usage_add` batch that first updates an existing row of the tenant and then inserts a new metric holds the first row and waits for `tenants`. Seen: the deletion ends with 40P01. On the parent the same interleaving also failed the deletion, with 23503 on `usage_daily_tenant_id_fkey`, so it is a changed failure, not a new loss. PostgreSQL may also choose the usage batch as the victim (not seen). The window is short. Repair: `for key share` on the tenant at the start of each item in `usage_add`.
- **A-3, medium (test gap). The lock can be moved below the deletion of `tenant_billing` and all tests stay green.** `packages/server-admin/src/lifecycle/delete.ts:176`. That brings back TADM-F33: with the lock after the loop over `handoffs` to `tenant_overrides`, a probe that holds the `tenant_overrides` row made `trials.extend` answer 500 (404 on the commit). `lock-order.test.ts` stops the deletion only at `tenant_domains`, after the point that matters. Repair: add a case that holds a `tenant_overrides` row, or better a `signups` or `handoffs` row.
- **A-4, low (test gap). The default lock strength is not tested.** `packages/server-admin/src/tenant-lock.ts:20`. With `no key update` as the default, a row that comes to name the tenant during a deletion is stored and the deletion fails with 23503. No test goes red.
- **A-5, low (test gap). `settingPresets.assign` and `lifecycle.setRetention` have no lock test.** `setting-presets.ts:180`, `lifecycle.ts:155`. With the lock taken away from either, the suites stay green, and my probe then got 500 where the commit answers 404.
- **A-6, low (comment). The header of `tenant-lock.ts` says more than is true.** It says a transaction that writes a row naming the tenant calls `lockTenant` first. `emailOps.pause` takes no lock; `lifecycle/auto.ts:123`, `lifecycle/retained.ts:369` and `procedures/experiments.ts:537` lock the row first with their own SQL; the restore engine's insert of a run takes none. In `platform_api`, `domain_request`, `handoff_create`, `signin_handoff_create`, `usage_add` and `email_tenant_pause` take no tenant lock first. The claim functions for inbox, schedule, email domain, portal domain and OAuth state do.

Answers to the questions asked:

- `no key update` is enough for overrides and presets. It conflicts with itself, with `for update` and with `for share`, and lets foreign key checks pass.
- `billing_advance` uses `skip locked` on both rows, so it cannot join a ring; it passes over a locked tenant until its next run.
- Lifecycle: `setRetention` locks the tenant and then `tenant_operations`, and the end of a deletion does the same. Cancel and the leases touch `tenant_operations` only. No ring found.
- Staff audit has no foreign key to `tenants`. Provisioning locks the signup and then a tenant row it makes itself. The restore swap works on tenant tables. `experiment_index_put` and `record_type_move_report` take the tenant first. No ring found.
- Client requests that only read the tenant do not wait. Those that insert a row naming the tenant (a handoff, usage) now wait for the platform transaction of the deletion and then fail; before, such a row could make the deletion fail.
- Changed answers during a deletion: overrides and preset went from 200 to 404, `setRetention` from 200 to 404 (at the point tested), `emailOps.pause` from 200 to 500 (A-1).

DECISIONS, K4R3 lines: true as far as checked. The two extra faults were both reproduced on the parent. The TUI08 statement agrees with the branch `final-build-tui08`: no change to the locks of `trials.extend`, none to `delete.ts`.

## Commit B: findings

- **B-1, blocker. `@erp/print` may not import `@erp/money`.** `node tools/checks/imports.mjs` exits 1: `packages/print/src/format.ts -> packages/money/src/index.ts: not-allowed:print->money`. With the parent's `packages/print` it exits 0. The list is `.dependency-cruiser.cjs:123` (`packages/print`) and has no `T('money')`. The commit did not touch it. `pnpm check`, and so `pnpm verify`, stops there. Repair: allow the pair, with a reason, and run `pnpm verify`.
- **B-2, low. "No stored amount changes" (K4R4) is not true for every code a money field accepts.** `packages/records/src/model/values.ts:168` takes any code of the form `CURRENCY_RE`. For 12 withdrawn codes the old `Intl` answer in `@erp/records` was 0 and the table says 2: ADP, BYR, ESP, ITL, LUF, MGF, MRO, STD, TMM, TRL, ZMK, ZWD. A formula over such money now gives another amount. `@erp/blocks` already used the table, so the new state is the consistent one. Repair: say so in the record, or add the codes to the table on purpose. All other three-letter codes, upper and lower case, answer as before.
- **B-3, low. The two K4R4 lines contradict each other.** The first says every stored amount was written with the table; the second says formula amounts went through the `Intl` copy in `@erp/records`.
- **B-4, low. The list of doubtful places that was asked for is in neither the commit nor DECISIONS.** Two that I found:
  - `apps/admin/src/routes/credits/queries.ts:62`: the amounts come from Stripe invoices (`packages/server-admin/src/credits/compute.ts:126`) in Stripe's minor units. The platform table gives 0 digits to HUF, IDR, COP, PKR, ISK and others. From memory, Stripe counts HUF and several of these in hundredths, which would show them 100 times too large. Not checked against Stripe's documents. The old code did the same.
  - `tools/stripe-mock/server.mjs:1270`: `unit_amount / 100` with `toFixed(2)` for every currency. Test tool only.
- **B-5, low. A null or undefined code now throws in `currencyDigits`** (`packages/money/src/currencies.ts:248`, `toUpperCase` of null). Before, print, records and blocks answered 2. The types forbid it and `isMoney` guards the field display; no caller was found that passes null.

DECISIONS, other K4R4 statements: Node 22 (22.24.0 here) gives RSD two digits: true. The table is compared with Node's `Intl`: true for active and supported codes, not for the 12 above. The four users and the case rule: true. What Chromium 159 answers for RSD was not checked, because no browser was to be started; the "100 times too large" follows only if it is right.

## Planted faults, each alone

| Fault | Result | Caught by |
| --- | --- | --- |
| Parent's `server-admin/src` with the new test | red | `lock-order.test.ts`, 3 of 4 (extension first, then deletion, passes on old code) |
| A1 no `lockTenant` in `deleteTenant` | red | `lock-order.test.ts`, 2 cases |
| A2 lock after the deletes of billing and overrides | **GREEN** | nothing (A-3) |
| A2b lock after signups and sign-in rows, before billing | **GREEN** | nothing; no harm shown |
| A3 `trials.extend` locks `tenant_billing` first | red | `lock-order.test.ts`, 2 cases |
| A3b `trials.extend` reads the tenant without a lock | red | `lock-order.test.ts`, 3 cases |
| A4 overrides read the tenant without a lock | red | `lock-order.test.ts`, 2 cases |
| A4b overrides take the stronger `for update` | **GREEN** | nothing; harmless |
| A5 every lock weakened to `for key share` | red | `lock-order.test.ts`, 3 cases |
| A5b default strength `no key update` | **GREEN** | nothing (A-4) |
| A6 preset without a lock | **GREEN** | nothing (A-5) |
| A7 `setRetention` without a lock | **GREEN** | nothing (A-5) |
| B1 JPY 2 | red | `packages/money` tests and more |
| B2 KWD 2 | red | `packages/money` tests and more |
| B3 RSD 0 added | red | money, print, records and admin tests |
| B4 no `toUpperCase` | red | `money/test/currencies.test.ts` |
| B4b unknown code gives 0 | red | money tests, records formula tests |
| B5 `Intl` back in records | red | `records/test/formula/values.test.ts` |
| B6 `Intl` back in print | red | `print/test/format.test.ts` |
| B7 `Intl` back in admin | red | `credits/queries.test.ts` |
| B8 `Intl` back in blocks | red | `print/test/format.test.ts` |
| B9 no fraction digits in print | red | `print/test/format.test.ts` |
| B10 no fraction digits in blocks | red | `print/test/format.test.ts` |
| B11 no fraction digits in admin | red | `credits/queries.test.ts` |
| B9a, B10a, B11a only the minimum dropped (print, blocks, admin) | red | the same tests |

A2b was red twice in `export-delete.test.ts` at the 5 s test limit while the machine was loaded (load 12 to 15). The parent's code fails there the same way under that load. With a 60 s limit A2b is green, so it counts as green. A3b also showed one such timeout next to its real failures.

## Proved by running

- Trials, overrides, settings-presets, export-delete, `lifecycle/delete` and `lifecycle/procedures`: 127 of 127 on the commit.
- All of `packages/server-admin/test/lifecycle` without the slow files: 145 of 145 with a 60 s test limit. With the normal 5 s limit, a run with experiments and credits had 426 of 431; the five were all in lifecycle files, at about 5 s.
- `packages/money`, `packages/print`, `packages/blocks/test`, records formula and admin credits: 4565 of 4565.
- Probes against the real `deleteTenant`: usage, pause, preset, plan, grace, retention, extension and a new naming row, on the commit; the first six also on the parent; all of them with A2, A5b, A6 and A7.
- Digits: all 17,576 three-letter codes in both cases, old answer against new. Text of `formatMoney` (print and blocks) and `formatMinor`: 14,280 combinations of active and supported codes, 6 languages and 7 amounts (negative ones too), equal to the old text in Node.
- Malformed codes, empty text, null and undefined.
- `pnpm install --offline --frozen-lockfile` passes and changes no file; `tsc --noEmit` passes in the six touched packages; biome reports no errors (13 warnings, 2 infos).
- Checks: `imports` RED. Green: auth-imports, db-access, no-eval, contract, frozen, licences, literal-text, no-crm-code, logical-css, design-colors, markers, record-tables, log-tables, deploy-build.

## Only read

- The current bodies of the `platform_api` functions and the foreign keys to `platform.tenants` in `erp_test`.
- The transactions in `packages/server-admin/src` that name a tenant, the restore engine, the lifecycle tick and the experiment functions.
- The search for other money code in packages, apps, templates and tools. Nothing else in product code assumes two digits or asks `Intl` for them. The ads packages, the ledger and the e-invoice writer are given the digits by their caller.
- The TUI08 branch.
- Not run: `pnpm verify` as a whole, the slow suites, browser suites.

## Second look, at a139fbdb7

| Commit | Second verdict |
| --- | --- |
| A, lock order | PASS; A-2 stays open as K4-F5, and one small gap in a comment |
| B, currency digits | PASS; K4-F6 stays open |

**Run**

- `node tools/checks/imports.mjs`: exit 0 (5395 files).
- `test/trials` (with `lock-order.test.ts`) and `test/email-ops.test.ts`, together with 7 probes of mine: 44 of 44. `test/email` does not exist; the file is `test/email-ops.test.ts`. Runs used 2 workers and a 60 s test limit.
- `tsc --noEmit` in `packages/server-admin` and biome on the touched folders: clean.
- Faults, each alone and restored, against `lock-order.test.ts` and `email-ops.test.ts`. All six are red, each caught by the one case in `lock-order.test.ts` meant for it:

| Fault | Result |
| --- | --- |
| A2 lock after the deletes of billing and overrides | red, `deadlock detected` |
| A5b default strength `no key update` | red |
| A6 preset without a lock | red |
| A7 `setRetention` without a lock | red |
| E1 `emailOps.pause` without a lock | red |
| E2 `emailOps.resume` without a lock | red |

- `emailOps.pause` and `resume` against `platform_api.email_tenant_pause`: no deadlock. With the function first (its row uncommitted), pause waits and answers 200; resume does not wait and answers 200. The other way round was played with the two locks taken by hand, with and without a stored row: both end well. Why: the function writes one row, and its foreign key check passes next to `no key update`.
- A deletion against `email_tenant_pause`: no deadlock, the deletion succeeds. With no stored row the function fails with 23503, as the header says.

**The texts**

- Header of `tenant-lock.ts`: true. That a failed deletion is run again is true too (`lifecycle/tick.ts`, up to 5 attempts; read). One gap, low: the insert of a run in `restore/engine.ts:452` also takes no tenant lock first and is not named.
- K4R3 and K4R4: true. Two limits: what Chromium 159 answers for RSD was again not checked, and the table test does not compare the 12 withdrawn codes.
- K4-F5 and K4-F6: true as written. K4-F6 rightly says that Stripe's list has still to be checked.

**Left**: K4-F5 (needs a migration), K4-F6 (check Stripe's list), the restore line in the header. B-5 (`currencyDigits(null)` throws) was not changed; no caller passes null. `pnpm verify` as a whole was not run by me.
