# TIMPCS04 · Propose and get

## Outcome

The person who made an import project gets a list of what the workspace lacks, item by item, each with a proposal. Nothing of the workspace changes.

## Read

- autobuild/SPEC.md (Q40.518, Q40.521); autobuild/steps/DIFFERENCES.md; docs/design/part-40-settings.md P4 to P8, P11, P24, 4.3, 5.1 (steps 1 to 3)
- docs/ARCHITECTURE.md, "Set-up proposals of an import (track TIMPCB)", above all "Left to TIMPC and the builder"
- packages/server/src/intake/{setup-wishes,template-setup}.ts (TIMPCS01), store.ts (`ownPlan`, `ownProjectForUpdate`, `refusePlanChange`, `change`,
  `projectChanged`, `IntakeConflictError`), targets.ts; packages/server/src/procedures/intake/{plan,projects}.ts (`answered`, `changing`)
- packages/api-contract/src/contract/intake/{plan,index}.ts; packages/server/src/role-access.ts (`publishedConfig`); docs/HOWTO.md, "Add a procedure" if it is there
- packages/server/test/intake/{support.ts,plan.test.ts}; packages/server/test/isolation/intake-setup-cases/propose.ts; autobuild/steps/TIMPCS04a.md (`save`, next)

## Owns

- packages/server/src/intake/setup.ts, packages/server/src/procedures/intake/setup.ts, packages/api-contract/src/contract/intake/setup.ts (new)
- packages/server/test/intake/setup-propose.test.ts (new); packages/server/test/isolation/intake-setup.test.ts (`BUILT`: `propose`)
- Lines in the shared files below; docs/ARCHITECTURE.md: one row `intake.setup` in the table of procedures

## Do not change

- `packages/server/src/procedures/builder.ts` and `publishing.ts`, `packages/config/**`, `packages/permissions/**`, `packages/records/**`,
  `packages/intake/**`, `packages/server/src/intake-setup/**` (a defect there: report it, do not repair it), `docs/contracts/**`,
  every `test/contract/**`, every screen. No row in `autobuild/UI_DEFERRED.md`.
- Files of tracks TIMPS and TIMPS2, built now on other branches: `intake/{load,rows,undo}.ts`, `contract/intake/{load,undo}.ts`,
  `intake/settle.ts`, the jobs of a load and an undo.
- packages/server/test/isolation/intake-setup-cases/**

## Interfaces

Both: `{ ...member }` (feature `intake.core`, scope tenant, no grant), first `ownProject`/`ownPlan` (`NOT_FOUND` for anything not of the caller); `propose` is
`changing` (`FORBIDDEN` from a preview).

- `propose` {projectId, planVersion} → `SetupView`; `get` {projectId} → `SetupView | null`.
- `SetupView`: `{ revision, state, planVersion, current, items, look, problems, more, passedOver, may: { create, roles, look }, settings, undo }`. `current`: the plan has not changed since.
  `settings`: the fixed keys `address`, `language`, `fiscalYear` with the code `no_setting_yet` (D20). `undo`: `{ possible, toVersion, next: 'rollback' | 'revert' | null, reason? }` (D32);
  until TIMPCS06a it is `{ possible: false, toVersion: null, next: null }`. Labels may be long lists: the contract bounds them as the table does.
- **What the person sees and may write** (D33). `live` for `wishesOf`, `proposeSetup` and `reviseSetup` holds the record types `targetsFor` gives, of those only the fields with
  `writable: true`, and the published theme (D35). A field or type the person may only read is no target, for a stage or tags field as for any other: settling would end in
  `field_not_writable` or `unknown_type` after the publishing. `setupOps`, for `problems`, gets the whole published configuration, and only codes and item keys of it are answered (case 57).
- **`propose`**: `CONFLICT` `no_plan`, `run_active`, `version`, `already_settled` (D18: settled, and the plan needs nothing new). A new proposal keeps object ids, option ids, choices, labels and
  `chosen` of items with an equal key and kind; the rest is new. `wishesOf` gets the stored wishes as `before`, so the look and what swept source info said stay (D36). `made`, `plan_before` and both
  versions of a settled round stay until the next settling (D5). A plan without needs gives a row without items: the look can still be set.
- **Without the builder** (P11: no feature `builder` or a missing grant): items that would be `create` are proposed as they are, `may.create` is false; they can be mapped or left out, and
  `leaveOut` of the load does the rest.
- **`order: 'first'`** for added options when the person can read no record of the type (one `store.query` with limit 1); the key goes into `chosen`.
- **Writes** by `commitChange` with `change(actor, 'setup.propose', 'project', id)`, project row locked first, then the set-up row; `revision = newId()`. Audit and event hold ids and
  numbers, never a label. `touch` the project as other writes do.

**Shared with TIMPS and TIMPS2** (built at the same time elsewhere). Add single lines only, reorder and reformat nothing:
`contract/intake/index.ts`, `procedures/intake/index.ts` (`setup`), `assistant/rules/intake.ts` (`setup.get`: never, PRIVATE; `setup.propose`: never, WRITES),
`test/isolation-inputs/intake.ts`, `test/billing-stage/matrix.test.ts` (`intake.setup.get` among the reads).

## Working on this machine

- It has 4 processors and 15 GB. Split slow commands that do not depend on each other and share no database, port or output file, and run
  them side by side in one call. `node autobuild/steps/timpc-checks.mjs static` does so for typecheck, lint and check (about 90 to 180 s). Two vitest runs may not
  (one test database). Every check still runs as often as planned. A script you write to measure or check ends within about a minute.
- `pg_ctlcluster 16 main start` first. Format: `pnpm exec biome check --write <paths>`.
- A test file that changes something process-wide (environment, a registry, module mocks) undoes it at its end, as `whole-path.test.ts` does.
  Never touch `tools/test/count-baseline.json`; name a renamed test in the report under `For the chain session:`.
- **The whole `pnpm verify` comes last and you do not wait for it**: it takes 2,300 to 4,300 s here. First everything of "Done when". Then count the tenants of `erp_test` (`platform.tenants`), run
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, `vacuum analyze` the database, count again; both counts go into the report.
  Then write the report, with `Log: /tmp/TIMPCS04-verify.log` and, alone on a line, `Verify: runs`. Then start the run, with nothing heavy beside it, and end:
  `setsid nohup node autobuild/steps/timpc-checks.mjs whole TIMPCS04 > /dev/null 2>&1 &`. This is your leave for one command after the report (RULES rule 13). Change no file after it.
  The track session waits, writes `Verify: exit 0` when the log says so, and runs the gate. Never write that line yourself.
- **After a red run** you are a fresh builder and get the failing part of the log. A failure this step caused is yours to repair. A time limit outside the
  step: run that file alone and say so in the report. Then end as above, with a new whole run.
- **Reviewer:** never a whole `pnpm verify`. Changed code: the tests of "Done when", then `static`, and in the review the line
  `Verify: tests of the changed parts, typecheck, lint, check exit 0` and a list `Changed after the whole run:` with the path of every file you changed or added (the next
  step's run covers them). Changed only `docs/`: `Verify: documents only, check exit 0`. Changed nothing: neither.
  For each refusal ask: would its test still pass without the check it names? Take it out once, see the test fail, put it back.
- The report has `Rule 14:` (what was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).

## Done when

- `pnpm test packages/server/test/intake/setup-propose.test.ts` passes with tests named `propose:`, `get:`, `without builder:`, `read-only:` (a read-only field of the wished name; a read-only record type; a
  read-only stage field), `again:` (ids and choices kept after the plan changed; two at once), `platform:` (source info from `addSourceInfo`; the same after it was swept), `limits:` (over 500)
- `node autobuild/steps/timpc-checks.mjs mounted propose` and `node autobuild/steps/timpc-checks.mjs cases 57 58` exit 0
- `pnpm test packages/server/test/isolation/intake.test.ts packages/server/test/isolation/procedures-valid.test.ts packages/server/test/assistant/parity.test.ts
  packages/server/test/billing-stage/matrix.test.ts packages/api-contract/test/contract.test.ts` passes
- a test shows that the published configuration, the draft and its revision are equal before and after both
- `pnpm contract:record` prints no line; `node autobuild/steps/timpc-checks.mjs static` exits 0, run once, before the whole verify; the whole verify is started last and the report says `Verify: runs`

## Out of scope

- `save` and the look's input (TIMPCS04a), `ops` (TIMPCS05), `settle` (TIMPCS06), `revert`, `undo` (TIMPCS06a).

## Note for the reviewer

Permissions (section 12). Try to learn of a hidden type, field or option by an item, a note, a key, `problems`, `more` or `counts`.
