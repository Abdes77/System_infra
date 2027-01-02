STATUS: DONE

T12H: step T12HS06 (`fd1c5a0846`) joined with the merged branch (`7da1b0e6fa`), commit `acd75e9c33`, then main 5656e4d24 (bundle 13) merged, commit `bc04843d8a`. The repairs are the commit after them.

Verify: open, GitHub decides on this commit

## The conflicts

| File | Resolution |
|---|---|
| `docs/DECISIONS.md` (both joins) | Both sides whole. After each join compared with both parents: no line lost, none doubled. New section at the end. |
| `packages/db/src/contract.ts`, `packages/db/src/platform-api.ts` | Both error codes: `INVALID_CONFIG_REPORT` (T12HS06) and `INVALID_TOTALS` (main). |
| `packages/server-admin/src/procedures/tenants.ts` | Imports of both sides, without `getPublished`: `tenants.get` reads the reported configuration (T12HS06) beside main's `subscriptionEnd`. The comment at the top says both, `reopen` too. |

**No conflict, but it would have lost files.** Main has deleted `autobuild/{plan.json,state.json,SPEC.md,PLAN_REVIEW.md}` (TUI08 went into the archive). Git took that for ours and deleted this track's plan. I put the four back: plan, SPEC and PLAN_REVIEW as the remote branch has them, `state.json` as committed on our side. **The next merge of main:** look at these four again.

- The uncommitted `state.json` was not touched: git refuses a merge over it, so the second merge was made in a separate worktree and taken over by fast-forward. Compared byte for byte afterwards. It is in no commit of mine.
- `autobuild/GITHUB_VERIFY.md`: every line of ours stays. `autobuild/kpi.json` is main's.
- `docs/contracts/permissions.md` came from main with its record line; `pnpm contract:record`: nothing to record.

## What the sides do together

1. **A workspace opened again.** Its old row is put right without new code: `tenants.reopen` sends the waiting `config.published` again and the job reports; where no event waits, the next health refresh (every 15 minutes) reads the tenant again. New are two cases in `packages/server/test/background/config-state.test.ts`, through the real `tenants.close` and `tenants.reopen`. The opening itself does not report: it would have to open the tenant's database in the request. For a workspace of another region the first call of `sendWaitingEvents` fails today (known, T12HS09a), so there the health refresh does it. That last sentence is by reading.
2. **Provision with a region.** The report goes to the platform outside the region's scope, so it works for `na` too. `packages/server/test/regions/provision.test.ts` now asks for the row in its three cases (paid, trial, made by staff).
3. **Billing.** Closing by the sweep changes no configuration. `tenants.reopen` is the only place in the source that opens a closed workspace.
4. **Who publishes, upgrades, rolls back or copies.** No place is left without a report:

| Place | How it is reported |
|---|---|
| the way back of the conversion, `toDocuments` (`packages/config/src/server/convert.ts:476`; added after the review) | sends `config.published` itself, then the job |
| builder, `tenantConfig.publish` and `.rollback` of staff, `toPatches` (online 0401), the swap of a restore (a new, higher version) | event `config.published`, then the job |
| `applyUpgrade`, `rollbackUpgrade` (procedures, rollouts, `tools/seed`) | themselves |
| `provision` | itself |

   Main's playbooks and automations have versions of their own, not a tenant's configuration. I found no code that copies a tenant.
5. **Migrations.** `2001_portal_links.sql` (tenant) meets no number of ours; platform 1207 to 1210 are still free. It names neither staff role and passes the rule of T12HS05. In the local databases that hold tenant tables `erp_ops` has the same rights on the table as `erp_admin` (state A).
6. **Ticks.** Bundle 13 adds no part, no job and no walk; T12HS06 adds no part either. No pinned count changed.
7. **Test lists.** None needed an entry of the other side beyond what git joined.

## Openings of a tenant database by staff or background code, new in bundle 13

None. Its one new `getTenantDb` (`packages/config/src/server/portal-link.ts`) serves the client's requests. On the staff side it changed only `lifecycle/export-columns.ts`.

## `swap.test.ts`, red once in T12HS06

The suspicion (a read without an order) is not right: the read is ordered by `ctid`, and must be, because the case is about rows stored against the order of their ids. The fault was the limit of ten tries. `storeFirstLast` writes a row until it lies behind another one. Each write takes a free place of the table all files share, and within the one transaction none becomes free again. More than about ten free places in front, and it fails.

- **Shown:** a temporary copy of the file made 60 invoices before the two and 12 behind them, then deleted the 60 and ran `vacuum`. Old helper: exit 1, 5 failed, 27 passed, with the same first error and `run_open` after it. New helper, same copy: exit 0, 32 passed. A first try without the 12 rows behind did not reproduce it. The copies are gone.
- **Repair:** the limit is the number of places the table has. No expectation changed; it still throws when the order is not reached.
- That the red run of T12HS06 had this very cause is very likely (same message, same five failures), not proven.

## What the open briefs need (not changed)

- **T12HS15:** two more uses of `withConn('admin', 'tenant', ...)` from main: `packages/server/test/procedures/portal-links.test.ts:301` and `packages/server/test/sso/session.test.ts:447`.
- **T12HS09a:** when `tenants.reopen` hands its events to a staff task, the first new case of `background/config-state.test.ts` needs the runner of that task before it runs the jobs. Its expectations stay.
- **T12HS19:** the known limit of T12HS06 ("the row of a closed tenant can be old") ends with the opening, not only with the next publish.
- **T12HS17:** as T12HS06 says: until online step 1200 has run, tenants show as unreported.
- The others: nothing from these joins.

## Commands (final code; only this report was written after them)

| Command | Exit | Result |
|---|---|---|
| `pnpm install --frozen-lockfile`, after each join | not read (output piped) | "Done" both times |
| `pnpm db:setup`; `pnpm db:migrate`, `--target test`, `--target split` | 0 each | 0 files left to apply |
| `pnpm typecheck` and `pnpm check`, side by side | 0, 0 | 285 fixtures of 49 checks |
| `pnpm lint`, alone | 0 | 64 warnings |
| `node tools/checks/frozen.mjs`, and `--reviewed` | 0, 0 | |
| `pnpm test packages/db packages/jobs packages/server-admin` | 0 | 498 files passed, 4 skipped; 9,306 tests passed, 11 skipped |
| `pnpm test packages/server/test/{isolation,signup,regions,online,jobs,portal}`, `background/config-state.test.ts`, `procedures/portal*` | 0 | 151 files, 5,682 tests |
| `pnpm test tools/db tools/jobs tools/standby tools/checks` | 0 | 52 files, 1,237 tests |
| `pnpm test packages/server/test/scim/deprovision.test.ts packages/permissions/test/contract/system-importers.test.ts` | 0 | 2 files, 42 tests |

No test was red in these runs, so none was run again. `packages/server/test/provision` and `/tenants` do not exist; `signup` and `regions` hold those tests.

## Not verified

- `pnpm verify`, the browser suites, the KPIs, the rest of `packages/server`, `apps/*` and the packages not named above: GitHub decides.
- The online step 1200 was not run again on the local databases after the join; its test ran.
- The independent review of these joins, and that of T12HS06, are open.

Deviations: `packages/server/test/regions/provision.test.ts` was not in conflict and got one assertion (point 2). Rule 14: no search, nothing generic was written.

## After the review (30 December 2026)

Main had not deleted `autobuild/{plan.json,state.json,SPEC.md,PLAN_REVIEW.md}` but moved them to `autobuild/archive/TUI08/`. Git followed that as a rename and wrote this track's four files over TUI08's archived ones, without a conflict. They are main's again; `git diff --no-renames --stat 5656e4d24a -- autobuild/archive` prints nothing. The first new case of `config-state.test.ts` asks for `['skipped']` now.
