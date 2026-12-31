STATUS: DONE

Merge of `origin/main` ac70546eec into the track at 8b9eb906db, on 31 December 2026 (UTC), after `autobuild/handoff/TS6D/MERGE_GUIDE.md`.
The merge base is e7da8fba1. Two commits: `TS6D: merge main ac70546eec` (a26a5edab6) holds only what the merge itself needs;
`TS6D: what main's new tables and jobs need for a move` holds the rest and this report. **No full `pnpm verify` ran** (GitHub's run does that).
Between the two commits the tree is not releasable: `policies.test.ts` fails on the first alone, since the seven tables have no policy there.

## First commit: conflicts

| File | Resolved |
| --- | --- |
| `autobuild/FINDINGS.md`, `docs/DECISIONS.md` | both sides, main's first, this track's last |
| `autobuild/kpi.json` | main's K1 and new KPIs, our KDB5 to KDB7 after them |
| `docs/ARCHITECTURE.md` | main's one line with our two sentences put in; the first says "refunds or advertising money" |
| `api-contract-admin/src/roles.ts`, its `contract.test.ts` | all owner-only permissions named; `moves` before `payments` in the title |
| `i18n/locales/en.json`, `i18n/src/init.ts`, `i18n.test.ts` | `staffws`, then `hosting` |
| `i18n/locales/ar-XB.json` | written by `pnpm i18n:test-language`; differs from main's by the 20 lines of `hosting` |
| `lifecycle/alert-rules.ts`, `lifecycle/delete.ts` | comments only: both waits; the header in the order of the code |
| `lifecycle/alert-rules.test.ts` | both pairs of rules; `units` 30 (the base has 25, main adds 3, this track 2) |
| `sso/membership.ts` | both imports |

Git took main's move of TUI08's run into the archive for a rename of our four run files. They are ours again, and `autobuild/archive` equals `origin/main`
(`git diff --stat origin/main HEAD -- autobuild/archive`: empty). The security line of `docs/BUILD_REPORT.md` was right as merged. No migration was
renumbered; no contract record line is new; `pnpm-lock.yaml` is main's. `pnpm typecheck` passed on this commit (64 of 64).

## Second commit

### The seven tables (`packages/db/src/copy/policies.ts`)

Every writer in `packages/*/src` was looked up again.

| Table | Policy | Why |
| --- | --- | --- |
| `portal_links` | `append` by `created_at`, `revoked_at` | the insert leaves the default; the only change is the revocation, in three places, each sets the time |
| `ads_funds` | `append` by `id` | insert only; no role of an app may change or remove a row |
| `ads_charges`, `ads_refunds` | `append` by `updated_at` | the one update of each sets it, the insert leaves its default. Not `created_at`: the code gives it for a charge |
| `automation_units` | `append` by `updated_at` | the three writers set it; the deletion after 180 days is found by the verification |
| `ads_funding` | `whole` | one row per tenant |
| `personal_users` | `whole` | one row per user; its marks change without a time |

### Repairs

1. **`keyLostSql`** (`lifecycle/operations.ts`): a deletion that waits for advertising money past its `check` is held by the switched-off key, as for
   refunds. Test in `lifecycle/advertising.test.ts`: held by the SQL and not taken by the tick, with a move beside it too; past its line it goes on.
2. **Four jobs hid a move's refusal from the runner** (`advertising.funds`, `advertising.funds-closeout`, `automations.results`, `personal.sweep`): they
   throw it on at once, by the server's own `hostingRefusal`. New `test/hosting/jobs-moving.test.ts`, six cases on a queue of one attempt: `again` after 30 s,
   no attempt used, no report, handler not repeated, and done after the window.
3. **A Stripe event about advertising money in a window** was answered with the sign-in library's own 500 and two log entries, without a report. It is 503
   `TENANT_MOVING` with `Retry-After` now, without a report (three lines in `auth/instance.ts`, with the existing `hostingRefusalResponse`). New
   `test/advertising/funds/moving.test.ts`: `read_only` and `incoming`, twice, nothing recorded, applied when sent again; any other failure stays 500.
   The three lines hold for every event of this webhook, not only these.
4. **Wanted test** (`lifecycle/beside-move.test.ts`): a deletion with advertising rows, switched between `retain` and the line, keeps each row once; when a
   row changed after the copy, all are written once more in a second pass.

With the repair taken out by hand, the tests of 1 (one case) and 2 (all six) fail; the 503 of 3 was 500 before.
`docs/ARCHITECTURE.md`, `docs/HOWTO.md` (one line) and four lines in `docs/DECISIONS.md` say it.

### Where the guide was not exact

- 2.4: not every call to Stripe comes after a write of the tenant. A run that has an invoice to read reads it first (`syncHeld`), and an unsettled void is told to
  Stripe first (`settleVoid`). In a window that is one call, then the refusal; for a minute after it the runner asks the database before it starts the
  job. "No call to Stripe" is therefore proven for a charge that is due and for the closing job with an unpaid charge that has no invoice; with two
  open invoices the test proves that only the first is read. Both calls may be repeated without harm.
- 2.4: the event was not "reported each time": the library wrote it to the log only.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate` | 0, 0, 0 | 13 files applied to `erp_dev`; the first test run migrated the test databases, `multi` and `moved` |
| `pnpm typecheck`, `pnpm lint`, `pnpm check`, at the same time | 0, 0, 0 | 64 tasks; 0 errors, 61 warnings; 49 checks, 314 fixtures |
| `pnpm vitest run packages/db/test/copy/policies.test.ts` | 0 | 38 passed |
| one `pnpm vitest run` of the paths below, 554 s | 0 | 341 files, 9,282 passed, 3 skipped |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 54 frozen files. It fails before the merge is committed: it looks for merge commits in the history |
| `pnpm contract:record` | 0 | nothing to record |
| `pnpm kpi:k1 --gate` | 0 | 0 leaks, 4,950 cases, 164 of 164 tables, 361 of 361 procedures, 84 of 84 jobs; in `autobuild/kpi.json` |
| `pnpm kpi:move --gate --records 20000` | 0 | 0 differing of 181,118 rows; window 0.9 s; 0 of 5,080 requests failed. `kpi.json` was put back after it |

The paths: `packages/db/test/{copy,hosting,write-path,contract}`, `packages/jobs`, `packages/i18n`, `tools/{checks,test,kpi/test}`, `tools/db/test/move.test.ts`,
`packages/server/test/{hosting,advertising/funds,automations,personal,sso,auth}`, `isolation/{hosting-move,advertising-funds}`, `procedures/members*`, `billing/webhook*`,
`request-path/service-unavailable*`, `packages/server-admin/test/{coverage,moves}.test.ts`, `packages/server-admin/test/{databases,lifecycle}`,
`packages/api-contract-admin`. The skipped ones are the cases of `packages/jobs` for `pnpm test:split`. No test was red, no limit or check was changed.

## Unproven

- The build, the browser suites, K2, `pnpm test:replica`, `pnpm test:split`, the slow tests and every folder not named above. In particular
  the rest of `packages/server/test/isolation` ran only as far as K1 takes it, and `restore`, `tenant-access` and `gate` of `server-admin` did not run.
- KDB5 to KDB7 in `kpi.json` are the readings of 30 December, from before this merge.
- The load of `kpi:move` writes no row of the seven tables. They are moved by the tests of `packages/db/test/copy`, a few rows each.
- `lifecycle/export.ts` was merged by git and not read line by line.
- `automations/with-version.ts` still loses the count of one unit in a window (it logs it); left as main has it.

## What the independent review should look at first

1. `auth/instance.ts` (the webhook's 503) and `sso/membership.ts` (both imports, `giveRoles` with `alongside: revokeLinksOf`, our question before a member is added).
2. The seven policies against the writers, `personal_users` and `portal_links` first; `isolation/{world,platform-api,client-functions,hosting-move}.test.ts` as merged.
3. `keyLostSql` with `delete.ts`: a deletion cannot be undone.
4. The `catch` of the three job files: nothing but the refusal is thrown on.
5. `api-contract-admin/src/roles.ts` and the staff roles: all four new permissions belong to the owner role alone.
