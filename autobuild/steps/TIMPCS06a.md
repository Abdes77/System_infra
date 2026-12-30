# TIMPCS06a · Take back

## Outcome

A set-up can be taken back with the plan of before, never while imported records hold on to it, and whoever knows only the project's id learns the next call from the view.
(A part of the spec's TIMPCS06, which was too large for one step.)

## Read

- autobuild/SPEC.md (Q40.522); autobuild/steps/DIFFERENCES.md (D3, D5, D13 to D15, D32, D35, D36, D37); docs/design/part-40-settings.md P12, 4.3
- packages/server/src/intake/{setup.ts,setup-settle.ts,setup-wishes.ts,plan.ts (`checkPlan`)}; store.ts (`savePlan` with its member `setup`, `RunCounts`, `activeRunOf`)
- packages/server/src/jobs/intake-sweep.ts (part 5: the ledger of a run goes after 30 days, the run stays); packages/db/migrations/tenant/4000_intake_projects.sql (`intake_runs`)
- packages/server/src/procedures/publishing.ts (`rollback`: only read); packages/server/test/intake/setup-settle.test.ts

## Owns

- packages/server/src/intake/{setup,setup-settle}.ts, packages/server/src/procedures/intake/setup.ts, packages/api-contract/src/contract/intake/setup.ts
- packages/server/test/intake/setup-revert.test.ts (new); docs/ARCHITECTURE.md (the row `intake.setup`)

## Do not change

- `packages/server/src/procedures/builder.ts` and `publishing.ts`, `packages/config/**`, `packages/permissions/**`, `packages/records/**`,
  `packages/intake/**`, `packages/server/src/intake-setup/**` (a defect there: report it, do not repair it), `docs/contracts/**`,
  every `test/contract/**`, every screen. No row in `autobuild/UI_DEFERRED.md`.
- Files of tracks TIMPS and TIMPS2, built now on other branches: `intake/{load,rows,undo}.ts`, `contract/intake/{load,undo}.ts`,
  `intake/settle.ts`, the jobs of a load and an undo.
- packages/server/test/isolation/**; `intake/store.ts` (what `savePlan` needs came with TIMPCS06)

## Interfaces

**`undo` in the view** (D32), worked out from `made` and `plan_before` whatever `state` says, so during a second proposal too; the first that fits:

| Situation | `possible` | `toVersion` | `next` | `reason` |
| --- | --- | --- | --- | --- |
| no settled round (`plan_before` null) | false | null | null | |
| a load stands | false | null | null | `records_stand` |
| nothing of `made` is live: it made nothing, or it was rolled back already, by this client before a cut or by a colleague | true | null | `revert` | |
| published is still `published_version`, and `base_version` is known | true | `base_version` | `rollback` | |
| else | false | null | null | `later_version` |

- **Live** is an object or option of `made` by its id; the look while the published theme still has the `appName` and `logoFileId` the round gave it (D35).
- **A load stands** (D37): a run of kind `load` or `changes`, unless its `counts.objects` say 0 `created` and 0 `updated` in every table, or `undone_by_run_id` names a run that is `done`. Counts that are missing or of another shape
  count as standing. **Never judge by `intake_writes`**: those rows are swept after 30 days and the records are not.

**`revert`** {projectId, expectedRevision} → `{ planVersion }`, `changing`, own project only; after the client's `builder.rollback` to `toVersion`.

1. `CONFLICT`, in this order: `nothing_settled` (`plan_before` null; before the revision, so a repeat after a lost answer always reads so), `version`, `run_active`, `records_stand`, and `still_published` with the item keys, sorted, in `fields`
   while anything of `made` is live (D14).
2. `checkPlan` of `plan_before` with the tables and targets of now: a file may have been removed or collected again since. An error is `VALIDATION` with its issues and nothing changes; the person then saves a new plan
   (`intake.plan.save`) and `propose` begins a new round from it. The contract's comment says so.
3. One transaction through `savePlan` with `setup: { action: 'setup.revert', ... }`: `plan_before` is the plan again, as a new plan version (later edits of the plan are lost; the contract's comment says so); `made`, `plan_before` and both versions are
   emptied; the row is `proposed` for that plan. Its wishes come from `wishesOf` with `plan_before`, the source info of now and the stored wishes as `before` (D36), which may be those of a later round: only equal keys count. The person's
   choices and look stay, all ids are **fresh** (D15).

**Ids are never used twice.** `propose` on a row whose `made` holds ids that are no longer live gives those items fresh ids too: publishing refuses an id that an older version held (D15).

**Found in TIMPCS06** (read autobuild/reports/TIMPCS06.review.md): (1) `withFreshIds` of `intake/setup.ts` exists: use it for the fresh ids, write no second one. (2) When a person proposes again after publishing and before settling,
the options that round added to fields that existed already are not in `made`, so `revert` alone would leave them unsaid. Find out whether the published versions tell which options were new (`base_version` against `published_version`,
`readVersionDoc`); then `made` gets them at settling, with a test. If they do not, leave it, say it in the contract's comment and in the report. Never guess an option into `made`.

What a client does: `get`; `next: 'rollback'` → `builder.rollback(toVersion)`; `next: 'revert'` → `setup.revert`; after each call, whatever it answered, `get` again; `null` → finished, or the reason to show. A repeated `revert` that answers
`nothing_settled` is therefore finished too. Say this in the contract's comment.

**Shared with TIMPS and TIMPS2** (built at the same time elsewhere). Add single lines only, reorder and reformat nothing:
`assistant/rules/intake.ts` (`setup.revert`: never, DELETES), `test/isolation-inputs/intake.ts`.

## Working on this machine

- It has 4 processors and 15 GB. Split slow commands that do not depend on each other and share no database, port or output file, and run
  them side by side in one call. `node autobuild/steps/timpc-checks.mjs static` does so for typecheck, lint and check (about 90 to 180 s). Two vitest runs may not
  (one test database). Every check still runs as often as planned. A script you write to measure or check ends within about a minute.
- Lines for `docs/DECISIONS.md` go to the end of the section "## Final build, track TIMPC", which stands before "## Final build, track T15D"; never to the end of the file: every merge of main conflicts there.
- `pg_ctlcluster 16 main start` first. Format: `pnpm exec biome check --write <paths>`.
- A test file that changes something process-wide (environment, a registry, module mocks) undoes it at its end, as `whole-path.test.ts` does.
  Never touch `tools/test/count-baseline.json`; name a renamed test in the report under `For the chain session:`.
- **The whole `pnpm verify` is GitHub's run** (board order 1031 of 29 December 2026): you start none. When everything of "Done when" holds, write the
  report with, alone on a line, `Verify: github`, and end. The build gate commits and pushes; GitHub runs static, all tests in 8 shards and the browser suite on that commit; the gate of the review passes only when every job is green.
- **After a red run** the failing part comes to a fresh agent. A failure this step caused is repaired by its cause, never by a loosened test.
- **Reviewer:** never a whole `pnpm verify`. Changed code: the tests of "Done when", then `static`, and in the review the line
  `Verify: tests of the changed parts, typecheck, lint, check exit 0` and a list `Changed after the whole run:` with the path of every file you changed or added (the next
  step's run covers them). Changed only `docs/`: `Verify: documents only, check exit 0`. Changed nothing: neither.
  For each refusal ask: would its test still pass without the check it names? Take it out once, see the test fail, put it back.
- The report has `Rule 14:` (what was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).

## Done when

- The gate counts the passed tests by the start of their names; run this as it stands, it must exit 0 (the numbers are the least; write no test only to reach one):
  `node autobuild/steps/timpc-checks.mjs tests packages/server/test/intake/setup-revert.test.ts 28 'undo:>=6' 'undo look:>=2' 'rolled back:>=3' 'load stands:>=5' 'revert:>=6' 'revert again:' 'fresh ids:' 'audit:'`
- A test file stands alone in a fresh database: the plan `isolation` holds `intake.core` only once `createWorld` ran, so a file that makes its places with `makePlace` grants `'intake.core': true` itself
  (TIMPCS05 was red by this). Proof: delete that plan's rows from `platform.plan_features` in `erp_test`, run the file, put the rows back.
- `pnpm test packages/server/test/intake/setup-revert.test.ts` passes with tests named `undo:` (each row of the table; after another publish; after a restore as D3 describes, by raising the plan's version and publishing), `undo look:` (only a look,
  with and without a theme before), `rolled back:` (after `builder.rollback` alone; by a colleague; `revert` twice), `load stands:` (the ledger swept by the real sweep; counts of 0; counts missing; undone by a run that is `done`, and by one that failed),
  `revert:` (each refusal; after a new collect that removed a table; during a second proposal; with source info swept), `revert again:` (propose, ops, publish and settle once more, with a new record type), `fresh ids:`, `audit:`
- `node autobuild/steps/timpc-checks.mjs cases 53 54 55 56 57 58` exits 0
- `pnpm test packages/server/test/intake/setup-settle.test.ts packages/server/test/isolation/intake.test.ts packages/server/test/isolation/procedures-valid.test.ts packages/server/test/assistant/parity.test.ts
  packages/server/test/billing-stage/matrix.test.ts packages/api-contract/test/contract.test.ts` passes
- `node autobuild/steps/timpc-checks.mjs static` exits 0, run once, last; the report says `Verify: github`

## Out of scope

- The undo of a load (TIMPS2); calling `builder.rollback` on the server.

## Note for the reviewer

A wrong `possible: true` removes record types that hold a customer's records. Look for a load that looks as if it wrote nothing.
