# TWS9: merge at the head (25 December 2026)

Merged: b01011cb8 (TWS18's pull request 252, with 256 and 250 and `main` 495fd18879) into 0f94d4f09, merge commit 354ec32ef2. What was repaired after it stands in the commit that holds this report. Not pushed. The independent review is `autobuild/reports/TWS9head.review.md`, written after this; until it exists `node tools/checks/frozen.mjs --reviewed` fails on that one file. It must name `docs/contracts/tenancy.md`.

## Theirs whole

`packages/server/src/sites`, `packages/server/test/sites`, `packages/site`, the pictures and their tests, `tools/kpi/sites`, `autobuild/archive/TWS18`, `autobuild/tracks`, `tools/accept`, `docs/acceptance/suites.json`, `autobuild/kpi.json`, `pnpm-lock.yaml`, `docs/contracts/tenancy.md`, `tools/contract-frozen.json`: compared with b01011cb8, no difference. Migration 4578 is the same blob on both sides (1b5eea8668), 4579 is theirs. The copy of `TWS18S09.review.md` in our archive is removed: theirs holds the same bytes. `main` has the only copy of the rows `door_*` in the contract, so no contract text is this track's.

## Conflicts in code

| File | Joined |
| --- | --- |
| `.env.example` | theirs, with our line on `SITES_SIGNING_KEY` and the pay addresses |
| `packages/api-contract/test/contract.test.ts` | main's title with `payments.tenant` after `ai.builder`, where the list has it |
| `packages/db/src/contract.ts`, `packages/db/src/platform-api.ts` | theirs with our four `payment_account_*`; our older `door_*` go |
| `packages/db/src/schema/platform.ts` | both; `payment_accounts` stands before the door's table |
| `packages/db/test/client-role.extras.json` | both, `door_*` once, in main's place |
| `packages/db/test/tenant-tables.test.ts` | main's 60 restore and 67 keep, ours 3 more: 70 keep, 65 without the five counted apart |
| `packages/server-admin/test/export-delete/export-delete.test.ts` | both: our two cases, then main's group on what a company paid |
| `packages/server/package.json`, `cron.ts`, `jobs/notifications-deliver.ts`, `jobs/notifications-digest.ts`, `pnpm-workspace.yaml`, `tools/checks/pins.mjs`, `vitest.config.ts` | theirs; nothing of ours was in them but TWS18's older lines. `doorCleanJob()` stands behind `meterReportJob()` |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | main's lists with `payments.tenant` |
| `packages/server/test/billing-stage/matrix.test.ts` | main's list, then `payments.account.get` |
| `packages/server/test/isolation-inputs/platform-api.ts`, `isolation/client-functions.test.ts`, `isolation/world.ts`, `tools/dev/stack.mjs` | both |

Shared documents: main's text whole (no line missing or moved; one item of `docs/HUMAN_TODO.md`, 12.TWS9-1, is reworded as before by this track), our sections beside it. Where this branch still held TWS18's older words, main's later ones stand alone.

## Differs from both sides

| File | What | Shown by |
| --- | --- | --- |
| `tools/kpi/payments.mjs` | `NODE_ENV=test` for the children: main now counts sign-ins without a client address outside a test's process, so the sixth owner's code was a 429 | KWS20: exit 1 (`/kpi/sign-in answered 599`) before, exit 0 after |
| `tools/kpi/test/payments.test.ts` | holds that | itself |
| `docs/DECISIONS.md` | our merge line 6b113b4d became a change record, because main's line 8582b69c names its parent 3c8c2417 since; the new merge line ends the file's records | `pnpm check` |
| `docs/BUILD_REPORT.md` | one sentence: migrations 4578 and 4579 are TWS18's | - |

## What was looked at

- **The door**: `countDoor(key, rule)`, `DoorDecision`, `WindowRule` and `DoorUnavailable` are exported as before (from `table.ts` now); a failure still throws. `seams.ts` and `payments-pay.ts` are unchanged. `stranger.test.ts` passes on their door: 60 let through, the 61st 429, one count for two processes, 503 within 2 s when the table does not answer.
- **Billing stages**: T06D changed no stage function. `preparePayment` refuses `restricted` and `shut`; opening a started payment, events and refunds ask no stage; `connect` and `disconnect` are refused in both, `payments.account.get` in `shut`.
- **Restore**: no table of the track has a column `version`. **Jobs**: `packages/jobs/src/account.ts` is not in this tree, so nothing was named.

## Readings (4 CPUs, one vitest or KPI run at a time)

| Command | Exit | Seconds | Result |
| --- | --- | --- | --- |
| `pnpm install`, then `--frozen-lockfile` | 0, 0 | 8, 2 | lock file unchanged |
| `pnpm db:setup`, `pnpm db:migrate` | 0, 0 | -, 4 | |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` (together, before the repair) | 0, 0, 0 | 119, 93, 189 | |
| the named tests, with `packages/jobs`, server `jobs`, server-admin `cron`, `tools/build`, `tools/stripe-mock` | 0 | 802 | 8,137 passed, 3 skipped, 366 files |
| server `background` (cron), `email`, `images`, `webhooks`, permissions part 45 | 0 | 176 | 1,052 passed |
| `pnpm kpi:k1 --gate` | 0 | 251 | 0 leaks in 4,218 cases; 140 of 140 tables, 327 of 327 procedures, 74 of 74 jobs. **Missed on time (240 s), complete run passed** |
| `pnpm kpi:k2 --gate` | 0 | 108 | 24,205 of 24,205. **Missed on time (100 s), complete run passed** |
| `node tools/kpi/payments.mjs --only KWS20 --gate` | 1, then 0 | 14, 221 | after the repair all five counts 0 (seed 413781) |
| `tools/kpi/test/payments.test.ts`, server `auth/signin-routes` after the repair | 0 | - | 78 passed |

None of the known red tests of main failed in these runs.

## Not verified, open

- `pnpm verify` as a whole and `pnpm test:e2e`: not part of this step. Nothing against the real Stripe. K3 to K7 not measured again.
- `/api/pay/:token` answers 500, not "busy", when a tenant restore holds its write up: main's new `isWriteHeldUp` is asked in the procedures alone. Read in the code, not reproduced. Nothing is stored and the address works again after it.
- `autobuild/handoff/TWS9` is still there: its last step (moving `TWS9-F1.md`) is the track session's.
