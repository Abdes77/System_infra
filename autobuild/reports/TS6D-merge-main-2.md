STATUS: DONE

Verify: exit 0
Verify time: 2284 s

`Test Files 2381 passed | 34 skipped (2415)`, `Tests 97146 passed | 63 skipped (97209)`; typecheck, lint and check
ok inside it. It is the second full run. The first (2,360 s) exited 1 with two failed tests, both in
`packages/db/test/copy/generated.test.ts`: the case "is copied with its rows, ..." reached its 5 s limit, and the next
one met the lane it had left open. Alone the case took 449 ms. In it stood `horizonPassed`, which waits up to 20 s for the open
transactions of all other test files; that is the likely cause, not a proven one. The wait now stands in the file's hook (limit
60 s), as in the other files of the folder. No limit and no assertion was changed. Then came the second run.

Merge of `origin/main` 60cd040ec into `claude/final-build-ts6d-e` (c7d20967d). Nothing is committed; the resolved
files are staged and `.git/MERGE_HEAD` stands.

## Conflicts

| File | Resolved |
| --- | --- |
| `autobuild/kpi.json` | main's readings. No KPI was measured again |
| `docs/ARCHITECTURE.md` | main's text, and on it the four places TS6D changed since d675b8be1: `platform.tenant_moves` and the tool lock, `snapshotTenantDb` with a database id, `emptyTenant`, "Beside a move between databases" (behind main's paragraph on deletion as an operation; it now also says that staff do not open such a tenant) |
| `docs/DECISIONS.md` | main's file, then the section "Final build, track TS6D" at the end. The three lines this branch wrote at its merge of T11F stand at the head of that section; the frozen record among them see below |
| `docs/KPI_LOG.md` | both; four K4 rows of this branch |
| `docs/contracts/tenancy.md` | 1.7 is main's text (this branch changed nothing in it), in section 3 the three functions of moves, then main's four of tests; section 8 keeps the sentence on `pnpm db:online` |
| `packages/db/src/contract.ts`, `platform-api.ts` | both sides' functions (moves; advertising, experiments) |
| `lifecycle/branch.ts` | main's `sourceOf` (the environment must name the database, `NEON_PROJECT_ID` is only `main`'s) decides; ours stays inside: the wait after a switch, the database id in the state, no reuse of a dead holder's branch, the look after the branch is ready |
| `lifecycle/delete.ts` | both: main's `no_store` check, `reopened` and `correctExpiry`; our wait for a move and `tablesToPurge`. In `check` the order is `no_store`, `restore_open`, move, export |
| `lifecycle/export.ts` | main moved `deletionRunning` to `operations.ts`; our `movedAway`, `beginAgain`, `wait` stay |
| `procedures/export.ts` | main's final form |
| `test/export-delete/export-delete.test.ts` | main's import (its cases use `platformApi`) |
| `test/tenant-access/logged.test.ts` | main's file; on it our `emptyTenant` in `DIRECT` and `OPENER`, the two `snapshotTenantDb` calls with a database id, and our two entries of `REQUEST_PATHS` (`tenants.export`, `tenants.delete`) |
| `isolation-inputs/platform-api.ts`, `isolation/client-functions.test.ts` | both sides' entries |
| `tools/contract-frozen.json` | main's, then `pnpm contract:record` |

`pnpm-lock.yaml`: `pnpm install` left main's file as it is. `docs/BUILD_REPORT.md`: `findings.mjs --report --write`
changed nothing. `docs/acceptance/suites.json` and `autobuild/tracks/part-*.json` are main's: ours had no change there.

## Silent merges that were wrong, corrected

- **`deletionRunning` would have lost our meaning.** Git left main's copy in `operations.ts` (`running` only) beside
  ours. It now counts a deletion that has begun and waits for a move (`DELETION_BEGUN_SQL`). Main also asks it in
  `staffTenantDb`: staff do not open a tenant whose deletion waits halfway.
- `packages/db/test/snapshot.test.ts`: a new call of main in the old two-argument form of `snapshotTenantDb`.
- `packages/server/test/isolation/world.ts`: the fingerprint lacked `platform.tenant_moves`. It is read now; no line
  in `NOT_COMPARED`, because `erp_client` can write there (`tenant_move_notice_sent`).
- `tenant.schedule_holds`: main's calendar sync writes `calendar_event_id` and `calendar_error_code` without
  `updated_at`, so "every write sets it" was no longer true. The entry has an `open` condition, with six cases.
- Tests that main's change made stale: `beside-move.test.ts` names a Neon project for `b`; `branch.test.ts` expects the
  database id in the state of a live export; `bulk`, `purge` take the tables that are not copied from the policies;
  `policies.test.ts` leaves out every schema of `PER_TEST_SCHEMAS` (`meta_t_…` of another file turned it red);
  `tenant-rows.ts` gives `experiment_units.seen_at` the time of now, as its writer does; `bulk` knows
  `experiments_key_key`.

Read without a finding: `online.ts`, `tenant-db.ts`, `snapshot.ts`, `tenant-tables.ts`, `purge.ts`, `dated-parts.ts`,
`archive-drop.ts`, `change-feed.ts`, `generated/apply.ts` (`movedAway` and its cases are there), `logs-switch.ts`,
`restore/{replay,swap,outside,engine}.ts`, `lifecycle/{archive,parts-tick,retained,operations}.ts`,
`procedures/lifecycle.ts`, `packages/jobs/src/{run,drain,registry}.ts`.

fast-check: this track has no property test. Main's rule `noFloatingPromises` (`biome.json`) is part of the lint that
passed.

## New tables and their move policy (`packages/db/src/copy/policies.ts`)

Each was decided from its writers. 25 tables: 10 `append`, 13 `whole`, 2 `skip`.

| Table | Policy | Why |
| --- | --- | --- |
| `ai_proposals` | `append`, `created_at`, `decided_at`; open while `proposed` | a later decision keeps the first `decided_at` |
| `assistant_files` | `append`, `created_at`; open while `waiting` | the reading sets no time; rows of one day, up to 2 MB each |
| `webhook_deliveries` | `append`, `id`, `finished_at`; open while `queued` or `held` | `created_at` is the event's time |
| `experiment_units` | `append`, `seen_at` | one row per visitor; nothing updates it yet |
| `experiment_events` | `append`, `id` | never updated |
| `sso_identities` | `append`, `linked_at`, `last_sign_in_at` | one per person |
| `directory_users`, `directory_groups` | `append`, `updated_at` | every write sets it |
| `directory_group_members` | `append`, child of `directory_groups` | people times groups can pass 50,000 rows |
| `schedule_offers` | `append`, `created_at`, `expires_at` | one row per visitor and slot |
| `sso_domains`, `sso_connections`, `sso_link_codes`, `scim_tokens`, `directory_group_map` | `whole` | few rows, bounded by the code (20 domains, 2 tokens, 500 entries) or by what they are |
| `sso_replay` | `whole` | must come along: else a SAML assertion counts twice after a move |
| `api_keys`, `webhook_endpoints` | `whole` | limited to 10 active ones each |
| `experiments` | `whole` | one per test |
| `country_pack_entities`, `knowledge_playbook_overrides`, `schedule_calendars` | `whole` | one per legal entity; nine sections; one row |
| `totals_rollups` | `whole` | at most 24 definitions in use. The switch raises the epoch, so none answers until `totals.sync` has built it anew; one made by staff survives |
| `totals_rollup_rows`, `totals_rollup_members` | `skip` | derived from the records, built again |

Platform tables of main (advertising, experiments, API key hours) name the tenant by id and stay where they are.

**Writers.** Every new job (`api-keys-audit`, `assistant-files-sweep`, `sso-domains-recheck`, `totals-check`,
`totals-plan`, `totals-sync`, `webhooks-cleanup`, `webhooks-deliver`, `webhooks-fanout`), the experiments part of the
fleet tick, SCIM, SSO and API keys write tenant rows only through `getTenantDb` and `commitChange`, so `hosting.enter`
refuses them in `read_only`, `incoming`, `moved` and `restored`. Main brings no new online step and no new owner tool that
writes tenant rows. `purgeTenantBatch` is still called by the deletion only, which waits for a move.

## Record lines

- Merge line for `docs/contracts/tenancy.md`: 5f42a7a9… of 5e60f544… (ours) and 3c8c2417… (main).
- The line of 9a3f15bc… (this branch's merge of T11F, 23 December) is now a change line with T11F's clauses and
  `T11FS01.review.md`: main's merge line 3551e7cf… names the same parent 6ace32de…, and a hash can be a merge parent
  once. Main did the same for 7d524467….
- Eight lines `TS6D merge of 60cd040ec: …` on the contract and on what was decided.

`node tools/checks/frozen.mjs`: ok. With `--reviewed` it cannot pass in this tree: it looks for the merges in the history of
HEAD, and this merge is not committed, so it names 20 merge lines (19 of main, one of this merge) and no missing review.
In a scratch clone with the same tree committed as this merge it printed `frozen ok: 54 frozen files match the manifest and
are reviewed`. The clone is deleted. Run it once more after the commit.

## Briefs that no longer match

No brief was changed.

- **07d**: matches.
- **07e**: the branch for `TenantBusyError` is lines 398 to 403 of `packages/jobs/src/run.ts`, and `again` now carries `n`
  (`Decision`, `againOf`); a refusal should pass `data.n + 1` as `TenantBusyError` does. `JobResult.again` has `loop`
  (`totals.sync` runs in it without an end: a refusal must not end or double the loop). There is a seventh queue,
  `webhooks`; `drainOnce` has `minStartMs`. The pattern in `ai/conversations.ts` is lines 143 to 200. New jobs that call out
  before their last commit: `webhooks.deliver` (it commits a claim first, so in the window it stops before the call),
  the calendar sync, `sso-domains-recheck`.
- **09**: matches.
- **08b**: matches. `plan` and the estimate now see the new tables; a move leaves stored totals to be built again (a
  line for the output or the runbook).
- **10b**: `cron.ts` has a further entry `adsManagersJob()`; `fxFetchJob()` is still last.
- **10c**: the biggest gap.
  - `signin-hooks.ts:314-320` is now 335 to 350, and main already reads features, policy and network list there
    inside `noting`; what is missing is that `noting` (`unavailable.ts`) also notes a hosting refusal. `recordChange`
    stands in `instance.ts` lines 719 to 913. `csv.ts` lines 270 to 320 are now about 300 to 350 (`exportCsv` at 307).
  - New ways in, not in the brief: single sign-on (`routes/sso.ts`; an assertion or a link code is spent in the
    tenant's database, `sso/{replay,identity}.ts`), the directory feed (`routes/scim.ts`), API keys
    (`api-keys/stage.ts`). They already answer `TENANT_MOVING`; the cases are missing.
  - New member changes to look through for `assertTenantWritable`: `auth/members.ts` and `procedures/members.ts`
    changed; SSO and SCIM add members (`sso/membership.ts`, `scim/mapping.ts`).
  - `ai.converse` also writes proposals (`tenant.ai_proposals`), and `ai.ts` is changed.
- **10d**: `isolation/hosting.test.ts` is in slices of 64 procedures; its top 130 lines moved by about 10.
- **11a**: `databases.read` does not exist yet: this step adds it. `STAFF_PERMISSIONS` has twelve more names, and one
  for `support` needs a migration. `hasFiles` through `getTenantDb` in a staff procedure is refused by the source guard of
  `logged.test.ts`: it needs `staffTenantDb` with an access of its own (a log row in the tenant, refused while its
  deletion runs) or a reasoned `exempt` entry. That file is not under "Owns".
- **11b**: `delete.ts` has new exits the wait must respect: `reopened` in `retain` and `objects`, `no_store` in `check`.
  `tenants.delete` and the guard of a deletion share `deletionRunning` with `staffTenantDb`. `checkRestoreGuards` is at
  line 286 of `replay.ts` (the header from 276 on still fits), its call at 564 of `engine.ts`. The swap has two new parts
  (`lockBeforeSwap`, `records.totals.rebuild`), so "once more right before the swap" goes before
  `lockBeforeSwap` in `swap.ts` or into `engine.ts`.
- **11c**: `rulesPart([...FLEET_RULES, ...LIFECYCLE_RULES])` stands at `fleet/tick.ts:226`, and
  `lifecycle/alert-rules.test.ts:323` expects 12 rules: two more make 14, and that file is not under "Owns".
- **11d**: `waits` with `for: 'move'` needs its text in `WAITS` of `tools/db/parts.mjs`, which is not under "Owns".
  `archive-drop.ts` also has `unreachedArchiveRuns`; `archive.ts` finds its databases through `configuredOf`.
- **12**: as 10d for `hosting.test.ts`. K1 compares every platform table that names a tenant: `platform.tenant_moves` is in
  the fingerprint, but no tenant of `world.ts` has a row there; this step should plant one of B. New procedures and
  jobs (SSO, SCIM, webhooks, API keys, totals) are in the generated list.
- **13a**: `tools/perf/seed.ts` can write a tenant of `n` records straight into the split tables (`--tenant
  <subdomain> --records <n>`, `SeedLayout`), so the way through the old layout and `0250_records_split` is not needed.
  `tools/rehearse/load.mjs` uses `keepAliveAgent` of `lib.mjs`.
- **13b**: matches.
- **13c**: the sums are now 12,594 s of 12,600 (core) and 15,849 s of 16,200 (all), not 12,585 and 16,195.
- **14**: all four findings are in main (below), so that point only needs the look. `frozen.mjs --reviewed` finds
  `T11FS01.review.md` in the archive and may no longer name it. New for "deletion, export, restore beside a move":
  `staffTenantDb` and the experiments tick.
- **15**: T11F is in main and its archive is here: the condition holds. Every suite named exists but `copy`,
  `hosting-move`, `move-kpi`, which 13c adds.
- **16**: "writes one feed.all subject row" is at `swap.test.ts:793`, not 676. "Add a tenant table" is at line 1178 of
  `docs/HOWTO.md`. The runbook needs a line on stored totals after a move.

## The four T11F findings

All four are in main:

1. Branch export of a registry-only database: repaired. `sourceOf` in `lifecycle/branch.ts` takes a branch only when the
   environment names the database; else the live database, with a test.
2. Tenant log row for `exportLink` and `archiveLink`: repaired. `logLink` in `procedures/lifecycle.ts`, before the link.
3. `DIRECT` and `OPENER` know `purgeTenantBatch`: repaired, and an entry for its one caller.
4. Silent `finishArchiveRuns`: repaired. `unreachedArchiveRuns`, and `pnpm db:parts` prints one line per such run.

## Findings

- The copy tests grow with every table: "copies a tenant with rows in every table while it writes" (`runner.test.ts`) took
  4,373 ms of its 5,000 in the first full run and 2,843 ms alone, and others are near 3.8 s. The next tracks add tables.
  Splitting these cases is work for TS6DS13c or TS6DS14.
- The experiments part of the fleet tick reports a tenant in its window as a failure (`reportFailure`) and passes it by
  until its next pass. Nothing is lost; a line of noise per move. For TS6DS07e or TS6DS14.
- A round of the copy misses, and the verification repairs: the emptied `lines` of an assistant's file, the groups
  left by a deleted directory user, deleted rows of `append` tables. In the first case the text of a deleted file
  exists on the target until the window; expired rows go the same way.
- After a move a tenant's totals are computed live until `totals.sync` has built them again. For a very large tenant
  that is slower for some minutes.
- `packages/server-admin/test/export-delete/export-delete.test.ts` has an unused import (`getTenantDb`) from main: a lint
  warning, left as it is.

## Not done, not verified

- No browser suite, no KPI and no acceptance suite was run; nothing ran against a hosted database.
- A new case in `switch.test.ts` shows that a definition of stored totals arrives with the epoch of before and without
  its data. That `totals.sync` then builds it anew is main's own tested rule (`rebuildReasonOf`); no single test runs
  both. TS6DS10d ("the same list gives the same rows and totals") is the place for one.
- The independent look at this merge is still to come.
