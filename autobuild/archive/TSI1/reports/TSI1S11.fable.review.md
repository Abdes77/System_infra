# TSI1S11 and the two merges of main: independent review (tenant isolation, permissions)

Verdict: **approve**. No MUST. Three SHOULD; none lets a tenant read or change anything of another tenant.

I did not see the work. Tree `2a3b07aa6`. No file of the product was changed, nothing committed. Frozen contract files changed: none
(`git diff 3e7bada16 HEAD -- 'packages/*/test/contract' docs/contracts` is empty); `THIRD_PARTY.md` is main's, nothing was copied.

## Findings

1. **SHOULD. The repair of attack 7 checks the form of a code, not what it is.**
   `packages/server/src/automations/memory.ts:40-43` (`CODE`, `safeCode`), `packages/server/src/automations/with-version.ts:48-56` and `:204`.
   Class: data of the tenant in its own audit entry `automations.unit.failed` (`detail.code`) and in the error's message. Digits only, one word,
   an id without dashes and a hash of 64 hex characters still have the form of a code. Reach: the tenant's own log only; nothing throws
   `VersionFailure` yet. Repair: take only codes the automation names (as `noteQuiet` takes only `quietEnds`), anything else `error`, with a
   case beside `TSI1 attack 7: neither an id ...`; and one sentence in the recipe of TSI1S14: the code is a constant, never a value.
2. **SHOULD (low). Three arguments of `automation_totals_put` end in a constraint's error, not in `false`.**
   `packages/db/migrations/platform/4401_automation_api.sql:285` (the insert), against the function's own comment at `:125`.
   Class: an error text that repeats the row. A stage outside 0 to 4 and a null trial or `seq` are not judged before the insert. The row holds
   the caller's own ids and counts and names already checked, and `putTotals` logs the code alone, so no text of a tenant gets out.
   Repair: a later migration (`create or replace`) that answers `false`, with a case in `packages/db/test/automation-tables.test.ts`.
3. **SHOULD (cost, for TSI3). The hourly pass queues a tenant whose account is shut, every hour.** `packages/server-admin/src/automations/queue-results.ts:87`
   with `account: 'drops'` (`packages/server/src/automations/results-job.ts:290`): the job is dropped, the totals keep their `due_at`, the tenant is
   found again. Not isolation; `drops` itself is right and recorded in `docs/DECISIONS.md`. Repair: leave such a tenant out of the page.

Missing case, no hole behind it: `packages/server-admin/test/export-delete/export-delete.test.ts:1567` proves a put under way when the deletion
begins; a put or a staff switch that comes while it is open is proven by reading only (the `experiment_index_put` case there shows the same lock).
The repair of TSI1S11 closes the attack and the forms with dashes, dots and spaces, at both places (case read and run); finding 1 is what is left.

## Attacked, and held

- **As `erp_client`, live, in transactions that were rolled back:** no privilege on the five platform tables; the three functions are definer
  with `search_path = pg_catalog, platform, pg_temp`, not executable by `public`, `erp_dispatch` or `erp_finder_import`.
  `automation_totals_put`: closed tenant, zero id, lower `seq`, day outside the window answer `false`; a text as a count, in `dueAt` (also after
  a line break), as an extra member, inside a figure, a number of 30 digits, year 0 and `1e400` end in `INVALID_TOTALS`. `automation_state`:
  B's switch and the tick's own switch of another key leave A's answer as it was. `automation_content` tells a version never in use (platform text).
- **Rows:** `tenant.automation_units` has row security on and forced, by `tenant_id`; `erp_admin` updates five columns of a version, deletes none.
- **Code, by reading:** every statement of `note.ts`, `totals.ts`, `results-job.ts`, `retention.ts`, `automation-run.ts` names the
  transaction's tenant; `noteRun` refuses another tenant's transaction; the memory is named by key and tenant; the results job writes only
  units it asked for; log lines carry a code, the key and the run's own tenant.
- **Staff side:** all nine procedures name `automations.read` or `automations.manage`; only `owner` holds them, no migration grants them; the
  tenant contract has no `automations.*`; a tenant switch locks the tenant's row first; events name no tenant.
- **Deletion and export:** `lifecycle/delete.ts:437-446` removes totals and switches after `lockTenant` (`for update` waits for the
  `for key share` of a put) and before `keepDeletedSignups`; `tenantRowsLeft` covers the units; all 18 columns of `automation_units` are named.

## The two merges (`git show --remerge-diff cd8c54892`, `261d8d035`; `349aa5d2a`)

- Every conflict is "main's entries, then ours": roles, `READ_ONLY_PROCEDURES`, `REDACTED_INPUT`, `client-role.extras.json`, `tenant-tables.ts`,
  `platform-api.ts`, `restore/outside.ts`, `testing.ts`, `isolation-inputs/platform-api.ts`, `client-functions.test.ts`, `world.ts`.
- Nothing of main or of this track is lost: what differs from main (`git diff 3e7bada16 HEAD --numstat`; lines removed in 25 files, all of them
  this track's) is the track's change set from before the merge, file by file, but for the places the merge report names.
- `knowledge/extract.ts`: gate `ai.sends`, stage, allowance, version, model, usage, limits, store; main's `usageBefore` and `ai_turns_unmetered`
  stand inside the run. `knowledge-door`: `automation-run.ts` selects address, time and two flags, no text.
- No test was loosened (lines removed from main's tests read): the counts of `tenant-tables.test.ts` went up, lists grew, no skip was added.

## Commands (database only under `flock /tmp/tsi1-tests.lock`)

- `tsi1-checks.mjs tests packages/server/test/isolation/automations.test.ts`: 20 passed; with `split`: 20 passed. `tsi1-checks.mjs tests` on
  export-delete.test.ts, automation-tables.test.ts, client-functions.test.ts, with-version.test.ts: 114 passed in 4 files
- `psql` on `erp_test` (grants, policies, three attack scripts, all rolled back); `git show --remerge-diff` of both merges; `git diff 3e7bada16 HEAD`
- Not run: `pnpm verify`, K1, K2, the browser suites, the static checks. The guard trials of the two earlier reports were not repeated.

## Second look, 117376d33

Verdict: **approve**. Findings 1 and 3 are closed and nothing new is opened; finding 2 is in `autobuild/FINDINGS.md` (TSI1-S11-F2), as agreed.
- **Finding 1** (`with-version.ts:43-44`, `:208`; `define.ts`): the code of a `VersionFailure` is one the run's own automation names in
  `failureCodes` (exact match), asked in the constructor and again before the record is written. Digits, one word, an id without dashes and a
  hash are `error` now (case read and run). Left on purpose and said so: `safeCode` for the log line of a driver's error.
- **Finding 3** (`queue-results.ts:79-97`, `:136-153`): one query per 200 due tenants with `billing_state` beside it (stable, no lock, no write,
  one row per tenant: 200 in, 200 out, 18 ms here), then main's `accountOpen`. No endless loop: `after` moves with every tenant passed, and
  the loop ends on 200 sent, on the time, or on a short page. No tenant is lost: one left out is found by the next pass once it is open.
  At 5,000 due tenants: one query a minute when open, at most 25 in a pass when all are shut. No tenant data in a log line.
- Small, not a finding: a tenant that lost `automations.trials` is still queued hourly and dropped (the repair report says so).
- Run under the flock: `tsi1-checks.mjs tests` on queue-results, isolation automations, with-version and define: 78 passed in 4 files.
