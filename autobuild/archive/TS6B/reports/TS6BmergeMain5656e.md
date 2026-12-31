# TS6B: merge of main 5656e4d24a (bundle 13: T20D, TUI18, TPO10; TUI08's first load)

Merge commit a5a38465ad, parents a9432f8343 and 5656e4d24a; the commits after it are 6cb1874284 (documents), 9483e0fa0c (briefs and checks) and the one of this report. Not pushed. `ab.mjs` ran with `validate` only. No full `pnpm verify`. No independent review yet.

## Joined

- **Two text conflicts.** docs/DECISIONS.md: both sides, ours first. `packages/server-admin/test/export-delete/export-delete.test.ts`: main's split into one case per region, with this track's stricter counts put into it (operations of either kind, counted again after the refused export).
- **autobuild/.** plan.json, state.json, SPEC.md and PLAN_REVIEW.md are this track's. Main moved TUI08 into its archive, and git had joined this track's plan into four of those archive files; autobuild/archive is now exactly main's.
- **Readings.** autobuild/kpi.json and docs/acceptance/suites.json are main's. tools/accept/suites.json has main's floors (`test:e2e` 260, `test:a11y` 61) and this track's six lower limits: core 12,545 s, all 15,800 s.
- docs/contracts/permissions.md changed on main's side only, so no record line was needed.
- Tenant migration 2001 (`portal_links`) is applied to the local databases.

## Looked for, nothing to repair in the code

Main's changes in `packages`, `tools`, `apps`, by search for tenant connections, lists of databases, the queue's login, platform functions and sealed credentials; read whole: the portal's request path, `auth/left-roles.ts`, the new table and its migration. `.github` did not change.

- Public links open the tenant's database by `getTenantDb` after the portal's host stage, whose region guard (`refusedHere`) comes first. The two new writes (`revokeLinksOf`, `portal.links.*`) are in the tenant's own transaction.
- `portal_links` is in `TENANT_TABLES`, the export columns and the restore list.
- No new list of databases, sweep, cron part or use of the queue. TPO10 is a package of wire formats that opens no database.

Not read line by line: the settings screens of the inbox, the chat's packages, `posts-wire-meta`.

## Repaired, not caused by this merge

Four lines that main wrote (three in docs/ARCHITECTURE.md, one in docs/RUNBOOK.md) had been extended in place by TS6BS14c. The check `docs` of TS6BS16 would have refused them, and its builder could not have told why. They stand as main has them, with this track's words beside them.

## Changed in the checks (autobuild/steps/ts6b-checks.mjs)

- `fullrun` takes GitHub's run by order 1031. 42 planted cases: ts6b-fullrun-cases.mjs.
- `suites` counts the age of a reading from the last change of code, no longer from the last commit. The commit pushed for GitHub's run comes after the readings, so the old rule could not be met together with order 1031. In exchange each reading's command must be that of today's list, and the gate runs `e2e-gate --reviewed` and `frozen` itself.
- `suites` also asks for `test:a11y`, because `--floor` needs it.
- `kpi:billing` gives no room any more: docs/KPI_LOG.md has a run of 255.8 s.
- `docs` asks for finding F5 in the two sections of the runbook, and for what the last reports hand on.

## For the reviewer

1. Isolation: a public link of a workspace of `na`, asked at the EU's portal. By reading it ends at the host stage; no test shows it with a link.
2. The joined case in `export-delete.test.ts`: nothing of either side lost.
3. The rule for the age of a reading: a change under docs/ or of tools/accept/suites.json alone makes none old.
4. The four document lines.

## Checks

`pnpm typecheck`, `pnpm lint`, `pnpm check`, `frozen --reviewed`, `ts6b-checks.mjs frozen`, `ci`, `hourly`, `ab.mjs validate`: exit 0. Typecheck ran before the documents and briefs changed; no code changed after it.

| Tests | Files | Tests | Skipped |
| --- | --- | --- | --- |
| packages/db, packages/jobs; server-admin (export-delete, lifecycle, tenant-access, databases, fleet, jobs, cron, coverage); server (portal, procedures, isolation, regions, sso, scim, limits, inbox, knowledge, auth, health, security, shell, billing-stage, assistant, experiments, intake) | 900 | 25,697 passed | 4: three run in split mode only, one needs real Neon |
| config, permissions, api-contract, i18n, runtime/render, ui, blocks, the chat's two packages, posts-wire-meta, apps/client, tools | 694 | 39,639 passed | 0 |
| the slow files of `migrate-all` (60.2 s) and `hosts` (90.2 s) | 25 | 461 passed | 0 |
| the suite `registry` (11.6 s) | 13 | 197 passed | 0 |

K1: 0 leaks in 4,858 cases, 310 s (over its limit of 240 s). The reading was not kept: autobuild/kpi.json is main's.

Not run: the other slow files, split mode, the browser suites, K2 to K7.
