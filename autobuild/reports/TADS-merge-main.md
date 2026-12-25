STATUS: DONE

# Merge of `main` (fccd63fb6) into `claude/final-build-tads-e`, 25 December 2026

Everything is `git add`ed; the merge commit is the orchestrator's. No conflict marker is left.

## How each conflicted file was joined

For the lists, git's own shorter conflicts were not used: each file was joined again from the three versions (base, ours, `main`), so
that every added block of both sides stands whole, `main`'s first. Checked after: against `main`, only our lines are new.

| File | Joined |
| --- | --- |
| `.env.example` | both sides, `ADVERTISING_TERMS_READY` last |
| `autobuild/FABLE_OWED.md` | both sides; ours under a heading "Track TADS" with its own table head, because `main` ends in bullets |
| `autobuild/FINDINGS.md` | both sides; one new line, TADS-F7 (below) |
| `autobuild/kpi.json` | `main`'s readings; then `pnpm kpi:k1 --gate` wrote K1 anew (its one line differs from `main`) |
| `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md` | both sides, our section last |
| `docs/DECISIONS.md` | both sides, our section last; three new lines at its end (below) |
| `docs/THREAT_MODEL.md` | both sides' rows of CF-8 |
| `packages/api-contract/src/schemas/index.ts` | both exports, in the order the linter asks for |
| `packages/db/src/contract.ts` | our functions of `PlatformApi` inside the interface after `main`'s; both sides' types and error codes; `AdsPlatformKey` is no longer defined here but exported from our `ads-lists.ts` |
| `packages/db/src/platform-api.ts` | both sides (imports, error codes, functions) |
| `packages/db/src/schema/platform.ts`, `schema/tenant.ts` | both sides' tables, each whole |
| `packages/db/test/client-role.extras.json` | both sides' grants |
| `packages/db/test/tenant-rows.ts` | both sides' row makers |
| `packages/db/test/tenant-tables.test.ts` | both sides; counts added up: 56 restore, 76 keep in all (64 of `main` and our 12), 74 without the two feed tables; counters, transient and guard as in `main` |
| `packages/db/test/tenant/base-tables.test.ts` | `main`'s rule (the role `erp_admin` holds what `erp_client` holds, the audit log included), less our five revoked deletes |
| `packages/server-admin/src/procedures/delete.ts` | `main`'s version: `deleteTenant` has moved to `lifecycle/delete.ts`, and our lines went there |
| `packages/server-admin/src/restore/outside.ts` | both sides |
| `packages/server-admin/test/export-delete/export-delete.test.ts` | both sides' cases, all imports |
| `packages/server/test/isolation-inputs/platform-api.ts`, `isolation/client-functions.test.ts`, `isolation/world.ts` | both sides |
| `packages/server/test/isolation/definer-temp-types.test.ts` | both had added the same `bigint` line: one kept, so the file equals `main`'s |
| `vitest.config.ts` | both sides' entries of `ALONE_FILES` |

## Changed beyond the conflicts

- `packages/server-admin/src/lifecycle/delete.ts`: the deletes of `ads_due`, `ads_exposure`, `ads_failures` and `ads_routes`. **Our own
  `select ... for update` of the tenant's row was dropped**: `main` takes the same lock (`lockTenant`, `for update`) as the first act of
  the same transaction. All our cases of what is written beside a deletion pass. Look at this one first in the review.
- `packages/server/src/connectors/uses.ts`: `ads_accounts` registered as the kind `ads_account` (`main`'s rule for a table with a
  `connection_id`). It counts closed accounts too, as `inbox` counts disabled channels.
- `docs/DECISIONS.md`: a line each for the one `AdsPlatformKey`, the lock and the kind.
- `pnpm-lock.yaml` equals `main`'s; `pnpm install` changed nothing more. Build tooling equals `main`'s. No frozen contract file
  differs from `main`, so no record line was needed. No file of `autobuild/steps`, the plan, the state or the spec was touched.
- Not needed: entries in `.dependency-cruiser.cjs` and in the lists of `tools/kpi/k1-selftest.mjs` (we have no new isolation file),
  the input `calendarBusy` (no test of ours calls those procedures).

## Commands

The ten local databases were made anew before the first run, before the run of `packages/server` and before the last run of `packages/db` (`pnpm db:setup`, both `db:migrate`, the platform
seed test: exit 0).

| Command | Exit | Result | Seconds |
| --- | --- | --- | --- |
| `pnpm install` | 0 | | 8 |
| `node tools/verify.mjs --only typecheck` | 0 | | 66 |
| `node tools/verify.mjs --only lint` | 0 | the first run was red on the order of two joined lines, mended | 26 |
| `node tools/verify.mjs --only check` | 0 | 41 checks, 217 fixtures; `check` run once more after the last document change: exit 0 | 79 |
| `pnpm test packages/server packages/ads packages/api-contract` (the names also match the rows below) | 0 | 1,279 files passed, 30 skipped; 45,460 tests passed, 52 skipped, 0 failed | 2,218 |
| of it `packages/server` | | 906 files, 19,626 passed, 44 skipped; `linear.test.ts` 7, `locks.test.ts` 7 | |
| of it `packages/server-admin` | | 155 files, 2,123 passed, 8 skipped | |
| of it `packages/ads` | | 29 files, 4,329 passed | |
| of it `packages/api-contract`, `packages/api-contract-admin` | | 135 and 72 passed | |
| of it `ads-signals`, `ads-text`, the five `ads-wire-*` | | 19,174 passed | |
| `pnpm test packages/db packages/jobs tools/test/ads-platform-switch.test.ts tools/kpi` | 0 | 5,510 passed, 3 skipped, 0 failed; `packages/db` alone 173 files, 4,476 passed | 246 |
| `node tools/checks/frozen.mjs --reviewed` | **1** | see below; without `--reviewed` exit 0 (54 files) | 2 |
| `pnpm kpi:k1 --gate` | 0 | 0 leaks, 3,941 cases, 0 failed; tenant tables 142 of 142 (`main` 130), procedures 306 of 306, jobs 69 of 69 | 343 |

The skipped tests are files of `main` that we did not change: `*.live.test.ts` (accounts and keys), five measurements that run only on
request, and the cases of `pnpm test:split`. The first run of `packages/db` (138 s) was beside the type check: 1 of 4,476 red,
`migrate.test.ts` over its 5 s limit; alone and in the second whole run green (TADS-F7).

## `frozen --reviewed`: red here because of the checkout, not the join

It looks for the merge commits that `main`'s record lines name in the history of `HEAD`. The merge is not committed yet, and this clone
is **shallow** (9 cut points). Proof, in a scratch copy of `.git` that is deleted again: with the merge committed it still names 20
lines without their commit; after `git fetch --unshallow origin main claude/final-build-tads-e` (6 s) it prints
"frozen ok: 54 frozen files match the manifest and are reviewed", exit 0. **After committing the merge: `git fetch --unshallow origin`,
then run it again.**

## Red, and broken in `main`

Nothing is red but the line above. Nothing broken was found in `main`.
`tads-checks.mjs`: `needs tadk tadh`, `contract` and `clean` exit 0. `scope` is red while the merge is open, because it counts the files of
the working tree; it leaves merge commits out, so run it again after the commit. `free` is red for good: `main`'s own code uses
`@erp/ads` now (it was for the free steps only).

## What in `main` touches our 17 finished steps

- TADSS05a to TADSS05c: the deletion of a tenant is an operation in phases now (`lifecycle/delete.ts`) and locks the tenant first. A brief
  that names `procedures/delete.ts` for a new platform table means `lifecycle/delete.ts`: contract section 5 and later briefs.
- TADSS11a: `connections.remove` does not ask `connectionUses`, so a connection can still be removed under a connected account.
- TADH-F8 is **not** in `main` (`connectors/oauth/refresh.ts` still asks for the features): contract section 10 holds.
- `advertising/transport/wire-types.ts` is the first 86 lines of our `wire.ts`, word for word: no difference.
- `ads_alarms` knows one code, `wrong_account`; 4118 stays free for TADSS05d. Migrations 4100 and 4101 and ours have no number twice.
- In `main`: `@erp/ads`, `@erp/ads-text`, `@erp/ads-signals`, `ads-wire-{google,meta,microsoft,tiktok,linkedin}`,
  `advertising/transport/`. Not in `main`: `advertising/funds/` (TADY). TINT has no archive there.
- Not checked here, TADSS01 does it: the names and behaviour of `@erp/ads` against the briefs (A7-4, A7-5, `isLowering`, the lengths of
  Q41.1197).

Deviations: `autobuild/kpi.json` holds the new K1 reading, not `main`'s 130 tables: rule 5 of `autobuild/CHAIN.md` asks to measure again what
the track touched. The full `pnpm verify` was not run, as ordered.

Skipped: none that belongs to this work.
