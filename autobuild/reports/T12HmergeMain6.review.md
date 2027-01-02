Changes needed

T12H: independent review of `acd75e9c33` (join of T12HS06), `bc04843d8a` (merge of main 5656e4d24, bundle 13) and `9d7263cd55` (repairs). By reading, with read-only SQL on the local databases; no test ran and no file but this one was changed, as the brief asks. One finding holds the join: four files of main are overwritten. It touches no product code. Code, isolation and tests: no finding that holds them.

## Findings, by weight

### 1. Must, before this branch goes to main: TUI08's archived run is replaced by T12H's (`bc04843d8a`)

`autobuild/archive/TUI08/{PLAN_REVIEW.md,SPEC.md,plan.json,state.json}` are not main's files. They are byte for byte this track's own four:

| File | Main 5656e4d24 | `9d7263cd55` | This track's `autobuild/<file>` |
|---|---|---|---|
| `PLAN_REVIEW.md` | `87eddf7fa4` | `6fb19b5fee` | `6fb19b5fee` |
| `SPEC.md` | `5c9842336e` | `2f7eb7dd3e` | `2f7eb7dd3e` |
| `plan.json` | `6329efdd05` | `b623dbe785` | `b623dbe785` |
| `state.json` | `1bf5a420cb` | `6ccf5088b9` | `6ccf5088b9` |

**Sequence.** Main moved its four files into the archive. Git saw a rename, not a deletion, and carried this track's version of each file along to the new place, without a conflict. The join put the four back under `autobuild/` and did not look at where they had gone. The report and `docs/DECISIONS.md` both say git "deleted" them; that is why it was missed.

**What follows.** Main has not changed these files since, so the merge of this branch into main would replace TUI08's plan, spec, plan review and state there, again without a conflict. `isBuilt` (`tools/kpi/lib.mjs:98`) reads every archived state, and `autobuild/coord.mjs` (about line 977) counts done steps from it: the five steps that TUI08's state has as `done` disappear. No check sees it.

**Repair.**

1. `git checkout 5656e4d24a -- autobuild/archive/TUI08/PLAN_REVIEW.md autobuild/archive/TUI08/SPEC.md autobuild/archive/TUI08/plan.json autobuild/archive/TUI08/state.json`
2. Proof: `git diff --no-renames --stat 5656e4d24a -- autobuild/archive` prints nothing. The four files are the only difference today.
3. A new line at the end of `docs/DECISIONS.md` that corrects the first line of the join's section (git followed a rename; the archive is main's again), and the same in `T12HmergeMain6.md`, section "The conflicts".
4. After every later merge of main, list what neither side meant: paths that differ from main and that this track never touched, with `--no-renames`. That list found this one.

The archive is closed to steps, so this is the orchestrator's to do.

### 2. Low: the first new case does not show that the queue passed the workspace over

`packages/server/test/background/config-state.test.ts`, "the publish whose event waited is reported once it is open again": `expect(await runReports(db)).not.toContain('done')` also holds for an empty list. If the pointer had stayed where it was, the `['done']` after the opening would come from that pointer, and the case would be green without `sendWaitingEvents`.

By reading it is right today: the dispatcher deletes a pointer once its jobs are sent (`packages/jobs/src/dispatch.ts:249`), the run answers `skipped` for a closed tenant (`packages/jobs/src/run.ts:371-374`), and only `rebuildPointers` writes a pointer again. `toEqual(['skipped'])` would say so. Not a condition; T12HS09a changes this case anyway.

### 3. Low: the table of who publishes leaves out one place

Report, point 4: `toDocuments` (the way back of the conversion, `packages/config/src/server/convert.ts:426-476`) writes a new version too. It sends `config.published` itself (`:476`), so nothing goes unreported; only the table is short.

## What was checked

1. **Nothing lost, that one place aside.** For every file either side changed since the merge base (36 and 980 in the first join, 339 and 1,042 in the second), the join holds that side's version, or, for the 12 and 11 files both changed, every line each side added and none it removed. The exceptions are the comment and the `;` that the conflicts reworded, and two bracket lines that both sides' edits in `logged.test.ts` share. The four conflicts are right: both error codes, both groups of imports without `getPublished`, `DECISIONS.md` whole. No other path differs from main without this track having touched it, and none from ours without main. The other files main deleted are TUI08's own and two specs (T20D, TPO10). All 54 hashes in `tools/contract-frozen.json` match their files.
2. **Test cases** (lines that begin one): first join 43,879 + 46,159 - 43,851 = 46,187, as found; second 46,187 + 48,007 - 45,922 = 48,272, and 48,274 with the two new ones. Lines with `skip`, `only` or `todo`: 9 in every commit.
3. **Reopened and closed workspaces.** The opening sends waiting events again. The health refresh reads active tenants only and its report replaces the row. For a workspace of another region the first call of `sendWaitingEvents` fails (known, T12HS09a), so the refresh does it; by reading, as the report says. Until then, up to 15 minutes, staff see the older version; an upgrade reads the tenant's own configuration (`config/upgrade.ts:121`), not the row.
4. **New workspaces and regions.** `reportPublished` stands outside `inRegion` and writes to the platform (`provision.ts`); a failure is logged, and the job of the first version and the refresh report again. The new assertion is in the `it.each`, so it runs for the paid, trial and staff signup.
5. **New openings of a tenant database in bundle 13.** One: `packages/config/src/server/portal-link.ts:402`, reached from the client's portal requests only (`packages/server/src/portal/link.ts`). Nothing on the staff side, no new job, event subscription, tick part or walk. The resolved configuration of a link has its own reader in the cache key, so it is never that of a member.
6. **`2001_portal_links.sql`.** `erp_test`, `erp_test_tenant` and `erp_dev`: `erp_admin` and `erp_ops` hold the same four rights; row security enabled and forced; `tenant_isolation` for PUBLIC on `tenant_id`, for reading and writing, so it holds for `erp_ops` too. No tenant table there gives the two roles different rights. All three are in state A; state B by reading (the file names no role, so the default privileges of the staff role decide). Its number lies before 4535, which narrows only the tables it names, so the order does not matter. Restore manifest: `keep` (`tenant-tables.ts:189`), so a restore does not revive a revoked link. The token's hash is left out of the export.
7. **Who writes a version.** Every writer of `published_version` in `packages/config/src/server` and `restore/swap.ts` sends `config.published`; upgrade, rollback of an upgrade and provision report themselves. No code copies a tenant.
8. **`tenant_config_report`.** `erp_client` and `erp_admin` may execute it, `erp_ops` not yet; `erp_admin` only reads the table.
9. **The second new case** proves what it says: nothing refreshed while closed, no event after the opening, then one refresh and the right row, written by `erp_admin`.
10. **`swap.test.ts`.** Not looser: the same condition on the order, the same error when it is not reached. It ends: a finite loop in one transaction (`swap-support.ts:40`), where no place it used becomes free again; 291 rows per 8 kB page is PostgreSQL's own limit. The limit is only a ceiling: `erp_test_tenant` has 752 pages, so about 219,000 tries on paper, and the time limit of the case (120 s) comes first in a table that is really that empty. A failure there would still be red, never green.
11. **Expectations.** Neither join changed an expectation by hand. What T12HS06 changed in `client-functions.test.ts` and `no-record-data.test.ts` came over as it was and belongs to the review of the step.

## Against the report

Agreed in points 1 to 7, the openings, the cause named for `swap.test.ts` and the notes for the open briefs. Not agreed: "No conflict, but it would have lost files" tells half of it (finding 1). Its line on the rights of `erp_ops` holds for the three migrated databases above; `erp_reg_eu` and `erp_reg_na` do not have this table yet.

Not verified: any test, state B, the browser suites (GitHub decides).
