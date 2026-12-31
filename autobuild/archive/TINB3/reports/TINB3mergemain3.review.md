VERDICT: PASS

Note (seventh merge of main, 18 December 2026): TINB3's finding, F-34 since the third merge of main, is renumbered F-34 -> F-36, because track TKNW took F-34 and F-35 on main and F-36 is the next free id (docs/DECISIONS.md, "TINB3 seventh merge of main"). Where this review means TINB3's finding it now names it F-36.

Independent review of the merge resolution in cbd554f9 (TINB3, third merge of `main`, which brings track TSCH). I did not see the work. I read `git show --remerge-diff cbd554f9`, `git diff cbd554f9^2 cbd554f9`, `git diff bf09071e cbd554f9`, the files changed on both sides since the merge base, and the two "TINB3 third merge of main" lines at the end of `docs/DECISIONS.md`.

## Findings

- **SHOULD, fixed: the shared module's optional rule had no test of its own.** The optional behaviour that moved into `packages/server/src/binding/by-keys.ts` was tested only through the inbox's `ai_state`, which is a `choice` field with no target. Nothing tested an optional **reference**, where the target check applies. Nothing tested a malformed stored optional id. Nothing tested that `withoutGoneOptionalByKeys` leaves its input unchanged. And nothing showed that the same cases still give issues, stale keys and missing keys when a rule has no `optional` marker, which is the schedule's case. I added `packages/server/test/binding/by-keys.test.ts`: 9 pure cases on a spec that is neither the inbox's nor the schedule's.
  - To check that the cases really test the behaviour, I removed the optional handling from `parseStored` and `staleKeysByKeys` and ran the test. 2 cases failed. I then restored the file; `git diff` of `by-keys.ts` is empty.
  - No production code changed.
- **SHOULD, not changed (outside this merge):** the line "TINB3 second merge of main (findings)" in `docs/DECISIONS.md` says F-33 and F-34 were reserved for track TKNW. Main has since given F-33 to TSCH, and this merge gives F-34 to TINB3, using the "next free id after main" rule its record line cites. So TKNW has to take the next free ids when it merges. (It did not: TKNW took F-34 and F-35 on main, and at the seventh merge of main TINB3's finding became F-36.) This needs nothing from this merge.

No MUST findings.

## What I checked

**Binding code.** `inbox/binding.ts` keeps main's layout: it delegates to `by-keys.ts`, its exports are neither renamed nor reordered, and it keeps TINB3's `ai_state` rule, the optional-key types and `withoutGoneOptional`, which now delegates. That meets "TSCH (plan, review round 1)": a later track keeps the delegation and makes no second copy.

- I compared the merged `resolveByKeys`, `parseStored`, `staleKeysByKeys`, `readByKeys` and `withoutGoneOptionalByKeys` line by line with TINB3's own copy at bf09071e. They match, with the inbox names replaced by the spec's.
- **The schedule behaves as on main.** `schedule/binding.ts` is unchanged from main and has no optional rule. Without one, the new branches are never taken: `parseStored`, `staleKeysByKeys` and `resolveByKeys` are the same as on main. `readByKeys` now returns a deep copy where main returned the parsed object; the value is the same. It returns null only when there are issues, exactly as before, since `view` is undefined only when keys are missing, and then the issues are not empty.
- **No data crosses tenants.** The shared module has no state at module level: only two constant regular expressions. Nothing is cached. `readByKeys` reads through `db.read` with `tx.tenantId`, and the table name passes the `tenant.*_settings` pattern. Results are new objects or `structuredClone`d. `restrictStore` is unchanged from main.
- `packages/server` passes `tsc --noEmit`.

**Tenant tables.**
- The merged `TENANT_TABLES` has 45 restore and 28 keep tables. The test asserts 45 and 28 and keeps the assertions of both sides: `integration_oauth`, `design_settings` and the new `inbox_ai_turns` are `keep`, plus the counters, transient and guard lists.
- TSCH's `schedule_settings` and `schedule_holds` are `restore` and `schedule_calendly` is `keep`. TINB3's `inbox_ai_turns` is `keep` and is protected by `tenant_fn.protect` in migration 3621.
- The schema's `connector_calls_source_check` holds main's full union of sources, including `inbox` and `schedule`.
- K1 covers 78 of 78 tenant tables.

**Feature keys.**
- `features.ts` and the test's expected list are main's list followed by `inbox.ai.reply`. The test title names `schedule.core`, `schedule.calendly` and `inbox.ai.reply`.
- Each key says "off unless granted", and the procedures matrix and billing suites pass.
- `node tools/checks/frozen.mjs --reviewed` exits 0.

**Matrix.** The `reads` list holds main's whole list (including `schedule.settings.get`, `schedule.slots` and `schedule.bookings.upcoming`) plus TINB3's `inbox.ai.settings.get`. Compared with either parent, the merge drops nothing.

**Finding ids.**
- In `findings.json` and `findings.lock.json`, F-1 to F-33 are equal to main's, compared entry by entry in the same order, and the diff against main has only added lines.
- F-36 (F-34 at this merge) is TINB3's former F-35 with only the id changed.
- "F-35" is left only in older DECISIONS lines (history) and in the renumbering notes of the earlier review reports. Code, tests, BUILD_REPORT, ARCHITECTURE and the findings files say F-36 (F-34 at this merge).
- In BUILD_REPORT, the only line of main that changed is the regenerated security line.

**Nothing dropped.** I compared the merge with each parent, listing removed lines:
- Every line of main that disappears is either the regenerated security line or the inbox comment in `schema/tenant.ts`, which TINB3 extended.
- Every line of TINB3 that disappears is one of:
  - an F-35 renumbered to F-34 (F-36 since the seventh merge),
  - a count that was recounted,
  - the inbox's own copy of the binding code, now delegated,
  - the inbox store wrapper that main had already moved to `restrictStore`,
  - `crm has the eight record types`, which main changed to nine,
  - the connector-source check, which was replaced by main's union.

Auto-merged files changed on both sides keep both sides: `.env.example`, `THIRD_PARTY.md`, `UI_DEFERRED.md`, `FABLE_OWED.md`, `HOWTO.md`, `RUNBOOK.md`, `KPI_LOG.md`, `schema/tenant.ts`, `tenant-tables.ts`, `client-role.extras.json`, `tenant-rows.ts`, `server/package.json` and `pnpm-lock.yaml`.

**Licences.** Nothing was copied in this review. My new test is my own code and needs no `THIRD_PARTY.md` row.

## What I changed

- Added `packages/server/test/binding/by-keys.test.ts` (9 cases).
- `autobuild/kpi.json` was rewritten by the K1 and K2 measurements.

## Commands and results

- `pg_ctlcluster 16 main start`: already running. `pnpm db:setup`: exit 0. `pnpm db:migrate`: ok.
- `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, run before each database run: deleted 27, 1752 and 230, failed 0.
- `pnpm --filter`-equivalent `pnpm typecheck` in `packages/server`: exit 0, run twice.
- `pnpm test packages/server/test/inbox packages/server/test/schedule packages/db/test/tenant-tables.test.ts packages/api-contract packages/server/test/billing-stage packages/server/test/isolation/inbox.test.ts packages/server/test/isolation/schedule.test.ts`: 57 files, 839 tests passed.
- The same set plus `packages/server/test/binding` and `packages/config`, run again after my change: 99 files, 2081 tests passed, exit 0.
- `pnpm test packages/server/test/binding`: 9 of 9 passed.
- The same run with the optional handling removed from the source: 2 failed, as expected. The source was then restored.
- `pnpm exec biome check packages/server/test/binding/by-keys.test.ts`: clean.
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/ai/kpi.test.ts packages/server/test/inbox/ai/takeover.test.ts`: 14 of 14 passed.
- `pnpm test packages/server/test/inbox/ai/guard.test.ts`: 76 of 76 passed.
- The three files again with `INBOX_KPI=1` and `--silent=false`, to print the readings: 90 of 90 passed.
  - **KINB7:** seed 20261217, 200 races, 0 AI messages after the member.
  - **KINB8:** blocked 21 of 21; allowed cases blocked 0 of 30.
  - **KINB9:** p95 6933 ms over 200 conversations; missing 0, double 0 (target 8 s).
- `pnpm kpi:k1 --gate`: exit 0. **K1:** 0 leaks (1825 cases, 0 failed; tenant tables covered 78 of 78; tenant procedures covered 168 of 168; tenant jobs covered 39 of 39).
- `pnpm kpi:k2 --gate`: exit 0. **K2:** 100 % (12592 of 12592 matrix cases pass, 0 fail; frozen matrix 737, preview matrix 5890, workflow principal matrix 988, views resolve 165, matrix folder 4812).
- `node tools/checks/frozen.mjs --reviewed`: "frozen ok: 52 frozen files match the manifest and are reviewed", exit 0.
- `node tools/checks/findings.mjs --schema`, `--inventory` and `--report`: each ok, exit 0.
- I did not run the full `pnpm verify`, as asked.

Frozen contract files changed by this merge (against main): `/home/user/System_infra/packages/api-contract/test/contract.test.ts` (the "feature keys" case: title and expected list gain `inbox.ai.reply` after main's keys).
