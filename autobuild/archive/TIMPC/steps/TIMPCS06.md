# TIMPCS06 · Settle

## Outcome

After the client published, the plan names the real fields and options, needs nothing more and is valid, whatever the set-up mapped, added or left out.

## Read

- autobuild/SPEC.md (Q40.520); autobuild/steps/DIFFERENCES.md (D3, D5, D10 to D13, D25, D26, D35); docs/design/part-40-settings.md P4, 4.3, 5.1 (step 5), case 56
- packages/server/src/intake/{setup.ts,setup-wishes.ts (`placesOf`),plan.ts (`checkPlan`)}; store.ts: `savePlan` whole, `stillToCheck`, `IntakeConflictError`; procedures/intake/projects.ts (`answered`)
- packages/intake/src/{types,plan,transforms}.ts (`Transform`, `FILLS`, `findOption`); packages/server/src/intake-setup/{fields,stages}.ts (`WIDER`, `HOLDERS`: which types may be mapped)
- packages/config/src/server/{index.ts,contract.ts (`VersionInfo`),version-doc.ts (`readVersionDoc`)}: `listVersions` gives the pins, `layersOf` and `effectiveConfig` the whole configuration
- packages/server/test/intake-setup/gen.ts (`setupCase`); packages/server/test/isolation/intake-setup-cases/settle.ts

## Owns

- packages/server/src/intake/{setup.ts,setup-settle.ts (new, pure: the plan as settled)}, procedures/intake/setup.ts, contract/intake/setup.ts
- packages/server/test/intake/setup-settle.test.ts (new); packages/server/test/isolation/intake-setup.test.ts (`BUILT`: `settle`; take the switch out); .env.example (the line of the switch goes)
- **packages/config/src/server/index.ts: one line**, `export { readVersionDoc } from './version-doc.ts';`, and nothing else in that package; docs/ARCHITECTURE.md (the row)

## Do not change

- `packages/server/src/procedures/builder.ts` and `publishing.ts`, `packages/config/**` (but for the one line above), `packages/permissions/**`, `packages/records/**`,
  `packages/intake/**`, `packages/server/src/intake-setup/**` (a defect there: report it, do not repair it), `docs/contracts/**`,
  every `test/contract/**`, every screen. No row in `autobuild/UI_DEFERRED.md`.
- Files of tracks TIMPS and TIMPS2, built now on other branches: `intake/{load,rows,undo}.ts`, `contract/intake/{load,undo}.ts`,
  `intake/settle.ts`, the jobs of a load and an undo.
- packages/server/test/isolation/intake-setup-cases/**

## Interfaces

`settle` {projectId, expectedRevision} → `{ planVersion }`; `changing`, own project only.

1. `CONFLICT` `version` (revision, or plan changed since), `run_active`. A row already settled for the plan as it is answers the `planVersion` again and writes nothing: a repeat after a lost answer is
   harmless. The caller then holds the **old** revision, so that is compared after this case.
2. Read the published configuration (`publishedConfig`, never the draft). Every item with `create`: its object there with id, kind, record type and field type; every `map`: the target there, visible, writable and still
   fitting; **every id in `optionIds` of every item that is not left out**, mapped ones too, is an option there. The **look** (D35): `setupOps` over that item alone gives no operation; its id says nothing, for a workspace
   that has a theme updates that one. Something missing: `CONFLICT` `not_published` with the item keys, sorted, in `fields` (D10). A hidden mapped target gives the key only, as a missing one does.
3. The plan by `placesOf`: `newType` → `{ typeKey }`; `newField` → `{ fieldKey }`; `newOption` → `{ optionId }` by `optionIds`, for a mapped field without them by `labelKey`; `match` by a new field's key too. **Keys are read
   from the published objects by id**, never guessed. A place whose item is `leave` stays as it was.
   **The transform fits the published field's type** (D26). One that `FILLS` allows stays, with its options resolved. Else: a text or long text field → `{ kind: 'text' }`; `choice` → a map by `optionIds`, from the plan's own map keys, or from
   the wish's option labels when the plan read text; `multiChoice` → that map with a `separator` that stands in no key and no label.
4. `checkPlan` with the person's targets of now; an error is `VALIDATION` with its issues, and nothing changes. After step 3 none may come from the set-up itself.
5. One transaction (D11): `savePlan` with the expected plan version, which clears `preview_run_id`, and in it the row: `state` settled, `plan_version` the new one, `plan_before`, `made` (D35: with the look), `published_version`,
   `base_version` (D13), a new `revision`. `savePlan` gets one optional member; no other caller changes, and its tests stay as they are:
   `setup?: { action: 'setup.settle' | 'setup.revert'; detail: Record<string, number | string>; also: (tx, planVersion: number) => Promise<void> }`. With it the audit entry has that action and the detail (ids and numbers) besides
   its own, and `plan_checks` are written back as they were instead of by `stillToCheck` (D12).

Use `commitChange` through the store's helpers, lock the project before the set-up row, and put ids, numbers and codes in audit and event.

**Shared with TIMPS and TIMPS2** (built at the same time elsewhere). Add single lines only, reorder and reformat nothing:
`store.ts` (`savePlan`: the member; `IntakeConflictError`: an optional second argument), `procedures/intake/projects.ts` (`answered` passes it on),
`assistant/rules/intake.ts` (`setup.settle`: never, WRITES), `test/isolation-inputs/intake.ts`.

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
  `node autobuild/steps/timpc-checks.mjs tests packages/server/test/intake/setup-settle.test.ts 25 'settle:>=7' 'fits:>=5' 'options:' 'settle look:>=4' 'repeat:' 'atomic:' 'checks:' 'audit:'`
- A test file stands alone in a fresh database: the plan `isolation` holds `intake.core` only once `createWorld` ran, so a file that makes its places with `makePlace` grants `'intake.core': true` itself
  (TIMPCS05 was red by this). Proof: delete that plan's rows from `platform.plan_features` in `erp_test`, run the file, put the rows back.
- `pnpm test packages/server/test/intake/setup-settle.test.ts` passes with tests named `settle:` (type, field, option, reference to a new type, map, leave, own `match`), `fits:` (an address into a long text field; a stage into a multiple-choice
  field; a stage or pipeline column the plan reads as text; a field that became text; and over at least 50 set-ups of `gen.ts`, proposed, published and settled, no `transform_not_for_type`), `options:` (a mapped item with an option that is
  not live), `settle look:` (a workspace with a theme; one without; a look never published; only a look), `repeat:`, `atomic:` (a failure in the set-up's update leaves the plan as it was), `checks:` (marks stay), `audit:` (action and detail, no label)
- `node autobuild/steps/timpc-checks.mjs mounted propose save ops settle` and `... cases 53 54 55 56 57 58` exit 0, and `grep -rn INTAKE_SETUP_CASES packages .env.example` finds nothing
- `pnpm test packages/server/test/intake/plan.test.ts packages/server/test/intake/settled.test.ts packages/server/test/intake/propose-job.test.ts packages/server/test/isolation/intake.test.ts packages/server/test/isolation/procedures-valid.test.ts
  packages/server/test/assistant/parity.test.ts packages/server/test/billing-stage/matrix.test.ts packages/api-contract/test/contract.test.ts` passes
- after `settle`, `needsOf` of the plan is 0, 0, 0 when no item is left out
- `node autobuild/steps/timpc-checks.mjs static` exits 0, run once, last; the report says `Verify: github`

## Out of scope

- `undo` and `revert` (TIMPCS06a); the undo of a load (TIMPS2).

## Note for the reviewer

Look for a set-up the server proposes itself, that can be published and then not settled: the customer would be stuck between two states.
